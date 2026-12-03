// Elfarouk Egypt — Portfolio & Offline Egypt Geo-Search Module
function normalizeAr(str) {
  return String(str || '').trim().toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ');
}

function findEgyptZone(text) {
  const nq = normalizeAr(text);
  if (!nq) return null;
  // Exact or alias match
  for (const z of EGYPT_GEO_ZONES) {
    const names = [z.name, ...(z.aliases || [])].map(normalizeAr);
    if (names.some(nm => nq === nm || nq.includes(nm) || nm.includes(nq))) return z;
  }
  return null;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function closePortfolioPage() {
  document.getElementById('portfolioPageView').classList.add('hidden');
  document.getElementById('portfolioBrowseView').classList.remove('hidden');
}

function quickLoc(val) {
  document.getElementById('locSearch').value = val;
  renderPortfolio();
}

function renderPortfolio() {
  const rawQ = (document.getElementById('locSearch').value || '').trim();
  const nq = normalizeAr(rawQ);
  const container = document.getElementById('portfolioResults');

  const allSorted = [...appData.portfolio].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (!nq) {
    container.innerHTML = allSorted.map(w => renderPortfolioCard(w, null)).join('') || '<div class="text-center text-xs text-zinc-400 py-10">لا توجد أعمال سابقة بعد</div>';
    lucide.createIcons();
    return;
  }

  // 1. Direct text matches (same area, address, client, title)
  const directMatches = allSorted.filter(w => {
    const hay = normalizeAr(`${w.area} ${w.address} ${w.title} ${w.client} ${w.model || ''}`);
    return hay.includes(nq);
  });

  // 2. Smart Geo Proximity Matches (Haversine distance in km!)
  const queryZone = findEgyptZone(rawQ);
  let nearbyList = [];
  if (queryZone) {
    const directIds = new Set(directMatches.map(x => x.id));
    nearbyList = allSorted
      .filter(w => !directIds.has(w.id))
      .map(w => {
        const wZone = findEgyptZone(w.area + ' ' + w.address);
        if (!wZone) return null;
        const dist = haversineKm(queryZone.lat, queryZone.lng, wZone.lat, wZone.lng);
        return { project: w, distKm: dist, zoneName: wZone.name };
      })
      .filter(x => x && x.distKm <= 55) // within 55 km radius
      .sort((a, b) => a.distKm - b.distKm);
  }

  let html = '';

  if (directMatches.length) {
    html += `<div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 px-1">نتائج مباشرة في «${rawQ}» (${directMatches.length}):</div>`;
    html += directMatches.map(w => renderPortfolioCard(w, null)).join('');
  }

  if (nearbyList.length) {
    const lbl = directMatches.length ? `مناطق مجاورة لـ «${rawQ}»` : `لا توجد أعمال في «${rawQ}» — الأقرب جغرافياً`;
    html += `<div class="text-xs font-bold text-zinc-500 dark:text-zinc-400 pt-1 px-1">${lbl}</div>`;
    html += nearbyList.map(n => renderPortfolioCard(n.project, n.distKm)).join('');
  }

  if (!directMatches.length && !nearbyList.length) {
    html = `<div class="text-center py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 text-xs text-zinc-400">لا توجد نتائج لـ «${rawQ}»</div>`;
  }

  container.innerHTML = html;
  lucide.createIcons();
}

function renderPortfolioCard(w, distKm) {
  const media = w.media || [];
  const hero = media.length ? (getSortedMedia(w).find(m => m.kind === 'image') || null) : null;
  return `
    <div onclick="openPortfolioDetail('${w.id}')" class="tile-card bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-red-500 cursor-pointer flex items-start gap-3">
      <div class="w-16 h-16 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-hidden flex items-center justify-center shrink-0">
        ${hero ? `<img src="${hero.thumbUrl || hero.dataUrl}" class="w-full h-full object-cover" />` : `<i data-lucide="map-pinned" class="w-6 h-6 text-red-600"></i>`}
      </div>
      <div class="flex-1 min-w-0 space-y-1">
        <div class="flex items-start justify-between gap-1.5">
          <div class="text-sm font-extrabold font-display truncate">${w.title}</div>
          ${distKm !== null ? `<span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">~${Math.max(1, Math.round(distKm))} كم</span>` : ''}
        </div>
        <div class="text-xs text-red-600 dark:text-red-400 font-bold truncate">${w.area} — ${w.address || ''}</div>
        <div class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">العميل/المكان: ${w.client || '—'} • ${w.date || ''} • ${media.length} صورة/فيديو</div>
      </div>
    </div>`;
}

function openPortfolioDetail(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  if (!w.media) w.media = [];

  document.getElementById('portfolioBrowseView').classList.add('hidden');
  const page = document.getElementById('portfolioPageView');
  page.classList.remove('hidden');

  const sortedMedia = getSortedMedia(w);
  const hero = sortedMedia.find(m => m.kind === 'image') || null;

  const mediaHtml = sortedMedia.map((m, sortedPos) => `
    <div onclick="openLightbox('${w.id}', ${sortedPos}, 'portfolio')" class="relative aspect-square rounded-xl overflow-hidden border ${m.starred ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-zinc-200 dark:border-zinc-700'} bg-black cursor-pointer group">
      ${m.kind === 'video'
        ? `<div class="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-white gap-1"><i data-lucide="play-circle" class="w-9 h-9 text-red-500"></i><span class="text-[10px] text-zinc-300">فيديو</span></div>`
        : `<img src="${m.thumbUrl || m.dataUrl}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" />`}
      <button onclick="event.stopPropagation(); togglePortfolioMediaStar('${w.id}', ${m._origIdx})" title="تثبيت في الأعلى"
        class="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 hover:bg-black/85">
        <i data-lucide="star" class="w-3 h-3 ${m.starred ? 'fill-amber-400 text-amber-400' : 'text-white/80'}"></i>
      </button>
    </div>`).join('');

  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="closePortfolioPage(); renderPortfolio();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="openPortfolioCaptureModal('${w.id}')" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i> صور/فيديو
        </button>
        <button onclick="sharePortfolioToClient('${w.id}', 0)" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
        </button>
      </div>
    </div>

    <!-- Project Header Card -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div onclick="${hero ? `openLightbox('${w.id}', 0, 'portfolio')` : ''}" class="w-20 h-20 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${hero ? 'cursor-pointer' : ''}">
        ${hero ? `<img src="${hero.thumbUrl || hero.dataUrl}" class="w-full h-full object-cover" />` : `<i data-lucide="map-pinned" class="w-8 h-8 text-red-600"></i>`}
      </div>
      <div class="flex-1 min-w-0 space-y-1">
        <h2 class="text-base font-extrabold font-display leading-snug">${w.title}</h2>
        <div class="text-xs font-bold text-red-600 dark:text-red-400">${w.area} — ${w.address || ''}</div>
        <div class="text-[11px] text-zinc-500 dark:text-zinc-400">العميل/المكان: <strong>${w.client || '—'}</strong> • ${w.date || ''}</div>
        ${w.mapsUrl ? `<a href="${w.mapsUrl}" target="_blank" class="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 underline"><i data-lucide="external-link" class="w-3 h-3"></i> فتح الموقع على الخريطة</a>` : ''}
      </div>
      <button onclick="openEditProjectModal('${w.id}')" title="تعديل المشروع" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
        <i data-lucide="settings" class="w-4 h-4"></i>
      </button>
    </div>

    <!-- Specs Strip -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 grid grid-cols-2 gap-2 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl"><div class="text-[10px] text-zinc-400">الموديل</div><div class="font-bold mt-0.5">${w.model || '—'}</div></div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl"><div class="text-[10px] text-zinc-400">المساحة</div><div class="font-bold mt-0.5">${w.projectArea || '—'}</div></div>
      ${w.notes ? `<div class="col-span-2 bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl text-zinc-600 dark:text-zinc-300">${w.notes}</div>` : ''}
    </div>

    <!-- Optional Public Catalog Product Link (Client-Safe!) -->
    ${w.productId && appData.nodes.find(n => n.id === w.productId) ? (() => {
      const pr = appData.nodes.find(n => n.id === w.productId);
      return `<button onclick="openTab('products'); openProductDetail('${pr.id}');" class="w-full bg-white dark:bg-zinc-900 rounded-2xl px-3.5 py-2.5 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-bold hover:border-red-500">
        <span class="flex items-center gap-2"><span class="text-base">${pr.emoji || '📦'}</span> المنتج في الكتالوج: <strong class="text-red-600 dark:text-red-400">${pr.name}</strong></span>
        <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400"></i>
      </button>`;
    })() : ''}

    <!-- Hidden Seller-Only Accordion: Executed Price + Linked Client + Linked Pricing Sheet -->
    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-xs overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-xs font-display text-zinc-700 dark:text-zinc-300">
        <span>التفاصيل المالية والروابط</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-4 pb-3.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5 text-xs">
        <div class="flex items-center justify-between">
          <span class="text-zinc-500">السعر المنفذ به:</span>
          <strong class="text-sm font-extrabold text-red-600 dark:text-red-400">${w.price || 'غير مسجل'}</strong>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-1">
          ${w.clientId && appData.clients.find(x => x.id === w.clientId) ? `<button onclick="openTab('clients'); openClient('${w.clientId}');" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1"><i data-lucide="user" class="w-3.5 h-3.5"></i> بروفايل العميل</button>` : ''}
          ${w.pricingId && appData.pricingNodes.find(x => x.id === w.pricingId) ? `<button onclick="openTab('calculator'); openCustomBuilder('${w.pricingId}');" class="bg-red-600 text-white px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1"><i data-lucide="calculator" class="w-3.5 h-3.5"></i> عرض السعر المخصص</button>` : ''}
        </div>
      </div>
    </details>

    <!-- 3-Column Photo & Video Gallery -->
    <div class="grid grid-cols-3 gap-2">
      ${mediaHtml || `
        <button onclick="openPortfolioCaptureModal('${w.id}')" class="col-span-3 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:border-red-500">
          <i data-lucide="image-plus" class="w-7 h-7"></i>
          <span class="text-xs font-bold">اضغط لإضافة صور أو فيديوهات لهذا المشروع</span>
        </button>`}
    </div>`;
  lucide.createIcons();
}

function togglePortfolioMediaStar(wid, origIdx) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w || !w.media || !w.media[origIdx]) return;
  w.media[origIdx].starred = !w.media[origIdx].starred;
  saveData(); openPortfolioDetail(wid);
  showToast(w.media[origIdx].starred ? 'تم تثبيت الصورة في الأعلى' : 'تم إلغاء التثبيت');
}

function openPortfolioCaptureModal(wid) {
  document.getElementById('modalTitle').textContent = 'إضافة صور أو فيديو لسابقة الأعمال';
  document.getElementById('modalBody').innerHTML = `
    <div class="grid grid-cols-1 gap-2.5 text-xs">
      <label class="w-full py-3 px-4 rounded-2xl bg-red-600 text-white font-extrabold flex items-center justify-center gap-2 cursor-pointer">
        <i data-lucide="camera" class="w-4 h-4"></i> التقاط صورة الآن بالكاميرا
        <input type="file" accept="image/*" capture="environment" onchange="closeModal(); attachPortfolioMedia('${wid}', event)" class="hidden" />
      </label>
      <label class="w-full py-3 px-4 rounded-2xl bg-zinc-900 dark:bg-zinc-800 text-white font-bold flex items-center justify-center gap-2 cursor-pointer">
        <i data-lucide="video" class="w-4 h-4 text-red-400"></i> تصوير فيديو الآن بالكاميرا
        <input type="file" accept="video/*" capture="environment" onchange="closeModal(); attachPortfolioMedia('${wid}', event)" class="hidden" />
      </label>
      <label class="w-full py-3 px-4 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold flex items-center justify-center gap-2 cursor-pointer">
        <i data-lucide="images" class="w-4 h-4 text-red-600"></i> اختيار صور/فيديو من المعرض
        <input type="file" accept="image/*,video/*" multiple onchange="closeModal(); attachPortfolioMedia('${wid}', event)" class="hidden" />
      </label>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
  lucide.createIcons();
}

async function attachPortfolioMedia(wid, ev) {
  const files = Array.from(ev.target.files || []);
  const w = appData.portfolio.find(x => x.id === wid);
  if (!files.length || !w) return;
  w.media = w.media || [];
  for (const file of files) {
    if (file.type.startsWith('video')) {
      const blobKey = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
      const saved = await saveMediaBinary(blobKey, file, ext);
      w.media.push({ kind: 'video', name: file.name, blobKey: saved.blobKey, filePath: saved.filePath, dataUrl: '', thumbUrl: '' });
    } else {
      const thumbUrl = await compressImageFile(file, 320, 0.65);
      const fullUrl = await compressImageFile(file, 1280, 0.80);
      const blobKey = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      const saved = await saveMediaBinary(blobKey, await (await fetch(fullUrl)).blob(), 'jpg');
      w.media.push({ kind: 'image', name: file.name, thumbUrl, blobKey: saved.blobKey, filePath: saved.filePath, dataUrl: '' });
    }
  }
  saveData(); openPortfolioDetail(wid); showToast('تم حفظ الصور/الفيديوهات');
}

async function sharePortfolioToClient(wid, mediaIdx) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  // NEVER include executed price when sharing portfolio to a new client!
  let text = `*سابقة أعمال الفاروق إيجيبت (Elfarouk Egypt)*\n📌 *${w.title}*\n📍 المكان: ${w.client ? w.client + ' — ' : ''}${w.area}${w.address ? ' (' + w.address + ')' : ''}\n`;
  if (w.model) text += `🛠️ الموديل: ${w.model}${w.projectArea ? ' • المساحة: ' + w.projectArea : ''}\n`;
  if (w.notes) text += `${w.notes}\n`;
  text = text.trim();

  const sorted = getSortedMedia(w);
  const mediaItem = sorted[mediaIdx] || null;
  if (navigator.share) {
    try {
      const payload = { title: w.title, text };
      const file = await getMediaFileForShare(mediaItem);
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) payload.files = [file];
      await navigator.share(payload);
      return;
    } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); } catch (e) {}
  showToast('تم نسخ تفاصيل العمل (بدون السعر) — جاري فتح واتساب');
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}

