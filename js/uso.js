// ==========================================
// REGISTRO DE USO
// ==========================================
// Anota qué pantallas y ventanas se abren y qué se toca, para saber cómo se usa
// la app (ver USO_DE_LA_APP.md). Los datos van a la tabla app.uso de Supabase
// (migración 15) por la misma puerta de siempre: api('registrarUso').
//
// Qué NUNCA se manda: textos de la pantalla, nombres de clientes, montos ni lo
// que se escribe. De cada toque se guarda solo un nombre técnico del control:
// su id ("v-cliente"), o la función que dispara ("abrirEdicionPedido"). Los
// argumentos de esa función se descartan, porque muchos llevan nombres de
// clientes; solo se conservan en las funciones de la lista ARGS_OK, cuyos
// argumentos son fijos ('hoy', 'semana', 'efectivo'...).
//
// Se junta en memoria y se manda en tandas: cada 20 s, al llegar a 25 eventos o
// cuando la app pasa a segundo plano. No se guarda en el teléfono a propósito:
// si quedara pendiente y entrara otro usuario, se le anotaría a él.

(function(){
  const ARGS_OK = new Set(['irA','irASidebar','cambiarTab','cargarHistorial','cambiarVistaHistorial',
    'cambiarTabDeuda','filtrarDevoluciones','setPagoVenta','setPagoCompra','abrirFusion','abrirModal','cerrarModal']);
  const CADA_MS = 20000, TANDA = 25, TOPE = 300;
  let cola = [];
  let enviando = false;
  let apagado = false;   // el servidor todavía no conoce 'registrarUso' (falta la migración)

  const dispositivo = () => window.matchMedia('(max-width: 767px)').matches ? 'celular' : 'pc';

  function logueado(){
    const m = document.getElementById('modal-login');
    return !(m && m.classList.contains('visible'));
  }

  // Dónde está parado el usuario: el menú (que tapa todo), la ventana de más
  // arriba o la pantalla.
  function pantallaActual(){
    const side = document.getElementById('sidebar');
    if(side && side.classList.contains('activa')) return 'menu';
    const modales = Array.from(document.querySelectorAll('.modal-fondo.visible'));
    if(modales.length){
      modales.sort((a, b) => (Number(b.style.zIndex) || 0) - (Number(a.style.zIndex) || 0));
      return modales[0].id;
    }
    const p = document.querySelector('.pantalla.activa');
    return p ? p.id.replace(/^pantalla-/, '') : 'desconocida';
  }

  function anotar(tipo, pantalla, control){
    if(apagado || !logueado()) return;
    cola.push({ tipo, pantalla, control: control || null, momento: Date.now(), dispositivo: dispositivo() });
    if(cola.length > TOPE) cola = cola.slice(-TOPE);
    if(cola.length >= TANDA) enviar();
  }

  // Nombre técnico del control tocado, sin datos del negocio.
  function nombreControl(el){
    if(el.dataset && el.dataset.uso) return el.dataset.uso;
    const oc = el.getAttribute('onclick') || '';
    const m = oc.match(/^\s*([A-Za-z_$][\w$]*)\s*\(\s*(?:'([a-z0-9_-]{1,20})')?/);
    if(m && m[1] !== 'event'){
      return (ARGS_OK.has(m[1]) && m[2]) ? m[1] + ':' + m[2] : m[1];
    }
    // Los ids de los renglones llevan número ("kg-0", "monto-3"): se agrupan.
    if(el.id) return el.id.replace(/-\d+$/, '');
    if(el.classList && el.classList.length) return '.' + el.classList[0];
    return el.tagName.toLowerCase();
  }

  document.addEventListener('click', e => {
    const el = e.target.closest('button, a, input, select, textarea, [onclick], .ac-op');
    if(!el) return;
    if(el.matches('input[type=password]')) return;
    anotar('toque', pantallaActual(), nombreControl(el));
  }, true);

  // Pantallas y ventanas: se miran los cambios de clase en vez de tocar irA()
  // y abrirModal(), así no hay que acordarse de esto al agregar pantallas.
  // irA() le saca 'activa' a TODAS las pantallas y después se la pone a una:
  // eso deja varios avisos por elemento. Cuenta el primero de cada uno, que
  // trae la clase que tenía antes de todo el cambio.
  const obs = new MutationObserver(cambios => {
    const vistos = new Set();
    for(const c of cambios){
      const el = c.target;
      if(vistos.has(el)) continue;
      vistos.add(el);
      const antes = (c.oldValue || '').split(/\s+/);
      if(el.classList.contains('pantalla') && el.classList.contains('activa') && !antes.includes('activa')){
        anotar('pantalla', el.id.replace(/^pantalla-/, ''), null);
      }else if(el.classList.contains('modal-fondo') && el.classList.contains('visible') && !antes.includes('visible') && el.id !== 'modal-login'){
        anotar('modal', el.id, null);
      }else if(el.id === 'sidebar' && el.classList.contains('activa') && !antes.includes('activa')){
        anotar('modal', 'menu', null);
      }
    }
  });
  document.querySelectorAll('.pantalla, .modal-fondo, #sidebar').forEach(el =>
    obs.observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true }));

  async function enviar(){
    if(enviando || apagado || !cola.length || !logueado()) return;
    if(typeof navigator !== 'undefined' && navigator.onLine === false) return;
    enviando = true;
    const lote = cola.slice(0, 200);
    try{
      const res = await sb.rpc('api', { accion: 'registrarUso', p: { eventos: lote } });
      if(res.error){
        const msg = String(res.error.message || '');
        if(/no reconocida/i.test(msg)){ apagado = true; cola = []; }
        else if(!/autorizado|jwt/i.test(msg)){ cola = cola.slice(lote.length); }   // lote malo: no reintentar para siempre
      }else{
        cola = cola.slice(lote.length);
      }
    }catch(e){ /* sin señal: queda en la cola para la próxima */ }
    enviando = false;
  }

  setInterval(enviar, CADA_MS);
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') enviar(); });
})();
