// Elfarouk Egypt — Materials Module (kg / m2 / linear / unit + Camera/Video + Safe Escaping)
let currentMatGroupId = null;
let _matLimit = 40;

const debouncedRenderMaterials = debounce(() => {
  _matLimit = 40;
  renderMaterials();
}, 120);

function matUnitLabel(method) {
  if (method === 'kg') return 'كجم';
  if (method === 'linear') return 'م.ط';
  if (method === 'unit') return 'وحدة';
  return 'م²';
}

function matMethodShort(method) {
  if (method === 'kg') return 'بالكيلو';
  if (method === 'linear') return 'بالمتر الطولي';
  if (method === 'unit') return 'بالوحدة';
  return 'بالمتر²';
}

function matMethodFull(method) {
  if (method === 'kg') return '1. السعر للكيلو (ج.م / كجم)';
  if (method === 'linear') return '3. السعر بالمتر الطولي (ج.م / م.ط)';
  if (method === 'unit') return '4. السعر للوحدة (ج.م / قطعة)';
  return '2. السعر للمتر المربع (ج.م / م²)';
}

function findMaterialGroupAndItem(mid) {
  for (const g of (appData.materialGroups || [])) {
    const it = (g.items || []).find(i => i.id === mid);
    if (it) return { group: g, item: it };
  }
  return null;
}

function closeMaterialPage() {
  document.getElementById('materialPageView').classList.add('hidden');
  document.getElementById('materialsBrowseView').classList.remove('hidden');
}

function navigateMatGroup(gid) {
  currentMatGroupId = gid;
  _matLimit = 40;
  const s = document.getElementById('matSearch');
  if (s) s.value = '';
  renderMaterials();
}

function loadMoreMaterials() {
  _matLimit += 40;
  renderMaterials();
}

function toggleMatGroupStar(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (g) { g.starred = !g.starred; saveData(); renderMaterials(); }
}

function toggleMatItemStar(gid, mid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const it = g ? g.items.find(i => i.id === mid) : null;
  if (it) { it.starred = !it.starred; saveData(); renderMaterials(); }
}

