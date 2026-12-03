/**
 * Backend de cuestionarios — Google Apps Script vinculado a una Google Sheet.
 *
 * Cada formulario se guarda en una pestaña con su mismo id (p. ej. "musica_personalidad").
 * Acciones (POST con cuerpo JSON):
 *   submit  -> guarda una respuesta (público)
 *   login   -> usuario/contraseña -> token firmado (4 h)
 *   list    -> lista de formularios y nº de respuestas (requiere token)
 *   export  -> CSV de un formulario (requiere token)
 *
 * Configuración del administrador: abre la Sheet -> menú "Cuestionarios" -> "Configurar administrador".
 */

const PROPS = PropertiesService.getScriptProperties();
const FORM_ID_RE = /^[a-z0-9_-]{1,40}$/;
const FIELD_RE = /^[A-Za-z][A-Za-z0-9_]{0,59}$/;
const MAX_FIELDS = 300;
const MAX_VALUE_LEN = 2000;
const TOKEN_HOURS = 4;
const MAX_LOGIN_FAILS = 10;   // por ventana de 15 minutos

/* ---------------- Entrada HTTP ---------------- */

function doGet() {
  return json_({ ok: true, service: 'cuestionarios' });
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    switch (req.action) {
      case 'submit': out = submit_(req); break;
      case 'login':  out = login_(req); break;
      case 'list':   requireAuth_(req.token); out = list_(); break;
      case 'export': requireAuth_(req.token); out = exportCsv_(req.form, req.sep); break;
      default: throw new Error('Acción desconocida');
    }
    out.ok = true;
  } catch (err) {
    out = { ok: false, error: String((err && err.message) || err) };
  }
  return json_(out);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- Guardar respuestas ---------------- */

function submit_(req) {
  const formId = String(req.form || '');
  if (!FORM_ID_RE.test(formId)) throw new Error('Formulario no válido');

  const allowed = (PROPS.getProperty('ALLOWED_FORMS') || '')
    .split(',').map(function (s) { return s.trim(); }).filter(String);
  if (allowed.length && allowed.indexOf(formId) < 0) throw new Error('Formulario no habilitado');

  const answers = req.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) throw new Error('Respuestas no válidas');
  const keys = Object.keys(answers);
  if (!keys.length || keys.length > MAX_FIELDS) throw new Error('Número de campos no válido');
  keys.forEach(function (k) { if (!FIELD_RE.test(k)) throw new Error('Campo no válido: ' + k); });

  const meta = {
    _id: Utilities.getUuid(),
    _fecha: new Date().toISOString(),
    _duracion_seg: isFinite(Number(req.duration)) ? Math.round(Number(req.duration)) : '',
    _participante: String(req.pid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)
  };
  const row = {};
  Object.keys(meta).forEach(function (k) { row[k] = meta[k]; });
  keys.forEach(function (k) { row[k] = answers[k]; });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let sh = ss.getSheetByName(formId);
    if (!sh) {
      sh = ss.insertSheet(formId);
      sh.getRange(1, 1, 1, Object.keys(row).length).setValues([Object.keys(row)]);
      sh.setFrozenRows(1);
    }
    let header = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
    const missing = Object.keys(row).filter(function (k) { return header.indexOf(k) < 0; });
    if (missing.length) {
      sh.getRange(1, header.length + 1, 1, missing.length).setValues([missing]);
      header = header.concat(missing);
    }
    const values = header.map(function (h) { return row.hasOwnProperty(h) ? cell_(row[h]) : ''; });
    sh.getRange(sh.getLastRow() + 1, 1, 1, values.length).setValues([values]);
  } finally {
    lock.releaseLock();
  }
  return { id: meta._id };
}

/** Normaliza un valor para la celda y neutraliza fórmulas (=, +, -, @). */
function cell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Array.isArray(v)) v = v.join('|');
  let s = String(v).slice(0, MAX_VALUE_LEN).replace(/[\r\n\t]+/g, ' ');
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

/* ---------------- Autenticación ---------------- */

function login_(req) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('login_fails') || 0);
  if (fails >= MAX_LOGIN_FAILS) throw new Error('Demasiados intentos fallidos. Espera 15 minutos.');

  const u = PROPS.getProperty('ADMIN_USER');
  const salt = PROPS.getProperty('ADMIN_SALT');
  const hash = PROPS.getProperty('ADMIN_HASH');
  if (!u || !salt || !hash || !PROPS.getProperty('TOKEN_SECRET')) {
    throw new Error('Administrador no configurado (menú Cuestionarios → Configurar administrador).');
  }
  const okUser = safeEq_(String(req.user || ''), u);
  const okPass = safeEq_(sha256_(salt + String(req.pass || '')), hash);
  if (!(okUser && okPass)) {
    cache.put('login_fails', String(fails + 1), 900);
    Utilities.sleep(700);
    throw new Error('Usuario o contraseña incorrectos');
  }
  const exp = Date.now() + TOKEN_HOURS * 3600 * 1000;
  const payload = u + '|' + exp;
  return { token: payload + '|' + hmac_(payload), expires: exp, user: u };
}

