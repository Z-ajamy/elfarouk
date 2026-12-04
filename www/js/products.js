// Elfarouk Egypt — Products Catalog Module (Large-Catalog Pagination + Camera/Video Media + Safe Escaping)
let currentFolderId = null;
let _activeProductDetailId = null;
let _prodLimit = 40;

const debouncedRenderProducts = debounce(() => {
  _prodLimit = 40;
  renderProductsGrid();
}, 120);

function getMaterialById(matId) {
  for (const g of (appData.materialGroups || [])) {
    const found = (g.items || []).find(i => i.id === matId);
    if (found) return { ...found, groupName: g.name };
  }
  return null;
}

function loadMoreProducts() {
  _prodLimit += 40;
  renderProductsGrid();
}

function renderProductsGrid() {
  const searchEl = document.getElementById('prodSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '');

  const bcEl = document.getElementById('prodBreadcrumb');
  const path = [];
  let cur = currentFolderId;
  while (cur) {
    const node = appData.nodes.find(n => n.id === cur);
    if (!node) break;
    path.unshift(node);
    cur = node.parentId;
  }
  bcEl.innerHTML = `
    <div class="flex items-center flex-wrap gap-1.5 flex-1 min-w-0">
      <button onclick="navigateFolder(null)" class="font-bold ${!currentFolderId ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'} flex items-center gap-1">
        <i data-lucide="home" class="w-3.5 h-3.5"></i> الرئيسية
      </button>
      ${path.map((n, idx) => `
        <span class="text-zinc-400">/</span>
        <button onclick="navigateFolder('${escAttr(n.id)}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'}">${escHtml(n.emoji || '')} ${escHtml(n.name)}</button>
      `).join('')}
    </div>
    ${currentFolderId ? `
      <button onclick="openProductSettingsModal('${escAttr(currentFolderId)}')" title="تعديل المجلد الحالي"
        class="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 transition">
        <i data-lucide="pencil" class="w-3 h-3"></i> تعديل المجلد
      </button>` : ''}`;

  let items = q
    ? appData.nodes.filter(n => normalizeAr(`${n.name} ${n.desc || ''}`).includes(q))
    : appData.nodes.filter(n => n.parentId === currentFolderId);

  items.sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
    return (a.name || '').localeCompare(b.name || '', 'ar');
  });

  const grid = document.getElementById('productsGrid');
  if (!items.length) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="text-3xl">📦</div>
        <div class="text-xs font-bold text-zinc-500">${q ? 'لا توجد نتائج مطابقة للبحث' : 'هذا المجلد فارغ حالياً'}</div>
        ${!q ? `<button onclick="openAddNodeModal()" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة منتج أو مجلد هنا</button>` : ''}
      </div>`;
    renderLucide(grid);
    renderLucide(bcEl);
    return;
  }

  const visible = items.slice(0, _prodLimit);
  const remaining = items.length - visible.length;
  const childCountMap = new Map();
  for (let i = 0; i < appData.nodes.length; i++) {
    const pid = appData.nodes[i].parentId;
    if (pid) childCountMap.set(pid, (childCountMap.get(pid) || 0) + 1);
  }

  let html = visible.map(n => {
    const subCount = n.type === 'folder' ? (childCountMap.get(n.id) || 0) : 0;
    const isFolder = n.type === 'folder';
    const hero = getHeroMediaInfo(n).item;
    const heroSpec = getMediaThumbSpec(hero);

    return `
      <div class="relative bg-white dark:bg-zinc-900 border ${n.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-2.5 sm:p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[168px]">
        <div class="w-full flex items-center justify-between gap-1">
          <button onclick="event.stopPropagation(); toggleStar('${escAttr(n.id)}')" title="تثبيت في الأعلى" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <i data-lucide="star" class="w-4 h-4 ${n.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
          </button>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${isFolder ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300' : 'bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400'}">
            ${isFolder ? (subCount ? `${subCount} فرع` : 'مجلد') : 'منتج'}
          </span>
        </div>

        <div onclick="${isFolder ? `navigateFolder('${escAttr(n.id)}')` : `openProductDetail('${escAttr(n.id)}')`}" class="flex-1 flex flex-col items-center justify-center py-1.5 cursor-pointer w-full">
          ${heroSpec.hasVisual ? `
            <div class="w-full h-24 sm:h-28 rounded-xl bg-zinc-100 dark:bg-zinc-800 overflow-hidden mb-2 border border-zinc-200/80 dark:border-zinc-700/80 shrink-0 relative">
              ${buildMediaThumbImgTag(hero, 'w-full h-full object-cover transition-opacity')}
              ${hero && hero.kind === 'video' ? `<span class="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center shadow-sm"><i data-lucide="play" class="w-3 h-3 fill-white"></i></span>` : ''}
            </div>
          ` : `<div class="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center text-3xl mb-2 shadow-inner">${escHtml(n.emoji || (isFolder ? '📁' : '📦'))}</div>`}
          <div class="text-xs font-extrabold leading-snug line-clamp-2">${escHtml(n.name)}</div>
        </div>

        <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          <div class="flex items-center gap-2">
            <button onclick="event.stopPropagation(); openProductSettingsModal('${escAttr(n.id)}')" class="text-zinc-600 dark:text-zinc-300 hover:text-red-600 font-bold">تعديل</button>
            <button onclick="event.stopPropagation(); openProductDetail('${escAttr(n.id)}')" class="text-zinc-400 hover:text-red-600 font-semibold">التفاصيل</button>
          </div>
          <button onclick="event.stopPropagation(); deleteNode('${escAttr(n.id)}')" class="text-zinc-400 hover:text-red-600 p-0.5"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>
      </div>`;
  }).join('');

  if (remaining > 0) {
    html += `
      <div class="col-span-2 sm:col-span-3 pt-1">
        <button onclick="loadMoreProducts()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600 dark:text-red-400 hover:border-red-500">
          عرض المزيد (متبقي ${remaining})
        </button>
      </div>`;
  }

  grid.innerHTML = html;
  renderLucide(bcEl);
  renderLucide(grid);
  hydrateAllVisibleThumbs(grid);
}

function navigateFolder(id) {
  currentFolderId = id;
  _prodLimit = 40;
  const searchEl = document.getElementById('prodSearch');
  if (searchEl) {
    searchEl.value = '';
    if (typeof syncSearchClearBtnForInput === 'function') syncSearchClearBtnForInput(searchEl);
  }
  renderProductsGrid();
}

function toggleStar(id) {
  const n = getCatalogNodeById(id);
  if (n) { n.starred = !n.starred; saveData('nodes'); renderProductsGrid(); }
}

function openAddNodeModal() {
  const parentNode = currentFolderId ? appData.nodes.find(n => n.id === currentFolderId) : null;

  const matCheckboxes = (appData.materialGroups || []).map(g => `
    <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
      <div class="font-bold text-[11px] text-red-600 dark:text-red-400">${escHtml(g.emoji)} ${escHtml(g.name)}</div>
      ${(g.items || []).map(i => `
        <label class="flex items-center gap-2 text-[11px] cursor-pointer">
          <input type="checkbox" name="nMats" value="${escAttr(i.id)}" class="rounded accent-red-600" />
          <span>${escHtml(i.name)}</span>
        </label>`).join('')}
    </div>`).join('');

  const nTypeSelect = renderCustomSelect({
    id: 'nType',
    value: 'folder',
    title: 'نوع العنصر',
    options: [
      { value: 'folder', label: 'مجلد', sublabel: 'يحتوي أنواع أخرى بداخله', emoji: '📁' },
      { value: 'product', label: 'منتج نهائي', sublabel: 'صفحة منتج مباشر', emoji: '📦' }
    ]
  });

  openModal(parentNode ? `إضافة داخل: ${parentNode.name}` : 'إضافة قسم رئيسي جديد', `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="nEmoji" value="⛱️" placeholder="إيموجي" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
        <input id="nName" placeholder="الاسم (مثلاً: شمسية 6×6)" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
      </div>
      <div>${nTypeSelect}</div>
      <textarea id="nDesc" rows="2" placeholder="الوصف والشرح (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg"></textarea>
      <div>
        <div class="font-bold mb-1">ربط بالماتيريالز (اختياري — مفتاح مرجعي):</div>
        <div class="space-y-1.5 max-h-40 overflow-y-auto">${matCheckboxes}</div>
      </div>
      <button onclick="saveNewNode()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ</button>
    </div>`);
}

function saveNewNode() {
  const name = document.getElementById('nName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const matIds = [...document.querySelectorAll('input[name="nMats"]:checked')].map(el => el.value);
  appData.nodes.push({
    id: uid('n'),
    parentId: currentFolderId,
    name,
    emoji: document.getElementById('nEmoji').value.trim() || '📦',
    type: document.getElementById('nType').value,
    starred: false,
    createdAt: Date.now(),
    desc: document.getElementById('nDesc').value.trim(),
    materialIds: matIds,
    media: []
  });
  saveData('nodes'); closeModal(); renderProductsGrid(); showToast('تمت الإضافة');
}

function deleteNode(id) {
  const target = getCatalogNodeById(id);
  confirmAction('حذف من الكتالوج', `هل أنت متأكد من حذف «${target ? target.name : 'هذا العنصر'}»؟`, async () => {
    const toDelete = new Set([id]);
    let added = true;
    while (added) {
      added = false;
      appData.nodes.forEach(n => {
        if (toDelete.has(n.parentId) && !toDelete.has(n.id)) { toDelete.add(n.id); added = true; }
      });
    }
    for (const n of appData.nodes) {
      if (toDelete.has(n.id) && Array.isArray(n.media)) {
        for (const m of n.media) await deleteMediaBinaryFiles(m);
      }
    }
    if (toDelete.has(currentFolderId)) {
      currentFolderId = target ? target.parentId : null;
    }
    appData.nodes = appData.nodes.filter(n => !toDelete.has(n.id));
    saveData('nodes'); closeProductPage(); renderProductsGrid(); showToast('تم الحذف');
  });
}

function closeProductPage() {
  _activeProductDetailId = null;
  document.getElementById('productPageView').classList.add('hidden');
  document.getElementById('productsBrowseView').classList.remove('hidden');
}

function openProductDetail(id) {
  const p = appData.nodes.find(n => n.id === id);
  if (!p) return;
  _activeProductDetailId = id;

  document.getElementById('productsBrowseView').classList.add('hidden');
  const page = document.getElementById('productPageView');
  page.classList.remove('hidden');

  const sortedMedia = getSortedMedia(p);
  const heroInfo = getHeroMediaInfo(p);
  const heroItem = heroInfo.item;
  const heroIdx = heroInfo.sortedIndex;
  const linkedMats = (p.materialIds || []).map(mid => getMaterialById(mid)).filter(Boolean);

  const matsHtml = linkedMats.length ? linkedMats.map(m => `
    <div class="bg-zinc-50 dark:bg-zinc-800/80 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-start justify-between gap-2">
      <div>
        <div class="font-bold text-xs text-zinc-900 dark:text-zinc-100">${escHtml(m.name)}</div>
        ${m.note ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">${escHtml(m.note)}</div>` : ''}
      </div>
      ${m.warranty && m.warranty !== '-' ? `<span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">ضمان ${escHtml(m.warranty)}</span>` : ''}
    </div>`).join('') : '<div class="text-zinc-400 text-xs py-1">لا توجد خامات مرتبطة بعد</div>';

  const mediaHtml = renderMediaGridHtml(p, 'node', p.id, `
    <button onclick="openMediaCaptureModal('node', '${escAttr(p.id)}')" class="col-span-3 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:border-red-500">
      <i data-lucide="image-plus" class="w-6 h-6"></i>
      <span class="text-xs font-bold">اضغط لالتقاط صورة / تصوير فيديو / اختيار من المعرض</span>
    </button>`);

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="goBackOrFallback(() => { closeProductPage(); renderProductsGrid(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="openMediaCaptureModal('node', '${escAttr(p.id)}')" class="inline-flex items-center gap-1 bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i> صور/فيديو
        </button>
        <button onclick="shareProductToClient('${escAttr(p.id)}', ${heroIdx >= 0 ? heroIdx : 0})" class="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div onclick="${heroItem ? `openLightbox('${escAttr(p.id)}', ${heroIdx}, 'node')` : ''}" class="w-24 h-24 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${heroItem ? 'cursor-pointer' : ''} relative">
        ${renderHeroThumbContent(heroItem, `<span class="text-4xl">${escHtml(p.emoji || '📦')}</span>`)}
      </div>

      <div class="flex-1 min-w-0 pt-0.5">
        <div class="flex items-center gap-1.5">
          <span class="text-lg leading-none">${escHtml(p.emoji || '')}</span>
          <h2 class="text-base font-extrabold font-display text-zinc-900 dark:text-white truncate">${escHtml(p.name)}</h2>
        </div>
        <p class="text-xs text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed whitespace-pre-wrap">${escHtml(p.desc || 'لا يوجد وصف')}</p>
        ${p.type === 'folder' ? `<button onclick="closeProductPage(); navigateFolder('${escAttr(p.id)}');" class="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 px-2.5 py-1 rounded-lg">فتح محتويات المجلد <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i></button>` : ''}
      </div>

      <div class="flex flex-col gap-1.5 shrink-0">
        <button onclick="openProductSettingsModal('${escAttr(p.id)}')" title="إعدادات المنتج"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="settings" class="w-4 h-4"></i>
        </button>
        <button onclick="jumpToProductPricing('${escAttr(p.id)}')" title="صفحة التسعير المخصص لهذا المنتج"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="calculator" class="w-4 h-4"></i>
        </button>
      </div>
    </div>

    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-sm font-display">
        <span>خامات (${linkedMats.length})</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-3 pb-3 pt-1 space-y-1.5 border-t border-zinc-100 dark:border-zinc-800">
        ${matsHtml}
      </div>
    </details>

    <div class="space-y-2">
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-extrabold font-display text-zinc-700 dark:text-zinc-300">عام (${sortedMedia.length})</span>
      </div>
      <div class="grid grid-cols-3 gap-2">
        ${mediaHtml}
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-extrabold font-display flex items-center gap-1.5">
          <i data-lucide="folder-kanban" class="w-4 h-4 text-red-600"></i>
          مشاريع منفذة من «${escHtml(p.name)}»
        </span>
        <button onclick="openLinkPortfolioToProductModal('${escAttr(p.id)}')" class="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline">+ ربط مشروع</button>
      </div>
      <div class="relative">
        <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-2.5"></i>
        <input id="prodProjSearch" oninput="renderProductLinkedProjects('${escAttr(p.id)}')" placeholder="ابحث باسم مشروع أو مكان (مثلاً: روف 9، الشامي، زايد...)"
          class="w-full pr-8 pl-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>
      <div id="prodLinkedProjectsGrid" class="grid grid-cols-2 gap-2"></div>
    </div>
  `;
  renderProductLinkedProjects(p.id);
  renderLucide(page);
  hydrateAllVisibleThumbs(page);
}

function renderProductLinkedProjects(productId) {
  const el = document.getElementById('prodLinkedProjectsGrid');
  if (!el) return;
  const q = normalizeAr(document.getElementById('prodProjSearch') ? document.getElementById('prodProjSearch').value : '');
  const linked = (appData.portfolio || [])
    .filter(w => w.productId === productId)
    .filter(w => !q || normalizeAr(`${w.title} ${w.client} ${w.area} ${w.address}`).includes(q))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (!linked.length) {
    el.innerHTML = '<div class="col-span-2 text-center py-5 text-[11px] text-zinc-400">لا توجد مشاريع منفذة مرتبطة بهذا المنتج مطابقة للبحث</div>';
    return;
  }

  el.innerHTML = linked.map(w => {
    const media = w.media || [];
    const hero = getHeroMediaInfo(w).item;
    return `
      <div onclick="openPortfolioFromAnywhere('${escAttr(w.id)}')" class="tile-card bg-zinc-50 dark:bg-zinc-800/70 rounded-xl p-2.5 border border-zinc-200 dark:border-zinc-700 hover:border-red-500 cursor-pointer flex flex-col gap-1.5">
        <div class="h-20 w-full rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-900 flex items-center justify-center relative">
          ${renderHeroThumbContent(hero, `<i data-lucide="folder-open" class="w-6 h-6 text-red-600"></i>`, false)}
        </div>
        <div class="text-xs font-extrabold truncate">${escHtml(w.client || w.title)}</div>
        <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">${escHtml(w.area)} • ${media.length} ملف</div>
      </div>`;
  }).join('');
  renderLucide(el);
  hydrateAllVisibleThumbs(el);
}

function openPortfolioFromAnywhere(wid) {
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext();
  openTab('portfolio');
  openPortfolioDetail(wid);
}

function openLinkPortfolioToProductModal(productId) {
  const p = appData.nodes.find(n => n.id === productId);
  const unlinked = appData.portfolio.filter(w => w.productId !== productId);
  openModal(`ربط مشروع منفذ بـ: ${p ? p.name : ''}`, `
    <div class="space-y-2 text-xs">
      <div class="space-y-1.5 max-h-64 overflow-y-auto">
        ${unlinked.length ? unlinked.map(w => `
          <button onclick="linkPortfolioToProduct('${escAttr(w.id)}', '${escAttr(productId)}')" class="w-full text-right p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:border-red-500 flex items-center justify-between">
            <div>
              <div class="font-bold">${escHtml(w.client || w.title)}</div>
              <div class="text-[10px] text-zinc-400">${escHtml(w.area)} — ${escHtml(w.title)}</div>
            </div>
            <span class="text-red-600 font-bold">+ ربط</span>
          </button>`).join('') : '<div class="text-center text-zinc-400 py-3">كل المشاريع المسجلة مرتبطة بالفعل</div>'}
      </div>
      <button onclick="closeModal(); openAddProjectModal('${escAttr(productId)}');" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold mt-2">+ إنشاء مشروع جديد مرتبط بهذا المنتج</button>
    </div>`);
}

function linkPortfolioToProduct(wid, productId) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  w.productId = productId;
  saveData('portfolio'); closeModal(); renderProductLinkedProjects(productId); showToast('تم ربط المشروع بالمنتج');
}

