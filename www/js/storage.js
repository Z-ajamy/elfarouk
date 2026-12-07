// Elfarouk Egypt v4 — Hardened Independent Storage Engine (Verified IO, Retry Queue, Tombstones & HMAC-SHA256 Backups)

const CURRENT_SCHEMA_VERSION = 6;
const THEME_KEY = 'elfarouk_theme';
const EXT_ROOT = 'ElfaroukEgypt';
const APP_DB_NAME = 'elfarouk_prod_db_v4';
const LEGACY_DB_NAME = 'elfarouk_prod_db_v3';
const TABLES = ['nodes', 'materialGroups', 'pricingNodes', 'clientStatuses', 'clients', 'portfolio', 'marketingLeads', 'failureReasons', 'calendarReminders', 'tombstones'];
const _MAX_TOMBSTONES = 5000;
const _RETRY_DELAYS_MS = [1500, 4000, 10000, 25000];
const _BACKUP_HMAC_DOMAIN = 'ElfaroukEgypt::ProdIntegrity::v4::9f2a8c';

let appData = null;
let _coreDbPromise = null;
let _saveTimer = null;
let _retryTimer = null;
let _retryAttempt = 0;
let _flushQueue = Promise.resolve();
const _dirtyTables = new Set();
const _pendingFailedRecords = new Map(); // key: `${table}::${id}` -> { table, id, op: 'put'|'del', row }
let _lastHeaderBadgeState = '';
let _storageHealth = {
  state: 'ok', // 'ok' | 'retrying' | 'error' | 'permission_needed'
  lastErrorCode: '',
  lastErrorMsg: '',
  pendingCount: 0,
  lastVerifiedAtMs: 0
};
let _storageStatus = {
  isNative: false,
  activeMode: 'web',
  externalPath: 'IndexedDB محلي',
  hasAllFilesAccess: false,
  hasSafTree: false,
  hasExternalData: false,
  permissionPending: false,
  readOnlyConflictHandled: true
};

const _rowHashes = {};
TABLES.forEach(t => { _rowHashes[t] = new Map(); });

const _streamUrlCache = new Map();
const _objectUrlCache = new Map();
let _webDirHandle = null;

function getNativePlugin() {
  return getCapPlugin('ElfaroukNative');
}

/* ==================== PURE SHA-256 FALLBACK + WEB CRYPTO HMAC-SHA256 ==================== */
function _utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(String(str || ''));
  const s = unescape(encodeURIComponent(String(str || '')));
  const arr = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i);
  return arr;
}

function _bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function _sha256Pure(msgBytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const l = msgBytes.length;
  const bitLen = l * 8;
  const padLen = ((l + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(padLen);
  padded.set(msgBytes);
  padded[l] = 0x80;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  padded[padLen - 8] = (hi >>> 24) & 0xff;
  padded[padLen - 7] = (hi >>> 16) & 0xff;
  padded[padLen - 6] = (hi >>> 8) & 0xff;
  padded[padLen - 5] = hi & 0xff;
  padded[padLen - 4] = (lo >>> 24) & 0xff;
  padded[padLen - 3] = (lo >>> 16) & 0xff;
  padded[padLen - 2] = (lo >>> 8) & 0xff;
  padded[padLen - 1] = lo & 0xff;

  const w = new Int32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = (padded[off + i * 4] << 24) | (padded[off + i * 4 + 1] << 16) | (padded[off + i * 4 + 2] << 8) | padded[off + i * 4 + 3];
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ ((~e) & g);
      const t1 = (h + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    out[i * 4] = (H[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff;
    out[i * 4 + 3] = H[i] & 0xff;
  }
  return out;
}

function _hmacSha256Pure(keyBytes, msgBytes) {
  const k = keyBytes.length > 64 ? _sha256Pure(keyBytes) : keyBytes;
  const ipad = new Uint8Array(64 + msgBytes.length);
  const opad = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    const kb = i < k.length ? k[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }
  ipad.set(msgBytes, 64);
  const inner = _sha256Pure(ipad);
  opad.set(inner, 64);
  return _sha256Pure(opad);
}

async function computePayloadIntegrity(canonicalPayloadStr) {
  const dataBytes = _utf8Bytes(canonicalPayloadStr);
  const keyBytes = _utf8Bytes(_BACKUP_HMAC_DOMAIN);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const digestBuf = await crypto.subtle.digest('SHA-256', dataBytes);
      const hmacKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sigBuf = await crypto.subtle.sign('HMAC', hmacKey, dataBytes);
      return {
        alg: 'HMAC-SHA256',
        payloadSha256: _bytesToHex(new Uint8Array(digestBuf)),
        hmac: _bytesToHex(new Uint8Array(sigBuf))
      };
    } catch (e) {
      handleAppError('cryptoSubtleSign', e);
    }
  }
  return {
    alg: 'HMAC-SHA256',
    payloadSha256: _bytesToHex(_sha256Pure(dataBytes)),
    hmac: _bytesToHex(_hmacSha256Pure(keyBytes, dataBytes))
  };
}

function constantTimeEqualHex(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  if (!sa || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  return diff === 0;
}

function sanitizeJsonDeep(val, depth = 0) {
  if (depth > 32) throw createTypedError('INTEGRITY_INVALID', 'JSON depth exceeded safety limit');
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map(x => sanitizeJsonDeep(x, depth + 1));
  }
  const clean = {};
  const keys = Object.keys(val);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    clean[k] = sanitizeJsonDeep(val[k], depth + 1);
  }
  return clean;
}

function validateBackupPayloadSchema(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, reason: 'بنية البيانات ليست كائناً صالحاً' };
  }
  const hasKnownTable = ['nodes', 'clients', 'materialGroups', 'portfolio', 'pricingNodes', 'marketingLeads'].some(k => Array.isArray(payload[k]));
  if (!hasKnownTable) {
    return { valid: false, reason: 'الملف لا يحتوي على جداول بيانات الفاروق إيجيبت' };
  }
  for (const t of TABLES) {
    if (payload[t] !== undefined && !Array.isArray(payload[t])) {
      return { valid: false, reason: `تنسيق الجدول (${t}) غير صالح` };
    }
  }
  return { valid: true };
}

async function verifyAndUnwrapBackupText(rawText) {
  const rawParsed = JSON.parse(String(rawText || ''));
  const parsed = sanitizeJsonDeep(rawParsed);
  if (!parsed || typeof parsed !== 'object') {
    throw createTypedError('INTEGRITY_INVALID', 'Empty or malformed JSON backup');
  }

  // Signed Envelope Format (v2+)
  if (parsed.format === 'signed-backup-v2' || (parsed.integrity && parsed.payload)) {
    if (!parsed.integrity || !parsed.payload || typeof parsed.integrity.hmac !== 'string') {
      throw createTypedError('INTEGRITY_INVALID', 'Missing cryptographic backup signature');
    }
    const canonicalStr = JSON.stringify(parsed.payload);
    const expected = await computePayloadIntegrity(canonicalStr);
    const hashOk = constantTimeEqualHex(parsed.integrity.payloadSha256, expected.payloadSha256);
    const sigOk = constantTimeEqualHex(parsed.integrity.hmac, expected.hmac);
    if (!hashOk || !sigOk) {
      throw createTypedError('INTEGRITY_INVALID', 'HMAC signature mismatch — file tampered or corrupted', 'تحذير أمني: ملف النسخة تم تعديله يدوياً أو تلف — تم رفض الاستيراد');
    }
    const sc = validateBackupPayloadSchema(parsed.payload);
    if (!sc.valid) throw createTypedError('INTEGRITY_INVALID', sc.reason, sc.reason);
    return { signed: true, verified: true, payload: parsed.payload, meta: parsed };
  }

  // Unsigned external JSON -> strict schema check + flag explicitly as unsigned!
  if (parsed.app !== 'ElfaroukEgypt') {
    throw createTypedError('INTEGRITY_INVALID', 'Foreign untrusted JSON rejected', 'ملف مرفوض أمنياً: لا يحمل هوية وتوقيع تطبيق الفاروق إيجيبت');
  }
  const sc = validateBackupPayloadSchema(parsed);
  if (!sc.valid) throw createTypedError('INTEGRITY_INVALID', sc.reason, sc.reason);
  return { signed: false, verified: false, payload: parsed, meta: parsed };
}

/* ==================== INDEXEDDB CORE ==================== */
function openCoreDB() {
  if (_coreDbPromise) return _coreDbPromise;
  _coreDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(APP_DB_NAME, 2);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      TABLES.forEach(t => {
        if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
      });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('videoChunks')) db.createObjectStore('videoChunks');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      _coreDbPromise = null;
      reject(req.error);
    };
  });
  return _coreDbPromise;
}

async function idbGetAll(table) {
  try {
    const db = await openCoreDB();
    return await new Promise((res, rej) => {
      const tx = db.transaction(table, 'readonly');
      const req = tx.objectStore(table).getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => rej(req.error || new Error('idbGetAll error'));
    });
  } catch (e) {
    handleAppError(`idbGetAll:${table}`, e);
    return [];
  }
}

async function idbPutRow(table, row) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).put(row);
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        handleAppError(`idbPutRow:${table}`, ev?.target?.error || new Error('idbPutRow failed'));
        res(false);
      };
    });
  } catch (e) {
    handleAppError(`idbPutRow:${table}`, e);
    return false;
  }
}

async function idbDeleteRow(table, id) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).delete(id);
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        handleAppError(`idbDeleteRow:${table}`, ev?.target?.error || new Error('idbDeleteRow failed'));
        res(false);
      };
    });
  } catch (e) {
    handleAppError(`idbDeleteRow:${table}`, e);
    return false;
  }
}

async function idbGetMeta(key) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get(key);
      req.onsuccess = () => res(req.result ? req.result.value : null);
      req.onerror = (ev) => { handleAppError(`idbGetMeta:${key}`, ev?.target?.error); res(null); };
    });
  } catch (e) {
    handleAppError(`idbGetMeta:${key}`, e);
    return null;
  }
}

async function idbSetMeta(key, value) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key, value });
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => { handleAppError(`idbSetMeta:${key}`, ev?.target?.error); res(false); };
    });
  } catch (e) {
    handleAppError(`idbSetMeta:${key}`, e);
    return false;
  }
}

async function idbReplaceTableRows(table, rows) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      const store = tx.objectStore(table);
      store.clear();
      for (let i = 0; i < (rows || []).length; i++) {
        const row = rows[i];
        if (row && row.id) store.put(row);
      }
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        handleAppError(`idbReplaceTableRows:${table}`, ev?.target?.error || new Error('idbReplaceTableRows failed'));
        res(false);
      };
    });
  } catch (e) {
    handleAppError(`idbReplaceTableRows:${table}`, e);
    return false;
  }
}

async function idbPutBatch(table, rows) {
  if (!rows || !rows.length) return true;
  if (rows.length === 1) return idbPutRow(table, rows[0]);
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      const store = tx.objectStore(table);
      for (let i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i].id) store.put(rows[i]);
      }
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        handleAppError(`idbPutBatch:${table}`, ev?.target?.error || new Error('idbPutBatch failed'));
        res(false);
      };
    });
  } catch (e) {
    handleAppError(`idbPutBatch:${table}`, e);
    return false;
  }
}

async function saveBlobToIDB(key, blob) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put(blob, key);
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        const err = ev && ev.target ? ev.target.error : new Error('IDB blob save failed');
        handleAppError('saveBlobToIDB', err, { notifyUser: true });
        res(false);
      };
    });
  } catch (e) {
    handleAppError('saveBlobToIDB', e, { notifyUser: true });
    return false;
  }
}

async function getBlobFromIDB(key) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('blobs', 'readonly');
      const req = tx.objectStore('blobs').get(key);
      req.onsuccess = () => res(req.result || null);
      req.onerror = (ev) => { handleAppError('getBlobFromIDB', ev?.target?.error); res(null); };
    });
  } catch (e) {
    handleAppError('getBlobFromIDB', e);
    return null;
  }
}

async function deleteBlobFromIDB(key) {
  if (!key) return true;
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').delete(key);
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => { handleAppError('deleteBlobFromIDB', ev?.target?.error); res(false); };
    });
  } catch (e) {
    handleAppError('deleteBlobFromIDB', e);
    return false;
  }
}

/* ==================== IDB STREAMING VIDEO CHUNK STORE (ZERO-RAM OOM) ==================== */
async function idbPutVideoChunk(uploadId, seqIdx, chunkBlob) {
  const db = await openCoreDB();
  return await new Promise((res, rej) => {
    const tx = db.transaction('videoChunks', 'readwrite');
    tx.objectStore('videoChunks').put(chunkBlob, `${uploadId}::${String(seqIdx).padStart(6, '0')}`);
    tx.oncomplete = () => res(true);
    tx.onerror = (ev) => rej(ev?.target?.error || new Error('STORAGE_FULL: video chunk failed'));
  });
}