function requireAuth_(token) {
  const parts = String(token || '').split('|');
  if (parts.length !== 3) throw new Error('No autorizado');
  const payload = parts[0] + '|' + parts[1];
  if (!safeEq_(hmac_(payload), parts[2])) throw new Error('No autorizado');
  if (parts[0] !== PROPS.getProperty('ADMIN_USER')) throw new Error('No autorizado');
  if (Number(parts[1]) < Date.now()) throw new Error('Sesión caducada');
}

function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function hmac_(s) {
  return Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(s, PROPS.getProperty('TOKEN_SECRET')));
}

function safeEq_(a, b) {
  a = String(a); b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/* ---------------- Administración ---------------- */

function list_() {
  const forms = SpreadsheetApp.getActiveSpreadsheet().getSheets()
    .filter(function (sh) { return FORM_ID_RE.test(sh.getName()); })
    .map(function (sh) {
      const rows = responseRows_(sh);
      let last = '';
      if (rows.data.length) {
        const col = rows.header.indexOf('_fecha');
        if (col >= 0) {
          const v = rows.data[rows.data.length - 1][col];
          last = v instanceof Date ? v.toISOString() : String(v);
        }
      }
      return { id: sh.getName(), responses: rows.data.length, last: last };
    });
  return { forms: forms };
}

/**
 * Cabecera + filas que son respuestas reales (con _id).
 * Ignora filas vacías o con restos (espacios, formato, fórmulas) que
 * Google Sheets cuenta en getLastRow().
 */
function responseRows_(sh) {
  const values = sh.getDataRange().getValues();
  const header = (values[0] || []).map(String);
  const idCol = header.indexOf('_id');
  const data = values.slice(1).filter(function (r) {
    if (idCol >= 0) return String(r[idCol]).trim() !== '';
    return r.some(function (v) { return String(v).trim() !== ''; });
  });
  return { header: header, data: data };
}

function exportCsv_(formId, sep) {
  formId = String(formId || '');
  if (!FORM_ID_RE.test(formId)) throw new Error('Formulario no válido');
  sep = sep === ';' ? ';' : ',';
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(formId);
  if (!sh) throw new Error('No hay respuestas para ese formulario');
  const rows = responseRows_(sh);
  const data = [rows.header].concat(rows.data);
  const csv = data.map(function (r) {
    return r.map(function (v) { return csvField_(v, sep); }).join(sep);
  }).join('\r\n');
  const stamp = Utilities.formatDate(new Date(), 'Europe/Madrid', 'yyyyMMdd-HHmm');
  return { csv: csv, filename: formId + '_' + stamp + '.csv', rows: Math.max(0, data.length - 1) };
}

function csvField_(v, sep) {
  if (v instanceof Date) v = v.toISOString();
  else if (typeof v === 'number') v = String(v);
  else {
    v = String(v);
    if (/^[=+\-@]/.test(v)) v = "'" + v;   // evita inyección de fórmulas al abrir en Excel
  }
  if (v.indexOf(sep) >= 0 || v.indexOf('"') >= 0 || /[\r\n]/.test(v)) v = '"' + v.replace(/"/g, '""') + '"';
  return v;
}

/* ---------------- Menú en la Sheet (configuración) ---------------- */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Cuestionarios')
    .addItem('Configurar administrador', 'setupAdmin')
    .addItem('Limitar formularios permitidos', 'setupAllowedForms')
    .addItem('Cerrar todas las sesiones', 'rotateTokenSecret')
    .addToUi();
}

function setupAdmin() {
  const ui = SpreadsheetApp.getUi();
  const u = ui.prompt('Usuario administrador', 'Nombre de usuario (letras, números, _ . -):', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  const user = u.getResponseText().trim();
  if (!/^[A-Za-z0-9_.-]{3,40}$/.test(user)) { ui.alert('Usuario no válido.'); return; }
  const p = ui.prompt('Contraseña', 'Mínimo 10 caracteres:', ui.ButtonSet.OK_CANCEL);
  if (p.getSelectedButton() !== ui.Button.OK) return;
  const pass = p.getResponseText();
  if (pass.length < 10) { ui.alert('La contraseña debe tener al menos 10 caracteres.'); return; }
  const salt = Utilities.getUuid();
  PROPS.setProperties({
    ADMIN_USER: user,
    ADMIN_SALT: salt,
    ADMIN_HASH: sha256_(salt + pass),
    TOKEN_SECRET: Utilities.getUuid() + Utilities.getUuid()
  });
  ui.alert('Administrador configurado. Las sesiones anteriores se han cerrado.');
}

function setupAllowedForms() {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt('Formularios permitidos',
    'Ids separados por comas (vacío = cualquiera). Actual: ' + (PROPS.getProperty('ALLOWED_FORMS') || '(todos)'),
    ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  PROPS.setProperty('ALLOWED_FORMS', r.getResponseText().trim());
  ui.alert('Guardado.');
}

function rotateTokenSecret() {
  PROPS.setProperty('TOKEN_SECRET', Utilities.getUuid() + Utilities.getUuid());
  SpreadsheetApp.getUi().alert('Todas las sesiones de administración se han cerrado.');
}
