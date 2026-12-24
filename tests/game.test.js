import test from 'node:test';
import assert from 'node:assert/strict';
import { answerFor, createConsensus } from '../js/game.js';
import { matchesPhrase } from '../js/voice.js';

test('textos de respuesta', () => {
  assert.equal(answerFor(0, 10), 'No coincide ninguna botella. El juego continúa.');
  assert.equal(answerFor(1, 10), 'Coincide 1 botella. El juego continúa.');
  assert.equal(answerFor(6, 10), 'Coinciden 6 botellas. El juego continúa.');
  assert.equal(answerFor(10, 10), '¡Coinciden las 10! El juego terminó.');
});

test('el consenso exige lecturas idénticas y seguidas', () => {
  const add = createConsensus(3);
  const a = { ok: true, mapping: [0, 1] }, b = { ok: true, mapping: [1, 0] };
  assert.equal(add(a), null);
  assert.equal(add(a), null);
  assert.equal(add(b), null);
  assert.equal(add(b), null);
  assert.equal(add({ ok: false }), null);
  assert.equal(add(a), null);
  assert.equal(add(a), null);
  assert.equal(add(a), a);
});

test('reconoce la frase de control y sus variantes', () => {
  for (const t of ['¿Cuántas coinciden?', 'a ver cuantas coinciden ahora', 'cuantos coincide', 'Cuántas están bien', 'cuántas hay']) {
    assert.ok(matchesPhrase(t), t);
  }
  for (const t of ['', 'cuántas', 'coinciden', 'pon la roja aquí', 'cuánto falta']) assert.ok(!matchesPhrase(t), t);
});

test('una frase personalizada desactiva las variantes', () => {
  assert.ok(matchesPhrase('oye árbitro revisa por favor', 'Árbitro, revisa'));
  assert.ok(!matchesPhrase('cuántas hay', 'Árbitro, revisa'));
});
