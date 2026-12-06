// Elfarouk Egypt — Portfolio & Offline Egypt Geo-Search Module
let _portfolioLimit = 30;
let _activePortfolioDetailId = null;

const debouncedRenderPortfolio = debounce(() => {
  _portfolioLimit = 30;
  renderPortfolio();
}, 120);

let _normGeoZonesCache = null;

function getNormalizedGeoZones() {
  if (_normGeoZonesCache) return _normGeoZonesCache;
  _normGeoZonesCache = (EGYPT_GEO_ZONES || []).map(z => ({
    zone: z,
    names: [z.name, ...(z.aliases || [])].map(normalizeAr).filter(Boolean)
  }));
  return _normGeoZonesCache;
}

function findEgyptZone(text) {
  const nq = normalizeAr(text);
  if (!nq) return null;
  let bestZone = null;
  let bestScore = 0;
  const zones = getNormalizedGeoZones();

  for (let i = 0; i < zones.length; i++) {
    const { zone, names } = zones[i];
    let score = 0;
    for (let j = 0; j < names.length; j++) {
      const nm = names[j];
      if (nq === nm) {
        score = Math.max(score, 100);
      } else if (nm.length >= 3 && nq.includes(nm)) {
        score = Math.max(score, 60 + nm.length);
      } else if (nq.length >= 3 && nm.includes(nq)) {
        score = Math.max(score, 25 + nq.length);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestZone = zone;
    }
  }
  return bestZone;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function closePortfolioPage() {
  _activePortfolioDetailId = null;
  document.getElementById('portfolioPageView').classList.add('hidden');
  document.getElementById('portfolioBrowseView').classList.remove('hidden');
}

function quickLoc(val) {
  const el = document.getElementById('locSearch');
  if (el) el.value = val;
  _portfolioLimit = 30;
  renderPortfolio();
}

function loadMorePortfolio() {
  _portfolioLimit += 30;
  renderPortfolio();
}

function renderPortfolio() {
  const searchEl = document.getElementById('locSearch');
  if (searchEl && typeof syncSearchClearBtnForInput === 'function') syncSearchClearBtnForInput(searchEl);
  const rawQ = (searchEl ? searchEl.value : '').trim();
  const nq = normalizeAr(rawQ);
  const container = document.getElementById('portfolioResults');

  const allSorted = [...(appData.portfolio || [])].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (!nq) {
    const visible = allSorted.slice(0, _portfolioLimit);
    const rem = allSorted.length - visible.length;
    let html = visible.map(w => renderPortfolioCard(w, null)).join('') || '<div class="text-center text-xs text-zinc-400 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد أعمال سابقة بعد</div>';
    if (rem > 0) {
      html += `<button onclick="loadMorePortfolio()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem} مشروع)</button>`;
    }
    container.innerHTML = html;
    renderLucide(container);
    hydrateAllVisibleThumbs(container);
    return;
  }

  const directMatches = allSorted.filter(w => {
    const hay = normalizeAr(`${w.area} ${w.address} ${w.title} ${w.client} ${w.model || ''}`);
    return hay.includes(nq);
  });

  const queryZone = findEgyptZone(rawQ);
  let nearbyList = [];
  if (queryZone) {
    const directIds = new Set(directMatches.map(x => x.id));
    nearbyList = allSorted
      .filter(w => !directIds.has(w.id))
      .map(w => {
        const wZone = findEgyptZone(`${w.area || ''} ${w.address || ''}`);
        if (!wZone) return null;
        const dist = haversineKm(queryZone.lat, queryZone.lng, wZone.lat, wZone.lng);
        return { project: w, distKm: dist, zoneName: wZone.name };
      })
      .filter(x => x && x.distKm <= 55)
      .sort((a, b) => a.distKm - b.distKm);
  }

  let html = '';

  if (directMatches.length) {
    html += `<div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 px-1">نتائج مباشرة في «${escHtml(rawQ)}» (${directMatches.length}):</div>`;
    html += directMatches.slice(0, _portfolioLimit).map(w => renderPortfolioCard(w, null)).join('');
  }

  if (nearbyList.length) {
    const lbl = directMatches.length ? `مناطق مجاورة لـ «${rawQ}»` : `لا توجد أعمال في «${rawQ}» — الأقرب جغرافياً`;
    html += `<div class="text-xs font-bold text-zinc-500 dark:text-zinc-400 pt-1 px-1">${escHtml(lbl)}</div>`;
    html += nearbyList.slice(0, _portfolioLimit).map(n => renderPortfolioCard(n.project, n.distKm)).join('');
  }

  if (!directMatches.length && !nearbyList.length) {
    html = `<div class="text-center py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 text-xs text-zinc-400">لا توجد نتائج لـ «${escHtml(rawQ)}»</div>`;
  }

  container.innerHTML = html;
  renderLucide(container);
  hydrateAllVisibleThumbs(container);
}

function renderPortfolioCard(w, distKm) {
  const media = w.media || [];
  const hero = getHeroMediaInfo(w).item;

  return `
    <div onclick="openPortfolioDetail('${escAttr(w.id)}')" class="tile-card bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-red-500 cursor-pointer flex items-start gap-3">
      <div class="w-20 h-20 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-hidden flex items-center justify-center shrink-0 relative">
        ${renderHeroThumbContent(hero, `<i data-lucide="map-pinned" class="w-6 h-6 text-red-600"></i>`)}
      </div>
      <div class="flex-1 min-w-0 space-y-1">
        <div class="flex items-start justify-between gap-1.5">
          <div class="text-sm font-extrabold font-display truncate">${escHtml(w.title)}</div>
          ${distKm !== null ? `<span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">~${Math.max(1, Math.round(distKm))} كم</span>` : ''}
        </div>
        <div class="text-xs text-red-600 dark:text-red-400 font-bold truncate">${escHtml(w.area)}${w.address ? ` — ${escHtml(w.address)}` : ''}</div>
        <div class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">العميل/المكان: ${escHtml(w.client || '—')} • ${escHtml(w.date || '')} • ${media.length} ملف</div>
      </div>
    </div>`;
}

function openPortfolioDetail(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  if (!w.media) w.media = [];
  _activePortfolioDetailId = wid;

  document.getElementById('portfolioBrowseView').classList.add('hidden');
  const page = document.getElementById('portfolioPageView');
  page.classList.remove('hidden');

  const heroInfo = getHeroMediaInfo(w);
  const hero = heroInfo.item;
  const heroIdx = heroInfo.sortedIndex;
  const mapsHref = safeExternalUrl(w.mapsUrl);

  const mediaHtml = renderMediaGridHtml(w, 'portfolio', w.id, `
    <button onclick="openMediaCaptureModal('portfolio', '${escAttr(w.id)}')" class="col-span-3 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:border-red-500">
      <i data-lucide="image-plus" class="w-7 h-7"></i>
      <span class="text-xs font-bold">اضغط لالتقاط صورة / تصوير فيديو / اختيار من المعرض</span>
    </button>`);

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="goBackOrFallback(() => { closePortfolioPage(); renderPortfolio(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="openMediaCaptureModal('portfolio', '${escAttr(w.id)}')" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i> صور/فيديو
        </button>
        <button onclick="sharePortfolioToClient('${escAttr(w.id)}', ${heroIdx >= 0 ? heroIdx : 0})" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div onclick="${hero ? `openLightbox('${escAttr(w.id)}', ${heroIdx}, 'portfolio')` : ''}" class="w-24 h-24 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${hero ? 'cursor-pointer' : ''} relative">
        ${renderHeroThumbContent(hero, `<i data-lucide="map-pinned" class="w-8 h-8 text-red-600"></i>`)}
      </div>
      <div class="flex-1 min-w-0 space-y-1">
        <h2 class="text-base font-extrabold font-display leading-snug">${escHtml(w.title)}</h2>
        <div class="text-xs font-bold text-red-600 dark:text-red-400">${escHtml(w.area)}${w.address ? ` — ${escHtml(w.address)}` : ''}</div>
        <div class="text-[11px] text-zinc-500 dark:text-zinc-400">العميل/المكان: <strong>${escHtml(w.client || '—')}</strong> • ${escHtml(w.date || '')}</div>
        ${(mapsHref || w.area) ? `
          <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button type="button" onclick="openPortfolioLocation('${escAttr(w.id)}', 'maps')" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-[10px] font-bold text-blue-700 dark:text-blue-300">
              <i data-lucide="map" class="w-3 h-3"></i> خرائط جوجل
            </button>
            <button type="button" onclick="openPortfolioLocation('${escAttr(w.id)}', 'uber')" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-[10px] font-bold text-white">
              <i data-lucide="car" class="w-3 h-3"></i> أوبر
            </button>
            <button type="button" onclick="openPortfolioLocation('${escAttr(w.id)}', 'chooser')" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold text-zinc-700 dark:text-zinc-300">
              <i data-lucide="navigation" class="w-3 h-3 text-red-600"></i> تطبيق آخر
            </button>
          </div>` : ''}
      </div>
      <button onclick="openEditProjectModal('${escAttr(w.id)}')" title="تعديل المشروع" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
        <i data-lucide="settings" class="w-4 h-4"></i>
      </button>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 grid grid-cols-2 gap-2 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl"><div class="text-[10px] text-zinc-400">الموديل</div><div class="font-bold mt-0.5">${escHtml(w.model || '—')}</div></div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl"><div class="text-[10px] text-zinc-400">المساحة</div><div class="font-bold mt-0.5">${escHtml(w.projectArea || '—')}</div></div>
      ${w.notes ? `<div class="col-span-2 bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl text-zinc-600 dark:text-zinc-300 whitespace-pre-wrap">${escHtml(w.notes)}</div>` : ''}
    </div>

    ${w.productId && appData.nodes.find(n => n.id === w.productId) ? (() => {
      const pr = appData.nodes.find(n => n.id === w.productId);
      return `<button onclick="if(typeof pushNavReturnContext==='function') pushNavReturnContext('رجوع للمشروع المنفذ'); openTab('products'); openProductDetail('${escAttr(pr.id)}');" class="w-full bg-white dark:bg-zinc-900 rounded-2xl px-3.5 py-2.5 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between text-xs font-bold hover:border-red-500">
        <span class="flex items-center gap-2">${renderIconHtml(pr.icon || pr.emoji, 'w-4 h-4 text-red-600 dark:text-red-400', 'package')} المنتج في الكتالوج: <strong class="text-red-600 dark:text-red-400">${escHtml(pr.name)}</strong></span>
        <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400"></i>
      </button>`;
    })() : ''}

    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-xs font-display text-zinc-700 dark:text-zinc-300">
        <span>التفاصيل المالية والروابط</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-4 pb-3.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5 text-xs">
        <div class="flex items-center justify-between">
          <span class="text-zinc-500">السعر المنفذ به:</span>
          <strong class="text-sm font-extrabold text-red-600 dark:text-red-400">${escHtml(w.price || 'غير مسجل')}</strong>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-1">
          ${w.clientId && appData.clients.find(x => x.id === w.clientId) ? `<button onclick="if(typeof pushNavReturnContext==='function') pushNavReturnContext('رجوع للمشروع المنفذ'); openTab('clients'); openClient('${escAttr(w.clientId)}', '${escAttr(w.projectId || '')}');" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1"><i data-lucide="user" class="w-3.5 h-3.5"></i> بروفايل العميل</button>` : ''}
          ${w.pricingId && appData.pricingNodes.find(x => x.id === w.pricingId) ? `<button onclick="if(typeof pushNavReturnContext==='function') pushNavReturnContext('رجوع للمشروع المنفذ'); openTab('calculator'); openCustomBuilder('${escAttr(w.pricingId)}');" class="bg-red-600 text-white px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1"><i data-lucide="calculator" class="w-3.5 h-3.5"></i> عرض السعر المخصص</button>` : ''}
        </div>
      </div>
    </details>

    <div class="grid grid-cols-3 gap-2">
      ${mediaHtml}
    </div>`;
  renderLucide(page);
  hydrateAllVisibleThumbs(page);
}

async function sharePortfolioToClient(wid, mediaIdx = 0) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  let text = `*سابقة أعمال الفاروق إيجيبت (Elfarouk Egypt)*\n*${w.title}*\nالمكان: ${w.client ? w.client + ' — ' : ''}${w.area}${w.address ? ' (' + w.address + ')' : ''}\n`;
  if (w.model) text += `الموديل: ${w.model}${w.projectArea ? ' • المساحة: ' + w.projectArea : ''}\n`;
  if (w.notes) text += `${w.notes}\n`;
  text = text.trim();

  const sorted = getSortedMedia(w);
  const mediaItem = sorted[mediaIdx] ? { ...sorted[mediaIdx] } : null;
  await shareTextAndMedia(w.title, text, mediaItem);
}

function openPortfolioLocation(wid, mode = 'maps') {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  openLocationTarget({
    name: w.client || w.title,
    area: w.address ? `${w.address} ${w.area || ''}`.trim() : (w.area || ''),
    mapsUrl: w.mapsUrl || ''
  }, mode);
}

function buildPortfolioLinkSelects(selProd, selClient, selPrice, prefix) {
  const prodPickerHtml = renderCatalogPickerField({
    id: `${prefix}ProdId`,
    value: selProd || '',
    title: 'ربط المشروع بنوع منتج من الكتالوج',
    placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...'
  });

  const cliSelectHtml = renderCustomSelect({
    id: `${prefix}ClientId`,
    value: selClient || '',
    title: 'ربط ببروفايل عميل',
    searchable: true,
    options: [
      { value: '', label: '— غير مرتبط ببروفايل عميل —' },
      ...(appData.clients || []).map(c => ({ value: c.id, label: c.name, sublabel: c.area || c.phone || '' }))
    ]
  });

  const priceSelectHtml = renderCustomSelect({
    id: `${prefix}PriceId`,
    value: selPrice || '',
    title: 'ربط بعرض سعر مخصص',
    searchable: true,
    options: [
      { value: '', label: '— غير مرتبط بعرض سعر مخصص —' },
      ...(appData.pricingNodes || []).filter(n => n.type === 'custom_item').map(p => ({ value: p.id, label: p.name, icon: p.icon || p.emoji || 'file-text' }))
    ]
  });

  return `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2 space-y-2">
      <div class="font-bold text-[11px] text-zinc-500">الربط بالأقسام</div>
      ${prodPickerHtml}
      ${cliSelectHtml}
      ${priceSelectHtml}
    </div>`;
}

function openAddProjectModal(preselectProductId = '') {
  const areaDatalist = `<datalist id="egyptAreasList">${EGYPT_GEO_ZONES.map(z => `<option value="${escAttr(z.name)}">`).join('')}</datalist>`;
  openModal('إضافة عمل سابق للأرشيف', areaDatalist + `
    <div class="space-y-2 text-xs">
      <input id="wTitle" placeholder="عنوان المشروع (مثلاً: برجولة لافيدا 8×5م)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="wClient" placeholder="اسم العميل / المكان المشهور (مثلاً: محل لونا)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="wArea" list="egyptAreasList" placeholder="المنطقة (مثلاً: التجمع الأول)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="wDate" type="date" value="${typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10)}" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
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
    </div>`);
}

function saveNewProject() {
  const title = document.getElementById('wTitle').value.trim();
  if (!title) return showToast('اكتب عنوان المشروع أولاً');
  const newW = {
    id: uid('w'), title,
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
  saveData('portfolio'); closeModal(); openPortfolioFromAnywhere(newW.id); showToast('تمت إضافة المشروع للأرشيف');
}

function openEditProjectModal(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  const areaDatalist = `<datalist id="egyptAreasList">${EGYPT_GEO_ZONES.map(z => `<option value="${escAttr(z.name)}">`).join('')}</datalist>`;
  openModal(`تعديل: ${w.title}`, areaDatalist + `
    <div class="space-y-2 text-xs">
      <input id="ewTitle" value="${escAttr(w.title)}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ewClient" value="${escAttr(w.client || '')}" placeholder="العميل / المكان" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ewArea" list="egyptAreasList" value="${escAttr(w.area || '')}" placeholder="المنطقة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ewDate" type="date" value="${escAttr(w.date || '')}" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ewAddr" value="${escAttr(w.address || '')}" placeholder="العنوان التفصيلي" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ewModel" value="${escAttr(w.model || '')}" placeholder="الموديل" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ewProjArea" value="${escAttr(w.projectArea || '')}" placeholder="المساحة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ewPrice" value="${escAttr(w.price || '')}" placeholder="السعر المنفذ به" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ewMaps" value="${escAttr(w.mapsUrl || '')}" placeholder="رابط Google Maps" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <textarea id="ewNotes" rows="2" placeholder="ملاحظات" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(w.notes || '')}</textarea>
      ${buildPortfolioLinkSelects(w.productId || '', w.clientId || '', w.pricingId || '', 'ew')}
      <button onclick="saveProjectEdits('${escAttr(w.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteProject('${escAttr(w.id)}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف المشروع</button>
    </div>`);
}

function saveProjectEdits(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  const t = document.getElementById('ewTitle').value.trim();
  if (!t) return showToast('اكتب عنوان المشروع أولاً');
  w.title = t;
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
  w.updatedAt = nowTrustedMs();
  saveData('portfolio'); closeModal(); openPortfolioDetail(wid); showToast('تم تحديث المشروع والروابط');
}

function deleteProject(wid) {
  const w = appData.portfolio.find(x => x.id === wid);
  confirmAction('حذف مشروع', `هل أنت متأكد من حذف «${w ? w.title : 'هذا المشروع'}» من سابقة الأعمال؟`, async () => {
    if (w && Array.isArray(w.media)) {
      for (const m of w.media) await deleteMediaBinaryFiles(m);
    }
    if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('portfolio', wid);
    appData.portfolio = appData.portfolio.filter(x => x.id !== wid);
    saveData('portfolio'); closePortfolioPage(); renderPortfolio(); showToast('تم حذف المشروع');
  });
}
