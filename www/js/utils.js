// Elfarouk Egypt — Shared Utilities, Error Diagnostics, Concurrency Guards & Trusted Hybrid Clock

const _APP_ERROR_LOG = [];
const _MAX_ERROR_LOG = 120;

const _ERROR_PATTERNS = [
  { code: 'STORAGE_FULL', test: /quota|enospc|disk\s*full|no\s*space|storage_full/i, userMsg: 'مساحة التخزين ممتلئة — حرّر مساحة ثم أعد المحاولة' },
  { code: 'PERMISSION_REVOKED', test: /permission|eacces|security|denied|saf|revoked|permission_revoked/i, userMsg: 'تم سحب صلاحية الوصول للمجلد أو الملفات — أعد التفعيل من الإعدادات' },
  { code: 'INTEGRITY_INVALID', test: /integrity|signature|tamper|corrupt|schema|prototype|invalid_json/i, userMsg: 'تعذر قبول الملف: البيانات تالفة أو غير موثوقة التوقيع' },
  { code: 'IO_VERIFICATION_FAILED', test: /verify|verification|zero_bytes|size_mismatch|io_failed|write_failed/i, userMsg: 'لم يتم التحقق من كتابة الملف على القرص — أُعيدت العملية لقائمة الانتظار' },
  { code: 'ABORTED', test: /aborterror|cancel/i, userMsg: '' }
];

function classifyAppError(err, fallbackCode = 'UNKNOWN') {
  if (!err) return { code: fallbackCode, message: 'Unknown error', userMsg: '' };
  if (typeof err === 'object' && err.appErrorCode) {
    const found = _ERROR_PATTERNS.find(p => p.code === err.appErrorCode);
    return {
      code: err.appErrorCode,
      message: err.message || err.appErrorCode,
      userMsg: err.userMsg || (found ? found.userMsg : '')
    };
  }
  const msg = String(err.message || err.name || err || '');
  for (let i = 0; i < _ERROR_PATTERNS.length; i++) {
    const p = _ERROR_PATTERNS[i];
    if (p.test.test(msg)) return { code: p.code, message: msg, userMsg: p.userMsg };
  }
  return { code: fallbackCode, message: msg, userMsg: '' };
}

function handleAppError(context, err, opts = {}) {
  const info = classifyAppError(err, opts.code || 'APP_ERROR');
  if (info.code === 'ABORTED' && !opts.logAborted) return info;
  const entry = {
    id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    context: String(context || 'app'),
    code: info.code,
    message: info.message.slice(0, 320),
    atMs: Date.now(),
    utcIso: new Date().toISOString()
  };
  _APP_ERROR_LOG.unshift(entry);
  if (_APP_ERROR_LOG.length > _MAX_ERROR_LOG) _APP_ERROR_LOG.length = _MAX_ERROR_LOG;
  if (typeof console !== 'undefined' && console.warn) {
    console.warn(`[Elfarouk:${entry.context}] ${entry.code}: ${entry.message}`);
  }
  if ((opts.notifyUser || info.code === 'STORAGE_FULL' || info.code === 'PERMISSION_REVOKED') && typeof showToast === 'function') {
    const txt = opts.fallbackMsg || info.userMsg || 'حدث خطأ أثناء تنفيذ العملية';
    if (txt) showToast(txt, 2600);
  }
  return info;
}

function getAppErrorDiagnostics() {
  return [..._APP_ERROR_LOG];
}

function createTypedError(code, message, userMsg = '') {
  const e = new Error(message || code);
  e.appErrorCode = code;
  if (userMsg) e.userMsg = userMsg;
  return e;
}

/* ==================== CONCURRENCY & ASYNC CONTEXT TOKENS ==================== */
const _asyncOpRegistry = new Map();
const _singleFlightMap = new Map();

function beginAsyncOp(channel, contextSnap = {}) {
  const seq = (_asyncOpRegistry.get(channel)?.seq || 0) + 1;
  const frozenSnap = Object.freeze({ ...contextSnap });
  const record = {
    channel: String(channel),
    token: `${channel}_${seq}_${Date.now()}`,
    seq,
    snapshot: frozenSnap,
    context: frozenSnap,
    startedAt: Date.now(),
    cancelled: false
  };
  _asyncOpRegistry.set(channel, record);
  return record;
}

