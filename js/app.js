import { DEFAULT_GEOMETRY, detectGeometry, readBottles, slotCenters } from './vision.js';
import { enterLandscape, grabFrame, isCameraLive, keepAwake, startCamera } from './camera.js';
import { DEFAULT_PHRASE, createListener, speak } from './voice.js';
import { GUIDE_LINE, geometryFromTopRow, outlineMask } from './outline.js';
import { UNSURE_ANSWER, answerFor, createConsensus } from './game.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), overlay = $('overlay');
const STORAGE_KEY = 'bottle-game';
const READ_INTERVAL = 120, READ_TIMEOUT = 3500, MONITOR_INTERVAL = 1500, FRAMING_INTERVAL = 150, FRAMING_READ = 600;

// ---------- Ajustes ----------

const settings = { camera: null, phrase: DEFAULT_PHRASE, n: 10, debug: false, geometry: null, fixed: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(STORAGE_KEY))); } catch { /* datos dañados */ }
// Primera vez, o datos de la versión con solo cámara trasera: ese encuadre ya no sirve.
if (!settings.camera) Object.assign(settings, { camera: 'front', geometry: null, fixed: false });
const save = () => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* sin almacenamiento */ }
};
const geometry = () => settings.geometry ?? DEFAULT_GEOMETRY;

// Con la cámara frontal los jugadores ven la pantalla: nada de la fila secreta puede mostrarse.
const isPrivate = () => settings.camera === 'front';

// 'idle' → 'framing' (solo cámara frontal) → 'playing'
let phase = 'idle', framed = false, announced = false;
let busy = false, adjusting = false, lastReading = null, answerTimer = 0;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------- Estado en pantalla ----------

const VOICE_TEXT = {
  listening: ['Escuchando', false],
  paused: ['', false],
  offline: ['Voz sin conexión: usa el botón Consultar', true],
  denied: ['Micrófono sin permiso: usa el botón Consultar', true],
  unsupported: ['Voz no disponible: usa el botón Consultar', true],
};

function setChip(id, text, warn = false) {
  if ($(id).textContent !== text) $(id).textContent = text;
  $(id).classList.toggle('warn', warn);
}

function showAnswer(text, finished = false) {
  clearTimeout(answerTimer);
  $('answer').textContent = text;
  $('answer').classList.toggle('finished', finished);
  $('answer').hidden = !text;
}

const listener = createListener({
  getPhrase: () => settings.phrase,
  onPhrase: () => ask(),
  onState: (state) => setChip('voice-state', ...VOICE_TEXT[state]),
});

// Solo se escucha cuando la app está en juego, visible y callada.
function resumeListening() {
  if (phase === 'playing' && !busy && !adjusting && !$('settings').open && document.visibilityState === 'visible') {
    listener.start();
  }
}

// ---------- Guía sobre la cámara ----------

