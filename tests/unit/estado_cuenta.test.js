// Pruebas de helpers puros de js/core.js. Carga el archivo en un contexto vm con
// stubs mínimos (sin DOM real, sin red). Ejecutar: node --test "tests/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.resolve(__dirname, '..', '..');

function cargarCuenta() {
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
  vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'deudas.js'), 'utf8'), sandbox, { filename: 'deudas.js' });
  return sandbox;
}


const c = cargarCuenta();
// El texto sale con espacio fino/normal según la versión de ICU: normalizamos.
const n = s => String(s).replace(/\s/g, ' ');

const venta = (fecha, total, pagado, saldo, extra) => Object.assign(
  { tipo: 'venta', fecha, id: 'P' + fecha, descripcion: 'Venta', delta: total - pagado, total, pagado, items: [], saldo }, extra);

test('venta cobrada en el momento: importe neutro, sin signo', () => {
  const f = c.cuentaFila(venta('2026-12-10', 3000, 3000, 0));
  assert.equal(f.etiqueta, 'Compra');
  assert.equal(f.tono, 'neutro');
  assert.equal(n(f.monto), '$3.000');
  assert.equal(f.caption, 'pagó en el momento');
});

test('venta parcial: suma solo lo que quedó a cuenta', () => {
  const f = c.cuentaFila(venta('2026-12-10', 3000, 1000, 2000));
  assert.equal(f.tono, 'deuda');
  assert.equal(n(f.monto), '+ $2.000');
  assert.equal(f.caption, 'a cuenta');
  assert.equal(n(f.extra), 'Total $3.000 · pagó $1.000');
  const g = c.cuentaFila(venta('2026-12-10', 3000, 0, 3000));
  assert.equal(n(g.monto), '+ $3.000');
  assert.equal(g.extra, '');
});

test('pago de cliente resta y va en verde', () => {
  const f = c.cuentaFila({ tipo: 'pago_cli', fecha: '2026-12-11', delta: -2000, saldo: 0 });
  assert.equal(f.etiqueta, 'Pago');
  assert.equal(f.tono, 'pago');
  assert.equal(n(f.monto), '− $2.000');
  assert.equal(f.caption, 'pagó');
});

test('compra a proveedor: "Le compraste", y pago "Le pagaste"', () => {
  const debe = c.cuentaFila({ tipo: 'compra', fecha: '2026-12-01', delta: -5000, total: 5000, pagado: 0 });
  assert.equal(debe.etiqueta, 'Le compraste');
  assert.equal(debe.tono, 'prov');
  assert.equal(n(debe.monto), '+ $5.000');
  const contado = c.cuentaFila({ tipo: 'compra', fecha: '2026-12-01', delta: 0, total: 5000, pagado: 5000 });
  assert.equal(contado.tono, 'neutro');
  assert.equal(contado.caption, 'pagaste en el momento');
  const pago = c.cuentaFila({ tipo: 'pago_prov', fecha: '2026-12-02', delta: 2000 });
  assert.equal(pago.etiqueta, 'Le pagaste');
  assert.equal(n(pago.monto), '− $2.000');
  assert.equal(c.cuentaFila({ tipo: 'dev_prov', delta: 700 }).etiqueta, 'Devolución');
});

test('saldo en palabras: positivo, cero y negativo', () => {
  assert.equal(n(c.cuentaSaldoTexto(2500, false).txt), 'Quedó debiendo $2.500');
  assert.equal(c.cuentaSaldoTexto(0, false).txt, 'Quedó al día');
  assert.equal(c.cuentaSaldoTexto(0.004, true).txt, 'Quedó al día');
  assert.equal(n(c.cuentaSaldoTexto(-800, false).txt), 'Quedó a favor $800');
  assert.equal(n(c.cuentaSaldoTexto(-800, true).txt), 'Le quedaste debiendo $800');
  assert.equal(c.cuentaSaldoTexto(-800, true).tono, 'prov');
});

test('frase de resumen', () => {
  assert.equal(n(c.cuentaResumen(10000).frase), 'Te debe $10.000');
  assert.equal(c.cuentaResumen(10000).tono, 'deuda');
  assert.equal(n(c.cuentaResumen(-4000).frase), 'Le debés $4.000');
  assert.match(c.cuentaResumen(0).frase, /Está al día/);
});

test('cliente solo con saldo a favor: "Tiene $X a favor"', () => {
  assert.equal(n(c.cuentaResumen(-260, true).frase), 'Tiene $260 a favor');
  assert.equal(n(c.cuentaResumen(-260, false).frase), 'Le debés $260');
  assert.equal(c.cuentaEsSoloCliente([{ tipo: 'venta' }, { tipo: 'dev_cli' }]), true);
  assert.equal(c.cuentaEsSoloCliente([{ tipo: 'venta' }, { tipo: 'compra' }]), false);
  assert.equal(c.cuentaEsSoloCliente([{ tipo: 'compra' }]), false);
});

test('cuentaEsProv: solo proveedor si no hay movimientos de cliente', () => {
  assert.equal(c.cuentaEsProv([{ tipo: 'compra' }, { tipo: 'pago_prov' }]), true);
  assert.equal(c.cuentaEsProv([{ tipo: 'compra' }, { tipo: 'venta' }]), false);
  assert.equal(c.cuentaEsProv([]), false);
});

test('orden del más nuevo al más viejo conservando el índice original', () => {
  const movs = [
    venta('2026-11-28', 1000, 0, 1000),
    { tipo: 'pago_cli', fecha: '2026-11-30', delta: -500, saldo: 500 },
    venta('2026-12-05', 2000, 2000, 500),
    { tipo: 'pago_cli', fecha: '2026-12-09', delta: -500, saldo: 0 },
  ];
  const o = c.cuentaOrdenar(movs);
  assert.deepEqual(Array.from(o, x => x.i), [3, 2, 1, 0]);
  o.forEach(x => assert.equal(x.m, movs[x.i]));   // editarPagoMov(i) usa _cuentaMovs[i]
  const g = c.cuentaAgrupar(o);
  assert.deepEqual(Array.from(g, x => x.titulo), ['Diciembre 2026', 'Noviembre 2026']);
  assert.deepEqual(Array.from(g[0].filas, x => x.i), [3, 2]);
  assert.deepEqual(Array.from(g[1].filas, x => x.i), [1, 0]);
});

test('fecha corta con día de la semana y últimos movimientos', () => {
  assert.equal(c.cuentaFechaCorta('2026-12-19'), 'Sáb 19/12');
  const movs = [venta('2026-11-28', 1000, 0, 1000), venta('2026-12-05', 2000, 2000, 1000),
    { tipo: 'pago_cli', fecha: '2026-12-09', delta: -500, saldo: 500 }];
  assert.deepEqual(Array.from(c.cuentaUltimos(movs), n), ['Última compra: 05/12 · $2.000', 'Último pago: 09/12 · $500']);
  assert.deepEqual(Array.from(c.cuentaUltimos([{ tipo: 'compra', fecha: '2026-12-01', total: 900, delta: -900 }]), n),
    ['Última compra que le hiciste: 01/12 · $900']);
});
