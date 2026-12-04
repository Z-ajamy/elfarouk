// Elfarouk Egypt v4 — Independent Uninstall-Safe Storage Engine
// • Primary store on Android: external Documents/ElfaroukEgypt/ (or user-selected SAF folder) via ElfaroukNative
// • Strict Non-Overwrite on Startup/Reinstall: reads existing external data as-is without overwriting or resurrecting demo rows
// • Zero-RAM media streaming via LocalMediaServer + lazy Excel payload loading + serialized row-level commits

const CURRENT_SCHEMA_VERSION = 4;
const THEME_KEY = 'elfarouk_theme';
const EXT_ROOT = 'ElfaroukEgypt';
const APP_DB_NAME = 'elfarouk_prod_db_v4';
const LEGACY_DB_NAME = 'elfarouk_prod_db_v3';
const TABLES = ['nodes', 'materialGroups', 'pricingNodes', 'clientStatuses', 'clients', 'portfolio'];

let appData = null;
let _coreDbPromise = null;
let _saveTimer = null;
let _flushQueue = Promise.resolve();
const _dirtyTables = new Set();
let _lastHeaderBadgeState = '';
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

/* ==================== INDEXEDDB CORE (WEB FALLBACK + FAST MIRROR CACHE) ==================== */
function openCoreDB() {
  if (_coreDbPromise) return _coreDbPromise;
  _coreDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(APP_DB_NAME, 1);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      TABLES.forEach(t => {
        if (!db.objectStoreNames.contains(t)) db.createObjectStore(t, { keyPath: 'id' });
      });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _coreDbPromise;
}

async function idbGetAll(table) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readonly');
      const req = tx.objectStore(table).getAll();
      req.onsuccess = () => res(req.result || []);
      req.onerror = () => res([]);
    });
  } catch (e) { return []; }
}

async function idbPutRow(table, row) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).put(row);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
}

async function idbDeleteRow(table, id) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).delete(id);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
}

async function idbClearTable(table) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction(table, 'readwrite');
      tx.objectStore(table).clear();
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
}

async function idbGetMeta(key) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get(key);
      req.onsuccess = () => res(req.result ? req.result.value : null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function idbSetMeta(key, value) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put({ key, value });
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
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
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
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
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
}

async function saveBlobToIDB(key, blob) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put(blob, key);
      tx.oncomplete = () => res(true);
      tx.onerror = (ev) => {
        const err = ev && ev.target ? ev.target.error : null;
        if (err && err.name === 'QuotaExceededError' && typeof showToast === 'function') {
          showToast('مساحة تخزين المتصفح ممتلئة — يُنصح بالتخزين المستقل');
        }
        res(false);
      };
    });
  } catch (e) { return false; }
}

async function getBlobFromIDB(key) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('blobs', 'readonly');
      const req = tx.objectStore('blobs').get(key);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function deleteBlobFromIDB(key) {
  if (!key) return;
  try {
    const db = await openCoreDB();
    await new Promise((res) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').delete(key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) {}
}

async function readLegacyV3IDBIfAny() {
  try {
    if (indexedDB.databases) {
      const list = await indexedDB.databases();
      if (!list.some(d => d.name === LEGACY_DB_NAME)) return null;
    } else {
      return null;
    }
    const db = await new Promise((res, rej) => {
      const req = indexedDB.open(LEGACY_DB_NAME);
      req.onupgradeneeded = (e) => {
        if (e.oldVersion === 0) { try { e.target.transaction.abort(); } catch (err) {} }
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
    return null;
  }
}

/* ==================== WEB FILE SYSTEM ACCESS API (DESKTOP INDEPENDENT FOLDER) ==================== */
async function ensureWebDirPermission(handle, writable = false) {
  if (!handle) return false;
  try {
    const opts = { mode: writable ? 'readwrite' : 'read' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    if ((await handle.requestPermission(opts)) === 'granted') return true;
  } catch (e) {}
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
  } catch (e) { return null; }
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
    return true;
  } catch (e) { return false; }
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
    return true;
  } catch (e) { return false; }
}

async function webFsDeleteFile(rootHandle, relPath) {
  try {
    const parts = relPath.split('/').filter(Boolean);
    const fileName = parts.pop();
    const dir = await getWebSubDir(rootHandle, parts, false);
    await dir.removeEntry(fileName);
    return true;
  } catch (e) { return false; }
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
                out.tables[t].push(JSON.parse(txt));
                out.foundAny = true;
              }
            } catch (e) {}
          }
        }
      } catch (e) {}
    }

    if (!out.foundAny) {
      const leg = await webFsReadText(rootHandle, 'db.json');
      if (leg) { out.legacyDbJson = leg; out.foundAny = true; }
    }
  } catch (e) {}
  return out;
}

