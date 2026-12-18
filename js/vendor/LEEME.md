# Librerías de terceros (vendorizadas, sin CDN)

- `supabase.js`: @supabase/supabase-js v2.120.1, build UMD (expone `window.supabase.createClient`).
  Origen: paquete npm oficial `@supabase/supabase-js@2.120.1`, archivo `dist/umd/supabase.js`
  (obtenido con `npm pack @supabase/supabase-js@2`).
  Para actualizar: repetir `npm pack`, copiar ese archivo, y subir `CACHE` en `sw.js`.
