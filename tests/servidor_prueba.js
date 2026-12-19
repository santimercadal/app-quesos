// Servidor estático de prueba (sin dependencias). Sirve la raíz del repo en el
// puerto 8001, pero reemplaza js/vendor/supabase.js por tests/fake_supabase.js
// y sw.js por un service worker vacío. NUNCA habla con el Supabase real.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.resolve(__dirname, '..');
const PUERTO = Number(process.env.PORT) || 8001;
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const SW_VACIO = "self.addEventListener('install',()=>self.skipWaiting());\n";

function responder(res, codigo, tipo, cuerpo) {
  res.writeHead(codigo, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
  res.end(cuerpo);
}

const servidor = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return responder(res, 405, 'text/plain', 'Método no permitido');
  let ruta;
  try {
    ruta = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return responder(res, 400, 'text/plain', 'URL inválida');
  }
  if (ruta.includes('\0')) return responder(res, 400, 'text/plain', 'URL inválida');
  if (ruta === '/') ruta = '/index.html';

  let archivo;
  if (ruta === '/js/vendor/supabase.js') archivo = path.join(__dirname, 'fake_supabase.js');
  else if (ruta === '/sw.js') return responder(res, 200, TIPOS['.js'], SW_VACIO);
  else {
    archivo = path.resolve(RAIZ, '.' + ruta);
    const rel = path.relative(RAIZ, archivo);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return responder(res, 403, 'text/plain', 'Prohibido');
    if (rel.split(path.sep).some((s) => s.startsWith('.'))) return responder(res, 403, 'text/plain', 'Prohibido');
  }
  fs.readFile(archivo, (err, datos) => {
    if (err) return responder(res, 404, 'text/plain', 'No encontrado');
    responder(res, 200, TIPOS[path.extname(archivo).toLowerCase()] || 'application/octet-stream', datos);
  });
});

servidor.listen(PUERTO, '127.0.0.1', () => console.log(`Servidor de prueba en http://localhost:${PUERTO}`));