function layoutOverlay() {
  if (!video.videoWidth) return;
  const { clientWidth: W, clientHeight: H } = $('stage');
  const scale = Math.min(W / video.videoWidth, H / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  for (const layer of [overlay, $('outline')]) {
    Object.assign(layer.style, { left: `${(W - w) / 2}px`, top: `${(H - h) / 2}px`, width: `${w}px`, height: `${h}px` });
  }
  drawOverlay();
}

function svg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Todas las siluetas son iguales: solo indican la posición.
const BOTTLE_PATH = 'M-.12-.5h.24v.09h-.03c0 .2.1 .26.1 .44 0 .1-.05.13-.05.17l.05.3h-.38l.05-.3c0-.04-.05-.07-.05-.17 0-.18.1-.24.1-.44h-.03z';

function drawFraming(w, h, g) {
  const nodes = [];
  if (framed) {
    const { top, bottom } = slotCenters(g, settings.n);
    for (const c of [...top, ...bottom]) {
      nodes.push(svg('path', { class: 'silhouette', d: BOTTLE_PATH, transform: `translate(${c.x * w} ${c.y * h}) scale(${g.h * h})` }));
    }
  } else {
    nodes.push(svg('line', { class: 'guide', x1: 0, x2: w, y1: GUIDE_LINE * h, y2: GUIDE_LINE * h }));
  }
  overlay.replaceChildren(...nodes);
}

let tooDark = false;
function drawOutline(frame) {
  const canvas = $('outline');
  const { mask, width, height, brightness } = outlineMask(frame);
  tooDark = brightness < 10;
  canvas.width = width;
  canvas.height = height;
  if (framed && !adjusting) return; // ya se ven las siluetas
  const image = new ImageData(width, height);
  mask.forEach((edge, i) => { if (edge) image.data.set([185, 192, 205, 255], i * 4); });
  canvas.getContext('2d').putImageData(image, 0, 0);
}

function drawOverlay() {
  const w = parseFloat(overlay.style.width), h = parseFloat(overlay.style.height);
  if (!w) return;
  const g = geometry(), nodes = [];
  if (isPrivate() && !adjusting) { drawFraming(w, h, g); return; }
  const { top, bottom } = slotCenters(g, settings.n);
  const debug = settings.debug && !isPrivate() && !adjusting && lastReading?.top.length === settings.n ? lastReading : null;

  if (adjusting) {
    for (const [a, b] of [['tl', 'tr'], ['bl', 'br']]) {
      nodes.push(svg('line', { class: 'edge', x1: g[a].x * w, y1: g[a].y * h, x2: g[b].x * w, y2: g[b].y * h }));
    }
  }
  [top, bottom].forEach((row, r) => row.forEach((c, i) => {
    const sample = debug?.[r ? 'bottom' : 'top'][i];
    const hit = debug?.ok && debug.mapping[i] === i;
    const p = sample ?? c;
    const rad = adjusting ? 0.12 * g.h * h : sample ? 9 : 4;
    const node = svg('circle', { class: `slot${hit ? ' hit' : ''}`, cx: p.x * w, cy: p.y * h, r: rad });
    if (sample) node.style.fill = `oklab(${sample.lab.join(' ')})`;
    nodes.push(node);
  }));
  if (adjusting) {
    // En modo frontal la fila secreta no se ve: se deduce de las dos esquinas de arriba.
    for (const key of isPrivate() ? ['tl', 'tr'] : ['tl', 'tr', 'bl', 'br']) {
      nodes.push(svg('circle', { class: 'handle', 'data-corner': key, cx: g[key].x * w, cy: g[key].y * h, r: 26 }));
    }
  }
  overlay.replaceChildren(...nodes);
}

let drag = null;
function pointerPosition(event) {
  const box = overlay.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width;
  return { x: isPrivate() ? 1 - x : x, y: (event.clientY - box.top) / box.height };
}
overlay.addEventListener('pointerdown', (event) => {
  const corner = event.target.dataset?.corner;
  if (!adjusting || !corner) return;
  const p = geometry()[corner], pointer = pointerPosition(event);
  // Se conserva la distancia al dedo para que la esquina no salte al tocarla.
  drag = { corner, dx: p.x - pointer.x, dy: p.y - pointer.y };
  overlay.setPointerCapture(event.pointerId);
});
overlay.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const pointer = pointerPosition(event);
  const clamp = (v) => Math.min(0.99, Math.max(0.01, v));
  let g = structuredClone(geometry());
  g[drag.corner] = { x: clamp(pointer.x + drag.dx), y: clamp(pointer.y + drag.dy) };
  if (isPrivate()) {
    if (g.tr.x - g.tl.x < 0.2) return;
    g = geometryFromTopRow(g.tl, g.tr, settings.n, video.videoWidth / video.videoHeight);
  } else {
    // Las filas están separadas unas 1,25 alturas de botella (proporción de la caja del juego).
    g.h = Math.min(0.45, Math.max(0.05, (g.bl.y + g.br.y - g.tl.y - g.tr.y) / 2 / 1.25));
  }
  settings.geometry = g;
  drawOverlay();
});
for (const type of ['pointerup', 'pointercancel']) overlay.addEventListener(type, () => { drag = null; });

// ---------- Lectura ----------

let incompleteSince = 0;
function read(frame) {
  lastReading = readBottles(frame, geometry(), settings.n);
  const total = 2 * settings.n;
  // Una mano que pasa no es un problema: se advierte si la vista sigue tapada varios segundos.
  if (lastReading.visible === total) incompleteSince = 0;
  else incompleteSince ||= performance.now();
  const warn = incompleteSince > 0 && performance.now() - incompleteSince > 4000;
  setChip('view-state', `Botellas a la vista: ${lastReading.visible} de ${total}`, warn);
  return lastReading;
}

// Busca las botellas por sí sola. Con strict=true solo acepta un encuadre que se lea bien.
function autoFrame(frame, strict) {
  const found = detectGeometry(frame, settings.n);
  if (!found || (strict && !readBottles(frame, found, settings.n).ok)) return false;
  settings.geometry = found;
  save();
  return true;
}

async function stableReading() {
  const consensus = createConsensus();
  const deadline = performance.now() + READ_TIMEOUT;
  let retryAt = 0;
  while (performance.now() < deadline) {
    const frame = grabFrame(video);
    if (frame) {
      let reading = read(frame);
      if (!reading.ok && !settings.fixed && performance.now() > retryAt) {
        if (autoFrame(frame, true)) reading = read(frame);
        retryAt = performance.now() + 800;
      }
      const stable = consensus(reading);
      drawOverlay();
      if (stable) return stable;
    }
    await wait(READ_INTERVAL);
  }
  return null;
}

