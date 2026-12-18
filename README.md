# Quesos Los Weys — App de Gestión

PWA para la gestión de **Quesos Los Weys**: ventas, compras, stock, deudas con clientes y proveedores, devoluciones y reportes. Diseñada para usarse desde el celular como una app nativa.

## Funcionalidades

- **Ventas** — carrito multi-producto, cálculo automático de precios, soporte para crédito/fiado
- **Compras** — registro de insumos, costos, asociación automática con proveedores
- **Deudas** — libro de cuentas corriente unificado (clientes + proveedores), abonos, pagos parciales/totales
- **Fusión de cuentas** — une cuentas duplicadas del mismo contacto (ej. "Zulma" y "Zulm"): se elige una de referencia y se tildan las que se absorben; sus movimientos pasan a la de referencia. Disponible en Clientes y en Proveedores
- **Stock** — ajuste por recuento o delta, se actualiza automáticamente con cada venta y compra
- **Devoluciones** — registro y resolución (pendiente/acreditado/devuelto), afectan deudas automáticamente
- **Reportes** — período libre por fechas (arranca en el mes en curso), comparación con el período anterior, evolución día por día, ganancia real vs. neta, márgenes por producto
- **Tickets** — comprobante, estado de cuenta, lista de precios, compra, devolución y resumen del período, como imagen PNG lista para WhatsApp o imprimir
- **Estado de cuenta con selección** — el período (Mes / 30 días / Todo) prefiltra y deja tildados esos movimientos; se destilda lo que no va y se puede tildar alguno más viejo. El comprobante cierra **siempre con el saldo real de la cuenta**, no con la suma de lo elegido: si el detalle no llega a esa cifra, lo aclara en una línea. Cuando lo elegido es un tramo seguido hasta hoy, el resumen cierra solo (saldo anterior + ventas − pagos = saldo actual) y cada línea muestra el saldo corrido; si hay huecos, ese saldo por línea se oculta para no mostrar números que saltan
- **Registro consolidado de compras** — el equivalente para proveedores: junta varias compras en un solo papel de uso interno, con el total por producto para controlar contra el remito
- **Operadores con usuario propio** — cada operador entra con su usuario y contraseña; todo lo que carga queda registrado a su nombre
- **Modo oscuro** — toggle en el header
- **PWA** — instalable en el celular; el shell funciona offline (los datos requieren conexión)

## Stack técnico

| Capa | Tecnología |
|------|-----------|
| Frontend | HTML + CSS + JavaScript vanilla modular (SPA), publicado en GitHub Pages |
| Base de datos y backend | Supabase (Postgres + Auth), plan gratuito, región São Paulo |
| Login | Supabase Auth, usuario + contraseña por operador |
| Respaldo | Google Apps Script nocturno que copia todo a Google Sheets (y de paso mantiene despierto el proyecto gratuito) |
| Service Worker | Cache-first con revalidación para el shell; la API siempre va a la red |

## Arquitectura

El frontend es una SPA: `index.html` + `style.css` + la lógica en **módulos JS** dentro de `js/` (scripts clásicos cargados en orden, sin build). La única dependencia es el cliente de Supabase, incluido en `js/vendor/`.

**Una sola puerta de entrada.** Toda la app habla con Postgres a través de una única función RPC: `public.api(accion, p)`. Recibe el nombre de la acción (`registrarPedido`, `getReporte`, etc.) y un JSON con los parámetros, y devuelve un JSON con la misma forma que devolvía el backend viejo, así el frontend casi no cambió.

**La lógica vive en la base.** Las reglas de negocio (validaciones, stock, deudas, IDs, auditoría) están en funciones del schema `app`, que no está expuesto por la API. `public.api` es la única función pública y solo la pueden ejecutar usuarios logueados y activos.

**Nadie toca las tablas directo.** Todas las tablas tienen RLS activado **sin políticas** y se les quitaron los permisos a `anon` y `authenticated`: ni con la clave publicable se puede leer o escribir una tabla por fuera de `api`.

