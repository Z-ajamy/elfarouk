// Elfarouk Egypt — Materials Module (kg / m2 / linear / unit + Camera/Video + Safe Escaping)
let currentMatGroupId = null;
let _activeMaterialDetailId = null;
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

function getMaterialGroupPath(gid) {
  const path = [];
  const seen = new Set();
  let cur = gid;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const g = (appData.materialGroups || []).find(x => x.id === cur);
    if (!g) break;
    path.unshift(g);
    cur = g.parentId || null;
  }
  return path;
}

function getMaterialGroupPathText(gid) {
  const path = getMaterialGroupPath(gid);
  return path.map(g => g.name).join(' › ');
}

function closeMaterialPage() {
  _activeMaterialDetailId = null;
  document.getElementById('materialPageView').classList.add('hidden');
  document.getElementById('materialsBrowseView').classList.remove('hidden');
}

function navigateMatGroup(gid) {
  currentMatGroupId = gid;
  _matLimit = 40;
  const s = document.getElementById('matSearch');
  if (s) {
    s.value = '';
    if (typeof syncSearchClearBtnForInput === 'function') syncSearchClearBtnForInput(s);
  }
  renderMaterials();
}

function loadMoreMaterials() {
  _matLimit += 40;
  renderMaterials();
}

function toggleMatGroupStar(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (g) { g.starred = !g.starred; saveData('materialGroups'); renderMaterials(); }
}

function toggleMatItemStar(gid, mid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const it = g ? g.items.find(i => i.id === mid) : null;
  if (it) { it.starred = !it.starred; saveData('materialGroups'); renderMaterials(); }
}

