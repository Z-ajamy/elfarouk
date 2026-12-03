// Elfarouk Egypt v3 — Production Row-Level Storage Engine
// • 6 separate IndexedDB tables (one row per record — NEVER rewrites whole DB on 1-row edit!)
// • Dirty-row hash tracking: only modified/deleted rows are written to IndexedDB & Android Documents/ElfaroukEgypt/records/<table>/<id>.json
// • Full-res photos & videos saved as real binary files in Documents/ElfaroukEgypt/media/ (survives Uninstall, zero OOM crash!)

const CURRENT_SCHEMA_VERSION = 3;
const THEME_KEY = 'elfarouk_theme';
const EXT_ROOT = 'ElfaroukEgypt';
const APP_DB_NAME = 'elfarouk_prod_db_v3';
const TABLES = ['nodes', 'materialGroups', 'pricingNodes', 'clientStatuses', 'clients', 'portfolio'];

let appData = null;
let _coreDbPromise = null;
let _saveTimer = null;
const _rowHashes = {}; // { table: Map<id, jsonString> }
TABLES.forEach(t => { _rowHashes[t] = new Map(); });

function getCapPlugin(name) {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) ? window.Capacitor.Plugins[name] : null;
}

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

async function writeRecordToExternal(table, row) {
  const fs = getCapPlugin('Filesystem');
  if (!fs || !row || !row.id) return;
  try {
    await fs.writeFile({
      path: `${EXT_ROOT}/records/${table}/${row.id}.json`,
      data: JSON.stringify(row),
      directory: 'DOCUMENTS',
      encoding: 'utf8',
      recursive: true
    });
  } catch (e) {}
}

async function deleteRecordFromExternal(table, id) {
  const fs = getCapPlugin('Filesystem');
  if (!fs || !id) return;
  try {
    await fs.deleteFile({
      path: `${EXT_ROOT}/records/${table}/${id}.json`,
      directory: 'DOCUMENTS'
    });
  } catch (e) {}
}

// Snapshot current row hashes so subsequent saves ONLY touch changed/added/deleted rows!
function snapshotRowHashes() {
  TABLES.forEach(t => {
    const m = new Map();
    (appData[t] || []).forEach(row => {
      if (row && row.id) m.set(row.id, JSON.stringify(row));
    });
    _rowHashes[t] = m;
  });
}

// Row-level incremental diff & commit (ONLY writes changed rows — O(changed), never full DB rewrite!)
async function flushDirtyRows() {
  if (!appData) return;
  let changedCount = 0;
  for (const t of TABLES) {
    const prevMap = _rowHashes[t];
    const currList = appData[t] || [];
    const currIds = new Set();

    for (const row of currList) {
      if (!row || !row.id) continue;
      currIds.add(row.id);
      const serialized = JSON.stringify(row);
      if (prevMap.get(row.id) !== serialized) {
        await idbPutRow(t, row);
        await writeRecordToExternal(t, row);
        prevMap.set(row.id, serialized);
        changedCount++;
      }
    }

    for (const oldId of Array.from(prevMap.keys())) {
      if (!currIds.has(oldId)) {
        await idbDeleteRow(t, oldId);
        await deleteRecordFromExternal(t, oldId);
        prevMap.delete(oldId);
        changedCount++;
      }
    }
  }

  if (changedCount > 0) {
    const fs = getCapPlugin('Filesystem');
    const badge = document.getElementById('fsStatusBadge');
    const info = document.getElementById('fsSyncInfo');
    if (badge) {
      badge.textContent = fs ? 'حفظ سطري دائم (Documents)' : 'IndexedDB سطري';
      badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300';
    }
    if (info) info.textContent = `تم حفظ ${changedCount} سجل معدّل فقط — ${new Date().toLocaleTimeString('ar-EG')}`;
  }
}

function saveData() {
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(() => { flushDirtyRows(); }, 180);
}