function renderMaterials() {
  const searchEl = document.getElementById('matSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '');
  const bcEl = document.getElementById('matBreadcrumb');
  const activeGroup = currentMatGroupId ? appData.materialGroups.find(g => g.id === currentMatGroupId) : null;

  bcEl.innerHTML = `
    <button onclick="navigateMatGroup(null)" class="font-bold ${!activeGroup ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} flex items-center gap-1">
      <i data-lucide="layers" class="w-3.5 h-3.5"></i> الماتيريالز
    </button>
    ${activeGroup ? `<span class="text-zinc-400">/</span><span class="font-bold text-red-600 dark:text-red-400">${escHtml(activeGroup.emoji || '')} ${escHtml(activeGroup.name)}</span>` : ''}`;

  const grid = document.getElementById('materialsGrid');

  if (q) {
    const allItems = [];
    (appData.materialGroups || []).forEach(g => (g.items || []).forEach(i => {
      const hay = normalizeAr(`${i.name} ${i.note || ''} ${g.name} ${i.manufacturer || ''} ${i.origin || ''} ${i.warranty || ''}`);
      if (hay.includes(q)) allItems.push({ item: i, gid: g.id });
    }));
    const visible = allItems.slice(0, _matLimit);
    const rem = allItems.length - visible.length;
    grid.innerHTML = visible.length
      ? visible.map(x => renderMatItemTile(x.gid, x.item)).join('') + (rem > 0 ? `<div class="col-span-2 sm:col-span-3 pt-1"><button onclick="loadMoreMaterials()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem})</button></div>` : '')
      : '<div class="col-span-2 sm:col-span-3 text-center py-8 text-xs text-zinc-400">لا توجد نتائج مطابقة</div>';
    renderLucide(bcEl);
    renderLucide(grid);
    hydrateAllVisibleThumbs(grid);
    return;
  }

  if (!activeGroup) {
    const groups = [...(appData.materialGroups || [])].sort((a, b) => {
      if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });
    grid.innerHTML = groups.length ? groups.map(g => `
      <div class="relative bg-white dark:bg-zinc-900 border ${g.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[142px]">
        <div class="w-full flex items-center justify-between">
          <button onclick="event.stopPropagation(); toggleMatGroupStar('${escAttr(g.id)}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <i data-lucide="star" class="w-4 h-4 ${g.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
          </button>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">${(g.items || []).length} خامة</span>
        </div>
        <div onclick="navigateMatGroup('${escAttr(g.id)}')" class="flex-1 flex flex-col items-center justify-center py-2 cursor-pointer w-full">
          <div class="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center text-2xl mb-2 shadow-inner">${escHtml(g.emoji || '📦')}</div>
          <div class="text-xs font-extrabold leading-snug">${escHtml(g.name)}</div>
        </div>
        <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          <button onclick="event.stopPropagation(); openEditMaterialGroupModal('${escAttr(g.id)}')" class="text-zinc-500 hover:text-red-600 font-semibold truncate max-w-[100px]">تعديل</button>
          <button onclick="event.stopPropagation(); deleteMaterialGroup('${escAttr(g.id)}')" class="text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>
      </div>`).join('') : `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="text-3xl">🧱</div>
        <div class="text-xs font-bold text-zinc-500">لا توجد مجموعات خامات بعد</div>
        <button onclick="openAddMaterialGroupModal()" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة مجموعة</button>
      </div>`;
  } else {
    const items = [...(activeGroup.items || [])].sort((a, b) => {
      if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
      if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });
    const visible = items.slice(0, _matLimit);
    const rem = items.length - visible.length;
    grid.innerHTML = visible.length ? visible.map(i => renderMatItemTile(activeGroup.id, i)).join('') + (rem > 0 ? `<div class="col-span-2 sm:col-span-3 pt-1"><button onclick="loadMoreMaterials()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem})</button></div>` : '') : `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="text-3xl">🧵</div>
        <div class="text-xs font-bold text-zinc-500">لا توجد خامات في هذه المجموعة بعد</div>
        <button onclick="openAddMaterialItemModal('${escAttr(activeGroup.id)}')" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة خامة</button>
      </div>`;
  }
  renderLucide(bcEl);
  renderLucide(grid);
  hydrateAllVisibleThumbs(grid);
}

function renderMatItemTile(gid, i) {
  const heroInfo = getHeroMediaInfo(i);
  const hero = heroInfo.item;
  const inlineSrc = hero ? (hero.thumbUrl || (hero.kind === 'image' ? hero.dataUrl : '') || '') : '';
  const encodedThumb = (hero && !inlineSrc && (hero.thumbPath || hero.thumbBlobKey || hero.filePath || hero.blobKey))
    ? encodeURIComponent(JSON.stringify({
        kind: hero.kind, filePath: hero.filePath || '', thumbPath: hero.thumbPath || '',
        blobKey: hero.blobKey || '', thumbBlobKey: hero.thumbBlobKey || ''
      }))
    : '';

  return `
    <div class="relative bg-white dark:bg-zinc-900 border ${i.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[142px]">
      <div class="w-full flex items-center justify-between">
        <button onclick="event.stopPropagation(); toggleMatItemStar('${escAttr(gid)}','${escAttr(i.id)}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
          <i data-lucide="star" class="w-4 h-4 ${i.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
        </button>
        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400">${fmt(i.cost)} ج/${matUnitLabel(i.priceMethod)}</span>
      </div>
      <div onclick="openMaterialDetail('${escAttr(i.id)}')" class="flex-1 flex flex-col items-center justify-center py-2 cursor-pointer w-full">
        ${(inlineSrc || encodedThumb)
          ? `<img ${inlineSrc ? `src="${escAttr(inlineSrc)}"` : ''} ${encodedThumb ? `data-media-json="${encodedThumb}"` : ''} loading="lazy" class="w-12 h-12 rounded-xl object-cover mb-1.5 border border-zinc-200 dark:border-zinc-700 ${inlineSrc ? '' : 'opacity-0'}" />`
          : `<div class="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center text-2xl mb-2 shadow-inner">${escHtml(i.emoji || '🧵')}</div>`}
        <div class="text-xs font-extrabold leading-snug line-clamp-2">${escHtml(i.name)}</div>
      </div>
      <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
        <span class="text-zinc-400">${matMethodShort(i.priceMethod)}</span>
        <button onclick="event.stopPropagation(); deleteMaterialItem('${escAttr(gid)}','${escAttr(i.id)}')" class="text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
      </div>
    </div>`;
}

function getFilledSpecsList(group, item) {
  const list = [];
  if (item.manufacturer && item.manufacturer.trim()) list.push({ label: 'الشركة المصنعة', value: item.manufacturer.trim() });
  if (item.origin && item.origin.trim()) list.push({ label: 'بلد المنشأ', value: item.origin.trim() });
  const tpl = SPEC_TEMPLATES[group.specType || 'general'] || SPEC_TEMPLATES.general;
  const specs = item.specs || {};
  tpl.fields.forEach(f => {
    if (specs[f.key] && String(specs[f.key]).trim() !== '') {
      list.push({ label: f.label, value: specs[f.key] });
    }
  });
  return list;
}

function openMaterialDetail(mid) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const { group, item } = found;

  document.getElementById('materialsBrowseView').classList.add('hidden');
  const page = document.getElementById('materialPageView');
  page.classList.remove('hidden');

  const heroInfo = getHeroMediaInfo(item);
  const heroItem = heroInfo.item;
  const heroIdx = heroInfo.sortedIndex;
  const filledSpecs = getFilledSpecsList(group, item);

  const specsHtml = filledSpecs.length ? filledSpecs.map(sp => `
    <div class="bg-zinc-50 dark:bg-zinc-800/80 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-between text-xs gap-2">
      <span class="text-zinc-500 dark:text-zinc-400">${escHtml(sp.label)}</span>
      <strong class="text-zinc-900 dark:text-zinc-100 text-left">${escHtml(sp.value)}</strong>
    </div>`).join('') : '<div class="text-xs text-zinc-400 py-1">لا توجد مواصفات مسجلة</div>';

  const mediaHtml = renderMediaGridHtml(item, 'material', item.id, `
    <button onclick="openMediaCaptureModal('material', '${escAttr(item.id)}')" class="col-span-3 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:border-red-500">
      <i data-lucide="image-plus" class="w-7 h-7"></i>
      <span class="text-xs font-bold">اضغط لالتقاط صورة / تصوير فيديو / اختيار من المعرض</span>
    </button>`);

  const heroInlineSrc = heroItem ? (heroItem.thumbUrl || (heroItem.kind === 'image' ? heroItem.dataUrl : '') || '') : '';
  const heroMetaJson = (heroItem && !heroInlineSrc && (heroItem.thumbPath || heroItem.thumbBlobKey || heroItem.filePath || heroItem.blobKey))
    ? encodeURIComponent(JSON.stringify({
        kind: heroItem.kind, filePath: heroItem.filePath || '', thumbPath: heroItem.thumbPath || '',
        blobKey: heroItem.blobKey || '', thumbBlobKey: heroItem.thumbBlobKey || ''
      }))
    : '';

  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="closeMaterialPage(); renderMaterials();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="openMediaCaptureModal('material', '${escAttr(item.id)}')" class="inline-flex items-center gap-1 bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i> صور/فيديو
        </button>
        <button onclick="shareMaterialToClient('${escAttr(item.id)}', ${heroIdx >= 0 ? heroIdx : 0})" class="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div onclick="${heroItem ? `openLightbox('${escAttr(item.id)}', ${heroIdx}, 'material')` : ''}" class="w-20 h-20 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${heroItem ? 'cursor-pointer' : ''} relative">
        ${heroItem && (heroInlineSrc || heroMetaJson)
          ? `<img ${heroInlineSrc ? `src="${escAttr(heroInlineSrc)}"` : ''} ${heroMetaJson ? `data-media-json="${heroMetaJson}"` : ''} class="w-full h-full object-cover ${heroInlineSrc ? '' : 'opacity-0'}" />
             ${heroItem.kind === 'video' ? `<span class="absolute inset-0 flex items-center justify-center bg-black/30"><i data-lucide="play" class="w-6 h-6 text-white fill-white"></i></span>` : ''}`
          : `<span class="text-4xl">${escHtml(item.emoji || '🧵')}</span>`}
      </div>
      <div class="flex-1 min-w-0 pt-0.5">
        <div class="flex items-center gap-1.5">
          <span class="text-lg leading-none">${escHtml(item.emoji || '')}</span>
          <h2 class="text-base font-extrabold font-display text-zinc-900 dark:text-white truncate">${escHtml(item.name)}</h2>
        </div>
        <p class="text-xs text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed whitespace-pre-wrap">${escHtml(item.note || 'لا توجد ملاحظات')}</p>
        ${item.warranty && item.warranty !== '-' ? `<span class="inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300">ضمان ${escHtml(item.warranty)}</span>` : ''}
      </div>
      <button onclick="openMaterialSettingsModal('${escAttr(item.id)}')" title="إعدادات الخامة والمواصفات والسعر"
        class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
        <i data-lucide="settings" class="w-5 h-5"></i>
      </button>
    </div>

    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group" open>
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-sm font-display">
        <span>المواصفات الفنية (${filledSpecs.length})</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-3 pb-3 pt-1 space-y-1.5 border-t border-zinc-100 dark:border-zinc-800">
        ${specsHtml}
      </div>
    </details>

    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-sm font-display">
        <span>سعر الشراء</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-4 pb-3 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs flex items-center justify-between">
        <span class="text-zinc-500">${matMethodFull(item.priceMethod)}</span>
        <strong class="text-base text-red-600 dark:text-red-400">${fmt(item.cost)} ج.م / ${matUnitLabel(item.priceMethod)}</strong>
      </div>
    </details>

    <div class="grid grid-cols-3 gap-2">
      ${mediaHtml}
    </div>
  `;
  renderLucide(page);
  hydrateAllVisibleThumbs(page);
}

async function shareMaterialToClient(mid, mediaIdx = 0) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const { group, item } = found;
  const filledSpecs = getFilledSpecsList(group, item);
  let text = `*الفاروق إيجيبت (Elfarouk Egypt)*\n📌 *خامة: ${item.name}*\n`;
  if (item.warranty && item.warranty !== '-') text += `🛡️ الضمان: ${item.warranty}\n`;
  if (item.note) text += `${item.note}\n`;
  if (filledSpecs.length) {
    text += `\n📋 *المواصفات الفنية:*\n`;
    filledSpecs.forEach(sp => { text += `• ${sp.label}: ${sp.value}\n`; });
  }
  text = text.trim();

  const sorted = getSortedMedia(item);
  const mediaItem = sorted[mediaIdx] || null;
  await shareTextAndMedia(item.name, text, mediaItem);
}

function buildSpecInputsHtml(specType, existingSpecs) {
  const tpl = SPEC_TEMPLATES[specType || 'general'] || SPEC_TEMPLATES.general;
  const cur = existingSpecs || {};
  return `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
      <div class="font-bold text-red-600 dark:text-red-400">مواصفات (${escHtml(tpl.label)}) — اختياري:</div>
      ${tpl.fields.map(f => `
        <div>
          <label class="block text-[11px] text-zinc-500 mb-0.5">${escHtml(f.label)}</label>
          <input data-spec-key="${escAttr(f.key)}" value="${escAttr(cur[f.key] || '')}" placeholder="${escAttr(f.ph)}"
            class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs" />
        </div>`).join('')}
    </div>`;
}

function collectSpecInputs() {
  const out = {};
  document.querySelectorAll('[data-spec-key]').forEach(el => {
    const val = el.value.trim();
    if (val) out[el.getAttribute('data-spec-key')] = val;
  });
  return out;
}

function openMaterialSettingsModal(mid) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const { group, item } = found;
  document.getElementById('modalTitle').textContent = `إعدادات: ${item.name}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="emEmoji" value="${escAttr(item.emoji || '🧵')}" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="emName" value="${escAttr(item.name)}" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <select id="emMethod" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg font-bold">
          <option value="kg" ${item.priceMethod === 'kg' ? 'selected' : ''}>1. السعر للكيلو (كجم)</option>
          <option value="m2" ${item.priceMethod === 'm2' ? 'selected' : ''}>2. السعر للمتر المربع (م²)</option>
          <option value="linear" ${item.priceMethod === 'linear' ? 'selected' : ''}>3. السعر بالمتر الطولي (م.ط)</option>
          <option value="unit" ${item.priceMethod === 'unit' ? 'selected' : ''}>4. السعر للوحدة (قطعة)</option>
        </select>
        <input id="emCost" type="number" step="0.1" value="${escAttr(item.cost)}" placeholder="سعر الشراء بالسوق" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="emMfg" value="${escAttr(item.manufacturer || '')}" placeholder="الشركة المصنعة (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="emOrigin" value="${escAttr(item.origin || '')}" placeholder="بلد المنشأ (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <input id="emWarranty" value="${escAttr(item.warranty || '')}" placeholder="الضمان (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <textarea id="emNote" rows="2" placeholder="وصف / ملاحظات" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg">${escHtml(item.note || '')}</textarea>
      ${buildSpecInputsHtml(group.specType, item.specs)}
      <button onclick="saveMaterialEdits('${escAttr(item.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteMaterialItem('${escAttr(group.id)}','${escAttr(item.id)}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف الخامة</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveMaterialEdits(mid) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const it = found.item;
  const name = document.getElementById('emName').value.trim();
  if (!name) return showToast('اكتب اسم الخامة أولاً');
  it.name = name;
  it.emoji = document.getElementById('emEmoji').value.trim() || '🧵';
  it.priceMethod = document.getElementById('emMethod').value;
  it.cost = Math.max(0, Number(document.getElementById('emCost').value) || 0);
  it.manufacturer = document.getElementById('emMfg').value.trim();
  it.origin = document.getElementById('emOrigin').value.trim();
  it.warranty = document.getElementById('emWarranty').value.trim() || '-';
  it.note = document.getElementById('emNote').value.trim();
  it.specs = collectSpecInputs();
  saveData(); closeModal(); openMaterialDetail(mid); showToast('تم تحديث الخامة والمواصفات');
}

function openAddMaterialHere() {
  if (currentMatGroupId) openAddMaterialItemModal(currentMatGroupId);
  else openAddMaterialGroupModal();
}

function openAddMaterialGroupModal() {
  document.getElementById('modalTitle').textContent = 'إضافة مجموعة ماتيريالز جديدة';
  const specOpts = Object.entries(SPEC_TEMPLATES).map(([k, v]) => `<option value="${escAttr(k)}">${escHtml(v.label)}</option>`).join('');
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="mgEmoji" value="🧱" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="mgName" placeholder="اسم المجموعة (مثلاً: الإكسسوارات)" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div>
        <label class="block text-[11px] font-bold mb-1">قالب المواصفات الفنية للمجموعة:</label>
        <select id="mgSpecType" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg">${specOpts}</select>
      </div>
      <button onclick="saveMaterialGroup()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ المجموعة</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveMaterialGroup() {
  const name = document.getElementById('mgName').value.trim();
  if (!name) return showToast('اكتب اسم المجموعة أولاً');
  appData.materialGroups.push({
    id: uid('mg'), name,
    emoji: document.getElementById('mgEmoji').value.trim() || '📦',
    specType: document.getElementById('mgSpecType').value || 'general',
    starred: false, items: []
  });
  saveData(); closeModal(); renderMaterials(); showToast('تمت إضافة المجموعة');
}

function openEditMaterialGroupModal(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (!g) return;
  document.getElementById('modalTitle').textContent = `تعديل مجموعة: ${g.name}`;
  const specOpts = Object.entries(SPEC_TEMPLATES).map(([k, v]) => `<option value="${escAttr(k)}" ${g.specType === k ? 'selected' : ''}>${escHtml(v.label)}</option>`).join('');
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="emgEmoji" value="${escAttr(g.emoji || '📦')}" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="emgName" value="${escAttr(g.name)}" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div>
        <label class="block text-[11px] font-bold mb-1">قالب المواصفات الفنية:</label>
        <select id="emgSpecType" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg">${specOpts}</select>
      </div>
      <button onclick="saveEditedMaterialGroup('${escAttr(gid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveEditedMaterialGroup(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (!g) return;
  const name = document.getElementById('emgName').value.trim();
  if (!name) return showToast('اكتب اسم المجموعة أولاً');
  g.name = name;
  g.emoji = document.getElementById('emgEmoji').value.trim() || '📦';
  g.specType = document.getElementById('emgSpecType').value || 'general';
  saveData(); closeModal(); renderMaterials(); showToast('تم تحديث المجموعة');
}

function openAddMaterialItemModal(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  document.getElementById('modalTitle').textContent = `إضافة خامة في: ${g ? g.name : ''}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="miEmoji" value="🧵" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="miName" placeholder="اسم الخامة" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <select id="miMethod" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg font-bold">
          <option value="kg">1. السعر للكيلو (كجم)</option>
          <option value="m2">2. السعر للمتر المربع (م²)</option>
          <option value="linear">3. السعر بالمتر الطولي (م.ط)</option>
          <option value="unit">4. السعر للوحدة (قطعة)</option>
        </select>
        <input id="miCost" type="number" step="0.1" placeholder="سعر الشراء بالسوق" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="miMfg" placeholder="الشركة المصنعة (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="miOrigin" placeholder="بلد المنشأ (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <input id="miWarranty" placeholder="الضمان (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <input id="miNote" placeholder="ملاحظات فنية (تظهر للعميل)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      ${buildSpecInputsHtml(g ? g.specType : 'general', {})}
      <button onclick="saveMaterialItem('${escAttr(gid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الخامة</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveMaterialItem(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const name = document.getElementById('miName').value.trim();
  if (!g) return;
  if (!name) return showToast('اكتب اسم الخامة أولاً');
  g.items.push({
    id: uid('mat'),
    name,
    emoji: document.getElementById('miEmoji').value.trim() || '🧵',
    priceMethod: document.getElementById('miMethod').value,
    cost: Math.max(0, Number(document.getElementById('miCost').value) || 0),
    manufacturer: document.getElementById('miMfg').value.trim(),
    origin: document.getElementById('miOrigin').value.trim(),
    warranty: document.getElementById('miWarranty').value.trim() || '-',
    note: document.getElementById('miNote').value.trim() || '',
    specs: collectSpecInputs(),
    starred: false,
    createdAt: Date.now(),
    media: []
  });
  saveData(); closeModal(); renderMaterials(); showToast('تمت إضافة الخامة');
}

function deleteMaterialGroup(gid) {
  const grp = appData.materialGroups.find(g => g.id === gid);
  confirmAction('حذف مجموعة خامات', `هل أنت متأكد من حذف «${grp ? grp.name : 'هذه المجموعة'}» وجميع خاماتها؟`, async () => {
    if (grp && Array.isArray(grp.items)) {
      for (const it of grp.items) {
        if (Array.isArray(it.media)) {
          for (const m of it.media) await deleteMediaBinaryFiles(m);
        }
      }
    }
    if (currentMatGroupId === gid) currentMatGroupId = null;
    appData.materialGroups = appData.materialGroups.filter(g => g.id !== gid);
    saveData(); renderMaterials(); showToast('تم حذف المجموعة');
  });
}

function deleteMaterialItem(gid, mid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const it = g ? g.items.find(i => i.id === mid) : null;
  if (!g) return;
  confirmAction('حذف خامة', `هل أنت متأكد من حذف «${it ? it.name : 'هذه الخامة'}»؟`, async () => {
    if (it && Array.isArray(it.media)) {
      for (const m of it.media) await deleteMediaBinaryFiles(m);
    }
    g.items = g.items.filter(i => i.id !== mid);
    saveData(); closeMaterialPage(); renderMaterials(); showToast('تم الحذف');
  });
}
