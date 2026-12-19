// ==========================================
// DEUDAS UNIFICADAS (tabs clientes / proveedores)
// ==========================================
// getDeudaContactos es de las consultas más caras (~4 s). Mostramos los saldos
// que ya conocíamos y los corregimos cuando llega la respuesta; después de
// registrar un cobro o un pago el caché queda vencido y ahí sí espera.
function _pintarDeudas(contactos){
  contactos = contactos || [];
  renderTeDeben(contactos.filter(c=>c.neto>0.01));
  renderLeDebes(contactos.filter(c=>c.neto<-0.01));
}

async function cargarDeudas(tab){
  cambiarTabDeuda(tab);
  const previo=cacheLocal('getDeudaContactos');
  if(previo) _pintarDeudas(previo);
  else{
    document.getElementById('cont-clientes-deuda').innerHTML=skeleton();
    document.getElementById('cont-proveedores').innerHTML=skeleton();
  }
  try{
    _pintarDeudas(await apiGetCached('getDeudaContactos'));
  }catch(e){
    if(!previo) _pintarDeudas([]);
  }
}

function cambiarTabDeuda(tab){
  const esCli=tab==='clientes';
  document.getElementById('cont-clientes-deuda').style.display=esCli?'block':'none';
  document.getElementById('cont-proveedores').style.display=esCli?'none':'block';
  document.getElementById('tab-clientes').className='btn '+(esCli?'btn-p':'btn-s');
  document.getElementById('tab-proveedores').className='btn '+(esCli?'btn-s':'btn-p');
}

function renderTeDeben(lista){
  _contTeDeben=lista;
  const cont=document.getElementById('cont-clientes-deuda');
  if(!lista.length){cont.innerHTML='<div class="vacio"><span class="ico">🎉</span>Nadie te debe nada</div>';return;}
  const total=lista.reduce((s,d)=>s+d.neto,0);
  cont.innerHTML=
    `<div class="card" style="background:var(--azul-s);border-left:4px solid var(--azul-c);margin-bottom:16px">
       <div class="card-titulo">Total por cobrar</div>
       <div class="card-valor" style="color:var(--azul)">${$$(total)}</div>
     </div>`+
    lista.map((d,i)=>`
      <div class="venta-row" style="cursor:pointer" onclick="abrirCuentaContacto(_contTeDeben[${i}].contacto)">
        <div class="avatar">${esc(iniciales(d.contacto))}</div>
        <div class="venta-main">
          <div class="item-nombre">${esc(d.contacto)}</div>
          <div class="item-det">${d.total_compras>0?'También le comprás · ':''}Ventas: ${$$(d.total_ventas)}</div>
        </div>
        <div class="venta-right">
          <div class="item-val rojo">${$$(d.neto)}</div>
          <div style="font-size:12px;color:var(--gris)">Ver cuenta →</div>
        </div>
      </div>`).join('');
}

function renderLeDebes(lista){
  _contLeDebes=lista;
  const cont=document.getElementById('cont-proveedores');
  if(!lista.length){cont.innerHTML='<div class="vacio"><span class="ico">🎉</span>No le debés nada a nadie</div>';return;}
  const total=lista.reduce((s,d)=>s+Math.abs(d.neto),0);
  cont.innerHTML=
    `<div class="card" style="background:var(--rojo-s);margin-bottom:16px">
       <div class="card-titulo">Total por pagar</div>
       <div class="card-valor" style="color:var(--rojo)">${$$(total)}</div>
     </div>`+
    lista.map((d,i)=>`
      <div class="venta-row" style="cursor:pointer" onclick="abrirCuentaContacto(_contLeDebes[${i}].contacto)">
        <div class="avatar">${esc(iniciales(d.contacto))}</div>
        <div class="venta-main">
          <div class="item-nombre">${esc(d.contacto)}</div>
          <div class="item-det">${d.total_ventas>0?'También te compra · ':''}Compras: ${$$(d.total_compras)}</div>
        </div>
        <div class="venta-right">
          <div class="item-val rojo">${$$(Math.abs(d.neto))}</div>
          <div style="font-size:12px;color:var(--gris)">Ver cuenta →</div>
        </div>
      </div>`).join('');
}

