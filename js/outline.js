// Imagen para encuadrar sin revelar la solución.
//
// Mostrar grises, o incluso contornos, de la fila secreta permitiría deducir colores: cada uno
// destaca distinto contra la caja. Por eso solo se dibujan contornos por encima de la línea guía,
// donde se apoya el borde superior de la caja. De lo que hay debajo no sale ningún dato.
import { colorDistance, rgbToLab } from './vision.js';

export const GUIDE_LINE = 0.48; // altura de la línea guía, como fracción de la imagen
const BLOCK = 3; // se promedian bloques para que el ruido de la cámara no parezca contorno
const EDGE_THRESHOLD = 0.045;

// Devuelve { mask, width, height, brightness }: mask vale 1 en los bordes y 0 en el resto;
// brightness (0..255) es el brillo medio de la parte visible.
export function outlineMask(img) {
  const width = Math.floor(img.width / BLOCK), height = Math.floor(img.height / BLOCK);
  const visibleRows = Math.floor(height * GUIDE_LINE);
  const blocks = new Float32Array(width * visibleRows * 3);
  let total = 0;
  for (let y = 0; y < visibleRows; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let dy = 0; dy < BLOCK; dy++) {
        for (let dx = 0; dx < BLOCK; dx++) {
          const i = ((y * BLOCK + dy) * img.width + x * BLOCK + dx) * 4;
          for (let k = 0; k < 3; k++) sum[k] += img.data[i + k];
        }
      }
      for (let k = 0; k < 3; k++) {
        blocks[(y * width + x) * 3 + k] = sum[k] / BLOCK ** 2;
        total += sum[k] / BLOCK ** 2;
      }
    }
  }
  // Con poca luz se aclara la imagen antes de buscar bordes; si no, la pantalla quedaría negra.
  const brightness = total / blocks.length;
  const gain = Math.min(5, Math.max(1, 100 / Math.max(1, brightness)));
  const labs = Array.from({ length: width * visibleRows }, (_, i) =>
    rgbToLab(...[0, 1, 2].map((k) => Math.min(255, Math.round(blocks[i * 3 + k] * gain)))));
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < visibleRows - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const i = y * width + x;
      if (colorDistance(labs[i], labs[i + 1]) > EDGE_THRESHOLD
        || colorDistance(labs[i], labs[i + width]) > EDGE_THRESHOLD) mask[i] = 1;
    }
  }
  return { mask, width, height, brightness };
}

// Deduce la fila de la caja a partir de la superior, con las proporciones reales del juego.
// Permite el ajuste manual sin tener que mostrar la fila secreta. aspect = ancho / alto.
export function geometryFromTopRow(tl, tr, n, aspect) {
  const dx = (tr.x - tl.x) * aspect, dy = tr.y - tl.y;
  const step = Math.hypot(dx, dy) / (n - 1);
  const drop = 2.65 * step;
  const length = Math.hypot(dx, dy) || 1;
  const below = (p) => ({ x: p.x - ((dy / length) * drop) / aspect, y: p.y + (dx / length) * drop });
  return { tl, tr, bl: below(tl), br: below(tr), h: 2.08 * step };
}