async function idbAssembleAndDeleteVideoChunks(uploadId, chunkCount, mimeType) {
  const db = await openCoreDB();
  const parts = [];
  for (let i = 0; i < chunkCount; i++) {
    const key = `${uploadId}::${String(i).padStart(6, '0')}`;
    const part = await new Promise((res) => {
      const tx = db.transaction('videoChunks', 'readonly');
      const req = tx.objectStore('videoChunks').get(key);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
    if (part) parts.push(part);
  }
  await idbPurgeVideoChunks(uploadId, chunkCount);
  return new Blob(parts, { type: mimeType || 'video/webm' });
}

async function idbPurgeVideoChunks(uploadId, maxIdx = 2000) {
  try {
    const db = await openCoreDB();
    await new Promise((res) => {
      const tx = db.transaction('videoChunks', 'readwrite');
      const st = tx.objectStore('videoChunks');
      for (let i = 0; i <= maxIdx; i++) {
        st.delete(`${uploadId}::${String(i).padStart(6, '0')}`);
      }
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) {
    handleAppError('idbPurgeVideoChunks', e);
  }
}

async function readLegacyV3IDBIfAny() {
  try {
    if (!indexedDB.databases) return null;
    const list = await indexedDB.databases();
    if (!list.some(d => d.name === LEGACY_DB_NAME)) return null;
    const db = await new Promise((res, rej) => {
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onupgradeneeded = (e) => {
        if (e.oldVersion === 0) { try { e.target.transaction.abort(); } catch (err) { handleAppError('v3Abort', err); } }
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
    const out = {};
    let hasAny = false;
    for (const t of TABLES) {
      if (!db.objectStoreNames.contains(t)) { out[t] = []; continue; }
      const rows = await new Promise((res) => {
        const tx = db.transaction(t, 'readonly');
        const req = tx.objectStore(t).getAll();
        req.onsuccess = () => res(req.result || []);
        req.onerror = () => res([]);
      });
      out[t] = rows;
      if (rows.length > 0) hasAny = true;
    }
    db.close();
    return hasAny ? out : null;
  } catch (e) {
    handleAppError('readLegacyV3IDBIfAny', e);
    return null;
  }
}

/* ==================== WEB FILE SYSTEM ACCESS API ==================== */
async function ensureWebDirPermission(handle, writable = false) {
  if (!handle) return false;
  try {
    const opts = { mode: writable ? 'readwrite' : 'read' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    if ((await handle.requestPermission(opts)) === 'granted') return true;
  } catch (e) {
    handleAppError('ensureWebDirPermission', e);
  }
  return false;
}

async function getWebSubDir(rootHandle, parts, create = false) {
  let cur = rootHandle;
  for (const part of parts) {
    if (!part) continue;
    cur = await cur.getDirectoryHandle(part, { create });
  }
  return cur;
}

async function webFsReadText(rootHandle, relPath) {
  try {
    const parts = relPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await getWebSubDir(rootHandle, parts, false);
    const fh = await dir.getFileHandle(fileName, { create: false });
    const file = await fh.getFile();
    return await file.text();
  } catch (e) {
    if (e && e.name !== 'NotFoundError') handleAppError(`webFsReadText:${relPath}`, e);
    return null;
  }
}

async function webFsWriteText(rootHandle, relPath, text) {
  try {
    const parts = relPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await getWebSubDir(rootHandle, parts, true);
    const fh = await dir.getFileHandle(fileName, { create: true });
    const wr = await fh.createWritable();
    await wr.write(text);
    await wr.close();
    const verifyFile = await fh.getFile();
    const expectedLen = _utf8Bytes(text).length;
    if (verifyFile.size !== expectedLen) {
      throw createTypedError('IO_VERIFICATION_FAILED', `WebFS text size mismatch (${verifyFile.size} vs ${expectedLen})`);
    }
    return { ok: true, verified: true, bytesWritten: verifyFile.size };
  } catch (e) {
    const info = handleAppError(`webFsWriteText:${relPath}`, e);
    return { ok: false, verified: false, errorCode: info.code, message: info.message };
  }
}

async function webFsWriteBlob(rootHandle, relPath, blob) {
  try {
    const parts = relPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await getWebSubDir(rootHandle, parts, true);
    const fh = await dir.getFileHandle(fileName, { create: true });
    const wr = await fh.createWritable();
    await wr.write(blob);
    await wr.close();
    const verifyFile = await fh.getFile();
    if (blob && blob.size > 0 && verifyFile.size !== blob.size) {
      throw createTypedError('IO_VERIFICATION_FAILED', `WebFS blob size mismatch (${verifyFile.size} vs ${blob.size})`);
    }
    return { ok: true, verified: true, bytesWritten: verifyFile.size };
  } catch (e) {
    const info = handleAppError(`webFsWriteBlob:${relPath}`, e);
    return { ok: false, verified: false, errorCode: info.code, message: info.message };
  }
}

async function webFsDeleteFile(rootHandle, relPath) {
  try {
    const parts = relPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await getWebSubDir(rootHandle, parts, false);
    await dir.removeEntry(fileName);
    return true;
  } catch (e) {
    if (e && e.name !== 'NotFoundError') handleAppError(`webFsDeleteFile:${relPath}`, e);
    return !!(e && e.name === 'NotFoundError');
  }
}

async function webFsScanAll(rootHandle) {
  const out = { foundAny: false, metaJson: '', legacyDbJson: '', tables: {} };
  TABLES.forEach(t => { out.tables[t] = []; });
  try {
    const metaStr = await webFsReadText(rootHandle, 'meta.json');
    if (metaStr) { out.metaJson = metaStr; out.foundAny = true; }

    for (const t of TABLES) {
      try {
        const tDir = await getWebSubDir(rootHandle, ['records', t], false);
        for await (const [name, handle] of tDir.entries()) {
          if (handle.kind === 'file' && name.endsWith('.json')) {
            try {
              const file = await handle.getFile();
              const txt = await file.text();
              if (txt && txt.trim()) {
                out.tables[t].push(sanitizeJsonDeep(JSON.parse(txt)));
                out.foundAny = true;
              }
            } catch (e) { handleAppError(`webFsScanAll:${t}/${name}`, e); }
          }
        }
      } catch (e) {
        if (e && e.name !== 'NotFoundError') handleAppError(`webFsScanAll:dir:${t}`, e);
      }
    }

    if (!out.foundAny) {
      const leg = await webFsReadText(rootHandle, 'db.json');
      if (leg) { out.legacyDbJson = leg; out.foundAny = true; }
    }
  } catch (e) {
    handleAppError('webFsScanAll', e);
  }
  return out;
}

/* ==================== VERIFIED EXTERNAL RECORD & TOMBSTONE ENGINE ==================== */
function recordDeletionTombstone(entityType, entityId) {
  if (!appData || !entityId) return null;
  if (!Array.isArray(appData.tombstones)) appData.tombstones = [];
  const key = `${entityType}::${entityId}`;
  const stamp = nextHlcStamp();
  const entry = {
    id: key,
    entityType: String(entityType),
    entityId: String(entityId),
    deletedAt: stamp.hlcMs,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    deletedAtUtc: stamp.utcIso
  };
  const idx = appData.tombstones.findIndex(x => x && x.id === key);
  if (idx !== -1) appData.tombstones[idx] = entry;
  else appData.tombstones.unshift(entry);
  if (appData.tombstones.length > _MAX_TOMBSTONES) {
    appData.tombstones.sort((a, b) => (b.hlcMs || 0) - (a.hlcMs || 0));
    appData.tombstones.length = _MAX_TOMBSTONES;
  }
  _dirtyTables.add('tombstones');
  return entry;
}

function buildTombstoneMap(tombstonesList) {
  const map = new Map();
  (tombstonesList || []).forEach(tb => {
    if (!tb || !tb.id) return;
    const prev = map.get(tb.id);
    if (!prev || compareHlcRecords(tb, prev) > 0) map.set(tb.id, tb);
  });
  return map;
}

function isEntityDeletedByTombstone(tombstoneMap, entityType, item) {
  if (!item || !item.id || !tombstoneMap || !tombstoneMap.size) return false;
  const tb = tombstoneMap.get(`${entityType}::${item.id}`) || tombstoneMap.get(`any::${item.id}`);
  if (!tb) return false;
  const tbMs = Number(tb.hlcMs || tb.deletedAt || 0);
  const itemMs = Number(item.hlcMs || item.updatedAt || item.createdAt || 0);
  return tbMs >= itemMs;
}

async function writeRecordToExternal(table, row) {
  if (!row || !row.id) return { ok: false, errorCode: 'INVALID_ROW' };
  const relPath = `records/${table}/${row.id}.json`;
  const payload = JSON.stringify(row);
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try {
      const res = await native.writeExternalText({ relPath, data: payload });
      if (res && res.ok && res.verified !== false) {
        return { ok: true, verified: true, bytesWritten: res.bytesWritten || payload.length };
      }
      return { ok: false, errorCode: (res && res.errorCode) || 'IO_VERIFICATION_FAILED', message: 'External write unverified' };
    } catch (e) {
      const info = handleAppError(`writeRecord:${table}/${row.id}`, e);
      return { ok: false, errorCode: info.code, message: info.message };
    }
  }
  if (_webDirHandle) {
    return await webFsWriteText(_webDirHandle, relPath, payload);
  }
  return { ok: false, errorCode: 'NO_EXTERNAL_TARGET' };
}

async function deleteRecordFromExternal(table, id) {
  if (!id) return { ok: false, errorCode: 'INVALID_ID' };
  const relPath = `records/${table}/${id}.json`;
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try {
      const res = await native.deleteExternalFile({ relPath });
      return { ok: !!(res && res.ok) };
    } catch (e) {
      const info = handleAppError(`deleteRecord:${table}/${id}`, e);
      return { ok: false, errorCode: info.code, message: info.message };
    }
  }
  if (_webDirHandle) {
    const ok = await webFsDeleteFile(_webDirHandle, relPath);
    return { ok };
  }
  return { ok: false, errorCode: 'NO_EXTERNAL_TARGET' };
}

/* ==================== APP SETTINGS PERSISTENCE ==================== */
function collectAppSettingsForBackup() {
  let officeWaPhone = '';
  let theme = 'light';
  let musicLinks = [];
  let strictFollowUpEnabled = true;
  let strictFollowUpTime = '12:00';
  try { officeWaPhone = localStorage.getItem('elfarouk_office_wa') || ''; } catch (e) { handleAppError('settings:wa', e); }
  try { theme = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) { handleAppError('settings:theme', e); }
  try {
    const sf = localStorage.getItem('elfarouk_strict_followup');
    if (sf === '0' || sf === 'false') strictFollowUpEnabled = false;
    const sft = localStorage.getItem('elfarouk_strict_followup_time');
    if (sft && /^\d{1,2}:\d{2}$/.test(sft)) strictFollowUpTime = sft;
  } catch (e) { handleAppError('settings:strictFollowUp', e); }
  try {
    const rawMusic = localStorage.getItem('elfarouk_music_links');
    if (rawMusic) {
      const arr = JSON.parse(rawMusic);
      if (Array.isArray(arr)) {
        musicLinks = arr.filter(x => x && x.url && safeExternalUrl(x.url)).map(x => ({
          id: x.id || uid('mus'),
          icon: typeof resolveIconName === 'function' ? resolveIconName(x.icon || x.emoji, 'headphones') : (x.icon || 'headphones'),
          label: x.label || '',
          url: safeExternalUrl(x.url)
        }));
      }
    }
  } catch (e) { handleAppError('settings:musicLinks', e); }
  return { officeWaPhone, theme, musicLinks, strictFollowUpEnabled, strictFollowUpTime };
}

function applyImportedSettings(settingsObj, overwriteExisting = false) {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  if (settingsObj.officeWaPhone) {
    try {
      const cur = localStorage.getItem('elfarouk_office_wa') || '';
      if (overwriteExisting || !cur) {
        const cleanWa = String(settingsObj.officeWaPhone).trim();
        localStorage.setItem('elfarouk_office_wa', cleanWa);
        idbSetMeta('officeWaPhone', cleanWa).catch((err) => handleAppError('idbSetMeta:wa', err));
      }
    } catch (e) { handleAppError('applySettings:wa', e); }
  }
  if (settingsObj.theme === 'dark' || settingsObj.theme === 'light') {
    try {
      const curTheme = localStorage.getItem(THEME_KEY);
      if (overwriteExisting || !curTheme) {
        localStorage.setItem(THEME_KEY, settingsObj.theme);
        const isDark = settingsObj.theme === 'dark';
        document.documentElement.classList.toggle('dark', isDark);
        if (typeof updateThemeIcon === 'function') updateThemeIcon(isDark);
      }
    } catch (e) { handleAppError('applySettings:theme', e); }
  }
  if (typeof settingsObj.strictFollowUpEnabled === 'boolean') {
    try {
      const curSf = localStorage.getItem('elfarouk_strict_followup');
      if (overwriteExisting || curSf === null) {
        localStorage.setItem('elfarouk_strict_followup', settingsObj.strictFollowUpEnabled ? 'true' : 'false');
      }
    } catch (e) { handleAppError('applySettings:strictFollowUp', e); }
  }
  if (typeof settingsObj.strictFollowUpTime === 'string' && /^\d{1,2}:\d{2}$/.test(settingsObj.strictFollowUpTime)) {
    try {
      const curTime = localStorage.getItem('elfarouk_strict_followup_time');
      if (overwriteExisting || !curTime) {
        localStorage.setItem('elfarouk_strict_followup_time', settingsObj.strictFollowUpTime);
      }
    } catch (e) { handleAppError('applySettings:strictFollowUpTime', e); }
  }
  if (Array.isArray(settingsObj.musicLinks) && settingsObj.musicLinks.length) {
    try {
      const sanitizedIncoming = settingsObj.musicLinks
        .filter(x => x && x.url && safeExternalUrl(x.url))
        .map(x => ({
          id: x.id || uid('mus'),
          icon: typeof resolveIconName === 'function' ? resolveIconName(x.icon || x.emoji, 'headphones') : 'headphones',
          label: x.label || '',
          url: safeExternalUrl(x.url)
        }));
      const rawCur = localStorage.getItem('elfarouk_music_links');
      const curArr = rawCur ? JSON.parse(rawCur) : [];
      if (overwriteExisting || !Array.isArray(curArr) || !curArr.length) {
        localStorage.setItem('elfarouk_music_links', JSON.stringify(sanitizedIncoming));
      } else {
        const seen = new Set(curArr.map(x => x && x.url).filter(Boolean));
        const merged = [...curArr];
        sanitizedIncoming.forEach(x => {
          if (x && x.url && !seen.has(x.url)) {
            seen.add(x.url);
            merged.push(x);
          }
        });
        localStorage.setItem('elfarouk_music_links', JSON.stringify(merged));
      }
      if (typeof renderMusicFabMenu === 'function') renderMusicFabMenu();
    } catch (e) { handleAppError('applySettings:music', e); }
  }
}

async function writeExternalMetaMarker() {
  const stamp = nextHlcStamp();
  const meta = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appId: 'com.elfaroukegypt.app',
    initialized: true,
    updatedAt: stamp.hlcMs,
    updatedAtUtc: stamp.utcIso,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    settings: collectAppSettingsForBackup()
  };
  const data = JSON.stringify(meta, null, 2);
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try {
      const res = await native.writeExternalText({ relPath: 'meta.json', data });
      return !!(res && res.ok);
    } catch (e) {
      handleAppError('writeExternalMetaMarker:native', e);
      return false;
    }
  } else if (_webDirHandle) {
    const res = await webFsWriteText(_webDirHandle, 'meta.json', data);
    return !!(res && res.ok);
  }
  return true;
}

/* ==================== ROW HASHING, RETRY QUEUE & VERIFIED INCREMENTAL COMMITS ==================== */
function snapshotRowHashes() {
  TABLES.forEach(t => {
    const m = new Map();
    (appData[t] || []).forEach(row => {
      if (row && row.id) m.set(row.id, JSON.stringify(row));
    });
    _rowHashes[t] = m;
  });
}

async function persistRetryQueueToMeta() {
  const items = Array.from(_pendingFailedRecords.values());
  _storageHealth.pendingCount = items.length;
  await idbSetMeta('retryWriteQueue', items);
}

async function restoreRetryQueueFromMeta() {
  const items = await idbGetMeta('retryWriteQueue');
  _pendingFailedRecords.clear();
  if (Array.isArray(items)) {
    items.forEach(it => {
      if (it && it.table && it.id) _pendingFailedRecords.set(`${it.table}::${it.id}`, it);
    });
  }
  _storageHealth.pendingCount = _pendingFailedRecords.size;
}

function scheduleRetryStorageFlush() {
  if (_retryTimer) return;
  const delay = _RETRY_DELAYS_MS[Math.min(_retryAttempt, _RETRY_DELAYS_MS.length - 1)];
  _retryAttempt++;
  _retryTimer = setTimeout(async () => {
    _retryTimer = null;
    await retryPendingStorageWrites(true);
  }, delay);
}

async function retryPendingStorageWrites(silent = false) {
  if (!_pendingFailedRecords.size && !_dirtyTables.size) return { ok: true, flushed: 0 };
  if (!silent && typeof showToast === 'function') showToast('جاري إعادة محاولة مزامنة الملفات المعلقة...');
  return await flushDirtyRows({ markUserEdited: true, useDirtySet: false });
}

async function mirrorAppDataToIDB() {
  if (!appData) return false;
  let allOk = true;
  for (const t of TABLES) {
    const ok = await idbReplaceTableRows(t, appData[t] || []);
    if (!ok) allOk = false;
  }
  return allOk;
}

function flushDirtyRows(options = {}) {
  const task = _flushQueue.then(() => _performFlushDirtyRows(options));
  _flushQueue = task.catch((err) => {
    handleAppError('flushDirtyRowsQueue', err);
  });
  return task;
}

async function _performFlushDirtyRows(options = {}) {
  if (!appData) return { ok: false, changedCount: 0, failedCount: 0 };
  const { markUserEdited = true, skipExternal = false, useDirtySet = false } = options;
  const native = getNativePlugin();
  const canWriteExternal = !skipExternal && ((native && _storageStatus.activeMode !== 'none') || !!_webDirHandle);

  const requestedTables = (useDirtySet && _dirtyTables.size > 0)
    ? Array.from(_dirtyTables).filter(t => TABLES.includes(t))
    : [...TABLES];
  if (!requestedTables.length) requestedTables.push(...TABLES);

  let changedCount = 0;
  let failedCount = 0;
  let lastFailCode = '';
  let lastFailMsg = '';
  let permRevoked = false;

  // Retry previously failed records first
  if (_pendingFailedRecords.size && canWriteExternal) {
    for (const [key, item] of Array.from(_pendingFailedRecords.entries())) {
      const res = item.op === 'del'
        ? await deleteRecordFromExternal(item.table, item.id)
        : await writeRecordToExternal(item.table, item.row);
      if (res && res.ok) {
        _pendingFailedRecords.delete(key);
        if (item.op === 'put') _rowHashes[item.table].set(item.id, JSON.stringify(item.row));
        else _rowHashes[item.table].delete(item.id);
        changedCount++;
      } else {
        failedCount++;
        lastFailCode = (res && res.errorCode) || 'IO_FAILED';
        lastFailMsg = (res && res.message) || '';
        if (lastFailCode === 'PERMISSION_REVOKED') permRevoked = true;
      }
    }
  }

  for (const t of requestedTables) {
    const prevMap = _rowHashes[t];
    const currList = appData[t] || [];
    const currIds = new Set();
    const toPut = [];

    for (const row of currList) {
      if (!row || !row.id) continue;
      currIds.add(row.id);
      const serialized = JSON.stringify(row);
      if (prevMap.get(row.id) !== serialized) {
        toPut.push({ row, serialized });
      }
    }

    let tableHadFailure = false;
    if (toPut.length) {
      const idbOk = await idbPutBatch(t, toPut.map(x => x.row));
      if (!idbOk) {
        tableHadFailure = true;
        failedCount += toPut.length;
        lastFailCode = 'STORAGE_FULL';
        lastFailMsg = 'تعذر حفظ السجلات في قاعدة البيانات المحلية';
      } else {
        for (let i = 0; i < toPut.length; i++) {
          const { row, serialized } = toPut[i];
          const fKey = `${t}::${row.id}`;
          if (canWriteExternal) {
            const extRes = await writeRecordToExternal(t, row);
            if (!extRes || !extRes.ok) {
              tableHadFailure = true;
              failedCount++;
              lastFailCode = (extRes && extRes.errorCode) || 'IO_VERIFICATION_FAILED';
              lastFailMsg = (extRes && extRes.message) || '';
              if (lastFailCode === 'PERMISSION_REVOKED') permRevoked = true;
              _pendingFailedRecords.set(fKey, { table: t, id: row.id, op: 'put', row });
              continue; // DO NOT advance prevMap signature on failed external write!
            }
          }
          _pendingFailedRecords.delete(fKey);
          prevMap.set(row.id, serialized);
          changedCount++;
        }
      }
    }

    for (const oldId of Array.from(prevMap.keys())) {
      if (!currIds.has(oldId)) {
        const fKey = `${t}::${oldId}`;
        const delIdbOk = await idbDeleteRow(t, oldId);
        if (!delIdbOk) {
          tableHadFailure = true;
          failedCount++;
          continue;
        }
        if (canWriteExternal) {
          const delExt = await deleteRecordFromExternal(t, oldId);
          if (!delExt || !delExt.ok) {
            tableHadFailure = true;
            failedCount++;
            lastFailCode = (delExt && delExt.errorCode) || 'IO_FAILED';
            if (lastFailCode === 'PERMISSION_REVOKED') permRevoked = true;
            _pendingFailedRecords.set(fKey, { table: t, id: oldId, op: 'del', row: null });
            continue;
          }
        }
        _pendingFailedRecords.delete(fKey);
        prevMap.delete(oldId);
        changedCount++;
      }
    }

    if (!tableHadFailure) {
      _dirtyTables.delete(t);
    }
  }

  await persistRetryQueueToMeta();

  if (failedCount > 0) {
    _storageHealth = {
      state: permRevoked ? 'permission_needed' : 'retrying',
      lastErrorCode: lastFailCode || 'IO_FAILED',
      lastErrorMsg: lastFailMsg || 'فشل حفظ بعض السجلات — تمت إضافتها لقائمة إعادة المحاولة',
      pendingCount: _pendingFailedRecords.size,
      lastVerifiedAtMs: _storageHealth.lastVerifiedAtMs
    };
    await idbSetMeta('pendingExternalSync', true);
    if (permRevoked) {
      _storageStatus.activeMode = 'none';
      _storageStatus.permissionPending = true;
      showStoragePermissionPromptBanner(true);
      handleAppError('flushDirtyRows', createTypedError('PERMISSION_REVOKED', lastFailMsg), { notifyUser: true });
    } else if (lastFailCode === 'STORAGE_FULL') {
      handleAppError('flushDirtyRows', createTypedError('STORAGE_FULL', lastFailMsg), { notifyUser: true });
    } else {
      handleAppError('flushDirtyRows', createTypedError(lastFailCode || 'IO_FAILED', lastFailMsg), {
        notifyUser: _retryAttempt === 0,
        fallbackMsg: 'تعذر تأكيد الحفظ في المجلد المستقل — ستُعاد المحاولة تلقائياً'
      });
    }
    scheduleRetryStorageFlush();
    updateStorageStatusUI(0);
    return { ok: false, changedCount, failedCount, errorCode: lastFailCode };
  }

  _retryAttempt = 0;
  clearTimeout(_retryTimer);
  _retryTimer = null;

  if (changedCount > 0) {
    if (markUserEdited) {
      await idbSetMeta('localUserEdited', true);
      if (!canWriteExternal && isNativeAndroid()) {
        await idbSetMeta('pendingExternalSync', true);
      } else if (canWriteExternal) {
        const metaOk = await writeExternalMetaMarker();
        await idbSetMeta('pendingExternalSync', !metaOk);
      }
    }
    _storageHealth = {
      state: 'ok',
      lastErrorCode: '',
      lastErrorMsg: '',
      pendingCount: 0,
      lastVerifiedAtMs: nowTrustedMs()
    };
    updateStorageStatusUI(changedCount);
  }
  return { ok: true, changedCount, failedCount: 0 };
}

function saveData(tableHint = null) {
  if (Array.isArray(tableHint)) {
    tableHint.forEach(t => { if (t) _dirtyTables.add(t); });
  } else if (typeof tableHint === 'string' && tableHint) {
    _dirtyTables.add(tableHint);
  } else {
    TABLES.forEach(t => _dirtyTables.add(t));
  }
  if (_dirtyTables.has('nodes') && typeof invalidateCatalogIndex === 'function') {
    invalidateCatalogIndex();
  }
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => { flushDirtyRows({ markUserEdited: true, useDirtySet: true }); }, 180);
}

/* ==================== VERIFIED MEDIA & EXCEL BINARY PERSISTENCE ==================== */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const str = String(r.result || '');
      resolve(str.includes(',') ? str.split(',')[1] : str);
    };
    r.onerror = () => reject(r.error || new Error('FileReader error'));
    r.readAsDataURL(blob);
  });
}