// Período del ticket de estado de cuenta (mes / 30d / todo)
function setCuentaRango(r){
  _cuentaRango=r;
  document.querySelectorAll('#cuenta-rango button').forEach(b=>{
    b.className='btn btn-sm ec-chip '+(b.dataset.r===r?'btn-p':'btn-s');
  });
}

// Los botones de ticket arrancan DESHABILITADOS y se prenden recién cuando llega
// el historial. Antes se podía tocar "Ticket de estado de cuenta" durante el
// medio segundo del esqueleto, con _cuentaMovs vacío y _cuentaSaldo en 0, y salía
// un comprobante prolijo diciendo "✅ Al día" a alguien que te debía $10.000.
let _cuentaListo = false;

function _botonesCuenta(hayCompras, hayVentas){
  const set = (id, mostrar) => {
    const b = document.getElementById(id);
    if(!b) return;
    b.style.display = mostrar ? 'block' : 'none';
    b.disabled = !_cuentaListo;
    b.style.opacity = _cuentaListo ? 1 : .5;
  };
  set('btn-ticket-cuenta', true);
  set('btn-registro-compras', !!hayCompras);
  set('btn-ver-boletas', !!hayVentas && typeof abrirBoletasDe === 'function');
}

async function abrirCuentaContacto(nombre){
  document.getElementById('cuenta-titulo').textContent='Cuenta: '+nombre;
  document.getElementById('cuenta-nombre').value=nombre;
  _cuentaNombre=nombre;
  _cuentaMovs=[]; _cuentaSaldo=0; _cuentaListo=false;
  setCuentaRango(_cuentaRango||'30d');
  _botonesCuenta(false);
  document.getElementById('cuenta-tabla').innerHTML=skeleton(2);
  document.getElementById('cuenta-saldo').textContent='Cargando…';
  document.getElementById('cuenta-saldo').className='ec-frase';
  document.getElementById('cuenta-saldo-box').className='ec-resumen';
  document.getElementById('cuenta-datos').innerHTML='';
  abrirModal('modal-contacto');
  try{
    const h=await apiGet('getHistorialContacto',{contacto:nombre});
    if(_cuentaNombre!==nombre) return;   // el usuario ya abrió otra cuenta
    _cuentaSaldo=h.saldo_total;
    _cuentaListo=true;
    renderCuentaContacto(h);
  }catch(e){document.getElementById('cuenta-tabla').innerHTML='<div class="vacio">Error: '+esc(e.message)+'</div>';}
}

// ---------- Lógica pura del estado de cuenta (sin DOM, con tests) ----------
// Los movimientos llegan del más viejo al más nuevo; `saldo` es el saldo corrido
// DESPUÉS de ese movimiento (positivo: te debe; negativo: le debés).
const CUENTA_MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const CUENTA_DIAS = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const CUENTA_MAX_INICIAL = 60;   // movimientos que se dibujan de entrada (celulares viejos)
let _cuentaVerTodo = false;

// "Lun 15/12" a partir de 'YYYY-MM-DD'
function cuentaFechaCorta(f){
  const p = String(f || '').slice(0, 10).split('-');
  if(p.length !== 3) return '';
  const d = new Date(+p[0], +p[1] - 1, +p[2]);
  return (CUENTA_DIAS[d.getDay()] || '') + ' ' + p[2] + '/' + p[1];
}

// Del más nuevo al más viejo, guardando el índice original (los botones de
// editar/borrar pago trabajan con _cuentaMovs[i]).
function cuentaOrdenar(movs){
  return (movs || []).map((m, i) => ({ m, i })).reverse();
}

// Agrupa (ya ordenado) bajo encabezados de mes: "Diciembre 2026".
function cuentaAgrupar(items){
  const grupos = [];
  items.forEach(it => {
    const f = String(it.m.fecha || '').slice(0, 7);
    const mm = +f.slice(5, 7);
    const titulo = (f.length === 7 && mm >= 1 && mm <= 12) ? CUENTA_MESES[mm - 1] + ' ' + f.slice(0, 4) : 'Sin fecha';
    let g = grupos[grupos.length - 1];
    if(!g || g.clave !== f){ g = { clave: f, titulo, filas: [] }; grupos.push(g); }
    g.filas.push(it);
  });
  return grupos;
}

