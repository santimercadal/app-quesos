// Cliente Supabase FALSO para pruebas sin red. Imita solo lo que usa la app:
// auth.getSession / onAuthStateChange / signInWithPassword / signOut /
// refreshSession / getUser y rpc('api', {accion, p}) con .abortSignal().
// Expone window.__fake: .llamadas, .fallar(accion, msg), .datos, .sinBuscarBoletas
(function () {
  'use strict';

  // ---------- fechas relativas a hoy (America/Montevideo) ----------
  const hoyStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Montevideo' }).format(new Date());
  function sumarDias(f, n) {
    const [y, m, d] = f.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + n));
    return t.toISOString().slice(0, 10);
  }
  const atras = (n) => sumarDias(hoyStr(), -n);
  const norm = (s) =>
    String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  const clon = (x) => JSON.parse(JSON.stringify(x));

  // ---------- fixtures ----------
  const productos = [
    ['Queso Colonia', 'kg', 520, 380, 'Lácteos del Este', 42.5],
    ['Queso Dambo', 'kg', 580, 420, 'Lácteos del Este', 30],
    ['Muzzarella', 'kg', 490, 350, 'Quesería Santa Rosa', 55],
    ['Queso Rallado', 'kg', 640, 470, 'Quesería Santa Rosa', 12.25],
    ['Queso Parmesano', 'kg', 980, 720, 'Lácteos del Este', 8],
    ['Ricota', 'unidad', 150, 95, 'Quesería Santa Rosa', 40],
    ['Dulce de leche', 'unidad', 210, 140, 'Lácteos del Este', 25],
    ['Provoleta', 'unidad', 260, 180, 'Quesería Santa Rosa', 0],
  ].map(([nombre, unidad, precio, precio_costo, proveedor, stock]) => ({ nombre, unidad, precio, precio_costo, proveedor, stock }));
  const precioDe = (n) => productos.find((p) => p.nombre === n).precio;

  const clientes = [
    { nombre: 'Doña Marta', apellido: 'Pérez', celular: '099123456' },
    { nombre: "Fede", apellido: "D'Angelo", celular: '098765432' },
    { nombre: 'Almacén El Gaucho', apellido: '', celular: '094111222' },
    { nombre: 'Lucía', apellido: 'Núñez', celular: '' },
    { nombre: 'Restaurante La Esquina', apellido: '', celular: '091555666' },
    { nombre: 'José', apellido: 'Rodríguez', celular: '092333444' },
  ];
  const nc = (c) => [c.nombre, c.apellido].filter(Boolean).join(' ');
  const [C1, C2, C3, C4, C5, C6] = clientes.map(nc);

  const proveedores = [
    { nombre: 'Lácteos del Este', contacto: '094000111' },
    { nombre: 'Quesería Santa Rosa', contacto: '099222333' },
  ];

  // [díasAtrás, cliente, [[producto, cantidad]], forma_pago, fracción pagada, operador]
  const specs = [
    [0, C1, [['Queso Colonia', 1.5], ['Ricota', 2]], 'efectivo', 1, 'Prueba'],
    [0, C2, [['Muzzarella', 2]], 'crédito', 0, 'Prueba'],
    [0, C3, [['Queso Dambo', 0.75], ['Dulce de leche', 3]], 'transferencia', 1, 'Prueba'],
    [0, C4, [['Queso Rallado', 0.5]], 'crédito', 0.4, 'Prueba'],
    [1, C1, [['Queso Parmesano', 0.4]], 'efectivo', 1, 'Prueba'],
    [1, C5, [['Muzzarella', 5], ['Queso Colonia', 3]], 'crédito', 0.5, 'Prueba'],
    [1, C6, [['Ricota', 4]], 'efectivo', 1, 'Prueba'],
    [1, C2, [['Queso Dambo', 1]], 'crédito', 0, 'Prueba'],
    [3, C3, [['Queso Colonia', 2], ['Queso Dambo', 1.25]], 'transferencia', 1, 'Prueba'],
    [3, C1, [['Provoleta', 2]], 'efectivo', 1, 'Prueba'],
    [3, C5, [['Muzzarella', 4]], 'crédito', 0, 'Prueba'],
    [4, C4, [['Dulce de leche', 2], ['Ricota', 1]], 'efectivo', 1, 'Prueba'],
    [6, C2, [['Queso Rallado', 1]], 'crédito', 0.5, 'Prueba'],
    [6, C6, [['Queso Colonia', 0.8]], 'efectivo', 1, 'Prueba'],
    [9, C1, [['Muzzarella', 1.5], ['Queso Parmesano', 0.25]], 'transferencia', 1, 'Prueba'],
    [12, C5, [['Queso Dambo', 3]], 'crédito', 0, 'Prueba'],
    [15, C3, [['Ricota', 6]], 'efectivo', 1, 'Prueba'],
    [20, C2, [['Queso Colonia', 2.5]], 'crédito', 0, 'Prueba'],
    [20, C4, [['Muzzarella', 1]], 'efectivo', 1, 'Prueba'],
    [20, C6, [['Dulce de leche', 5]], 'crédito', 0.2, 'Prueba'],
    [28, C1, [['Queso Rallado', 2]], 'efectivo', 1, 'Prueba'],
    [40, C5, [['Queso Colonia', 4], ['Muzzarella', 2]], 'crédito', 0.3, 'Prueba'],
    [60, C3, [['Queso Dambo', 2]], 'transferencia', 1, 'Prueba'],
    [60, C2, [['Ricota', 3]], 'crédito', 0, 'Prueba'],
    [60, C1, [['Queso Parmesano', 0.5]], 'efectivo', 1, 'Prueba'],
  ];
  let secPedido = 1000;
  const pedidos = specs.map(([dias, cliente, its, forma_pago, frac, operador]) => {
    const pedido_id = 'P-' + ++secPedido;
    const items = its.map(([producto, cantidad], i) => ({
      id: secPedido * 10 + i, pedido_id, producto, cantidad,
      precio_unitario: precioDe(producto), subtotal: Math.round(cantidad * precioDe(producto)),
    }));
    const total = items.reduce((a, i) => a + i.subtotal, 0);
    return {
      pedido_id, fecha: atras(dias), cliente, forma_pago, monto_pagado: Math.round(total * frac), total,
      descripcion: items.map((i) => `${i.producto} · ${i.cantidad}`).join(', '), operador, items,
    };
  });

  const pagos_clientes = [
    { id: 1, fecha: atras(0), cliente: C5, monto: 500, nota: 'Abono parcial', operador: 'Prueba' },
    { id: 2, fecha: atras(3), cliente: C2, monto: 700, nota: '', operador: 'Prueba' },
    { id: 3, fecha: atras(12), cliente: C5, monto: 1000, nota: 'Transferencia', operador: 'Prueba' },
    { id: 4, fecha: atras(20), cliente: C2, monto: 300, nota: '', operador: 'Prueba' },
  ];

  const compras = [
    { compra_id: 'C-2001', fecha: atras(0), proveedor: 'Lácteos del Este', forma_pago: 'crédito', monto_pagado: 2000,
      items: [{ id: 1, producto_insumo: 'Queso Colonia', cantidad: 10, costo_unitario: 380, total: 3800 },
              { id: 2, producto_insumo: 'Queso Dambo', cantidad: 5, costo_unitario: 420, total: 2100 }] },
    { compra_id: 'C-2002', fecha: atras(3), proveedor: 'Quesería Santa Rosa', forma_pago: 'efectivo', monto_pagado: 3500,
      items: [{ id: 3, producto_insumo: 'Muzzarella', cantidad: 10, costo_unitario: 350, total: 3500 }] },
    { compra_id: 'C-2003', fecha: atras(20), proveedor: 'Lácteos del Este', forma_pago: 'crédito', monto_pagado: 0,
      items: [{ id: 4, producto_insumo: 'Queso Parmesano', cantidad: 5, costo_unitario: 720, total: 3600 }] },
    { compra_id: 'C-2004', fecha: atras(60), proveedor: 'Quesería Santa Rosa', forma_pago: 'transferencia', monto_pagado: 1900,
      items: [{ id: 5, producto_insumo: 'Ricota', cantidad: 20, costo_unitario: 95, total: 1900 }] },
  ].map((c) => (c.total = c.items.reduce((a, i) => a + i.total, 0), c));

  const pagos_proveedores = [
    { id: 1, fecha: atras(2), proveedor: 'Lácteos del Este', monto: 1000, operador: 'Prueba' },
  ];

  const devoluciones = [
    { id: 'D-3001', fecha: atras(3), tipo: 'cliente', contraparte: C1, referencia_id: pedidos[9].pedido_id, producto: 'Provoleta',
      cantidad: 1, monto: 260, motivo: 'Llegó rota', resolucion: 'pendiente', operador: 'Prueba' },
    { id: 'D-3002', fecha: atras(20), tipo: 'proveedor', contraparte: 'Lácteos del Este', referencia_id: 'C-2003', producto: 'Queso Parmesano',
      cantidad: 1, monto: 720, motivo: 'Vencido', resolucion: 'credito', operador: 'Prueba' },
  ];

  const auditoria = [
    { fecha: atras(0), accion: 'registrarPedido', detalle: 'Pedido registrado: ' + pedidos[0].pedido_id, operador: 'Prueba' },
    { fecha: atras(0), accion: 'registrarCompra', detalle: 'Compra registrada: C-2001', operador: 'Prueba' },
    { fecha: atras(3), accion: 'registrarPagoCliente', detalle: 'Abono registrado', operador: 'Prueba' },
  ].map((a, i) => ({ timestamp: a.fecha + ' 10:' + String(10 + i) + ':00', ...a }));

  const datos = {
    productos, clientes, proveedores, pedidos, pagos_clientes, compras, pagos_proveedores, devoluciones, auditoria,
    operadores: ['Prueba', 'Ana'],
    emojis: { Prueba: '🧀', Ana: '🐄' },
    sesion: { nombre: 'Prueba', rol: 'admin', emoji: '🧀' },
    usuarios: [
      { nombre: 'Prueba', email: 'prueba@quesos.invalid', rol: 'admin', activo: true },
      { nombre: 'Ana', email: 'ana@quesos.invalid', rol: 'operador', activo: true },
      { nombre: 'Beto', email: 'beto@quesos.invalid', rol: 'operador', activo: false },
    ],
  };

  // ---------- lógica de lectura (espejo de las funciones SQL) ----------
  const enRango = (f, d, h) => (!d || f >= d) && (!h || f <= h);
  const sumar = (a, k) => a.reduce((s, x) => s + (Number(x[k]) || 0), 0);
  let secId = 5000;

  function pedidosRango(d, h, rev) {
    const r = datos.pedidos.filter((p) => enRango(p.fecha, d, h)).sort((a, b) => (a.fecha + a.pedido_id < b.fecha + b.pedido_id ? -1 : 1));
    return clon(rev ? r.reverse() : r);
  }
  function comprasRango(d, h) {
    const r = datos.compras.filter((c) => enRango(c.fecha, d, h));
    return { compras: clon(r), total: sumar(r, 'total'), cantidad: r.length };
  }
  function ventasHoy() {
    const h = hoyStr();
    const ped = pedidosRango(h, h, true);
    const pagos = clon(datos.pagos_clientes.filter((p) => p.fecha === h)).reverse();
    const abonos = sumar(pagos, 'monto');
    return { pedidos: ped, total_ventas: sumar(ped, 'total'), total_cobrado: sumar(ped, 'monto_pagado') + abonos,
             pagos_clientes: pagos, total_abonos: abonos, cantidad: ped.length };
  }
  function ventas(p) {
    const r = pedidosRango(p.desde, p.hasta, false);
    return { pedidos: r, total: sumar(r, 'total'), cantidad: r.length };
  }
  function ganancia(p) {
    const d = p.desde, h = p.hasta;
    const ped = datos.pedidos.filter((x) => enRango(x.fecha, d, h));
    const com = datos.compras.filter((x) => enRango(x.fecha, d, h));
    const dev = datos.devoluciones.filter((x) => enRango(x.fecha, d, h));
    const dp = sumar(dev.filter((x) => x.tipo === 'proveedor'), 'monto');
    const dc = sumar(dev.filter((x) => x.tipo === 'cliente'), 'monto');
    const ab = sumar(datos.pagos_clientes.filter((x) => enRango(x.fecha, d, h)), 'monto');
    let cogs = 0, red = 0;
    ped.forEach((x) => x.items.forEach((i) => {
      const pr = datos.productos.find((q) => norm(q.nombre) === norm(i.producto));
      cogs += i.cantidad * ((pr && pr.precio_costo) || 0);
      red += i.subtotal - i.cantidad * i.precio_unitario;
    }));
    const tv = sumar(ped, 'total'), tc = sumar(com, 'total');
    return { desde: d || 'inicio', hasta: h || hoyStr(), total_ventas: tv, total_compras: tc, dev_a_proveedores: dp,
      dev_de_clientes: dc, abonos_clientes: ab, ventas_netas: tv - dc, compras_netas: tc - dp, costo_mercaderia: cogs,
      redondeo: red, ganancia_real: tv - dc - cogs, ganancia: tv - dc - (tc - dp), cantidad_ventas: ped.length,
      cantidad_compras: com.length };
  }
  // Movimientos de un contacto (cliente o proveedor), con delta y saldo corrido.
  function movimientos(k) {
    const m = [];
    datos.pedidos.filter((x) => norm(x.cliente) === k).forEach((x) => m.push({ rk: 1, sid: x.pedido_id, fecha: x.fecha, delta: x.total - x.monto_pagado,
      j: { tipo: 'venta', fecha: x.fecha, id: x.pedido_id, descripcion: x.descripcion || 'Venta', delta: x.total - x.monto_pagado,
           total: x.total, pagado: x.monto_pagado, items: clon(x.items) } }));
    datos.pagos_clientes.filter((x) => norm(x.cliente) === k).forEach((x) => m.push({ rk: 2, sid: String(x.id), fecha: x.fecha, delta: -x.monto,
      j: { tipo: 'pago_cli', fecha: x.fecha, id: x.id, descripcion: x.nota || 'Pago recibido', delta: -x.monto } }));
    datos.compras.filter((x) => norm(x.proveedor) === k).forEach((x) => {
      const dl = -(x.total - x.monto_pagado);
      m.push({ rk: 3, sid: x.compra_id, fecha: x.fecha, delta: dl,
        j: { tipo: 'compra', fecha: x.fecha, id: x.compra_id,
             descripcion: 'Compra: ' + x.items.map((i) => `${i.producto_insumo} · ${i.cantidad}`).join(', '), delta: dl,
             total: x.total, pagado: x.monto_pagado,
             items: x.items.map((i) => ({ producto: i.producto_insumo, producto_insumo: i.producto_insumo, cantidad: i.cantidad,
                                          costo_unitario: i.costo_unitario, total: i.total })) } });
    });
    datos.pagos_proveedores.filter((x) => norm(x.proveedor) === k).forEach((x) => m.push({ rk: 4, sid: String(x.id), fecha: x.fecha, delta: x.monto,
      j: { tipo: 'pago_prov', fecha: x.fecha, id: x.id, descripcion: 'Pago que le hiciste', delta: x.monto } }));
    datos.devoluciones.filter((x) => norm(x.contraparte) === k).forEach((x) => {
      const cli = x.tipo === 'cliente';
      m.push({ rk: cli ? 5 : 6, sid: x.id, fecha: x.fecha, delta: cli ? -x.monto : x.monto,
        j: { tipo: cli ? 'dev_cli' : 'dev_prov', fecha: x.fecha, id: x.id,
             descripcion: (cli ? 'Devolución de cliente: ' : 'Devolución a proveedor: ') + x.producto, delta: cli ? -x.monto : x.monto } });
    });
    m.sort((a, b) => (a.fecha + a.rk + a.sid < b.fecha + b.rk + b.sid ? -1 : 1));
    let saldo = 0;
    return m.map((x) => { saldo += x.delta; return Object.assign({}, x.j, { saldo }); });
  }
  function deudaContactos() {
    const t = {};
    const add = (nombre, cli, prov, tv, tc) => {
      const k = norm(nombre); if (!k) return;
      const o = t[k] || (t[k] = { contacto: nombre, cli: 0, prov: 0, tv: 0, tc: 0 });
      o.cli += cli; o.prov += prov; o.tv += tv; o.tc += tc;
    };
    datos.pedidos.forEach((x) => add(x.cliente, x.total - x.monto_pagado, 0, x.total, 0));
    datos.pagos_clientes.forEach((x) => add(x.cliente, -x.monto, 0, 0, 0));
    datos.devoluciones.filter((x) => x.tipo === 'cliente').forEach((x) => add(x.contraparte, -x.monto, 0, 0, 0));
    datos.compras.forEach((x) => add(x.proveedor, 0, x.total - x.monto_pagado, 0, x.total));
    datos.pagos_proveedores.forEach((x) => add(x.proveedor, 0, -x.monto, 0, 0));
    datos.devoluciones.filter((x) => x.tipo === 'proveedor').forEach((x) => add(x.contraparte, 0, -x.monto, 0, 0));
    return Object.values(t).filter((o) => Math.abs(o.cli - o.prov) > 0.01)
      .map((o) => ({ contacto: o.contacto, neto: o.cli - o.prov, debe_cliente: o.cli, debe_proveedor: o.prov, total_ventas: o.tv, total_compras: o.tc }))
      .sort((a, b) => b.neto - a.neto || (a.contacto < b.contacto ? -1 : 1));
  }
  function clientesLista() {
    return clon(datos.clientes).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.apellido.localeCompare(b.apellido, 'es'));
  }
  function proveedoresLista() {
    return clon(datos.proveedores).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }
  function devolucionesLista(p) {
    const r = datos.devoluciones.filter((x) => enRango(x.fecha, p.desde, p.hasta) && (!p.tipo || x.tipo === p.tipo)).reverse();
    return { devoluciones: clon(r), total_pendiente: sumar(r.filter((x) => x.resolucion === 'pendiente'), 'monto'),
             total_acreditado: sumar(r.filter((x) => x.resolucion !== 'pendiente'), 'monto'), cantidad: r.length };
  }
  // NUEVA acción (la agrega otro desarrollador): búsqueda paginada de boletas.
  function buscarBoletas(p) {
    const q = norm(p.q || '');
    const lim = Math.max(1, Math.min(50, Number(p.limite) || 20));
    const off = Math.max(0, Number(p.offset) || 0);
    let r = datos.pedidos.filter((x) => enRango(x.fecha, p.desde, p.hasta));
    if (q) r = r.filter((x) => norm(x.cliente).includes(q) || norm(x.pedido_id).includes(q));
    r = r.slice().sort((a, b) => (a.fecha + a.pedido_id < b.fecha + b.pedido_id ? 1 : -1));
    return { boletas: clon(r.slice(off, off + lim)), hay_mas: off + lim < r.length };
  }

  // ---------- escrituras simples ----------
  function registrarPedido(p) {
    const id = 'P-' + ++secPedido;
    const items = (p.items || []).map((i, n) => ({ id: secPedido * 10 + n, pedido_id: id, producto: i.producto, cantidad: Number(i.cantidad),
      precio_unitario: Number(i.precio_unitario), subtotal: Number(i.subtotal) }));
    datos.pedidos.push({ pedido_id: id, fecha: p.fecha || hoyStr(), cliente: p.cliente || '', forma_pago: p.forma_pago,
      monto_pagado: Number(p.monto_pagado) || 0, total: Number(p.total) || sumar(items, 'subtotal'), descripcion: p.descripcion || '',
      operador: datos.sesion.nombre, items });
    return { pedido_id: id, mensaje: 'Pedido registrado: ' + id };
  }
  function registrarPagoCliente(p) {
    const id = ++secId;
    datos.pagos_clientes.push({ id, fecha: p.fecha || hoyStr(), cliente: p.cliente, monto: Number(p.monto), nota: p.nota || '', operador: datos.sesion.nombre });
    return { id, mensaje: 'Abono registrado' };
  }
  const ok = (mensaje) => ({ mensaje });

  const acciones = {
    getSesion: () => clon(datos.sesion),
    getEmojis: () => clon(datos.emojis),
    guardarEmoji: (p) => { datos.sesion.emoji = p.emoji || ''; datos.emojis[datos.sesion.nombre] = p.emoji || ''; return { ok: true, emoji: p.emoji || '' }; },
    registrarUso: () => ({ ok: true }),
    getBootstrap: () => ({ productos: clon(datos.productos), clientes: clientesLista(), proveedores: proveedoresLista(), operadores: clon(datos.operadores) }),
    getInicio: () => { const h = hoyStr(); return { ventas: ventasHoy(), compras: comprasRango(h, h) }; },
    getProductos: () => clon(datos.productos),
    getStock: () => clon(datos.productos),
    getClientes: () => clientesLista(),
    getProveedores: () => proveedoresLista(),
    getOperadores: () => clon(datos.operadores),
    getVentasHoy: () => ventasHoy(),
    getVentas: (p) => ventas(p),
    getCompras: (p) => comprasRango(p.desde, p.hasta),
    getGanancia: (p) => ganancia(p),
    getReporte: (p) => ({ ganancia: ganancia(p), ventas: ventas(p), compras: comprasRango(p.desde, p.hasta), contactos: deudaContactos() }),
    getDeudaContactos: () => deudaContactos(),
    getHistorialContacto: (p) => {
      const c = String(p.contacto || '').trim();
      if (!c) throw new Error('Contacto obligatorio');
      const mov = movimientos(norm(c));
      return { contacto: c, movimientos: mov, saldo_total: mov.reduce((s, x) => s + x.delta, 0) };
    },
    getDevoluciones: (p) => devolucionesLista(p),
    getAuditoria: (p) => ({ movimientos: clon(datos.auditoria.filter((a) => enRango(a.fecha, p.desde, p.hasta))).reverse() }),
    listarUsuarios: () => clon(datos.usuarios),
    activarUsuario: (p) => { const u = datos.usuarios.find((x) => x.email === p.email); if (u) u.activo = !!p.activo; return ok('Usuario actualizado'); },
    buscarBoletas: (p) => buscarBoletas(p),
    registrarPedido, registrarPagoCliente,
    registrarCompra: (p) => { const id = 'C-' + ++secId; return { id, compra_id: id, mensaje: 'Compra registrada: ' + id }; },
    registrarPagoProveedor: () => ({ id: ++secId, mensaje: 'Pago a proveedor registrado' }),
    registrarDevolucion: () => ({ id: 'D-' + ++secId, mensaje: 'Devolución registrada' }),
  };
  [ 'agregarProducto', 'editarProducto', 'renombrarProducto', 'ajustarStock', 'editarPedido', 'eliminarPedido', 'editarCompraGrupo',
    'eliminarCompraGrupo', 'editarPagoCliente', 'eliminarPagoCliente', 'editarPagoProveedor', 'eliminarPagoProveedor',
    'resolverDevolucion', 'editarDevolucion', 'eliminarDevolucion', 'agregarCliente', 'editarCliente', 'eliminarCliente',
    'renombrarCliente', 'agregarProveedor', 'editarProveedor', 'eliminarProveedor', 'renombrarProveedor', 'fusionarContactos',
  ].forEach((a) => { acciones[a] = () => ok('Hecho (prueba): ' + a); });

  // ---------- control para los tests ----------
  const fake = {
    llamadas: [],
    datos,
    sinBuscarBoletas: false,
    _fallos: {},
    fallar(accion, mensaje) { this._fallos[accion] = mensaje || 'Error forzado'; },
    restaurar(accion) { delete this._fallos[accion]; },
    ahora: hoyStr,
  };
  window.__fake = fake;

  function ejecutar(accion, p) {
    fake.llamadas.push({ accion, p: clon(p || {}) });
    if (fake._fallos[accion]) return { data: null, error: { message: fake._fallos[accion] } };
    if (accion === 'buscarBoletas' && fake.sinBuscarBoletas) return { data: null, error: { message: 'Acción desconocida: buscarBoletas' } };
    const fn = acciones[accion];
    if (!fn) return { data: null, error: { message: 'Acción desconocida: ' + accion } };
    try { return { data: fn(p || {}), error: null }; }
    catch (e) { return { data: null, error: { message: e.message } }; }
  }

  // ---------- cliente falso ----------
  function createClient(/* url, key, opts */) {
    const sesion = {
      access_token: 'token-falso', refresh_token: 'refresh-falso', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: '00000000-0000-4000-8000-000000000001', email: 'prueba@quesos.invalid' },
    };
    const oyentes = [];
    return {
      auth: {
        getSession: async () => ({ data: { session: sesion }, error: null }),
        getUser: async () => ({ data: { user: sesion.user }, error: null }),
        refreshSession: async () => ({ data: { session: sesion, user: sesion.user }, error: null }),
        signInWithPassword: async () => ({ data: { session: sesion, user: sesion.user }, error: null }),
        signOut: async () => { oyentes.forEach((f) => f('SIGNED_OUT', null)); return { error: null }; },
        onAuthStateChange: (cb) => {
          oyentes.push(cb);
          return { data: { subscription: { unsubscribe() { const i = oyentes.indexOf(cb); if (i >= 0) oyentes.splice(i, 1); } } } };
        },
      },
      rpc(fn, args) {
        const { accion, p } = args || {};
        // Thenable con .abortSignal() como el builder de supabase-js.
        const q = {
          abortSignal() { return q; },
          then(res, rej) {
            return new Promise((r) => setTimeout(() => r(fn === 'api' ? ejecutar(accion, p) : { data: null, error: { message: 'rpc desconocida: ' + fn } }), 30)).then(res, rej);
          },
        };
        return q;
      },
    };
  }

  window.supabase = { createClient };
})();