async function saveMediaBinary(key, blob, ext = 'jpg', subFolder = 'media') {
  if (!blob || blob.size <= 0) {
    throw createTypedError('IO_VERIFICATION_FAILED', 'Cannot save empty media blob', 'تعذر حفظ ملف فارغ');
  }
  const cleanExt = String(ext || 'jpg').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const relPath = `${subFolder}/${key}.${cleanExt}`;
  const native = getNativePlugin();

  if (native) {
    try {
      const b64 = await blobToBase64(blob);
      const res = await native.saveBase64Media({ relPath, base64: b64 });
      if (!res || !res.ok || res.verified === false) {
        throw createTypedError('IO_VERIFICATION_FAILED', 'Native media write failed verification');
      }
      if (res.streamUrl) cacheStreamUrl(relPath, res.streamUrl);
      return { verified: true, filePath: relPath, blobKey: key, size: res.size || blob.size };
    } catch (e) {
      const info = handleAppError(`saveMediaBinary:native:${relPath}`, e, { notifyUser: true });
      throw createTypedError(info.code, info.message, info.userMsg);
    }
  }

  if (_webDirHandle) {
    const wr = await webFsWriteBlob(_webDirHandle, relPath, blob);
    if (!wr || !wr.ok || !wr.verified) {
      throw createTypedError(wr?.errorCode || 'IO_VERIFICATION_FAILED', wr?.message || 'WebFS media write failed');
    }
    const idbOk = await saveBlobToIDB(key, blob);
    return { verified: true, filePath: relPath, blobKey: idbOk ? key : '', size: wr.bytesWritten || blob.size };
  }

  const okIdb = await saveBlobToIDB(key, blob);
  if (!okIdb) {
    throw createTypedError('STORAGE_FULL', 'Failed to persist media in IndexedDB');
  }
  return { verified: true, filePath: '', blobKey: key, size: blob.size };
}