async function ask() {
  if (busy || adjusting || phase !== 'playing') return;
  busy = true;
  $('ask').disabled = true;
  listener.stop(); // para que la app no se oiga a sí misma
  try {
    showAnswer('Mirando las botellas…');
    const reading = await stableReading();
    const text = reading ? answerFor(reading.count, settings.n) : UNSURE_ANSWER;
    const finished = reading?.count === settings.n;
    showAnswer(text, finished);
    await speak(text);
    // En modo frontal la respuesta queda en pantalla, para leerla desde lejos.
    if (!finished && !isPrivate()) answerTimer = setTimeout(() => showAnswer(''), 2500);
    await wait(250);
  } finally {
    busy = false;
    $('ask').disabled = false;
    resumeListening();
  }
}

// Vigilancia ligera entre consultas: avisa si falta alguna botella a la vista.
async function monitor() {
  let retryAt = 0; // buscar es costoso: se espacia para no gastar batería
  for (;;) {
    await wait(MONITOR_INTERVAL);
    if (phase !== 'playing' || busy || adjusting || document.visibilityState !== 'visible') continue;
    const frame = grabFrame(video);
    if (!frame) continue;
    const reading = read(frame);
    if (!reading.ok && !settings.fixed && performance.now() > retryAt) {
      if (autoFrame(frame, true)) read(frame);
      retryAt = performance.now() + 5000;
    }
    drawOverlay();
  }
}

// ---------- Encuadre con cámara frontal ----------

async function framingLoop() {
  let readAt = 0, misses = 0, frameAt = performance.now();
  for (;;) {
    await wait(FRAMING_INTERVAL);
    if (phase !== 'framing' || busy || document.visibilityState !== 'visible') {
      frameAt = performance.now();
      continue;
    }
    const frame = grabFrame(video);
    if (!frame) {
      if (performance.now() - frameAt > 4000) {
        $('framing-hint').textContent = 'No llega imagen de la cámara. Cierren otras apps que la usen y vuelvan a abrir esta.';
      }
      continue;
    }
    frameAt = performance.now();
    if (!adjusting && performance.now() > readAt) {
      let reading = read(frame);
      if (!reading.ok && !settings.fixed && autoFrame(frame, true)) reading = read(frame);
      misses = reading.ok ? 0 : misses + 1;
      // Se toleran fallos sueltos para que la guía no parpadee.
      setFramed(reading.ok || (framed && misses < 3));
      readAt = performance.now() + FRAMING_READ;
    }
    drawOutline(frame);
  }
}

function setFramed(on) {
  framed = on;
  $('play').disabled = !on;
  const hint = on ? 'Encuadre listo. Dejen el teléfono quieto.'
    : tooDark ? 'La imagen llega muy oscura. Revisen que nada tape la cámara frontal y que haya luz.'
    : settings.fixed ? 'No se leen bien las botellas. Revisen el ajuste manual y la luz.'
      : 'Muevan el teléfono hasta que el borde superior de la caja quede sobre la línea.';
  if ($('framing-hint').textContent !== hint) $('framing-hint').textContent = hint;
  if (on && !announced) { announced = true; speak('Encuadre listo.'); }
  drawOverlay();
}

function setPhase(next) {
  phase = next;
  document.body.classList.toggle('private', isPrivate());
  document.body.classList.toggle('framing', next === 'framing');
  document.body.classList.toggle('playing', next === 'playing');
  $('welcome').hidden = true;
  $('status').hidden = false;
  $('controls').hidden = next !== 'playing';
  $('framing-bar').hidden = next !== 'framing';
  $('adjust-bar').hidden = true;
  adjusting = false;
  lastReading = null;
  listener.stop();
  showAnswer('');
  layoutOverlay();
}

function enterFraming() {
  announced = false;
  setPhase('framing');
  setFramed(false);
}

async function enterPlaying() {
  setPhase('playing');
  if (isPrivate()) showAnswer(`Pregunten: ${settings.phrase}`);
  busy = true;
  await speak(isPrivate() ? 'Comienza el juego. Pregunten cuando quieran.' : 'Listo. Pregunten cuando quieran.');
  busy = false;
  resumeListening();
}

const enterFirstPhase = () => (isPrivate() ? enterFraming() : enterPlaying());

// ---------- Controles ----------

