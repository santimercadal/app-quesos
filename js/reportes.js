// ==========================================
// REPORTES
// El periodo lo mandan SIEMPRE los dos campos de fecha (#r-desde / #r-hasta):
// son la unica fuente de verdad. Los botones de arriba (Hoy, Semana, Mes, Mes
// pasado) no son un "modo": lo unico que hacen es llenar esos dos campos.
// Asi, tocar una fecha a mano y tocar un atajo terminan en el mismo lugar.
// ==========================================

let _repToken = 0;   // evita que una respuesta vieja pise un reporte nuevo

function _f(d){ return new Intl.DateTimeFormat('en-CA').format(d); }

// desde/hasta de cada atajo
function _rangoAtajo(periodo){
  const h = hoy();
  if(periodo === 'hoy') return {desde: h, hasta: h};
  if(periodo === 'semana'){
    const d = new Date(h + 'T12:00:00');
    const dia = d.getDay() || 7;              // lunes = 1 ... domingo = 7
    d.setDate(d.getDate() - dia + 1);
    return {desde: _f(d), hasta: h};
  }
  if(periodo === 'mes') return {desde: h.slice(0, 7) + '-01', hasta: h};
  if(periodo === 'mespasado'){
    const d = new Date(h + 'T12:00:00');
    d.setDate(1); d.setMonth(d.getMonth() - 1);
    const ini = new Date(d);
    const fin = new Date(d.getFullYear(), d.getMonth() + 1, 0, 12);
    return {desde: _f(ini), hasta: _f(fin)};
  }
  return {desde: h.slice(0, 7) + '-01', hasta: h};
}

// Deja los campos con el rango del atajo y marca el boton
function cambiarTab(periodo, btn){
  periodoReporte = periodo;
  const r = _rangoAtajo(periodo);
  document.getElementById('r-desde').value = r.desde;
  document.getElementById('r-hasta').value = r.hasta;
  document.querySelectorAll('#tabs-reporte .tab').forEach(t => t.classList.remove('activo'));
  if(btn) btn.classList.add('activo');
  cargarReporte();
}

// El usuario toco una fecha a mano: ningun atajo queda marcado
function fechaManual(){
  periodoReporte = 'custom';
  document.querySelectorAll('#tabs-reporte .tab').forEach(t => t.classList.remove('activo'));
  const d = document.getElementById('r-desde').value;
  const h = document.getElementById('r-hasta').value;
  // Si invirtio el rango sin querer, se acomoda solo en vez de mostrar vacio
  if(d && h && d > h){ document.getElementById('r-hasta').value = d; document.getElementById('r-desde').value = h; }
  cargarReporte();
}

// Al entrar a la pantalla: si los campos estan vacios, arranca en el mes actual
function prepararReporte(){
  const iD = document.getElementById('r-desde'), iH = document.getElementById('r-hasta');
  if(!iD.value || !iH.value){
    const r = _rangoAtajo(periodoReporte || 'mes');
    iD.value = r.desde; iH.value = r.hasta;
    const btn = document.querySelector('#tabs-reporte .tab[data-p="' + (periodoReporte || 'mes') + '"]');
    if(btn){ document.querySelectorAll('#tabs-reporte .tab').forEach(t => t.classList.remove('activo')); btn.classList.add('activo'); }
  }
}

function getFechas(){
  const iD = document.getElementById('r-desde'), iH = document.getElementById('r-hasta');
  if(iD && iH && iD.value && iH.value) return {desde: iD.value, hasta: iH.value};
  return _rangoAtajo(periodoReporte || 'mes');   // por las dudas (ticket sin pasar por la pantalla)
}

// Contra que se compara el periodo elegido.
// Si arranca el 1 de un mes (o sea: es "el mes"), compara contra el MISMO tramo
// del mes anterior — del 1 al 12 de agosto contra del 1 al 12 de julio. Es lo
// que uno espera cuando mira "el mes". Para cualquier otro rango, contra la
// ventana del mismo largo que termina justo antes.
function _periodoAnterior(desde, hasta){
  const d1 = new Date(desde + 'T12:00:00'), d2 = new Date(hasta + 'T12:00:00');
  const dias = Math.max(1, Math.round((d2 - d1) / 86400000) + 1);

  if(d1.getDate() === 1){
    const ini = new Date(d1.getFullYear(), d1.getMonth() - 1, 1, 12);
    const ultimo = new Date(ini.getFullYear(), ini.getMonth() + 1, 0, 12).getDate();
    const fin = new Date(ini.getFullYear(), ini.getMonth(), Math.min(d2.getDate(), ultimo), 12);
    return {desde: _f(ini), hasta: _f(fin), dias: Math.round((fin - ini) / 86400000) + 1, mes: true};
  }
  const aHasta = new Date(d1); aHasta.setDate(aHasta.getDate() - 1);
  const aDesde = new Date(aHasta); aDesde.setDate(aDesde.getDate() - dias + 1);
  return {desde: _f(aDesde), hasta: _f(aHasta), dias};
}