// Es "solo proveedor" si hay movimientos de compra/pago a proveedor y ninguno de cliente.
function cuentaEsProv(movs){
  const hayCli  = (movs || []).some(m => m.tipo === 'venta' || m.tipo === 'pago_cli' || m.tipo === 'dev_cli');
  const hayProv = (movs || []).some(m => m.tipo === 'compra' || m.tipo === 'pago_prov' || m.tipo === 'dev_prov');
  return hayProv && !hayCli;
}

// Contacto que solo es cliente (sin compras ni pagos a proveedor).
function cuentaEsSoloCliente(movs){
  const hayCli  = (movs || []).some(m => m.tipo === 'venta' || m.tipo === 'pago_cli' || m.tipo === 'dev_cli');
  const hayProv = (movs || []).some(m => m.tipo === 'compra' || m.tipo === 'pago_prov' || m.tipo === 'dev_prov');
  return hayCli && !hayProv;
}

// Frase grande de arriba. tono: deuda (rojo) | prov (azul) | ok (verde)
function cuentaResumen(saldo, soloCliente){
  const s = Number(saldo) || 0;
  if(s > 0.01)  return { frase: 'Te debe ' + $$(s),     tono: 'deuda' };
  if(s < -0.01) return { frase: soloCliente ? 'Tiene ' + $$(-s) + ' a favor' : 'Le debés ' + $$(-s), tono: 'prov' };
  return { frase: '✓ Está al día', tono: 'ok' };
}

// Saldo que quedó después de cada movimiento, dicho con palabras.
function cuentaSaldoTexto(saldo, esProv){
  const s = Number(saldo) || 0;
  if(s > 0.01)  return { txt: 'Quedó debiendo ' + $$(s), tono: 'deuda' };
  if(s < -0.01) return { txt: (esProv ? 'Le quedaste debiendo ' : 'Quedó a favor ') + $$(-s), tono: 'prov' };
  return { txt: 'Quedó al día', tono: 'ok' };
}

// Etiqueta, importe y aclaración de cada fila. tono: deuda | prov | pago | neutro
function cuentaFila(m){
  const d = Number(m.delta) || 0, a = Math.abs(d);
  const total = Number(m.total) || 0, pagado = Number(m.pagado) || 0;
  switch(m.tipo){
    case 'venta':
      if(d > 0.01) return { etiqueta: 'Compra', tono: 'deuda', monto: '+ ' + $$(d), caption: 'a cuenta',
        extra: pagado > 0.01 ? 'Total ' + $$(total) + ' · pagó ' + $$(pagado) : '' };
      return { etiqueta: 'Compra', tono: 'neutro', monto: $$(total), caption: 'pagó en el momento', extra: '' };
    case 'pago_cli':
      return { etiqueta: 'Pago', tono: 'pago', monto: '− ' + $$(a), caption: 'pagó', extra: '' };
    case 'dev_cli':
      return { etiqueta: 'Devolución', tono: 'pago', monto: '− ' + $$(a), caption: 'se le descontó', extra: '' };
    case 'compra':
      if(-d > 0.01) return { etiqueta: 'Le compraste', tono: 'prov', monto: '+ ' + $$(-d), caption: 'a cuenta',
        extra: pagado > 0.01 ? 'Total ' + $$(total) + ' · pagaste ' + $$(pagado) : '' };
      return { etiqueta: 'Le compraste', tono: 'neutro', monto: $$(total), caption: 'pagaste en el momento', extra: '' };
    case 'pago_prov':
      return { etiqueta: 'Le pagaste', tono: 'pago', monto: '− ' + $$(a), caption: 'pagaste', extra: '' };
    case 'dev_prov':
      return { etiqueta: 'Devolución', tono: 'pago', monto: '− ' + $$(a), caption: 'te descontó', extra: '' };
    default:
      return { etiqueta: 'Movimiento', tono: d > 0 ? 'deuda' : 'pago', monto: (d > 0 ? '+ ' : '− ') + $$(a), caption: '', extra: '' };
  }
}

// Texto de la fila: resumen de ítems si hay, si no la descripción. (Sin escapar.)
function cuentaDescripcion(m){
  const items = m.items || [];
  if((m.tipo === 'venta' || m.tipo === 'compra') && items.length){
    return items.map(it => (it.producto || it.producto_insumo || '') + ' (' + _cantCorta(it.cantidad) + ')').join(', ');
  }
  return m.descripcion || '';
}