function openProductSettingsModal(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const blocked = getDescendantNodeIds(appData.nodes || [], pid);
  const folderOpts = [
    { value: '', label: 'القسم الرئيسي (الجذر)', emoji: '🏠' },
    ...(appData.nodes || [])
      .filter(n => n.type === 'folder' && !blocked.has(n.id))
      .map(f => ({
        value: f.id,
        label: f.name,
        sublabel: typeof getCatalogPathText === 'function' ? getCatalogPathText(f.id) : '',
        emoji: f.emoji || '📁'
      }))
  ];
  const epParentSelect = renderCustomSelect({
    id: 'epParentId',
    value: p.parentId || '',
    title: 'نقل إلى مجلد آخر',
    searchable: folderOpts.length > 6,
    options: folderOpts
  });
  const epTypeSelect = renderCustomSelect({
    id: 'epType',
    value: p.type === 'folder' ? 'folder' : 'product',
    title: 'نوع العنصر',
    options: [
      { value: 'folder', label: 'مجلد', sublabel: 'يحتوي عناصر فرعية', emoji: '📁' },
      { value: 'product', label: 'منتج نهائي', sublabel: 'صفحة منتج مباشر', emoji: '📦' }
    ]
  });
  openModal(`تعديل: ${p.name}`, `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="epEmoji" value="${escAttr(p.emoji || '📦')}" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="epName" value="${escAttr(p.name)}" placeholder="الاسم" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">النوع</label>
          ${epTypeSelect}
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">المجلد الأب (الموقع)</label>
          ${epParentSelect}
        </div>
      </div>
      <textarea id="epDesc" rows="3" placeholder="الوصف أو ملاحظات" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(p.desc || '')}</textarea>
      <button onclick="saveProductEdits('${escAttr(p.id)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="openEditProductMaterials('${escAttr(p.id)}')" class="w-full bg-zinc-900 dark:bg-zinc-800 text-white py-2.5 rounded-xl font-bold">تعديل الخامات المرتبطة</button>
      <button onclick="deleteNode('${escAttr(p.id)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف من الكتالوج</button>
    </div>`);
}