function _diasEntre(desde, hasta){
  const out = [];
  const d = new Date(desde + 'T12:00:00'), fin = new Date(hasta + 'T12:00:00');
  let guarda = 0;
  while(d <= fin && guarda++ < 400){ out.push(_f(d)); d.setDate(d.getDate() + 1); }
  return out;
}

function _barra(val, max, color){
  const pct = max > 0 ? Math.round(val / max * 100) : 0;
  return `<div style="background:var(--gris-c);border-radius:6px;height:8px;margin-top:4px">
    <div style="background:${color};height:8px;border-radius:6px;width:${pct}%"></div></div>`;
}

function _costoDe(nombre){
  const p = (productos || []).find(z => _norm(z.nombre) === _norm(nombre));
  return p ? Number(p.precio_costo) || 0 : 0;
}
function _unidadProd(nombre){
  const p = (productos || []).find(z => _norm(z.nombre) === _norm(nombre));
  return p && p.unidad ? (p.unidad === 'unidad' ? 'un' : p.unidad) : '';
}
function _cantTxt(n, unidad){
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString('es-AR', {maximumFractionDigits: 2}) + (unidad ? ' ' + unidad : '');
}

// ------------------------------------------
// COMPARACION CON EL PERIODO ANTERIOR
// Sale DESPUES de pintar el reporte, en un request aparte: si tarda o falla,
// el reporte ya se ve igual. Es un extra, nunca bloquea la pantalla.
// ------------------------------------------
function _pintarCmp(id, act, ant, neutro){
  const el = document.getElementById(id);
  if(!el) return;
  act = Number(act) || 0; ant = Number(ant) || 0;
  if(Math.abs(ant) < 0.01){
    el.innerHTML = act !== 0 ? '<span style="color:var(--gris)">sin dato anterior</span>' : '';
    return;
  }
  const pct = Math.round((act - ant) / Math.abs(ant) * 100);
  if(pct === 0){ el.innerHTML = '<span style="color:var(--gris)">igual que antes</span>'; return; }
  const color = neutro ? 'var(--gris)' : (pct > 0 ? 'var(--verde-c)' : 'var(--rojo)');
  el.innerHTML = `<span style="color:${color};font-weight:700">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span>`;
}

async function _cargarComparacion(desde, hasta, actual, token){
  const p = _periodoAnterior(desde, hasta);
  const leyenda = document.getElementById('cmp-leyenda');
  try{
    const prev = await cargarReporteDatos(p.desde, p.hasta);
    if(token !== _repToken) return;             // el usuario ya cambio de periodo
    const g = actual.ganancia, gp = prev.ganancia;
    const gr  = (g.ganancia_real  !== undefined) ? g.ganancia_real  : g.ganancia;
    const grp = (gp.ganancia_real !== undefined) ? gp.ganancia_real : gp.ganancia;
    const prom  = Number(g.cantidad_ventas)  > 0 ? Number(g.total_ventas)  / Number(g.cantidad_ventas)  : 0;
    const promp = Number(gp.cantidad_ventas) > 0 ? Number(gp.total_ventas) / Number(gp.cantidad_ventas) : 0;
    _pintarCmp('cmp-ganancia', gr, grp);
    _pintarCmp('cmp-ventas',   g.total_ventas,  gp.total_ventas);
    _pintarCmp('cmp-compras',  g.total_compras, gp.total_compras, true);
    _pintarCmp('cmp-ticket',   prom, promp);
    _pintarFraseCmp(g.total_ventas, gp.total_ventas);
    if(leyenda) leyenda.textContent = (p.mes ? 'Comparado con el mismo tramo del mes anterior: ' : 'Comparado con ') +
      fmtFecha(p.desde) + ' al ' + fmtFecha(p.hasta);
  }catch(e){
    if(token !== _repToken) return;
    document.querySelectorAll('.cmp-slot').forEach(s => s.innerHTML = '');
    _pintarFraseCmp(0, 0);
    if(leyenda) leyenda.textContent = 'No se pudo traer el período anterior para comparar';
  }
}

