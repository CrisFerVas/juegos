// Examen del buscador de Especificaciones (nº 290), sin navegador: si un cambio lo empeora, falla aquí.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, ask, excerpt } from '../../js/project/specsearch.js';
import { DOCS, EXAM, CONTROL } from '../fixtures/specexam.mjs';

const index = await buildIndex(DOCS);
const shown = (h) => excerpt(h.x.t, h.marks, 460).map((p) => p.t).join('');

test('Buscador de Especificaciones: el párrafo correcto sale el primero y el dato se ve', () => {
  const count = { asked: 0, first: 0, top3: 0, sure: 0, data: 0, absent: 0, honest: 0 };
  for (const [q, id, data] of [...EXAM, ...CONTROL]) {
    const r = ask(index, q);
    if (!id) {
      count.absent++;
      if (!r.sure) count.honest++;
      continue;
    }
    count.asked++;
    const at = r.hits.findIndex((h) => h.x.id === id);
    if (at === 0) count.first++;
    if (at >= 0 && at < 3) count.top3++;
    if (at === 0 && r.sure) count.sure++;
    if (at >= 0 && shown(r.hits[at]).includes(data)) count.data++;
  }
  const info = JSON.stringify(count);
  assert.ok(count.first / count.asked >= 0.95, info);
  assert.ok(count.top3 / count.asked >= 0.99, info);
  assert.ok(count.sure / count.asked >= 0.88, info);
  assert.ok(count.data / count.asked >= 0.97, info);
  assert.ok(count.honest / count.absent >= 0.9, info);
});

test('Buscador de Especificaciones: siglas del propio documento, preguntas seguidas y frase señalada', () => {
  const first = (q, before) => ask(index, q, before).hits[0];
  assert.match(first('bandeja de la UMA').x.id, /^uma$/);
  assert.equal(first('¿Y en exteriores?', 'aislamiento de tuberías de refrigerante').x.id, 'aistub');
  const key = (h) => excerpt(h.x.t, h.marks, 460).filter((p) => p.key).map((p) => p.t).join('');
  assert.match(key(first('¿Cada cuánto se cambian los filtros?')), /^Los filtros se cambiarán.*seis meses\.$/);
  assert.match(key(first('¿Cuánto aire mueven los ventiladores de emergencia?')), /60 m³\/s/, 'el dato de la frase siguiente entra');
  const on = excerpt(first('espesor del aislamiento de ductos').x.t, first('espesor del aislamiento de ductos').marks, 460).filter((p) => p.on).map((p) => p.t);
  assert.ok(on.includes('38 mm') && !on.includes('24 kg/m³'), on.join('|'));
});
