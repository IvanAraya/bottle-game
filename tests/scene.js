// Escena sintética con los colores medidos en botellas reales.
export const COLORS = {
  ambar: [255, 188, 62], rosa: [240, 140, 150], rojo: [215, 25, 25], petroleo: [80, 150, 140],
  amarillo: [225, 225, 20], morado: [55, 25, 145], magenta: [205, 10, 105], naranja: [250, 100, 15],
  celeste: [50, 155, 215], verde: [60, 190, 75],
};
const WIDTH = 640, HEIGHT = 360, H = 88, STEP = 42;

export function drawScene(top, bottom, { x0 = 95, gain = [1, 1, 1], noise = 0, jitter = 0, cover = null } = {}) {
  const px = new Float32Array(WIDTH * HEIGHT * 3);
  const rect = (x, y, w, h, c) => {
    for (let j = Math.max(0, y | 0); j < Math.min(HEIGHT, y + h); j++) {
      for (let i = Math.max(0, x | 0); i < Math.min(WIDTH, x + w); i++) px.set(c, (j * WIDTH + i) * 3);
    }
  };
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  rect(0, 0, WIDTH, HEIGHT, [70, 80, 85]);
  rect(x0 - STEP * 0.5, 164, STEP * top.length, 114, [215, 200, 175]);
  const bottle = (cx, cy, c) => {
    for (let j = 0; j < H; j++) {
      const t = j / H;
      const half = t < 0.1 ? 11 : t < 0.2 ? 9 : t < 0.55 ? 9 + (t - 0.2) * 22 : t < 0.8 ? 16.7 - (t - 0.55) * 12 : 17;
      rect(cx - half, cy - H / 2 + j, 2 * half, 1, c.map((v) => v * (1.05 - 0.12 * t)));
    }
  };
  top.forEach((k, i) => k && bottle(x0 + i * STEP + (random() - 0.5) * 2 * jitter, 119, COLORS[k]));
  bottom.forEach((k, i) => k && bottle(x0 + i * STEP, 228, COLORS[k].map((v) => v * 0.93)));
  if (cover) rect(x0 + cover * STEP - 24, 60, 48, 110, [195, 150, 125]);
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    for (let k = 0; k < 3; k++) data[i * 4 + k] = px[i * 3 + k] * gain[k] + (random() - 0.5) * 2 * noise;
    data[i * 4 + 3] = 255;
  }
  return { data, width: WIDTH, height: HEIGHT };
}
