// ==========================================
// CONFIG
// ==========================================
const SUPABASE_URL    = 'https://yhqwauhketdyelusqkpi.supabase.co';
const SUPABASE_KEY    = 'sb_publishable_U3764InF9YZdLldlcfvigQ_w7yYah51';   // clave publicable: es pública por diseño
const DOMINIO_USUARIOS = 'quesos.invalid';   // "juan" entra como juan@quesos.invalid (TLD reservado, no registrable)

// Cliente con sesión persistente (localStorage) y renovación automática del token.
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'quesos-auth' }
});

// ==========================================
// ÍCONOS (SVG de línea, reemplazan a los emojis en botones)
// Un solo trazo coherente con los íconos del menú. currentColor => heredan
// el color del botón, así funcionan en claro y oscuro sin tocar nada.
// ==========================================
const ICON_PATHS = {
  trash:'<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  edit:'<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
  ticket:'<path d="M4 6h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4V7a1 1 0 0 1 1-1z"/><line x1="9" y1="6" x2="9" y2="18" stroke-dasharray="2 2"/>',
  undo:'<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>',
  link:'<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  printer:'<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>',
  dollar:'<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  upload:'<circle cx="12" cy="12" r="10"/><polyline points="16 12 12 8 8 12"/><line x1="12" y1="16" x2="12" y2="8"/>',
  cart:'<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>',
  package:'<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  list:'<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  user:'<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
};
function svgIcon(name, size){
  const p = ICON_PATHS[name]; if(!p) return '';
  const s = size || 18;
  return `<svg class="ico-svg" viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

// Iniciales para el avatar de una fila (ej. "Doña Marta" -> "DM")
function iniciales(nombre){
  const s = (nombre || '').trim();
  if (!s) return '–';
  const p = s.split(/\s+/);
  const a = (p[0] && p[0][0]) || '';
  const b = (p[1] && p[1][0]) || '';
  return (a + b).toUpperCase() || s[0].toUpperCase();
}

// ==========================================
// ESTADO
// ==========================================
let productos = [];
let productosCompraCache = [];
let clientesCache = [];
let proveedoresCache = [];
let carrito = [];
let periodoReporte = 'mes';   // Reportes arranca en el mes actual
let carritoEdit = [];
// Listas en pantalla referenciadas por índice desde los onclick (evita inyectar
// nombres/objetos en el HTML, que rompía botones con apóstrofos, ej: "D'Angelo").
let _pedidosHoy = [];
let _contTeDeben = [];
let _contLeDebes = [];
let _cuentaSaldo = 0;
let _histCompras = [];
let _devsRender = [];
let _cuentaMovs = [];
let _cuentaNombre = '';
let _cuentaRango = '30d';       // período elegido para el ticket de estado de cuenta
let _origNombre = '';
let _origApellido = '';
let _stockList = [];
let compraCarrito = [];
let _clientesRender = [];
let _histAll = [];
let _comprasHoy = [];          // compras del día en el feed de inicio
let _histVR = [];              // ventas renderizadas en Historial
let _histCR = [];              // compras renderizadas en Historial
let _ultimaCompraTicket = null; // última compra guardada (para su ticket)

// ==========================================
// SESIÓN / OPERADOR
// ==========================================
// El operador ya no se elige: es el usuario con el que se entró (lo dice el
// servidor con getSesion). El servidor además ignora cualquier "operador"
// que mande el cliente.
let operadorActual = '';
let rolActual = '';
let _miEmail = '';   // email de la sesión (para no dejar que un admin se desactive a sí mismo)
let _saliendo = false;   // true mientras se cierra sesión a propósito
let _modoSinSesion = false;   // arrancó con sesión guardada pero sin poder renovarla (sin señal)

// ---------- EMOJI DE CADA OPERADOR ----------
// Cada uno elige el suyo en "Tu sesión"; se guarda en Supabase (migración 16)
// y se ve en el menú y al lado del nombre en ventas e historial. La lista es
// la misma que acepta el servidor (app.emojis_permitidos): si se cambia una,
// hay que cambiar la otra.
const EMOJIS_OPERADOR = ['🧀','🐄','🐐','🐑','🐖','🐔','🥛','🍕','🥖','🍷','🍇','🍯','🥐','😎','🤠','🤓','🦊','🐻',
  '🐼','🦁','🐯','🐸','🐶','🐱','🐧','🦉','⭐','🔥','⚽','🎸','🚀','🌵','🍀','👑'];
let emojiActual = '';
let _emojisOp = {};   // { "Nombre": "emoji" }

// Ícono de un operador para meter en un listado: su emoji o el muñequito.
// Lleva data-op para poder repintarlo cuando llegan los emojis del servidor.
function iconoOperador(nombre, tam) {
  const e = _emojisOp[nombre || ''];
  return '<span class="op-ico" data-op="' + esc(nombre || '') + '" data-tam="' + (tam || 13) + '">' +
    (e ? '<span class="op-emoji">' + esc(e) + '</span>' : svgIcon('user', tam || 13)) + '</span>';
}

function pintarEmojisOperador() {
  document.querySelectorAll('.op-ico[data-op]').forEach(el => {
    const e = _emojisOp[el.dataset.op];
    const tam = Number(el.dataset.tam) || 13;
    el.innerHTML = e ? '<span class="op-emoji">' + esc(e) + '</span>' : svgIcon('user', tam);
  });
  const av = document.getElementById('ses-avatar');
  if (av) {
    if (emojiActual) { av.textContent = emojiActual; av.classList.add('con-emoji'); }
    else { av.innerHTML = svgIcon('user', 26); av.classList.remove('con-emoji'); }
  }
  const ico = document.getElementById('op-icono-side');
  if (ico) {
    if (emojiActual) { ico.textContent = emojiActual; ico.classList.add('con-emoji'); }
    else { ico.innerHTML = svgIcon('user', 20); ico.classList.remove('con-emoji'); }
  }
  document.querySelectorAll('#ses-emojis .emoji-op').forEach(b => {
    const on = b.dataset.e === emojiActual;
    b.classList.toggle('activo', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

// Trae los emojis de todos. Si el servidor todavía no tiene la migración 16,
// no pasa nada: queda el muñequito.
async function cargarEmojisOperador() {
  const guardados = cacheLocal('getEmojis');
  if (guardados) { _emojisOp = guardados; pintarEmojisOperador(); }
  try {
    const res = await apiGet('getEmojis', {});
    if (res && typeof res === 'object' && !Array.isArray(res)) {
      _emojisOp = res;
      _sembrar('getEmojis', {}, res);
      pintarEmojisOperador();
    }
  } catch (e) { /* sin migración o sin señal: se queda como está */ }
}

async function elegirEmojiOperador(e) {
  const nuevo = (e === emojiActual) ? '' : e;   // tocar el elegido lo saca
  const antes = emojiActual;
  emojiActual = nuevo;
  if (nuevo) _emojisOp[operadorActual] = nuevo; else delete _emojisOp[operadorActual];
  pintarEmojisOperador();
  try {
    await apiPost('guardarEmoji', { emoji: nuevo });
    _sembrar('getEmojis', {}, _emojisOp);
    const ses = cacheLocal('getSesion');
    if (ses) _sembrar('getSesion', {}, Object.assign({}, ses, { emoji: nuevo }));
    toast(nuevo ? 'Emoji guardado' : 'Emoji sacado');
  } catch (err) {
    emojiActual = antes;
    if (antes) _emojisOp[operadorActual] = antes; else delete _emojisOp[operadorActual];
    pintarEmojisOperador();
    const msg = err.message || '';
    // 'no está en la lista' = el servidor todavía no tiene la migración 17 (🐖 🐔)
    toast(/no reconocida/i.test(msg) ? 'Falta activar los emojis en Supabase'
      : /no est[aá] en la lista/i.test(msg) ? 'Ese emoji todavía no está habilitado en el servidor'
      : 'No se pudo guardar el emoji', 'error');
  }
}

function _armarGrillaEmojis() {
  const caja = document.getElementById('ses-emojis');
  if (!caja || caja.childElementCount) return;
  EMOJIS_OPERADOR.forEach(e => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emoji-op';
    b.dataset.e = e;
    b.dataset.uso = 'elegirEmojiOperador';
    b.textContent = e;
    b.setAttribute('aria-label', 'Usar ' + e);
    b.onclick = () => elegirEmojiOperador(e);
    caja.appendChild(b);
  });
}

function actualizarChipOperador() {
  const val = operadorActual || '—';
  const chipSide = document.getElementById('chip-operador-side');
  if (chipSide) chipSide.textContent = val;
  pintarEmojisOperador();
}

function abrirModalSesion() {
  _armarGrillaEmojis();
  pintarEmojisOperador();
  document.getElementById('ses-nombre').textContent = operadorActual || '—';
  document.getElementById('ses-rol').textContent = rolActual === 'admin' ? 'Administrador' : (rolActual ? 'Operador' : '—');
  const caja = document.getElementById('ses-usuarios');
  if (caja) {
    caja.style.display = rolActual === 'admin' ? 'block' : 'none';
    if (rolActual === 'admin') cargarUsuariosAdmin();
  }
  abrirModal('modal-sesion');
}

// Lista de usuarios (solo admin): activar / desactivar.
async function cargarUsuariosAdmin() {
  const cont = document.getElementById('ses-usuarios-lista');
  if (!cont) return;
  cont.textContent = 'Cargando...';
  let lista;
  try { lista = await apiGet('listarUsuarios', {}); }
  catch (e) { cont.textContent = 'No se pudo cargar: ' + (e.message || 'error'); return; }
  cont.textContent = '';
  const miEmail = (_miEmail || '').toLowerCase();
  (lista || []).forEach(u => {
    const propio = String(u.email || '').toLowerCase() === miEmail || (!miEmail && u.nombre === operadorActual);
    const fila = document.createElement('div');
    fila.className = 'fila-usuario';
    const info = document.createElement('div');
    info.style.cssText = 'flex:1;min-width:0';
    const n = document.createElement('div');
    n.style.cssText = 'font-weight:600;color:var(--titulo)';
    n.textContent = u.nombre || '—';
    const d = document.createElement('div');
    d.style.cssText = 'font-size:13px;color:var(--gris);overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    d.textContent = (u.email || '') + ' · ' + (u.rol === 'admin' ? 'Administrador' : 'Operador');
    info.appendChild(n); info.appendChild(d);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'estado-usuario ' + (u.activo ? 'on' : 'off');
    b.textContent = u.activo ? 'Activo' : 'Inactivo';
    b.setAttribute('aria-pressed', u.activo ? 'true' : 'false');
    b.title = u.activo ? 'Tocá para desactivarlo' : 'Tocá para activarlo';
    if (propio) { b.disabled = true; b.textContent = 'Vos'; b.title = 'No podés desactivarte a vos mismo'; }
    b.onclick = async () => {
      b.disabled = true;
      try { await apiPost('activarUsuario', { email: u.email, activo: !u.activo }); }
      catch (e) { alert(e.message || 'No se pudo cambiar'); }
      cargarUsuariosAdmin();
    };
    fila.appendChild(info); fila.appendChild(b);
    cont.appendChild(fila);
  });
}

async function cerrarSesion() {
  _saliendo = true;
  // scope 'local': cierra aunque no haya señal (no depende del servidor)
  try { await sb.auth.signOut({ scope: 'local' }); } catch (e) { console.warn('signOut:', e && e.message); }
  try { localStorage.removeItem('quesos-operador'); } catch (e) {}
  _lsBorrarTodo();   // caché local de datos (prefijo qc-): no debe quedar para el próximo usuario
  location.reload();
}

// ---------- LOGIN ----------
function _emailDeUsuario(u) {
  u = String(u || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!u) return '';
  return u.indexOf('@') >= 0 ? u : u + '@' + DOMINIO_USUARIOS;
}

function mostrarLogin(msg) {
  const err = document.getElementById('login-error');
  if (err) { err.textContent = msg || ''; err.style.display = msg ? 'block' : 'none'; }
  const btn = document.getElementById('btn-login');
  if (btn) { btn.disabled = false; btn.textContent = 'Entrar'; }
  const m = document.getElementById('modal-login');
  if (m && !m.classList.contains('visible')) abrirModal('modal-login');
}

async function hacerLogin() {
  const email = _emailDeUsuario(document.getElementById('login-usuario').value);
  const clave = document.getElementById('login-clave').value;
  const err = document.getElementById('login-error');
  const btn = document.getElementById('btn-login');
  err.style.display = 'none';
  if (!email || !clave) { err.textContent = 'Ingresá usuario y contraseña'; err.style.display = 'block'; return; }
  btn.disabled = true; btn.textContent = 'Entrando...';
  try {
    const { error } = await sb.auth.signInWithPassword({ email, password: clave });
    if (error) {
      const m = String(error.message || '');
      let txt;
      if (/invalid login|invalid credentials|invalid_credentials/i.test(m) || error.status === 400) txt = 'Usuario o contraseña incorrectos';
      else if (/fetch|network|failed/i.test(m) || error.status === 0 || !error.status) txt = 'Sin conexión';
      else if (error.status === 429) txt = 'Demasiados intentos. Esperá un momento y probá de nuevo';
      else txt = 'No se pudo entrar. Probá de nuevo';
      err.textContent = txt; err.style.display = 'block';
      btn.disabled = false; btn.textContent = 'Entrar';
      return;
    }
  } catch (e) {
    err.textContent = 'Sin conexión'; err.style.display = 'block';
    btn.disabled = false; btn.textContent = 'Entrar';
    return;
  }
  // Entró: se recarga para arrancar limpio con la sesión nueva.
  location.reload();
}

// Errores que significan "no hay sesión válida" (vencida, revocada, usuario inactivo).
function _esErrorSesion(e) {
  const m = (e && e.message) || '';
  return /no autorizado|jwt|invalid.*token|refresh_token|not authenticated|auth session missing/i.test(m)
      || (e && (e.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303'));
}

// ==========================================
// API + CACHE
// ==========================================
// Cada llamada al Apps Script cuesta ~2 s fijos, sin importar cuántos datos
// devuelva. Por eso acá el objetivo no es que las consultas sean rápidas sino
// (a) hacer menos, (b) no repetir la misma dos veces, y (c) no hacer esperar a
// nadie: se pinta lo último que sabemos y se corrige cuando llega lo fresco.

const _cache    = {};   // memoria de esta sesión:  clave -> {data, ts}
const _inflight = {};   // pedidos en curso:        clave -> Promise
const _sucio    = {};   // claves que una escritura dejó vencidas
const _CACHE_TTL = 90000;
const LSK = 'qc-';      // prefijo de las claves en localStorage

function _ck(accion, params){ return accion + '|' + JSON.stringify(params||{}); }

function _lsLeer(k){
  try{ const r = localStorage.getItem(LSK+k); return r ? JSON.parse(r) : null; }
  catch(e){ return null; }
}
// getReporte se guardaba en disco y NADIE lo leia nunca: como la clave lleva el
// rango de fechas, acumulaba una entrada por cada periodo mirado, sin vencimiento
// ni tope, hasta reventar la cuota — y ahi se perdia TODO el cache, incluidos
// productos y clientes, que son los que hacen que la app abra al instante.
const _NO_PERSISTIR = new Set(['getReporte', 'getBootstrap']);
const _LS_MAX = 40;   // entradas maximas en disco

function _lsGuardar(k, data){
  if(_NO_PERSISTIR.has(k.split('|')[0])) return;
  try{ localStorage.setItem(LSK+k, JSON.stringify({data, ts:Date.now()})); }
  catch(e){ _lsPodar(); try{ localStorage.setItem(LSK+k, JSON.stringify({data, ts:Date.now()})); }catch(e2){ _lsBorrarTodo(); } }
}

// Tira la mitad mas vieja en vez de borrar todo de una.
function _lsPodar(){
  try{
    const claves = _lsClaves().map(k => {
      let ts = 0;
      try{ ts = (JSON.parse(localStorage.getItem(LSK+k))||{}).ts || 0; }catch(e){}
      return {k, ts};
    }).sort((a,b) => a.ts - b.ts);
    claves.slice(0, Math.max(1, Math.ceil(claves.length/2))).forEach(x => localStorage.removeItem(LSK+x.k));
  }catch(e){ _lsBorrarTodo(); }
}
function _lsClaves(){
  const out = [];
  try{ for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k && k.indexOf(LSK)===0) out.push(k.slice(LSK.length)); } }
  catch(e){}
  return out;
}
function _lsBorrarTodo(){
  try{ _lsClaves().forEach(k=>localStorage.removeItem(LSK+k)); }catch(e){}
}

// ---------- LECTURA CRUDA ----------
// Todo pasa por la función RPC `api(accion, p)` de Supabase, que devuelve
// directamente los datos. Con timeout: si la señal está mal, falla en 12 s
// en vez de quedar colgado.
let _suprimirLogin = false;   // init lo prende mientras consulta getSesion (él decide qué mostrar)
// Mensajes técnicos (Postgres, red, sesión) -> texto amable. Los mensajes de negocio
// escritos por nuestro SQL ('Fecha inválida', 'No autorizado', ...) pasan tal cual.
function mensajeAmigable(msg){
  const m = String(msg == null ? '' : msg);
  if(/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Sin conexión. Revisá la señal y probá de nuevo.';
  if(/JWT|token is expired|refresh token/i.test(m)) return 'La sesión venció. Volvé a entrar.';
  if(/duplicate key|violates|constraint|syntax error|column .* does not exist|relation .* does not exist|function .* does not exist|invalid input syntax|permission denied|null value in column|out of range|deadlock|canceling statement|statement timeout/i.test(m))
    return 'Hubo un problema al guardar. Probá de nuevo; si sigue, avisale al encargado.';
  return m;
}
function _errorApi(error, abortado, accion){
  if(abortado) return new Error('La conexión tardó demasiado');
  const m = String((error && error.message) || '');
  const e = new Error(m);
  if(error && error.name === 'AbortError') return new Error('La conexión tardó demasiado');
  if(_esErrorSesion(error) && _modoSinSesion){ return new Error('Sin conexión'); }
  if(_esErrorSesion(error)){ if(!_suprimirLogin) mostrarLogin('Tu sesión venció. Entrá de nuevo.'); e.sesion = true; e.message = m || 'No autorizado'; return e; }
  // Falla de red: supabase-js la devuelve como error sin código de Postgres.
  if(error && !error.code && /fetch|network|load failed|failed to|abort/i.test(m)) return new Error('Sin conexión');
  if(!e.message) return new Error('Error del servidor');
  // Se guarda el texto original (para _esDesconocida) y se loguea sin payload.
  e.original = e.message;
  e.message = mensajeAmigable(e.message);
  if(e.message !== e.original) console.warn('[api]', accion || '', e.original);
  return e;
}

async function apiGet(accion, params={}, ms=12000){
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  let vencio = false;
  const reloj = ctrl ? setTimeout(()=>{ vencio = true; ctrl.abort(); }, ms) : null;
  let res;
  try{
    let q = sb.rpc('api', {accion, p: params||{}});
    if(ctrl) q = q.abortSignal(ctrl.signal);
    res = await q;
  }catch(e){
    if(reloj) clearTimeout(reloj);
    throw _errorApi(e, vencio, accion);
  }
  if(reloj) clearTimeout(reloj);
  if(res.error) throw _errorApi(res.error, vencio, accion);
  return res.data;
}

// ---------- ESCRITURA ----------
// A propósito SIN timeout: cortar un POST que ya llegó al servidor haría creer
// que no se guardó, y una venta registrada dos veces es peor que una espera.
// Anti doble toque: si ya hay en vuelo la misma acción con el mismo payload,
// se devuelve esa misma promesa en vez de mandar otra escritura.
const _postsEnVuelo = {};
// Reintento seguro: clave (accion + payload SIN _idem) -> _idem. Si una escritura
// falla por red, la clave queda: si el operador toca de nuevo con los mismos datos
// se reutiliza el mismo _idem y el servidor reconoce el reintento (no duplica).
// Al terminar bien o con error del servidor se libera, así dos ventas idénticas
// legítimas seguidas funcionan.
const _idemPendiente = {};

function _uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

function apiPost(accion, datos) {
  const payload = datos || {};
  // La clave NO incluye _idem (si no, nunca coincidiría).
  const clave = accion + '|' + JSON.stringify(payload);
  if (_postsEnVuelo[clave]) return _postsEnVuelo[clave];
  // _idem: identifica la operación; el servidor no la ejecuta dos veces si se reintenta.
  const idem = _idemPendiente[clave] || (_idemPendiente[clave] = _uuid());
  const enviado = Object.assign({}, payload, { _idem: idem });
  const esperas = [1500, 4000];   // reintentos automáticos ante error de red
  const p = (async () => {
    for (let intento = 0; ; intento++) {
      let err = null, res = null;
      try { res = await sb.rpc('api', {accion, p: enviado}); }
      catch (e) { err = _errorApi(e, false, accion); }
      if (!err && res.error) err = _errorApi(res.error, false, accion);
      if (!err) {
        delete _idemPendiente[clave];
        invalidarCache(accion);
        return res.data;
      }
      if (err.message === 'Sin conexión' && intento < esperas.length) {
        await new Promise(r => setTimeout(r, esperas[intento]));
        continue;
      }
      // Red caída: se conserva el _idem para un reintento manual. Otro error: se libera.
      if (err.message !== 'Sin conexión') delete _idemPendiente[clave];
      throw err;
    }
  })();
  _postsEnVuelo[clave] = p;
  const limpiar = () => { delete _postsEnVuelo[clave]; };
  p.then(limpiar, limpiar);
  return p;
}

// ---------- PEDIDO DEDUPLICADO ----------
// Si dos pantallas piden lo mismo en el mismo instante, sale un solo request y
// la segunda se cuelga del primero.
function apiGetDedup(accion, params){
  const k = _ck(accion, params);
  if(_inflight[k]) return _inflight[k];
  const p = apiGet(accion, params||{}).then(data=>{
    _cache[k] = {data, ts:Date.now()};
    delete _sucio[k];
    _lsGuardar(k, data);
    if(_lsClaves().length > _LS_MAX) _lsPodar();
    delete _inflight[k];
    return data;
  }).catch(e=>{ delete _inflight[k]; throw e; });
  _inflight[k] = p;
  return p;
}

// Caché en memoria con vencimiento corto.
async function apiGetCached(accion, params){
  const k = _ck(accion, params);
  const e = _cache[k];
  if(e && !_sucio[k] && (Date.now()-e.ts) < _CACHE_TTL) return e.data;
  return apiGetDedup(accion, params);
}

// Lo último que sabemos, sin pedir nada al servidor.
// Devuelve null si nunca se guardó o si una escritura lo dejó vencido.
function cacheLocal(accion, params){
  const k = _ck(accion, params);
  if(_sucio[k]) return null;
  if(_cache[k]) return _cache[k].data;
  const ls = _lsLeer(k);
  if(ls && ls.data !== undefined){
    _cache[k] = {data: ls.data, ts: 0};   // ts 0 => vencido, se revalida igual
    return ls.data;
  }
  return null;
}

function _sembrar(accion, params, data){
  if(data === undefined || data === null) return;
  const k = _ck(accion, params);
  _cache[k] = {data, ts: Date.now()};
  delete _sucio[k];
  _lsGuardar(k, data);
}

// ---------- INVALIDACIÓN ----------
// Qué caché ensucia cada escritura. Lo que NO está en esta tabla ensucia todo
// (red de seguridad: preferimos un request de más antes que un dato viejo).
// "Ensuciar" no borra: marca la clave como vencida. Así seguimos teniendo el
// último valor en disco por si hace falta, pero nunca se muestra como bueno.
const _ENSUCIA = {
  agregarProducto:   ['getProductos','getStock','getBootstrap'],
  editarProducto:    ['getProductos','getStock','getBootstrap'],
  ajustarStock:      ['getProductos','getStock','getBootstrap'],
  agregarCliente:    ['getClientes','getBootstrap'],
  editarCliente:     ['getClientes','getBootstrap'],
  eliminarCliente:   ['getClientes','getBootstrap'],
  agregarProveedor:  ['getProveedores','getBootstrap'],
  editarProveedor:   ['getProveedores','getBootstrap'],
  eliminarProveedor: ['getProveedores','getBootstrap']
  // renombrar* y todo lo de ventas/compras/pagos/devoluciones cae en "todo".
};

function invalidarCache(accion){
  const lista = accion ? _ENSUCIA[accion] : null;
  const todas = new Set(Object.keys(_cache).concat(_lsClaves()));
  const marcar = k => { _sucio[k] = true; if(_cache[k]) _cache[k].ts = 0; };
  if(!lista){ todas.forEach(marcar); return; }
  const set = new Set(lista);
  todas.forEach(k => { if(set.has(k.split('|')[0])) marcar(k); });
}

// ==========================================
// LLAMADAS COMBINADAS
// ==========================================
// El Apps Script nuevo trae getBootstrap / getInicio / getReporte, que juntan
// en un solo viaje lo que antes eran 4, 2 y 4 requests. Si todavía no lo
// republicaste, cada una detecta que el servidor no la conoce y cae sola a los
// endpoints de siempre: podés subir el frontend hoy y el script cuando quieras.
// Si el Apps Script todavía no conoce un endpoint combinado, lo anotamos por
// 24 h en el teléfono: así no gastamos un request en preguntar de nuevo en cada
// apertura. Pasado ese día vuelve a probar solo, y el día que republiques el
// script la app se pasa sola a la vía rápida sin que toques nada.
const _noSoportado = {};
const NOSOP_TTL = 86400000;
// El servidor real responde 'Acción no reconocida'; el cliente de prueba, 'Acción desconocida'.
function _esDesconocida(e){ return /no reconocida|desconocida/i.test((e && (e.original || e.message)) || ''); }
function _soporta(accion){
  if(_noSoportado[accion]) return false;
  try{
    const t = Number(localStorage.getItem(LSK+'nosop-'+accion) || 0);
    if(t && (Date.now()-t) < NOSOP_TTL){ _noSoportado[accion] = true; return false; }
  }catch(e){}
  return true;
}
function _marcarNoSoportado(accion){
  _noSoportado[accion] = true;
  try{ localStorage.setItem(LSK+'nosop-'+accion, String(Date.now())); }catch(e){}
}

// Datos maestros: productos + clientes + proveedores + operadores.
async function cargarMaestros(){
  if(_soporta('getBootstrap')){
    try{
      const b = await apiGetDedup('getBootstrap', {});
      _sembrar('getProductos',   {}, b.productos);
      _sembrar('getClientes',    {}, b.clientes);
      _sembrar('getProveedores', {}, b.proveedores);
      return b;
    }catch(e){
      if(!_esDesconocida(e)) throw e;
      _marcarNoSoportado('getBootstrap');
    }
  }
  const [prods, clis, provs] = await Promise.all([
    apiGetCached('getProductos'),
    apiGetCached('getClientes'),
    apiGetCached('getProveedores')
  ]);
  return {productos:prods, clientes:clis, proveedores:provs};
}

// Feed del inicio: ventas del día + compras del día.
async function cargarInicioDatos(){
  const h = hoy();
  if(_soporta('getInicio')){
    try{
      const r = await apiGetDedup('getInicio', {});
      return {ventas: r.ventas, compras: r.compras};
    }catch(e){
      if(!_esDesconocida(e)) throw e;
      _marcarNoSoportado('getInicio');
    }
  }
  const [v, c] = await Promise.all([
    apiGetDedup('getVentasHoy', {}),
    apiGetDedup('getCompras',{desde:h,hasta:h}).catch(()=>({compras:[]}))
  ]);
  return {ventas:v, compras:c};
}

// Lo último que sabemos del día, sin red. Sirve tanto si el servidor ya tiene
// getInicio como si todavía responde con los dos endpoints separados.
// El feed del día NO sirve si se guardó otro día: la clave ('getInicio|{}') no lleva
// fecha, así que sin esto el celular pintaba las ventas de AYER hasta que llegaba la red.
function _cacheDeHoy(accion, params){
  const d = cacheLocal(accion, params);
  if(!d) return null;
  const k = _ck(accion, params);
  const e = _cache[k], ls = _lsLeer(k);
  const ts = (e && e.ts) || (ls && ls.ts) || 0;   // en memoria, ts 0 = vino del disco
  if(!ts) return null;
  const dia = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Montevideo'}).format(new Date(ts));
  return dia === hoy() ? d : null;
}
function cacheInicio(){
  const r = _cacheDeHoy('getInicio');
  if(r && r.ventas) return {ventas:r.ventas, compras:r.compras||{compras:[]}};
  const v = _cacheDeHoy('getVentasHoy');
  if(!v) return null;
  const h = hoy();
  return {ventas:v, compras: cacheLocal('getCompras',{desde:h,hasta:h}) || {compras:[]}};
}

// Reportes: ganancia + ventas + compras + deudas de un período.
async function cargarReporteDatos(desde, hasta){
  if(_soporta('getReporte')){
    try{
      const r = await apiGetDedup('getReporte', {desde, hasta});
      return r;
    }catch(e){
      if(!_esDesconocida(e)) throw e;
      _marcarNoSoportado('getReporte');
    }
  }
  const [ganancia, ventas, compras, contactos] = await Promise.all([
    apiGet('getGanancia',{desde,hasta}),
    apiGet('getVentas',{desde,hasta}),
    apiGet('getCompras',{desde,hasta}),
    apiGet('getDeudaContactos').catch(()=>[])
  ]);
  return {ganancia, ventas, compras, contactos};
}

// ==========================================
// BARRA DE ESTADO DEL CELULAR
// ==========================================
// La franja de arriba (reloj, wifi, batería) la pinta Android con el color de
// <meta name="theme-color">. Estaba fija en #16324a — un azul de la paleta
// original, de antes del tema crema — así que no acompañaba ni al modo claro ni
// al oscuro. Ahora sigue al header: crema de día, pizarra de noche.
const BARRA_CLARO = '#fbf7ee';   // = fondo del header (rediseño)
const BARRA_OSCURO = '#101a24';  // = header en modo oscuro

function aplicarColorBarra(){
  const dark = document.body.classList.contains('dark');
  let m = document.querySelector('meta[name="theme-color"]');
  if(!m){ m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
  m.setAttribute('content', dark ? BARRA_OSCURO : BARRA_CLARO);
}

// ==========================================
// MODALES: APILADO
// ==========================================
// Todos los .modal-fondo comparten z-index:300, asi que con empate decide el
// ORDEN DEL HTML: el que esta mas abajo en el archivo tapa al de arriba. Por eso
// "Editar pago" (linea ~660) salia DETRAS de la cuenta corriente (~678) y no se
// podia tocar. Depender del orden del archivo es fragil: cada modal nuevo puede
// romper a otro. Ahora el que se abre ultimo queda arriba, siempre.
let _zModal = 300;
const _Z_TOPE = 460;   // por debajo del toast (500), que tiene que verse igual

function abrirModal(id){
  const m = document.getElementById(id);
  if(!m) return;
  // Si el menú lateral está abierto, se cierra: si no, la ventana quedaba
  // DETRÁS del menú y los toques caían en el fondo oscuro del menú.
  const side = document.getElementById('sidebar');
  if(side && side.classList.contains('activa')) toggleSidebar();
  if(_zModal < _Z_TOPE) _zModal++;
  m.style.zIndex = _zModal;
  m.classList.add('visible');
}

// Cerrar la ventana de arriba con Escape (PC) o tocando afuera. Tocar afuera
// solo cierra las ventanas marcadas con data-cerrar-fuera: en un formulario
// a medio llenar un toque de más haría perder lo cargado.
function _modalDeArriba(){
  const abiertos = Array.from(document.querySelectorAll('.modal-fondo.visible'));
  abiertos.sort((a, b) => (Number(b.style.zIndex) || 0) - (Number(a.style.zIndex) || 0));
  return abiertos[0] || null;
}
document.addEventListener('keydown', e => {
  if(e.key !== 'Escape') return;
  if(document.querySelector('.ac-lista[style*="block"]')) return;   // primero cierra la lista de sugerencias
  const m = _modalDeArriba();
  if(m && m.id !== 'modal-login') cerrarModal(m.id);
});
document.addEventListener('click', e => {
  const m = e.target;
  if(m.classList && m.classList.contains('modal-fondo') && m.hasAttribute('data-cerrar-fuera')) cerrarModal(m.id);
});

function cerrarModal(id){
  const m = document.getElementById(id);
  if(!m) return;
  m.classList.remove('visible');
  m.style.zIndex = '';
  // Cuando no queda ninguno abierto, se vuelve al piso para que el contador no crezca.
  if(!document.querySelector('.modal-fondo.visible')) _zModal = 300;
}

// ==========================================
// TOAST
// ==========================================
let toastTimer;
function toast(msg,tipo='exito'){
  clearTimeout(toastTimer);
  const t=document.getElementById('toast');
  t.textContent=msg; t.className='visible '+tipo;
  if(tipo!=='guardando') toastTimer=setTimeout(()=>t.className='',3000);
}
function ocultarToast(){clearTimeout(toastTimer);document.getElementById('toast').className='';}

function skeleton(n){
  n=n||3; let h='';
  for(let i=0;i<n;i++) h+='<div class="skel-item"><div class="skel skel-line" style="width:55%"></div><div class="skel skel-line" style="width:82%"></div><div class="skel skel-line" style="width:38%"></div></div>';
  return h;
}

// ==========================================
// FORMATO
// ==========================================
function $$(n){return '$'+Number(n).toLocaleString('es-AR',{minimumFractionDigits:0,maximumFractionDigits:0})}
// Fecha local (Uruguay) en formato yyyy-mm-dd (no UTC).
// Evita que las ventas de la noche queden con fecha del día siguiente.
function hoy(){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Montevideo'}).format(new Date())}
function fmtFecha(f){if(!f)return'';const[y,m,d]=f.split('-');return`${d}/${m}/${y}`}
// Escapa para insertar como TEXTO o dentro de un atributo entre comillas dobles.
// Antes esto lo hacia escH(), que solo cambiaba ' por \' — eso sirve para meter
// texto en un string de JS, NO para HTML: dejaba la barra a la vista y guardaba
// nombres corruptos cuando el valor volvia desde un <input> o un <datalist>.
function esc(s){
  return String(s==null?'':s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
// Para los pocos onclick que todavia llevan un dato adentro: primero se escapa
// como string de JS y despues como HTML, porque el navegador decodifica las
// entidades ANTES de parsear el JS. El orden inverso rompe el boton.
function escJS(s){
  return esc(String(s==null?'':s).replace(/\\/g,'\\\\').replace(/'/g,"\\'"));
}
function nombreCompleto(c){return [c.nombre,c.apellido].filter(Boolean).join(' ')}
function _norm(s){return (s||'').toString().normalize('NFC').trim().toLowerCase().replace(/\s+/g,' ')}

// ==========================================
// NAVEGACIÓN
// ==========================================
const TITULOS={inicio:'Quesos Los Weys',venta:'Nueva Venta',compra:'Nueva Compra',deudas:'Deudas',productos:'Productos',clientes:'Clientes','proveedores-mgt':'Proveedores',reportes:'Reportes',devoluciones:'Devoluciones',historial:'Historial',stock:'Stock',boletas:'Boletas'};
const NAV_MAP={inicio:'nav-inicio',venta:'nav-venta',compra:'nav-compra',deudas:'nav-deudas',productos:'nav-productos',clientes:'nav-clientes','proveedores-mgt':'nav-proveedores-mgt',reportes:'nav-reportes',devoluciones:'nav-devoluciones',historial:'nav-historial',stock:'nav-stock',boletas:'nav-boletas'};

function irA(p, tab){
  document.querySelectorAll('.pantalla').forEach(x=>x.classList.remove('activa'));
  document.getElementById('pantalla-'+p).classList.add('activa');
  document.getElementById('header-title').textContent=TITULOS[p]||'App Quesos';
  document.querySelectorAll('.sidebar-btn').forEach(b=>b.classList.remove('activo'));
  const n=NAV_MAP[p];
  const btn = document.getElementById(n);
  if(n && btn) btn.classList.add('activo');
  window.scrollTo(0,0);
  if(p==='inicio') cargarInicio();
  if(p==='venta') cargarDatosVenta();
  if(p==='compra') cargarDatosCompra();
  if(p==='deudas') cargarDeudas(tab||'clientes');
  if(p==='productos') cargarProductos();
  if(p==='clientes') cargarClientes();
  if(p==='proveedores-mgt') cargarProveedoresMgt();
  if(p==='reportes'){ prepararReporte(); cargarReporte(); }
  if(p==='devoluciones') cargarDevoluciones('todos');
  if(p==='historial') cargarHistorial();
  if(p==='stock') cargarStock();
  if(p==='boletas') cargarBoletas();
}

// ==========================================
// SIDEBAR
// ==========================================
function toggleSidebar() {
  // En PC el menú queda fijo a la izquierda (style.css, min-width:1024px): no se abre ni se cierra.
  if(window.matchMedia('(min-width:1024px)').matches) return;
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  if(sidebar.classList.contains('activa')) {
    sidebar.classList.remove('activa');
    backdrop.classList.remove('activa');
  } else {
    sidebar.classList.add('activa');
    backdrop.classList.add('activa');
  }
}

function irASidebar(p) {
  irA(p);
  // Actualizar estado activo en los botones del sidebar
  document.querySelectorAll('.sidebar-btn').forEach(b => b.classList.remove('activo'));
  const btn = document.getElementById('nav-' + p);
  if(btn) btn.classList.add('activo');
  toggleSidebar();
}