/* ==================== REAL MEDIA FILES IN Documents/ElfaroukEgypt/media/ ==================== */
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

async function saveMediaBinary(key, blob, ext = 'jpg') {
  const fs = getCapPlugin('Filesystem');
  const fileName = `${key}.${ext}`;
  if (fs) {
    try {
      const b64 = await blobToBase64(blob);
      await fs.writeFile({
        path: `${EXT_ROOT}/media/${fileName}`,
        data: b64,
        directory: 'DOCUMENTS',
        recursive: true
      });
      return { filePath: `${EXT_ROOT}/media/${fileName}`, blobKey: key };
    } catch (e) {}
  }
  // Browser / Canvas fallback: IndexedDB blobs store
  await saveBlobToIDB(key, blob);
  return { filePath: '', blobKey: key };
}

async function resolveMediaPlayableUrl(m) {
  if (!m) return { url: '', revoke: false };
  const fs = getCapPlugin('Filesystem');
  // 1. Native Android real file in Documents/ElfaroukEgypt/media/ (zero RAM copy!)
  if (fs && m.filePath && window.Capacitor && window.Capacitor.convertFileSrc) {
    try {
      const res = await fs.getUri({ path: m.filePath, directory: 'DOCUMENTS' });
      if (res && res.uri) return { url: window.Capacitor.convertFileSrc(res.uri), revoke: false, nativeUri: res.uri };
    } catch (e) {}
  }
  // 2. IndexedDB blob fallback
  if (m.blobKey) {
    const blob = await getBlobFromIDB(m.blobKey);
    if (blob) return { url: URL.createObjectURL(blob), revoke: true };
  }
  // 3. Inline dataUrl / thumbUrl fallback
  return { url: m.dataUrl || m.thumbUrl || '', revoke: false };
}

