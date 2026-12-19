# Quesos Los Weys — App de Gestión

PWA para el celular: ventas, compras, stock, deudas con clientes y proveedores, devoluciones, reportes y tickets PNG para WhatsApp. Cada operador entra con su usuario y todo queda registrado a su nombre.

## Stack

| Capa | Tecnología |
|------|-----------|
| Frontend | HTML + CSS + JS vanilla (sin build), en GitHub Pages |
| Backend y datos | Supabase (Postgres + Auth), plan gratuito, São Paulo |
| Respaldo | Apps Script nocturno que copia todo a Google Sheets (y mantiene despierto el proyecto) |

## Cómo funciona

- **Una sola puerta:** el frontend llama a una única RPC, `api(accion, p)`, que devuelve el mismo JSON que el backend viejo.
- **La lógica vive en la base**, en el schema `app` (no expuesto). Las tablas tienen RLS sin políticas: nadie las lee ni escribe por fuera de `api`, que exige usuario logueado y activo.
- **El operador lo pone el servidor**, según la sesión.
- **Nombres normalizados:** "fede fleitas" y "Fede Fleitas" son la misma cuenta.
- **Sin duplicados:** cada escritura lleva un `_idem`. Los reintentos por mala señal no duplican, pero dos ventas iguales legítimas sí se registran.
- **Auditoría** de cada escritura, con operador y usuario.
- **Respaldo:** `respaldo(token, tabla)` entrega los datos protegidos por un token. Ver [respaldo_apps_script.md](respaldo_apps_script.md).

## Estructura

- `index.html`, `style.css`, `sw.js`, `manifest.json`, íconos: la app.
- `js/`: módulos cargados en orden: `vendor/` (cliente Supabase) → `core.js` (config, sesión, API, caché) → `ventas` · `compras` · `deudas` · `catalogo` · `boletas` · `reportes` · `gestion` · `extras` · `tickets` → `init.js` (siempre último).
- `tests/`: `unit/*.test.js` (pruebas de Node), `test_migrar.py` (pytest), `servidor_prueba.js` + `fake_supabase.js` (entorno offline con datos falsos).
- `404.html`, `robots.txt`: página de error y bloqueo a buscadores (la app es privada).
- `supabase/migrations/`: migraciones SQL numeradas.
- `supabase/migrar_desde_planilla.py`: carga la planilla exportada en Supabase. No contiene datos.
- [ADMINISTRAR_USUARIOS.md](ADMINISTRAR_USUARIOS.md) · [CAMBIO_DEFINITIVO.md](CAMBIO_DEFINITIVO.md): guías para el dueño.
- [USO_DE_LA_APP.md](USO_DE_LA_APP.md): qué pantallas y botones se usan más (registro en `app.uso`, sin datos de clientes).
- Históricos: `paso2_apps_script.md` (backend viejo), `paso1_diseño_hojas.md`, `paso4_github_pages.md`, `tema.css` (ya incluido en `style.css`).

## Desarrollo

```bash
python -m http.server 8000 --bind 127.0.0.1   # o: npx serve .
```

**Siempre con `--bind 127.0.0.1`:** sin eso el servidor queda abierto a toda la red local y serviría la carpeta `.secretos/` (vive dentro del repo).

**Ojo:** en local la app usa la misma base que producción, así que los datos son reales. Si hacés una prueba, borrala después.

- **Frontend:** al hacer merge a `main`, GitHub Pages publica en 1–2 min. **Si cambiás un archivo, subí el número de `CACHE` en `sw.js`**; si no, los celulares siguen con la copia vieja. Un módulo nuevo en `js/` va en `index.html` (antes de `init.js`) y en `ARCHIVOS` de `sw.js`.
- **Backend:** cada cambio es una migración nueva en `supabase/migrations/`, numerada después de la última.

## Tests

```bash
node --test "tests/unit/*.test.js"
python -m pytest -q tests/
python -m ruff check supabase/ tests/
python -m ruff format --check supabase/ tests/
```

Entorno offline: `node tests/servidor_prueba.js` y abrir http://localhost:8001. Usa datos falsos y nunca toca producción.

## Seguridad

- **Público a propósito:** la URL de Supabase y la clave publicable (`sb_publishable_...`). Sin login no dan acceso a nada.
- **Secreto:** el token de respaldo, en `.secretos/` (ignorada por git) y en las Propiedades del script. Nunca va en el código. La clave `service_role` jamás va en el frontend.
- **Usuarios:** el registro libre está desactivado. El dueño crea los usuarios en Supabase y un admin los activa desde la app.

## Notas de diseño

- **Reportes:** las fechas `#r-desde` y `#r-hasta` son la única fuente de verdad; los botones solo las llenan. La comparación con el período anterior se pide después de mostrar el reporte. Los productos sin costo se listan aparte.
- **Tickets** (`js/tickets.js`): se dibujan en canvas y se comparten como PNG. El alto de cada bloque se mide antes de dibujar, para que los textos largos no se corten. `OCULTOS_LISTA_PRECIOS` define qué productos no salen en la lista de precios.
- **Boletas** (`js/boletas.js`): se vuelven a dibujar desde la venta guardada (`app.pedidos` + `pedido_items`); no se guardan como imagen. Si la venta se edita después, la boleta muestra la versión editada. La unidad (kg/unidad) sale del catálogo actual. La búsqueda usa `buscarBoletas` (migración 18) y, hasta que se aplique, cae automáticamente a `getVentas` (últimos 365 días).

## Migraciones pendientes de aplicar

Las aplica el dueño en el SQL Editor de Supabase, en este orden (la app funciona antes y después):

1. `17_emojis_lechon_pollo.sql`
2. `18_buscar_boletas.sql`
