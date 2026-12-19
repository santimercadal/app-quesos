# AUDIT_REPORT — App Quesos Los Weys

Fecha: 2026-12-19 · Rama: `migracion-supabase` · Referencias: OWASP Top 10 (2021), OWASP ASVS 4.0 (nivel 1), ISO/IEC 25010, Secure SDLC.
Alcance: todo el repositorio (frontend, migraciones SQL, script Python, service worker, documentación) y una lectura, sin modificar nada, de los avisos de seguridad y rendimiento de Supabase.
Restricción respetada: **no se tocó producción**. No se aplicaron migraciones, no se inició sesión en la app real, no se hizo deploy ni commit, y no se imprimió ningún secreto.

---

## 1. Resumen ejecutivo

La app es una PWA interna con buena base de seguridad: toda la lógica vive en Postgres detrás de una sola RPC autenticada, las tablas tienen RLS sin políticas, las escrituras son idempotentes y quedan auditadas, y no hay secretos en el repositorio ni en su historial. No se encontraron vulnerabilidades CRITICAL ni HIGH.

**Fase 1, implementada y verificada en un entorno de pruebas offline:**

| # | Pedido | Resultado |
|---|--------|-----------|
| 1 | Historial de boletas | Pantalla nueva **Boletas**, con acceso desde el menú, desde Inicio ("Buscar boletas de otros días") y desde cada cuenta de cliente. Busca por cliente (sin importar mayúsculas ni tildes) o por número de venta, filtra por período o por un día puntual, pagina de a 20 y vuelve a generar la boleta para compartirla o imprimirla. Las ventas ya estaban guardadas completas en la base; lo que se perdía era el acceso. Además se arregló el bug que mostraba en Inicio el feed de **ayer** al abrir la app. |
| 2 | Estado de cuenta | Rediseño del modal de cuenta. Arriba va una frase clara ("Te debe $X" / "Tiene $X a favor" / "Está al día") con la última compra y el último pago. La acción "Mandar estado de cuenta" pasó a estar arriba. Los movimientos van del más nuevo al más viejo, agrupados por mes, con etiquetas en palabras y el saldo explicado en cada fila ("Quedó debiendo $X"). Cada venta tiene un botón **Boleta**. |
| 3 | Salto de layout al cambiar de tema | Se encontraron y corrigieron 3 causas. Medido: **0 elementos desplazados** en 12 pantallas y en el modal de cuenta. |
| 4 | Emojis | Se agregaron 🐖 (lechón) y 🐔 (pollo) en el frontend y en la lista del servidor (migración 17). |
| 5 | Reportes | Secciones nuevas: "Lo importante" (frases con hechos), "Fiado del período" (cobrado vs. a cuenta), "Quiénes te deben más" con botón para ver la cuenta, y "Qué día de la semana se vende más". Se redujo el ruido (redondeo chico en una línea, ticket promedio en la grilla) y la función de 270 líneas se partió en secciones con cálculos puros testeados. |
| 6 | Bugs + ruff | Se corrigieron 2 bugs (feed de ayer y animación del modal al cambiar de tema) y 1 inconsistencia (cobro a un cliente con saldo a favor abría el modal de pago a proveedor). `ruff` quedó configurado en `pyproject.toml`, con 53 hallazgos corregidos y salida del script idéntica. |

**Veredicto: `READY WITH WARNINGS`** (justificación en §13).

---

## 2. Stack tecnológico detectado

| Capa | Tecnología |
|------|-----------|
| Frontend | HTML + CSS + JavaScript vanilla, sin build ni bundler; PWA con `sw.js` y `manifest.json`; hosting en GitHub Pages |
| Cliente de datos | `@supabase/supabase-js` 2.120.1, vendorizado en `js/vendor/supabase.js` (es la última versión publicada en npm al 2026-12-19) |
| Backend | Supabase: Postgres + Auth (plan gratuito, São Paulo). Lógica en funciones PL/pgSQL del schema `app`, expuestas solo por `public.api(accion, p)` |
| Respaldo | Google Apps Script nocturno que llama a `public.respaldo(token, tabla)` |
| Tooling | Python 3.14 (script de migración único), ruff 0.17.8, pytest, Node 24 (`node:test`) |