**El operador sale de la sesión.** El nombre que queda en cada movimiento es el del usuario logueado; el servidor ignora cualquier `operador` que mande el cliente.

**Normalización de nombres.** Clientes, proveedores y productos se limpian al guardar (espacios, Unicode) y se comparan sin distinguir mayúsculas (`app.norm`). Con índices únicos sobre esa forma, "fede fleitas" y "Fede Fleitas" son la misma cuenta y se guarda con la forma que ya existía. Esto evita las cuentas partidas.

**Idempotencia con `_idem`.** Cada escritura lleva un `_idem` (UUID) generado en el celular. Ante un error de red, la app reintenta sola hasta 2 veces más (a los 1,5 s y 4 s) con el mismo `_idem`; si igual falla, el `_idem` queda guardado en memoria y, si el operador vuelve a tocar con los mismos datos, se reutiliza. Así, si la primera llamada sí había llegado, el servidor devuelve su resultado sin volver a ejecutarla. El `_idem` se libera al terminar bien o con error del servidor, por lo que dos ventas idénticas legítimas seguidas funcionan.

**Auditoría.** Cada escritura queda registrada con fecha, detalle, operador y usuario.

**Datos principales:** `productos` · `pedidos` · `pedido_items` · `pagos_clientes` · `compras` · `compra_items` · `pagos_proveedores` · `clientes` · `proveedores` · `devoluciones` · `ajustes_stock` · `auditoria` · `perfiles` · `config`.

**Respaldo.** Una función `respaldo(token, tabla)` entrega los datos paginados por tabla y se protege con un token (en la base solo se guarda su hash). El script de Apps Script (ver `respaldo_apps_script.md`) la llama cada noche a las 3 AM y reescribe las pestañas de la planilla. Esa llamada diaria también evita que Supabase pause el proyecto gratuito por inactividad.

## Estructura del proyecto

**App (se publica en GitHub Pages):**

- `index.html` — markup y modales
- `style.css`, `tema.css` — estilos e identidad visual (turquesa / azul marino / verde gramilla)
- `js/` — lógica modularizada por dominio, cargada **en este orden**:
  - `vendor/` — librerías de terceros (cliente de Supabase), se cargan antes que el resto
  - `core.js` — config, sesión/login, API (`api(accion, p)`) + cache liviano, formato, navegación
  - `ventas.js` — inicio + carrito de venta (por kg) + editar pedido
  - `compras.js` — carrito de compra multi-producto
  - `deudas.js` — cuentas corrientes + cuenta unificada por contacto
  - `catalogo.js` — productos + clientes
  - `reportes.js` — reportes (período por fechas, comparación, evolución, ganancia real, márgenes)
  - `gestion.js` — modales, proveedores, devoluciones, correcciones
  - `extras.js` — historial/auditoría, stock, modo oscuro
  - `tickets.js` — motor de tickets PNG dibujados en canvas (diseño "comprobante")
  - `init.js` — arranque (debe cargarse **último**)
- `sw.js` — service worker (cache del shell)
- `manifest.json`, `logo-192.png`, `logo-512.png`, `iso.png` — PWA e íconos

**Backend (Supabase):**

- `supabase/migrations/` — migraciones SQL numeradas (`01_esquema.sql` … `14_privilegios.sql`): esquema, funciones de lectura y escritura, `api`, seguridad, usuarios, idempotencia, respaldo
- `supabase/migrar_desde_planilla.py` — convierte la planilla exportada a JSON en SQL de carga para Supabase (no contiene datos; ver su cabecera)
- `respaldo_apps_script.md` — código y pasos del respaldo nocturno a Google Sheets

**Guías para el dueño y el cambio:**

- `ADMINISTRAR_USUARIOS.md` — cómo crear, activar y desactivar operadores
- `CAMBIO_DEFINITIVO.md` — checklist del día del cambio

**Documentación histórica** (no son parte de la app):

- `paso2_apps_script.md` — **histórico:** código del backend viejo en Google Apps Script. Ya no se usa; queda como referencia del comportamiento original
- `paso1_diseño_hojas.md`, `paso4_github_pages.md` — guías del armado inicial

