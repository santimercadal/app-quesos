// Pruebas de helpers puros de js/core.js. Carga el archivo en un contexto vm con
// stubs mínimos (sin DOM real, sin red). Ejecutar: node --test "tests/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.resolve(__dirname, '..', '..');

function cargarCore() {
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
  // El cliente falso instala window.supabase.createClient (sin red).
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'tests', 'fake_supabase.js'), 'utf8'), sandbox, { filename: 'fake_supabase.js' });
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'core.js'), 'utf8'), sandbox, { filename: 'core.js' });
  return sandbox;
}

const core = cargarCore();

test('esc() escapa & < > " y apóstrofo', () => {
  assert.equal(core.esc('<b a="x">Fede D\'Angelo & Cía</b>'), '&lt;b a=&quot;x&quot;&gt;Fede D&#39;Angelo &amp; Cía&lt;/b&gt;');
  assert.equal(core.esc(null), '');
  assert.equal(core.esc(undefined), '');
  assert.equal(core.esc(0), '0');
});

test('esc() no vuelve a escapar texto limpio', () => {
  assert.equal(core.esc('Doña Marta Pérez'), 'Doña Marta Pérez');
});

test('escJS() escapa para onclick (JS primero, HTML después)', () => {
  assert.equal(core.escJS("D'Angelo"), 'D\\&#39;Angelo');
  assert.equal(core.escJS('a\\b'), 'a\\\\b');
});

test('iniciales()', () => {
  assert.equal(core.iniciales('Doña Marta Pérez'), 'DM');
  assert.equal(core.iniciales('almacén'), 'A');
  assert.equal(core.iniciales('  fede   d\'angelo '), 'FD');
  assert.equal(core.iniciales(''), '–');
  assert.equal(core.iniciales(null), '–');
});

test('$$() formatea pesos con separador de miles y sin decimales', () => {
  assert.equal(core.$$(0), '$0');
  assert.equal(core.$$(1234), '$1.234');
  assert.equal(core.$$(1234567), '$1.234.567');
  assert.equal(core.$$('520'), '$520');
  assert.equal(core.$$(1234.6), '$1.235');
});

test('hoy() devuelve YYYY-MM-DD de America/Montevideo', () => {
  const h = core.hoy();
  assert.match(h, /^\d{4}-\d{2}-\d{2}$/);
  const esperado = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' }).format(new Date());
  assert.equal(h, esperado);
});

test('fmtFecha() invierte a dd/mm/aaaa', () => {
  assert.equal(core.fmtFecha('2026-12-19'), '19/12/2026');
  assert.equal(core.fmtFecha(''), '');
  assert.equal(core.fmtFecha(null), '');
});

test('nombreCompleto() une nombre y apellido sin dobles espacios', () => {
  assert.equal(core.nombreCompleto({ nombre: 'Fede', apellido: "D'Angelo" }), "Fede D'Angelo");
  assert.equal(core.nombreCompleto({ nombre: 'Almacén El Gaucho', apellido: '' }), 'Almacén El Gaucho');
});

test('el cliente falso responde a rpc sin red', async () => {
  const sb = vm.runInContext('sb', core);
  const r = await sb.rpc('api', { accion: 'getSesion', p: {} });
  assert.equal(r.error, null);
  assert.equal(r.data.rol, 'admin');
  const x = await sb.rpc('api', { accion: 'noExiste', p: {} });
  assert.equal(x.error.message, 'Acción desconocida: noExiste');
});