function buildPortfolioLinkSelects(selProd, selClient, selPrice, prefix) {
  const prodOpts = `<option value="">— غير مرتبط بمنتج في الكتالوج —</option>` +
    appData.nodes.map(n => `<option value="${n.id}" ${selProd === n.id ? 'selected' : ''}>${n.emoji || ''} ${n.name}</option>`).join('');
  const cliOpts = `<option value="">— غير مرتبط ببروفايل عميل —</option>` +
    appData.clients.map(c => `<option value="${c.id}" ${selClient === c.id ? 'selected' : ''}>${c.name}</option>`).join('');
  const prOpts = `<option value="">— غير مرتبط بعرض سعر مخصص —</option>` +
    appData.pricingNodes.filter(n => n.type === 'custom_item').map(p => `<option value="${p.id}" ${selPrice === p.id ? 'selected' : ''}>${p.emoji || '📝'} ${p.name}</option>`).join('');
  return `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2 space-y-1.5">
      <div class="font-bold text-[11px] text-zinc-500">الربط بالأقسام</div>
      <select id="${prefix}ProdId" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-xs">${prodOpts}</select>
      <select id="${prefix}ClientId" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-xs">${cliOpts}</select>
      <select id="${prefix}PriceId" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-xs">${prOpts}</select>
    </div>`;
}

