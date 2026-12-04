// Elfarouk Egypt — Shared Pure Utilities & Safe Rendering Helpers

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
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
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
    try { window.lucide.createIcons(); } catch (e2) {}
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