/* ==================== EXTERNAL RECORD & META I/O ABSTRACTION ==================== */
async function writeRecordToExternal(table, row) {
  if (!row || !row.id) return false;
  const relPath = `records/${table}/${row.id}.json`;
  const payload = JSON.stringify(row);
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try {
      const res = await native.writeExternalText({ relPath, data: payload });
      return !!(res && res.ok);
    } catch (e) { return false; }
  }
  if (_webDirHandle) {
    return await webFsWriteText(_webDirHandle, relPath, payload);
  }
  return false;
}

async function deleteRecordFromExternal(table, id) {
  if (!id) return false;
  const relPath = `records/${table}/${id}.json`;
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try { await native.deleteExternalFile({ relPath }); return true; } catch (e) { return false; }
  }
  if (_webDirHandle) {
    return await webFsDeleteFile(_webDirHandle, relPath);
  }
  return false;
}

function collectAppSettingsForBackup() {
  let officeWaPhone = '';
  let theme = 'light';
  let musicLinks = [];
  try { officeWaPhone = localStorage.getItem('elfarouk_office_wa') || ''; } catch (e) {}
  try { theme = localStorage.getItem(THEME_KEY) || 'light'; } catch (e) {}
  try {
    const rawMusic = localStorage.getItem('elfarouk_music_links');
    if (rawMusic) {
      const arr = JSON.parse(rawMusic);
      if (Array.isArray(arr)) musicLinks = arr;
    }
  } catch (e) {}
  return { officeWaPhone, theme, musicLinks };
}

function applyImportedSettings(settingsObj, overwriteExisting = false) {
  if (!settingsObj || typeof settingsObj !== 'object') return;
  if (settingsObj.officeWaPhone) {
    try {
      const cur = localStorage.getItem('elfarouk_office_wa') || '';
      if (overwriteExisting || !cur) {
        const cleanWa = String(settingsObj.officeWaPhone).trim();
        localStorage.setItem('elfarouk_office_wa', cleanWa);
        idbSetMeta('officeWaPhone', cleanWa).catch(() => {});
      }
    } catch (e) {}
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
    } catch (e) {}
  }
  if (Array.isArray(settingsObj.musicLinks) && settingsObj.musicLinks.length) {
    try {
      const rawCur = localStorage.getItem('elfarouk_music_links');
      const curArr = rawCur ? JSON.parse(rawCur) : [];
      if (overwriteExisting || !Array.isArray(curArr) || !curArr.length) {
        localStorage.setItem('elfarouk_music_links', JSON.stringify(settingsObj.musicLinks));
      } else {
        const seen = new Set(curArr.map(x => x && x.url).filter(Boolean));
        const merged = [...curArr];
        settingsObj.musicLinks.forEach(x => {
          if (x && x.url && !seen.has(x.url)) {
            seen.add(x.url);
            merged.push(x);
          }
        });
        localStorage.setItem('elfarouk_music_links', JSON.stringify(merged));
      }
      if (typeof renderMusicFabMenu === 'function') renderMusicFabMenu();
    } catch (e) {}
  }
}

async function writeExternalMetaMarker() {
  const meta = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appId: 'com.elfaroukegypt.app',
    initialized: true,
    updatedAt: Date.now(),
    settings: collectAppSettingsForBackup()
  };
  const data = JSON.stringify(meta, null, 2);
  const native = getNativePlugin();
  if (native && _storageStatus.activeMode !== 'none') {
    try { await native.writeExternalText({ relPath: 'meta.json', data }); } catch (e) {}
  } else if (_webDirHandle) {
    await webFsWriteText(_webDirHandle, 'meta.json', data);
  }
}

/* ==================== ROW HASHING & INCREMENTAL COMMITS ==================== */
function snapshotRowHashes() {
  TABLES.forEach(t => {
    const m = new Map();
    (appData[t] || []).forEach(row => {
      if (row && row.id) m.set(row.id, JSON.stringify(row));
    });
    _rowHashes[t] = m;
  });
}

async function mirrorAppDataToIDB() {
  if (!appData) return;
  for (const t of TABLES) {
    await idbReplaceTableRows(t, appData[t] || []);
  }
}

function flushDirtyRows(options = {}) {
  const task = _flushQueue.then(() => _performFlushDirtyRows(options));
  _flushQueue = task.catch(() => {});
  return task;
}