**No aplican (N/A) por el stack:** Docker/docker-compose, servidor propio (Express/Django, etc.), ORM, cookies de sesión (Supabase Auth usa tokens en `localStorage`), bundler y tree-shaking, CDN propio y balanceadores.

## 3. Arquitectura actual

```
Celular/PC ──HTTPS──> GitHub Pages (index.html, js/*.js, style.css, sw.js)
     │
     └──HTTPS──> Supabase  ── rpc('api', {accion, p}) ──> public.api (SECURITY DEFINER)
                                  ├─ exige auth.uid() + perfil activo
                                  ├─ lecturas directas (getSesion, getEmojis, buscarBoletas, registrarUso)
                                  └─ app.ejecutar(): despachador → app.l_* (lecturas) / app.e_* (escrituras,
                                     con candado, idempotencia `_idem` y auditoría)
Apps Script ──> public.respaldo(token, tabla)  (anon + token SHA-256)
```

- **Presentación:** `index.html` y `js/<módulo>.js`, cargados en orden; `js/core.js` contiene la configuración, la sesión, la API, el caché y los helpers.
- **Negocio y persistencia:** en SQL (`supabase/migrations/`, numeradas de 01 a 18).
- **Caché del cliente:** en memoria y `localStorage` (prefijo `qc-`, TTL de 90 s, invalidación por escritura). El SW cachea solo la carcasa de la app.

## 4–6. Problemas encontrados, severidad y ubicación