async function verifyMediaReferenceExists(m) {
  if (!m) return false;
  const native = getNativePlugin();
  if (m.filePath && native && native.verifyExternalFileExists) {
    try {
      const res = await native.verifyExternalFileExists({ relPath: m.filePath });
      return !!(res && res.exists);
    } catch (e) {
      handleAppError('verifyMediaReferenceExists', e);
      return false;
    }
  }
  if (m.filePath && _webDirHandle) {
    const u = await resolveExternalPathUrl(m.filePath);
    return !!u;
  }
  if (m.blobKey) {
    const b = await getBlobFromIDB(m.blobKey);
    return !!(b && b.size > 0);
  }
  return !!(m.dataUrl || m.audio || m.thumbUrl);
}

async function deleteMediaBinaryFiles(m) {
  if (!m) return;
  const native = getNativePlugin();
  const paths = [m.filePath, m.thumbPath, m.rawFilePath, m.excelRelPath].filter(Boolean);
  for (const p of paths) {
    _streamUrlCache.delete(p);
    if (native) {
      try { await native.deleteExternalFile({ relPath: p }); } catch (e) { handleAppError(`deleteExtFile:${p}`, e); }
    } else if (_webDirHandle) {
      await webFsDeleteFile(_webDirHandle, p);
    }
  }
  const keys = [m.blobKey, m.thumbBlobKey, m.sheetsBlobKey, m.rawBlobKey].filter(Boolean);
  for (const k of keys) {
    if (_objectUrlCache.has(k)) {
      try { URL.revokeObjectURL(_objectUrlCache.get(k)); } catch (e) { handleAppError('revokeObjectURL', e); }
      _objectUrlCache.delete(k);
    }
    await deleteBlobFromIDB(k);
  }
}

const _MAX_STREAM_URL_CACHE = 400;
function cacheStreamUrl(relPath, url) {
  if (!relPath || !url) return;
  if (_streamUrlCache.has(relPath)) _streamUrlCache.delete(relPath);
  if (_streamUrlCache.size >= _MAX_STREAM_URL_CACHE) {
    const oldestKey = _streamUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldVal = _streamUrlCache.get(oldestKey);
      if (typeof oldVal === 'string' && oldVal.startsWith('blob:')) {
        try { URL.revokeObjectURL(oldVal); } catch (e) { handleAppError('revokeStreamBlob', e); }
      }
      _streamUrlCache.delete(oldestKey);
    }
  }
  _streamUrlCache.set(relPath, url);
}

async function resolveExternalPathUrl(relPath) {
  if (!relPath) return '';
  if (_streamUrlCache.has(relPath)) {
    const cachedUrl = _streamUrlCache.get(relPath);
    _streamUrlCache.delete(relPath);
    _streamUrlCache.set(relPath, cachedUrl);
    return cachedUrl;
  }
  const native = getNativePlugin();
  if (native) {
    try {
      const res = await native.getMediaStreamUrl({ relPath });
      if (res && res.url) {
        cacheStreamUrl(relPath, res.url);
        return res.url;
      }
    } catch (e) { handleAppError(`resolveExternalPathUrl:${relPath}`, e); }
  }
  if (_webDirHandle) {
    try {
      const norm = relPath.replace(/^ElfaroukEgypt\//, '');
      const parts = norm.split('/').filter(Boolean);
      const fname = parts.pop();
      const dir = await getWebSubDir(_webDirHandle, parts, false);
      const fh = await dir.getFileHandle(fname, { create: false });
      const file = await fh.getFile();
      const u = URL.createObjectURL(file);
      cacheStreamUrl(relPath, u);
      return u;
    } catch (e) {
      if (e && e.name !== 'NotFoundError') handleAppError(`resolveWebFsUrl:${relPath}`, e);
    }
  }
  return '';
}

const _MAX_OBJECT_URL_CACHE = 80;
function cacheObjectUrl(key, url) {
  if (!key || !url) return;
  if (_objectUrlCache.size >= _MAX_OBJECT_URL_CACHE && !_objectUrlCache.has(key)) {
    const oldestKey = _objectUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      try { URL.revokeObjectURL(_objectUrlCache.get(oldestKey)); } catch (e) { handleAppError('revokeObjUrl', e); }
      _objectUrlCache.delete(oldestKey);
    }
  }
  _objectUrlCache.set(key, url);
}

async function resolveMediaPlayableUrl(m, preferThumb = false) {
  if (!m) return { url: '', revoke: false };

  if (preferThumb) {
    if (m.thumbPath) {
      const tu = await resolveExternalPathUrl(m.thumbPath);
      if (tu) return { url: tu, revoke: false };
    }
    if (m.thumbBlobKey) {
      if (_objectUrlCache.has(m.thumbBlobKey)) return { url: _objectUrlCache.get(m.thumbBlobKey), revoke: false };
      const tb = await getBlobFromIDB(m.thumbBlobKey);
      if (tb) {
        const u = URL.createObjectURL(tb);
        cacheObjectUrl(m.thumbBlobKey, u);
        return { url: u, revoke: false };
      }
    }
    if (m.thumbUrl) return { url: m.thumbUrl, revoke: false };
  }

  if (m.filePath) {
    const streamUrl = await resolveExternalPathUrl(m.filePath);
    if (streamUrl) return { url: streamUrl, revoke: false };
  }

  if (m.blobKey) {
    if (_objectUrlCache.has(m.blobKey)) {
      return { url: _objectUrlCache.get(m.blobKey), revoke: false };
    }
    const blob = await getBlobFromIDB(m.blobKey);
    if (blob) {
      const u = URL.createObjectURL(blob);
      cacheObjectUrl(m.blobKey, u);
      return { url: u, revoke: false };
    }
  }

  return { url: m.dataUrl || m.audio || m.thumbUrl || '', revoke: false };
}

