// Cámara, pantalla completa en horizontal y pantalla siempre encendida.

const PROCESS_WIDTH = 640;
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let wakeLock = null;

export async function startCamera(video, facing) {
  stopCamera(video);
  video.srcObject = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing === 'front' ? 'user' : 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  await video.play();
}

export function stopCamera(video) {
  video.srcObject?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}

export const isCameraLive = (video) =>
  video.srcObject?.getVideoTracks().some((t) => t.readyState === 'live') ?? false;

// Fotograma actual reducido, o null si aún no hay imagen.
export function grabFrame(video) {
  if (!video.videoWidth || video.readyState < 2) return null;
  canvas.width = PROCESS_WIDTH;
  canvas.height = Math.round((PROCESS_WIDTH * video.videoHeight) / video.videoWidth);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// Ambas son mejoras opcionales: si el navegador no las permite, la app sigue funcionando.
export async function enterLandscape() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
  } catch { /* no disponible */ }
}

export async function keepAwake() {
  try {
    if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* no disponible */ }
}