function openAddProjectModal(preselectProductId = '') {
  const areaDatalist = `<datalist id="egyptAreasList">${EGYPT_GEO_ZONES.map(z => `<option value="${z.name}">`).join('')}</datalist>`;
  document.getElementById('modalTitle').textContent = 'إضافة عمل سابق للأرشيف';
  document.getElementById('modalBody').innerHTML = areaDatalist + `
    <div class="space-y-2 text-xs">
      <input id="wTitle" placeholder="عنوان المشروع (مثلاً: برجولة لافيدا 8×5م)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="wClient" placeholder="اسم العميل / المكان المشهور (مثلاً: محل لونا)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="wArea" list="egyptAreasList" placeholder="المنطقة (مثلاً: التجمع الأول)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="wDate" type="date" value="${new Date().toISOString().slice(0,10)}" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="wAddr" placeholder="العنوان التفصيلي" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="wModel" placeholder="الموديل المنفذ" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="wProjArea" placeholder="المساحة (مثلاً: 45 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="wPrice" placeholder="السعر المنفذ به (يظهر مخفياً للبائع فقط)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="wMaps" placeholder="رابط Google Maps للموقع (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <textarea id="wNotes" rows="2" placeholder="ملاحظات فنية" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl"></textarea>
      ${buildPortfolioLinkSelects(preselectProductId || '', '', '', 'w')}
      <button onclick="saveNewProject()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ العمل</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveNewProject() {
  const title = document.getElementById('wTitle').value.trim();
  if (!title) return showToast('اكتب عنوان المشروع أولاً');
  const newW = {
    id: 'w_' + Date.now(), title,
    client: document.getElementById('wClient').value.trim(),
    area: document.getElementById('wArea').value.trim(),
    address: document.getElementById('wAddr').value.trim(),
    model: document.getElementById('wModel').value.trim(),
    projectArea: document.getElementById('wProjArea').value.trim(),
    date: document.getElementById('wDate').value || new Date().toISOString().slice(0, 10),
    price: document.getElementById('wPrice').value.trim(),
    mapsUrl: document.getElementById('wMaps').value.trim(),
    notes: document.getElementById('wNotes').value.trim(),
    productId: document.getElementById('wProdId').value || null,
    clientId: document.getElementById('wClientId').value || null,
    pricingId: document.getElementById('wPriceId').value || null,
    media: []
  };
  appData.portfolio.unshift(newW);
  saveData(); closeModal(); openPortfolioFromAnywhere(newW.id); showToast('تمت إضافة المشروع للأرشيف');
}

function openEditProjectModal(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  const areaDatalist = `<datalist id="egyptAreasList">${EGYPT_GEO_ZONES.map(z => `<option value="${z.name}">`).join('')}</datalist>`;
  document.getElementById('modalTitle').textContent = `تعديل: ${w.title}`;
  document.getElementById('modalBody').innerHTML = areaDatalist + `
    <div class="space-y-2 text-xs">
      <input id="ewTitle" value="${w.title}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ewClient" value="${w.client || ''}" placeholder="العميل / المكان" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ewArea" list="egyptAreasList" value="${w.area || ''}" placeholder="المنطقة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ewDate" type="date" value="${w.date || ''}" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ewAddr" value="${w.address || ''}" placeholder="العنوان التفصيلي" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ewModel" value="${w.model || ''}" placeholder="الموديل" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ewProjArea" value="${w.projectArea || ''}" placeholder="المساحة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ewPrice" value="${w.price || ''}" placeholder="السعر المنفذ به" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ewMaps" value="${w.mapsUrl || ''}" placeholder="رابط Google Maps" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <textarea id="ewNotes" rows="2" placeholder="ملاحظات" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${w.notes || ''}</textarea>
      ${buildPortfolioLinkSelects(w.productId || '', w.clientId || '', w.pricingId || '', 'ew')}
      <button onclick="saveProjectEdits('${w.id}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteProject('${w.id}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف المشروع</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveProjectEdits(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  const t = document.getElementById('ewTitle').value.trim();
  if (t) w.title = t;
  w.client = document.getElementById('ewClient').value.trim();
  w.area = document.getElementById('ewArea').value.trim();
  w.date = document.getElementById('ewDate').value;
  w.address = document.getElementById('ewAddr').value.trim();
  w.model = document.getElementById('ewModel').value.trim();
  w.projectArea = document.getElementById('ewProjArea').value.trim();
  w.price = document.getElementById('ewPrice').value.trim();
  w.mapsUrl = document.getElementById('ewMaps').value.trim();
  w.notes = document.getElementById('ewNotes').value.trim();
  w.productId = document.getElementById('ewProdId').value || null;
  w.clientId = document.getElementById('ewClientId').value || null;
  w.pricingId = document.getElementById('ewPriceId').value || null;
  saveData(); closeModal(); openPortfolioDetail(wid); showToast('تم تحديث المشروع والروابط');
}

function deleteProject(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  confirmAction('حذف مشروع', `هل أنت متأكد من حذف «${w ? w.title : 'هذا المشروع'}» من سابقة الأعمال؟`, () => {
    appData.portfolio = appData.portfolio.filter(x => x.id !== wid);
    saveData(); closePortfolioPage(); renderPortfolio(); showToast('تم حذف المشروع');
  });
}
