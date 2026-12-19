// Pruebas de los helpers puros de js/boletas.js (búsqueda de boletas sin servidor nuevo).
// Ejecutar: node --test "tests/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.resolve(__dirname, '..', '..');
const sandbox = { console, Intl, Date };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'boletas.js'), 'utf8'), sandbox, { filename: 'boletas.js' });

const LISTA = [
  { pedido_id: 'P-20261218-153012-4821', cliente: 'Doña Marta' },
  { pedido_id: 'P-20261217-101500-0042', cliente: "Fede D'Angelo" },
  { pedido_id: 'P-20261216-090000-1111', cliente: '' },
  { pedido_id: 'P-20261215-080000-2222', cliente: 'PEDRO   Pérez' },
];
const ids = (l) => l.map((p) => p.pedido_id);

test('normTxt: sin tildes, minúsculas y espacios simples', () => {
  assert.equal(sandbox.normTxt('  Doña   MARTA '), 'dona marta');
  assert.equal(sandbox.normTxt(null), '');
  assert.equal(sandbox.normTxt('Pérez'), 'perez');
});

test('filtrarBoletasLocal: sin texto devuelve todo (copia)', () => {
  const r = sandbox.filtrarBoletasLocal(LISTA, '');
  assert.deepEqual(ids(r), ids(LISTA));
  assert.notEqual(r, LISTA);
  assert.equal(sandbox.filtrarBoletasLocal(LISTA, '   ').length, LISTA.length);
});

test('filtrarBoletasLocal: tildes y mayúsculas ("dona" encuentra "Doña")', () => {
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, 'dona')), ['P-20261218-153012-4821']);
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, 'DOÑA mar')), ['P-20261218-153012-4821']);
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, 'perez')), ['P-20261215-080000-2222']);
});

test('filtrarBoletasLocal: apóstrofo', () => {
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, "d'angelo")), ['P-20261217-101500-0042']);
});

test('filtrarBoletasLocal: número de venta parcial', () => {
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, '4821')), ['P-20261218-153012-4821']);
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, 'p-202612')).length, 4);
  assert.deepEqual(ids(sandbox.filtrarBoletasLocal(LISTA, '1111')), ['P-20261216-090000-1111']);
});

test('filtrarBoletasLocal: sin coincidencias y comodines tomados como texto', () => {
  assert.equal(sandbox.filtrarBoletasLocal(LISTA, 'zzz').length, 0);
  assert.equal(sandbox.filtrarBoletasLocal(LISTA, '%').length, 0);
});