> Si agregás un módulo nuevo a `js/`, sumá su `<script>` en `index.html` (antes de `init.js`) y su ruta a `ARCHIVOS` en `sw.js`.

## Desarrollo local

No requiere build ni dependencias. Servilo con cualquier servidor estático:

```bash
npx serve .
# o, si tenés Python:
python -m http.server 8000
```

La app local se conecta al mismo proyecto de Supabase que producción, así que **los datos que cargues son reales**. Para probar, hacé una venta de prueba y borrala después.

## Despliegue

**Frontend (GitHub Pages):** al hacer merge a `main`, GitHub Pages publica en 1–2 minutos. El service worker es cache-first con revalidación: abre al instante y, si encuentra archivos distintos en el servidor, muestra la barra "Hay una versión nueva". **Cada vez que cambiés un archivo cacheado hay que subir el número de `CACHE` en `sw.js`**, si no la PWA instalada sigue con la copia vieja.

**Backend (Supabase):** los cambios de base se hacen con migraciones SQL nuevas en `supabase/migrations/` (numeradas a continuación de la última). Ya no hay que "republicar" nada como pasaba con Apps Script: aplicar la migración alcanza.

## Seguridad

**Es público por diseño** (y está bien que esté en el código): la URL del proyecto de Supabase y la **clave publicable** (`sb_publishable_...`). Sola no da acceso a nada: las tablas están cerradas (RLS sin políticas) y `api` exige usuario logueado y activo.

**Es secreto:** el **token de respaldo**. Vive en la carpeta local `.secretos/` (ignorada por git, nunca se sube) y, una vez cargado, en las Propiedades del script de Apps Script. Nunca va escrito en el código ni en el repo. Tampoco hay que usar nunca la clave `service_role` en el frontend.

**Usuarios:** el registro libre está desactivado; solo el dueño crea usuarios desde el panel de Supabase, y quedan inactivos hasta que un admin los activa. Ver `ADMINISTRAR_USUARIOS.md`.

## Reportes

El período lo definen **siempre** los dos campos de fecha (`#r-desde` / `#r-hasta`): son la única fuente de verdad. Los botones **Hoy · Semana · Mes · Mes pasado** no son un "modo", solo llenan esos campos. Al entrar, la pantalla arranca en el **mes en curso** (del 1 al día de hoy).

La **comparación con el período anterior** se pide en un request aparte, *después* de pintar el reporte: si tarda o falla, el reporte igual se ve. Si el período arranca el día 1 de un mes, compara contra el mismo tramo del mes anterior (del 1 al 12 de agosto contra del 1 al 12 de julio); para cualquier otro rango, contra la ventana del mismo largo que termina justo antes.

La **evolución** son barras verticales dibujadas con divs (sin librerías). Hasta 45 días muestra un día por barra; más que eso agrupa por semana. El mejor día queda en ámbar.

El **margen por producto** usa el `precio_costo` de `productos`. Los productos sin costo cargado no ensucian el cálculo: se listan aparte con un aviso para completarlos.

## Tickets

`js/tickets.js` dibuja los tickets en un `<canvas>` y los entrega como PNG (Web Share API, con fallback a descarga e impresión). No usa librerías. Un ticket es una lista de bloques (`hdr`, `para`, `thead`, `trow`, `tot`, `estado`, `kv`, `movh`/`movi`/`movs`, `nota`, `sep`, `esp`); el alto de cada bloque **se mide antes de dibujar**, así los textos largos se parten en varias líneas en vez de recortarse con "…".

Los seis tickets comparten el diseño: banda oscura con el logo (`iso.png`, fondo transparente), título, N° y fecha; tabla de ítems con columnas; caja de TOTAL en ámbar. El de **estado de cuenta** abre cada venta en detalle (una línea por producto con cantidad × precio, el total, cuánto pagó y el saldo resultante), que es lo que permite reclamar una deuda sin discusión.

`OCULTOS_LISTA_PRECIOS` en `tickets.js` lista los productos que **no** salen en la lista de precios que se manda a clientes (anotaciones internas, no mercadería).