/* ==================== LAZY EXCEL PAYLOAD STORAGE ==================== */
async function saveExcelPayload(nodeId, sheets, rawUint8Array, rawFileName) {
  const excelRelPath = `excel/${nodeId}.json`;
  const rawRelPath = `media/${nodeId}_${(rawFileName || 'sheet.xlsx').replace(/[^\w.-]/g, '_')}`;
  const sheetsJson = JSON.stringify(sheets || []);
  const sheetsBlobKey = `xl_sheets_${nodeId}`;
  const rawBlobKey = `xl_raw_${nodeId}`;

  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    const resJson = await native.writeExternalText({ relPath: excelRelPath, data: sheetsJson });
    if (!resJson || !resJson.ok) throw createTypedError('IO_VERIFICATION_FAILED', 'فشل حفظ بيانات جدول الإكسيل');
    if (rawUint8Array) {
      const rawBlob = new Blob([rawUint8Array], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const b64 = await blobToBase64(rawBlob);
      const resRaw = await native.saveBase64Media({ relPath: rawRelPath, base64: b64 });
      if (!resRaw || !resRaw.ok) throw createTypedError('IO_VERIFICATION_FAILED', 'فشل حفظ ملف الإكسيل الخام');
    }
  } else if (_webDirHandle) {
    const wJson = await webFsWriteText(_webDirHandle, excelRelPath, sheetsJson);
    if (!wJson || !wJson.ok) throw createTypedError('IO_VERIFICATION_FAILED', 'فشل كتابة بيانات الشيت');
    if (rawUint8Array) {
      await webFsWriteBlob(_webDirHandle, rawRelPath, new Blob([rawUint8Array]));
    }
  }

  await saveBlobToIDB(sheetsBlobKey, new Blob([sheetsJson], { type: 'application/json' }));
  if (rawUint8Array) {
    await saveBlobToIDB(rawBlobKey, new Blob([rawUint8Array], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  }

  return { excelRelPath, rawFilePath: rawUint8Array ? rawRelPath : '', sheetsBlobKey, rawBlobKey: rawUint8Array ? rawBlobKey : '' };
}

async function loadExcelPayload(node) {
  if (!node) return [];
  if (Array.isArray(node.sheets) && node.sheets.length) return node.sheets;

  const native = getNativePlugin();
  if (node.excelRelPath && native && _storageStatus.activeMode !== 'none') {
    try {
      const res = await native.readExternalText({ relPath: node.excelRelPath });
      if (res && res.found && res.data) return sanitizeJsonDeep(JSON.parse(res.data));
    } catch (e) { handleAppError(`loadExcelPayload:native:${node.id}`, e); }
  }
  if (node.excelRelPath && _webDirHandle) {
    const txt = await webFsReadText(_webDirHandle, node.excelRelPath);
    if (txt) {
      try { return sanitizeJsonDeep(JSON.parse(txt)); } catch (e) { handleAppError(`loadExcelPayload:webFs:${node.id}`, e); }
    }
  }
  if (node.sheetsBlobKey) {
    const blob = await getBlobFromIDB(node.sheetsBlobKey);
    if (blob) {
      try { return sanitizeJsonDeep(JSON.parse(await blob.text())); } catch (e) { handleAppError(`loadExcelPayload:idb:${node.id}`, e); }
    }
  }
  return [];
}

/* ==================== MIGRATION & STRICT NON-OVERWRITE INITIALIZATION ==================== */
function migrateClientStatuses(rawStatuses, freshStatuses) {
  if (!Array.isArray(rawStatuses) || !rawStatuses.length) return freshStatuses;
  const list = rawStatuses.map(s => ({ ...s }));
  // Ensure required core statuses st_follow and st_fail exist
  if (!list.some(s => s && s.id === 'st_follow')) {
    list.unshift({ id: 'st_follow', name: 'متابعة', color: 'amber' });
  }
  if (!list.some(s => s && s.id === 'st_fail')) {
    const doneIdx = list.findIndex(s => s && s.id === 'st_done');
    const failObj = { id: 'st_fail', name: 'فشل التعاقد', color: 'red' };
    if (doneIdx !== -1) list.splice(doneIdx + 1, 0, failObj);
    else list.push(failObj);
  }
  return list;
}

function materializeLegacyProductInheritance(nodesList) {
  if (!Array.isArray(nodesList) || !nodesList.length) return [];
  const byId = new Map(nodesList.filter(Boolean).map(n => [n.id, n]));
  const getPath = (id) => {
    const path = [];
    const seen = new Set();
    let cur = id;
    while (cur && !seen.has(cur) && byId.has(cur)) {
      seen.add(cur);
      const node = byId.get(cur);
      path.unshift(node);
      cur = node.parentId;
    }
    return path;
  };
  return nodesList.map(orig => {
    if (!orig || !orig.id) return orig;
    const path = getPath(orig.id);
    let appBio = '';
    let shareCaption = '';
    let salesNotes = '';
    const specsMap = new Map();
    let matSet = new Set();
    for (let i = 0; i < path.length; i++) {
      const cur = path[i];
      const ownBio = String(cur.appBio || cur.desc || '').trim();
      const ownShare = String(cur.shareCaption || '').trim();
      const ownSales = String(cur.salesNotes || '').trim();
      if (cur.overrideBio || ownBio) appBio = ownBio;
      if (cur.overrideShare || ownShare) shareCaption = ownShare;
      if (cur.overrideSales || ownSales) salesNotes = ownSales;
      if (cur.overrideSpecs) specsMap.clear();
      if (Array.isArray(cur.specsList)) {
        cur.specsList.forEach((sp, idx) => {
          if (!sp || !sp.label) return;
          const k = String(sp.key || sp.label || `spec_${idx}`).trim();
          specsMap.set(k, {
            key: k,
            label: String(sp.label || '').trim(),
            value: String(sp.value || '').trim(),
            shareable: sp.shareable !== false
          });
        });
      }
      const ownMats = Array.isArray(cur.materialIds) ? cur.materialIds.filter(Boolean) : [];
      if (cur.overrideMaterials) matSet = new Set(ownMats);
      else ownMats.forEach(mid => matSet.add(mid));
    }
    const copy = { ...orig };
    if (!String(copy.appBio || '').trim() && appBio) {
      copy.appBio = appBio;
      copy.desc = appBio;
    }
    if (!String(copy.shareCaption || '').trim() && shareCaption) copy.shareCaption = shareCaption;
    if (!String(copy.salesNotes || '').trim() && salesNotes) copy.salesNotes = salesNotes;
    copy.specsList = Array.from(specsMap.values());
    copy.materialIds = Array.from(matSet);
    delete copy.overrideBio;
    delete copy.overrideShare;
    delete copy.overrideSales;
    delete copy.overrideMaterials;
    delete copy.overrideSpecs;
    return copy;
  });
}

function migrateData(parsed, isBrandNew = false) {
  const fresh = JSON.parse(JSON.stringify(DEFAULT_DATA));
  fresh.nodes = materializeLegacyProductInheritance(fresh.nodes);
  if (isBrandNew || !parsed || typeof parsed !== 'object') {
    fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
    return fresh;
  }
  const clean = sanitizeJsonDeep(parsed);
  const rawNodes = Array.isArray(clean.nodes) ? clean.nodes : fresh.nodes;
  const legacyVer = Number(clean.schemaVersion || 0);
  const nodes = (legacyVer > 0 && legacyVer < 6) ? materializeLegacyProductInheritance(rawNodes) : rawNodes;
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes,
    materialGroups: Array.isArray(clean.materialGroups) ? clean.materialGroups : fresh.materialGroups,
    pricingNodes: Array.isArray(clean.pricingNodes) ? clean.pricingNodes : fresh.pricingNodes,
    clientStatuses: migrateClientStatuses(clean.clientStatuses, fresh.clientStatuses),
    clients: Array.isArray(clean.clients) ? clean.clients : fresh.clients,
    portfolio: Array.isArray(clean.portfolio) ? clean.portfolio : fresh.portfolio,
    marketingLeads: Array.isArray(clean.marketingLeads) ? clean.marketingLeads : [],
    failureReasons: Array.isArray(clean.failureReasons) ? clean.failureReasons : [],
    calendarReminders: Array.isArray(clean.calendarReminders) ? clean.calendarReminders : [],
    tombstones: Array.isArray(clean.tombstones) ? clean.tombstones : []
  };
}

function parseExternalScanResult(scanRes) {
  if (!scanRes || !scanRes.foundAny) return null;
  if (scanRes.metaJson && scanRes.metaJson.trim()) {
    try {
      const meta = sanitizeJsonDeep(JSON.parse(scanRes.metaJson));
      if (meta && meta.hlcMs) observeRemoteHlc(meta.hlcMs, meta.hlcCounter || 0);
      if (meta && meta.settings) applyImportedSettings(meta.settings, false);
    } catch (e) { handleAppError('parseExternalScanResult:meta', e); }
  }
  if (scanRes.legacyDbJson && scanRes.legacyDbJson.trim()) {
    try {
      const leg = sanitizeJsonDeep(JSON.parse(scanRes.legacyDbJson));
      if (leg && typeof leg === 'object') {
        if (leg.settings) applyImportedSettings(leg.settings, false);
        return migrateData(leg, false);
      }
    } catch (e) { handleAppError('parseExternalScanResult:legacyDb', e); }
  }
  const t = scanRes.tables || {};
  const hasAnyTableRows = TABLES.some(name => Array.isArray(t[name]) && t[name].length > 0);
  if (!hasAnyTableRows && !scanRes.metaJson) return null;
  return migrateData(t, false);
}

async function loadLocalIDBData() {
  const loaded = {};
  let hasAnyLocal = false;
  for (const tbl of TABLES) {
    const rows = await idbGetAll(tbl);
    loaded[tbl] = rows;
    if (rows.length > 0) hasAnyLocal = true;
  }
  if (!hasAnyLocal) {
    const v3 = await readLegacyV3IDBIfAny();
    if (v3) {
      return { hasAnyLocal: true, data: migrateData(v3, false), fromV3: true };
    }
  }
  return { hasAnyLocal, data: hasAnyLocal ? migrateData(loaded, false) : null, fromV3: false };
}

function countSummary(data) {
  if (!data) return '';
  return `${(data.nodes || []).length} منتج/قسم • ${(data.clients || []).length} عميل • ${(data.portfolio || []).length} مشروع`;
}

function showExternalConflictModal(extData, localData) {
  window._pendingConflictData = { extData, localData };
  openModal('تم العثور على بيانات محفوظة مسبقاً', `
    <div class="space-y-3 text-xs">
      <div class="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 space-y-1">
        <div class="font-extrabold text-emerald-800 dark:text-emerald-300">البيانات الموجودة في المجلد المستقل:</div>
        <div class="text-emerald-700 dark:text-emerald-400 font-bold">${escHtml(countSummary(extData))}</div>
      </div>
      <div class="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 space-y-1">
        <div class="font-bold">تعديلات محلية غير متزامنة على الجهاز:</div>
        <div class="text-zinc-500">${escHtml(countSummary(localData))}</div>
      </div>
      <p class="text-[11px] text-zinc-500 leading-relaxed">حمايةً لبياناتك، لن يتم الكتابة فوق المجلد الخارجي تلقائياً. اختر الإجراء المناسب:</p>
      <button onclick="resolveExternalConflict('use_external')" class="w-full py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">
        قراءة الداتا الموجودة كما هي (بدون الكتابة عليها)
      </button>
      <button onclick="resolveExternalConflict('merge')" class="w-full py-2.5 px-3 rounded-xl bg-zinc-900 dark:bg-zinc-700 text-white font-bold">
        دمج التعديلات المحلية مع الداتا الموجودة
      </button>
    </div>`);
}

async function resolveExternalConflict(choice) {
  const ctx = window._pendingConflictData;
  window._pendingConflictData = null;
  closeModal();
  if (!ctx) return;

  if (choice === 'merge') {
    appData = mergeAppDatasets(ctx.extData, ctx.localData);
    snapshotRowHashes();
    await idbSetMeta('pendingExternalSync', false);
    await flushDirtyRows({ markUserEdited: true });
    showToast('تم دمج البيانات بذكاء مع احترام المحذوفات والأحدث');
  } else {
    appData = ctx.extData;
    await mirrorAppDataToIDB();
    await idbSetMeta('localUserEdited', false);
    await idbSetMeta('pendingExternalSync', false);
    snapshotRowHashes();
    showToast('تمت قراءة البيانات الموجودة كما هي بدون أي تعديل عليها');
  }
  refreshAllViewsAfterStorageChange();
}

function refreshAllViewsAfterStorageChange() {
  if (typeof invalidateCatalogIndex === 'function') invalidateCatalogIndex();
  if (typeof clearNavReturnStack === 'function') clearNavReturnStack();
  currentFolderId = null;
  currentMatGroupId = null;
  currentPriceFolderId = null;
  activeClientId = null;
  if (typeof openTab === 'function') openTab(activeTab || 'home');
  updateStorageStatusUI();
  if (typeof syncAllScheduledReminders === 'function') syncAllScheduledReminders();
}

async function initPersistentStorage() {
  const native = getNativePlugin();
  const localState = await loadLocalIDBData();
  const localUserEdited = !!(await idbGetMeta('localUserEdited'));
  const pendingSync = !!(await idbGetMeta('pendingExternalSync'));
  await restoreRetryQueueFromMeta();

  if (native) {
    try {
      const st = await native.getStorageStatus();
      _storageStatus = { ...st, permissionPending: st.activeMode === 'none' };
    } catch (e) {
      handleAppError('initStorage:getStatus', e);
      _storageStatus = { isNative: true, activeMode: 'none', permissionPending: true, externalPath: 'Documents/ElfaroukEgypt' };
    }

    if (_storageStatus.activeMode === 'none') {
      appData = localState.hasAnyLocal ? localState.data : migrateData(null, true);
      snapshotRowHashes();
      updateStorageStatusUI();
      setTimeout(() => showStoragePermissionPromptBanner(true), 250);
      return;
    }

    try {
      const scanRes = await native.scanExternalAll();
      const extData = parseExternalScanResult(scanRes);

      if (extData) {
        _storageStatus.hasExternalData = true;
        if (localState.hasAnyLocal && pendingSync && localUserEdited) {
          appData = extData;
          snapshotRowHashes();
          updateStorageStatusUI();
          setTimeout(() => showExternalConflictModal(extData, localState.data), 200);
          return;
        }
        appData = extData;
        await mirrorAppDataToIDB();
        await idbSetMeta('localUserEdited', false);
        await idbSetMeta('pendingExternalSync', false);
        snapshotRowHashes();
        updateStorageStatusUI();
        if (!localState.hasAnyLocal) {
          showToast('تم تحميل بياناتك المحفوظة تلقائياً من المجلد المستقل');
        }
        return;
      }

      if (localState.hasAnyLocal) {
        appData = localState.data;
        TABLES.forEach(t => _rowHashes[t].clear());
        await flushDirtyRows({ markUserEdited: localUserEdited });
        await writeExternalMetaMarker();
      } else {
        appData = migrateData(null, true);
        TABLES.forEach(t => _rowHashes[t].clear());
        await flushDirtyRows({ markUserEdited: false });
        await writeExternalMetaMarker();
      }
      updateStorageStatusUI();
      return;
    } catch (e) {
      handleAppError('initStorage:scanExternal', e);
      appData = localState.hasAnyLocal ? localState.data : migrateData(null, true);
      snapshotRowHashes();
      updateStorageStatusUI();
      return;
    }
  }

  // Browser Mode
  try {
    const savedHandle = await idbGetMeta('webDirHandle');
    if (savedHandle) {
      const ok = await ensureWebDirPermission(savedHandle, false);
      if (ok) {
        _webDirHandle = savedHandle;
        _storageStatus = {
          isNative: false,
          activeMode: 'web-fs',
          externalPath: `مجلد الجهاز: ${savedHandle.name}`,
          hasExternalData: false,
          permissionPending: false
        };
        const scanRes = await webFsScanAll(_webDirHandle);
        const extData = parseExternalScanResult(scanRes);
        if (extData) {
          _storageStatus.hasExternalData = true;
          appData = extData;
          await mirrorAppDataToIDB();
          snapshotRowHashes();
          updateStorageStatusUI();
          return;
        }
      }
    }
  } catch (e) { handleAppError('initStorage:webFs', e); }

  _storageStatus = {
    isNative: false,
    activeMode: _webDirHandle ? 'web-fs' : 'web-idb',
    externalPath: _webDirHandle ? `مجلد الجهاز: ${_webDirHandle.name}` : 'متصفح (IndexedDB)',
    hasExternalData: false,
    permissionPending: false
  };

  if (localState.hasAnyLocal) {
    appData = localState.data;
    if (localState.fromV3) await mirrorAppDataToIDB();
    snapshotRowHashes();
  } else {
    appData = migrateData(null, true);
    await flushDirtyRows({ markUserEdited: false });
  }
  updateStorageStatusUI();
}

let _recheckingResume = false;
async function recheckStorageOnResume() {
  if (_recheckingResume) return;
  const native = getNativePlugin();
  if (!native) return;
  _recheckingResume = true;
  try {
    const prevMode = _storageStatus.activeMode;
    const st = await native.getStorageStatus();
    if (prevMode === 'none' && st.activeMode !== 'none') {
      _storageStatus = { ...st, permissionPending: false };
      hideStoragePermissionBanner();
      const scanRes = await native.scanExternalAll();
      const extData = parseExternalScanResult(scanRes);
      const localEdited = !!(await idbGetMeta('localUserEdited'));
      if (extData) {
        if (localEdited && appData) {
          showExternalConflictModal(extData, appData);
        } else {
          appData = extData;
          await mirrorAppDataToIDB();
          await idbSetMeta('pendingExternalSync', false);
          snapshotRowHashes();
          refreshAllViewsAfterStorageChange();
          showToast('تمت قراءة بياناتك الموجودة من المجلد المستقل بنجاح');
        }
      } else {
        TABLES.forEach(t => _rowHashes[t].clear());
        await flushDirtyRows({ markUserEdited: localEdited });
        await writeExternalMetaMarker();
        updateStorageStatusUI();
        showToast('تم تفعيل المجلد المستقل الدائم بنجاح');
      }
    } else {
      _storageStatus = { ...st, permissionPending: st.activeMode === 'none' };
      if (_storageStatus.activeMode !== 'none' && _pendingFailedRecords.size > 0) {
        retryPendingStorageWrites(true);
      }
      updateStorageStatusUI();
    }
  } catch (e) {
    handleAppError('recheckStorageOnResume', e);
  } finally {
    _recheckingResume = false;
  }
}

async function requestIndependentStorageAccess() {
  const native = getNativePlugin();
  if (!native) return linkWebExternalFolder();
  try {
    const st = await native.requestStorageAccess();
    if (st && st.activeMode && st.activeMode !== 'none') {
      await recheckStorageOnResume();
    }
  } catch (e) {
    handleAppError('requestIndependentStorageAccess', e, { notifyUser: true, fallbackMsg: 'تعذر فتح إعدادات الصلاحيات' });
  }
}

async function pickCustomExternalFolder() {
  const native = getNativePlugin();
  if (!native) return linkWebExternalFolder();
  try {
    const res = await native.pickSafFolder();
    if (res && !res.cancelled && res.activeMode !== 'none') {
      _storageStatus = { ...res, permissionPending: false };
      hideStoragePermissionBanner();
      const scanRes = await native.scanExternalAll();
      const extData = parseExternalScanResult(scanRes);
      if (extData) {
        const localEdited = !!(await idbGetMeta('localUserEdited'));
        if (localEdited && appData) {
          showExternalConflictModal(extData, appData);
        } else {
          appData = extData;
          await mirrorAppDataToIDB();
          snapshotRowHashes();
          refreshAllViewsAfterStorageChange();
          showToast('تم ربط المجلد وقراءة البيانات الموجودة بدون الكتابة عليها');
        }
      } else {
        TABLES.forEach(t => _rowHashes[t].clear());
        await flushDirtyRows({ markUserEdited: false });
        await writeExternalMetaMarker();
        updateStorageStatusUI();
        showToast('تم ربط المجلد المستقل بنجاح');
      }
    }
  } catch (e) {
    handleAppError('pickCustomExternalFolder', e, { notifyUser: true, fallbackMsg: 'تعذر اختيار المجلد' });
  }
}

async function linkWebExternalFolder() {
  if (!window.showDirectoryPicker) {
    showToast('اختيار مجلد مباشر متاح في أندرويد APK أو متصفح Chrome/Edge على الكمبيوتر');
    return;
  }
  try {
    const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    await idbSetMeta('webDirHandle', dirHandle);
    _webDirHandle = dirHandle;
    _storageStatus = {
      isNative: false,
      activeMode: 'web-fs',
      externalPath: `مجلد الجهاز: ${dirHandle.name}`,
      permissionPending: false
    };
    const scanRes = await webFsScanAll(dirHandle);
    const extData = parseExternalScanResult(scanRes);
    if (extData) {
      appData = extData;
      await mirrorAppDataToIDB();
      snapshotRowHashes();
      refreshAllViewsAfterStorageChange();
      showToast('تمت قراءة البيانات الموجودة من المجلد بدون الكتابة عليها');
    } else {
      TABLES.forEach(t => _rowHashes[t].clear());
      await flushDirtyRows({ markUserEdited: false });
      await writeExternalMetaMarker();
      updateStorageStatusUI();
      showToast('تم ربط مجلد الحفظ المستقل بنجاح');
    }
  } catch (e) {
    handleAppError('linkWebExternalFolder', e, { notifyUser: true, fallbackMsg: 'تعذر ربط المجلد' });
  }
}

async function restoreFromExternalFolder(manual = false) {
  const native = getNativePlugin();
  if (native) {
    const st = await native.getStorageStatus();
    if (st.activeMode === 'none') {
      if (manual) showStoragePermissionPromptBanner(false);
      return false;
    }
    const scanRes = await native.scanExternalAll();
    const extData = parseExternalScanResult(scanRes);
    if (extData) {
      if (manual && appData) {
        const localEdited = !!(await idbGetMeta('localUserEdited'));
        const pendingSync = !!(await idbGetMeta('pendingExternalSync'));
        if (localEdited && pendingSync) {
          showExternalConflictModal(extData, appData);
          return true;
        }
      }
      appData = extData;
      await mirrorAppDataToIDB();
      await idbSetMeta('localUserEdited', false);
      await idbSetMeta('pendingExternalSync', false);
      snapshotRowHashes();
      refreshAllViewsAfterStorageChange();
      if (manual) showToast('تمت قراءة كافة البيانات الموجودة من المجلد المستقل (بدون تعديل)');
      return true;
    }
    if (manual) showToast('المجلد الخارجي فارغ ولا توجد به سجلات بعد');
    return false;
  }
  if (_webDirHandle) {
    const ok = await ensureWebDirPermission(_webDirHandle, false);
    if (ok) {
      const scanRes = await webFsScanAll(_webDirHandle);
      const extData = parseExternalScanResult(scanRes);
      if (extData) {
        appData = extData;
        await mirrorAppDataToIDB();
        snapshotRowHashes();
        refreshAllViewsAfterStorageChange();
        if (manual) showToast('تمت قراءة البيانات من المجلد المرتبط');
        return true;
      }
    }
  }
  if (manual) showToast('اربط مجلداً خارجياً أو افتح التطبيق على الأندرويد APK');
  return false;
}

/* ==================== STORAGE BANNER & LIVE STATUS UI ==================== */
function showStoragePermissionPromptBanner(quiet = false) {
  const banner = document.getElementById('storagePermBanner');
  if (banner) banner.classList.remove('hidden');
  if (!quiet && typeof openTab === 'function') openTab('backup');
}

function hideStoragePermissionBanner() {
  const banner = document.getElementById('storagePermBanner');
  if (banner) banner.classList.add('hidden');
}

async function updateStorageStatusUI(lastChangedCount = 0) {
  const headerPill = document.getElementById('headerSyncBadge');
  const badge = document.getElementById('fsStatusBadge');
  const pathEl = document.getElementById('fsExternalPath');
  const info = document.getElementById('fsSyncInfo');
  const statsEl = document.getElementById('fsStatsGrid');

  if (pathEl && _storageStatus.externalPath) {
    pathEl.textContent = _storageStatus.externalPath;
  }

  const isIndependent = _storageStatus.activeMode === 'direct' || _storageStatus.activeMode === 'saf' || _storageStatus.activeMode === 'web-fs';
  const needsPerm = _storageStatus.isNative && _storageStatus.activeMode === 'none';
  const hasRetry = _storageHealth.pendingCount > 0;
  const badgeStateKey = needsPerm ? 'perm' : (hasRetry ? 'retry' : (isIndependent ? 'ind' : 'web'));

  if (headerPill && _lastHeaderBadgeState !== badgeStateKey) {
    _lastHeaderBadgeState = badgeStateKey;
    const pillConfigs = {
      perm: {
        cls: 'h-9 px-2.5 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1.5 text-[11px] font-extrabold animate-pulse',
        html: '<span class="w-2 h-2 rounded-full bg-amber-500"></span><span>تفعيل الحفظ المستقل</span>'
      },
      retry: {
        cls: 'h-9 px-2.5 rounded-xl bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 flex items-center gap-1.5 text-[11px] font-extrabold animate-pulse',
        html: `<span class="w-2 h-2 rounded-full bg-red-600"></span><span>إعادة مزامنة (${_storageHealth.pendingCount})</span>`
      },
      ind: {
        cls: 'h-9 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 flex items-center gap-1.5 text-[11px] font-bold',
        html: '<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span class="hidden sm:inline">تخزين مستقل</span>'
      },
      web: {
        cls: 'h-9 px-2.5 rounded-xl bg-zinc-900 dark:bg-red-600 text-white flex items-center gap-1.5 text-[11px] font-bold',
        html: '<i data-lucide="hard-drive-download" class="w-4 h-4"></i><span class="hidden sm:inline">التخزين</span>'
      }
    };
    const cfg = pillConfigs[badgeStateKey] || pillConfigs.web;
    headerPill.className = cfg.cls;
    headerPill.innerHTML = cfg.html;
    renderLucide(headerPill);
  }

  const isBackupTabActive = (typeof activeTab !== 'undefined' && activeTab === 'backup');
  if (!isBackupTabActive) return;

  if (badge) {
    if (needsPerm) {
      badge.textContent = 'يتطلب صلاحية المجلد الدائم';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300';
    } else if (hasRetry) {
      badge.textContent = `ملفات بانتظار إعادة المحاولة (${_storageHealth.pendingCount})`;
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300';
    } else if (isIndependent) {
      badge.textContent = _storageStatus.activeMode === 'saf' ? 'مجلد خارجي (SAF)' : 'تخزين مستقل دائم';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300';
    } else {
      badge.textContent = 'متصفح (IndexedDB)';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300';
    }
  }

  if (info) {
    if (hasRetry) {
      info.textContent = _storageHealth.lastErrorMsg || `توجد ${_storageHealth.pendingCount} عملية حفظ بانتظار إعادة المحاولة`;
    } else if (lastChangedCount > 0) {
      const hm = formatUtcOrMsToLocalHm(nowTrustedMs()).displayHm;
      info.textContent = `تم التحقق وحفظ ${lastChangedCount} سجل — ${hm}`;
    }
  }

  const timeWarnEl = document.getElementById('clockTamperNotice');
  if (timeWarnEl && typeof getTrustedClockBadgeInfo === 'function') {
    const tInfo = getTrustedClockBadgeInfo();
    timeWarnEl.classList.toggle('hidden', !tInfo.tamperDetected);
  }

  if (statsEl && appData) {
    let mediaBytesLabel = '—';
    let mediaCount = 0;
    const native = getNativePlugin();
    if (native && _storageStatus.activeMode !== 'none') {
      try {
        const st = await native.getExternalStats();
        mediaCount = Number(st.mediaFiles) || 0;
        mediaBytesLabel = fmtBytes(st.totalBytes || 0);
      } catch (e) { handleAppError('updateStorageStatusUI:stats', e); }
    }
    const prodsCount = (appData.nodes || []).length;
    const matsCount = (appData.materialGroups || []).reduce((acc, g) => acc + (g.items ? g.items.length : 0), 0);
    const cliCount = (appData.clients || []).length;
    const portCount = (appData.portfolio || []).length;

    statsEl.innerHTML = `
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700 text-center">
        <div class="text-base font-extrabold text-zinc-900 dark:text-white">${prodsCount}</div>
        <div class="text-[10px] text-zinc-500">أقسام ومنتجات</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700 text-center">
        <div class="text-base font-extrabold text-zinc-900 dark:text-white">${matsCount}</div>
        <div class="text-[10px] text-zinc-500">خامة مسجلة</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700 text-center">
        <div class="text-base font-extrabold text-red-600 dark:text-red-400">${cliCount}</div>
        <div class="text-[10px] text-zinc-500">عميل</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-700 text-center">
        <div class="text-base font-extrabold text-emerald-600 dark:text-emerald-400">${portCount}</div>
        <div class="text-[10px] text-zinc-500">سابقة أعمال</div>
      </div>
      ${hasRetry ? `
        <div class="col-span-2 sm:col-span-4 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[11px]">
          <span class="font-bold text-red-700 dark:text-red-300">عمليات حفظ لم تتأكد بعد (${_storageHealth.pendingCount})</span>
          <button type="button" onclick="retryPendingStorageWrites(false)" class="px-2.5 py-1 rounded-lg bg-red-600 text-white font-extrabold">إعادة الآن</button>
        </div>` : ''}
      ${native ? `<div class="col-span-2 sm:col-span-4 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-700 flex items-center justify-between text-[11px]">
        <span class="text-zinc-500">ملفات الميديا والشيتات بالمجلد المستقل:</span>
        <strong class="text-zinc-900 dark:text-white">${mediaCount} ملف (${mediaBytesLabel})</strong>
      </div>` : ''}
    `;
  }
}

/* ==================== SIGNED EXPORT & VERIFIED IMPORT ==================== */
function clearStreamUrlCache() {
  for (const val of _streamUrlCache.values()) {
    if (typeof val === 'string' && val.startsWith('blob:')) {
      try { URL.revokeObjectURL(val); } catch (e) { handleAppError('clearStreamUrlCache', e); }
    }
  }
  _streamUrlCache.clear();
}

function getBackupDateStamp() {
  const hm = formatUtcOrMsToLocalHm(nowTrustedMs());
  return hm.isoDate || new Date().toISOString().slice(0, 10);
}

async function exportBackup(saveLocalOnly = false) {
  return await runSingleFlight('exportBackup', async () => {
    const native = getNativePlugin();
    if (saveLocalOnly && native && _storageStatus.activeMode === 'none') {
      showToast('فعّل صلاحية مجلد Documents أو اختر مجلداً خارجياً أولاً للحفظ بداخله');
      requestIndependentStorageAccess();
      return;
    }

    showToast('جاري تجهيز وتوقيع النسخة الاحتياطية...');
    const excelPayloads = {};
    const pricingList = (appData && Array.isArray(appData.pricingNodes)) ? appData.pricingNodes : [];
    for (let i = 0; i < pricingList.length; i++) {
      const pn = pricingList[i];
      if (pn && pn.type === 'excel_item' && pn.id) {
        try {
          const sheets = await loadExcelPayload(pn);
          if (Array.isArray(sheets) && sheets.length) excelPayloads[pn.id] = sheets;
        } catch (e) { handleAppError(`exportBackup:excel:${pn.id}`, e); }
      }
    }

    const hlc = nextHlcStamp();
    const payload = {
      app: 'ElfaroukEgypt',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAt: hlc.utcIso,
      exportedAtMs: hlc.hlcMs,
      deviceId: hlc.deviceId,
      settings: collectAppSettingsForBackup(),
      nodes: appData.nodes || [],
      materialGroups: appData.materialGroups || [],
      pricingNodes: appData.pricingNodes || [],
      excelPayloads,
      clientStatuses: appData.clientStatuses || [],
      clients: appData.clients || [],
      portfolio: appData.portfolio || [],
      marketingLeads: appData.marketingLeads || [],
      failureReasons: appData.failureReasons || [],
      calendarReminders: appData.calendarReminders || [],
      tombstones: appData.tombstones || []
    };

    const canonicalPayloadStr = JSON.stringify(payload);
    const integrity = await computePayloadIntegrity(canonicalPayloadStr);
    const signedEnvelope = {
      app: 'ElfaroukEgypt',
      format: 'signed-backup-v2',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      exportedAtUtc: hlc.utcIso,
      hlcMs: hlc.hlcMs,
      hlcCounter: hlc.hlcCounter,
      deviceId: hlc.deviceId,
      clockSkewFlag: hlc.clockSkewFlag,
      integrity,
      payload
    };

    const jsonStr = JSON.stringify(signedEnvelope, null, 2);
    const stamp = getBackupDateStamp();
    const fileName = saveLocalOnly
      ? `elfarouk_backup_${stamp}_${String(hlc.hlcMs).slice(-4)}.json`
      : `elfarouk_backup_${stamp}.json`;

    if (saveLocalOnly) {
      if (native && _storageStatus.activeMode !== 'none') {
        try {
          const res = await native.writeExternalText({ relPath: `backups/${fileName}`, data: jsonStr });
          if (res && res.ok) {
            await writeExternalMetaMarker();
            showToast(`تم التحقق وحفظ النسخة الموقّعة في backups/${fileName}`);
            return;
          }
          throw createTypedError('IO_VERIFICATION_FAILED', 'Backup verification failed');
        } catch (e) {
          handleAppError('exportBackup:localNative', e, { notifyUser: true });
          return;
        }
      } else if (_webDirHandle) {
        const res = await webFsWriteText(_webDirHandle, `backups/${fileName}`, jsonStr);
        if (res && res.ok) {
          await writeExternalMetaMarker();
          showToast(`تم التحقق وحفظ النسخة الموقّعة في backups/${fileName}`);
          return;
        }
        handleAppError('exportBackup:localWeb', createTypedError(res?.errorCode || 'IO_FAILED', res?.message || ''), { notifyUser: true });
        return;
      }
    }

    if (native && !saveLocalOnly) {
      try {
        await native.exportTextViaShare({ fileName, data: jsonStr, mimeType: 'application/json' });
        showToast('تم حفظ وتصدير النسخة الاحتياطية الموقّعة');
        return;
      } catch (e) { handleAppError('exportBackup:shareNative', e, { notifyUser: true }); }
    }

    const fs = getCapPlugin('Filesystem');
    const share = getCapPlugin('Share');
    if (fs && share && !saveLocalOnly) {
      try {
        const written = await fs.writeFile({ path: fileName, data: jsonStr, directory: 'CACHE', encoding: 'utf8' });
        await share.share({ title: fileName, url: written.uri, dialogTitle: 'مشاركة أو حفظ النسخة الاحتياطية' });
        return;
      } catch (e) { handleAppError('exportBackup:capShare', e); }
    }

    const blob = new Blob([jsonStr], { type: 'application/json' });
    const file = new File([blob], fileName, { type: 'application/json' });
    if (!saveLocalOnly && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ title: fileName, files: [file] }); return; } catch (e) {
        if (e && e.name === 'AbortError') return;
        handleAppError('exportBackup:webShare', e);
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    showToast('تم تصدير النسخة الاحتياطية الموقّعة');
  });
}