async function _performFlushDirtyRows(options = {}) {
  if (!appData) return;
  const { markUserEdited = true, skipExternal = false, useDirtySet = false } = options;
  const canWriteExternal = !skipExternal && (
    (getNativePlugin() && _storageStatus.activeMode !== 'none') || !!_webDirHandle
  );

  let targetTables = TABLES;
  if (useDirtySet && _dirtyTables.size > 0) {
    targetTables = Array.from(_dirtyTables).filter(t => TABLES.includes(t));
    _dirtyTables.clear();
  } else {
    _dirtyTables.clear();
  }
  if (!targetTables.length) targetTables = TABLES;

  let changedCount = 0;
  for (const t of targetTables) {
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

    if (toPut.length) {
      await idbPutBatch(t, toPut.map(x => x.row));
      for (let i = 0; i < toPut.length; i++) {
        const { row, serialized } = toPut[i];
        if (canWriteExternal) await writeRecordToExternal(t, row);
        prevMap.set(row.id, serialized);
        changedCount++;
      }
    }

    for (const oldId of Array.from(prevMap.keys())) {
      if (!currIds.has(oldId)) {
        await idbDeleteRow(t, oldId);
        if (canWriteExternal) await deleteRecordFromExternal(t, oldId);
        prevMap.delete(oldId);
        changedCount++;
      }
    }
  }

  if (changedCount > 0) {
    if (markUserEdited) {
      await idbSetMeta('localUserEdited', true);
      if (!canWriteExternal && isNativeAndroid()) {
        await idbSetMeta('pendingExternalSync', true);
      } else if (canWriteExternal) {
        await idbSetMeta('pendingExternalSync', false);
        await writeExternalMetaMarker();
      }
    }
    updateStorageStatusUI(changedCount);
  }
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
  _saveTimer = setTimeout(() => { flushDirtyRows({ markUserEdited: true, useDirtySet: true }); }, 200);
}

/* ==================== MEDIA & EXCEL BINARY PERSISTENCE ==================== */
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const str = String(r.result || '');
      resolve(str.includes(',') ? str.split(',')[1] : str);
    };
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

async function saveMediaBinary(key, blob, ext = 'jpg', subFolder = 'media') {
  const cleanExt = String(ext || 'jpg').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'bin';
  const relPath = `${subFolder}/${key}.${cleanExt}`;
  const native = getNativePlugin();

  if (native) {
    try {
      const b64 = await blobToBase64(blob);
      const res = await native.saveBase64Media({ relPath, base64: b64 });
      if (res && res.ok) {
        if (res.streamUrl) cacheStreamUrl(relPath, res.streamUrl);
        return { filePath: relPath, blobKey: key, size: res.size || blob.size || 0 };
      }
    } catch (e) {}
  }

  if (_webDirHandle) {
    const ok = await webFsWriteBlob(_webDirHandle, relPath, blob);
    if (ok) {
      await saveBlobToIDB(key, blob);
      return { filePath: relPath, blobKey: key, size: blob.size || 0 };
    }
  }

  await saveBlobToIDB(key, blob);
  return { filePath: '', blobKey: key, size: blob.size || 0 };
}

async function deleteMediaBinaryFiles(m) {
  if (!m) return;
  const native = getNativePlugin();
  const paths = [m.filePath, m.thumbPath, m.rawFilePath, m.excelRelPath].filter(Boolean);
  for (const p of paths) {
    _streamUrlCache.delete(p);
    if (native) {
      try { await native.deleteExternalFile({ relPath: p }); } catch (e) {}
    } else if (_webDirHandle) {
      await webFsDeleteFile(_webDirHandle, p);
    }
  }
  const keys = [m.blobKey, m.thumbBlobKey, m.sheetsBlobKey, m.rawBlobKey].filter(Boolean);
  for (const k of keys) {
    if (_objectUrlCache.has(k)) {
      try { URL.revokeObjectURL(_objectUrlCache.get(k)); } catch (e) {}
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
        try { URL.revokeObjectURL(oldVal); } catch (e) {}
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
    } catch (e) {}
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
    } catch (e) {}
  }
  return '';
}

const _MAX_OBJECT_URL_CACHE = 80;
function cacheObjectUrl(key, url) {
  if (!key || !url) return;
  if (_objectUrlCache.size >= _MAX_OBJECT_URL_CACHE && !_objectUrlCache.has(key)) {
    const oldestKey = _objectUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      try { URL.revokeObjectURL(_objectUrlCache.get(oldestKey)); } catch (e) {}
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

  // 1. Native LocalMediaServer / WebFS stream URL (zero RAM copy + 64-bit seeking!)
  if (m.filePath) {
    const streamUrl = await resolveExternalPathUrl(m.filePath);
    if (streamUrl) return { url: streamUrl, revoke: false };
  }

  // 2. IndexedDB blob store (Web fallback)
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

  // 3. Inline fallback (legacy records)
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
    await native.writeExternalText({ relPath: excelRelPath, data: sheetsJson });
    if (rawUint8Array) {
      const rawBlob = new Blob([rawUint8Array], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const b64 = await blobToBase64(rawBlob);
      await native.saveBase64Media({ relPath: rawRelPath, base64: b64 });
    }
  } else if (_webDirHandle) {
    await webFsWriteText(_webDirHandle, excelRelPath, sheetsJson);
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
      if (res && res.found && res.data) return JSON.parse(res.data);
    } catch (e) {}
  }
  if (node.excelRelPath && _webDirHandle) {
    const txt = await webFsReadText(_webDirHandle, node.excelRelPath);
    if (txt) { try { return JSON.parse(txt); } catch (e) {} }
  }
  if (node.sheetsBlobKey) {
    const blob = await getBlobFromIDB(node.sheetsBlobKey);
    if (blob) {
      try { return JSON.parse(await blob.text()); } catch (e) {}
    }
  }
  return [];
}

