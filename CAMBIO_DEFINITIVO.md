# Checklist del día del cambio definitivo

Pasar de la app vieja (Google Apps Script + planilla) a la nueva (Supabase). Respetar el orden. Entre el paso 1 y el 5 nadie debería cargar datos: dura unos 15–30 minutos.

Antes de arrancar: tener a mano `respaldo_apps_script.md` y `ADMINISTRAR_USUARIOS.md` (con el registro libre ya desactivado y los usuarios de los operadores creados y activados).

## 0. Aviso (Dueño)
- [ ] Avisar a los operadores que por 15–30 minutos **no carguen nada** (ni ventas, ni compras, ni pagos).

## 1. Congelar la planilla (Dueño)
- [ ] Hacer la **Parte A** de `respaldo_apps_script.md`: copia de seguridad de la planilla, guardar el código viejo del Apps Script en un lugar seguro, pegar el script nuevo, guardar el token y **republicar el web app como versión nueva**.
- [ ] Comprobar: abrir la URL vieja del web app; tiene que decir "Esta versión de la app ya no se usa". Desde ahora la app vieja no puede guardar nada.
- [ ] **No** ejecutar todavía `respaldoNocturno` ni `instalarRespaldoDiario`.

## 2. Migración final de datos (Técnico)
- [ ] Exportar la planilla (una pestaña por archivo JSON).
- [ ] Correr `supabase/migrar_desde_planilla.py <carpeta_json> <carpeta_salida_sql>` (la salida fuera del repo: tiene datos de clientes).
- [ ] Ejecutar en Supabase, en orden: `00_stage_ddl.sql`, todos los `10_*`, verificar los md5 con `manifiesto.txt`, y por último `99_migrar.sql`.
- [ ] Validar contra la planilla: cantidad de filas por tabla, totales de ventas, saldos de deudas de algunos clientes y proveedores, stock de varios productos.
- [ ] Confirmar que el primer admin está activo.

## 3. Publicar la app nueva (Técnico)
- [ ] Mergear la rama `migracion-supabase` a `main`. Anotar el commit anterior de `main` (para la vuelta atrás).
- [ ] Esperar 1–2 minutos a que GitHub Pages publique y comprobar que la app abre con la pantalla de login.

## 4. Respaldo nocturno (Dueño)
- [ ] Hacer la **Parte C** de `respaldo_apps_script.md`: ejecutar `respaldoNocturno` a mano (autorizar permisos la primera vez) y después `instalarRespaldoDiario`.
- [ ] Verificar la pestaña **Respaldo** de la planilla: fecha de último respaldo, "Último error" en "(ninguno)" y filas por tabla que coincidan con la migración.

## 5. Cada operador
- [ ] Abrir la app. Si aparece la barra **"Hay una versión nueva"**, tocar **actualizar** (o cerrar la app del todo y volver a abrirla).
- [ ] Entrar con su usuario (solo el nombre, ej. `silvana`) y su contraseña.

## 6. Verificación final (Dueño o Técnico)
- [ ] Cargar **una venta de prueba**.
- [ ] Verla en la app (inicio / ventas de hoy) y que figure con el nombre del operador.
- [ ] **Borrarla** y comprobar que el stock y los totales vuelven a como estaban.
- [ ] Avisar a los operadores que ya pueden trabajar.

## Si algo sale mal: vuelta atrás

1. **Técnico:** volver `main` al commit anterior al merge (revertir el merge o apuntar `main` al commit anotado en el paso 3). GitHub Pages publica en 1–2 minutos; los celulares muestran "Hay una versión nueva".
2. **Dueño:** en el editor de Apps Script, pegar de nuevo el **código viejo** que se guardó en la Parte A (paso de copia del código) y republicar como **versión nueva**. Si ya habías instalado el respaldo diario, borrar ese activador (menú Activadores).
3. La planilla original está intacta y hay una copia de seguridad ("Quesos - respaldo antes del cambio"). Si se cargó algo en Supabase durante la prueba, hay que pasarlo a mano a la planilla antes de reabrir la app vieja.
4. Avisar a los operadores y reintentar el cambio otro día, una vez resuelto el problema.
