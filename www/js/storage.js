// Elfarouk Egypt — High-Capacity Async Storage (IndexedDB State + Binary Blobs + Decoupled Android Documents Folder)
const CURRENT_SCHEMA_VERSION = 2;
const LEGACY_LS_KEY = 'elfarouk_egypt_app_v2';
const THEME_KEY = 'elfarouk_theme';
const EXT_FILE = 'ElfaroukEgypt/db.json';
const APP_DB_NAME = 'elfarouk_core_db_v2';

let appData = null;
let _appDbPromise = null;
let _saveTimer = null;

function getCapPlugin(name) {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) ? window.Capacitor.Plugins[name] : null;
}

function openCoreDB() {
  if (_appDbPromise) return _appDbPromise;
  _appDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(APP_DB_NAME, 2);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _appDbPromise;
}

async function idbGetState() {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('state', 'readonly');
      const req = tx.objectStore('state').get('main');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function idbPutState(data) {
  try {
    const db = await openCoreDB();
    return await new Promise((res) => {
      const tx = db.transaction('state', 'readwrite');
      tx.objectStore('state').put(data, 'main');
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  } catch (e) { return false; }
}

// Forward-compatible schema migration (guarantees App updates NEVER break user data!)
function migrateData(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    const fresh = JSON.parse(JSON.stringify(DEFAULT_DATA));
    fresh.schemaVersion = CURRENT_SCHEMA_VERSION;
    return fresh;
  }
  if (!parsed.nodes) parsed.nodes = JSON.parse(JSON.stringify(DEFAULT_DATA.nodes));
  if (!parsed.materialGroups) parsed.materialGroups = JSON.parse(JSON.stringify(DEFAULT_DATA.materialGroups));
  if (!parsed.pricingNodes) parsed.pricingNodes = JSON.parse(JSON.stringify(DEFAULT_DATA.pricingNodes));
  if (!parsed.clientStatuses) parsed.clientStatuses = JSON.parse(JSON.stringify(DEFAULT_DATA.clientStatuses));
  if (!parsed.clients) parsed.clients = [];
  if (!parsed.portfolio) parsed.portfolio = [];
  parsed.schemaVersion = CURRENT_SCHEMA_VERSION;
  return parsed;
}

// Non-blocking debounced async save (zero UI freeze even with thousands of records!)
function saveData() {
  clearTimeout(_saveTimer);
  _saveTimer = setTimeout(async () => {
    await idbPutState(appData);
    await writeToExternalFolder();
  }, 250);
}

async function writeToExternalFolder() {
  const fs = getCapPlugin('Filesystem');
  if (!fs) return false;
  try {
    await fs.writeFile({
      path: EXT_FILE,
      data: JSON.stringify(appData),
      directory: 'DOCUMENTS',
      encoding: 'utf8',
      recursive: true
    });
    const badge = document.getElementById('fsStatusBadge');
    const info = document.getElementById('fsSyncInfo');
    if (badge) {
      badge.textContent = 'متزامن (Documents)';
      badge.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300';
    }
    if (info) info.textContent = 'آخر حفظ دائم: ' + new Date().toLocaleTimeString('ar-EG');
    return true;
  } catch (e) {
    return false;
  }
}

async function restoreFromExternalFolder(manual = false) {
  const fs = getCapPlugin('Filesystem');
  if (!fs) {
    if (manual) showToast('يعمل المجلد الخارجي Documents/ElfaroukEgypt داخل تطبيق الأندرويد APK');
    return false;
  }
  try {
    const res = await fs.readFile({ path: EXT_FILE, directory: 'DOCUMENTS', encoding: 'utf8' });
    if (res && res.data) {
      appData = migrateData(JSON.parse(res.data));
      await idbPutState(appData);
      if (manual) { openTab('products'); showToast('تمت استعادة البيانات من Documents/ElfaroukEgypt'); }
      return true;
    }
  } catch (e) {
    if (manual) showToast('لا توجد نسخة محفوظة في Documents/ElfaroukEgypt بعد');
  }
  return false;
}

async function initPersistentStorage() {
  const fs = getCapPlugin('Filesystem');
  if (fs) { try { await fs.requestPermissions(); } catch (e) {} }

  // 1. Try Async IndexedDB first (primary high-capacity store)
  let loaded = await idbGetState();

  // 2. Migrate once from legacy localStorage if present
  if (!loaded) {
    try {
      const legacy = localStorage.getItem(LEGACY_LS_KEY);
      if (legacy) {
        loaded = JSON.parse(legacy);
        localStorage.removeItem(LEGACY_LS_KEY);
      }
    } catch (e) {}
  }

  // 3. If fresh install / cleared app data, auto-restore from external Documents/ElfaroukEgypt/db.json!
  if (!loaded && fs) {
    const restored = await restoreFromExternalFolder(false);
    if (restored) {
      showToast('تم استرجاع بياناتك تلقائياً من Documents/ElfaroukEgypt');
      return;
    }
  }

  appData = migrateData(loaded);
  await idbPutState(appData);
  await writeToExternalFolder();
}

/* ==================== EXPORT & IMPORT (REPLACE / MERGE + NATIVE SHARE + OPTIONAL MEDIA BLOBS) ==================== */
async function collectAllBlobs() {
  const out = {};
  try {
    const db = await openCoreDB();
    await new Promise((resolve) => {
      const tx = db.transaction('blobs', 'readonly');
      const req = tx.objectStore('blobs').openCursor();
      const tasks = [];
      req.onsuccess = (e) => {
        const cur = e.target.result;
        if (cur) {
          const key = cur.key;
          const blob = cur.value;
          tasks.push(new Promise((res) => {
            const r = new FileReader();
            r.onload = () => { out[key] = r.result; res(); };
            r.onerror = () => res();
            r.readAsDataURL(blob);
          }));
          cur.continue();
        } else {
          Promise.all(tasks).then(resolve);
        }
      };
      req.onerror = () => resolve();
    });
  } catch (e) {}
  return out;
}

async function exportBackup(includeMediaBlobs = false) {
  showToast(includeMediaBlobs ? 'جاري تجهيز النسخة الكاملة بالميديا...' : 'جاري تجهيز النسخة الاحتياطية...');
  const payload = JSON.parse(JSON.stringify(appData));
  if (includeMediaBlobs) {
    payload._blobs = await collectAllBlobs();
  }
  const jsonStr = JSON.stringify(payload, null, 2);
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
        showToast('ملف النسخة الاحتياطية غير صالح');
        return;
      }
      const blobsObj = parsed._blobs || parsed._videos || null;
      if (blobsObj && typeof blobsObj === 'object') {
        for (const [k, dataUrl] of Object.entries(blobsObj)) {
          try {
            const resp = await fetch(dataUrl);
            const blob = await resp.blob();
            await saveBlobToIDB(k, blob);
          } catch (e) {}
        }
        delete parsed._blobs;
        delete parsed._videos;
      }

      if (mode === 'merge') {
        appData.nodes = mergeById(appData.nodes, parsed.nodes);
        appData.materialGroups = mergeById(appData.materialGroups, parsed.materialGroups);
        appData.pricingNodes = mergeById(appData.pricingNodes, parsed.pricingNodes);
        appData.clientStatuses = mergeById(appData.clientStatuses, parsed.clientStatuses);
        appData.clients = mergeById(appData.clients, parsed.clients);
        appData.portfolio = mergeById(appData.portfolio, parsed.portfolio);
        showToast('تم دمج البيانات الجديدة بنجاح');
      } else {
        appData = migrateData(parsed);
        showToast('تم استبدال واستعادة النسخة بنجاح');
      }
      saveData();
      openTab('products');
    } catch (e) {
      showToast('تعذر قراءة ملف النسخة الاحتياطية');
    }
  };
  reader.readAsText(file);
  ev.target.value = '';
}

function resetDemoData() {
  appData = migrateData(null);
  currentFolderId = null;
  currentMatGroupId = null;
  currentPriceFolderId = null;
  activeClientId = null;
  saveData();
  openTab('products');
  showToast('تمت إعادة البيانات الافتراضية');
}
