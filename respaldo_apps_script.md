# Respaldo nocturno en Google Sheets (Apps Script nuevo)

Este script reemplaza al código viejo del proyecto "Quesos". Hace dos cosas:

1. Todas las noches a las 3 AM le pide a Supabase una copia de todos los datos y la escribe en las pestañas de la planilla (así la planilla queda como respaldo, y de paso Supabase se mantiene despierto).
2. Desactiva el "web app" viejo: si algún celular con la app vieja intenta guardar algo, recibe un aviso y NO escribe nada en la planilla.

> **IMPORTANTE:** este paso se hace el **día del cambio definitivo**, no antes, y **en un orden preciso** (ver "Orden del día del cambio" más abajo). Mientras tanto la app vieja sigue funcionando con el código viejo. Si republicás el web app antes de tiempo, la app vieja deja de guardar.

## Código completo

```javascript
// ==========================================
// RESPALDO NOCTURNO: Supabase -> Google Sheets
// ==========================================
// El token NO va en este código: se carga en Configuración del proyecto ->
// Propiedades del script -> propiedad RESPALDO_TOKEN. (guardarToken() es solo una alternativa.)

const SHEET_ID = '1Zo43UB2Fop1h7EHE1J-kjW6fVJXwyWSkKumt1ID2YNc';
const ZONA_HORARIA = 'America/Montevideo';
const SUPABASE_URL = 'https://yhqwauhketdyelusqkpi.supabase.co';
// Clave publicable: es pública por diseño, no es un secreto.
const SUPABASE_KEY = 'sb_publishable_U3764InF9YZdLldlcfvigQ_w7yYah51';
const REINTENTOS = 3;
const ESPERA_MS = [0, 5000, 15000]; // espera antes de cada intento
const HOJA_RESPALDO = 'Respaldo';


// ==========================================
// TOKEN ALTERNATIVO (solo si no cargaste la propiedad a mano)
// ==========================================

function guardarToken() {
  // 1) Pegá el token entre las comillas.  2) Ejecutá esta función.
  // 3) Borrá el token de acá y guardá el proyecto.
  const token = 'PEGAR_TOKEN_ACA';
  if (!token || token === 'PEGAR_TOKEN_ACA') {
    throw new Error('Primero pegá el token entre las comillas.');
  }
  PropertiesService.getScriptProperties().setProperty('RESPALDO_TOKEN', token.trim());
  Logger.log('Token guardado. Ahora borralo del código y guardá el proyecto.');
}


// ==========================================
// RESPALDO
// ==========================================

function respaldoNocturno() {
  try {
    const token = PropertiesService.getScriptProperties().getProperty('RESPALDO_TOKEN');
    if (!token) throw new Error('Falta el token. Cargá la propiedad RESPALDO_TOKEN en las Propiedades del script.');

    // 1) Sin tabla: Supabase devuelve la lista de tablas.
    const lista = pedirRespaldo_(token, null);
    if (!lista || !lista.tablas || !lista.tablas.length) throw new Error('La respuesta de Supabase no trae la lista de tablas.');

    // 2) Una llamada por tabla (así ninguna respuesta es gigante).
    //    Cada una trae { tabla, encabezados: [...], filas: [[...], ...] }.
    const datos = {};
    lista.tablas.forEach(function (nombre) {
      const r = pedirRespaldo_(token, nombre);
      if (!r || !Array.isArray(r.encabezados) || !Array.isArray(r.filas)) {
        throw new Error('La tabla "' + nombre + '" llegó con formato inesperado.');
      }
      datos[nombre] = r;
    });

    const cantidades = escribirTablas_(datos);
    escribirResumen_(cantidades, null);
    Logger.log('Respaldo correcto: ' + JSON.stringify(cantidades));
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    Logger.log('Error en el respaldo: ' + msg);
    try { escribirResumen_(null, msg); } catch (e2) { Logger.log('No se pudo escribir el error: ' + e2); }
    try {
      MailApp.sendEmail(
        Session.getEffectiveUser().getEmail(),
        'Falló el respaldo de la app de quesos',
        'El respaldo nocturno falló después de ' + REINTENTOS + ' intentos.\n\nError:\n' + msg +
        '\n\nLa planilla quedó con el último respaldo correcto. Si el problema sigue, avisá a Santi.'
      );
    } catch (e4) { Logger.log('No se pudo mandar el mail: ' + e4); }
  }
}

// tabla = null -> lista de tablas; tabla = 'Nombre' -> encabezados y filas de esa tabla.
function pedirRespaldo_(token, tabla) {
  const cuerpo = { token: token };
  if (tabla) cuerpo.tabla = tabla;
  const opciones = {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY },
    payload: JSON.stringify(cuerpo),
    muteHttpExceptions: true
  };
  let ultimoError = '';
  for (let i = 0; i < REINTENTOS; i++) {
    if (ESPERA_MS[i]) Utilities.sleep(ESPERA_MS[i]);
    try {
      const resp = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/respaldo', opciones);
      const codigo = resp.getResponseCode();
      const texto = resp.getContentText();
      if (codigo >= 200 && codigo < 300) return JSON.parse(texto);
      ultimoError = 'HTTP ' + codigo + ': ' + texto.substring(0, 300);
    } catch (e) {
      ultimoError = String(e && e.message ? e.message : e);
    }
    Logger.log('Intento ' + (i + 1) + ' falló: ' + ultimoError);
  }
  throw new Error(ultimoError + ' (tras ' + REINTENTOS + ' intentos)');
}

// Valor seguro para escribir en una celda: los números van como número; los textos que
// Sheets podría convertir (fórmulas "=", "+", "-", "@", o solo dígitos/espacios como
// celulares "094 165 804") se escriben con apóstrofo adelante para que queden como texto.
function valorSeguro_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v;
  const s = String(v);
  if (/^[=+\-@]/.test(s) || /^[\d\s]+$/.test(s)) return "'" + s;
  return s;
}

function escribirTablas_(datos) {
  // Etapa 1: preparar TODAS las matrices en memoria. Si algo falla acá, no se toca la planilla.
  // Se usan los encabezados y las filas (arrays) tal cual vienen: el orden de las
  // columnas lo manda Supabase, no se reordena por nombre.
  const preparadas = [];
  const cantidades = {};
  Object.keys(datos).forEach(function (nombre) {
    const enc = datos[nombre].encabezados;
    const filas = datos[nombre].filas;
    if (!enc.length) return; // tabla sin columnas: nada que escribir
    const matriz = [enc.map(function (e) { return String(e); })];
    filas.forEach(function (f) {
      matriz.push(enc.map(function (_, i) { return valorSeguro_(f[i]); }));
    });
    preparadas.push({ nombre: nombre, matriz: matriz, columnas: enc.length });
    cantidades[nombre] = filas.length;
  });

  // Etapa 2: recién ahora se escribe. Las pestañas NO se borran ni se recrean (así no se
  // rompen fórmulas o referencias de otras pestañas): se vacía el contenido y se escribe la matriz.
  const ss = SpreadsheetApp.openById(SHEET_ID);
  preparadas.forEach(function (p) {
    let hoja = ss.getSheetByName(p.nombre);
    if (!hoja) hoja = ss.insertSheet(p.nombre);
    hoja.clearContents();
    hoja.getRange(1, 1, p.matriz.length, p.columnas).setValues(p.matriz);
    hoja.getRange(1, 1, 1, p.columnas).setFontWeight('bold').setBackground('#f0f0f0');
    hoja.setFrozenRows(1);
  });
  SpreadsheetApp.flush();
  return cantidades;
}

// Pestaña "Respaldo": último respaldo correcto, filas por tabla y último error.
// Si hay error, se conserva lo del último respaldo correcto y solo se actualiza el error.
function escribirResumen_(cantidades, error) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let hoja = ss.getSheetByName(HOJA_RESPALDO);
  if (!hoja) hoja = ss.insertSheet(HOJA_RESPALDO);

  if (cantidades) {
    const ahora = Utilities.formatDate(new Date(), ZONA_HORARIA, 'yyyy-MM-dd HH:mm:ss');
    const filas = [
      ['Último respaldo correcto', ahora],
      ['Último error', '(ninguno)'],
      ['', ''],
      ['Tabla', 'Filas']
    ];
    Object.keys(cantidades).forEach(function (n) { filas.push([n, cantidades[n]]); });
    hoja.clear();
    hoja.getRange(1, 1, filas.length, 2).setValues(filas);
    hoja.getRange(1, 1, 2, 1).setFontWeight('bold');
    hoja.getRange(4, 1, 1, 2).setFontWeight('bold').setBackground('#f0f0f0');
    hoja.setColumnWidth(1, 200);
    hoja.setColumnWidth(2, 360);
  } else {
    const ahora = Utilities.formatDate(new Date(), ZONA_HORARIA, 'yyyy-MM-dd HH:mm:ss');
    if (!hoja.getRange(1, 1).getValue()) {
      hoja.getRange(1, 1, 2, 2).setValues([['Último respaldo correcto', '(todavía ninguno)'], ['Último error', '']]);
      hoja.getRange(1, 1, 2, 1).setFontWeight('bold');
    }
    hoja.getRange(2, 1).setValue('Último error');
    hoja.getRange(2, 2).setValue(ahora + ' - ' + error);
  }
}


// ==========================================
// DISPARADOR DIARIO (se corre una sola vez)
// ==========================================

function instalarRespaldoDiario() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'respaldoNocturno') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('respaldoNocturno')
    .timeBased()
    .everyDays(1)
    .atHour(3)
    .create();
  Logger.log('Listo: respaldo diario instalado (entre las 3 y las 4 AM).');
}


// ==========================================
// WEB APP VIEJO: DESACTIVADO
// ==========================================

function respuestaDesactivada_() {
  return ContentService
    .createTextOutput(JSON.stringify({ ok: false, error: 'Esta versión de la app ya no se usa. Actualizá la app.' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) { return respuestaDesactivada_(); }
function doPost(e) { return respuestaDesactivada_(); }

// Pide de una vez todos los permisos que usa el respaldo (ejecutarla a mano una sola vez).
function autorizar() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  Logger.log('Permisos concedidos.');
}
```

