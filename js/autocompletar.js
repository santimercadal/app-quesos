// ==========================================
// AUTOCOMPLETAR (reemplaza al <datalist> nativo)
// ==========================================
// Los campos de texto con sugerencias (cliente en la venta, producto en la
// compra) usaban <input list="..."> + <datalist>. En la computadora eso abre una
// lista, pero en muchos celulares no aparece nada: el navegador solo muestra
// sugerencias arriba del teclado, o ni eso. Acá se dibuja una lista propia que
// se ve igual en todos lados.
//
// No hace falta tocar cada campo: cualquier <input list="..."> de la página,
// aunque se dibuje después (los renglones de la compra), queda cubierto. Las
// opciones se siguen leyendo del <datalist>, así que el código que lo llena
// (_pintarDatalistClientes, cargarDatosCompra) no cambia.

(function(){
  const MAX = 8;
  let caja = null;      // la lista flotante, una sola para toda la página
  let campo = null;     // el input al que está pegada ahora
  let marcada = -1;     // opción resaltada con las flechas del teclado
  let eligiendo = false;

  const norm = s => (s||'').toString().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

  function opcionesDe(inp){
    const dl = document.getElementById(inp.dataset.lista);
    if(!dl) return [];
    const q = norm(inp.value);
    const todas = Array.from(dl.options).map(o => o.value).filter(Boolean);
    if(!q) return todas.slice(0, MAX);
    const empiezan = [], contienen = [];
    for(const v of todas){
      const n = norm(v);
      if(n === q) continue;              // ya está escrito tal cual: no lo ofrezcas
      if(n.startsWith(q)) empiezan.push(v);
      else if(n.includes(q)) contienen.push(v);
    }
    return empiezan.concat(contienen).slice(0, MAX);
  }

  function crearCaja(){
    caja = document.createElement('div');
    caja.className = 'ac-lista';
    caja.setAttribute('role', 'listbox');
    caja.id = 'ac-lista';
    // pointerdown en vez de click: si no, el input pierde el foco antes y la
    // lista se cierra sin elegir nada.
    caja.addEventListener('pointerdown', e => {
      const op = e.target.closest('.ac-op');
      if(!op) return;
      e.preventDefault();
      elegir(op.textContent);
    });
    document.body.appendChild(caja);
  }

  function ubicar(){
    if(!caja || !campo) return;
    const r = campo.getBoundingClientRect();
    const altoVisible = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    caja.style.left = r.left + 'px';
    caja.style.width = r.width + 'px';
    // Con el teclado abierto puede no haber lugar abajo: entonces va arriba.
    const abajo = altoVisible - r.bottom;
    const alto = Math.min(caja.scrollHeight, 240);
    if(abajo < alto + 8 && r.top > abajo){
      caja.style.top = Math.max(8, r.top - alto - 4) + 'px';
    }else{
      caja.style.top = (r.bottom + 4) + 'px';
    }
  }

  function mostrar(inp){
    const lista = opcionesDe(inp);
    if(!lista.length){ cerrar(); return; }
    if(!caja) crearCaja();
    campo = inp;
    marcada = -1;
    caja.replaceChildren(...lista.map((v, i) => {
      const b = document.createElement('div');
      b.className = 'ac-op';
      b.setAttribute('role', 'option');
      b.id = 'ac-op-' + i;
      b.textContent = v;
      return b;
    }));
    caja.style.display = 'block';
    inp.setAttribute('aria-expanded', 'true');
    inp.setAttribute('aria-controls', 'ac-lista');
    ubicar();
  }

  function cerrar(){
    if(caja) caja.style.display = 'none';
    if(campo){ campo.setAttribute('aria-expanded', 'false'); campo.removeAttribute('aria-activedescendant'); }
    campo = null;
    marcada = -1;
  }

  function elegir(valor){
    const inp = campo;
    if(!inp) return;
    inp.value = valor;
    cerrar();
    // Avisar como si se hubiera tipeado: los renglones de la compra escuchan
    // oninput para guardar el producto y prellenar el proveedor.
    eligiendo = true;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    eligiendo = false;
  }

  function marcar(i){
    const ops = caja ? caja.querySelectorAll('.ac-op') : [];
    if(!ops.length) return;
    marcada = (i + ops.length) % ops.length;
    ops.forEach((o, k) => o.classList.toggle('activo', k === marcada));
    ops[marcada].scrollIntoView({ block: 'nearest' });
    campo.setAttribute('aria-activedescendant', ops[marcada].id);
  }

  // Pasa un <input list> al modo propio: se le saca el list para que el
  // navegador no muestre además su propia lista.
  function preparar(inp){
    if(!inp || inp.tagName !== 'INPUT') return null;
    if(inp.dataset.lista) return inp;
    const id = inp.getAttribute('list');
    if(!id) return null;
    inp.dataset.lista = id;
    inp.removeAttribute('list');
    inp.setAttribute('role', 'combobox');
    inp.setAttribute('aria-autocomplete', 'list');
    inp.setAttribute('aria-expanded', 'false');
    return inp;
  }

  document.addEventListener('focusin', e => {
    const inp = preparar(e.target);
    if(inp) mostrar(inp);
  });
  document.addEventListener('input', e => {
    if(eligiendo) return;
    const inp = preparar(e.target);
    if(inp) mostrar(inp);
  });
  document.addEventListener('focusout', e => {
    if(e.target === campo) setTimeout(() => { if(document.activeElement !== campo) cerrar(); }, 120);
  });
  document.addEventListener('keydown', e => {
    if(!campo || e.target !== campo || !caja || caja.style.display === 'none') return;
    if(e.key === 'ArrowDown'){ e.preventDefault(); marcar(marcada + 1); }
    else if(e.key === 'ArrowUp'){ e.preventDefault(); marcar(marcada - 1); }
    else if(e.key === 'Enter' && marcada >= 0){ e.preventDefault(); elegir(caja.querySelectorAll('.ac-op')[marcada].textContent); }
    else if(e.key === 'Escape'){ cerrar(); }
  });
  // La lista está fija en la pantalla: si algo se desplaza (la página, un
  // modal) o aparece el teclado, se reacomoda bajo el campo.
  window.addEventListener('scroll', ubicar, true);
  window.addEventListener('resize', ubicar);
  if(window.visualViewport) window.visualViewport.addEventListener('resize', ubicar);
})();