async function shareOrDownloadWorkbook(wb, fileName, shareTitle, shareText) {
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const native = getNativePlugin();
  if (native && native.saveBase64Media && native.shareExternalFile) {
    try {
      const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const relPath = `backups/${fileName}`;
      const saveRes = await native.saveBase64Media({ relPath, base64: b64 });
      if (!saveRes || !saveRes.ok) throw createTypedError('IO_VERIFICATION_FAILED', 'فشل التحقق من ملف Excel');
      await native.shareExternalFile({ relPath, text: shareText || shareTitle || fileName, title: shareTitle || fileName, mimeType: mime });
      showToast('تم تصدير ملف Excel بنجاح');
      return true;
    } catch (e) {
      handleAppError('shareOrDownloadWorkbook:native', e, { notifyUser: true });
      return false;
    }
  }
  XLSX.writeFile(wb, fileName);
  showToast('تم تحميل ملف Excel بنجاح');
  return true;
}

async function exportCatalogExcelReport() {
  if (typeof XLSX === 'undefined') {
    return showToast('مكتبة الإكسيل غير متاحة');
  }
  const nodes = (appData && Array.isArray(appData.nodes)) ? appData.nodes : [];
  const groups = (appData && Array.isArray(appData.materialGroups)) ? appData.materialGroups : [];
  if (!nodes.length && !groups.length) return showToast('لا توجد منتجات أو خامات لتصديرها');

  showToast('جاري تجهيز كتالوج المنتجات والماتيريالز...');
  const prodRows = [['الاسم', 'النوع', 'المسار في الكتالوج', 'عدد الخامات المرتبطة', 'عدد المرفقات', 'بايو المنتج']];
  nodes.forEach(n => {
    const pathTxt = typeof getCatalogPathText === 'function' ? getCatalogPathText(n.id) : n.name;
    const eff = typeof resolveEffectiveProductData === 'function' ? resolveEffectiveProductData(n.id) : null;
    prodRows.push([
      n.name || '',
      n.type === 'folder' ? 'مجلد' : 'منتج',
      pathTxt || '',
      eff ? eff.materialIds.length : (Array.isArray(n.materialIds) ? n.materialIds.length : 0),
      Array.isArray(n.media) ? n.media.length : 0,
      (eff ? eff.appBio : (n.appBio || n.desc)) || ''
    ]);
  });

  const matRows = [['المجلد / المسار', 'اسم الخامة', 'وحدة التسعير', 'السعر المبدئي', 'الشركة المصنعة', 'المنشأ', 'الضمان', 'ملاحظات']];
  groups.forEach(g => {
    const gPath = typeof getMaterialGroupPathText === 'function' ? getMaterialGroupPathText(g.id) : (g.name || '');
    (g.items || []).forEach(it => {
      const mLbl = typeof matUnitLabel === 'function' ? matUnitLabel(it.priceMethod) : (it.priceMethod || '');
      matRows.push([
        gPath || g.name || '',
        it.name || '',
        mLbl,
        Number(it.cost) || 0,
        it.manufacturer || '',
        it.origin || '',
        it.warranty || '',
        it.note || ''
      ]);
    });
  });

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const wsProd = XLSX.utils.aoa_to_sheet(prodRows);
  wsProd['!views'] = [{ rightToLeft: true }];
  wsProd['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 34 }, { wch: 14 }, { wch: 12 }, { wch: 36 }];
  const wsMat = XLSX.utils.aoa_to_sheet(matRows);
  wsMat['!views'] = [{ rightToLeft: true }];
  wsMat['!cols'] = [{ wch: 26 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, wsProd, 'المنتجات والأقسام');
  XLSX.utils.book_append_sheet(wb, wsMat, 'الماتيريالز');

  const stamp = getBackupDateStamp();
  await shareOrDownloadWorkbook(wb, `elfarouk_catalog_${stamp}.xlsx`, `elfarouk_catalog_${stamp}.xlsx`, 'تقرير الكتالوج والماتيريالز — الفاروق إيجيبت');
}

async function exportClientsExcelReport() {
  if (typeof XLSX === 'undefined') {
    return showToast('مكتبة الإكسيل غير متاحة');
  }
  const clients = (appData && Array.isArray(appData.clients)) ? appData.clients : [];
  if (!clients.length) return showToast('لا يوجد عملاء لتصديرهم');

  showToast('جاري تجهيز تقرير العملاء والدفعات...');
  const statusMap = new Map((appData.clientStatuses || []).map(st => [st.id, st.name]));

  const summaryRows = [
    ['اسم العميل', 'الهاتف', 'المنطقة', 'الحالة', 'عدد المشاريع', 'المنتجات / الموديلات', 'إجمالي الفواتير', 'المدفوع', 'المتبقي', 'نسبة السداد %', 'عدد مراحل الدفع', 'تاريخ الإنشاء', 'رابط اللوكيشن']
  ];
  const paymentRows = [
    ['اسم العميل', 'الهاتف', 'المشروع', 'المرحلة', 'التاريخ والساعة', 'المبلغ', 'وسيلة الدفع', 'ملاحظة المرحلة']
  ];

  clients.forEach(c => {
    const s = typeof getClientPaymentSummary === 'function'
      ? getClientPaymentSummary(c)
      : { hasInvoice: false, invoice: 0, totalPaid: 0, remaining: 0, pct: 0, count: 0 };
    const projs = Array.isArray(c.projects) ? c.projects : [];
    const projModels = projs.length ? projs.map(p => p.name || p.model).filter(Boolean).join(' + ') : (c.model || '');
    const createdStr = formatUtcOrMsToLocalHm(c.createdAtUtc || c.createdAt || c.updatedAt).displayHm;

    summaryRows.push([
      c.name || '',
      c.phone || '',
      c.area || '',
      statusMap.get(c.statusId) || '',
      projs.length || (c.model || c.agreedPrice ? 1 : 0),
      projModels,
      s.hasInvoice ? s.invoice : (c.agreedPrice || ''),
      s.totalPaid,
      s.hasInvoice ? s.remaining : '',
      s.hasInvoice ? s.pct : '',
      s.count,
      createdStr,
      c.mapsUrl || ''
    ]);

    const collectPayments = projs.length
      ? projs.flatMap(proj => (proj.payments || []).map(p => ({ p, projName: proj.name || '' })))
      : (c.payments || []).map(p => ({ p, projName: c.model || 'المشروع الأساسي' }));

    const chrono = [...collectPayments].sort((a, b) => compareHlcRecords(a.p, b.p));
    chrono.forEach(({ p, projName }, idx) => {
      const hm = formatUtcOrMsToLocalHm(p.createdAtUtc || p.createdAt).displayHm || p.date || '';
      paymentRows.push([
        c.name || '',
        c.phone || '',
        projName,
        idx + 1,
        hm,
        Number(p.amount) || 0,
        p.method || '',
        p.note || ''
      ]);
    });
  });

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!views'] = [{ rightToLeft: true }];
  wsSummary['!cols'] = [
    { wch: 24 }, { wch: 15 }, { wch: 16 }, { wch: 12 }, { wch: 12 },
    { wch: 28 }, { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 20 }, { wch: 28 }
  ];
  const wsPayments = XLSX.utils.aoa_to_sheet(paymentRows);
  wsPayments['!views'] = [{ rightToLeft: true }];
  wsPayments['!cols'] = [
    { wch: 24 }, { wch: 15 }, { wch: 20 }, { wch: 10 }, { wch: 20 }, { wch: 14 }, { wch: 18 }, { wch: 30 }
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'العملاء والحسابات');
  XLSX.utils.book_append_sheet(wb, wsPayments, 'سجل الدفعات');

  const stamp = getBackupDateStamp();
  const fileName = `elfarouk_clients_payments_${stamp}.xlsx`;
  await shareOrDownloadWorkbook(wb, fileName, fileName, 'تقرير العملاء وسجل الدفعات — الفاروق إيجيبت');
}

/* ==================== TOMBSTONE-SAFE HLC MERGE ENGINE ==================== */
function mergeTombstonesLists(listA, listB) {
  const map = new Map();
  [...(listA || []), ...(listB || [])].forEach(tb => {
    if (!tb || !tb.id) return;
    const prev = map.get(tb.id);
    if (!prev || compareHlcRecords(tb, prev) > 0) map.set(tb.id, tb);
  });
  return Array.from(map.values())
    .sort((a, b) => compareHlcRecords(b, a))
    .slice(0, _MAX_TOMBSTONES);
}

function mergeById(existing, incoming, tombstoneMap = null, entityType = '') {
  const map = new Map();
  (existing || []).forEach(x => {
    if (!x || !x.id) return;
    if (entityType && tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, entityType, x)) return;
    map.set(x.id, x);
  });
  (incoming || []).forEach(item => {
    if (!item || !item.id) return;
    if (entityType && tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, entityType, item)) return;
    const prev = map.get(item.id);
    if (prev && compareHlcRecords(prev, item) > 0) return;
    map.set(item.id, item);
  });
  return Array.from(map.values());
}