// "Última compra: 15/12 · $3.000" y similares, con el wording de cada tipo.
function cuentaUltimos(movs){
  const defs = [['venta','Última compra'], ['compra','Última compra que le hiciste'],
                ['pago_cli','Último pago'], ['pago_prov','Último pago que le hiciste']];
  const out = [];
  defs.forEach(([tipo, rotulo]) => {
    for(let i = (movs || []).length - 1; i >= 0; i--){
      const m = movs[i];
      if(m.tipo !== tipo) continue;
      const f = String(m.fecha || '').slice(0, 10);
      const monto = (tipo === 'venta' || tipo === 'compra') ? Number(m.total) || 0 : Math.abs(Number(m.delta) || 0);
      out.push(rotulo + ': ' + f.slice(8, 10) + '/' + f.slice(5, 7) + ' · ' + $$(monto));
      break;
    }
  });
  return out;
}

// ---------- Dibujo ----------
function renderCuentaContacto(h){
  _cuentaMovs=h.movimientos; _cuentaNombre=h.contacto; _cuentaVerTodo=false;
  _botonesCuenta(h.movimientos.some(m=>m.tipo==='compra'), h.movimientos.some(m=>m.tipo==='venta'));
  _pintarCuentaLista();

  const saldo=h.saldo_total;
  const soloCli=cuentaEsSoloCliente(h.movimientos);
  const res=cuentaResumen(saldo,soloCli);
  document.getElementById('cuenta-saldo-box').className='ec-resumen ec-bg-'+res.tono;
  const val=document.getElementById('cuenta-saldo');
  val.textContent=res.frase; val.className='ec-frase ec-c-'+res.tono;
  document.getElementById('cuenta-datos').innerHTML=cuentaUltimos(h.movimientos).map(t=>`<div>${esc(t)}</div>`).join('');
  const btnT=document.getElementById('btn-cuenta-total');
  const btnP=document.getElementById('btn-cuenta-parcial');
  if(saldo>0.01){
    btnT.style.display='block'; btnT.textContent='Registrar cobro total ('+$$(saldo)+')';
    btnP.style.display='block'; btnP.textContent='Registrar cobro parcial';
  }else if(saldo<-0.01 && !soloCli){
    // Cliente con saldo a favor: no se muestra nada acá (el modal de pago es de proveedores).
    btnT.style.display='block'; btnT.textContent='Registrar pago total ('+$$(-saldo)+')';
    btnP.style.display='block'; btnP.textContent='Registrar pago parcial';
  }else{
    btnT.style.display='none'; btnP.style.display='none';
  }
}

function _filaCuentaHTML(it, esProv){
  const m=it.m, i=it.i;
  const f=cuentaFila(m);
  const sd=cuentaSaldoTexto(m.saldo, esProv);
  const esPago=(m.tipo==='pago_cli'||m.tipo==='pago_prov');
  let acc='';
  if(m.tipo==='venta') acc+=`<button class="btn btn-s ec-btn" onclick="cuentaAbrirBoleta(${i})">${svgIcon('ticket',15)} Boleta</button>`;
  if(esPago) acc+=`<button class="btn btn-s ec-btn ec-btn-ico" aria-label="Editar pago" onclick="editarPagoMov(${i})">${svgIcon('edit',16)}</button><button class="btn btn-s ec-btn ec-btn-ico" aria-label="Eliminar pago" onclick="borrarPagoMov(${i})">${svgIcon('trash',16)}</button>`;
  return `<div class="ec-fila">
    <div class="ec-linea">
      <span class="ec-tipo ec-t-${f.tono}"${m.tipo==='venta'?' title="Venta a este cliente" aria-label="Venta a este cliente"':''}>${esc(f.etiqueta)}</span>
      <span class="ec-fecha">${esc(cuentaFechaCorta(m.fecha))}</span>
    </div>
    <div class="ec-cuerpo">
      <div class="ec-desc">${esc(cuentaDescripcion(m))}</div>
      <div class="ec-monto ec-c-${f.tono}">${esc(f.monto)}${f.caption?`<small>${esc(f.caption)}</small>`:''}</div>
    </div>
    ${f.extra?`<div class="ec-extra">${esc(f.extra)}</div>`:''}
    <div class="ec-saldo ec-c-${sd.tono}">${esc(sd.txt)}</div>
    ${acc?`<div class="ec-acciones">${acc}</div>`:''}
  </div>`;
}