function renderMaterials() {
  const searchEl = document.getElementById('matSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '');
  const bcEl = document.getElementById('matBreadcrumb');
  const allGroups = appData.materialGroups || [];
  const activeGroup = currentMatGroupId ? allGroups.find(g => g.id === currentMatGroupId) : null;
  const path = activeGroup ? getMaterialGroupPath(activeGroup.id) : [];

  bcEl.innerHTML = `
    <div class="flex items-center flex-wrap gap-1.5 flex-1 min-w-0">
      <button onclick="navigateMatGroup(null)" class="font-bold ${!activeGroup ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} flex items-center gap-1">
        <i data-lucide="layers" class="w-3.5 h-3.5"></i> الماتيريالز
      </button>
      ${path.map((g, idx) => `
        <span class="text-zinc-400">/</span>
        <button onclick="navigateMatGroup('${escAttr(g.id)}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'} inline-flex items-center gap-1">${renderIconHtml(g.icon || g.emoji, 'w-3.5 h-3.5', 'folder')} ${escHtml(g.name)}</button>
      `).join('')}
    </div>
    ${activeGroup ? `
      <button onclick="openEditMaterialGroupModal('${escAttr(activeGroup.id)}')" title="تعديل المجلد الحالي"
        class="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 transition">
        <i data-lucide="pencil" class="w-3 h-3"></i> تعديل المجلد
      </button>` : ''}`;

  const childGroupCountMap = new Map();
  for (let i = 0; i < allGroups.length; i++) {
    const pid = allGroups[i].parentId || null;
    if (pid) childGroupCountMap.set(pid, (childGroupCountMap.get(pid) || 0) + 1);
  }

  const renderGroupTile = (g) => {
    const subGrpCnt = childGroupCountMap.get(g.id) || 0;
    const itemCnt = (g.items || []).length;
    const badgeParts = [];
    if (subGrpCnt) badgeParts.push(`${subGrpCnt} مجلد`);
    if (itemCnt || !subGrpCnt) badgeParts.push(`${itemCnt} خامة`);
    const hero = typeof getHeroMediaInfo === 'function' ? getHeroMediaInfo(g).item : null;
    const heroSpec = typeof getMediaThumbSpec === 'function' ? getMediaThumbSpec(hero) : { hasVisual: false };
    return `
      <div class="relative bg-white dark:bg-zinc-900 border ${g.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-2.5 sm:p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[168px]">
        <div class="w-full flex items-center justify-between">
          <button onclick="event.stopPropagation(); toggleMatGroupStar('${escAttr(g.id)}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <i data-lucide="star" class="w-4 h-4 ${g.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
          </button>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">${badgeParts.join(' • ')}</span>
        </div>
        <div onclick="navigateMatGroup('${escAttr(g.id)}')" class="flex-1 flex flex-col items-center justify-center py-1.5 cursor-pointer w-full">
          ${heroSpec.hasVisual ? `
            <div class="w-full h-24 sm:h-28 rounded-xl bg-zinc-100 dark:bg-zinc-800 overflow-hidden mb-2 border border-zinc-200/80 dark:border-zinc-700/80 shrink-0 relative">
              ${buildMediaThumbImgTag(hero, 'w-full h-full object-cover transition-opacity')}
              ${hero && hero.kind === 'video' ? `<span class="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center shadow-sm"><i data-lucide="play" class="w-3 h-3 fill-white"></i></span>` : ''}
            </div>
          ` : `<div class="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center mb-2 shadow-inner">${renderIconHtml(g.icon || g.emoji, 'w-7 h-7 text-red-600 dark:text-red-400', 'folder')}</div>`}
          <div class="text-xs font-extrabold leading-snug line-clamp-2">${escHtml(g.name)}</div>
        </div>
        <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          <button onclick="event.stopPropagation(); openEditMaterialGroupModal('${escAttr(g.id)}')" class="text-zinc-600 dark:text-zinc-300 hover:text-red-600 font-bold truncate max-w-[100px]">تعديل</button>
          <button onclick="event.stopPropagation(); deleteMaterialGroup('${escAttr(g.id)}')" class="text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>
      </div>`;
  };

  const grid = document.getElementById('materialsGrid');

  if (q) {
    const entries = [];
    allGroups.forEach(g => {
      if (normalizeAr(g.name).includes(q)) entries.push({ kind: 'group', group: g });
      (g.items || []).forEach(i => {
        const hay = normalizeAr(`${i.name} ${i.note || ''} ${g.name} ${i.manufacturer || ''} ${i.origin || ''} ${i.warranty || ''}`);
        if (hay.includes(q)) entries.push({ kind: 'item', item: i, gid: g.id });
      });
    });
    const visible = entries.slice(0, _matLimit);
    const rem = entries.length - visible.length;
    grid.innerHTML = visible.length
      ? visible.map(x => x.kind === 'group' ? renderGroupTile(x.group) : renderMatItemTile(x.gid, x.item)).join('') + (rem > 0 ? `<div class="col-span-2 sm:col-span-3 pt-1"><button onclick="loadMoreMaterials()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem})</button></div>` : '')
      : '<div class="col-span-2 sm:col-span-3 text-center py-8 text-xs text-zinc-400">لا توجد نتائج مطابقة</div>';
    renderLucide(bcEl);
    renderLucide(grid);
    hydrateAllVisibleThumbs(grid);
    return;
  }

  const parentMatchId = activeGroup ? activeGroup.id : null;
  const subGroups = allGroups.filter(g => (g.parentId || null) === parentMatchId).sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (a.name || '').localeCompare(b.name || '', 'ar');
  });

  if (!activeGroup) {
    grid.innerHTML = subGroups.length ? subGroups.map(renderGroupTile).join('') : `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center"><i data-lucide="boxes" class="w-6 h-6"></i></div>
        <div class="text-xs font-bold text-zinc-500">لا توجد مجلدات خامات بعد</div>
        <button onclick="openAddMaterialGroupModal(null)" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة مجلد</button>
      </div>`;
  } else {
    const items = [...(activeGroup.items || [])].sort((a, b) => {
      if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
      if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });
    const combined = [
      ...subGroups.map(g => ({ kind: 'group', group: g })),
      ...items.map(i => ({ kind: 'item', item: i, gid: activeGroup.id }))
    ];
    const visible = combined.slice(0, _matLimit);
    const rem = combined.length - visible.length;
    grid.innerHTML = visible.length
      ? visible.map(x => x.kind === 'group' ? renderGroupTile(x.group) : renderMatItemTile(x.gid, x.item)).join('') + (rem > 0 ? `<div class="col-span-2 sm:col-span-3 pt-1"><button onclick="loadMoreMaterials()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem})</button></div>` : '')
      : `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2.5">
        <div class="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center"><i data-lucide="layers" class="w-6 h-6"></i></div>
        <div class="text-xs font-bold text-zinc-500">هذا المجلد فارغ حالياً</div>
        <div class="flex items-center justify-center gap-2 flex-wrap">
          <button onclick="openAddMaterialItemModal('${escAttr(activeGroup.id)}')" class="bg-red-600 text-white px-3.5 py-2 rounded-xl text-xs font-bold">+ إضافة خامة</button>
          <button onclick="openAddMaterialGroupModal('${escAttr(activeGroup.id)}')" class="bg-zinc-900 dark:bg-zinc-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold">+ مجلد فرعي</button>
        </div>
      </div>`;
  }
  renderLucide(bcEl);
  renderLucide(grid);
  hydrateAllVisibleThumbs(grid);
}

