import { DEFAULT_GEOMETRY, detectGeometry, readBottles, slotCenters } from './vision.js';
import { enterLandscape, grabFrame, isCameraLive, keepAwake, startCamera } from './camera.js';
import { DEFAULT_PHRASE, createListener, speak } from './voice.js';
import { UNSURE_ANSWER, answerFor, createConsensus } from './game.js';

const $ = (id) => document.getElementById(id);
const video = $('video'), overlay = $('overlay');
const STORAGE_KEY = 'bottle-game';
const READ_INTERVAL = 120, READ_TIMEOUT = 3500, MONITOR_INTERVAL = 1500;
const CORNERS = ['tl', 'tr', 'bl', 'br'];

// ---------- Ajustes ----------

const settings = { phrase: DEFAULT_PHRASE, n: 10, debug: false, geometry: null, fixed: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(STORAGE_KEY))); } catch { /* datos dañados */ }
const save = () => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch { /* sin almacenamiento */ }
};
const geometry = () => settings.geometry ?? DEFAULT_GEOMETRY;

let playing = false, busy = false, adjusting = false, lastReading = null, answerTimer = 0;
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
  if (playing && !busy && !adjusting && !$('settings').open && document.visibilityState === 'visible') {
    listener.start();
  }
}

// ---------- Guía sobre la cámara ----------

function layoutOverlay() {
  if (!video.videoWidth) return;
  const { clientWidth: W, clientHeight: H } = $('stage');
  const scale = Math.min(W / video.videoWidth, H / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  Object.assign(overlay.style, { left: `${(W - w) / 2}px`, top: `${(H - h) / 2}px`, width: `${w}px`, height: `${h}px` });
  drawOverlay();
}

function svg(tag, attrs) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function drawOverlay() {
  const w = parseFloat(overlay.style.width), h = parseFloat(overlay.style.height);
  if (!w) return;
  const g = geometry(), nodes = [];
  const { top, bottom } = slotCenters(g, settings.n);
  const debug = settings.debug && !adjusting && lastReading?.top.length === settings.n ? lastReading : null;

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
    for (const key of CORNERS) {
      nodes.push(svg('circle', { class: 'handle', 'data-corner': key, cx: g[key].x * w, cy: g[key].y * h, r: 26 }));
    }
  }
  overlay.replaceChildren(...nodes);
}

let drag = null;
overlay.addEventListener('pointerdown', (event) => {
  const corner = event.target.dataset?.corner;
  if (!adjusting || !corner) return;
  const box = overlay.getBoundingClientRect(), p = geometry()[corner];
  // Se conserva la distancia al dedo para que la esquina no salte al tocarla.
  drag = { corner, dx: p.x - (event.clientX - box.left) / box.width, dy: p.y - (event.clientY - box.top) / box.height };
  overlay.setPointerCapture(event.pointerId);
});
overlay.addEventListener('pointermove', (event) => {
  if (!drag) return;
  const box = overlay.getBoundingClientRect();
  const clamp = (v) => Math.min(0.99, Math.max(0.01, v));
  const g = structuredClone(geometry());
  g[drag.corner] = {
    x: clamp((event.clientX - box.left) / box.width + drag.dx),
    y: clamp((event.clientY - box.top) / box.height + drag.dy),
  };
  // Las filas están separadas unas 1,25 alturas de botella (proporción de la caja del juego).
  g.h = Math.min(0.45, Math.max(0.05, (g.bl.y + g.br.y - g.tl.y - g.tr.y) / 2 / 1.25));
  settings.geometry = g;
  drawOverlay();
});
for (const type of ['pointerup', 'pointercancel']) overlay.addEventListener(type, () => { drag = null; });

// ---------- Lectura ----------

function read(frame) {
  lastReading = readBottles(frame, geometry(), settings.n);
  const total = 2 * settings.n;
  setChip('view-state', `Botellas a la vista: ${lastReading.visible} de ${total}`, lastReading.visible < total);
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
  if (busy || adjusting || !playing) return;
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
    if (!finished) answerTimer = setTimeout(() => showAnswer(''), 2500);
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
    if (busy || adjusting || document.visibilityState !== 'visible') continue;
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

// ---------- Controles ----------

function setAdjusting(on) {
  adjusting = on;
  $('adjust-bar').hidden = !on;
  $('controls').hidden = on;
  if (on) { listener.stop(); showAnswer(''); } else resumeListening();
  drawOverlay();
}

$('start').addEventListener('click', async () => {
  $('start').disabled = true;
  $('start-error').textContent = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    await enterLandscape();
    await startCamera(video);
  } catch (error) {
    $('start-error').textContent = error.name === 'NotAllowedError'
      ? 'La app necesita permiso para usar la cámara. Habilítalo en la configuración del sitio y vuelve a intentarlo.'
      : 'No se pudo abrir la cámara. Verifica que ninguna otra app la esté usando y que la página se abra con HTTPS.';
    $('start').disabled = false;
    return;
  }
  playing = true;
  document.body.classList.add('playing');
  for (const id of ['status', 'controls']) $(id).hidden = false;
  $('welcome').hidden = true;
  keepAwake();
  layoutOverlay();
  monitor();
  busy = true;
  await speak('Listo. Pregunten cuando quieran.');
  busy = false;
  resumeListening();
});

$('ask').addEventListener('click', ask);
$('adjust-open').addEventListener('click', () => { if (!busy) setAdjusting(true); });
$('adjust-save').addEventListener('click', () => {
  settings.geometry = geometry();
  settings.fixed = true;
  save();
  setAdjusting(false);
});
$('detect').addEventListener('click', () => {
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

$('settings-open').addEventListener('click', () => {
  if (busy) return;
  listener.stop();
  $('set-phrase').value = settings.phrase;
  $('set-n').value = settings.n;
  $('set-debug').checked = settings.debug;
  $('settings').returnValue = '';
  $('settings').showModal();
});
$('settings').addEventListener('close', () => {
  if ($('settings').returnValue === 'save') {
    const n = Number($('set-n').value);
    if (n !== settings.n) { settings.fixed = false; lastReading = null; }
    settings.n = n;
    settings.phrase = $('set-phrase').value.trim() || DEFAULT_PHRASE;
    settings.debug = $('set-debug').checked;
    save();
    showPhrase();
    drawOverlay();
  }
  resumeListening();
});

const showPhrase = () => { $('phrase-hint').textContent = `“${settings.phrase}”`; };
showPhrase();

for (const type of ['resize', 'loadedmetadata']) video.addEventListener(type, layoutOverlay);
addEventListener('resize', layoutOverlay);

document.addEventListener('visibilitychange', async () => {
  if (!playing) return;
  if (document.visibilityState !== 'visible') { listener.stop(); return; }
  keepAwake();
  try {
    if (!isCameraLive(video)) await startCamera(video);
    else await video.play();
  } catch { setChip('view-state', 'Cámara detenida: recarga la página', true); }
  resumeListening();
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