function setAdjusting(on) {
  adjusting = on;
  $('adjust-bar').hidden = !on;
  $('controls').hidden = on || phase !== 'playing';
  $('framing-bar').hidden = on || phase !== 'framing';
  $('adjust-hint').textContent = isPrivate()
    ? 'Arrastren las dos esquinas hasta la primera y la última botella de arriba.'
    : 'Arrastra las esquinas hasta centrar cada marca en una botella.';
  if (on) { listener.stop(); showAnswer(''); } else resumeListening();
  drawOverlay();
}

$('start').addEventListener('click', async () => {
  $('start').disabled = true;
  $('start-error').textContent = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    await enterLandscape();
    document.body.classList.toggle('private', isPrivate());
    await startCamera(video, settings.camera);
  } catch (error) {
    $('start-error').textContent = error.name === 'NotAllowedError'
      ? 'La app necesita permiso para usar la cámara. Habilítalo en la configuración del sitio y vuelve a intentarlo.'
      : 'No se pudo abrir la cámara. Verifica que ninguna otra app la esté usando y que la página se abra con HTTPS.';
    $('start').disabled = false;
    return;
  }
  keepAwake();
  monitor();
  framingLoop();
  enterFirstPhase();
});

$('ask').addEventListener('click', ask);
$('adjust-open').addEventListener('click', () => {
  if (busy) return;
  if (isPrivate()) enterFraming(); else setAdjusting(true);
});
$('framing-manual').addEventListener('click', () => setAdjusting(true));
$('play').addEventListener('click', enterPlaying);
$('adjust-save').addEventListener('click', () => {
  settings.geometry = geometry();
  settings.fixed = true;
  save();
  setAdjusting(false);
});
$('detect').addEventListener('click', () => {
  if (isPrivate()) { // el encuadre sigue buscando por su cuenta
    settings.fixed = false;
    save();
    setAdjusting(false);
    setFramed(false);
    return;
  }
  const frame = grabFrame(video);
  if (frame && autoFrame(frame, false)) {
    settings.fixed = false;
    save();
    setAdjusting(false);
    showAnswer('Botellas encontradas.');
  } else {
    showAnswer('No encontré las botellas. Ajusta las esquinas a mano.');
  }
  answerTimer = setTimeout(() => showAnswer(''), 2500);
});

function openSettings() {
  if (busy) return;
  listener.stop();
  $('set-phrase').value = settings.phrase;
  $('set-n').value = settings.n;
  $('set-debug').checked = settings.debug;
  $('set-camera').value = settings.camera;
  $('set-debug').disabled = isPrivate();
  $('settings').returnValue = '';
  $('settings').showModal();
}
for (const id of ['settings-open', 'framing-settings']) $(id).addEventListener('click', openSettings);
$('set-camera').addEventListener('change', () => { $('set-debug').disabled = $('set-camera').value === 'front'; });
$('settings').addEventListener('close', async () => {
  if ($('settings').returnValue === 'save') {
    const n = Number($('set-n').value);
    const newCamera = $('set-camera').value !== settings.camera;
    const reframe = newCamera || n !== settings.n;
    if (reframe) Object.assign(settings, { fixed: false, geometry: null });
    settings.camera = $('set-camera').value;
    settings.n = n;
    settings.phrase = $('set-phrase').value.trim() || DEFAULT_PHRASE;
    settings.debug = $('set-debug').checked;
    save();
    showTexts();
    if (newCamera) {
      // Se oculta la imagen antes de cambiar, y solo se muestra con la cámara trasera ya activa.
      document.body.classList.add('private');
      busy = true;
      try {
        await startCamera(video, settings.camera);
      } catch { setChip('view-state', 'No se pudo cambiar de cámara: recarga la página', true); return; } finally { busy = false; }
    }
    if (reframe) { enterFirstPhase(); return; }
    if (isPrivate() && phase === 'playing') showAnswer(`Pregunten: ${settings.phrase}`);
    drawOverlay();
  }
  resumeListening();
});

function showTexts() {
  $('phrase-hint').textContent = `“${settings.phrase}”`;
  $('placement').textContent = isPrivate()
    ? 'Pongan el teléfono en horizontal detrás de la caja, del lado abierto, con la pantalla hacia los jugadores. La pantalla no muestra los colores de las botellas.'
    : 'Coloca el teléfono fijo en horizontal, con las dos filas de botellas dentro de la imagen.';
}
showTexts();

for (const type of ['resize', 'loadedmetadata']) video.addEventListener(type, layoutOverlay);
addEventListener('resize', layoutOverlay);

document.addEventListener('visibilitychange', async () => {
  if (phase === 'idle') return;
  if (document.visibilityState !== 'visible') { listener.stop(); return; }
  keepAwake();
  try {
    if (!isCameraLive(video)) await startCamera(video, settings.camera);
    else await video.play();
  } catch { setChip('view-state', 'Cámara detenida: recarga la página', true); }
  resumeListening();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
