import test from 'node:test';
import assert from 'node:assert/strict';
import { assign, detectGeometry, readBottles } from '../js/vision.js';
import { COLORS, drawScene } from './scene.js';

const N = 10;
const SECRET = Object.keys(COLORS);
const hits = (row) => row.filter((c, i) => c === SECRET[i]).length;
function analyze(top, options, n = N, secret = SECRET) {
  const img = drawScene(top, secret, options);
  const geometry = detectGeometry(img, n);
  assert.ok(geometry, 'debe localizar las dos filas');
  return readBottles(img, geometry, n);
}

test('la asignación minimiza el coste total', () => {
  assert.deepEqual(assign([[4, 1, 3], [2, 0, 5], [3, 2, 2]]), [1, 0, 2]);
});

test('reconoce el final del juego', () => {
  const r = analyze(SECRET);
  assert.ok(r.ok, r.reason);
  assert.equal(r.count, N);
});

test('cuenta bien muchas permutaciones, con botellas descentradas', () => {
  let seed = 3;
  for (let round = 0; round < 25; round++) {
    const row = [...SECRET];
    for (let i = N - 1; i > round % 9; i--) {
      seed = (seed * 48271) % 2147483647;
      const j = seed % (i + 1);
      [row[i], row[j]] = [row[j], row[i]];
    }
    const r = analyze(row, { jitter: 4 });
    assert.ok(r.ok, `${r.reason} en ${row}`);
    assert.equal(r.count, hits(row), row.join());
  }
});

test('soporta cambios de luz, ruido y posición', () => {
  const row = [...SECRET];
  [row[0], row[4], row[9]] = [row[4], row[9], row[0]];
  for (const options of [
    { gain: [0.5, 0.5, 0.5] }, { gain: [1, 0.92, 0.75] }, { gain: [0.8, 0.95, 1.05] }, { noise: 12 }, { x0: 190 },
  ]) {
    const r = analyze(row, options);
    assert.ok(r.ok, `${r.reason} con ${JSON.stringify(options)}`);
    assert.equal(r.count, 7);
  }
});

test('no da un número si una mano tapa una botella o falta alguna', () => {
  assert.equal(analyze(SECRET, { cover: 6 }).ok, false);
  for (let i = 0; i < N; i++) {
    const row = [...SECRET];
    row[i] = null;
    assert.equal(analyze(row).ok, false, `falta ${SECRET[i]}`);
  }
});

test('no inventa botellas donde no las hay', () => {
  assert.equal(detectGeometry(drawScene(Array(N).fill(null), Array(N).fill(null)), N), null);
});

test('admite otra cantidad de botellas', () => {
  const secret = SECRET.slice(0, 6);
  const r = analyze([secret[1], secret[0], ...secret.slice(2)], {}, 6, secret);
  assert.ok(r.ok, r.reason);
  assert.equal(r.count, 4);
});