function _pintarCuentaLista(){
  const cont=document.getElementById('cuenta-tabla');
  const movs=_cuentaMovs||[];
  if(!movs.length){cont.innerHTML='<div class="vacio"><span class="ico">📋</span>Sin movimientos</div>';return;}
  const esProv=cuentaEsProv(movs);
  let items=cuentaOrdenar(movs);
  const resto=items.length-CUENTA_MAX_INICIAL;
  const recortar=!_cuentaVerTodo && resto>0;
  if(recortar) items=items.slice(0,CUENTA_MAX_INICIAL);
  cont.innerHTML=cuentaAgrupar(items).map(g=>
    `<div class="ec-mes">${esc(g.titulo)}</div>`+g.filas.map(it=>_filaCuentaHTML(it,esProv)).join('')
  ).join('')+(recortar?`<button class="btn btn-s ec-mas" onclick="cuentaVerMas()">Ver movimientos anteriores (${resto})</button>`:'');
}

function cuentaVerMas(){ _cuentaVerTodo=true; _pintarCuentaLista(); }

// Boleta de una venta del historial. Si boletas.js no está, arma el comprobante
// con lo que trae el movimiento.
function cuentaAbrirBoleta(i){
  const m=(_cuentaMovs||[])[i]; if(!m) return;
  if(typeof abrirBoleta==='function'){ abrirBoleta(m.id, m.fecha); return; }
  // Respaldo APROXIMADO: el historial no trae la forma de pago real, se deduce de lo pagado.
  ticketVenta({pedido_id:m.id, fecha:m.fecha, cliente:_cuentaNombre,
    forma_pago:(Number(m.pagado)||0)>=(Number(m.total)||0)?'efectivo':'credito',
    monto_pagado:m.pagado, total:m.total, descripcion:m.descripcion, items:m.items||[]});
}

function cuentaVerBoletas(){
  const nombre=_cuentaNombre;
  cerrarModal('modal-contacto');
  if(typeof abrirBoletasDe==='function') abrirBoletasDe(nombre);
}

function cuentaSaldarTotal(){
  const nombre=document.getElementById('cuenta-nombre').value;
  cerrarModal('modal-contacto');
  if(_cuentaSaldo>0){
    document.getElementById('ab-cliente').value=nombre;
    document.getElementById('ab-monto').value=Math.round(_cuentaSaldo);
    document.getElementById('ab-fecha').value=hoy();
    document.getElementById('ab-nota').value='Liquidación total';
    abrirModal('modal-abono');
  }else{
    document.getElementById('ab-prov').value=nombre;
    document.getElementById('ab-monto-prov').value=Math.round(-_cuentaSaldo);
    document.getElementById('ab-fecha-prov').value=hoy();
    abrirModal('modal-abono-prov');
  }
}

function cuentaSaldarParcial(){
  const nombre=document.getElementById('cuenta-nombre').value;
  cerrarModal('modal-contacto');
  if(_cuentaSaldo>0){
    document.getElementById('ab-cliente').value=nombre;
    document.getElementById('ab-monto').value='';
    document.getElementById('ab-fecha').value=hoy();
    document.getElementById('ab-nota').value='';
    abrirModal('modal-abono');
  }else{
    document.getElementById('ab-prov').value=nombre;
    document.getElementById('ab-monto-prov').value='';
    document.getElementById('ab-fecha-prov').value=hoy();
    abrirModal('modal-abono-prov');
  }
}

async function guardarAbono(){
  const cliente=document.getElementById('ab-cliente').value;
  const monto=parseFloat(document.getElementById('ab-monto').value);
  const fecha=document.getElementById('ab-fecha').value||hoy();
  const nota=document.getElementById('ab-nota').value.trim();
  if(!(monto>0)){toast('Ingresá un monto válido','error');return;}
  toast('Guardando...','guardando');
  try{
    await apiPost('registrarPagoCliente',{cliente,monto,fecha,nota});
    cerrarModal('modal-abono');
    ocultarToast(); toast('✅ Abono registrado','exito');
    cargarDeudas('clientes');
  }catch(e){ocultarToast();toast('❌ '+e.message,'error');}
}

