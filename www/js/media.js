// Elfarouk Egypt — Media, IndexedDB Video Blobs, Modern Video Player & Lightbox
let lbSourceType = 'node';
let lbProductId = null;
let lbIndex = 0;
let lbTouchX = 0;

/* ==================== LIGHTWEIGHT INDEXEDDB BLOB STORE (FREEZE-FREE VIDEOS) ==================== */
const MEDIA_DB_NAME = 'elfarouk_media_blobs_v1';
let _mediaDbPromise = null;
let _activeBlobUrl = null;

function openMediaDB() { return openCoreDB(); }

async function saveBlobToIDB(key, blob) {
  try {
    const db = await openMediaDB();
    return new Promise((res, rej) => {
      const tx = db.transaction('blobs', 'readwrite');
      tx.objectStore('blobs').put(blob, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) { return false; }
}

async function getBlobFromIDB(key) {
  try {
    const db = await openMediaDB();
    return new Promise((res, rej) => {
      const tx = db.transaction('blobs', 'readonly');
      const req = tx.objectStore('blobs').get(key);
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => rej(req.error);
    });
  } catch (e) { return null; }
}

function formatVidTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const ss = Math.floor(sec % 60);
  return `${m}:${ss < 10 ? '0' : ''}${ss}`;
}

function buildModernVideoPlayerHtml(srcUrl) {
  return `
    <div class="w-full max-w-xl mx-auto flex flex-col items-center justify-center relative">
      <div class="relative w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10">
        <video id="modernVid" playsinline preload="metadata" onclick="toggleModernVidPlay()" class="w-full max-h-[68vh] object-contain bg-black cursor-pointer">
          <source src="${srcUrl}">
        </video>
        <button id="modernVidCenterPlay" onclick="toggleModernVidPlay()" class="absolute inset-0 m-auto w-16 h-16 rounded-full bg-red-600/90 hover:bg-red-600 text-white flex items-center justify-center shadow-2xl transition">
          <i data-lucide="play" class="w-7 h-7 fill-white"></i>
        </button>
      </div>
      <!-- Sleek Progress Bar & Controls -->
      <div class="w-full mt-3 bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-2xl p-3 space-y-2 text-white">
        <div class="flex items-center gap-2.5">
          <span id="mvCurTime" class="text-[11px] font-bold text-zinc-300 w-9 text-center">0:00</span>
          <input id="mvSeek" type="range" min="0" max="100" value="0" step="0.1" oninput="seekModernVid(this.value)"
            class="flex-1 h-1.5 accent-red-600 cursor-pointer rounded-lg" />
          <span id="mvDurTime" class="text-[11px] font-bold text-zinc-400 w-9 text-center">0:00</span>
        </div>
        <div class="flex items-center justify-between text-xs pt-0.5">
          <div class="flex items-center gap-2">
            <button onclick="toggleModernVidPlay()" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 font-bold flex items-center gap-1">
              <i id="mvPlayIcon" data-lucide="play" class="w-3.5 h-3.5"></i> <span id="mvPlayTxt">تشغيل</span>
            </button>
            <button onclick="toggleModernVidMute()" class="p-1.5 rounded-xl bg-white/10 hover:bg-white/20">
              <i id="mvMuteIcon" data-lucide="volume-2" class="w-4 h-4"></i>
            </button>
          </div>
          <button id="mvSpeedBtn" onclick="cycleModernVidSpeed()" class="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-[11px]">1x</button>
        </div>
      </div>
    </div>`;
}

function initModernVidEvents() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  v.onloadedmetadata = () => {
    const d = document.getElementById('mvDurTime');
    if (d) d.textContent = formatVidTime(v.duration);
  };
  v.ontimeupdate = () => {
    const c = document.getElementById('mvCurTime');
    const sk = document.getElementById('mvSeek');
    if (c) c.textContent = formatVidTime(v.currentTime);
    if (sk && v.duration) sk.value = (v.currentTime / v.duration) * 100;
  };
  v.onplay = () => {
    const cp = document.getElementById('modernVidCenterPlay');
    const txt = document.getElementById('mvPlayTxt');
    const ic = document.getElementById('mvPlayIcon');
    if (cp) cp.classList.add('hidden');
    if (txt) txt.textContent = 'إيقاف';
    if (ic) { ic.setAttribute('data-lucide', 'pause'); lucide.createIcons(); }
  };
  v.onpause = () => {
    const cp = document.getElementById('modernVidCenterPlay');
    const txt = document.getElementById('mvPlayTxt');
    const ic = document.getElementById('mvPlayIcon');
    if (cp) cp.classList.remove('hidden');
    if (txt) txt.textContent = 'تشغيل';
    if (ic) { ic.setAttribute('data-lucide', 'play'); lucide.createIcons(); }
  };
}

function toggleModernVidPlay() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  if (v.paused) v.play().catch(() => {}); else v.pause();
}