/* ==================== MIGRATION & STRICT NON-OVERWRITE INITIALIZATION ==================== */
function migrateData(parsed, isBrandNew = false) {
  const fresh = JSON.parse(JSON.stringify(DEFAULT_DATA));
  if (isBrandNew || !parsed || typeof parsed !== 'object') {
    fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
    return fresh;
  }
  // CRITICAL: Preserve existing arrays even if empty (e.g., user deleted demo items)!
  // Only populate missing table keys on schema upgrades.
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: Array.isArray(parsed.nodes) ? parsed.nodes : fresh.nodes,
    materialGroups: Array.isArray(parsed.materialGroups) ? parsed.materialGroups : fresh.materialGroups,
    pricingNodes: Array.isArray(parsed.pricingNodes) ? parsed.pricingNodes : fresh.pricingNodes,
    clientStatuses: Array.isArray(parsed.clientStatuses) ? parsed.clientStatuses : fresh.clientStatuses,
    clients: Array.isArray(parsed.clients) ? parsed.clients : fresh.clients,
    portfolio: Array.isArray(parsed.portfolio) ? parsed.portfolio : fresh.portfolio
  };
}

function parseExternalScanResult(scanRes) {
  if (!scanRes || !scanRes.foundAny) return null;
  if (scanRes.metaJson && scanRes.metaJson.trim()) {
    try {
      const meta = JSON.parse(scanRes.metaJson);
      if (meta && meta.settings) applyImportedSettings(meta.settings, false);
    } catch (e) {}
  }
  if (scanRes.legacyDbJson && scanRes.legacyDbJson.trim()) {
    try {
      const leg = JSON.parse(scanRes.legacyDbJson);
      if (leg && typeof leg === 'object') {
        if (leg.settings) applyImportedSettings(leg.settings, false);
        return migrateData(leg, false);
      }
    } catch (e) {}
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
    // Mark only items missing/newer vs external as dirty
    await idbSetMeta('pendingExternalSync', false);
    await flushDirtyRows({ markUserEdited: true });
    showToast('تم دمج البيانات بذكاء مع الحفاظ على السجلات والمشاريع والمواد');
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

  if (native) {
    try {
      const st = await native.getStorageStatus();
      _storageStatus = {
        ...st,
        permissionPending: st.activeMode === 'none'
      };
    } catch (e) {
      _storageStatus = { isNative: true, activeMode: 'none', permissionPending: true, externalPath: 'Documents/ElfaroukEgypt' };
    }

    if (_storageStatus.activeMode === 'none') {
      // CRITICAL: Permission not granted yet.
      // NEVER write defaults to external folder and NEVER overwrite!
      appData = localState.hasAnyLocal ? localState.data : migrateData(null, true);
      snapshotRowHashes();
      updateStorageStatusUI();
      setTimeout(() => showStoragePermissionPromptBanner(true), 250);
      return;
    }

    // External storage IS accessible -> SCAN FIRST!
    try {
      const scanRes = await native.scanExternalAll();
      const extData = parseExternalScanResult(scanRes);

      if (extData) {
        _storageStatus.hasExternalData = true;
        // EXISTING DATA FOUND IN EXTERNAL FOLDER!
        // STRICT RULE: Read existing data and NEVER overwrite it on load!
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

      // External folder is TRULY EMPTY (no meta.json, no records, no db.json)
      if (localState.hasAnyLocal) {
        appData = localState.data;
        // Seed external with existing local data
        _rowHashes && TABLES.forEach(t => _rowHashes[t].clear());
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
      // Safe fallback: read local without touching external
      appData = localState.hasAnyLocal ? localState.data : migrateData(null, true);
      snapshotRowHashes();
      updateStorageStatusUI();
      return;
    }
  }

  // ==================== WEB / DESKTOP BROWSER MODE ====================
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
  } catch (e) {}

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
        // Folder empty -> persist current data cleanly
        TABLES.forEach(t => _rowHashes[t].clear());
        await flushDirtyRows({ markUserEdited: localEdited });
        await writeExternalMetaMarker();
        updateStorageStatusUI();
        showToast('تم تفعيل المجلد المستقل الدائم بنجاح');
      }
    } else {
      _storageStatus = { ...st, permissionPending: st.activeMode === 'none' };
      updateStorageStatusUI();
    }
  } catch (e) {} finally {
    _recheckingResume = false;
  }
}

