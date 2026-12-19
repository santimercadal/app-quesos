// ==========================================
// BOLETAS: buscar una venta de cualquier día y volver a mandar su boleta
// ==========================================
// Antes la boleta solo se podía reenviar desde "Movimientos de hoy": al día
// siguiente "desaparecía" y terminaban mandando todo el estado de cuenta. Acá se
// busca por nombre del cliente o número de venta, en cualquier fecha.
//
// Dato: api('buscarBoletas') (migración 18), paginado de a 20. Si el servidor
// todavía no la tiene, se usa getVentas y se filtra en el teléfono (mismo
// resultado, un poco más lento). Se recuerda por 24 h (_marcarNoSoportado de
// core.js) para no pedir una acción que falla en cada búsqueda.

const B_PAGINA = 20;
const B_DIAS_LOCAL = 365;   // sin servidor nuevo, "Todas" mira solo el último año para no traer de más

let _boletasLista = [];     // lo que se ve en pantalla (los botones indexan contra esto)
let _bHayMas = false;
let _bChip = 'todas';       // todas | hoy | ayer | 7 | 30 | '' (día puntual)
let _bReq = 0;              // contador: una respuesta vieja no pisa a una más nueva
let _bTimer = null;
let _bLocalBase = null;     // modo sin servidor nuevo: {clave, lista} con el período ya traído