function seekModernVid(pct) {
  const v = document.getElementById('modernVid');
  if (v && v.duration) v.currentTime = (Number(pct) / 100) * v.duration;
}

function toggleModernVidMute() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  v.muted = !v.muted;
  const ic = document.getElementById('mvMuteIcon');
  if (ic) { ic.setAttribute('data-lucide', v.muted ? 'volume-x' : 'volume-2'); lucide.createIcons(); }
}

function cycleModernVidSpeed() {
  const v = document.getElementById('modernVid');
  const btn = document.getElementById('mvSpeedBtn');
  if (!v || !btn) return;
  const speeds = [1, 1.5, 2];
  const next = speeds[(speeds.indexOf(v.playbackRate) + 1) % speeds.length];
  v.playbackRate = next;
  btn.textContent = next + 'x';
}

function compressImageFile(file, maxWidth, quality) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(e.target.result);
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

async function attachProductMedia(id, ev) {
  const files = Array.from(ev.target.files || []);
  if (!files.length) return;
  const p = appData.nodes.find(n => n.id === id);
  p.media = p.media || [];
  for (const file of files) {
    if (file.type.startsWith('video')) {
      const blobKey = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      await saveBlobToIDB(blobKey, file);
      p.media.push({ kind: 'video', name: file.name, blobKey, dataUrl: '', thumbUrl: '' });
    } else {
      const thumbUrl = await compressImageFile(file, 320, 0.65);
      const fullUrl = await compressImageFile(file, 1280, 0.80);
      const blobKey = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      await saveBlobToIDB(blobKey, await (await fetch(fullUrl)).blob());
      p.media.push({ kind: 'image', name: file.name, thumbUrl, blobKey, dataUrl: '' });
    }
  }
  saveData(); openProductDetail(id); showToast('تم ضغط وحفظ الملفات');
}

function openLightbox(pid, idx, sourceType = 'node') {
  lbSourceType = sourceType;
  lbProductId = pid;
  lbIndex = idx;
  renderLightbox();
  document.getElementById('lightbox').classList.remove('hidden');
}

function closeLightbox() {
  const v = document.getElementById('modernVid');
  if (v) v.pause();
  if (_activeBlobUrl) { URL.revokeObjectURL(_activeBlobUrl); _activeBlobUrl = null; }
  document.getElementById('lightbox').classList.add('hidden');
  document.getElementById('lbContent').innerHTML = '';
}

function getLbTarget() {
  if (lbSourceType === 'material') {
    for (const g of appData.materialGroups) {
      const it = g.items.find(i => i.id === lbProductId);
      if (it) return it;
    }
    return null;
  }
  if (lbSourceType === 'client') {
    const c = appData.clients.find(x => x.id === lbProductId);
    if (!c) return null;
    const media = c.logs.filter(l => l.media).map(l => l.media);
    return { name: c.name, media };
  }
  if (lbSourceType === 'portfolio') {
    const w = appData.portfolio.find(x => x.id === lbProductId);
    if (!w) return null;
    return { name: `${w.title} (${w.client || w.area})`, media: w.media || [] };
  }
  return appData.nodes.find(n => n.id === lbProductId);
}

function lbStep(dir) {
  const p = getLbTarget();
  const list = p ? getSortedMedia(p) : [];
  if (!list.length) return;
  lbIndex = (lbIndex + dir + list.length) % list.length;
  renderLightbox();
}

function lbTouchStart(e) { lbTouchX = e.changedTouches[0].screenX; }
function lbTouchEnd(e) {
  const diff = e.changedTouches[0].screenX - lbTouchX;
  if (Math.abs(diff) > 40) lbStep(diff > 0 ? -1 : 1);
}