function mergeUniqueStrings(arrA, arrB) {
  return Array.from(new Set([...(Array.isArray(arrA) ? arrA : []), ...(Array.isArray(arrB) ? arrB : [])].filter(Boolean)));
}

function mergeMaterialGroupsSmart(existingGroups, incomingGroups, tombstoneMap = null) {
  const map = new Map();
  (existingGroups || []).forEach(g => {
    if (!g || !g.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'matGroup', g)) return;
    const cleanItems = (g.items || []).filter(it => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'matItem', it)));
    map.set(g.id, { ...g, items: cleanItems });
  });
  (incomingGroups || []).forEach(inc => {
    if (!inc || !inc.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'matGroup', inc)) return;
    const prev = map.get(inc.id);
    if (!prev) {
      const cleanItems = (inc.items || []).filter(it => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'matItem', it)));
      map.set(inc.id, { ...inc, items: cleanItems });
      return;
    }
    const mergedItems = mergeById(prev.items, inc.items, tombstoneMap, 'matItem');
    const keepPrev = compareHlcRecords(prev, inc) > 0;
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.items = mergedItems;
    map.set(inc.id, base);
  });
  return Array.from(map.values());
}

function mergeProjectsSmart(existingProjs, incomingProjs, tombstoneMap = null) {
  const map = new Map();
  (existingProjs || []).forEach(p => {
    if (!p || !p.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'project', p)) return;
    const cleanPay = (p.payments || []).filter(pay => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'payment', pay)));
    map.set(p.id, { ...p, payments: cleanPay });
  });
  (incomingProjs || []).forEach(inc => {
    if (!inc || !inc.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'project', inc)) return;
    const prev = map.get(inc.id);
    if (!prev) {
      const cleanPay = (inc.payments || []).filter(pay => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'payment', pay)));
      map.set(inc.id, { ...inc, payments: cleanPay });
      return;
    }
    const keepPrev = compareHlcRecords(prev, inc) > 0;
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.payments = mergeById(prev.payments, inc.payments, tombstoneMap, 'payment');
    base.pricingIds = mergeUniqueStrings(prev.pricingIds, inc.pricingIds);
    base.portfolioIds = mergeUniqueStrings(prev.portfolioIds, inc.portfolioIds);
    const paidSum = base.payments.reduce((acc, x) => acc + Math.max(0, Number(x && x.amount) || 0), 0);
    if (base.invoiceAmount !== null && base.invoiceAmount !== undefined && Number.isFinite(Number(base.invoiceAmount))) {
      const inv = Number(base.invoiceAmount);
      if (paidSum > inv) base.invoiceAmount = paidSum;
    } else if (paidSum > 0) {
      base.invoiceAmount = paidSum;
    }
    map.set(inc.id, base);
  });
  return Array.from(map.values());
}

