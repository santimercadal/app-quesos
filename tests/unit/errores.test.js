// Pruebas de mensajeAmigable() y del mapeo de errores de js/core.js.
// Ejecutar: node --test "tests/unit/*.test.js"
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
    console: { log: noop, warn: noop, error: noop }, setTimeout, clearTimeout, setInterval, clearInterval, Intl, URL, AbortController, crypto: globalThis.crypto,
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
  return sandbox;
}

const core = cargarCore();

test('mensajes de negocio pasan sin cambios', () => {
  for (const m of ['Fecha inválida', 'No autorizado', 'Ese emoji no está en la lista', 'Stock insuficiente de Mozzarella']) {
    assert.equal(core.mensajeAmigable(m), m);
  }
});

test('errores internos de Postgres se mapean a mensaje amable', () => {
  const amable = 'Hubo un problema al guardar. Probá de nuevo; si sigue, avisale al encargado.';
  for (const m of [
    'duplicate key value violates unique constraint "x"',
    'null value in column "monto" violates not-null constraint',
    'column "foo" does not exist',
    'invalid input syntax for type uuid: "a"',
    'permission denied for table pedidos',
    'canceling statement due to statement timeout',
  ]) assert.equal(core.mensajeAmigable(m), amable, m);
});

test('errores de red y sesión', () => {
  assert.equal(core.mensajeAmigable('TypeError: Failed to fetch'), 'Sin conexión. Revisá la señal y probá de nuevo.');
  assert.equal(core.mensajeAmigable('Load failed'), 'Sin conexión. Revisá la señal y probá de nuevo.');
  assert.equal(core.mensajeAmigable('JWT expired'), 'La sesión venció. Volvé a entrar.');
});

test('_errorApi conserva el original para _esDesconocida y oculta lo interno', () => {
  const e = core._errorApi({ message: 'function api(x) does not exist', code: '42883' }, false, 'getX');
  assert.match(e.message, /avisale al encargado/);
  assert.equal(e.original, 'function api(x) does not exist');
  const d = core._errorApi({ message: 'Acción no reconocida: foo', code: 'P0001' }, false, 'foo');
  assert.equal(core._esDesconocida(d), true);
  assert.equal(core._esDesconocida(new Error('otra cosa')), false);
});