async function renderLightbox() {
  const p = getLbTarget();
  const list = p ? getSortedMedia(p) : [];
  if (!list[lbIndex]) return;
  const m = list[lbIndex];
  if (_activeBlobUrl) { URL.revokeObjectURL(_activeBlobUrl); _activeBlobUrl = null; }

  document.getElementById('lbCounter').textContent = `${lbIndex + 1} / ${list.length}`;
  document.getElementById('lbCaption').textContent = `${p.name} — ${m.name || ''}`;

  if (m.kind === 'video') {
    let srcUrl = m.dataUrl || '';
    if (m.blobKey) {
      const blob = await getBlobFromIDB(m.blobKey);
      if (blob) { _activeBlobUrl = URL.createObjectURL(blob); srcUrl = _activeBlobUrl; }
    }
    if (!srcUrl) {
      document.getElementById('lbContent').innerHTML = '<div class="text-white text-xs">تعذر تحميل الفيديو</div>';
      return;
    }
    document.getElementById('lbContent').innerHTML = buildModernVideoPlayerHtml(srcUrl);
    lucide.createIcons();
    initModernVidEvents();
  } else {
    let imgSrc = m.dataUrl || m.thumbUrl || '';
    if (m.blobKey) {
      const blob = await getBlobFromIDB(m.blobKey);
      if (blob) { _activeBlobUrl = URL.createObjectURL(blob); imgSrc = _activeBlobUrl; }
    }
    document.getElementById('lbContent').innerHTML = `<img src="${imgSrc}" class="max-w-full max-h-[82vh] object-contain rounded-lg" />`;
    lucide.createIcons();
  }
}

function buildClientShareText(p) {
  const linkedMats = (p.materialIds || []).map(mid => getMaterialById(mid)).filter(Boolean);
  let text = `*الفاروق إيجيبت (Elfarouk Egypt)*\n`;
  text += `📌 *${p.name}*\n`;
  if (p.desc) text += `${p.desc}\n`;
  if (linkedMats.length) {
    text += `\n🛠️ *المواصفات والخامات:*\n`;
    linkedMats.forEach(m => {
      text += `• ${m.name}${m.warranty && m.warranty !== '-' ? ` (ضمان ${m.warranty})` : ''}${m.note ? ` — ${m.note}` : ''}\n`;
    });
  }
  return text.trim();
}

async function dataUrlToFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename || 'product.jpg', { type: blob.type || 'image/jpeg' });
}

async function shareProductToClient(pid, mediaIdx) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const text = buildClientShareText(p);
  const sorted = getSortedMedia(p); const mediaItem = sorted[mediaIdx] || null;

  if (navigator.share) {
    try {
      const sharePayload = { title: p.name, text };
      if (mediaItem) {
        const file = await getMediaFileForShare(mediaItem); if (file) {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          sharePayload.files = [file];
        }
      } }
      await navigator.share(sharePayload);
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }

  // Fallback: copy text + open WhatsApp link
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); document.body.removeChild(ta);
  }
  showToast('تم نسخ وصف العميل (بدون أسعار) — جاري فتح واتساب');
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}

async function getMediaFileForShare(m) {
  if (!m) return null;
  if (m.blobKey) {
    const blob = await getBlobFromIDB(m.blobKey);
    if (blob) return new File([blob], m.name || 'video.mp4', { type: blob.type || 'video/mp4' });
  }
  if (m.dataUrl) return await dataUrlToFile(m.dataUrl, m.name || (m.kind === 'video' ? 'video.mp4' : 'image.jpg'));
  return null;
}

async function shareCurrentLightboxMedia() {
  if (!lbProductId) return;
  if (lbSourceType === 'material') return shareMaterialToClient(lbProductId, lbIndex);
  if (lbSourceType === 'node') return shareProductToClient(lbProductId, lbIndex);
  if (lbSourceType === 'portfolio') return sharePortfolioToClient(lbProductId, lbIndex);
  // Client log media share (photo/video)
  const target = getLbTarget();
  const list = target ? getSortedMedia(target) : [];
  const m = list[lbIndex];
  if (!m) return;
  const file = await getMediaFileForShare(m);
  if (file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ title: target.name, files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  if (file) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a'); a.href = url; a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('تم تجهيز الملف للمشاركة على واتساب');
  }
}