async function guardarAbonoProv(){
  const proveedor=document.getElementById('ab-prov').value;
  const monto=parseFloat(document.getElementById('ab-monto-prov').value);
  const fecha=document.getElementById('ab-fecha-prov').value||hoy();
  if(!(monto>0)){toast('Ingresá un monto válido','error');return;}
  toast('Guardando...','guardando');
  try{
    await apiPost('registrarPagoProveedor',{proveedor,monto,fecha});
    cerrarModal('modal-abono-prov');
    ocultarToast(); toast('✅ Pago registrado','exito');
    cargarDeudas('proveedores');
  }catch(e){ocultarToast();toast('❌ '+e.message,'error');}
}



// ==========================================
// SELECCIÓN DE MOVIMIENTOS PARA EL ESTADO DE CUENTA
// ==========================================
// El período (Mes / 30 días / Todo) PREFILTRA: la pantalla se abre con esos
// movimientos ya tildados y se destilda lo que no va. Un toque para el caso
// normal, control fino cuando hace falta.
//
// `_selTipo`:
//   'cuenta'  → todos los movimientos (ventas, cobros, compras, devoluciones)
//               → estado de cuenta para mandarle al cliente
//   'compra'  → solo las compras → registro interno consolidado del proveedor
let _selTipo = 'cuenta';
let _selLista = [];        // movimientos ofrecidos, del más nuevo al más viejo
let _selMarcadas = {};

const SEL_AVISO_LARGO = 40;   // arriba de esto el comprobante ya es incómodo de leer

function abrirSeleccion(tipo){
  if(!_cuentaListo) return;
  _selTipo = tipo;
  const movs = _cuentaMovs || [];

  if(tipo === 'compra'){
    _selLista = movs.filter(m => m.tipo === 'compra').slice().reverse();
    if(!_selLista.length){ toast('No hay compras a este contacto', 'error'); return; }
    _selMarcadas = {};
    _selLista.forEach((m, i) => { _selMarcadas[i] = true; });
    document.getElementById('sel-titulo').textContent = 'Registro de compras de ' + _cuentaNombre;
    document.getElementById('sel-ayuda').textContent = 'Elegí las compras que querés juntar en un solo registro interno.';
  }else{
    // El período elegido arriba decide qué viene tildado; el resto se ofrece igual.
    const r = _rangoCuenta(_cuentaRango || '30d');
    const dentro = m => {
      const f = String(m.fecha || '').slice(0, 10);
      if(!f) return false;
      return (!r.desde || f >= r.desde) && (!r.hasta || f <= r.hasta);
    };
    _selLista = movs.slice().reverse();
    if(!_selLista.length){ toast('Esta cuenta no tiene movimientos', 'error'); return; }
    _selMarcadas = {};
    _selLista.forEach((m, i) => { _selMarcadas[i] = dentro(m); });
    if(!Object.values(_selMarcadas).some(Boolean)) _selLista.forEach((m, i) => { _selMarcadas[i] = true; });
    document.getElementById('sel-titulo').textContent = 'Estado de cuenta de ' + _cuentaNombre;
    document.getElementById('sel-ayuda').textContent =
      'Vienen tildados los movimientos de "' + r.label.toLowerCase() + '". Destildá lo que no querés que aparezca, o tildá alguno más viejo.';
  }
  renderSeleccion();
  abrirModal('modal-seleccion');
}

function selMarcarTodas(v){
  _selLista.forEach((m, i) => { _selMarcadas[i] = v; });
  renderSeleccion();
}

function selToggle(i){
  _selMarcadas[i] = !_selMarcadas[i];
  renderSeleccion();
}

// Etiqueta e importe de cada fila, según el tipo de movimiento.
function _selFila(m){
  const d = Number(m.delta) || 0;
  const ico = {venta:'🛒', pago_cli:'💰', compra:'📦', pago_prov:'📤', dev_cli:'↩️', dev_prov:'↩️'}[m.tipo] || '•';
  const sumaDeuda = d > 0.01;
  return {
    ico,
    titulo: _tituloMov(m),
    monto: (sumaDeuda ? '+' : '−') + $$(Math.abs(d)),
    color: sumaDeuda ? 'var(--rojo)' : 'var(--verde-c)',
    detalle: (m.items || []).map(it =>
      esc(it.producto || it.producto_insumo || '') + ' (' + _cantCorta(it.cantidad) + ')'
    ).join(', ')
  };
}