async function requestIndependentStorageAccess() {
  const native = getNativePlugin();
  if (!native) {
    return linkWebExternalFolder();
  }
  try {
    const st = await native.requestStorageAccess();
    if (st && st.activeMode && st.activeMode !== 'none') {
      await recheckStorageOnResume();
    }
  } catch (e) {
    showToast('تعذر فتح إعدادات الصلاحيات');
  }
}

async function pickCustomExternalFolder() {
  const native = getNativePlugin();
  if (!native) {
    return linkWebExternalFolder();
  }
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
    showToast('تعذر اختيار المجلد');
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
    if (e && e.name !== 'AbortError') showToast('تعذر ربط المجلد');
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
  const badgeStateKey = needsPerm ? 'perm' : (isIndependent ? 'ind' : 'web');

  if (headerPill && _lastHeaderBadgeState !== badgeStateKey) {
    _lastHeaderBadgeState = badgeStateKey;
    if (needsPerm) {
      headerPill.className = 'h-9 px-2.5 rounded-xl bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1.5 text-[11px] font-extrabold animate-pulse';
      headerPill.innerHTML = '<span class="w-2 h-2 rounded-full bg-amber-500"></span><span>تفعيل الحفظ المستقل</span>';
    } else if (isIndependent) {
      headerPill.className = 'h-9 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 flex items-center gap-1.5 text-[11px] font-bold';
      headerPill.innerHTML = '<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span class="hidden sm:inline">تخزين مستقل</span>';
    } else {
      headerPill.className = 'h-9 px-2.5 rounded-xl bg-zinc-900 dark:bg-red-600 text-white flex items-center gap-1.5 text-[11px] font-bold';
      headerPill.innerHTML = '<i data-lucide="hard-drive-download" class="w-4 h-4"></i><span class="hidden sm:inline">نسخ احتياطي</span>';
      renderLucide(headerPill);
    }
  }

  const isBackupTabActive = (typeof activeTab !== 'undefined' && activeTab === 'backup');
  if (!isBackupTabActive) return;

  if (badge) {
    if (needsPerm) {
      badge.textContent = 'يتطلب صلاحية المجلد الدائم';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300';
    } else if (isIndependent) {
      badge.textContent = _storageStatus.activeMode === 'saf' ? 'مجلد خارجي (SAF)' : 'تخزين مستقل دائم';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300';
    } else {
      badge.textContent = 'متصفح (IndexedDB)';
      badge.className = 'text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300';
    }
  }

  if (info && lastChangedCount > 0) {
    info.textContent = `تم حفظ ${lastChangedCount} سجل معدّل فقط — ${new Date().toLocaleTimeString('ar-EG')}`;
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
      } catch (e) {}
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
      ${native ? `<div class="col-span-2 sm:col-span-4 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl border border-zinc-200/80 dark:border-zinc-700 flex items-center justify-between text-[11px]">
        <span class="text-zinc-500">ملفات الميديا والشيتات بالمجلد المستقل:</span>
        <strong class="text-zinc-900 dark:text-white">${mediaCount} ملف (${mediaBytesLabel})</strong>
      </div>` : ''}
    `;
  }
}

/* ==================== EXPORT & IMPORT ==================== */
function clearStreamUrlCache() {
  for (const val of _streamUrlCache.values()) {
    if (typeof val === 'string' && val.startsWith('blob:')) {
      try { URL.revokeObjectURL(val); } catch (e) {}
    }
  }
  _streamUrlCache.clear();
}

function getBackupDateStamp() {
  if (typeof localDateStr === 'function') return localDateStr();
  return new Date().toISOString().slice(0, 10);
}

async function exportBackup(saveLocalOnly = false) {
  const native = getNativePlugin();
  if (saveLocalOnly && native && _storageStatus.activeMode === 'none') {
    showToast('فعّل صلاحية مجلد Documents أو اختر مجلداً خارجياً أولاً للحفظ بداخله');
    requestIndependentStorageAccess();
    return;
  }

  showToast('جاري تجهيز النسخة الاحتياطية...');
  const excelPayloads = {};
  const pricingList = (appData && Array.isArray(appData.pricingNodes)) ? appData.pricingNodes : [];
  for (let i = 0; i < pricingList.length; i++) {
    const pn = pricingList[i];
    if (pn && pn.type === 'excel_item' && pn.id) {
      try {
        const sheets = await loadExcelPayload(pn);
        if (Array.isArray(sheets) && sheets.length) excelPayloads[pn.id] = sheets;
      } catch (e) {}
    }
  }

  const payload = {
    app: 'ElfaroukEgypt',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: collectAppSettingsForBackup(),
    nodes: appData.nodes || [],
    materialGroups: appData.materialGroups || [],
    pricingNodes: appData.pricingNodes || [],
    excelPayloads,
    clientStatuses: appData.clientStatuses || [],
    clients: appData.clients || [],
    portfolio: appData.portfolio || []
  };
  const jsonStr = JSON.stringify(payload, null, 2);
  const stamp = getBackupDateStamp();
  const fileName = saveLocalOnly
    ? `elfarouk_backup_${stamp}_${Date.now().toString().slice(-4)}.json`
    : `elfarouk_backup_${stamp}.json`;

  if (saveLocalOnly) {
    if (native && _storageStatus.activeMode !== 'none') {
      try {
        const res = await native.writeExternalText({ relPath: `backups/${fileName}`, data: jsonStr });
        if (res && res.ok) {
          await writeExternalMetaMarker();
          showToast(`تم حفظ النسخة في backups/${fileName}`);
          return;
        }
      } catch (e) {}
    } else if (_webDirHandle) {
      const ok = await webFsWriteText(_webDirHandle, `backups/${fileName}`, jsonStr);
      if (ok) {
        await writeExternalMetaMarker();
        showToast(`تم حفظ النسخة في backups/${fileName}`);
        return;
      }
    }
  }

  if (native && !saveLocalOnly) {
    try {
      await native.exportTextViaShare({ fileName, data: jsonStr, mimeType: 'application/json' });
      showToast('تم حفظ وتصدير النسخة الاحتياطية');
      return;
    } catch (e) {}
  }

  const fs = getCapPlugin('Filesystem');
  const share = getCapPlugin('Share');
  if (fs && share && !saveLocalOnly) {
    try {
      const written = await fs.writeFile({ path: fileName, data: jsonStr, directory: 'CACHE', encoding: 'utf8' });
      await share.share({ title: fileName, url: written.uri, dialogTitle: 'مشاركة أو حفظ النسخة الاحتياطية' });
      return;
    } catch (e) {}
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const file = new File([blob], fileName, { type: 'application/json' });
  if (!saveLocalOnly && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ title: fileName, files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast('تم تصدير النسخة الاحتياطية');
}

async function shareOrDownloadWorkbook(wb, fileName, shareTitle, shareText) {
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const native = getNativePlugin();
  if (native && native.saveBase64Media && native.shareExternalFile) {
    try {
      const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
      const relPath = `backups/${fileName}`;
      await native.saveBase64Media({ relPath, base64: b64 });
      await native.shareExternalFile({ relPath, text: shareText || shareTitle || fileName, title: shareTitle || fileName, mimeType: mime });
      showToast('تم تصدير ملف Excel بنجاح');
      return true;
    } catch (e) {}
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
  const prodRows = [['الاسم', 'النوع', 'المسار في الكتالوج', 'عدد الخامات المرتبطة', 'عدد المرفقات', 'الوصف']];
  nodes.forEach(n => {
    const pathTxt = typeof getCatalogPathText === 'function' ? getCatalogPathText(n.id) : n.name;
    prodRows.push([
      n.name || '',
      n.type === 'folder' ? 'مجلد' : 'منتج',
      pathTxt || '',
      Array.isArray(n.materialIds) ? n.materialIds.length : 0,
      Array.isArray(n.media) ? n.media.length : 0,
      n.desc || ''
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
    ['اسم العميل', 'الهاتف', 'المنطقة', 'الحالة', 'عدد المشاريع', 'المنتجات / الموديلات', 'إجمالي الفواتير', 'المدفوع', 'المتبقي', 'نسبة السداد %', 'عدد مراحل الدفع', 'رابط اللوكيشن']
  ];
  const paymentRows = [
    ['اسم العميل', 'الهاتف', 'المشروع', 'المرحلة', 'التاريخ', 'المبلغ', 'وسيلة الدفع', 'ملاحظة المرحلة']
  ];

  clients.forEach(c => {
    const s = typeof getClientPaymentSummary === 'function'
      ? getClientPaymentSummary(c)
      : { hasInvoice: false, invoice: 0, totalPaid: 0, remaining: 0, pct: 0, count: 0 };
    const projs = Array.isArray(c.projects) ? c.projects : [];
    const projModels = projs.length ? projs.map(p => p.name || p.model).filter(Boolean).join(' + ') : (c.model || '');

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
      c.mapsUrl || ''
    ]);

    if (projs.length) {
      projs.forEach(proj => {
        const chrono = [...(proj.payments || [])].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
        chrono.forEach((p, idx) => {
          paymentRows.push([
            c.name || '',
            c.phone || '',
            proj.name || '',
            idx + 1,
            p.date || '',
            Number(p.amount) || 0,
            p.method || '',
            p.note || ''
          ]);
        });
      });
    } else {
      const chrono = [...(c.payments || [])].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
      chrono.forEach((p, idx) => {
        paymentRows.push([
          c.name || '',
          c.phone || '',
          c.model || 'المشروع الأساسي',
          idx + 1,
          p.date || '',
          Number(p.amount) || 0,
          p.method || '',
          p.note || ''
        ]);
      });
    }
  });

  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!views'] = [{ rightToLeft: true }];
  wsSummary['!cols'] = [
    { wch: 24 }, { wch: 15 }, { wch: 16 }, { wch: 12 }, { wch: 12 },
    { wch: 28 }, { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 28 }
  ];
  const wsPayments = XLSX.utils.aoa_to_sheet(paymentRows);
  wsPayments['!views'] = [{ rightToLeft: true }];
  wsPayments['!cols'] = [
    { wch: 24 }, { wch: 15 }, { wch: 20 }, { wch: 10 }, { wch: 13 }, { wch: 14 }, { wch: 18 }, { wch: 30 }
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'العملاء والحسابات');
  XLSX.utils.book_append_sheet(wb, wsPayments, 'سجل الدفعات');

  const stamp = getBackupDateStamp();
  const fileName = `elfarouk_clients_payments_${stamp}.xlsx`;
  await shareOrDownloadWorkbook(wb, fileName, fileName, 'تقرير العملاء وسجل الدفعات — الفاروق إيجيبت');
}

function mergeById(existing, incoming) {
  const map = new Map((existing || []).filter(x => x && x.id).map(x => [x.id, x]));
  (incoming || []).forEach(item => {
    if (!item || !item.id) return;
    const prev = map.get(item.id);
    if (prev && prev.updatedAt && item.updatedAt && Number(prev.updatedAt) > Number(item.updatedAt)) {
      return;
    }
    map.set(item.id, item);
  });
  return Array.from(map.values());
}

function mergeUniqueStrings(arrA, arrB) {
  return Array.from(new Set([...(Array.isArray(arrA) ? arrA : []), ...(Array.isArray(arrB) ? arrB : [])].filter(Boolean)));
}

function mergeMaterialGroupsSmart(existingGroups, incomingGroups) {
  const map = new Map();
  (existingGroups || []).forEach(g => {
    if (!g || !g.id) return;
    map.set(g.id, { ...g, items: Array.isArray(g.items) ? [...g.items] : [] });
  });
  (incomingGroups || []).forEach(inc => {
    if (!inc || !inc.id) return;
    const prev = map.get(inc.id);
    if (!prev) {
      map.set(inc.id, { ...inc, items: Array.isArray(inc.items) ? [...inc.items] : [] });
      return;
    }
    const mergedItems = mergeById(prev.items, inc.items);
    const keepPrev = prev.updatedAt && inc.updatedAt && Number(prev.updatedAt) > Number(inc.updatedAt);
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.items = mergedItems;
    map.set(inc.id, base);
  });
  return Array.from(map.values());
}

function mergeProjectsSmart(existingProjs, incomingProjs) {
  const map = new Map();
  (existingProjs || []).forEach(p => {
    if (p && p.id) map.set(p.id, { ...p });
  });
  (incomingProjs || []).forEach(inc => {
    if (!inc || !inc.id) return;
    const prev = map.get(inc.id);
    if (!prev) {
      map.set(inc.id, { ...inc });
      return;
    }
    const keepPrev = prev.updatedAt && inc.updatedAt && Number(prev.updatedAt) > Number(inc.updatedAt);
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.payments = mergeById(prev.payments, inc.payments);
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

function mergeClientsSmart(existingClients, incomingClients) {
  const map = new Map();
  (existingClients || []).forEach(c => {
    if (c && c.id) map.set(c.id, { ...c });
  });
  (incomingClients || []).forEach(inc => {
    if (!inc || !inc.id) return;
    const prev = map.get(inc.id);
    if (!prev) {
      map.set(inc.id, { ...inc });
      return;
    }
    const keepPrev = prev.updatedAt && inc.updatedAt && Number(prev.updatedAt) > Number(inc.updatedAt);
    const base = keepPrev ? { ...inc, ...prev } : { ...prev, ...inc };
    base.logs = mergeById(prev.logs, inc.logs);
    base.pricingIds = mergeUniqueStrings(prev.pricingIds, inc.pricingIds);
    if (Array.isArray(prev.projects) || Array.isArray(inc.projects)) {
      base.projects = mergeProjectsSmart(prev.projects, inc.projects);
    }
    if (!Array.isArray(base.projects) || !base.projects.length) {
      base.payments = mergeById(prev.payments, inc.payments);
    }
    map.set(inc.id, base);
  });
  return Array.from(map.values());
}

function mergeAppDatasets(baseData, incomingData) {
  const b = baseData || {};
  const inc = incomingData || {};
  const merged = {
    nodes: mergeById(b.nodes, inc.nodes),
    materialGroups: mergeMaterialGroupsSmart(b.materialGroups, inc.materialGroups),
    pricingNodes: mergeById(b.pricingNodes, inc.pricingNodes),
    clientStatuses: mergeById(b.clientStatuses, inc.clientStatuses),
    clients: mergeClientsSmart(b.clients, inc.clients),
    portfolio: mergeById(b.portfolio, inc.portfolio)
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
      } catch (e) {}
    }
  }
}

function summarizeBackupPayload(parsed) {
  const prods = Array.isArray(parsed.nodes) ? parsed.nodes.length : 0;
  const mats = Array.isArray(parsed.materialGroups)
    ? parsed.materialGroups.reduce((acc, g) => acc + (g && Array.isArray(g.items) ? g.items.length : 0), 0)
    : 0;
  const pricing = Array.isArray(parsed.pricingNodes) ? parsed.pricingNodes.length : 0;
  const clients = Array.isArray(parsed.clients) ? parsed.clients.length : 0;
  const port = Array.isArray(parsed.portfolio) ? parsed.portfolio.length : 0;
  const dt = parsed.exportedAt ? String(parsed.exportedAt).slice(0, 10) : 'غير مسجل';
  return `تاريخ النسخة: ${dt}\n• الأقسام والمنتجات: ${prods}\n• الخامات: ${mats}\n• عناصر الأسعار: ${pricing}\n• العملاء: ${clients}\n• سابقة الأعمال: ${port}`;
}

async function triggerImportBackup(mode = 'replace') {
  const native = getNativePlugin();
  if (native && native.pickBackupJson) {
    try {
      const res = await native.pickBackupJson();
      if (!res || res.cancelled || !res.data) return;
      confirmAndProcessBackupText(res.data, mode);
      return;
    } catch (e) {
      showToast((e && e.message) ? e.message : 'تعذر قراءة ملف النسخة الاحتياطية');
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

function confirmAndProcessBackupText(rawText, mode = 'replace') {
  try {
    const parsed = JSON.parse(String(rawText || ''));
    if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.nodes) && !Array.isArray(parsed.clients) && !Array.isArray(parsed.materialGroups) && !Array.isArray(parsed.portfolio) && !Array.isArray(parsed.pricingNodes))) {
      showToast('ملف غير صالح: لا يحتوي على سجلات الفاروق إيجيبت');
      return;
    }
    const isMerge = mode === 'merge';
    const summary = summarizeBackupPayload(parsed);
    confirmAction(
      isMerge ? 'تأكيد الدمج الذكي للنسخة' : 'تأكيد استبدال البيانات بالكامل',
      `${summary}\n\n${isMerge
        ? 'سيتم دمج السجلات والمشاريع والدفعات والمواد بذكاء مع الاحتفاظ بالأحدث.'
        : 'تحذير: سيتم استبدال السجلات الحالية بمحتوى هذا الملف (الملفات والصور الخارجية تبقى كما هي).'}`,
      async () => {
        if (typeof _loadedExcelCache !== 'undefined' && _loadedExcelCache.clear) _loadedExcelCache.clear();
        if (isMerge) {
          const incomingNormalized = {
            nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [],
            materialGroups: Array.isArray(parsed.materialGroups) ? parsed.materialGroups : [],
            pricingNodes: Array.isArray(parsed.pricingNodes) ? parsed.pricingNodes : [],
            clientStatuses: Array.isArray(parsed.clientStatuses) ? parsed.clientStatuses : [],
            clients: Array.isArray(parsed.clients) ? parsed.clients : [],
            portfolio: Array.isArray(parsed.portfolio) ? parsed.portfolio : []
          };
          appData = mergeAppDatasets(appData, incomingNormalized);
          if (parsed.settings) applyImportedSettings(parsed.settings, false);
          showToast('تم دمج البيانات والمشاريع بنجاح');
        } else {
          clearStreamUrlCache();
          appData = migrateData(parsed, false);
          if (parsed.settings) applyImportedSettings(parsed.settings, true);
          showToast('تم استبدال واستعادة النسخة بنجاح');
        }
        await restoreExcelPayloadsFromBackup(parsed);
        await flushDirtyRows({ markUserEdited: true });
        await writeExternalMetaMarker();
        refreshAllViewsAfterStorageChange();
      },
      { confirmText: isMerge ? 'تنفيذ الدمج' : 'تأكيد الاستبدال', tone: isMerge ? 'emerald' : 'red' }
    );
  } catch (e) {
    showToast('تعذر قراءة ملف JSON — تأكد من سلامة الملف');
  }
}

function importBackup(ev, mode = 'replace') {
  const file = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    confirmAndProcessBackupText(reader.result, mode);
  };
  reader.onerror = () => {
    showToast('تعذر قراءة الملف المختار');
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function clearAppMemoryCaches() {
  if (typeof _loadedExcelCache !== 'undefined' && _loadedExcelCache.clear) _loadedExcelCache.clear();
  clearStreamUrlCache();
  for (const [, url] of _objectUrlCache.entries()) {
    try { URL.revokeObjectURL(url); } catch (e) {}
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
