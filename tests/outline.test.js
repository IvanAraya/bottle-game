import test from 'node:test';
import assert from 'node:assert/strict';
import { GUIDE_LINE, geometryFromTopRow, outlineMask } from '../js/outline.js';
import { DEFAULT_GEOMETRY, detectGeometry, readBottles } from '../js/vision.js';
import { COLORS, drawScene } from './scene.js';

const ROW = Object.keys(COLORS);

test('los contornos son binarios y muestran la fila de arriba', () => {
  const { mask } = outlineMask(drawScene(ROW, ROW));
  assert.ok(mask.every((v) => v === 0 || v === 1));
  assert.ok(mask.some((v) => v === 1));
});

test('los contornos no dependen de la fila secreta', () => {
  // La escena tiene la caja algo más arriba que la línea guía, como en un encuadre imperfecto.
  const a = outlineMask(drawScene(ROW, ROW)), b = outlineMask(drawScene(ROW, [...ROW].reverse()));
  assert.deepEqual(a.mask, b.mask);
  assert.ok(a.mask.slice(Math.floor(a.height * GUIDE_LINE) * a.width).every((v) => v === 0));
});

test('la fila de la caja se deduce de la superior', () => {
  const g = geometryFromTopRow(DEFAULT_GEOMETRY.tl, DEFAULT_GEOMETRY.tr, 10, 16 / 9);
  for (const key of ['bl', 'br']) {
    assert.ok(Math.abs(g[key].x - DEFAULT_GEOMETRY[key].x) < 0.02);
    assert.ok(Math.abs(g[key].y - DEFAULT_GEOMETRY[key].y) < 0.03);
  }
  const img = drawScene(ROW, ROW), found = detectGeometry(img, 10);
  const r = readBottles(img, geometryFromTopRow(found.tl, found.tr, 10, 16 / 9), 10);
  assert.ok(r.ok, r.reason);
  assert.equal(r.count, 10);
});