// ------------------------------------------
// CALCULOS PUROS (sin HTML): se pueden probar sueltos
// ------------------------------------------
const _DIAS_SEM = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const _DIAS_SEM_PL = ['domingos', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados'];
const _DIAS_SEM_ABR = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const _ORDEN_SEM = [1, 2, 3, 4, 5, 6, 0];   // se muestra de lunes a domingo
let _topDeudoresRep = [];                   // el boton "Ver cuenta" apunta por indice, nunca por nombre

// Lo cobrado en el momento vs lo que quedó a cuenta. Un pedido sin monto_pagado
// cargado no se cuenta como fiado (no hay dato para decir que se debe).
function _calcFiado(pedidos){
  let total = 0, fiado = 0, n = 0;
  (pedidos || []).forEach(p => {
    const t = Number(p.total) || 0;
    total += t;
    if(p.monto_pagado === null || p.monto_pagado === undefined) return;
    const debe = t - (Number(p.monto_pagado) || 0);
    if(debe > 0.005){ fiado += debe; n++; }
  });
  const cobrado = total - fiado;
  const pct = total > 0 ? Math.round(fiado / total * 100) : 0;
  return {total, cobrado, fiado, n, pct, pctCobrado: total > 0 ? 100 - pct : 0};
}

// Promedio vendido por cada día de la semana. Cuenta cuántas veces cae cada día
// en el rango (los días sin venta cuentan como 0). Con menos de 14 días no
// dice nada: un promedio de 1 o 2 muestras engaña.
function _calcDiaSemana(pedidos, desde, hasta){
  const dias = _diasEntre(desde, hasta);
  if(dias.length < 14) return null;
  const ocurr = [0, 0, 0, 0, 0, 0, 0], suma = [0, 0, 0, 0, 0, 0, 0];
  const enRango = new Set(dias);
  dias.forEach(f => { ocurr[new Date(f + 'T12:00:00').getDay()]++; });
  (pedidos || []).forEach(p => {
    const f = String(p.fecha || '').slice(0, 10);
    if(enRango.has(f)) suma[new Date(f + 'T12:00:00').getDay()] += Number(p.total) || 0;
  });
  const lista = _ORDEN_SEM.map(dow => ({
    dow, total: suma[dow], ocurrencias: ocurr[dow],
    prom: ocurr[dow] > 0 ? suma[dow] / ocurr[dow] : 0
  }));
  let mejor = -1, max = 0;
  lista.forEach(d => { if(d.prom > max){ max = d.prom; mejor = d.dow; } });
  return {dias: lista, mejor, max};
}

// Quienes más deben (neto > 0), de mayor a menor. `resto` = cuántos quedaron afuera.
function _calcTopDeudores(contactos, n){
  const deben = (contactos || []).filter(c => Number(c.neto) > 0)
    .sort((a, b) => Number(b.neto) - Number(a.neto));
  return {
    lista: deben.slice(0, n),
    resto: Math.max(0, deben.length - n),
    total: deben.reduce((s, c) => s + Number(c.neto), 0),
    cantidad: deben.length
  };
}

// Por producto: monto, cantidad, costo y margen
function _calcProductos(pedidos){
  const prod = {};
  (pedidos || []).forEach(p => (p.items || []).forEach(it => {
    const k = it.producto || '—';
    if(!prod[k]) prod[k] = {monto: 0, cant: 0};
    prod[k].monto += Number(it.subtotal) || 0;
    prod[k].cant  += Number(it.cantidad) || 0;
  }));
  const lista = Object.entries(prod).map(([nombre, v]) => {
    const costoU = _costoDe(nombre);
    const costo = costoU * v.cant;
    return {
      nombre, monto: v.monto, cant: v.cant, costo, sinCosto: costoU <= 0,
      ganancia: v.monto - costo,
      margen: v.monto > 0 ? (v.monto - costo) / v.monto * 100 : 0
    };
  });
  return {
    porVendido: lista.slice().sort((a, b) => b.monto - a.monto),
    porGanancia: lista.filter(p => !p.sinCosto).sort((a, b) => b.ganancia - a.ganancia),
    sinCosto: lista.filter(p => p.sinCosto).map(p => p.nombre)
  };
}

// Ventas por dia (o por semana si el periodo es largo)
function _calcSerie(pedidos, desde, hasta){
  const porFecha = {};
  (pedidos || []).forEach(p => { const f = String(p.fecha || '').slice(0, 10); porFecha[f] = (porFecha[f] || 0) + Number(p.total); });
  const dias = _diasEntre(desde, hasta);
  let serie, agrupado = false;
  if(dias.length <= 45){
    serie = dias.map(f => ({f, label: f.slice(8, 10), total: porFecha[f] || 0}));
  }else{
    agrupado = true;
    serie = [];
    for(let i = 0; i < dias.length; i += 7){
      const bloque = dias.slice(i, i + 7);
      serie.push({
        f: bloque[0],
        label: bloque[0].slice(8, 10) + '/' + bloque[0].slice(5, 7),
        total: bloque.reduce((s, d) => s + (porFecha[d] || 0), 0)
      });
    }
  }
  const maxDia = serie.reduce((m, d) => Math.max(m, d.total), 0);
  const mejor = serie.reduce((m, d) => d.total > (m ? m.total : -1) ? d : m, null);
  return {serie, agrupado, maxDia, mejor, conVenta: serie.filter(d => d.total > 0).length};
}

// Frases de "Lo importante": solo hechos de los datos ya cargados, y solo si dicen algo.
// Devuelve texto plano (quien lo pinta lo escapa). Maximo 3; la 4ta frase (comparacion) llega aparte.
function _calcLoImportante(x){
  const out = [];
  if(x.fiado && x.fiado.fiado > 0)
    out.push('Quedó fiado ' + $$(Math.round(x.fiado.fiado)) + ' de lo vendido (' + x.fiado.pct + '%)');
  const top = x.porGanancia && x.porGanancia[0];
  if(top && top.ganancia > 0)
    out.push('Lo que más dejó: ' + top.nombre + ' (' + $$(Math.round(top.ganancia)) + ')');
  if(!x.sinCatalogo && x.sinCosto && x.sinCosto.length)
    out.push('Hay ' + x.sinCosto.length + (x.sinCosto.length === 1 ? ' producto sin costo cargado' : ' productos sin costo cargado') + ': el margen puede estar inflado');
  if(x.mejor && !x.agrupado && x.mejor.total > 0 && x.cantSerie > 1)
    out.push('Tu mejor día fue el ' + _DIAS_SEM[new Date(x.mejor.f + 'T12:00:00').getDay()] + ' ' + x.mejor.label + ' (' + $$(Math.round(x.mejor.total)) + ')');
  return out.slice(0, 3);
}

// "Vendiste X% más/menos que el período anterior": se completa cuando llega la comparación
function _fraseCmp(act, ant){
  act = Number(act) || 0; ant = Number(ant) || 0;
  if(Math.abs(ant) < 0.01) return '';
  const pct = Math.round((act - ant) / Math.abs(ant) * 100);
  if(pct === 0) return 'Vendiste lo mismo que en el período anterior';
  return 'Vendiste ' + Math.abs(pct) + '% ' + (pct > 0 ? 'más' : 'menos') + ' que en el período anterior';
}

function _pintarFraseCmp(act, ant){
  const li = document.getElementById('cmp-importante');
  if(li) li.textContent = _fraseCmp(act, ant);
  // Si la tarjeta quedó sin ninguna frase, se saca para no mostrar un cuadro vacío
  const card = document.getElementById('rep-importante');
  if(card && !card.querySelector('li:not(:empty)')) card.remove();
}

function _verCuentaRep(i){
  const c = _topDeudoresRep[i];
  if(c) abrirCuentaContacto(c.contacto);
}

// ------------------------------------------
// REPORTE
// ------------------------------------------
async function cargarReporte(){
  const {desde, hasta} = getFechas();
  if(!desde || !hasta) return;
  const token = ++_repToken;
  const cont = document.getElementById('cont-reporte');
  cont.innerHTML = skeleton(4);
  try{
    const r = await cargarReporteDatos(desde, hasta);
    if(token !== _repToken) return;
    cont.innerHTML = _htmlReporte(r, desde, hasta);
    _cargarComparacion(desde, hasta, r, token);
  }catch(e){
    if(token !== _repToken) return;
    cont.innerHTML = '<div class="vacio"><span class="ico">❌</span>' + esc(e.message) + '</div>';
  }
}

// Junta todos los datos calculados que usan las secciones
function _datosReporte(r, desde, hasta){
  const g = r.ganancia, ventas = r.ventas || {pedidos: []}, compras = r.compras || {compras: []};
  const pedidos = ventas.pedidos || [];
  const gananciaReal = (g.ganancia_real !== undefined) ? Number(g.ganancia_real) : Number(g.ganancia);
  const prod = _calcProductos(pedidos);
  const ser = _calcSerie(pedidos, desde, hasta);

  const pagos = {};
  pedidos.forEach(p => { const k = p.forma_pago || 'otro'; pagos[k] = (pagos[k] || 0) + Number(p.total); });

  const compProv = {};
  (compras.compras || []).forEach(c => { const k = c.proveedor || 'Sin proveedor'; compProv[k] = (compProv[k] || 0) + Number(c.total); });

  const topCli = {}, cantCli = {};
  pedidos.forEach(p => {
    const k = (p.cliente || '').toString().trim() || 'Consumidor final';
    topCli[k] = (topCli[k] || 0) + Number(p.total);
    cantCli[k] = (cantCli[k] || 0) + 1;
  });

  return {
    g, pedidos, desde, hasta, gananciaReal, ...prod, ...ser,
    // Si el catalogo todavia no llego (primera apertura sin nada guardado), _costoDe
    // devuelve 0 para todo y el reporte decia "no hay precios de costo cargados",
    // que es falso. Se distingue "no hay catalogo" de "no hay costos".
    sinCatalogo: !((productos || []).length),
    maxVend: prod.porVendido.length ? prod.porVendido[0].monto : 0,
    fiado: _calcFiado(pedidos),
    deudores: _calcTopDeudores(r.contactos, 5),
    pendientePago: (r.contactos || []).filter(c => c.neto < 0).reduce((s, c) => s - c.neto, 0),
    diaSemana: _calcDiaSemana(pedidos, desde, hasta),
    pagos,
    compProvSorted: Object.entries(compProv).sort((a, b) => b[1] - a[1]),
    topCliSorted: Object.entries(topCli).sort((a, b) => b[1] - a[1]).slice(0, 5),
    cantCli
  };
}

function _htmlReporte(r, desde, hasta){
  const x = _datosReporte(r, desde, hasta);
  _topDeudoresRep = x.deudores.lista;
  return _secLoImportante(x) + _secResumen(x) + _secRedondeo(x) + _secFiado(x) + _secSerie(x) +
    _secDiaSemana(x) + _secPendiente(x) + _secPagos(x) + _secProductos(x) + _secMargen(x) +
    _secClientes(x) + _secCompras(x) + _secDevoluciones(x);
}

// ------------------------------------------
// SECCIONES (solo arman HTML)
// ------------------------------------------
function _secLoImportante(x){
  const frases = _calcLoImportante({
    fiado: x.fiado, porGanancia: x.porGanancia, sinCosto: x.sinCosto, sinCatalogo: x.sinCatalogo,
    mejor: x.mejor, agrupado: x.agrupado, cantSerie: x.serie.length
  });
  if(!frases.length && !(x.g.cantidad_ventas > 0)) return '';
  return `
    <div class="card rep-importante" id="rep-importante">
      <div class="card-titulo">Lo importante</div>
      <ul class="rep-lista">
        ${frases.map(f => `<li>${esc(f)}</li>`).join('')}
        <li id="cmp-importante"></li>
      </ul>
    </div>`;
}

// Ganancia, ventas, compras y ticket promedio (con los slots de comparación)
function _secResumen(x){
  const g = x.g;
  const neg = x.gananciaReal < 0;
  const cogs = Number(g.costo_mercaderia || 0);
  const margenPct = Number(g.ventas_netas) > 0 ? Math.round(x.gananciaReal / Number(g.ventas_netas) * 100) : 0;
  const ticket = g.cantidad_ventas > 0 ? g.total_ventas / g.cantidad_ventas : 0;
  return `
    <div class="rep-grid">
      <div class="rep-card grande">
        <div class="rt">Ganancia real del período <span style="font-size:11px">(ventas − costo de lo vendido)</span></div>
        <div class="rv ${neg ? 'rojo' : ''}">${$$(x.gananciaReal)}</div>
        <div class="cmp-slot" id="cmp-ganancia" style="font-size:12px;margin-top:2px"></div>
        <div style="font-size:11px;color:var(--gris);margin-top:4px">Ventas: ${$$(g.ventas_netas)} · Costo merc.: ${$$(cogs)} · Margen ${margenPct}%</div>
      </div>
    </div>
    <div class="rep-grid rep-grid3">
      <div class="rep-card">
        <div class="rt">Ventas (${g.cantidad_ventas})</div>
        <div class="rv">${$$(g.total_ventas)}</div>
        <div class="cmp-slot" id="cmp-ventas" style="font-size:12px;margin-top:2px"></div>
      </div>
      <div class="rep-card">
        <div class="rt">Compras (${g.cantidad_compras})</div>
        <div class="rv rojo">${$$(g.total_compras)}</div>
        <div class="cmp-slot" id="cmp-compras" style="font-size:12px;margin-top:2px"></div>
      </div>
      <div class="rep-card">
        <div class="rt">Ticket promedio</div>
        <div class="rv">${ticket > 0 ? $$(Math.round(ticket)) : '—'}</div>
        <div class="cmp-slot" id="cmp-ticket" style="font-size:12px;margin-top:2px"></div>
      </div>
    </div>
    <div id="cmp-leyenda" style="font-size:11px;color:var(--gris);text-align:center;margin:-4px 0 12px">Buscando el período anterior…</div>`;
}

// Redondeo: si es chico (menos del 1% de lo vendido) va en una línea; si no, tarjeta completa
function _secRedondeo(x){
  const g = x.g;
  if(g.redondeo === undefined) return '';
  const redondeo = Number(g.redondeo || 0);
  const txt = (redondeo >= 0 ? '+' : '−') + $$(Math.abs(redondeo));
  if(Math.abs(redondeo) <= Number(g.total_ventas || 0) * 0.01){
    return `<div class="rep-linea-chica">Redondeo del período: <strong class="${redondeo < 0 ? 'neg' : ''}">${txt}</strong></div>`;
  }
  return `
    <div class="card" style="display:flex;justify-content:space-between;align-items:center">
      <div>
        <div class="card-titulo">Redondeo del período</div>
        <div style="font-size:11px;color:var(--gris)">Diferencia entre el precio de lista y lo que cobraste</div>
      </div>
      <div style="font-size:20px;font-weight:700;color:${redondeo < 0 ? 'var(--rojo)' : 'var(--verde-c)'}">${txt}</div>
    </div>`;
}

// Fiado del período: cobrado en el momento vs a cuenta
function _secFiado(x){
  const f = x.fiado;
  if(!(f.total > 0)) return '';
  return `
    <div class="card">
      <div class="card-titulo">Fiado del período</div>
      <div class="rep-nota">De lo que vendiste, cuánto entró en el momento y cuánto quedó a cuenta</div>
      <div class="rep-fiado-barra" role="img" aria-label="Cobrado ${f.pctCobrado}%, a cuenta ${f.pct}%">
        <div class="rep-fiado-cobrado" style="width:${f.pctCobrado}%"></div>
        <div class="rep-fiado-cuenta" style="width:${f.pct}%"></div>
      </div>
      <div class="rep-fiado-cifras">
        <div><span class="rep-punto cobrado"></span>Cobrado en el momento<strong class="rep-cifra">${$$(Math.round(f.cobrado))}</strong><span class="rep-nota">${f.pctCobrado}%</span></div>
        <div><span class="rep-punto cuenta"></span>Quedó a cuenta<strong class="rep-cifra">${$$(Math.round(f.fiado))}</strong><span class="rep-nota">${f.pct}%${f.n ? ' · ' + f.n + (f.n === 1 ? ' venta' : ' ventas') : ''}</span></div>
      </div>
    </div>`;
}

function _secSerie(x){
  const {serie, agrupado, maxDia, mejor, conVenta} = x;
  if(serie.length <= 1) return '';
  return `
    <div class="card">
      <div class="card-titulo">Ventas ${agrupado ? 'semana por semana' : 'día por día'}</div>
      <div style="display:flex;align-items:flex-end;gap:2px;height:110px;margin:12px 0 6px">
        ${serie.map(d => {
          const alto = maxDia > 0 ? Math.max(2, Math.round(d.total / maxDia * 100)) : 2;
          const esMejor = mejor && d.f === mejor.f && d.total > 0;
          return `<div title="${fmtFecha(d.f)}: ${$$(d.total)}" style="flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%">
            <div style="height:${alto}%;background:${esMejor ? 'var(--amarillo)' : 'var(--azul-c)'};border-radius:3px 3px 0 0;min-height:2px;opacity:${d.total > 0 ? 1 : .25}"></div>
          </div>`;
        }).join('')}
      </div>
      <div style="display:flex;gap:2px;font-size:9px;color:var(--gris)">
        ${serie.map((d, i) => `<div style="flex:1;text-align:center">${(serie.length <= 10 || i % Math.ceil(serie.length / 8) === 0) ? esc(d.label) : ''}</div>`).join('')}
      </div>
      <div class="sep" style="margin:10px 0"></div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--gris)">
        <span>${agrupado ? 'Semanas' : 'Días'} con venta: <strong style="color:var(--tinta,inherit)">${conVenta} de ${serie.length}</strong></span>
        ${mejor && mejor.total > 0 ? `<span>Mejor: <strong>${agrupado ? 'semana del ' + fmtFecha(mejor.f) : _DIAS_SEM[new Date(mejor.f + 'T12:00:00').getDay()] + ' ' + esc(mejor.label)}</strong> · ${$$(mejor.total)}</span>` : ''}
      </div>
    </div>`;
}

// Qué día de la semana se vende más (solo con 14 días o más)
function _secDiaSemana(x){
  const d = x.diaSemana;
  if(!d || !(d.max > 0)) return '';
  return `
    <div class="card">
      <div class="card-titulo">Qué día de la semana se vende más</div>
      <div class="rep-nota">Promedio vendido por cada día, contando también los que no vendiste nada</div>
      <div class="rep-semana">
        ${d.dias.map(z => {
          const alto = Math.max(3, Math.round(z.prom / d.max * 100));
          return `<div class="rep-sem-col ${z.dow === d.mejor ? 'mejor' : ''}" title="${esc(_DIAS_SEM_PL[z.dow])}: ${esc($$(Math.round(z.prom)))} de promedio">
            <div class="rep-sem-val">${esc(Math.round(z.prom).toLocaleString('es-AR'))}</div>
            <div class="rep-sem-barra"><div style="height:${alto}%"></div></div>
            <div class="rep-sem-dia">${_DIAS_SEM_ABR[z.dow]}</div>
          </div>`;
        }).join('')}
      </div>
      <div class="rep-nota" style="margin-top:8px">Lo que más se vende: <strong>${esc(_DIAS_SEM_PL[d.mejor])}</strong>, ${$$(Math.round(d.max))} en promedio</div>
    </div>`;
}

function _secPendiente(x){
  const dd = x.deudores, pendienteCobro = dd.total, pendientePago = x.pendientePago;
  return `
    <div class="card">
      <div class="card-titulo">Pendiente (al día de hoy)</div>
      <div class="rep-grid" style="margin-top:10px">
        <div style="text-align:center">
          <div style="font-size:12px;color:var(--gris)">Pendiente de cobro</div>
          <div style="font-size:22px;font-weight:800;color:${pendienteCobro > 0 ? 'var(--rojo)' : 'var(--verde-c)'}">${pendienteCobro > 0 ? $$(pendienteCobro) : 'Al día'}</div>
        </div>
        <div style="text-align:center">
          <div style="font-size:12px;color:var(--gris)">Pendiente de pago</div>
          <div style="font-size:22px;font-weight:800;color:${pendientePago > 0 ? 'var(--rojo)' : 'var(--verde-c)'}">${pendientePago > 0 ? $$(pendientePago) : 'Al día'}</div>
        </div>
      </div>
      ${dd.lista.length ? `
      <div class="sep" style="margin:10px 0 4px"></div>
      <div class="rep-nota">Quiénes te deben más</div>
      ${dd.lista.map((c, i) => `
        <div class="rep-deudor">
          <span class="rep-deudor-nom">${esc(c.contacto)}</span>
          <strong class="rep-cifra">${$$(Math.round(c.neto))}</strong>
          <button type="button" class="rep-ver" onclick="_verCuentaRep(${i})">Ver cuenta</button>
        </div>`).join('')}
      ${dd.resto > 0 ? `<div class="rep-nota" style="margin-top:6px">y ${dd.resto} más</div>` : ''}` : ''}
      <div style="font-size:11px;color:var(--gris);text-align:center;margin-top:6px">Lo que te deben y lo que debés, total y actualizado</div>
    </div>`;
}

function _secPagos(x){
  const g = x.g;
  if(!Object.keys(x.pagos).length) return '';
  return `
    <div class="card">
      <div class="card-titulo">Ventas por forma de pago</div>
      ${Object.entries(x.pagos).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
        const pct = g.total_ventas > 0 ? Math.round(v / g.total_ventas * 100) : 0;
        return `<div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0">
          <span style="font-size:14px">${esc(k)}</span>
          <strong>${$$(v)} <span style="font-size:12px;color:var(--gris);font-weight:600">(${pct}%)</span></strong>
        </div>
        ${_barra(v, g.total_ventas, k === 'efectivo' ? 'var(--verde-c)' : k === 'transferencia' ? 'var(--azul-c)' : 'var(--amarillo)')}`;
      }).join('')}
    </div>`;
}

function _secProductos(x){
  const g = x.g;
  if(!x.porVendido.length) return '';
  return `
    <div class="card">
      <div class="card-titulo">Productos más vendidos</div>
      ${x.porVendido.slice(0, 6).map((p, i) => {
        const pct = g.total_ventas > 0 ? Math.round(p.monto / g.total_ventas * 100) : 0;
        return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0">
          <div style="font-size:16px;font-weight:700;color:var(--gris);width:20px">${i + 1}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:14px;font-weight:600">${esc(p.nombre)}</div>
            <div style="font-size:11px;color:var(--gris)">${esc(_cantTxt(p.cant, _unidadProd(p.nombre)))} vendidos</div>
            ${_barra(p.monto, x.maxVend, 'var(--verde-c)')}
          </div>
          <div style="text-align:right">
            <strong style="white-space:nowrap">${$$(p.monto)}</strong>
            <div style="font-size:11px;color:var(--gris)">${pct}% del total</div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

function _secMargen(x){
  const {porGanancia, sinCosto, sinCatalogo} = x;
  if(porGanancia.length) return `
    <div class="card">
      <div class="card-titulo">Cuánto deja cada producto</div>
      <div style="font-size:11px;color:var(--gris);margin-bottom:8px">Vendido − costo, según el precio de costo cargado en Productos</div>
      ${porGanancia.slice(0, 8).map(p => `
        <div style="display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--borde)">
          <div style="flex:1;min-width:0">
            <div style="font-size:14px;font-weight:600">${esc(p.nombre)}</div>
            <div style="font-size:11px;color:var(--gris)">Vendió ${$$(p.monto)} · costó ${$$(Math.round(p.costo))}</div>
          </div>
          <div style="text-align:right">
            <strong style="white-space:nowrap;color:${p.ganancia >= 0 ? 'var(--verde-c)' : 'var(--rojo)'}">${$$(Math.round(p.ganancia))}</strong>
            <div style="font-size:11px;color:var(--gris)">${p.margen < -99 ? 'vendido bajo el costo' : Math.round(p.margen) + '% de margen'}</div>
          </div>
        </div>`).join('')}
      ${sinCosto.length ? `<div style="font-size:11px;color:var(--gris);margin-top:10px">
        Sin precio de costo cargado: <strong>${esc(sinCosto.join(', '))}</strong>. Cargalo en Productos para verles el margen.
      </div>` : ''}
    </div>`;
  if(!sinCosto.length) return '';
  return `
    <div class="card">
      <div class="card-titulo">Cuánto deja cada producto</div>
      <div style="font-size:13px;color:var(--gris)">${sinCatalogo
        ? 'No se pudo cargar la lista de productos, así que todavía no se puede calcular el margen. Entrá a Productos o volvé a este reporte en un momento.'
        : 'Todavía no hay precios de costo cargados. Poné el costo de cada producto en la pantalla Productos y acá vas a ver cuánto deja cada uno.'}</div>
    </div>`;
}

function _secClientes(x){
  const g = x.g, top = x.topCliSorted;
  if(!top.length) return '';
  return `
    <div class="card">
      <div class="card-titulo">Clientes que más compraron</div>
      ${top.map(([cli, total], i) => {
        const pct = g.total_ventas > 0 ? Math.round(total / g.total_ventas * 100) : 0;
        const n = x.cantCli[cli] || 0;
        return `<div style="display:flex;align-items:center;gap:8px;padding:6px 0">
          <div style="font-size:16px;font-weight:700;color:var(--gris);width:20px">${i + 1}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:14px;font-weight:600">${esc(cli)}</div>
            ${_barra(total, top[0][1], 'var(--azul-c)')}
          </div>
          <div style="text-align:right">
            <strong style="white-space:nowrap">${$$(total)}</strong>
            <div style="font-size:11px;color:var(--gris)">${n} ${n === 1 ? 'compra' : 'compras'} · ${pct}%</div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

function _secCompras(x){
  const lista = x.compProvSorted;
  if(!lista.length) return '';
  return `
    <div class="card">
      <div class="card-titulo">Compras por proveedor</div>
      ${lista.map(([prov, total]) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0">
          <span style="font-size:14px">${esc(prov)}</span>
          <strong style="color:var(--rojo)">${$$(total)}</strong>
        </div>
        ${_barra(total, lista[0][1], 'var(--rojo)')}
      `).join('')}
    </div>`;
}

function _secDevoluciones(x){
  const g = x.g;
  if(!(g.dev_a_proveedores > 0 || g.dev_de_clientes > 0)) return '';
  return `
    <div class="card" style="background:var(--amarillo);color:#5a3d00">
      <div class="card-titulo" style="color:#5a3d00">Devoluciones del período</div>
      <div style="display:flex;justify-content:space-between;padding:4px 0">
        <span>A proveedores (resta deuda)</span><strong>${$$(g.dev_a_proveedores)}</strong>
      </div>
      <div style="display:flex;justify-content:space-between;padding:4px 0">
        <span>De clientes (resta ingreso)</span><strong>${$$(g.dev_de_clientes)}</strong>
      </div>
    </div>`;
}