// ---------- Helpers puros (con prueba en tests/unit/boletas.test.js) ----------
// Para comparar nombres: sin tildes, sin mayúsculas, espacios simples.
function normTxt(s){
  return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Mismo criterio que el servidor: parte del nombre del cliente O del número de venta.
// Sin texto devuelve todo.
function filtrarBoletasLocal(lista, q){
  const t = normTxt(q);
  if(!t) return lista.slice();
  return lista.filter(p => normTxt(p.cliente).includes(t) || normTxt(p.pedido_id).includes(t));
}

function _bSumarDias(f, n){
  const d = new Date(f + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return new Intl.DateTimeFormat('en-CA').format(d);
}

function _bRango(){
  const dia = document.getElementById('b-dia').value;
  if(dia) return {desde: dia, hasta: dia};
  const h = hoy();
  if(_bChip === 'hoy') return {desde: h, hasta: h};
  if(_bChip === 'ayer'){ const a = _bSumarDias(h, -1); return {desde: a, hasta: a}; }
  if(_bChip === '7') return {desde: _bSumarDias(h, -6), hasta: h};
  if(_bChip === '30') return {desde: _bSumarDias(h, -29), hasta: h};
  return {};
}

function _bEtiquetaDia(f){
  const h = hoy();
  if(f === h) return 'Hoy';
  if(f === _bSumarDias(h, -1)) return 'Ayer';
  const sem = new Date(f + 'T12:00:00').toLocaleDateString('es-AR', {weekday: 'long'});
  const [, m, d] = f.split('-');
  return sem.charAt(0).toUpperCase() + sem.slice(1) + ' ' + d + '/' + m;
}

// ---------- Datos ----------
async function _bPedirLocal(q, rango, offset){
  const h = hoy();
  const desde = rango.desde || _bSumarDias(h, -B_DIAS_LOCAL);
  const hasta = rango.hasta || h;
  const clave = desde + '|' + hasta;
  if(offset === 0 || !_bLocalBase || _bLocalBase.clave !== clave){
    const r = await apiGetCached('getVentas', {desde, hasta});
    _bLocalBase = {clave, lista: (r.pedidos || []).slice().reverse()};   // más reciente primero
  }
  const f = filtrarBoletasLocal(_bLocalBase.lista, q);
  return {boletas: f.slice(offset, offset + B_PAGINA), hay_mas: offset + B_PAGINA < f.length};
}

async function _bPedir(q, rango, offset){
  if(_soporta('buscarBoletas')){
    const params = {limite: B_PAGINA, offset};
    if(q) params.q = q;
    if(rango.desde) params.desde = rango.desde;
    if(rango.hasta) params.hasta = rango.hasta;
    try{
      const r = await apiGet('buscarBoletas', params);
      return {boletas: r.boletas || [], hay_mas: !!r.hay_mas};
    }catch(e){
      if(!_esDesconocida(e)) throw e;
      _marcarNoSoportado('buscarBoletas');
    }
  }
  return _bPedirLocal(q, rango, offset);
}

async function _bBuscar(mas){
  const n = ++_bReq;
  const cont = document.getElementById('b-resultados');
  const q = document.getElementById('b-buscar').value.trim().slice(0, 80);
  const rango = _bRango();
  const offset = mas ? _boletasLista.length : 0;
  if(!mas){ _boletasLista = []; _bHayMas = false; cont.innerHTML = skeleton(3); }
  else{
    const bt = document.getElementById('b-mas');
    if(bt){ bt.disabled = true; bt.textContent = 'Buscando...'; }
  }
  try{
    const r = await _bPedir(q, rango, offset);
    if(n !== _bReq) return;   // llegó tarde: ya hay otra búsqueda en curso
    if(mas){
      const ya = new Set(_boletasLista.map(p => p.pedido_id));
      _boletasLista = _boletasLista.concat(r.boletas.filter(p => !ya.has(p.pedido_id)));
    }else{
      _boletasLista = r.boletas;
    }
    _bHayMas = r.hay_mas;
    _bRender();
  }catch(e){
    if(n !== _bReq) return;
    if(mas){
      _bRender();
      toast('❌ ' + e.message, 'error');
    }else{
      cont.innerHTML = '<div class="vacio"><span class="ico">❌</span>' + esc(e.message || 'No se pudo buscar') +
        '<button class="btn btn-p b-reintentar" data-uso="boletas-reintentar" onclick="boletasReintentar()">Reintentar</button></div>';
    }
  }
}

// ---------- Pantalla ----------
function _bRender(){
  const cont = document.getElementById('b-resultados');
  if(!_boletasLista.length){
    cont.innerHTML = '<div class="vacio"><span class="ico">🔍</span>No encontramos boletas con esa búsqueda' +
      '<div class="b-tip">Probá con parte del nombre</div></div>';
    return;
  }
  let html = '<div class="b-cuenta">Mostrando ' + _boletasLista.length + (_boletasLista.length === 1 ? ' boleta' : ' boletas') + '</div>';
  if(_bLocalBase && !_soporta('buscarBoletas') && _bChip === 'todas' && !document.getElementById('b-dia').value){
    html += '<div class="b-cuenta b-ultimo-anio">Mostrando el último año</div>';
  }
  let dia = null;
  _boletasLista.forEach((p, i) => {
    if(p.fecha !== dia){
      dia = p.fecha;
      html += '<div class="b-dia-titulo">' + esc(_bEtiquetaDia(p.fecha)) + '</div>';
    }
    const badge = p.forma_pago === 'efectivo' ? 'badge-efectivo' : p.forma_pago === 'transferencia' ? 'badge-trans' : 'badge-credito';
    const deuda = Number(p.total) - Number(p.monto_pagado);
    const resumen = (p.items || []).map(it => it.producto + ' (' + Number(it.cantidad) + ')').join(', ');
    html += '<div class="b-card">' +
      '<div class="b-fila">' +
        '<div class="b-cliente">' + esc(p.cliente || '(sin nombre)') + '</div>' +
        '<div class="b-total">' + $$(p.total) + '</div>' +
      '</div>' +
      '<div class="b-fila b-meta">' +
        '<span class="badge ' + badge + '">' + esc(p.forma_pago || '') + '</span>' +
        (deuda > 0 ? '<span class="b-debe">Debe ' + $$(deuda) + '</span>' : '') +
      '</div>' +
      (resumen ? '<div class="b-items">' + esc(resumen) + '</div>' : '') +
      '<div class="b-id">N.º ' + esc(p.pedido_id) + ' · ' + iconoOperador(p.operador, 13) + ' ' + esc(p.operador || '') + '</div>' +
      '<button class="btn btn-p b-ver" data-uso="boletas-ver" onclick="ticketVenta(_boletasLista[' + i + '])">' + svgIcon('ticket', 20) + ' Ver boleta</button>' +
    '</div>';
  });
  if(_bHayMas){
    html += '<button class="btn btn-s b-mas" id="b-mas" data-uso="boletas-ver-mas" onclick="boletasVerMas()">Ver más boletas</button>';
  }
  cont.innerHTML = html;
}

function _bActualizarLimpiar(){
  const b = document.getElementById('b-limpiar');
  if(b) b.style.display = document.getElementById('b-buscar').value ? '' : 'none';
}

function _bMarcarChip(k){
  document.querySelectorAll('#b-chips .tab').forEach(t => t.classList.toggle('activo', t.getAttribute('data-b') === k));
}

function cargarBoletas(){
  _bActualizarLimpiar();
  _bBuscar(false);
}

function boletasEscribio(){
  _bActualizarLimpiar();
  clearTimeout(_bTimer);
  _bTimer = setTimeout(() => _bBuscar(false), 300);
}

function boletasLimpiar(){
  const i = document.getElementById('b-buscar');
  i.value = '';
  _bActualizarLimpiar();
  clearTimeout(_bTimer);
  _bBuscar(false);
  i.focus();
}

function boletasChip(k){
  _bChip = k;
  document.getElementById('b-dia').value = '';
  _bMarcarChip(k);
  _bBuscar(false);
}

function boletasDia(v){
  if(v){ _bChip = ''; _bMarcarChip(''); }
  else{ _bChip = 'todas'; _bMarcarChip('todas'); }
  _bBuscar(false);
}

function boletasVerMas(){ _bBuscar(true); }
function boletasReintentar(){ _bBuscar(false); }

// ---------- Para otras pantallas ----------
// Abre la boleta de UNA venta (la del estado de cuenta, por ejemplo).
async function abrirBoleta(pedidoId, fecha){
  let p = null;
  try{
    if(_soporta('buscarBoletas')){
      try{
        const r = await apiGet('buscarBoletas', {q: String(pedidoId || ''), limite: 5});
        p = (r.boletas || []).find(x => x.pedido_id === pedidoId) || null;
      }catch(e){
        if(!_esDesconocida(e)) throw e;
        _marcarNoSoportado('buscarBoletas');
      }
    }
    if(!p && fecha){
      const r = await apiGetCached('getVentas', {desde: fecha, hasta: fecha});
      p = (r.pedidos || []).find(x => x.pedido_id === pedidoId) || null;
    }
  }catch(e){
    toast('❌ ' + e.message, 'error');
    return;
  }
  if(!p){ toast('No se encontró esa venta', 'error'); return; }
  ticketVenta(p);
}

// Abre la pantalla Boletas con el nombre del cliente ya escrito.
function abrirBoletasDe(cliente){
  document.getElementById('b-buscar').value = String(cliente || '').trim().slice(0, 80);
  document.getElementById('b-dia').value = '';
  _bChip = 'todas';
  _bMarcarChip('todas');
  irA('boletas');   // irA llama a cargarBoletas(), que lee lo que quedó escrito
}