function saveProductEdits(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const name = document.getElementById('epName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const blocked = getDescendantNodeIds(appData.nodes || [], pid);
  const newParent = valOf('epParentId', '') || null;
  if (newParent && blocked.has(newParent)) {
    return showToast('لا يمكن نقل المجلد داخل نفسه أو أحد مجلداته الفرعية');
  }
  p.name = name;
  p.emoji = document.getElementById('epEmoji').value.trim() || (p.type === 'folder' ? '📁' : '📦');
  p.type = document.getElementById('epType').value || p.type;
  p.parentId = newParent;
  p.desc = document.getElementById('epDesc').value.trim();
  saveData('nodes');
  closeModal();
  const detailPage = document.getElementById('productPageView');
  if (detailPage && !detailPage.classList.contains('hidden')) {
    openProductDetail(pid);
  } else {
    renderProductsGrid();
  }
  showToast('تم حفظ التعديلات');
}

function openEditProductMaterials(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const selected = new Set(p.materialIds || []);
  openModal(`ربط ماتيريالز لـ: ${p.name}`, `
    <div class="space-y-2 text-xs">
      <div class="space-y-2 max-h-72 overflow-y-auto">
        ${(appData.materialGroups || []).map(g => `
          <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
            <div class="font-bold text-red-600 dark:text-red-400">${escHtml(g.emoji)} ${escHtml(g.name)}</div>
            ${(g.items || []).map(i => `
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" name="editMats" value="${escAttr(i.id)}" ${selected.has(i.id) ? 'checked' : ''} class="rounded accent-red-600" />
                <span>${escHtml(i.name)}</span>
              </label>`).join('')}
          </div>`).join('')}
      </div>
      <button onclick="saveProductMaterials('${escAttr(pid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الربط</button>
    </div>`);
}

function saveProductMaterials(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  p.materialIds = [...document.querySelectorAll('input[name="editMats"]:checked')].map(el => el.value);
  saveData('nodes'); closeModal(); openProductDetail(pid); showToast('تم تحديث الماتيريالز المرتبطة');
}