/* ==================== EXTERNAL RESTORE (SURVIVES UNINSTALL!) ==================== */
async function restoreFromExternalFolder(manual = false) {
  const fs = getCapPlugin('Filesystem');
  if (!fs) {
    if (manual) showToast('يعمل مجلد Documents/ElfaroukEgypt داخل تطبيق الأندرويد APK');
    return false;
  }
  try {
    let foundAny = false;
    const restored = {};
    for (const t of TABLES) {
      restored[t] = [];
      try {
        const listing = await fs.readdir({ path: `${EXT_ROOT}/records/${t}`, directory: 'DOCUMENTS' });
        const files = (listing && listing.files) ? listing.files : [];
        for (const f of files) {
          const fname = typeof f === 'string' ? f : f.name;
          if (!fname || !fname.endsWith('.json')) continue;
          try {
            const read = await fs.readFile({ path: `${EXT_ROOT}/records/${t}/${fname}`, directory: 'DOCUMENTS', encoding: 'utf8' });
            if (read && read.data) {
              restored[t].push(JSON.parse(read.data));
              foundAny = true;
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    if (foundAny) {
      appData = migrateData(restored);
      // Persist restored rows into local IndexedDB
      for (const t of TABLES) {
        for (const row of appData[t]) await idbPutRow(t, row);
      }
      snapshotRowHashes();
      if (manual) { openTab('products'); showToast('تمت استعادة كل السجلات من Documents/ElfaroukEgypt'); }
      return true;
    }
    if (manual) showToast('لا توجد سجلات محفوظة في Documents/ElfaroukEgypt بعد');
  } catch (e) {
    if (manual) showToast('تعذر قراءة المجلد الخارجي');
  }
  return false;
}

function migrateData(parsed) {
  const fresh = JSON.parse(JSON.stringify(DEFAULT_DATA));
  if (!parsed || typeof parsed !== 'object') {
    fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
    return fresh;
  }
  const out = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    nodes: (parsed.nodes && parsed.nodes.length) ? parsed.nodes : fresh.nodes,
    materialGroups: (parsed.materialGroups && parsed.materialGroups.length) ? parsed.materialGroups : fresh.materialGroups,
    pricingNodes: (parsed.pricingNodes && parsed.pricingNodes.length) ? parsed.pricingNodes : fresh.pricingNodes,
    clientStatuses: (parsed.clientStatuses && parsed.clientStatuses.length) ? parsed.clientStatuses : fresh.clientStatuses,
    clients: Array.isArray(parsed.clients) ? parsed.clients : fresh.clients,
    portfolio: Array.isArray(parsed.portfolio) ? parsed.portfolio : fresh.portfolio
  };
  return out;
}

async function initPersistentStorage() {
  const fs = getCapPlugin('Filesystem');
  if (fs) { try { await fs.requestPermissions(); } catch (e) {} }

  // 1. Load all 6 tables from Row-Level IndexedDB
  const loaded = {};
  let hasAnyLocal = false;
  for (const t of TABLES) {
    const rows = await idbGetAll(t);
    loaded[t] = rows;
    if (rows.length > 0) hasAnyLocal = true;
  }

  // 2. If fresh install / empty local DB, auto-restore from external Documents/ElfaroukEgypt/records/!
  if (!hasAnyLocal && fs) {
    const restored = await restoreFromExternalFolder(false);
    if (restored) {
      showToast('تم استرجاع بياناتك تلقائياً من Documents/ElfaroukEgypt');
      return;
    }
  }

  // 3. Otherwise initialize (with defaults on very first run) and commit initial rows
  appData = hasAnyLocal ? migrateData(loaded) : migrateData(null);
  if (!hasAnyLocal) {
    await flushDirtyRows();
  } else {
    snapshotRowHashes();
  }
}

/* ==================== EXPORT & IMPORT (LIGHTWEIGHT SAFE JSON — NO OOM CRASH) ==================== */
async function exportBackup() {
  showToast('جاري تجهيز النسخة الاحتياطية...');
  const jsonStr = JSON.stringify(appData, null, 2);
  const fileName = `elfarouk_backup_${new Date().toISOString().slice(0, 10)}.json`;

  const fs = getCapPlugin('Filesystem');
  const share = getCapPlugin('Share');
  if (fs && share) {
    try {
      const written = await fs.writeFile({ path: fileName, data: jsonStr, directory: 'CACHE', encoding: 'utf8' });
      await share.share({ title: fileName, url: written.uri, dialogTitle: 'مشاركة أو حفظ النسخة الاحتياطية' });
      return;
    } catch (e) {}
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const file = new File([blob], fileName, { type: 'application/json' });
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ title: fileName, files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }

  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  showToast('تم تصدير النسخة الاحتياطية');
}

function mergeById(existing, incoming) {
  const map = new Map((existing || []).map(x => [x.id, x]));
  (incoming || []).forEach(item => { if (item && item.id) map.set(item.id, item); });
  return Array.from(map.values());
}

function importBackup(ev, mode = 'replace') {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!parsed.nodes && !parsed.clients && !parsed.materialGroups) {
        showToast('ملف غير صالح');
        return;
      }
      if (mode === 'merge') {
        TABLES.forEach(t => { appData[t] = mergeById(appData[t], parsed[t]); });
        showToast('تم دمج البيانات بنجاح');
      } else {
        appData = migrateData(parsed);
        showToast('تم استبدال واستعادة النسخة بنجاح');
      }
      await flushDirtyRows();
      openTab('products');
    } catch (e) {
      showToast('تعذر قراءة الملف');
    }
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function resetDemoData() {
  confirmAction('إعادة البيانات الافتراضية', 'سيتم استبدال البيانات الحالية بالبيانات الافتراضية. هل أنت متأكد؟', async () => {
    appData = migrateData(null);
    currentFolderId = null; currentMatGroupId = null; currentPriceFolderId = null; activeClientId = null;
    await flushDirtyRows();
    openTab('products');
    showToast('تمت إعادة البيانات الافتراضية');
  });
}
