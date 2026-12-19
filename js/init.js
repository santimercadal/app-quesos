// ==========================================
// INIT
// ==========================================
// Arranque en dos requests (antes eran siete): getBootstrap trae productos,
// clientes, proveedores y operadores de una; getInicio trae el movimiento del
// día. Y antes de que salga ninguno de los dos ya se pintó la pantalla con lo
// último que quedó guardado en el teléfono.

function _pintarDatalistClientes(){
  const dl = document.getElementById('lista-clientes');
  if(dl) dl.innerHTML = (clientesCache||[]).map(c=>`<option value="${esc(nombreCompleto(c))}">`).join('');
}

function _aplicarMaestros(m){
  if(!m) return;
  if(m.productos && m.productos.length){ productos = m.productos; productosCompraCache = m.productos; }
  if(m.clientes)    { clientesCache = m.clientes; _pintarDatalistClientes(); }
  if(m.proveedores) { proveedoresCache = m.proveedores; }
  if(productos.length) renderPreciosInicio();
}

function init(){
  document.getElementById('v-fecha').value=hoy();
  document.getElementById('c-fecha').value=hoy();
  carrito=[{producto:'',precio_unitario:0,unidad:'kg',kg:'',monto:''}];

  if(localStorage.getItem('quesos-dark')==='1'){
    document.body.classList.add('dark');
    document.documentElement.classList.add('dark');
  }
  aplicarColorBarra();
  registrarServiceWorker();

  // Si la sesión se pierde (vencida, cerrada en otra pestaña) se vuelve al login.
  sb.auth.onAuthStateChange(ev=>{
    if(ev==='SIGNED_OUT' && !_saliendo) mostrarLogin('Tu sesión se cerró. Entrá de nuevo.');
    // Volvió la señal y se pudo renovar la sesión guardada: se reinicia con datos frescos.
    if(_modoSinSesion && (ev==='TOKEN_REFRESHED' || ev==='SIGNED_IN')) location.reload();
  });

  arrancar();
}

// Antes de pedir datos hay que saber quién es: sin sesión, login bloqueante;
// con sesión, el servidor dice nombre y rol (y si el usuario está habilitado).
async function arrancar(){
  let sesion = null;
  try{
    const r = await sb.auth.getSession();
    sesion = r && r.data && r.data.session;
    _miEmail = (sesion && sesion.user && sesion.user.email) || '';
  }catch(e){}
  if(!sesion){
    // Sin sesión en memoria. Si supabase-js no pudo renovarla por falta de red, la deja
    // guardada ('quesos-auth'); si el servidor la rechazó explícitamente, la borra.
    let guardada = false;
    try{ guardada = !!localStorage.getItem('quesos-auth'); }catch(e){}
    if(!guardada){ mostrarLogin(''); return; }
    _modoSinSesion = true;   // se muestran los datos en caché; las escrituras fallan con 'Sin conexión'
  }

  let perfil = null;
  _suprimirLogin = true;
  try{
    if(_modoSinSesion) throw new Error('Sin conexión');
    perfil = await apiGet('getSesion', {});
    _sembrar('getSesion', {}, perfil);
  }catch(e){
    if(e && (e.sesion || _esErrorSesion(e))){
      // Sesión válida pero sin perfil activo: no entra.
      _saliendo = true;
      try{ await sb.auth.signOut(); }catch(x){}
      _lsBorrarTodo();
      _saliendo = false;
      _suprimirLogin = false;
      mostrarLogin('Tu usuario todavía no está habilitado. Pedile al administrador que lo active.');
      return;
    }
    perfil = cacheLocal('getSesion');   // sin señal: usar lo último que se supo
    if(!perfil && _modoSinSesion) perfil = {};   // sin perfil en caché: se entra igual a ver lo guardado
    if(!perfil){ _suprimirLogin = false; mostrarLogin(e.message || 'Sin conexión'); return; }
  }
  _suprimirLogin = false;

  operadorActual = (perfil && perfil.nombre) || '';
  rolActual = (perfil && perfil.rol) || '';
  emojiActual = (perfil && perfil.emoji) || '';
  if (emojiActual && operadorActual) _emojisOp[operadorActual] = emojiActual;
  actualizarChipOperador();
  cargarEmojisOperador();

  // 1) Lo que ya sabemos, al instante y sin red.
  _aplicarMaestros({
    productos:   cacheLocal('getProductos'),
    clientes:    cacheLocal('getClientes'),
    proveedores: cacheLocal('getProveedores')
  });

  // 2) Lo fresco, por atrás.
  cargarInicio();
  cargarMaestros().then(_aplicarMaestros).catch(e=>{
    console.warn('No se pudieron cargar los datos maestros:', e.message);
  });
}

// ==========================================
// SERVICE WORKER + AVISO DE VERSIÓN NUEVA
// ==========================================
// El service worker sirve la app desde el caché (abre al instante) y chequea
// si hay archivos nuevos por atrás. Cuando encuentra alguno avisa acá y
// mostramos la barrita; nadie se queda con una versión vieja, pero tampoco
// paga la descarga cada vez que abre la app.
function registrarServiceWorker(){
  if(!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('sw.js').catch(()=>{});
  navigator.serviceWorker.addEventListener('message', ev=>{
    if(ev.data && ev.data.tipo === 'version-nueva') mostrarBarraUpdate();
  });
}

let _updateMostrado = false;
function mostrarBarraUpdate(){
  if(_updateMostrado) return;
  _updateMostrado = true;
  const b = document.getElementById('barra-update');
  if(b) b.classList.add('visible');
}

function aplicarUpdate(){
  const b = document.getElementById('barra-update');
  if(b) b.textContent = 'Actualizando…';
  location.reload();
}

function cerrarBarraUpdate(){
  const b = document.getElementById('barra-update');
  if(b) b.classList.remove('visible');
}

init();