| ID | Severidad | Hallazgo | Archivo / línea | Estado |
|----|-----------|----------|-----------------|--------|
| S-01 | MEDIUM | CSP con `'unsafe-inline'` en `script-src`, necesaria por unos 124 `onclick` inline y el script de tema. Reduce la defensa en profundidad contra XSS. | `index.html:5` | **Pendiente** (refactor grande, ver §10) |
| S-02 | MEDIUM | Autorización: cualquier operador activo puede borrar ventas, clientes, pagos, fusionar cuentas y ajustar stock; solo la gestión de usuarios exige rol `admin`. Es una decisión de negocio. | `supabase/migrations/09_idempotencia.sql` (despachador), `08_usuarios.sql:23,35` | **Pendiente** (requiere autorización del dueño) |
| S-03 | MEDIUM | El servidor de desarrollo `python -m http.server` escucha en todas las interfaces y la carpeta `.secretos/` (que contiene el token de respaldo) está dentro del repo, así que en la red local quedaba accesible mientras se desarrollaba. | `README.md` (Desarrollo), `.claude/launch.json` | **Corregido** (`--bind 127.0.0.1`); se recomienda además mover `.secretos/` fuera del repo |
| S-04 | LOW | Mensajes internos de Postgres (por ejemplo `duplicate key…`) podían mostrarse tal cual al usuario. | `js/core.js` (`_errorApi`) | **Corregido** (`mensajeAmigable`, `js/core.js:373`) |
| S-05 | LOW | El SW cacheaba cualquier GET, incluso de otros orígenes. | `sw.js:43` | **Corregido** (solo se cachea el mismo origen) |
| S-06 | LOW | Valores interpolados en HTML sin `esc()`: fallback de `d.resolucion` y atributos `value=` numéricos. Hoy no son explotables. | `js/gestion.js:228,277,279`, `js/ventas.js:211,216,395,399`, `js/compras.js:100,104` | **Corregido** |
| S-07 | LOW | "Protección contra contraseñas filtradas" de Supabase Auth desactivada (aviso del linter de Supabase). | Panel de Supabase → Auth | **Pendiente** (ajuste del dueño) |
| S-08 | LOW | `respaldo()` compara el hash del token sin tiempo constante y no tiene rate limit. El token mide 43 caracteres base64url (unos 256 bits), así que la fuerza bruta no es viable. | `supabase/migrations/10_respaldo_paginado.sql:10-11` | Aceptado (riesgo residual bajo) |
| S-09 | LOW | Datos del negocio cacheados en texto plano en `localStorage` del dispositivo (riesgo si el celular es compartido). Cerrar sesión no limpia ese caché. | `js/core.js` (`_lsGuardar`) | Pendiente (recomendación) |
| S-10 | INFO | Sin `frame-ancestors` (GitHub Pages no permite headers y la directiva se ignora en un `<meta>`), sin HSTS propio. HTTPS lo fuerza GitHub Pages. | infraestructura | N/A (depende de GitHub Pages) |
| S-11 | INFO | Avisos del linter de Supabase "RLS sin políticas" (15 tablas) y "SECURITY DEFINER ejecutable" (`api`, `respaldo`). Son intencionales: denegación por defecto y una sola puerta con controles. | Supabase | Aceptado (por diseño) |
| U-01 | MEDIUM (UX) | Las boletas de días anteriores no eran accesibles de forma práctica. | `js/ventas.js`, `js/extras.js` | **Corregido** (Fase 1) |
| U-02 | MEDIUM (UX) | Estado de cuenta ambiguo: signos +/− sin rótulo, columna de saldo sin etiqueta y la acción de compartir al fondo. | `js/deudas.js`, `index.html` (#modal-contacto) | **Corregido** |
| U-03 | LOW (UX) | Salto de layout al cambiar de tema: `.acceso-hero` y `.total-bar--venta` tenían borde solo en oscuro, y la animación del modal se repetía en oscuro con movimiento reducido. | `style.css:871,938,1019` | **Corregido** |
| U-04 | LOW (a11y) | Contraste insuficiente: botón rojo 4,43:1, toast de éxito 3,44:1 y toast de error 3,93:1. | `style.css:511-512,841` | **Corregido** (5,24 / 5,10 / 5,24) |
| B-01 | LOW (bug) | Al abrir la app, Inicio mostraba las ventas de **ayer** desde `localStorage` hasta que respondía la red. | `js/core.js:622` (`_cacheDeHoy`) | **Corregido** |
| B-02 | LOW (bug) | Cliente con saldo a favor: "Registrar pago total" abría el modal de pago **a proveedor**. | `js/deudas.js` | **Corregido** (botones ocultos en ese caso; no se cambió la lógica de negocio) |
| Q-01 | LOW | `_htmlReporte` de unas 270 líneas en un solo template. | `js/reportes.js:371` | **Corregido** (secciones y cálculos puros) |
| Q-02 | LOW | Script Python con archivos sin cerrar, un archivo escrito sin `encoding=` (usaba el codepage de Windows), un import sin uso y formato `%`. | `supabase/migrar_desde_planilla.py` | **Corregido** |
| Q-03 | LOW | Reglas CSS muertas (`.btn-p` oscuro con gradiente, siempre sobrescritas) y `tema.css` sin referencias. | `style.css`, `tema.css` | Reglas muertas eliminadas; `tema.css` se dejó (el README lo marca como histórico) |
| Q-04 | INFO | Repetición del template de error `<div class="vacio">…` (unas 40 veces) y del badge de forma de pago (3 veces). | `js/*.js` | Pendiente (no justifica un refactor ahora) |
| Q-05 | INFO | Unos 40 globals `let` a nivel script, por el diseño sin módulos. | `js/core.js:52-101` | Aceptado (KISS, sin build) |
| P-01 | INFO | Índices sin uso (`uso_momento_idx`, `auditoria_fecha_idx`), según el linter de Supabase. | Supabase | Sin cambio (las tablas son chicas y los índices sirven a consultas manuales documentadas) |

## 7–8. Correcciones implementadas y justificación

### Fase 1

**Boletas** (`js/boletas.js` nuevo; `index.html` pantalla `#pantalla-boletas`, `#nav-boletas` y botón en Inicio; `js/core.js` TITULOS/NAV_MAP/irA; `sw.js` ARCHIVOS; `supabase/migrations/18_buscar_boletas.sql`)
- No se guardan imágenes: la boleta se **vuelve a dibujar** desde la venta guardada (`app.pedidos` + `pedido_items`, con el precio unitario de ese momento). Así no hay almacenamiento extra, no hay que definir cuánto tiempo guardarlas y no se generan datos duplicados. Si la venta se edita después, la boleta muestra la versión editada.
- La acción nueva `buscarBoletas {q, desde, hasta, limite≤50, offset}` está paginada. Escapa los comodines de `LIKE`, valida las fechas y elige la página **antes** de armar el JSON de ítems. Esto lo detectó la revisión: la primera versión armaba el JSON de todo el historial en cada página.
- Hay un **respaldo automático** mientras la migración 18 no esté aplicada: usa `getVentas` (último año) y filtra en el teléfono. La app se puede publicar antes que la migración.
- `abrirBoleta(pedidoId, fecha)` y `abrirBoletasDe(cliente)` se usan desde el estado de cuenta.
- Bug B-01: `_cacheDeHoy()` descarta el caché de Inicio si se guardó otro día (en hora de Montevideo).

**Estado de cuenta** (`js/deudas.js`, `index.html` #modal-contacto, bloque `ESTADO DE CUENTA` de `style.css`)
- Funciones puras testeadas: `cuentaOrdenar`, `cuentaAgrupar`, `cuentaFila`, `cuentaSaldoTexto`, `cuentaResumen`, `cuentaEsSoloCliente`.
- Muestra 60 movimientos de entrada y el resto con "Ver movimientos anteriores", para no trabar celulares viejos.
- Todos los IDs y handlers anteriores se conservan: editar y borrar pago, cobros, selección y ticket.

**Tema claro/oscuro** (`style.css:871,938,1019`): un borde `1px solid transparent` en claro, y en oscuro solo cambia `border-color`. También se agregó `body.dark .modal` a la regla de `prefers-reduced-motion`. Verificado midiendo con `getBoundingClientRect` todos los elementos visibles antes y después de `toggleModo()`.

**Emojis** (`js/core.js:98`, `supabase/migrations/17_emojis_lechon_pollo.sql`): las dos listas tienen el mismo orden. Hasta que se aplique la 17, elegir 🐖 o 🐔 muestra "Ese emoji todavía no está habilitado en el servidor" y vuelve al emoji anterior.

**Reportes** (`js/reportes.js:176-371`, bloque `REPORTES` de `style.css`): `_calcFiado`, `_calcDiaSemana`, `_calcTopDeudores` y `_calcLoImportante` son puros y tienen tests. La información existente no se eliminó.

**ruff** (`pyproject.toml`): reglas `E,F,W,I,B,UP,SIM`, line-length 120 y comillas simples. El archivo del proyecto prevalece sobre la configuración global del usuario. Para comprobar que el comportamiento no cambió, se corrieron la versión anterior y la nueva del script sobre una planilla sintética y la salida y los archivos generados fueron idénticos.

### Fase 2
- S-03: `README.md` y `.claude/launch.json` usan `--bind 127.0.0.1`; el servidor de pruebas también escucha solo en localhost y bloquea las carpetas que empiezan con punto.
- S-04: `mensajeAmigable()` traduce los errores de Postgres, de red y de JWT. Los mensajes de negocio pasan sin cambios. El original queda en `e.original` y en `console.warn` (sin el payload), y `_esDesconocida` sigue viendo el texto original.
- S-05, S-06 y U-04: ver la tabla de hallazgos.
- **SEO de app privada:** `<meta name="robots" content="noindex, nofollow">`, `meta description`, `robots.txt` (`Disallow: /`) y `404.html` (sin scripts, con su propia CSP). `sitemap.xml` y Open Graph son **N/A** porque es una app interna que no debe indexarse.
- **Tests y entorno offline:** `tests/servidor_prueba.js` y `tests/fake_supabase.js` levantan la app real contra un backend falso con datos de prueba, sin tocar producción. Se agregaron tests unitarios (`tests/unit/*.test.js`) y de Python (`tests/test_migrar.py`).
- **Documentación:** el README tiene ahora la estructura nueva, la sección Tests, la nota de Boletas y las migraciones pendientes.

## 9. Resultados de tests y ruff (ejecutados el 2026-12-19)

| Comando | Resultado |
|---------|-----------|
| `node --test "tests/unit/*.test.js"` | **37 tests, 37 pass, 0 fail** (helpers, boletas, estado de cuenta, reportes, errores) |
| `python -m pytest -q tests/` | **22 passed** (1 warning del plugin anyio, ajeno al repo) |
| `python -m ruff check supabase/ tests/` | **All checks passed!** |
| `python -m ruff format --check supabase/ tests/` | **2 files already formatted** |
| `node --check` sobre `js/*.js`, `sw.js` y `tests/**/*.js` | sin errores |
| Parser de Postgres (`pglast`/libpg_query) sobre las 18 migraciones | 17 OK; `03_funciones_escritura.sql`, sin cambios, no se puede validar por un límite de pglast en PL/pgSQL (`LookupExplicitNamespace`); su SQL principal parsea bien. Las migraciones nuevas 17 y 18 parsean **OK** |
| **E2E** en el navegador contra el backend falso (celular de 375 px) | Las 12 pantallas y los modales cargan **sin errores de consola**. Boletas: búsqueda "dona marta" → 6 resultados, paginación 20→25, "Ver boleta" abre la vista con Compartir e Imprimir, el respaldo sin migración 18 funciona y una venta nueva aparece en Boletas. La boleta desde el estado de cuenta se abre por encima del modal (z 302 > 301). Los errores de Postgres se muestran en texto amigable y los de negocio sin cambios. |
| **Salto de layout** (claro↔oscuro) | **0 elementos desplazados**: inicio 397, venta 343, compra 420, deudas 367, boletas 641, productos 496, clientes 475, proveedores 440, stock 490, reportes 829, historial 460, devoluciones 495 y modal de cuenta 128 elementos medidos |
| Cobertura | No hay una herramienta de cobertura instrumentada (sin build, scripts globales). Las funciones puras nuevas tienen tests; el DOM y el SQL se cubren con E2E y revisión. **Cobertura numérica: no medida.** |
| Pruebas de carga | **N/A**: no hay un entorno autorizado distinto de producción |

## 10. Riesgos pendientes

1. **No se probó contra el backend real.** Las migraciones 17 y 18 se escribieron y parsean bien, pero **no se ejecutaron** en Postgres. La app funciona con o sin ellas, gracias al respaldo de Boletas y al aviso de emojis.
2. **S-02, autorización por rol:** un operador puede borrar datos. Que solo los admin puedan eliminar es una decisión del dueño.
3. **S-01, CSP con `unsafe-inline`:** quitarla exige mover unos 124 handlers inline a `addEventListener`. Es un refactor amplio con riesgo de regresión.
4. **S-07:** activar la protección contra contraseñas filtradas en Supabase Auth.
5. Después de aplicar la 18, los celulares que ya habían detectado que faltaba siguen en modo respaldo hasta **24 h**. Es aceptable y se resuelve solo.
6. **Privacidad y legal:** se guardan nombre, apellido y celular de clientes, contacto de proveedores, el historial de compras y deudas, la auditoría con operador y el uso de la app (sin datos de clientes; se borra a los 180 días). Las ventas, y por lo tanto las boletas, **se conservan sin límite**, igual que antes, porque son registros contables. En Uruguay aplica la **Ley 18.331 de Protección de Datos Personales**: inscripción de bases ante la URCDP, finalidad, derechos de acceso y supresión, y plazos de conservación contables y tributarios. **Requiere revisión jurídica.** No se redactó una política de privacidad pública porque la app es interna y no tiene usuarios externos. Este informe no afirma ninguna certificación ni cumplimiento normativo.
7. No hay CI/CD automatizado: los tests se corren a mano.

## 11. Checklist de producción

| Ítem | Estado |
|------|--------|
| Sin secretos en el repo ni en el historial (`.secretos/` ignorado y nunca commiteado) | ✅ verificado |
| HTTPS / TLS | ✅ GitHub Pages y Supabase (infraestructura externa) |
| CORS | N/A (lo gestiona Supabase; el frontend es estático) |
| CSP y headers | ⚠️ CSP por `<meta>` con `unsafe-inline`; GitHub Pages no permite headers propios |
| SQLi | ✅ sin SQL dinámico con datos de usuario; `format('%I')` solo con argumentos internos; `LIKE` escapado en la 18 |
| XSS | ✅ `esc()`/`escJS()` aplicados de forma consistente; onclick por índice |
| CSRF / SSRF | N/A (auth por bearer token, no cookies; sin fetch del lado del servidor hacia URLs de usuario) |
| Rate limiting / bots | N/A en el frontend; registro libre desactivado (según el README) y usuarios nuevos inactivos por defecto (`01_esquema.sql`) |
| AuthN / AuthZ | ✅ `auth.uid()` + perfil activo; ⚠️ sin RBAC en acciones destructivas (S-02) |
| Cookies HttpOnly/Secure/SameSite | N/A (Supabase Auth usa `localStorage`) |
| Hashing de contraseñas | ✅ delegado a Supabase Auth (bcrypt) |
| Errores internos ocultos | ✅ `mensajeAmigable` |
| Dependencias | ✅ supabase-js 2.120.1 = última versión en npm |
| Logs sin datos sensibles | ✅ `app.uso` sin nombres ni montos; el `console.warn` nuevo no registra el payload |
| Privilegios de BD | ✅ `revoke` general; `api` solo para `authenticated`, `respaldo` solo para `anon` |
| Debug desactivado | ✅ sin `console.log`; sin flags de debug |
| `.gitignore` | ✅ actualizado (`.ruff_cache/`, `.pytest_cache/`, `node_modules/`, `.claude/settings.local.json`) |
| `.dockerignore` / Dockerfile | N/A |
| Ambientes Dev/Staging/Prod | ⚠️ solo hay producción; el entorno de pruebas offline cubre el frontend |
| Backups / restauración | ✅ respaldo nocturno a Google Sheets (documentado); ⚠️ no se probó una restauración |
| Migraciones / rollback | ✅ numeradas e idempotentes (`create or replace`); rollback de frontend con `git revert` + `CACHE` |
| Health checks / monitoreo / alertas | N/A en GitHub Pages; Supabase tiene su propio panel |
| SW `CACHE` subido | ✅ `quesos-v36` |
| SEO de app privada | ✅ `noindex`, `robots.txt`, `404.html`; sitemap y OG N/A |
| Accesibilidad | ✅ contrastes AA corregidos, `focus-visible`, áreas táctiles de 44 px o más en las vistas nuevas, `aria-label` |
| Responsive | ✅ verificado a 375 px y en escritorio |
| Analytics | ✅ `app.uso` propio, sin terceros ni cookies; banner de cookies N/A |

### Pasos para publicar (los hace el dueño)
1. Revisar el diff y commitear en esta rama, luego merge a `main` (GitHub Pages publica solo; `CACHE` ya está en `v36`).
2. Opcional, en cualquier momento: en Supabase → SQL Editor, ejecutar `17_emojis_lechon_pollo.sql` y después `18_buscar_boletas.sql`.
3. Prueba rápida en un celular real: abrir Boletas, buscar un cliente, mandar una boleta; abrir una cuenta; cambiar de tema.
4. Supabase → Auth → activar *Leaked password protection*.

## 12. Recomendaciones futuras

1. **RBAC en borrados:** limitar `eliminar*`, `fusionarContactos` y `ajustarStock` a `admin`, o pedir confirmación doble. Requiere decisión del dueño.
2. **Quitar `unsafe-inline`:** migrar los `onclick` a delegación de eventos (`data-accion`) por módulos, de a uno, usando el entorno offline como red de seguridad.
3. Limpiar el caché `qc-*` de `localStorage` al cerrar sesión.
4. Un workflow de **GitHub Actions** mínimo que corra `node --test`, `pytest` y `ruff` en cada PR.
5. Mover `.secretos/` fuera del directorio del repo.
6. Probar una restauración desde el respaldo de Google Sheets al menos una vez.
7. Reportes que necesitan servidor: "clientes que dejaron de comprar" y "deudas con más de 30 días".
8. Si el volumen crece mucho, agregar `pg_trgm` para la búsqueda de boletas por cliente.

## 13. Veredicto

## `READY WITH WARNINGS`

**Por qué no NOT READY:** no hay hallazgos CRITICAL ni HIGH abiertos. Todos los cambios de la Fase 1 y la Fase 2 se verificaron ejecutándolos:
- 37 tests de JS y 22 de Python en verde, y `ruff` limpio.
- E2E en navegador sin errores de consola y medición de 0 desplazamientos de layout en 13 vistas.
- Las migraciones nuevas parsean con el parser oficial de Postgres.
- El frontend funciona sin aplicar las migraciones.

**Por qué no READY FOR PRODUCTION sin reservas:**
- La verificación se hizo contra un backend falso, porque producción no se podía tocar. Las migraciones 17 y 18 nunca corrieron en un Postgres real.
- Quedan abiertos dos riesgos MEDIUM de diseño (S-01 CSP `unsafe-inline` y S-02 borrados sin control de rol) y el ajuste S-07 de Supabase Auth.
- No hay CI ni cobertura medida.

Con la prueba rápida en un celular real del §11 después del deploy, el riesgo residual es bajo.