function isAsyncOpValid(opRecord, expectedCheck = null) {
  if (!opRecord || opRecord.cancelled) return false;
  const cur = _asyncOpRegistry.get(opRecord.channel);
  if (!cur || cur.token !== opRecord.token) return false;
  if (typeof expectedCheck === 'function') return !!expectedCheck(opRecord.snapshot);
  return true;
}

function invalidateAsyncOp(channel) {
  const cur = _asyncOpRegistry.get(channel);
  if (cur) cur.cancelled = true;
}

async function runSingleFlight(lockKey, taskFn) {
  if (_singleFlightMap.has(lockKey)) {
    return { busy: true, skipped: true };
  }
  const p = (async () => {
    try {
      return await taskFn();
    } finally {
      _singleFlightMap.delete(lockKey);
    }
  })();
  _singleFlightMap.set(lockKey, p);
  return await p;
}

/* ==================== TRUSTED INTERNATIONAL TIME & HLC ENGINE ==================== */
const _TIME_ANCHOR_KEY = 'elfarouk_trusted_time_anchor_v1';
const _DEVICE_ID_KEY = 'elfarouk_device_uid_v1';

const _clockState = {
  deviceId: '',
  offsetMs: 0,
  maxSeenUtcMs: Date.now(),
  lastSyncUtcMs: 0,
  lastPerfMs: (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0,
  tamperDetected: false,
  source: 'local_monotonic',
  hlcMs: Date.now(),
  hlcCounter: 0
};

function getAppDeviceId() {
  if (_clockState.deviceId) return _clockState.deviceId;
  try {
    let d = localStorage.getItem(_DEVICE_ID_KEY);
    if (!d) {
      d = `dev_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(_DEVICE_ID_KEY, d);
    }
    _clockState.deviceId = d;
    return d;
  } catch (e) {
    handleAppError('deviceId', e);
    _clockState.deviceId = `dev_mem_${Date.now().toString(36)}`;
    return _clockState.deviceId;
  }
}

function loadTrustedClockAnchor() {
  try {
    const raw = localStorage.getItem(_TIME_ANCHOR_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object') return;
    const wallNow = Date.now();
    const maxSeen = Number(obj.maxSeenUtcMs) || 0;
    const savedOffset = Number(obj.offsetMs) || 0;
    if (Number.isFinite(savedOffset) && Math.abs(savedOffset) < 365 * 86400000) {
      _clockState.offsetMs = savedOffset;
    }
    if (maxSeen > _clockState.maxSeenUtcMs) {
      _clockState.maxSeenUtcMs = maxSeen;
    }
    if (obj.lastSyncUtcMs) _clockState.lastSyncUtcMs = Number(obj.lastSyncUtcMs) || 0;
    if (obj.source) _clockState.source = String(obj.source);
    if (wallNow + _clockState.offsetMs + 45000 < _clockState.maxSeenUtcMs) {
      _clockState.tamperDetected = true;
      _clockState.source = 'monotonic_tamper_guard';
    }
  } catch (e) {
    handleAppError('loadTrustedClockAnchor', e);
  }
}

function persistTrustedClockAnchor() {
  try {
    localStorage.setItem(_TIME_ANCHOR_KEY, JSON.stringify({
      offsetMs: _clockState.offsetMs,
      maxSeenUtcMs: _clockState.maxSeenUtcMs,
      lastSyncUtcMs: _clockState.lastSyncUtcMs,
      source: _clockState.source
    }));
  } catch (e) {
    handleAppError('persistTrustedClockAnchor', e);
  }
}

loadTrustedClockAnchor();

function nowTrustedMs() {
  const wallEstimate = Date.now() + _clockState.offsetMs;
  const elapsedDelta = (typeof performance !== 'undefined' && performance.now && _clockState.lastPerfMs > 0)
    ? Math.max(0, Math.round(performance.now() - _clockState.lastPerfMs))
    : 0;
  const monoFloor = (_clockState.lastSyncUtcMs > 0)
    ? (_clockState.lastSyncUtcMs + elapsedDelta)
    : _clockState.maxSeenUtcMs;

  if (wallEstimate + 45000 < _clockState.maxSeenUtcMs) {
    _clockState.tamperDetected = true;
  }
  const best = Math.max(wallEstimate, _clockState.maxSeenUtcMs, monoFloor);
  if (best > _clockState.maxSeenUtcMs) {
    _clockState.maxSeenUtcMs = best;
    if (best - (_clockState._lastPersistMs || 0) > 15000) {
      _clockState._lastPersistMs = best;
      persistTrustedClockAnchor();
    }
  }
  return best;
}

function nowTrustedIso() {
  return new Date(nowTrustedMs()).toISOString();
}

function nextHlcStamp() {
  const phys = nowTrustedMs();
  if (phys > _clockState.hlcMs) {
    _clockState.hlcMs = phys;
    _clockState.hlcCounter = 0;
  } else {
    _clockState.hlcCounter += 1;
  }
  return {
    hlcMs: _clockState.hlcMs,
    hlcCounter: _clockState.hlcCounter,
    deviceId: getAppDeviceId(),
    utcIso: new Date(_clockState.hlcMs).toISOString(),
    clockSkewFlag: !!_clockState.tamperDetected
  };
}

function observeRemoteHlc(remoteMs, remoteCounter = 0) {
  const rm = Number(remoteMs) || 0;
  const rc = Number(remoteCounter) || 0;
  if (rm <= 0) return;
  if (rm > _clockState.hlcMs) {
    _clockState.hlcMs = rm;
    _clockState.hlcCounter = rc;
  } else if (rm === _clockState.hlcMs && rc > _clockState.hlcCounter) {
    _clockState.hlcCounter = rc;
  }
  if (rm > _clockState.maxSeenUtcMs) {
    _clockState.maxSeenUtcMs = rm;
    persistTrustedClockAnchor();
  }
}

function compareHlcRecords(a, b) {
  const aMs = Number((a && (a.hlcMs || a.updatedAt || a.createdAt)) || 0);
  const bMs = Number((b && (b.hlcMs || b.updatedAt || b.createdAt)) || 0);
  if (aMs !== bMs) return aMs - bMs;
  const aCnt = Number((a && a.hlcCounter) || 0);
  const bCnt = Number((b && b.hlcCounter) || 0);
  if (aCnt !== bCnt) return aCnt - bCnt;
  return String((a && a.deviceId) || '').localeCompare(String((b && b.deviceId) || ''));
}

async function syncTrustedTime() {
  const native = getCapPlugin('ElfaroukNative');
  if (native && native.getTrustedTimeStatus) {
    try {
      const nt = await native.getTrustedTimeStatus();
      if (nt && nt.projectedUtcMs > 0) {
        if (nt.tamperDetected) _clockState.tamperDetected = true;
        if (nt.source && nt.source !== 'device_wall') {
          _clockState.offsetMs = nt.projectedUtcMs - Date.now();
          _clockState.lastSyncUtcMs = nt.projectedUtcMs;
          _clockState.lastPerfMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
          _clockState.source = String(nt.source);
        }
        observeRemoteHlc(nt.projectedUtcMs, 0);
        persistTrustedClockAnchor();
      }
    } catch (e) {
      handleAppError('syncTrustedTime:native', e);
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine !== false && typeof fetch === 'function') {
    const endpoints = ['https://www.google.com/generate_204', 'https://1.1.1.1/cdn-cgi/trace'];
    for (let i = 0; i < endpoints.length; i++) {
      const url = endpoints[i];
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const tm = ctrl ? setTimeout(() => ctrl.abort(), 3200) : null;
      try {
        const t0 = Date.now();
        const resp = await fetch(url, { method: 'HEAD', mode: 'cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
        const t1 = Date.now();
        const dateHdr = resp.headers ? resp.headers.get('date') : '';
        if (dateHdr) {
          const srvMs = Date.parse(dateHdr);
          if (Number.isFinite(srvMs) && srvMs > 1700000000000) {
            const estNow = srvMs + Math.round((t1 - t0) / 2);
            const drift = estNow - Date.now();
            _clockState.offsetMs = drift;
            _clockState.lastSyncUtcMs = estNow;
            _clockState.lastPerfMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : 0;
            _clockState.tamperDetected = Math.abs(drift) > 120000;
            _clockState.source = 'network_utc';
            if (native && native.anchorTrustedUtcTime) {
              native.anchorTrustedUtcTime({ trustedUtcMs: estNow, source: 'network_utc' }).catch((err) => handleAppError('anchorTrustedUtcTime', err));
            }
            observeRemoteHlc(estNow, 0);
            persistTrustedClockAnchor();
            if (tm) clearTimeout(tm);
            return { ok: true, trustedUtcMs: estNow, tamperDetected: _clockState.tamperDetected, source: 'network_utc' };
          }
        }
      } catch (e) {
        if (tm) clearTimeout(tm);
      } finally {
        if (tm) clearTimeout(tm);
      }
    }
  }
  return { ok: false, trustedUtcMs: nowTrustedMs(), tamperDetected: _clockState.tamperDetected, source: _clockState.source };
}

function getTrustedClockBadgeInfo() {
  return {
    tamperDetected: !!_clockState.tamperDetected,
    source: _clockState.source,
    offsetSec: Math.round((_clockState.offsetMs || 0) / 1000),
    nowIso: nowTrustedIso()
  };
}

function formatUtcOrMsToLocalHm(tsInput) {
  let ms = NaN;
  if (typeof tsInput === 'number') ms = tsInput;
  else if (typeof tsInput === 'string' && tsInput.trim()) {
    const asNum = Number(tsInput);
    ms = Number.isFinite(asNum) && /^\d+$/.test(tsInput.trim()) ? asNum : Date.parse(tsInput);
  }
  if (!Number.isFinite(ms) || ms <= 0) return { isoDate: '', hhmm24: '', displayHm: '' };
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hhNum = d.getHours();
  const minStr = String(d.getMinutes()).padStart(2, '0');
  const hh24 = String(hhNum).padStart(2, '0');
  const per = hhNum >= 12 ? 'م' : 'ص';
  const h12 = hhNum % 12 || 12;
  return {
    isoDate: `${y}-${m}-${day}`,
    hhmm24: `${hh24}:${minStr}`,
    displayHm: `${y}-${m}-${day} • ${h12}:${minStr} ${per}`
  };
}

/* ==================== ICON ENGINE (LUCIDE / ZERO UI EMOJI) ==================== */
const _ICON_ALIAS = {
  folder: 'folder',
  folder_open: 'folder-open',
  package: 'package',
  box: 'package',
  home: 'home',
  umbrella: 'umbrella',
  tent: 'tent',
  refresh: 'refresh-cw',
  pin: 'pin',
  car: 'car',
  layers: 'layers',
  sparkles: 'sparkles',
  wrench: 'wrench',
  sheet: 'file-spreadsheet',
  excel: 'file-spreadsheet',
  tag: 'tag',
  bell: 'bell',
  check: 'check',
  mic: 'mic',
  camera: 'camera',
  video: 'video',
  file: 'file-text',
  users: 'users',
  user: 'user',
  megaphone: 'megaphone',
  headphones: 'headphones',
  music: 'music',
  radio: 'radio',
  disc: 'disc-3',
  flame: 'flame',
  star: 'star',
  moon: 'moon',
  calculator: 'calculator',
  zap: 'zap',
  plug: 'plug',
  shield: 'shield-check',
  sliders: 'sliders-horizontal',
  ruler: 'ruler',
  sun: 'sun',
  door: 'door-open',
  grid: 'layout-grid',
  note: 'sticky-note',
  money: 'banknote',
  map: 'map-pin'
};

const _LEGACY_EMOJI_TO_ICON = {
  '\u2602\ufe0f': 'umbrella', '\u2602': 'umbrella',
  '\u26f1\ufe0f': 'umbrella', '\u26f1': 'umbrella',
  '\u26fa': 'tent',
  '\ud83d\udd04': 'refresh-cw',
  '\ud83d\udccc': 'pin',
  '\ud83d\ude97': 'car',
  '\ud83d\udd78\ufe0f': 'network', '\ud83d\udd78': 'network',
  '\ud83c\udfdb\ufe0f': 'landmark', '\ud83c\udfdb': 'landmark',
  '\ud83e\ude9f': 'grid-2x2',
  '\ud83e\ude9e': 'square',
  '\ud83d\udee1\ufe0f': 'shield-check', '\ud83d\udee1': 'shield-check',
  '\u2699\ufe0f': 'settings', '\u2699': 'settings',
  '\u2728': 'sparkles',
  '\ud83e\uddbe': 'move-horizontal',
  '\ud83d\udca1': 'lightbulb',
  '\ud83d\udcd0': 'ruler',
  '\ud83e\udeb5': 'layers',
  '\ud83d\udd29': 'wrench',
  '\ud83e\uddf5': 'layers',
  '\ud83d\udeaa': 'door-open',
  '\u2194\ufe0f': 'move-horizontal',
  '\ud83c\udfd7\ufe0f': 'building-2', '\ud83c\udfd7': 'building-2',
  '\ud83e\uddf1': 'bricks',
  '\u26a1': 'zap',
  '\ud83d\udd0c': 'plug',
  '\ud83d\udd06': 'sun',
  '\ud83d\udccf': 'ruler',
  '\ud83d\udce6': 'package',
  '\ud83d\udcc1': 'folder',
  '\ud83d\udcc2': 'folder-open',
  '\ud83c\udfe0': 'home',
  '\ud83c\udff7\ufe0f': 'tag', '\ud83c\udff7': 'tag',
  '\ud83d\udee0\ufe0f': 'wrench', '\ud83d\udee0': 'wrench',
  '\ud83d\udcca': 'bar-chart-3',
  '\ud83d\udcd7': 'file-spreadsheet',
  '\ud83d\udcdd': 'file-text',
  '\ud83d\udd16': 'bookmark',
  '\ud83c\udfa7': 'headphones',
  '\ud83c\udfb5': 'music',
  '\ud83c\udfb6': 'music-2',
  '\ud83d\udcfb': 'radio',
  '\ud83c\udfb7': 'disc-3',
  '\ud83d\udd25': 'flame',
  '\u262a\ufe0f': 'moon', '\u262a': 'moon'
};

function resolveIconName(rawIcon, fallback = 'package') {
  const s = String(rawIcon || '').trim();
  if (!s) return fallback;
  if (_ICON_ALIAS[s]) return _ICON_ALIAS[s];
  if (_LEGACY_EMOJI_TO_ICON[s]) return _LEGACY_EMOJI_TO_ICON[s];
  if (/^[a-z0-9-]+$/i.test(s)) return s.toLowerCase();
  return fallback;
}

function renderIconHtml(rawIcon, cls = 'w-4 h-4', fallback = 'package') {
  const iconName = resolveIconName(rawIcon, fallback);
  return `<i data-lucide="${escAttr(iconName)}" class="${escAttr(cls)}"></i>`;
}

/* ==================== CORE HELPERS & VALIDATION ==================== */
function escHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escAttr(str) {
  return escHtml(str);
}

function uid(prefix = 'id') {
  const stamp = nowTrustedMs();
  return `${prefix}_${stamp}_${Math.random().toString(36).slice(2, 7)}`;
}

function fmt(n) {
  return Math.round(Number(n) || 0).toLocaleString('en-US');
}

function fmtBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function fmtDuration(ms) {
  const sec = Math.floor((Number(ms) || 0) / 1000);
  if (!isFinite(sec) || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function toAsciiDigits(str) {
  return String(str == null ? '' : str)
    .replace(/[\u0660-\u0669]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, ch => String(ch.charCodeAt(0) - 0x06F0));
}

function normalizeAr(str) {
  return toAsciiDigits(str)
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function normalizeEgyptPhone(raw) {
  const ascii = toAsciiDigits(raw).trim();
  const hasPlus = ascii.startsWith('+');
  let digits = ascii.replace(/[^\d]/g, '');
  if (!digits) return { tel: '', wa: '' };

  let tel = hasPlus ? `+${digits}` : digits;
  let wa = digits;

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    tel = `+${digits}`;
    wa = digits;
  } else if (digits.startsWith('20') && digits.length >= 12) {
    wa = digits;
    tel = hasPlus ? `+${digits}` : `0${digits.slice(2)}`;
  } else if (digits.startsWith('01') && digits.length === 11) {
    wa = `2${digits}`;
    tel = digits;
  } else if (digits.startsWith('0') && digits.length >= 9) {
    wa = `2${digits}`;
    tel = digits;
  }

  return { tel, wa };
}

function safeExternalUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^(https?:\/\/|geo:)/i.test(s)) return '';
  if (/^(https?:\/\/|geo:)/i.test(s)) return s;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(s)) return 'https://' + s;
  return '';
}

function debounce(fn, waitMs = 130) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), waitMs);
  };
}

function byId(id) {
  return document.getElementById(id);
}

function valOf(id, fallback = '') {
  const el = document.getElementById(id);
  return el ? el.value : fallback;
}

function trimOf(id) {
  const el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function renderLucide(rootEl) {
  if (!window.lucide) return;
  if (rootEl && typeof rootEl.querySelector === 'function' && !rootEl.querySelector('i[data-lucide]')) {
    return;
  }
  try {
    if (rootEl && window.lucide.icons) {
      window.lucide.createIcons({ icons: window.lucide.icons, root: rootEl });
    } else {
      window.lucide.createIcons();
    }
  } catch (e) {
    handleAppError('renderLucide', e);
    try { window.lucide.createIcons(); } catch (e2) { handleAppError('renderLucide:fallback', e2); }
  }
}

function getCapPlugin(name) {
  return (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name])
    ? window.Capacitor.Plugins[name]
    : null;
}

function isNativeAndroid() {
  return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
}

function parseMoneyAmount(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = toAsciiDigits(String(raw || ''))
    .replace(/[\u066C,]/g, '')
    .replace(/\u066B/g, '.')
    .replace(/\s+/g, '');
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return NaN;
  const val = parseFloat(m[0]);
  return Number.isFinite(val) ? val : NaN;
}

function parseAreaM2(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const s = toAsciiDigits(String(raw || ''))
    .replace(/([مm])2/gi, '$1')
    .replace(/[\u066C,]/g, '')
    .replace(/\u066B/g, '.')
    .replace(/\bفي\b/g, '×');

  // Evaluate dimensional product expressions such as "5×6", "5x6", "5 * 6", "5.5 × 4 × 2"
  const dimChain = s.match(/\d+(?:\.\d+)?(?:\s*[xX×*]\s*\d+(?:\.\d+)?)+/);
  if (dimChain) {
    const parts = dimChain[0].split(/[xX×*]/).map(v => parseFloat(v.trim())).filter(n => Number.isFinite(n) && n > 0);
    if (parts.length >= 2) {
      const prod = parts.reduce((acc, v) => acc * v, 1);
      return Math.round(prod * 1000) / 1000;
    }
  }

  const m = s.match(/\d+(?:\.\d+)?/);
  if (!m) return NaN;
  const val = parseFloat(m[0]);
  return Number.isFinite(val) ? val : NaN;
}

function formatMoneyEgp(num, withCurrency = true) {
  const n = Number(num);
  if (!Number.isFinite(n)) return withCurrency ? '0 ج.م' : '0';
  const rounded = Math.abs(n - Math.round(n)) > 0.005 ? Math.round(n * 100) / 100 : Math.round(n);
  const str = rounded.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return withCurrency ? `${str} ج.م` : str;
}

async function openWhatsAppBusiness(phoneRaw, text = '', mediaItem = null) {
  const phoneNorm = normalizeEgyptPhone(phoneRaw || '');
  const waDigits = phoneNorm.wa || '';
  const msgText = String(text || '');
  const native = getCapPlugin('ElfaroukNative');

  if (native && native.openWhatsAppBusiness) {
    try {
      const res = await native.openWhatsAppBusiness({
        phone: waDigits,
        text: msgText,
        relPath: (mediaItem && mediaItem.filePath) ? mediaItem.filePath : '',
        mimeType: (mediaItem && mediaItem.mimeType) ? mediaItem.mimeType : ''
      });
      if (res && res.ok) return { ok: true, usedBusiness: true };
      if (res && res.notInstalled) {
        if (msgText) {
          try { await navigator.clipboard.writeText(msgText); } catch (e) { handleAppError('clipboardCopy', e); }
        }
        if (typeof confirmAction === 'function') {
          confirmAction(
            'واتساب بيزنس غير مثبت',
            'تطبيق WhatsApp Business غير مثبت على الجهاز. لحماية خصوصيتك وعدم فتح واتساب الشخصي، ثبّت واتساب بيزنس من المتجر أولاً.',
            () => {
              const storeUrl = 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b';
              if (native.openLocationUrl) {
                native.openLocationUrl({ url: storeUrl, packageName: '', chooserTitle: 'فتح متجر Play' })
                  .catch((err) => { handleAppError('openStoreNative', err); window.open(storeUrl, '_blank'); });
              } else {
                window.open(storeUrl, '_blank');
              }
            },
            { confirmText: 'فتح المتجر وتثبيته', tone: 'emerald' }
          );
        } else if (typeof showToast === 'function') {
          showToast('تطبيق WhatsApp Business غير مثبت على الهاتف');
        }
        return { ok: false, notInstalled: true };
      }
      return { ok: false };
    } catch (e) {
      handleAppError('openWhatsAppBusiness', e, { notifyUser: true, fallbackMsg: 'تعذر فتح واتساب بيزنس' });
      return { ok: false, error: e };
    }
  }

  if (!waDigits && !msgText) {
    if (typeof showToast === 'function') showToast('أدخل رقم الهاتف أو الرسالة أولاً');
    return { ok: false };
  }
  const url = waDigits
    ? `https://api.whatsapp.com/send?phone=${encodeURIComponent(waDigits)}${msgText ? '&text=' + encodeURIComponent(msgText) : ''}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(msgText)}`;
  const win = window.open(url, '_blank');
  if (!win && typeof showToast === 'function') {
    showToast('تعذر فتح نافذة واتساب — تحقق من مانع النوافذ');
    return { ok: false };
  }
  if (mediaItem && typeof showToast === 'function') {
    showToast('على الويب: أرفق الصورة يدوياً داخل المحادثة المفتوحة');
  }
  return { ok: true, usedBusiness: false };
}

function parseCoordsFromLocationUrl(rawInput) {
  const s = toAsciiDigits(String(rawInput || '')).trim();
  if (!s) return null;
  const patterns = [
    /@(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/,
    /[?&](?:q|query|ll|center|destination|sll)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i,
    /^geo:\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/i,
    /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,،\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const lat = parseFloat(m[1]);
    const lng = parseFloat(m[2]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }
  return null;
}

function normalizeLocationUrlInput(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const coords = parseCoordsFromLocationUrl(s);
  if (coords && !/^https?:\/\//i.test(s) && !/^geo:/i.test(s)) {
    return `https://www.google.com/maps/search/?api=1&query=${coords.lat},${coords.lng}`;
  }
  return safeExternalUrl(s) || '';
}

function buildLocationAppUrls(target) {
  const obj = target || {};
  const rawMaps = String(obj.mapsUrl || '').trim();
  const safeMaps = safeExternalUrl(rawMaps);
  const directCoords = parseCoordsFromLocationUrl(rawMaps);
  const label = String(obj.name || obj.title || obj.area || 'موقع العميل').trim();
  const areaText = String(obj.area || obj.address || '').trim();
  const zoneMatch = (!directCoords && areaText && typeof findEgyptZone === 'function') ? findEgyptZone(areaText) : null;
  const effectiveCoords = directCoords || (zoneMatch ? { lat: zoneMatch.lat, lng: zoneMatch.lng, approximate: true } : null);

  let mapsUrl = safeMaps;
  if (!mapsUrl) {
    if (directCoords) {
      mapsUrl = `https://www.google.com/maps/search/?api=1&query=${directCoords.lat},${directCoords.lng}`;
    } else if (areaText) {
      mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(areaText + ' مصر')}`;
    } else if (label) {
      mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label)}`;
    }
  }

  let geoUri = '';
  if (directCoords) {
    geoUri = `geo:${directCoords.lat},${directCoords.lng}?q=${directCoords.lat},${directCoords.lng}(${encodeURIComponent(label)})`;
  } else if (areaText) {
    geoUri = `geo:0,0?q=${encodeURIComponent(areaText + ' مصر')}`;
  } else if (effectiveCoords) {
    geoUri = `geo:${effectiveCoords.lat},${effectiveCoords.lng}?q=${effectiveCoords.lat},${effectiveCoords.lng}(${encodeURIComponent(label)})`;
  }

  let uberUrl = '';
  let uberDeepUrl = '';
  if (directCoords) {
    uberUrl = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[latitude]=${directCoords.lat}&dropoff[longitude]=${directCoords.lng}&dropoff[nickname]=${encodeURIComponent(label)}`;
    uberDeepUrl = `uber://?action=setPickup&pickup=my_location&dropoff[latitude]=${directCoords.lat}&dropoff[longitude]=${directCoords.lng}&dropoff[nickname]=${encodeURIComponent(label)}`;
  } else if (effectiveCoords) {
    uberUrl = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[latitude]=${effectiveCoords.lat}&dropoff[longitude]=${effectiveCoords.lng}&dropoff[nickname]=${encodeURIComponent(label)}${areaText ? `&dropoff[formatted_address]=${encodeURIComponent(areaText)}` : ''}`;
    uberDeepUrl = `uber://?action=setPickup&pickup=my_location&dropoff[latitude]=${effectiveCoords.lat}&dropoff[longitude]=${effectiveCoords.lng}&dropoff[nickname]=${encodeURIComponent(label)}`;
  } else if (areaText || label) {
    const destTxt = areaText || label;
    uberUrl = `https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=${encodeURIComponent(destTxt)}&dropoff[nickname]=${encodeURIComponent(label)}`;
    uberDeepUrl = `uber://?action=setPickup&pickup=my_location&dropoff[formatted_address]=${encodeURIComponent(destTxt)}`;
  }

  return {
    hasSavedLink: !!safeMaps,
    directCoords,
    effectiveCoords,
    isApproxZone: !!(effectiveCoords && effectiveCoords.approximate),
    mapsUrl,
    geoUri,
    uberUrl,
    uberDeepUrl,
    label
  };
}

async function openLocationTarget(targetObj, mode = 'maps') {
  const info = buildLocationAppUrls(targetObj);
  if (!info.mapsUrl && !info.geoUri && !info.uberUrl) {
    if (typeof showToast === 'function') showToast('أضف رابط لوكيشن أو اسم المنطقة أولاً');
    return;
  }
  const native = getCapPlugin('ElfaroukNative');

  if (mode === 'uber' && !info.directCoords && info.hasSavedLink && typeof showToast === 'function') {
    showToast(info.isApproxZone
      ? 'الرابط مختصر بدون إحداثيات — تم فتح أوبر بالمنطقة التقريبية'
      : 'الرابط المختصر بدون إحداثيات — تأكد من الدبوس داخل أوبر أو افتح خرائط جوجل');
  }

  if (native && native.openLocationUrl) {
    const nativeModePayloads = {
      maps: {
        url: info.mapsUrl,
        geoUri: info.geoUri,
        packageName: 'com.google.android.apps.maps',
        chooserTitle: 'فتح في خرائط جوجل'
      },
      uber: {
        url: info.uberUrl,
        fallbackUrl: info.uberDeepUrl,
        geoUri: info.geoUri,
        packageName: 'com.ubercab',
        chooserTitle: 'فتح في أوبر'
      },
      chooser: {
        url: info.geoUri || info.mapsUrl,
        fallbackUrl: info.mapsUrl,
        geoUri: info.geoUri || info.mapsUrl,
        preferChooser: true,
        chooserTitle: 'فتح الموقع عبر (خرائط / أوبر / إن درايف / كريم)'
      }
    };
    const payload = nativeModePayloads[mode] || nativeModePayloads.chooser;
    try {
      await native.openLocationUrl(payload);
      return;
    } catch (e) {
      handleAppError('openLocationTarget', e, { notifyUser: true, fallbackMsg: 'تعذر فتح التطبيق — جاري الفتح عبر المتصفح' });
    }
  }

  const webTarget = mode === 'uber' ? (info.uberUrl || info.mapsUrl) : (info.mapsUrl || info.geoUri);
  if (webTarget) window.open(webTarget, '_blank');
}

function getDescendantNodeIds(list, rootId) {
  const blocked = new Set([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < (list || []).length; i++) {
      const n = list[i];
      if (n && blocked.has(n.parentId) && !blocked.has(n.id)) {
        blocked.add(n.id);
        changed = true;
      }
    }
  }
  return blocked;
}
