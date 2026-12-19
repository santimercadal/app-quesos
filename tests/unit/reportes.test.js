// Pruebas de los calculos puros de js/reportes.js (sin DOM ni red).
// Ejecutar: node --test "tests/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.resolve(__dirname, '..', '..');

function cargar() {
  const noop = () => {};
  const elemento = () => new Proxy(function () {}, {
    get: (_, k) => (k === 'classList' ? { add: noop, remove: noop, contains: () => false, toggle: noop } : k === 'style' ? {} : k === 'dataset' ? {} : noop),
    set: () => true,
  });
  const sandbox = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, Intl, URL, AbortController, crypto: globalThis.crypto,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop, key: () => null, length: 0 },
    document: {
      getElementById: elemento, querySelector: elemento, querySelectorAll: () => [], createElement: elemento,
      addEventListener: noop, body: elemento(), documentElement: elemento(),
    },
    navigator: { onLine: true },
    location: { reload: noop },
    matchMedia: () => ({ matches: false, addEventListener: noop }),
  };
  sandbox.window = sandbox;
  sandbox.addEventListener = noop;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'tests', 'fake_supabase.js'), 'utf8'), sandbox, { filename: 'fake_supabase.js' });
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'reportes.js'), 'utf8'), sandbox, { filename: 'reportes.js' });
  return sandbox;
}

const R = cargar();
// Los objetos creados dentro del vm tienen otro prototipo: se normalizan para deepEqual.
const plano = (v) => JSON.parse(JSON.stringify(v));

test('_calcFiado: suma lo que quedó a cuenta y el porcentaje', () => {
  const f = R._calcFiado([
    { total: 1000, monto_pagado: 1000 },
    { total: 500, monto_pagado: 200 },
    { total: 500, monto_pagado: 0 },
    { total: 300, monto_pagado: null },   // sin dato: no cuenta como fiado
  ]);
  assert.equal(f.total, 2300);
  assert.equal(f.fiado, 800);
  assert.equal(f.cobrado, 1500);
  assert.equal(f.n, 2);
  assert.equal(f.pct, 35);
  assert.equal(f.pctCobrado, 65);
});

test('_calcFiado: sin ventas no divide por cero', () => {
  const f = R._calcFiado([]);
  assert.deepEqual(plano(f), { total: 0, cobrado: 0, fiado: 0, n: 0, pct: 0, pctCobrado: 0 });
  assert.equal(R._calcFiado(undefined).total, 0);
});

test('_calcDiaSemana: menos de 14 días no calcula', () => {
  assert.equal(R._calcDiaSemana([], '2026-03-02', '2026-03-14'), null);
});

test('_calcDiaSemana: promedio por día de la semana contando los días en cero', () => {
  // 2026-03-02 es lunes; 14 días = 2 de cada día de la semana.
  const pedidos = [
    { fecha: '2026-03-02', total: 100 },   // lunes
    { fecha: '2026-03-09', total: 300 },   // lunes
    { fecha: '2026-03-07', total: 1000 },  // sábado (el otro sábado no vende: cuenta 0)
    { fecha: '2026-03-20', total: 999 },   // fuera del rango: se ignora
  ];
  const d = R._calcDiaSemana(pedidos, '2026-03-02', '2026-03-15');
  const por = Object.fromEntries(d.dias.map(z => [z.dow, z]));
  assert.equal(d.dias.length, 7);
  assert.equal(d.dias[0].dow, 1);          // arranca en lunes
  assert.equal(por[1].ocurrencias, 2);
  assert.equal(por[1].prom, 200);
  assert.equal(por[6].prom, 500);          // 1000 / 2 sábados
  assert.equal(por[3].prom, 0);
  assert.equal(d.mejor, 6);
  assert.equal(d.max, 500);
});

test('_calcDiaSemana: rango sin ventas no marca mejor día', () => {
  const d = R._calcDiaSemana([], '2026-03-02', '2026-03-15');
  assert.equal(d.mejor, -1);
  assert.equal(d.max, 0);
});

test('_calcTopDeudores: ordena de mayor a menor, ignora neto <= 0 y limita', () => {
  const contactos = [
    { contacto: 'A', neto: 100 }, { contacto: 'B', neto: -50 }, { contacto: 'C', neto: 0 },
    { contacto: 'D', neto: 900 }, { contacto: 'E', neto: 300 }, { contacto: 'F', neto: 50 },
    { contacto: 'G', neto: 700 },
  ];
  const t = R._calcTopDeudores(contactos, 3);
  assert.deepEqual(plano(t.lista.map(c => c.contacto)), ['D', 'G', 'E']);
  assert.equal(t.resto, 2);
  assert.equal(t.cantidad, 5);
  assert.equal(t.total, 2050);
  const vacio = R._calcTopDeudores([{ contacto: 'X', neto: -5 }], 5);
  assert.equal(vacio.lista.length, 0);
  assert.equal(vacio.resto, 0);
  assert.equal(R._calcTopDeudores(null, 5).total, 0);
});

test('_calcLoImportante: solo frases con datos y máximo 3', () => {
  assert.deepEqual(plano(R._calcLoImportante({ fiado: { fiado: 0 }, porGanancia: [], sinCosto: [] })), []);
  const f = R._calcLoImportante({
    fiado: { fiado: 1500, pct: 20 }, porGanancia: [{ nombre: 'Queso', ganancia: 800 }],
    sinCosto: ['X', 'Y'], sinCatalogo: false,
    mejor: { f: '2026-03-02', label: '02', total: 100 }, agrupado: false, cantSerie: 10,
  });
  assert.equal(f.length, 3);
  assert.match(f[0], /fiado/);
  assert.match(f[1], /Queso/);
  assert.match(f[2], /2 productos sin costo/);
});

test('_fraseCmp: más, menos, igual y sin dato anterior', () => {
  assert.match(R._fraseCmp(150, 100), /50% más/);
  assert.match(R._fraseCmp(50, 100), /50% menos/);
  assert.match(R._fraseCmp(100, 100), /lo mismo/);
  assert.equal(R._fraseCmp(100, 0), '');
});