function renderSeleccion(){
  const cont = document.getElementById('sel-lista');
  cont.innerHTML = _selLista.map((m, i) => {
    const f = _selFila(m);
    const marcada = !!_selMarcadas[i];
    const pend = (Number(m.total) || 0) - (Number(m.pagado) || 0);
    return `<div onclick="selToggle(${i})" style="display:flex;gap:10px;align-items:flex-start;padding:10px;border:2px solid ${marcada?'var(--azul-c)':'var(--borde)'};background:${marcada?'var(--azul-s)':'var(--blanco)'};border-radius:var(--radio);margin-bottom:6px;cursor:pointer">
      <div style="font-size:20px;line-height:1.1">${marcada?'☑️':'⬜'}</div>
      <div style="flex:1;min-width:0">
        <div style="font-weight:600;font-size:14px">${f.ico} ${fmtFecha(m.fecha)} · ${esc(f.titulo)}</div>
        ${f.detalle?`<div style="font-size:12px;color:var(--gris)">${f.detalle}</div>`:''}
        ${m.total !== undefined && pend > 0.01 ? `<div style="font-size:12px;color:var(--rojo)">Pendiente ${$$(pend)}</div>` : ''}
      </div>
      <div style="font-weight:700;white-space:nowrap;color:${f.color}">${f.monto}</div>
    </div>`;
  }).join('');

  const elegidas = _selLista.filter((m, i) => _selMarcadas[i]);
  let cargos = 0, pagos = 0;
  elegidas.forEach(m => {
    const d = Number(m.delta) || 0;
    if(d > 0) cargos += d; else pagos += -d;
  });
  const esCuenta = _selTipo === 'cuenta';
  document.getElementById('sel-resumen').innerHTML =
    `<div style="display:flex;justify-content:space-between"><span style="color:var(--gris)">Movimientos elegidos</span><strong>${elegidas.length} de ${_selLista.length}</strong></div>
     ${esCuenta
        ? `<div style="display:flex;justify-content:space-between"><span style="color:var(--gris)">Suman a la deuda</span><strong style="color:var(--rojo)">+${$$(cargos)}</strong></div>
           <div style="display:flex;justify-content:space-between"><span style="color:var(--gris)">Restan (pagos)</span><strong style="color:var(--verde-c)">−${$$(pagos)}</strong></div>
           <div style="display:flex;justify-content:space-between;border-top:1px solid var(--borde);margin-top:4px;padding-top:4px"><span style="color:var(--gris)">Saldo real de la cuenta</span><strong>${$$(Math.abs(_cuentaSaldo))}</strong></div>`
        : `<div style="display:flex;justify-content:space-between"><span style="color:var(--gris)">Total comprado</span><strong>${$$(elegidas.reduce((a,m)=>a+(Number(m.total)||0),0))}</strong></div>`}
     ${elegidas.length > SEL_AVISO_LARGO ? `<div style="color:var(--rojo);font-size:12px;margin-top:6px">Son muchos movimientos: el comprobante va a quedar muy largo para leer en el celular.</div>` : ''}`;

  const btn = document.getElementById('btn-sel-generar');
  btn.disabled = !elegidas.length;
  btn.style.opacity = elegidas.length ? 1 : .5;
  btn.textContent = esCuenta
    ? (elegidas.length ? `🎟️ Generar estado de cuenta (${elegidas.length})` : '🎟️ Generar estado de cuenta')
    : (elegidas.length ? `📦 Generar registro (${elegidas.length})` : '📦 Generar registro');
}

function _cantCorta(n){
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return v.toLocaleString('es-AR', {maximumFractionDigits: 2});
}

async function selGenerar(){
  const elegidas = _selLista.filter((m, i) => _selMarcadas[i]);
  if(!elegidas.length) return;
  cerrarModal('modal-seleccion');
  if(_selTipo === 'cuenta') await ticketEstadoCuenta(elegidas);
  else                      await ticketRegistroCompras(_cuentaNombre, elegidas);
}
