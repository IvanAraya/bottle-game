// Reconocimiento de la frase de control y respuesta hablada.

export const DEFAULT_PHRASE = '¿Cuántas coinciden?';
const VARIANTS = ['cuántas hay', 'cuántas están bien', 'cuántas botellas coinciden', 'cuántas son iguales'];

export function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

// Tolera errores habituales de transcripción ("cuantos coincide").
const similar = (a, b) => editDistance(a, b) <= (b.length >= 7 ? 2 : b.length >= 5 ? 1 : 0);

// Las variantes solo valen con la frase original: si se personaliza, se respeta tal cual.
export function matchesPhrase(transcript, phrase = DEFAULT_PHRASE) {
  const words = normalize(transcript).split(' ');
  const target = normalize(phrase) || normalize(DEFAULT_PHRASE);
  const targets = target === normalize(DEFAULT_PHRASE) ? [target, ...VARIANTS.map(normalize)] : [target];
  return targets.some((t) => {
    const wanted = t.split(' ');
    return words.some((_, i) => wanted.every((w, k) => words[i + k] !== undefined && similar(words[i + k], w)));
  });
}

// Escucha continua. onState recibe: 'listening' | 'paused' | 'offline' | 'denied' | 'unsupported'.
export function createListener({ getPhrase, onPhrase, onState }) {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!Recognition) {
    onState('unsupported');
    return { start() {}, stop() {} };
  }
  let wanted = false, current = null, timer = 0, delay = 300;

  function launch() {
    clearTimeout(timer);
    if (!wanted || current) return;
    const rec = new Recognition();
    current = rec;
    rec.lang = /^es\b/i.test(navigator.language) ? navigator.language : 'es-US';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onstart = () => { if (wanted && rec === current) onState('listening'); };
    rec.onresult = (event) => {
      if (!wanted || rec !== current) return;
      delay = 300;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if ([...event.results[i]].some((alt) => matchesPhrase(alt.transcript, getPhrase()))) {
          stop();
          onPhrase();
          return;
        }
      }
    };
    rec.onerror = ({ error }) => {
      if (rec !== current) return;
      if (error === 'not-allowed' || error === 'service-not-allowed') { wanted = false; onState('denied'); }
      else if (error !== 'no-speech' && error !== 'aborted') {
        delay = Math.min(delay * 2, 10000);
        if (error === 'network') onState('offline');
      }
    };
    // Chrome corta la escucha tras cada silencio: se reanuda mientras haga falta.
    rec.onend = () => {
      if (rec !== current) return;
      current = null;
      if (wanted) timer = setTimeout(launch, delay);
    };
    try { rec.start(); } catch { current = null; timer = setTimeout(launch, 1000); }
  }

  function stop() {
    wanted = false;
    clearTimeout(timer);
    const rec = current;
    current = null;
    try { rec?.abort(); } catch { /* ya estaba detenido */ }
    onState('paused');
  }

  return { start() { wanted = true; launch(); }, stop };
}

function spanishVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => /^es/i.test(v.lang));
  const rank = (v) => ['es-us', 'es-419', 'es-mx'].indexOf(v.lang.toLowerCase().replace('_', '-'));
  return voices.sort((a, b) => (rank(b) >= 0) - (rank(a) >= 0) || rank(a) - rank(b))[0];
}

// Habla y espera a terminar. El límite de tiempo cubre los casos en que Android no avisa del final.
export function speak(text) {
  return new Promise((resolve) => {
    if (!globalThis.speechSynthesis) { resolve(); return; }
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = spanishVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? 'es-US';
    const timer = setTimeout(resolve, 3000 + text.length * 110);
    utterance.onend = utterance.onerror = () => { clearTimeout(timer); resolve(); };
    speechSynthesis.speak(utterance);
  });
}