function mergeClientsSmart(existingClients, incomingClients, tombstoneMap = null) {
  const map = new Map();
  (existingClients || []).forEach(c => {
    if (!c || !c.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'client', c)) return;
    const cleanLogs = (c.logs || []).filter(l => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'log', l)));
    const cleanPay = (c.payments || []).filter(p => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'payment', p)));
    const cleanProjs = Array.isArray(c.projects) ? mergeProjectsSmart(c.projects, [], tombstoneMap) : undefined;
    map.set(c.id, { ...c, logs: cleanLogs, payments: cleanPay, ...(cleanProjs !== undefined ? { projects: cleanProjs } : {}) });
  });
  (incomingClients || []).forEach(inc => {
    if (!inc || !inc.id) return;
    if (tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'client', inc)) return;
    const prev = map.get(inc.id);
    if (!prev) {
      const cleanLogs = (inc.logs || []).filter(l => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'log', l)));
      const cleanPay = (inc.payments || []).filter(p => !(tombstoneMap && isEntityDeletedByTombstone(tombstoneMap, 'payment', p)));
      const cleanProjs = Array.isArray(inc.projects) ? mergeProjectsSmart(inc.projects, [], tombstoneMap) : undefined;
      map.set(inc.id, { ...inc, logs: cleanLogs, payments: cleanPay, ...(cleanProjs !== undefined ? { projects: cleanProjs } : {}) });
      return;
    }
    const keepPrev = compareHlcRecords(prev, inc) > 0;
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.logs = mergeById(prev.logs, inc.logs, tombstoneMap, 'log');
    base.pricingIds = mergeUniqueStrings(prev.pricingIds, inc.pricingIds);
    if (Array.isArray(prev.projects) || Array.isArray(inc.projects)) {
      base.projects = mergeProjectsSmart(prev.projects, inc.projects, tombstoneMap);
    }
    if (!Array.isArray(base.projects) || !base.projects.length) {
      base.payments = mergeById(prev.payments, inc.payments, tombstoneMap, 'payment');
    }
    map.set(inc.id, base);
  });
  return Array.from(map.values());
}

function mergeAppDatasets(baseData, incomingData) {
  const b = baseData || {};
  const inc = incomingData || {};
  const mergedTombstones = mergeTombstonesLists(b.tombstones, inc.tombstones);
  const tbMap = buildTombstoneMap(mergedTombstones);
  const merged = {
    nodes: mergeById(b.nodes, inc.nodes, tbMap, 'node'),
    materialGroups: mergeMaterialGroupsSmart(b.materialGroups, inc.materialGroups, tbMap),
    pricingNodes: mergeById(b.pricingNodes, inc.pricingNodes, tbMap, 'pricingNode'),
    clientStatuses: mergeById(b.clientStatuses, inc.clientStatuses),
    clients: mergeClientsSmart(b.clients, inc.clients, tbMap),
    portfolio: mergeById(b.portfolio, inc.portfolio, tbMap, 'portfolio'),
    marketingLeads: mergeById(b.marketingLeads, inc.marketingLeads, tbMap, 'marketingLead'),
    failureReasons: mergeById(b.failureReasons, inc.failureReasons, tbMap, 'failureReason'),
    calendarReminders: mergeById(b.calendarReminders, inc.calendarReminders, tbMap, 'calendarReminder'),
    tombstones: mergedTombstones
  };
  return migrateData(merged, false);
}

async function restoreExcelPayloadsFromBackup(parsed) {
  const payloads = (parsed && parsed.excelPayloads && typeof parsed.excelPayloads === 'object') ? parsed.excelPayloads : {};
  const list = (appData && Array.isArray(appData.pricingNodes)) ? appData.pricingNodes : [];
  for (let i = 0; i < list.length; i++) {
    const pn = list[i];
    if (!pn || pn.type !== 'excel_item' || !pn.id) continue;
    const sh = Array.isArray(payloads[pn.id]) && payloads[pn.id].length
      ? payloads[pn.id]
      : (Array.isArray(pn.sheets) && pn.sheets.length ? pn.sheets : null);
    if (sh) {
      try {
        const savedPaths = await saveExcelPayload(pn.id, sh, null, pn.fileName || (pn.name + '.xlsx'));
        pn.excelRelPath = savedPaths.excelRelPath;
        pn.sheetsBlobKey = savedPaths.sheetsBlobKey;
        if (typeof _loadedExcelCache !== 'undefined') _loadedExcelCache.set(pn.id, sh);
        if (Array.isArray(pn.sheets) && pn.id !== 'pr_xl_sample') delete pn.sheets;
      } catch (e) { handleAppError(`restoreExcelPayload:${pn.id}`, e); }
    }
  }
}

function summarizeBackupPayload(parsed, verifiedSigned = true) {
  const prods = Array.isArray(parsed.nodes) ? parsed.nodes.length : 0;
  const mats = Array.isArray(parsed.materialGroups)
    ? parsed.materialGroups.reduce((acc, g) => acc + (g && Array.isArray(g.items) ? g.items.length : 0), 0)
    : 0;
  const pricing = Array.isArray(parsed.pricingNodes) ? parsed.pricingNodes.length : 0;
  const clients = Array.isArray(parsed.clients) ? parsed.clients.length : 0;
  const leads = Array.isArray(parsed.marketingLeads) ? parsed.marketingLeads.length : 0;
  const port = Array.isArray(parsed.portfolio) ? parsed.portfolio.length : 0;
  const dt = parsed.exportedAt ? (formatUtcOrMsToLocalHm(parsed.exportedAt).displayHm || String(parsed.exportedAt).slice(0, 16)) : 'غير مسجل';
  const sigBadge = verifiedSigned
    ? 'التوقيع الأمني (HMAC-SHA256): موثّق وسليم'
    : 'تحذير أمني: ملف قديم غير موقّع رقمياً (تم التحقق من البنية فقط)';
  return `${sigBadge}\nتاريخ النسخة: ${dt}\n• الأقسام والمنتجات: ${prods}\n• الخامات: ${mats}\n• عناصر الأسعار: ${pricing}\n• العملاء: ${clients} • التسويق: ${leads}\n• سابقة الأعمال: ${port}`;
}

async function triggerImportBackup(mode = 'replace') {
  const native = getNativePlugin();
  if (native && native.pickBackupJson) {
    try {
      const res = await native.pickBackupJson();
      if (!res || res.cancelled || !res.data) return;
      await confirmAndProcessBackupText(res.data, mode);
      return;
    } catch (e) {
      handleAppError('triggerImportBackup:native', e, { notifyUser: true, fallbackMsg: 'تعذر قراءة ملف النسخة الاحتياطية' });
      return;
    }
  }
  const inp = document.getElementById('backupImportFileInput');
  if (inp) {
    inp.dataset.mode = mode;
    inp.value = '';
    inp.click();
  }
}

function handleBackupFileInputChange(ev) {
  const inp = ev && ev.target;
  const mode = (inp && inp.dataset && inp.dataset.mode) ? inp.dataset.mode : 'replace';
  importBackup(ev, mode);
}

async function confirmAndProcessBackupText(rawText, mode = 'replace') {
  try {
    const verifiedRes = await verifyAndUnwrapBackupText(rawText);
    const parsed = verifiedRes.payload;
    if (verifiedRes.meta && verifiedRes.meta.hlcMs) {
      observeRemoteHlc(verifiedRes.meta.hlcMs, verifiedRes.meta.hlcCounter || 0);
    }

    const isMerge = mode === 'merge';
    const summary = summarizeBackupPayload(parsed, verifiedRes.signed);
    const unsignedWarn = !verifiedRes.signed
      ? '\n\nملاحظة أمنية: هذا الملف لا يحتوي على توقيع إلكتروني حديث (HMAC). وافق فقط إذا كنت متأكداً من مصدره.'
      : '';

    confirmAction(
      isMerge ? 'تأكيد الدمج الذكي للنسخة' : 'تأكيد استبدال البيانات بالكامل',
      `${summary}\n\n${isMerge
        ? 'سيتم الدمج بذكاء مع احترام المحذوفات السابقة (Tombstones) والاحتفاظ بالسجلات الأحدث زمنياً.'
        : 'تحذير: سيتم استبدال السجلات الحالية بمحتوى هذا الملف (الملفات والصور الخارجية تبقى كما هي).'}${unsignedWarn}`,
      async () => {
        if (typeof _loadedExcelCache !== 'undefined' && _loadedExcelCache.clear) _loadedExcelCache.clear();
        if (isMerge) {
          appData = mergeAppDatasets(appData, parsed);
          if (parsed.settings) applyImportedSettings(parsed.settings, false);
          showToast('تم دمج البيانات والمشاريع بذكاء وحماية المحذوفات');
        } else {
          // Even in Replace mode, carry forward tombstones that are NEWER than backup's export time so deleted records stay deleted!
          const curTb = (appData && Array.isArray(appData.tombstones)) ? appData.tombstones : [];
          const backupMs = Number(parsed.exportedAtMs || Date.parse(parsed.exportedAt || '') || 0);
          const mergedTb = mergeTombstonesLists(curTb, parsed.tombstones || []);
          const recentTbMap = buildTombstoneMap(mergedTb.filter(tb => Number(tb.hlcMs || tb.deletedAt || 0) >= backupMs));
          clearStreamUrlCache();
          const baseMigrated = migrateData(parsed, false);
          baseMigrated.tombstones = mergedTb;
          baseMigrated.clients = mergeClientsSmart([], baseMigrated.clients, recentTbMap);
          baseMigrated.nodes = mergeById([], baseMigrated.nodes, recentTbMap, 'node');
          baseMigrated.pricingNodes = mergeById([], baseMigrated.pricingNodes, recentTbMap, 'pricingNode');
          baseMigrated.portfolio = mergeById([], baseMigrated.portfolio, recentTbMap, 'portfolio');
          baseMigrated.marketingLeads = mergeById([], baseMigrated.marketingLeads, recentTbMap, 'marketingLead');
          baseMigrated.failureReasons = mergeById([], baseMigrated.failureReasons, recentTbMap, 'failureReason');
          baseMigrated.calendarReminders = mergeById([], baseMigrated.calendarReminders, recentTbMap, 'calendarReminder');
          baseMigrated.materialGroups = mergeMaterialGroupsSmart([], baseMigrated.materialGroups, recentTbMap);
          appData = baseMigrated;
          if (parsed.settings) applyImportedSettings(parsed.settings, true);
          showToast('تم استبدال واستعادة النسخة الموثّقة بنجاح');
        }
        await restoreExcelPayloadsFromBackup(parsed);
        const flushRes = await flushDirtyRows({ markUserEdited: true });
        await writeExternalMetaMarker();
        if (flushRes && !flushRes.ok) {
          showToast('تم التحميل محلياً وستُعاد مزامنة المجلد المستقل تلقائياً');
        }
        refreshAllViewsAfterStorageChange();
      },
      { confirmText: isMerge ? 'تنفيذ الدمج' : 'تأكيد الاستبدال', tone: isMerge ? 'emerald' : 'red' }
    );
  } catch (e) {
    handleAppError('confirmAndProcessBackupText', e, {
      notifyUser: true,
      fallbackMsg: (e && e.userMsg) || 'ملف غير صالح أو تالف التوقيع — تم رفض الاستيراد'
    });
  }
}

function importBackup(ev, mode = 'replace') {
  const file = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
  if (!file) return;
  if (file.size > 64 * 1024 * 1024) {
    ev.target.value = '';
    return showToast('حجم ملف النسخة كبير جداً عن الحد المسموح (64 MB)');
  }
  const reader = new FileReader();
  reader.onload = () => {
    confirmAndProcessBackupText(reader.result, mode);
  };
  reader.onerror = () => {
    handleAppError('importBackup:FileReader', reader.error || new Error('File read error'), { notifyUser: true, fallbackMsg: 'تعذر قراءة الملف المختار' });
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function clearAppMemoryCaches() {
  if (typeof _loadedExcelCache !== 'undefined' && _loadedExcelCache.clear) _loadedExcelCache.clear();
  clearStreamUrlCache();
  for (const [, url] of _objectUrlCache.entries()) {
    try { URL.revokeObjectURL(url); } catch (e) { handleAppError('clearAppMemoryCaches', e); }
  }
  _objectUrlCache.clear();
  if (typeof invalidateCatalogIndex === 'function') invalidateCatalogIndex();
  updateStorageStatusUI();
  showToast('تم تنظيف ذاكرة المعاينة المؤقتة (بياناتك محفوظة بأمان)');
}

function resetDemoData() {
  confirmAction('إعادة البيانات الافتراضية', 'سيتم استبدال السجلات الحالية بالبيانات الافتراضية المبدئية. هل أنت متأكد تماماً؟', async () => {
    if (typeof _loadedExcelCache !== 'undefined' && _loadedExcelCache.clear) _loadedExcelCache.clear();
    clearStreamUrlCache();
    appData = migrateData(null, true);
    await flushDirtyRows({ markUserEdited: true });
    await writeExternalMetaMarker();
    refreshAllViewsAfterStorageChange();
    showToast('تمت إعادة البيانات الافتراضية');
  });
}