function renderMatItemTile(gid, i) {
  const hero = getHeroMediaInfo(i).item;
  const heroSpec = getMediaThumbSpec(hero);

  return `
    <div class="relative bg-white dark:bg-zinc-900 border ${i.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-2.5 sm:p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[168px]">
      <div class="w-full flex items-center justify-between gap-1">
        <button onclick="event.stopPropagation(); toggleMatItemStar('${escAttr(gid)}','${escAttr(i.id)}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
          <i data-lucide="star" class="w-4 h-4 ${i.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
        </button>
        <span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400">${fmt(i.cost)} ج/${matUnitLabel(i.priceMethod)}</span>
      </div>
      <div onclick="openMaterialDetail('${escAttr(i.id)}')" class="flex-1 flex flex-col items-center justify-center py-1.5 cursor-pointer w-full">
        ${heroSpec.hasVisual ? `
          <div class="w-full h-24 sm:h-28 rounded-xl bg-zinc-100 dark:bg-zinc-800 overflow-hidden mb-2 border border-zinc-200/80 dark:border-zinc-700/80 shrink-0 relative">
            ${buildMediaThumbImgTag(hero, 'w-full h-full object-cover transition-opacity')}
            ${hero && hero.kind === 'video' ? `<span class="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center shadow-sm"><i data-lucide="play" class="w-3 h-3 fill-white"></i></span>` : ''}
          </div>
        ` : `<div class="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center mb-2 shadow-inner">${renderIconHtml(i.icon || i.emoji, 'w-7 h-7 text-red-600 dark:text-red-400', 'layers')}</div>`}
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
  _activeMaterialDetailId = mid;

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

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="goBackOrFallback(() => { closeMaterialPage(); renderMaterials(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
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
      <div onclick="${heroItem ? `openLightbox('${escAttr(item.id)}', ${heroIdx}, 'material')` : ''}" class="w-24 h-24 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${heroItem ? 'cursor-pointer' : ''} relative">
        ${renderHeroThumbContent(heroItem, renderIconHtml(item.icon || item.emoji, 'w-9 h-9 text-red-600 dark:text-red-400', 'layers'))}
      </div>
      <div class="flex-1 min-w-0 pt-0.5">
        <div class="flex items-center gap-1.5">
          ${renderIconHtml(item.icon || item.emoji, 'w-4 h-4 text-red-600 dark:text-red-400 shrink-0', 'layers')}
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
  let text = `*الفاروق إيجيبت (Elfarouk Egypt)*\n• *خامة: ${item.name}*\n`;
  if (item.warranty && item.warranty !== '-') text += `• الضمان: ${item.warranty}\n`;
  if (item.note) text += `${item.note}\n`;
  if (filledSpecs.length) {
    text += `\n*المواصفات الفنية:*\n`;
    filledSpecs.forEach(sp => { text += `• ${sp.label}: ${sp.value}\n`; });
  }
  text = text.trim();

  const sorted = getSortedMedia(item);
  const mediaItem = sorted[mediaIdx] || null;
  await shareTextAndMedia(item.name, text, mediaItem);
}

function buildSpecInputsHtml(specType, existingSpecs, heading = '') {
  const tpl = SPEC_TEMPLATES[specType || 'general'] || SPEC_TEMPLATES.general;
  const cur = existingSpecs || {};
  return `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
      <div class="font-bold text-red-600 dark:text-red-400">${escHtml(heading || `مواصفات (${tpl.label}) — اختياري:`)}</div>
      ${tpl.fields.map(f => `
        <div>
          <label class="block text-[11px] text-zinc-500 mb-0.5">${escHtml(f.label)}</label>
          <input data-spec-key="${escAttr(f.key)}" value="${escAttr(cur[f.key] || '')}" placeholder="${escAttr(f.ph)}"
            class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg text-xs" />
        </div>`).join('')}
    </div>`;
}

function collectSpecInputs(rootEl = null) {
  const out = {};
  const scope = rootEl || document;
  scope.querySelectorAll('[data-spec-key]').forEach(el => {
    const val = el.value.trim();
    if (val) out[el.getAttribute('data-spec-key')] = val;
  });
  return out;
}

function getMaterialGroupTemplate(groupId) {
  const empty = {
    specType: 'general',
    priceMethod: 'm2',
    cost: '',
    manufacturer: '',
    origin: '',
    warranty: '',
    note: '',
    specs: {}
  };
  if (!groupId) return empty;
  const path = getMaterialGroupPath(groupId);
  if (!path.length) return empty;
  const out = { ...empty, specs: {} };
  for (let i = 0; i < path.length; i++) {
    const g = path[i];
    if (!g) continue;
    if (g.specType) out.specType = g.specType;
    if (g.defaultPriceMethod) out.priceMethod = g.defaultPriceMethod;
    if (g.defaultCost !== undefined && g.defaultCost !== null && g.defaultCost !== '') out.cost = g.defaultCost;
    if (String(g.defaultManufacturer || '').trim()) out.manufacturer = String(g.defaultManufacturer).trim();
    if (String(g.defaultOrigin || '').trim()) out.origin = String(g.defaultOrigin).trim();
    if (String(g.defaultWarranty || '').trim()) out.warranty = String(g.defaultWarranty).trim();
    if (String(g.defaultNote || '').trim()) out.note = String(g.defaultNote).trim();
    if (g.defaultSpecs && typeof g.defaultSpecs === 'object') {
      out.specs = { ...out.specs, ...g.defaultSpecs };
    }
  }
  return out;
}

function onMatGroupSpecTypeChange(containerId, specType) {
  const box = document.getElementById(containerId);
  if (!box) return;
  const currentVals = collectSpecInputs(box);
  box.innerHTML = buildSpecInputsHtml(specType || 'general', currentVals, `مواصفات افتراضية (${(SPEC_TEMPLATES[specType || 'general'] || SPEC_TEMPLATES.general).label}) للخامات الجديدة:`);
  renderLucide(box);
}

function matMethodOptions() {
  return [
    { value: 'kg', label: '1. السعر للكيلو (كجم)' },
    { value: 'm2', label: '2. السعر للمتر المربع (م²)' },
    { value: 'linear', label: '3. السعر بالمتر الطولي (م.ط)' },
    { value: 'unit', label: '4. السعر للوحدة (قطعة)' }
  ];
}

function openMaterialSettingsModal(mid) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const { group, item } = found;
  const methodSelectHtml = renderCustomSelect({
    id: 'emMethod',
    value: item.priceMethod || 'm2',
    title: 'طريقة تسعير الخامة',
    options: matMethodOptions()
  });
  const groupSelectHtml = renderCustomSelect({
    id: 'emGroupId',
    value: group.id,
    title: 'نقل الخامة إلى مجلد آخر',
    searchable: (appData.materialGroups || []).length > 6,
    options: (appData.materialGroups || []).map(g => ({ value: g.id, label: getMaterialGroupPathText(g.id) || g.name, icon: g.icon || g.emoji || 'layers' }))
  });
  const matIconOpts = [
    { value: 'layers', label: 'قماش / طبقات', icon: 'layers' },
    { value: 'shield-check', label: 'عازل / حماية', icon: 'shield-check' },
    { value: 'wrench', label: 'معادن / إكسسوار', icon: 'wrench' },
    { value: 'zap', label: 'موتور / كهرباء', icon: 'zap' },
    { value: 'lightbulb', label: 'إضاءة', icon: 'lightbulb' },
    { value: 'grid-2x2', label: 'شاتر / زجاج', icon: 'grid-2x2' },
    { value: 'ruler', label: 'قطاعات / مقاسات', icon: 'ruler' }
  ];
  const emIconSelect = renderCustomSelect({
    id: 'emIcon',
    value: resolveIconName(item.icon || item.emoji, 'layers'),
    title: 'أيقونة الخامة',
    options: matIconOpts
  });
  openModal(`إعدادات: ${item.name}`, `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-3 gap-2">
        <div>${emIconSelect}</div>
        <input id="emName" value="${escAttr(item.name)}" class="col-span-2 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">مجموعة الخامة (المجلد)</label>
        ${groupSelectHtml}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>${methodSelectHtml}</div>
        <input id="emCost" type="number" step="0.1" value="${escAttr(item.cost)}" placeholder="سعر الشراء بالسوق" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="emMfg" value="${escAttr(item.manufacturer || '')}" placeholder="الشركة المصنعة (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="emOrigin" value="${escAttr(item.origin || '')}" placeholder="بلد المنشأ (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="emWarranty" value="${escAttr(item.warranty || '')}" placeholder="الضمان (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <textarea id="emNote" rows="2" placeholder="وصف / ملاحظات" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(item.note || '')}</textarea>
      ${buildSpecInputsHtml(group.specType, item.specs)}
      <button onclick="saveMaterialEdits('${escAttr(item.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteMaterialItem('${escAttr(group.id)}','${escAttr(item.id)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف الخامة</button>
    </div>`);
}

function saveMaterialEdits(mid) {
  const found = findMaterialGroupAndItem(mid);
  if (!found) return;
  const oldGroup = found.group;
  const it = found.item;
  const name = document.getElementById('emName').value.trim();
  if (!name) return showToast('اكتب اسم الخامة أولاً');
  it.name = name;
  it.icon = valOf('emIcon', 'layers');
  it.priceMethod = document.getElementById('emMethod').value;
  it.cost = Math.max(0, Number(document.getElementById('emCost').value) || 0);
  it.manufacturer = document.getElementById('emMfg').value.trim();
  it.origin = document.getElementById('emOrigin').value.trim();
  it.warranty = document.getElementById('emWarranty').value.trim() || '-';
  it.note = document.getElementById('emNote').value.trim();
  const oldSpecs = (it.specs && typeof it.specs === 'object') ? { ...it.specs } : {};
  const oldTpl = SPEC_TEMPLATES[(oldGroup && oldGroup.specType) || 'general'] || SPEC_TEMPLATES.general;
  oldTpl.fields.forEach(f => { delete oldSpecs[f.key]; });
  it.specs = { ...oldSpecs, ...collectSpecInputs() };
  it.updatedAt = nowTrustedMs();
  const targetGroupId = valOf('emGroupId', oldGroup.id);
  if (targetGroupId && targetGroupId !== oldGroup.id) {
    const newGroup = (appData.materialGroups || []).find(g => g.id === targetGroupId);
    if (newGroup) {
      oldGroup.items = (oldGroup.items || []).filter(x => x.id !== mid);
      newGroup.items = Array.isArray(newGroup.items) ? newGroup.items : [];
      newGroup.items.push(it);
      if (currentMatGroupId === oldGroup.id) currentMatGroupId = newGroup.id;
    }
  }
  saveData('materialGroups'); closeModal(); openMaterialDetail(mid); showToast('تم تحديث الخامة والمواصفات');
}

function openAddMaterialHere() {
  if (!currentMatGroupId) return openAddMaterialGroupModal(null);
  const activeGroup = (appData.materialGroups || []).find(g => g.id === currentMatGroupId);
  if (!activeGroup) return openAddMaterialGroupModal(null);
  openModal(`إضافة داخل: ${activeGroup.name}`, `
    <div class="space-y-2.5 text-xs">
      <button type="button" onclick="openAddMaterialItemModal('${escAttr(activeGroup.id)}')" class="w-full py-3.5 px-4 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2 shadow-sm">
        <i data-lucide="plus-circle" class="w-5 h-5"></i>
        <span>إضافة خامة جديدة داخل «${escHtml(activeGroup.name)}»</span>
      </button>
      <button type="button" onclick="openAddMaterialGroupModal('${escAttr(activeGroup.id)}')" class="w-full py-3.5 px-4 rounded-2xl bg-zinc-900 dark:bg-zinc-800 hover:opacity-90 text-white font-extrabold flex items-center justify-center gap-2">
        <i data-lucide="folder-plus" class="w-5 h-5 text-amber-400"></i>
        <span>إنشاء مجلد فرعي داخل «${escHtml(activeGroup.name)}»</span>
      </button>
    </div>`);
}

function openAddMaterialGroupModal(parentGroupId = null) {
  const parentGrp = parentGroupId ? (appData.materialGroups || []).find(g => g.id === parentGroupId) : null;
  const tpl = parentGrp ? getMaterialGroupTemplate(parentGrp.id) : getMaterialGroupTemplate(null);
  const specOpts = Object.entries(SPEC_TEMPLATES).map(([k, v]) => ({ value: k, label: v.label }));
  const specSelectHtml = renderCustomSelect({
    id: 'mgSpecType',
    value: tpl.specType || 'general',
    title: 'قالب المواصفات الفنية للمجلد',
    options: specOpts,
    onChange: (val) => onMatGroupSpecTypeChange('mgSpecsContainer', val)
  });
  const methodSelectHtml = renderCustomSelect({
    id: 'mgMethod',
    value: tpl.priceMethod || 'm2',
    title: 'طريقة التسعير الافتراضية',
    options: matMethodOptions()
  });
  openModal(parentGrp ? `إنشاء مجلد فرعي داخل: ${parentGrp.name}` : 'إضافة مجلد ماتيريالز رئيسي', `
    <div class="space-y-2.5 text-xs">
      <input id="mgName" placeholder="اسم المجلد (مثلاً: أقمشة ألماني / حديد علب)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      <div class="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-2 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
        ${parentGrp ? `تم تعبئة القالب الافتراضي من «${escHtml(parentGrp.name)}» — أي خامة أو مجلد يُنشأ بالداخل سيحمل هذه البيانات تلقائياً.` : 'حدد المواصفات والبيانات الافتراضية لهذا المجلد لتُعبأ تلقائياً عند إضافة خامات أو مجلدات جديدة بداخله.'}
      </div>
      <div>
        <label class="block text-[11px] font-bold mb-1">قالب المواصفات الفنية لخامات المجلد:</label>
        ${specSelectHtml}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>${methodSelectHtml}</div>
        <input id="mgCost" type="number" step="0.1" value="${escAttr(tpl.cost)}" placeholder="سعر افتراضي (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="mgMfg" value="${escAttr(tpl.manufacturer)}" placeholder="الشركة المصنعة الافتراضية" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="mgOrigin" value="${escAttr(tpl.origin)}" placeholder="بلد المنشأ الافتراضي" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <input id="mgWarranty" value="${escAttr(tpl.warranty)}" placeholder="الضمان الافتراضي (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <input id="mgNote" value="${escAttr(tpl.note)}" placeholder="ملاحظات فنية افتراضية للخامات الجديدة" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <div id="mgSpecsContainer">${buildSpecInputsHtml(tpl.specType || 'general', tpl.specs, 'مواصفات افتراضية للخامات الجديدة:')}</div>
      <button onclick="saveMaterialGroup('${escAttr(parentGroupId || '')}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ المجلد</button>
    </div>`);
}

function saveMaterialGroup(parentGroupId = '') {
  const name = document.getElementById('mgName').value.trim();
  if (!name) return showToast('اكتب اسم المجلد أولاً');
  const stamp = nextHlcStamp();
  const rawCost = trimOf('mgCost');
  appData.materialGroups.push({
    id: uid('mg'),
    parentId: parentGroupId || null,
    name,
    icon: 'folder',
    specType: valOf('mgSpecType', 'general'),
    defaultPriceMethod: valOf('mgMethod', 'm2'),
    defaultCost: rawCost !== '' ? Math.max(0, Number(rawCost) || 0) : '',
    defaultManufacturer: trimOf('mgMfg'),
    defaultOrigin: trimOf('mgOrigin'),
    defaultWarranty: trimOf('mgWarranty'),
    defaultNote: trimOf('mgNote'),
    defaultSpecs: collectSpecInputs(document.getElementById('mgSpecsContainer')),
    starred: false,
    createdAt: stamp.hlcMs,
    updatedAt: stamp.hlcMs,
    items: []
  });
  saveData('materialGroups'); closeModal(); renderMaterials(); showToast('تمت إضافة المجلد');
}

function openEditMaterialGroupModal(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (!g) return;
  const specOpts = Object.entries(SPEC_TEMPLATES).map(([k, v]) => ({ value: k, label: v.label }));
  const specSelectHtml = renderCustomSelect({
    id: 'emgSpecType',
    value: g.specType || 'general',
    title: 'قالب المواصفات الفنية للمجلد',
    options: specOpts,
    onChange: (val) => onMatGroupSpecTypeChange('emgSpecsContainer', val)
  });
  const methodSelectHtml = renderCustomSelect({
    id: 'emgMethod',
    value: g.defaultPriceMethod || 'm2',
    title: 'طريقة التسعير الافتراضية',
    options: matMethodOptions()
  });
  const blocked = getDescendantNodeIds(appData.materialGroups || [], gid);
  const parentOpts = [
    { value: '', label: 'المستوى الرئيسي (الجذر)', icon: 'home' },
    ...(appData.materialGroups || [])
      .filter(x => !blocked.has(x.id))
      .map(x => ({ value: x.id, label: getMaterialGroupPathText(x.id) || x.name, icon: x.icon || x.emoji || 'folder' }))
  ];
  const parentSelectHtml = renderCustomSelect({
    id: 'emgParentId',
    value: g.parentId || '',
    title: 'نقل المجلد إلى مجلد آخر (يحتفظ ببياناته)',
    searchable: parentOpts.length > 6,
    options: parentOpts
  });
  openModal(`تعديل مجلد: ${g.name}`, `
    <div class="space-y-2.5 text-xs">
      <input id="emgName" value="${escAttr(g.name)}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[10px] font-bold text-zinc-500 mb-1">موقع المجلد (المجلد الأب):</label>
          ${parentSelectHtml}
        </div>
        <div>
          <label class="block text-[10px] font-bold text-zinc-500 mb-1">قالب المواصفات الفنية:</label>
          ${specSelectHtml}
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>${methodSelectHtml}</div>
        <input id="emgCost" type="number" step="0.1" value="${escAttr(g.defaultCost !== undefined && g.defaultCost !== null ? g.defaultCost : '')}" placeholder="سعر افتراضي للخامات الجديدة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="emgMfg" value="${escAttr(g.defaultManufacturer || '')}" placeholder="الشركة المصنعة الافتراضية" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="emgOrigin" value="${escAttr(g.defaultOrigin || '')}" placeholder="بلد المنشأ الافتراضي" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <input id="emgWarranty" value="${escAttr(g.defaultWarranty || '')}" placeholder="الضمان الافتراضي (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <input id="emgNote" value="${escAttr(g.defaultNote || '')}" placeholder="ملاحظات فنية افتراضية للخامات الجديدة" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <div id="emgSpecsContainer">${buildSpecInputsHtml(g.specType || 'general', g.defaultSpecs || {}, 'مواصفات افتراضية للخامات الجديدة:')}</div>
      <button onclick="saveEditedMaterialGroup('${escAttr(gid)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteMaterialGroup('${escAttr(gid)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف المجلد بالكامل</button>
    </div>`);
}

function saveEditedMaterialGroup(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  if (!g) return;
  const name = document.getElementById('emgName').value.trim();
  if (!name) return showToast('اكتب اسم المجلد أولاً');
  const blocked = getDescendantNodeIds(appData.materialGroups || [], gid);
  const newParent = valOf('emgParentId', '') || null;
  if (newParent && blocked.has(newParent)) {
    return showToast('لا يمكن نقل المجلد داخل نفسه أو مجلد فرعي منه');
  }
  const rawCost = trimOf('emgCost');
  g.name = name;
  g.icon = g.icon || 'folder';
  g.parentId = newParent;
  g.specType = valOf('emgSpecType', 'general');
  g.defaultPriceMethod = valOf('emgMethod', 'm2');
  g.defaultCost = rawCost !== '' ? Math.max(0, Number(rawCost) || 0) : '';
  g.defaultManufacturer = trimOf('emgMfg');
  g.defaultOrigin = trimOf('emgOrigin');
  g.defaultWarranty = trimOf('emgWarranty');
  g.defaultNote = trimOf('emgNote');
  g.defaultSpecs = collectSpecInputs(document.getElementById('emgSpecsContainer'));
  g.updatedAt = nowTrustedMs();
  saveData('materialGroups'); closeModal(); renderMaterials(); showToast('تم تحديث المجلد');
}

function openAddMaterialItemModal(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const tpl = getMaterialGroupTemplate(gid);
  const hasTplDefaults = !!(tpl.cost !== '' || tpl.manufacturer || tpl.origin || tpl.warranty || tpl.note || Object.keys(tpl.specs || {}).length);
  const methodSelectHtml = renderCustomSelect({
    id: 'miMethod',
    value: tpl.priceMethod || 'm2',
    title: 'طريقة تسعير الخامة',
    options: matMethodOptions()
  });
  openModal(`إضافة خامة في: ${g ? g.name : ''}`, `
    <div class="space-y-2 text-xs">
      <input id="miName" placeholder="اسم الخامة" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg font-bold" />
      ${hasTplDefaults ? `
        <div class="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-2 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
          تمت تعبئة المواصفات والأسعار تلقائياً من قالب مجلد «${escHtml(g ? g.name : '')}» — عدّل ما يناسب هذه الخامة بحرية.
        </div>` : ''}
      <div class="grid grid-cols-2 gap-2">
        <div>${methodSelectHtml}</div>
        <input id="miCost" type="number" step="0.1" value="${escAttr(tpl.cost)}" placeholder="سعر الشراء بالسوق" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="miMfg" value="${escAttr(tpl.manufacturer)}" placeholder="الشركة المصنعة (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="miOrigin" value="${escAttr(tpl.origin)}" placeholder="بلد المنشأ (اختياري)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <input id="miWarranty" value="${escAttr(tpl.warranty)}" placeholder="الضمان (مثلاً: 5 سنوات)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      <input id="miNote" value="${escAttr(tpl.note)}" placeholder="ملاحظات فنية (تظهر للعميل)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      ${buildSpecInputsHtml(tpl.specType || (g ? g.specType : 'general'), tpl.specs || {})}
      <button onclick="saveMaterialItem('${escAttr(gid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الخامة</button>
    </div>`);
}

function saveMaterialItem(gid) {
  const g = appData.materialGroups.find(x => x.id === gid);
  const name = document.getElementById('miName').value.trim();
  if (!g) return;
  if (!name) return showToast('اكتب اسم الخامة أولاً');
  const stamp = nextHlcStamp();
  g.items.push({
    id: uid('mat'),
    name,
    icon: 'layers',
    priceMethod: document.getElementById('miMethod').value,
    cost: Math.max(0, Number(document.getElementById('miCost').value) || 0),
    manufacturer: document.getElementById('miMfg').value.trim(),
    origin: document.getElementById('miOrigin').value.trim(),
    warranty: document.getElementById('miWarranty').value.trim() || '-',
    note: document.getElementById('miNote').value.trim() || '',
    specs: collectSpecInputs(),
    starred: false,
    createdAt: stamp.hlcMs,
    updatedAt: stamp.hlcMs,
    media: []
  });
  saveData('materialGroups'); closeModal(); renderMaterials(); showToast('تمت إضافة الخامة');
}

function deleteMaterialGroup(gid) {
  const grp = appData.materialGroups.find(g => g.id === gid);
  confirmAction('حذف مجلد خامات', `هل أنت متأكد من حذف «${grp ? grp.name : 'هذا المجلد'}» وجميع المجلدات الفرعية والخامات بداخله؟`, async () => {
    const toDelete = getDescendantNodeIds(appData.materialGroups || [], gid);
    for (const g of (appData.materialGroups || [])) {
      if (toDelete.has(g.id) && Array.isArray(g.items)) {
        for (const it of g.items) {
          if (Array.isArray(it.media)) {
            for (const m of it.media) await deleteMediaBinaryFiles(m);
          }
          if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('matItem', it.id);
        }
      }
    }
    toDelete.forEach(delGid => {
      if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('matGroup', delGid);
    });
    if (toDelete.has(currentMatGroupId)) {
      currentMatGroupId = grp ? (grp.parentId || null) : null;
    }
    appData.materialGroups = appData.materialGroups.filter(g => !toDelete.has(g.id));
    saveData('materialGroups'); renderMaterials(); showToast('تم حذف المجلد ومحتوياته');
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
    if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('matItem', mid);
    g.items = g.items.filter(i => i.id !== mid);
    g.updatedAt = nowTrustedMs();
    saveData('materialGroups'); closeMaterialPage(); renderMaterials(); showToast('تم الحذف');
  });
}
