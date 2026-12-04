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
    .replace(/\u066B/g, '.');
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
          try { await navigator.clipboard.writeText(msgText); } catch (e) {}
        }
        if (typeof confirmAction === 'function') {
          confirmAction(
            'واتساب بيزنس غير مثبت',
            'تطبيق WhatsApp Business غير مثبت على الجهاز. لحماية خصوصيتك وعدم فتح واتساب الشخصي، ثبّت واتساب بيزنس من المتجر أولاً.',
            () => {
              const storeUrl = 'https://play.google.com/store/apps/details?id=com.whatsapp.w4b';
              if (native.openLocationUrl) {
                native.openLocationUrl({ url: storeUrl, packageName: '', chooserTitle: 'فتح متجر Play' }).catch(() => window.open(storeUrl, '_blank'));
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
    } catch (e) {
      if (typeof showToast === 'function') showToast('تعذر فتح واتساب بيزنس');
      return { ok: false, error: e };
    }
  }

  // Browser / non-native fallback
  if (!waDigits && !msgText) {
    if (typeof showToast === 'function') showToast('أدخل رقم الهاتف أو الرسالة أولاً');
    return { ok: false };
  }
  const url = waDigits
    ? `https://api.whatsapp.com/send?phone=${encodeURIComponent(waDigits)}${msgText ? '&text=' + encodeURIComponent(msgText) : ''}`
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(msgText)}`;
  window.open(url, '_blank');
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
  return safeExternalUrl(s) || s;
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
    try {
      if (mode === 'maps') {
        await native.openLocationUrl({
          url: info.mapsUrl,
          geoUri: info.geoUri,
          packageName: 'com.google.android.apps.maps',
          chooserTitle: 'فتح في خرائط جوجل'
        });
        return;
      }
      if (mode === 'uber') {
        await native.openLocationUrl({
          url: info.uberUrl,
          fallbackUrl: info.uberDeepUrl,
          geoUri: info.geoUri,
          packageName: 'com.ubercab',
          chooserTitle: 'فتح في أوبر'
        });
        return;
      }
      await native.openLocationUrl({
        url: info.geoUri || info.mapsUrl,
        fallbackUrl: info.mapsUrl,
        geoUri: info.geoUri || info.mapsUrl,
        preferChooser: true,
        chooserTitle: 'فتح الموقع عبر (خرائط / أوبر / إن درايف / كريم)'
      });
      return;
    } catch (e) {
      if (typeof showToast === 'function') showToast('تعذر فتح التطبيق — جاري الفتح عبر المتصفح');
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