## Orden del día del cambio (importante: respetar el orden)

### Parte A: pegar el script nuevo y republicar el web app (ANTES de la migración final)

Esto va primero porque, mientras el web app viejo siga publicado, el `doPost` viejo sigue escribiendo en la planilla: cualquier celular con la app vieja que cargue una venta la guardaría en la planilla y **esa venta no llegaría a Supabase** (y después el respaldo la pisaría). Al republicar, el `doPost` nuevo solo responde "ya no se usa" y no escribe nada, así que desde ese momento ningún celular viejo puede cargar ventas en la planilla y los datos de la planilla quedan congelados para la migración.

1. **Copia de seguridad de la planilla.** Abrí la planilla de Google Sheets, andá a **Archivo → Hacer una copia** y dale un nombre como "Quesos - respaldo antes del cambio".
2. **Copia del código viejo.** Entrá a [script.google.com](https://script.google.com) y abrí el proyecto **Quesos**. En el editor, seleccioná todo el código (Ctrl+A), copialo (Ctrl+C) y pegalo en un archivo de texto o en un documento. Guardalo en un lugar seguro.
3. **Pegar el código nuevo.** En el editor, seleccioná todo el código viejo (Ctrl+A), borralo y pegá el bloque de código de arriba (solo lo que está dentro del recuadro, sin las líneas con las comillas invertidas). Tocá el ícono de guardar (o Ctrl+S).
4. **Zona horaria.** Tocá la ruedita **Configuración del proyecto** (a la izquierda). Tildá **"Mostrar el archivo de manifiesto appsscript.json en el editor"**, volvé al editor, abrí `appsscript.json` y fijate que diga `"timeZone": "America/Montevideo"`. Si dice otra cosa, cambiala y guardá. (Esto hace que el respaldo corra a las 3 de la mañana de Uruguay.)
5. **Cargar el token.** El token está en el archivo local `.secretos/respaldo_token.txt` de la carpeta del proyecto. En **Configuración del proyecto** (la ruedita) bajá hasta **Propiedades del script → Agregar propiedad del script**: nombre `RESPALDO_TOKEN`, valor el token (sin comillas ni espacios) → **Guardar propiedades**. Así el token nunca queda escrito en el código. (Alternativa, solo si lo anterior no anda: pegarlo en `guardarToken()`, ejecutarla y volver a dejar `PEGAR_TOKEN_ACA`.)
6. **Republicar el web app como versión nueva.** Arriba a la derecha: **Implementar → Administrar implementaciones**. Antes de editar, comprobá que la implementación que vas a editar es la que tiene el **ID que empieza con `AKfycbyFQZz8`** (es el que usa la app vieja); si hay otras, no las toques. Después: **ícono del lápiz → Versión: "Versión nueva" → Implementar**. La URL del web app queda igual. Para comprobarlo, abrí la URL vieja del web app en el navegador: tiene que decir "Esta versión de la app ya no se usa. Actualizá la app."

**NO ejecutes todavía `respaldoNocturno` ni `instalarRespaldoDiario`.**

### Parte B: migración final de datos (la hace el técnico)

Con el web app ya republicado (la planilla ya no recibe escrituras), el técnico copia los datos definitivos de la planilla a Supabase y los verifica. Hasta que eso no esté terminado y verificado, no sigas con la Parte C.

### Parte C: recién ahora, el respaldo (DESPUÉS de verificar la migración final)

Esto va al final porque el respaldo **sobrescribe la planilla con lo que hay en Supabase**. Si se ejecutara antes de que la migración final esté cargada y verificada, la planilla quedaría con datos viejos o incompletos de Supabase y se perderían los datos reales que el técnico todavía tiene que migrar.

7. **Permisos.** El editor no siempre pide solo los permisos nuevos (sin ellos el respaldo falla con "No cuentas con el permiso para llamar a UrlFetchApp.fetch"). Por eso:
   - En **Configuración del proyecto** tildá "Mostrar el archivo de manifiesto appsscript.json" y agregale a `appsscript.json` la lista de permisos:
     ```json
     "oauthScopes": [
       "https://www.googleapis.com/auth/spreadsheets",
       "https://www.googleapis.com/auth/script.external_request",
       "https://www.googleapis.com/auth/script.send_mail",
       "https://www.googleapis.com/auth/script.scriptapp",
       "https://www.googleapis.com/auth/userinfo.email"
     ],
     ```
   - En el selector elegí **autorizar** y tocá **Ejecutar**: Google pide todos los permisos de una vez.
8. **Probar el respaldo a mano.** En el selector elegí **respaldoNocturno** y tocá **Ejecutar**. Si Google te pide permisos: tocá **Revisar permisos**, elegí tu cuenta, y si aparece "Google no verificó esta aplicación" tocá **Configuración avanzada → Ir a Quesos (no seguro) → Permitir**. Es tu propio script, es normal. Después de autorizar, puede que tengas que tocar **Ejecutar** otra vez.
9. **Instalar el respaldo diario.** Elegí **instalarRespaldoDiario** y tocá **Ejecutar** (una sola vez). Para comprobarlo, en el menú de la izquierda andá a **Activadores** (el relojito): tiene que aparecer uno de `respaldoNocturno`, basado en tiempo, todos los días.

## Cómo verificar que anda

- Abrí la planilla: tiene que haber una pestaña **Respaldo** con la fecha y hora del último respaldo correcto (hora de Uruguay), el "Último error" en "(ninguno)" y la cantidad de filas de cada tabla.
- Las pestañas (Productos, Pedidos, Ventas, Compras, etc.) tienen que tener los datos actuales, con los encabezados en negrita y fondo gris.
- Si en el navegador abrís la URL vieja del web app, tiene que decir "Esta versión de la app ya no se usa. Actualizá la app."
- Si el respaldo falla (por ejemplo, Supabase no responde), te llega un mail con el error y la planilla se queda con el último respaldo bueno. En la pestaña **Respaldo** aparece el error.
- Al día siguiente, fijate que la fecha de la pestaña **Respaldo** se haya actualizado (señal de que el disparador de las 3 AM funcionó).
