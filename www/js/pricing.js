// Elfarouk Egypt — Pricing Hub (General / Custom Sheet / Lazy Windowed Excel Viewer)
let currentPriceFolderId = null;
let activeCustomNodeId = null;
let activeExcelNodeId = null;
let _activePricingDetailMode = null;
let _activePricingDetailId = null;
let activeExcelSheetIdx = 0;
let _priceLimit = 40;
let _xlPage = 0;
const _xlPageSize = 100;
let _xlMatchesOnly = true;
const _loadedExcelCache = new Map();

const debouncedRenderPricing = debounce(() => {
  _priceLimit = 40;
  renderPricingGrid();
}, 120);

const debouncedRenderExcelTable = debounce(() => {
  _xlPage = 0;
  renderExcelTable();
}, 140);

function closePricingPage() {
  _activePricingDetailMode = null;
  _activePricingDetailId = null;
  document.getElementById('pricingPageView').classList.add('hidden');
  document.getElementById('pricingBrowseView').classList.remove('hidden');
}

function navigatePricingFolder(id) {
  currentPriceFolderId = id;
  _priceLimit = 40;
  const s = document.getElementById('priceSearch');
  if (s) {
    s.value = '';
    if (typeof syncSearchClearBtnForInput === 'function') syncSearchClearBtnForInput(s);
  }
  renderPricingGrid();
}

function loadMorePricing() {
  _priceLimit += 40;
  renderPricingGrid();
}

function getCurrentPriceRootType() {
  let cur = currentPriceFolderId;
  while (cur) {
    const n = appData.pricingNodes.find(x => x.id === cur);
    if (!n) break;
    if (n.rootType) return n.rootType;
    cur = n.parentId;
  }
  return null;
}

function renderPricingGrid() {
  const searchEl = document.getElementById('priceSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '');
  const addBtn = document.getElementById('priceAddBtn');
  if (addBtn) addBtn.classList.remove('hidden');

  const bcEl = document.getElementById('priceBreadcrumb');
  const path = [];
  let cur = currentPriceFolderId;
  while (cur) {
    const node = appData.pricingNodes.find(n => n.id === cur);
    if (!node) break;
    path.unshift(node);
    cur = node.parentId;
  }
  bcEl.innerHTML = `
    <div class="flex items-center flex-wrap gap-1.5 flex-1 min-w-0">
      <button onclick="navigatePricingFolder(null)" class="font-bold ${!currentPriceFolderId ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} flex items-center gap-1">
        <i data-lucide="calculator" class="w-3.5 h-3.5"></i> الأسعار
      </button>
      ${path.map((n, idx) => `
        <span class="text-zinc-400">/</span>
        <button onclick="navigatePricingFolder('${escAttr(n.id)}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} inline-flex items-center gap-1">${renderIconHtml(n.icon || n.emoji, 'w-3.5 h-3.5', 'folder')} ${escHtml(n.name)}</button>
      `).join('')}
    </div>
    ${currentPriceFolderId ? `
      <button onclick="openEditPricingNodeModal('${escAttr(currentPriceFolderId)}')" title="تعديل المجلد الحالي"
        class="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 transition">
        <i data-lucide="pencil" class="w-3 h-3"></i> تعديل المجلد
      </button>` : ''}`;

  let items = q
    ? appData.pricingNodes.filter(n => normalizeAr(`${n.name} ${n.desc || ''} ${n.fileName || ''}`).includes(q))
    : appData.pricingNodes.filter(n => n.parentId === currentPriceFolderId);

  if (currentPriceFolderId !== null || q) {
    items.sort((a, b) => {
      if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
      if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });
  }

  const grid = document.getElementById('pricingGrid');
  if (!items.length) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2.5">
        <div class="flex justify-center"><i data-lucide="folder-open" class="w-9 h-9 text-zinc-400"></i></div>
        <div class="text-xs font-bold text-zinc-500">${q ? 'لا توجد نتائج مطابقة' : 'هذا المجلد فارغ حالياً'}</div>
        ${!q && currentPriceFolderId ? `<button onclick="openAddPricingHere()" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة هنا</button>` : ''}
      </div>`;
    renderLucide(bcEl);
    renderLucide(grid);
    return;
  }

  const childCountMap = new Map();
  for (let i = 0; i < appData.pricingNodes.length; i++) {
    const pid = appData.pricingNodes[i].parentId;
    if (pid) childCountMap.set(pid, (childCountMap.get(pid) || 0) + 1);
  }

  const typeBadge = (n) => {
    if (n.type === 'folder') {
      const cnt = childCountMap.get(n.id) || 0;
      return cnt ? `${cnt} عنصر` : 'مجلد';
    }
    if (n.type === 'general_item') return 'سعر عام';
    if (n.type === 'custom_item') return 'مخصص';
    if (n.type === 'excel_item') return n.totalRows ? `Excel (${fmt(n.totalRows)})` : 'Excel';
    return '';
  };

  const visible = items.slice(0, _priceLimit);
  const rem = items.length - visible.length;

  let html = visible.map(n => {
    const isSystemRoot = ['pr_general', 'pr_custom', 'pr_ready'].includes(n.id);
    const clickAction = n.type === 'folder'
      ? `navigatePricingFolder('${escAttr(n.id)}')`
      : (n.type === 'general_item' ? `openGeneralCalc('${escAttr(n.id)}')`
        : (n.type === 'custom_item' ? `openCustomBuilder('${escAttr(n.id)}')` : `openExcelViewer('${escAttr(n.id)}')`));

    return `
      <div class="relative bg-white dark:bg-zinc-900 border ${n.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[142px]">
        <div class="w-full flex items-center justify-between">
          ${!isSystemRoot ? `<button onclick="event.stopPropagation(); togglePricingStar('${escAttr(n.id)}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"><i data-lucide="star" class="w-4 h-4 ${n.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i></button>` : '<span></span>'}
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${n.type === 'excel_item' ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : (n.type === 'folder' ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300' : 'bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400')}">${typeBadge(n)}</span>
        </div>

        <div onclick="${clickAction}" class="flex-1 flex flex-col items-center justify-center py-2 cursor-pointer w-full">
          <div class="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center mb-2 shadow-inner">${renderIconHtml(n.icon || n.emoji, 'w-6 h-6 text-red-600 dark:text-red-400', n.type === 'folder' ? 'folder' : (n.type === 'excel_item' ? 'file-spreadsheet' : 'calculator'))}</div>
          <div class="text-xs font-extrabold leading-snug line-clamp-2">${escHtml(n.name)}</div>
          ${n.desc ? `<div class="text-[10px] text-zinc-400 mt-0.5 line-clamp-1">${escHtml(n.desc)}</div>` : ''}
        </div>

        <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          <button onclick="event.stopPropagation(); openEditPricingNodeModal('${escAttr(n.id)}')" class="text-zinc-600 dark:text-zinc-300 hover:text-red-600 font-bold">تعديل</button>
          ${!isSystemRoot ? `<button onclick="event.stopPropagation(); deletePricingNode('${escAttr(n.id)}')" class="text-zinc-400 hover:text-red-600 p-0.5"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : '<span class="text-[9px] text-zinc-400">قسم رئيسي</span>'}
        </div>
      </div>`;
  }).join('');

  if (rem > 0) {
    html += `
      <div class="col-span-2 sm:col-span-3 pt-1">
        <button onclick="loadMorePricing()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">
          عرض المزيد (متبقي ${rem})
        </button>
      </div>`;
  }

  grid.innerHTML = html;
  renderLucide(bcEl);
  renderLucide(grid);
}

function togglePricingStar(id) {
  const n = appData.pricingNodes.find(x => x.id === id);
  if (n) { n.starred = !n.starred; n.updatedAt = nowTrustedMs(); saveData('pricingNodes'); renderPricingGrid(); }
}

function deletePricingNode(id) {
  const target = appData.pricingNodes.find(n => n.id === id);
  confirmAction('حذف من الأسعار', `هل أنت متأكد من حذف «${target ? target.name : 'هذا العنصر'}»؟`, async () => {
    const toDel = getDescendantNodeIds(appData.pricingNodes || [], id);
    for (const n of appData.pricingNodes) {
      if (toDel.has(n.id)) {
        _loadedExcelCache.delete(n.id);
        await deleteMediaBinaryFiles(n);
      }
    }
    toDel.forEach(delId => {
      if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('pricingNode', delId);
    });
    if (toDel.has(currentPriceFolderId)) {
      currentPriceFolderId = target ? target.parentId : null;
    }
    appData.pricingNodes = appData.pricingNodes.filter(n => !toDel.has(n.id));
    saveData('pricingNodes'); renderPricingGrid(); showToast('تم الحذف');
  });
}

function openAddPricingHere() {
  if (!currentPriceFolderId) {
    const typeSelectHtml = renderCustomSelect({
      id: 'prRootKind',
      value: 'custom',
      title: 'نوع مجلد الأسعار',
      options: [
        { value: 'custom', label: 'مجلد تسعيرات مخصصة', sublabel: 'يدعم المجلدات الفرعية والتسعير بالماتيريالز', icon: 'wrench' },
        { value: 'ready', label: 'مجلد شيتات إكسيل جاهزة', sublabel: 'يدعم المجلدات الفرعية ورفع ملفات Excel', icon: 'file-spreadsheet' },
        { value: 'general', label: 'مجلد أسعار عامة', sublabel: 'يدعم المجلدات التنظيمية الفرعية', icon: 'tag' }
      ]
    });
    openModal('إنشاء مجلد رئيسي في الأسعار', `
      <div class="space-y-2.5 text-xs">
        <input id="pnName" placeholder="اسم المجلد الجديد" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">طبيعة محتوى المجلد</label>
          ${typeSelectHtml}
        </div>
        <button onclick="saveNewPricingFolder(valOf('prRootKind', 'custom'))" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">إنشاء المجلد</button>
      </div>`);
    return;
  }
  const rootType = getCurrentPriceRootType() || 'custom';
  const title = rootType === 'ready' ? 'إضافة مجلد أو ملف إكسيل' : (rootType === 'custom' ? 'إضافة مجلد أو تسعيرة مخصصة' : 'إضافة مجلد في السعر العام');
  let bodyHtml = '';

  if (rootType === 'ready') {
    bodyHtml = `
      <div class="space-y-3 text-xs">
        <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 space-y-2">
          <div class="font-bold text-emerald-800 dark:text-emerald-300">رفع ملف إكسيل جاهز (.xlsx / .xls / .csv):</div>
          <label class="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
            <i data-lucide="file-spreadsheet" class="w-4 h-4"></i> اختر ملف إكسيل من الجهاز
            <input type="file" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" onchange="uploadExcelFile(event)" class="hidden" />
          </label>
        </div>
        <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
          <div class="font-bold">أو إنشاء مجلد فرعي جديد:</div>
          <input id="pnName" placeholder="اسم المجلد" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
          <button onclick="saveNewPricingFolder('ready')" class="w-full bg-zinc-900 dark:bg-zinc-700 text-white py-2 rounded-xl font-bold">إنشاء مجلد</button>
        </div>
      </div>`;
  } else if (rootType === 'custom') {
    const kindSelectHtml = renderCustomSelect({
      id: 'pnKind',
      value: 'custom_item',
      title: 'نوع العنصر',
      options: [
        { value: 'custom_item', label: 'تسعيرة مخصصة جديدة', sublabel: 'تجميع ماتيريالز + مارجين', icon: 'wrench' },
        { value: 'folder', label: 'مجلد فرعي', sublabel: 'لتنظيم عروض الأسعار', icon: 'folder' }
      ],
      onChange: (val) => {
        const wrap = document.getElementById('pnProdWrap');
        if (wrap) wrap.classList.toggle('hidden', val !== 'custom_item');
      }
    });
    const prodPickerHtml = renderCatalogPickerField({
      id: 'pnProdId',
      value: '',
      title: 'ربط بنوع منتج من الكتالوج (اختياري)',
      placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...',
      onChange: (pid, node) => {
        const nmEl = document.getElementById('pnName');
        if (nmEl && node && !nmEl.value.trim()) nmEl.value = `تسعيرة: ${node.name}`;
      }
    });
    bodyHtml = `
      <div class="space-y-2.5 text-xs">
        <input id="pnName" placeholder="الاسم (مثلاً: لافيدا 37×15 جمالون)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
        <div>${kindSelectHtml}</div>
        <div id="pnProdWrap">
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">ربط بمنتج في الكتالوج (اختياري — هرمي)</label>
          ${prodPickerHtml}
        </div>
        <button onclick="saveNewCustomOrFolder()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">إنشاء</button>
      </div>`;
  } else {
    bodyHtml = `
      <div class="space-y-2.5 text-xs">
        <input id="pnName" placeholder="اسم المجلد الفرعي" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
        <button onclick="saveNewPricingFolder('general')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">إنشاء مجلد</button>
      </div>`;
  }
  openModal(title, bodyHtml);
}

function saveNewPricingFolder(rootType) {
  const name = document.getElementById('pnName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const stamp = nextHlcStamp();
  appData.pricingNodes.push({
    id: uid('pf'), parentId: currentPriceFolderId, rootType,
    name, icon: rootType === 'ready' ? 'file-spreadsheet' : 'folder',
    type: 'folder', starred: false, createdAt: stamp.hlcMs, updatedAt: stamp.hlcMs
  });
  saveData('pricingNodes'); closeModal(); renderPricingGrid(); showToast('تم إنشاء المجلد');
}

function saveNewCustomOrFolder() {
  const name = document.getElementById('pnName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const kind = document.getElementById('pnKind').value;
  const stamp = nextHlcStamp();
  const newNode = {
    id: uid(kind === 'folder' ? 'pf' : 'pc'),
    parentId: currentPriceFolderId, rootType: 'custom',
    name, icon: kind === 'folder' ? 'folder' : 'wrench',
    type: kind, starred: false, createdAt: stamp.hlcMs, updatedAt: stamp.hlcMs
  };
  if (kind === 'custom_item') {
    newNode.linkedProductId = (document.getElementById('pnProdId') ? document.getElementById('pnProdId').value : '') || null;
    const preLines = [];
    if (newNode.linkedProductId && typeof resolveEffectiveProductData === 'function') {
      const eff = resolveEffectiveProductData(newNode.linkedProductId);
      if (eff && Array.isArray(eff.materialIds)) {
        eff.materialIds.forEach(mid => {
          const found = findMaterialGroupAndItem(mid);
          if (found && found.item) {
            const it = found.item;
            const pm = it.priceMethod || 'm2';
            const weightPerM = (it.specs && it.specs.weightPerM) ? parseNumericWeight(it.specs.weightPerM) : 1;
            preLines.push({
              matId: mid, title: it.name, matName: it.name, priceMethod: pm,
              calcMode: pm === 'kg' ? 'kg' : (pm === 'linear' ? 'linear' : (pm === 'unit' ? 'unit' : 'm2')),
              qty: 1, factor: pm === 'kg' ? weightPerM : 1, defaultPrice: it.cost, unitPrice: it.cost
            });
          }
        });
      }
    }
    newNode.config = { areaLabel: '', areaM2: 0, margin: 50, lines: preLines };
  }
  appData.pricingNodes.push(newNode);
  saveData('pricingNodes'); closeModal();
  if (kind === 'custom_item') openCustomBuilder(newNode.id);
  else renderPricingGrid();
}

function getPricingNodeRootType(node) {
  let cur = node;
  const seen = new Set();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.rootType) return cur.rootType;
    cur = (appData.pricingNodes || []).find(x => x.id === cur.parentId) || null;
  }
  return null;
}

function openEditPricingNodeModal(nid) {
  const n = (appData.pricingNodes || []).find(x => x.id === nid);
  if (!n) return;
  const isSystemRoot = ['pr_general', 'pr_custom', 'pr_ready'].includes(n.id);
  const rootType = getPricingNodeRootType(n);
  const blocked = getDescendantNodeIds(appData.pricingNodes || [], nid);

  let parentSelectHtml = '';
  if (!isSystemRoot && rootType) {
    const validFolders = (appData.pricingNodes || []).filter(f =>
      f.type === 'folder' && !blocked.has(f.id) && getPricingNodeRootType(f) === rootType
    );
    const parentOpts = [
      ...(n.type === 'folder' ? [{ value: '', label: 'القسم الرئيسي للأسعار (الجذر)', icon: 'home' }] : []),
      ...validFolders.map(f => ({ value: f.id, label: f.name, icon: resolveIconName(f.icon || f.emoji, 'folder') }))
    ];
    if (parentOpts.length) {
      parentSelectHtml = `
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">المجلد الأب (الموقع)</label>
          ${renderCustomSelect({
            id: 'epnParentId',
            value: n.parentId || '',
            title: 'نقل إلى مجلد آخر',
            searchable: parentOpts.length > 6,
            options: parentOpts
          })}
        </div>`;
    }
  }

  let prodLinkHtml = '';
  if (n.type === 'custom_item' && typeof renderCatalogPickerField === 'function') {
    prodLinkHtml = `
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">ربط بمنتج في الكتالوج (اختياري)</label>
        ${renderCatalogPickerField({
          id: 'epnLinkedProd',
          value: n.linkedProductId || '',
          title: 'اختيار المنتج المرتبط بالتسعيرة',
          placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...'
        })}
      </div>`;
  }

  const iconSelectHtml = renderCustomSelect({
    id: 'epnIcon',
    value: resolveIconName(n.icon || n.emoji, n.type === 'folder' ? 'folder' : (n.type === 'excel_item' ? 'file-spreadsheet' : 'tag')),
    title: 'أيقونة العنصر',
    options: [
      { value: 'folder', label: 'مجلد', icon: 'folder' },
      { value: 'calculator', label: 'حاسبة / تسعير', icon: 'calculator' },
      { value: 'tag', label: 'تسعيرة', icon: 'tag' },
      { value: 'file-spreadsheet', label: 'ملف إكسيل', icon: 'file-spreadsheet' },
      { value: 'umbrella', label: 'مظلة / شمسية', icon: 'umbrella' },
      { value: 'tent', label: 'خيمة / قماش', icon: 'tent' },
      { value: 'layers', label: 'خامات', icon: 'layers' },
      { value: 'wrench', label: 'تصنيع', icon: 'wrench' }
    ]
  });

  const labelKind = n.type === 'folder' ? 'مجلد' : (n.type === 'excel_item' ? 'ملف إكسيل' : (n.type === 'custom_item' ? 'تسعيرة مخصصة' : 'حاسبة سعر'));
  openModal(`تعديل ${labelKind}: ${n.name}`, `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div class="sm:col-span-1">${iconSelectHtml}</div>
        <input id="epnName" value="${escAttr(n.name)}" placeholder="الاسم" class="sm:col-span-2 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <textarea id="epnDesc" rows="2" placeholder="وصف مختصر (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(n.desc || '')}</textarea>
      ${parentSelectHtml}
      ${prodLinkHtml}
      <button onclick="saveEditedPricingNode('${escAttr(n.id)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      ${!isSystemRoot ? `<button onclick="closeModal(); deletePricingNode('${escAttr(n.id)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف من الأسعار</button>` : ''}
    </div>`);
}

function saveEditedPricingNode(nid) {
  const n = (appData.pricingNodes || []).find(x => x.id === nid);
  if (!n) return;
  const isSystemRoot = ['pr_general', 'pr_custom', 'pr_ready'].includes(n.id);
  const name = trimOf('epnName');
  if (!name) return showToast('اكتب الاسم أولاً');
  n.name = name;
  const iconVal = trimOf('epnIcon');
  n.icon = resolveIconName(iconVal || n.icon || n.emoji, n.type === 'folder' ? 'folder' : 'tag');
  delete n.emoji;
  n.desc = trimOf('epnDesc');
  n.updatedAt = nowTrustedMs();

  const parentEl = document.getElementById('epnParentId');
  if (parentEl && !isSystemRoot) {
    const newParent = parentEl.value || null;
    const blocked = getDescendantNodeIds(appData.pricingNodes || [], nid);
    if (!newParent && n.type === 'folder') {
      n.parentId = null;
    } else if (newParent && !blocked.has(newParent)) {
      n.parentId = newParent;
    } else if (newParent && blocked.has(newParent)) {
      return showToast('لا يمكن نقل المجلد داخل نفسه أو مجلد فرعي منه');
    }
  }
  const prodEl = document.getElementById('epnLinkedProd');
  if (prodEl && n.type === 'custom_item') {
    n.linkedProductId = prodEl.value || null;
  }

  saveData('pricingNodes');
  closeModal();
  renderPricingGrid();
  showToast('تم حفظ تعديلات المجلد / العنصر');
}

/* ==================== 1. GENERAL PRICING CALCULATOR ==================== */
let _lastGenCalcSummary = null;

function openGeneralCalc(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  _activePricingDetailMode = 'general';
  _activePricingDetailId = nodeId;
  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  const cid = node.calcId;
  let subSelectHtml = '';
  let showDepth = true;
  let showMount = false;
  let isDiscreteCount = false;
  let widthLbl = 'الواجهة / الطول (م)';

  if (cid === 'shams_group') {
    showDepth = false; isDiscreteCount = true; widthLbl = 'العدد (شمسية)';
    const shamsSelectHtml = renderCustomSelect({
      id: 'gcSub',
      value: '10500',
      title: 'اختر نوع ومقاس الشمسية',
      searchable: true,
      groupTabs: true,
      options: [
        { value: '10500', label: 'عادي خشب — مربعة 3×3', sublabel: '10,500 ج', group: 'عادي خشب', icon: 'layers' },
        { value: '10000', label: 'عادي خشب — مثمنة 3×3', sublabel: '10,000 ج', group: 'عادي خشب', icon: 'layers' },
        { value: '12800', label: 'عادي خشب — مربعة 4×4', sublabel: '12,800 ج', group: 'عادي خشب', icon: 'layers' },
        { value: '12300', label: 'عادي خشب — مثمنة 4×4', sublabel: '12,300 ج', group: 'عادي خشب', icon: 'layers' },
        { value: '19500', label: 'عادي ألومنيوم — مربعة 3×3', sublabel: '19,500 ج', group: 'عادي ألومنيوم', icon: 'wrench' },
        { value: '19000', label: 'عادي ألومنيوم — مثمنة 3×3', sublabel: '19,000 ج', group: 'عادي ألومنيوم', icon: 'wrench' },
        { value: '22500', label: 'عادي ألومنيوم — مربعة 4×4', sublabel: '22,500 ج', group: 'عادي ألومنيوم', icon: 'wrench' },
        { value: '22000', label: 'عادي ألومنيوم — مثمنة 4×4', sublabel: '22,000 ج', group: 'عادي ألومنيوم', icon: 'wrench' },
        { value: '18500', label: 'كانتليفر خشب — مربعة 3×3', sublabel: '18,500 ج', group: 'كانتليفر خشب', icon: 'umbrella' },
        { value: '18000', label: 'كانتليفر خشب — مثمنة 3×3', sublabel: '18,000 ج', group: 'كانتليفر خشب', icon: 'umbrella' },
        { value: '23500', label: 'كانتليفر خشب — مربعة 4×4', sublabel: '23,500 ج', group: 'كانتليفر خشب', icon: 'umbrella' },
        { value: '23000', label: 'كانتليفر خشب — مثمنة 4×4', sublabel: '23,000 ج', group: 'كانتليفر خشب', icon: 'umbrella' },
        { value: '28500', label: 'كانتليفر ألومنيوم — مربعة 3×3', sublabel: '28,500 ج', group: 'كانتليفر ألومنيوم', icon: 'tent' },
        { value: '28000', label: 'كانتليفر ألومنيوم — مثمنة 3×3', sublabel: '28,000 ج', group: 'كانتليفر ألومنيوم', icon: 'tent' },
        { value: '34500', label: 'كانتليفر ألومنيوم — مربعة 4×4', sublabel: '34,500 ج', group: 'كانتليفر ألومنيوم', icon: 'tent' },
        { value: '34000', label: 'كانتليفر ألومنيوم — مثمنة 4×4', sublabel: '34,000 ج', group: 'كانتليفر ألومنيوم', icon: 'tent' }
      ],
      onChange: () => runGeneralCalc(cid, node.name)
    });
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">اختر نوع ومقاس الشمسية</label>
        ${shamsSelectHtml}
      </div>`;
  } else if (cid === 'fc_group') {
    showDepth = false; isDiscreteCount = true; widthLbl = 'العدد (قطعة)';
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">المقاس</label>
        ${renderCustomSelect({
          id: 'gcSub',
          value: '100000',
          title: 'اختر مقاس الفول كاسيت',
          options: [
            { value: '100000', label: 'فول كاسيت 5 متر', sublabel: '100,000 ج', icon: 'package' },
            { value: '85000', label: 'فول كاسيت 4 متر', sublabel: '85,000 ج', icon: 'package' }
          ],
          onChange: () => runGeneralCalc(cid, node.name)
        })}
      </div>`;
  } else if (cid === 'glass_group') {
    showMount = true;
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">نوع الزجاج</label>
        ${renderCustomSelect({
          id: 'gcSub',
          value: 'fixed',
          title: 'اختر نوع الزجاج',
          options: [
            { value: 'fixed', label: 'زجاج ثابت', sublabel: '3,000/م²', icon: 'maximize-2' },
            { value: 'folding', label: 'زجاج فولدنج', sublabel: '5,700/م²', icon: 'panel-top' },
            { value: 'sliding', label: 'زجاج سلايدنج', sublabel: '5,500/م²', icon: 'move-horizontal' },
            { value: 'accordion', label: 'زجاج كورديون', sublabel: '8,700/م²', icon: 'door-open' },
            { value: 'triplex', label: 'زجاج تربلكس 3×6مم', sublabel: '7,000/م² + قاعدة التثبيت', icon: 'shield-check' }
          ],
          onChange: () => runGeneralCalc(cid, node.name)
        })}
      </div>`;
  } else if (cid === 'curtain_group') {
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">نوع الستارة</label>
        ${renderCustomSelect({
          id: 'gcSub',
          value: 'pvc',
          title: 'اختر نوع الستارة',
          options: [
            { value: 'pvc', label: 'ستارة PVC', sublabel: '1,800/م² + 15,000 موتور', icon: 'panel-top' },
            { value: 'fv', label: 'ستارة Face View', sublabel: '4,500/م² + 5,000 موتور', icon: 'sparkles' },
            { value: 'claro', label: 'ستارة كلارو ثابتة', sublabel: '1,200/م²', icon: 'pin' }
          ],
          onChange: () => runGeneralCalc(cid, node.name)
        })}
      </div>`;
  } else if (cid === 'logo') {
    showDepth = false; isDiscreteCount = true; widthLbl = 'العدد (لوجو)';
  } else if (cid === 'arms') {
    widthLbl = 'الطول (متر طولي)';
  }

  if (['lavida_m', 'wire', 'claro', 'fixed_nolight', 'fixed_light', 'tensile', 'panel'].includes(cid)) showMount = true;

  const mountSelectHtml = showMount ? renderCustomSelect({
    id: 'gcMount',
    value: 'none',
    title: 'طريقة التثبيت',
    options: [
      { value: 'none', label: 'قياسي' },
      { value: 'plates', label: 'بلتات' },
      { value: 'columns', label: 'أعمدة' }
    ],
    onChange: () => runGeneralCalc(cid, node.name)
  }) : '';

  const govSelectHtml = renderCustomSelect({
    id: 'gcGov',
    value: 'cairo',
    title: 'المحافظة (النقل)',
    options: [
      { value: 'cairo', label: 'القاهرة / الجيزة', sublabel: '0 ج' },
      { value: 'sokhna', label: 'السخنة', sublabel: '2,000/نقلة' },
      { value: 'coast', label: 'الساحل / إسكندرية / أسوان', sublabel: '5,000/نقلة' },
      { value: 'pickup', label: 'بدون نقل (تسليم مصنع)' }
    ],
    onChange: () => runGeneralCalc(cid, node.name)
  });

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="goBackOrFallback(() => { closePricingPage(); renderPricingGrid(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <button onclick="shareGeneralQuote()" class="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5">
        <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة العرض
      </button>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
      <div class="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
        <span class="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/50 text-red-600 flex items-center justify-center shrink-0">${renderIconHtml(node.icon || node.emoji, 'w-5 h-5', 'calculator')}</span>
        <h2 class="text-base font-extrabold font-display">${escHtml(node.name)}</h2>
      </div>

      ${subSelectHtml}

      <div class="grid ${showDepth ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
        <div>
          <label class="block text-xs font-bold mb-1">${widthLbl}</label>
          <input id="gcW" type="number" step="${isDiscreteCount ? '1' : '0.1'}" min="${isDiscreteCount ? '1' : '0.5'}" value="${showDepth ? 6 : 1}" oninput="runGeneralCalc('${escAttr(cid)}', '${escAttr(node.name)}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
        </div>
        ${showDepth ? `<div>
          <label class="block text-xs font-bold mb-1">الرمي / العرض (م)</label>
          <input id="gcD" type="number" step="0.1" min="0.5" value="${cid === 'arms' ? 3 : 5}" oninput="runGeneralCalc('${escAttr(cid)}', '${escAttr(node.name)}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
        </div>` : ''}
      </div>

      <div class="grid ${showMount ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
        ${showMount ? `<div>
          <label class="block text-xs font-bold mb-1">التثبيت</label>
          ${mountSelectHtml}
        </div>` : ''}
        <div>
          <label class="block text-xs font-bold mb-1">المحافظة (النقل)</label>
          ${govSelectHtml}
        </div>
      </div>

      <div id="gcAlerts" class="space-y-1.5"></div>

      <div class="bg-zinc-900 dark:bg-black text-white rounded-2xl p-4 space-y-2 border-r-4 border-red-600">
        <div class="flex justify-between items-baseline">
          <span class="text-xs text-zinc-300">السعر الإجمالي</span>
          <span id="gcTotal" class="text-2xl font-extrabold text-red-400">0 ج.م</span>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800 text-xs text-zinc-300">
          <div>سعر الوحدة/المتر: <strong id="gcRate" class="text-white">0</strong></div>
          <div>المساحة/العدد: <strong id="gcArea" class="text-white">0</strong></div>
          <div>المواتير: <strong id="gcMotors" class="text-white">بدون</strong></div>
          <div>النقل: <strong id="gcTrans" class="text-white">0</strong></div>
        </div>
        <div id="gcCompare" class="pt-2 border-t border-zinc-800 text-[11px] text-zinc-300"></div>
      </div>
    </div>`;
  renderLucide(page);
  runGeneralCalc(cid, node.name);
}

function runGeneralCalc(cid, nodeName = '') {
  const isDiscrete = ['shams_group', 'fc_group', 'logo'].includes(cid);
  const rawW = Number(toAsciiDigits(document.getElementById('gcW').value)) || 0;
  const w = isDiscrete ? Math.max(1, Math.round(rawW)) : Math.max(0.1, rawW);
  const dEl = document.getElementById('gcD');
  const d = dEl ? Math.max(0.1, Number(toAsciiDigits(dEl.value)) || 0) : 1;
  const mount = document.getElementById('gcMount') ? document.getElementById('gcMount').value : 'none';
  const gov = document.getElementById('gcGov').value;
  const subEl = document.getElementById('gcSub');
  const sub = subEl ? subEl.value : '';
  const subText = (typeof getCustomSelectSelectedLabel === 'function' ? getCustomSelectSelectedLabel('gcSub') : '') || '';

  const alerts = [];
  let area = w * d;
  let rate = 0;
  let motors = 0;
  let motorCost = 0;
  let isMoving = false;
  let unitLbl = 'م²';
  let applyStdMount = false;
  let compareHtml = '';

  if (isDiscrete) {
    unitLbl = 'قطعة'; area = w;
    rate = cid === 'logo' ? 1000 : Number(sub);
    isMoving = (cid === 'fc_group');
  } else if (cid === 'lavida_m') {
    isMoving = true; applyStdMount = true;
    rate = area <= 50 ? 4000 : 3800;
    motors = Math.ceil(area / 80);
    motorCost = motors * 30000;
    if (area > 80) alerts.push(`المساحة (${area.toFixed(1)}م²) أكبر من 80م²: تقسم إلى ${motors} أجزاء متساوية (${motors} موتور × 30,000).`);
    if (w > 6) alerts.push(`الواجهة (${w}م) أكبر من 6م: يلزم نقطة تثبيت كل 6م على الأكثر. للحالات الخاصة أو الجمالون استخدم «التسعير المخصص».`);
  } else if (cid === 'wire') {
    applyStdMount = true;
    rate = area < 20 ? 2200 : (area <= 50 ? 2000 : 1800);
  } else if (cid === 'claro') { applyStdMount = true; rate = 1800; }
  else if (cid === 'fixed_nolight') { applyStdMount = true; rate = 2000; }
  else if (cid === 'fixed_light') { applyStdMount = true; rate = 2200; }
  else if (cid === 'tensile') {
    rate = mount === 'plates' ? 1000 : (mount === 'columns' ? 1800 : 1400);
    compareHtml = `تنسايل: قياسي <strong>1,400</strong> | بلتات <strong>1,000</strong> | أعمدة <strong>1,800</strong> ج/م²`;
  } else if (cid === 'panel') {
    rate = mount === 'columns' ? 20000 : 16000;
    compareHtml = `بانل: قياسي/بلتات <strong>16,000</strong> | أعمدة <strong>20,000</strong> ج/م²`;
  } else if (cid === 'arms') {
    isMoving = true; unitLbl = 'م.ط'; area = w; rate = 5500; motors = 1; motorCost = 15000;
    if (d > 3) alerts.push(`تنبيه: أقصى رمية للأذرع هي 3 متر (المدخل ${d}م).`);
  } else if (cid === 'one_action') {
    isMoving = true; rate = 11000;
    if (area < 16) { alerts.push(`تم تطبيق الحد الأدنى للحساب (16م²) بدلاً من ${area.toFixed(1)}م².`); area = 16; }
  } else if (cid === 'glass_group') {
    if (sub === 'fixed') rate = 3000;
    else if (sub === 'folding') { rate = 5700; isMoving = true; }
    else if (sub === 'sliding') { rate = 5500; isMoving = true; }
    else if (sub === 'accordion') { rate = 8700; isMoving = true; }
    else if (sub === 'triplex') { rate = 7000; applyStdMount = true; }
  } else if (cid === 'curtain_group') {
    if (sub === 'pvc') { rate = 1800; isMoving = true; motors = 1; motorCost = 15000; }
    else if (sub === 'fv') { rate = 4500; isMoving = true; motors = 1; motorCost = 5000; }
    else { rate = 1200; }
  }

  let finalRate = rate;
  if (applyStdMount) {
    finalRate = rate + (mount === 'plates' ? -200 : (mount === 'columns' ? 200 : 0));
    compareHtml = `سعر المتر: بالبلتات <strong>${fmt(rate - 200)} ج</strong> | قياسي <strong>${fmt(rate)} ج</strong> | بالأعمدة <strong>${fmt(rate + 200)} ج</strong>`;
  }

  const tripPrice = gov === 'sokhna' ? 2000 : (gov === 'coast' ? 5000 : 0);
  const trips = tripPrice > 0 ? (isMoving ? 3 : 2) : 0;
  const transport = tripPrice * trips;
  const total = finalRate * area + motorCost + transport;

  _lastGenCalcSummary = {
    name: nodeName || 'عرض سعر',
    subText,
    areaLbl: `${Number(area.toFixed(1))} ${unitLbl}`,
    dims: dEl ? `${w} × ${d} م` : `${w} ${unitLbl}`,
    total: fmt(total) + ' ج.م'
  };

  document.getElementById('gcAlerts').innerHTML = alerts.map(a => `<div class="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px] p-2.5 rounded-xl font-bold">${escHtml(a)}</div>`).join('');
  document.getElementById('gcTotal').textContent = fmt(total) + ' ج.م';
  document.getElementById('gcRate').textContent = `${fmt(finalRate)} ج/${unitLbl}`;
  document.getElementById('gcArea').textContent = `${Number(area.toFixed(1))} ${unitLbl}`;
  document.getElementById('gcMotors').textContent = motors ? `${motors} (${fmt(motorCost)} ج)` : 'بدون';
  document.getElementById('gcTrans').textContent = tripPrice > 0 ? `${fmt(transport)} ج (${trips} نقلات)` : 'بدون نقل';
  document.getElementById('gcCompare').innerHTML = compareHtml;
}

async function shareGeneralQuote() {
  if (!_lastGenCalcSummary) return;
  const s = _lastGenCalcSummary;
  let text = `*عرض سعر مبدئي — الفاروق إيجيبت (Elfarouk Egypt)*\n`;
  text += `• *${s.name}*\n`;
  if (s.subText) text += `• النوع: ${s.subText.split('(')[0].trim()}\n`;
  text += `• المقاس / الكمية: ${s.dims} (${s.areaLbl})\n`;
  text += `• *الإجمالي التقديري: ${s.total}*`;
  await shareTextAndMedia(s.name, text, null);
}

/* ==================== 2. CUSTOM SHEET BUILDER ==================== */
function parseNumericWeight(str) {
  if (!str) return 1;
  const m = String(str).match(/[\d.]+/);
  return m ? (parseFloat(m[0]) || 1) : 1;
}

function jumpToProductPricing(productId) {
  const prod = appData.nodes.find(n => n.id === productId);
  if (!prod) return;
  const linked = appData.pricingNodes.filter(n => n.type === 'custom_item' && n.linkedProductId === productId);
  if (linked.length === 1) {
    if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع للمنتج');
    openTab('calculator');
    openCustomBuilder(linked[0].id);
    return;
  }
  if (linked.length > 1) {
    openModal(`صفحات التسعير المرتبطة بـ: ${prod.name}`, `
      <div class="space-y-2 text-xs">
        ${linked.map(l => `
          <button onclick="closeModal(); if(typeof pushNavReturnContext==='function') pushNavReturnContext('رجوع للمنتج'); openTab('calculator'); openCustomBuilder('${escAttr(l.id)}')" class="w-full text-right p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold flex items-center justify-between hover:border-red-500">
            <span class="flex items-center gap-2">${renderIconHtml(l.icon || l.emoji, 'w-4 h-4 text-red-600 shrink-0', 'calculator')} ${escHtml(l.name)}</span>
            <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400"></i>
          </button>`).join('')}
        <button onclick="closeModal(); createLinkedCustomSheet('${escAttr(prod.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">+ إنشاء صفحة تسعير مخصصة جديدة لهذا المنتج</button>
      </div>`);
    return;
  }
  createLinkedCustomSheet(productId);
}

function buildCustomLinesFromMaterialIds(matIds) {
  const out = [];
  (matIds || []).forEach(mid => {
    const found = typeof findMaterialGroupAndItem === 'function' ? findMaterialGroupAndItem(mid) : null;
    if (!found) return;
    const it = found.item;
    const pm = it.priceMethod || 'm2';
    const weightPerM = (it.specs && it.specs.weightPerM) ? parseNumericWeight(it.specs.weightPerM) : 1;
    out.push({
      matId: mid,
      title: it.name,
      matName: it.name,
      priceMethod: pm,
      calcMode: pm === 'kg' ? 'kg' : (pm === 'linear' ? 'linear' : (pm === 'unit' ? 'unit' : 'm2')),
      qty: 1,
      factor: pm === 'kg' ? weightPerM : 1,
      defaultPrice: it.cost,
      unitPrice: it.cost
    });
  });
  return out;
}

function createLinkedCustomSheet(productId) {
  const prod = appData.nodes.find(n => n.id === productId);
  const eff = (prod && typeof resolveEffectiveProductData === 'function') ? resolveEffectiveProductData(prod.id) : null;
  const initialLines = eff && eff.materialIds && eff.materialIds.length ? buildCustomLinesFromMaterialIds(eff.materialIds) : [];
  const newNode = {
    id: uid('pc'),
    parentId: 'pr_custom',
    rootType: 'custom',
    name: prod ? `تسعيرة: ${prod.name}` : 'تسعيرة مخصصة جديدة',
    icon: 'calculator',
    type: 'custom_item',
    starred: false,
    createdAt: nowTrustedMs(),
    linkedProductId: productId || null,
    config: { areaLabel: '', areaM2: 0, margin: 50, lines: initialLines }
  };
  appData.pricingNodes.push(newNode);
  saveData('pricingNodes');
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع للمنتج');
  openTab('calculator');
  openCustomBuilder(newNode.id);
  showToast(initialLines.length ? `تم إنشاء صفحة تسعير مع استيراد ${initialLines.length} خامة مرتبطة بالمنتج` : 'تم إنشاء صفحة تسعير مرتبطة بالمنتج');
}

function importLinkedProductMaterials() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.linkedProductId) return showToast('اربط التسعيرة بمنتج أولاً');
  const eff = typeof resolveEffectiveProductData === 'function' ? resolveEffectiveProductData(node.linkedProductId) : null;
  const matIds = eff && eff.materialIds ? eff.materialIds : [];
  if (!matIds.length) return showToast('لا توجد خامات مرتبطة بهذا المنتج أو مجلده');
  const existing = new Set((node.config.lines || []).map(l => l.matId).filter(Boolean));
  const missingIds = matIds.filter(id => !existing.has(id));
  if (!missingIds.length) return showToast('كل خامات المنتج مضافة بالفعل في الشيت');
  const added = buildCustomLinesFromMaterialIds(missingIds);
  node.config.lines.push(...added);
  node.updatedAt = nowTrustedMs();
  saveData('pricingNodes');
  renderCustomLines();
  showToast(`تم استيراد ${added.length} خامة من مواصفات المنتج`);
}

function openCustomBuilder(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  activeCustomNodeId = nodeId;
  _activePricingDetailMode = 'custom';
  _activePricingDetailId = nodeId;
  if (!node.config) node.config = { areaLabel: '', areaM2: 0, margin: 50, lines: [] };
  if (!Array.isArray(node.config.lines)) node.config.lines = [];

  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  const catalogPickerHtml = renderCatalogPickerField({
    id: 'csLinked',
    value: node.linkedProductId || '',
    title: 'ربط عرض السعر بمنتج في الكتالوج',
    placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد — اختياري)...',
    onChange: () => saveCustomSheetHeader()
  });

  const matPickOptions = [];
  (appData.materialGroups || []).forEach(g => {
    const grpLabel = (typeof getMaterialGroupPathText === 'function' ? getMaterialGroupPathText(g.id) : '') || g.name;
    (g.items || []).forEach(i => {
      matPickOptions.push({
        value: i.id,
        label: i.name,
        sublabel: `السوق: ${fmt(i.cost)} ج/${matUnitLabel(i.priceMethod)}`,
        icon: resolveIconName(i.icon || i.emoji, 'layers'),
        group: grpLabel
      });
    });
  });
  const linkedEff = node.linkedProductId && typeof resolveEffectiveProductData === 'function'
    ? resolveEffectiveProductData(node.linkedProductId)
    : null;
  const linkedMatCount = linkedEff && linkedEff.materialIds ? linkedEff.materialIds.length : 0;
  const matPickerHtml = renderCustomSelect({
    id: 'cbMatPick',
    value: matPickOptions[0] ? matPickOptions[0].value : '',
    title: 'اختر خامة من قاعدة الماتيريالز',
    placeholder: 'لا توجد خامات مسجلة بعد',
    searchable: true,
    groupTabs: true,
    options: matPickOptions,
    btnClass: 'bg-white dark:bg-zinc-900'
  });

  const c = node.config;
  const customBackLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  page.innerHTML = `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <button onclick="goBackOrFallback(() => { closePricingPage(); renderPricingGrid(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(customBackLbl)}
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="syncSheetMaterialPrices()" title="تحديث أسعار البنود من قاعدة الماتيريالز" class="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> تحديث
        </button>
        <button onclick="duplicateCustomSheet()" title="حفظ كنسخة جديدة" class="bg-zinc-800 dark:bg-zinc-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i> نسخة
        </button>
        <button onclick="shareCustomSheetToClient()" title="مشاركة السعر النهائي فقط للعميل" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> للعميل
        </button>
        <button onclick="saveCustomSheetHeader(); showToast('تم حفظ الصفحة بنجاح');" class="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
          <i data-lucide="save" class="w-3.5 h-3.5"></i> حفظ
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
      <div class="space-y-2.5 border-b border-zinc-100 dark:border-zinc-800 pb-3.5">
        <input id="csName" value="${escAttr(node.name)}" onchange="saveCustomSheetHeader()" placeholder="عنوان صفحة التسعير (مثلاً: لافيدا جمالون 6×6)"
          class="w-full text-base font-extrabold font-display bg-transparent border-b border-zinc-200 dark:border-zinc-700 pb-1.5 focus:border-red-600 focus:outline-none" />
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label class="block text-[11px] text-zinc-500 mb-0.5">ربط بمنتج في الكتالوج (اختياري — هرمي)</label>
            ${catalogPickerHtml}
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <div>
              <label class="block text-[11px] text-zinc-500 mb-0.5">وصف المقاس</label>
              <input id="csAreaLbl" value="${escAttr(c.areaLabel || '')}" onchange="saveCustomSheetHeader()" placeholder="مثلاً 6×6 م" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
            </div>
            <div>
              <label class="block text-[11px] text-zinc-500 mb-0.5">المساحة (م²)</label>
              <input id="csAreaM2" type="number" step="0.5" value="${escAttr(c.areaM2 || '')}" oninput="onCustomAreaInput(this.value)" placeholder="36" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
            </div>
          </div>
        </div>
      </div>

      <div class="bg-zinc-50 dark:bg-zinc-800/50 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <label class="block text-[11px] font-bold text-zinc-500">اختر خامة من قاعدة الماتيريالز</label>
          ${linkedMatCount ? `<button onclick="importLinkedProductMaterials()" class="text-[10px] font-bold px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 text-red-600 border border-red-200 dark:border-red-900 flex items-center gap-1"><i data-lucide="download" class="w-3 h-3"></i> استيراد خامات المنتج (${linkedMatCount})</button>` : ''}
        </div>
        ${matPickerHtml}
        <div class="grid grid-cols-2 gap-2">
          <button onclick="addCustomMatLine()" class="bg-red-600 hover:bg-red-700 text-white py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1 shadow-sm">
            <i data-lucide="plus" class="w-4 h-4"></i> إضافة خامة
          </button>
          <button onclick="addCustomFreeLine()" class="bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
            <i data-lucide="plus-circle" class="w-4 h-4"></i> بند حر
          </button>
        </div>
      </div>

      <div id="cbLines" class="space-y-2.5"></div>

      <div class="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
        <div class="bg-zinc-50 dark:bg-zinc-800/70 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold">نسبة المارجين (الإضافة على التكلفة)</span>
            <div class="flex items-center gap-1">
              <input id="cbMarginNum" type="number" min="0" max="500" value="${escAttr(c.margin)}" oninput="syncMarginNum(this.value)" class="w-16 p-1.5 text-center text-xs font-extrabold bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
              <span id="cbMarginLbl" class="text-xs font-extrabold text-red-600 dark:text-red-400">%</span>
            </div>
          </div>
          <input id="cbMargin" type="range" min="0" max="300" value="${Math.min(300, Math.max(0, Number(c.margin) || 0))}" oninput="syncMarginSlider(this.value)" class="w-full accent-red-600" />
          <div class="grid grid-cols-5 gap-1.5 text-[11px]">
            ${[35, 45, 50, 60, 70].map(pct => `<button onclick="syncMarginNum(${pct})" class="py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-bold hover:border-red-500">${pct}%</button>`).join('')}
          </div>
        </div>

        <div class="bg-zinc-900 dark:bg-black text-white rounded-2xl p-4 space-y-1.5 border-r-4 border-red-600">
          <div class="flex justify-between text-xs text-zinc-300"><span>مجموع الخامات والبنود (التكلفة):</span><strong id="cbCostOut">0 ج.م</strong></div>
          <div class="flex justify-between text-xs text-emerald-400"><span>الربح (المارجين):</span><strong id="cbProfitOut">0 ج.م</strong></div>
          <div class="flex justify-between items-baseline pt-2 border-t border-zinc-800">
            <span class="text-xs font-bold">السعر النهائي للعميل:</span>
            <span id="cbSellOut" class="text-2xl font-extrabold text-red-400">0 ج.م</span>
          </div>
          <div id="cbPerM2Row" class="text-[11px] text-zinc-400 hidden">سعر المتر المربع: <strong id="cbPerM2Out" class="text-white">0 ج.م/م²</strong></div>
        </div>
      </div>
    </div>`;

  renderLucide(page);
  renderCustomLines();
}

function onCustomAreaInput(val) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  node.config.areaM2 = Math.max(0, Number(val) || 0);
  updateCustomTotals();
}

function saveCustomSheetHeader() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const nm = document.getElementById('csName').value.trim();
  if (nm) node.name = nm;
  node.linkedProductId = document.getElementById('csLinked').value || null;
  node.config.areaLabel = document.getElementById('csAreaLbl').value.trim();
  node.config.areaM2 = Math.max(0, Number(document.getElementById('csAreaM2').value) || 0);
  saveData('pricingNodes');
}

function addCustomMatLine() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  const mid = document.getElementById('cbMatPick').value;
  const found = findMaterialGroupAndItem(mid);
  if (!node || !found) return showToast('أضف خامات في تبويب الماتيريالز أولاً');
  const it = found.item;
  const pm = it.priceMethod || 'm2';
  const weightPerM = (it.specs && it.specs.weightPerM) ? parseNumericWeight(it.specs.weightPerM) : 1;
  node.config.lines.push({
    matId: mid,
    title: it.name,
    matName: it.name,
    priceMethod: pm,
    calcMode: pm === 'kg' ? 'kg' : (pm === 'linear' ? 'linear' : (pm === 'unit' ? 'unit' : 'm2')),
    qty: 1,
    factor: pm === 'kg' ? weightPerM : 1,
    defaultPrice: it.cost,
    unitPrice: it.cost
  });
  saveData('pricingNodes'); renderCustomLines();
}

function addCustomFreeLine() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  node.config.lines.push({
    matId: null, title: 'بند مخصص (مصنعيات / نقل)', matName: 'بند حر',
    priceMethod: 'unit', calcMode: 'unit', qty: 1, factor: 1, defaultPrice: 0, unitPrice: 1000
  });
  saveData('pricingNodes'); renderCustomLines();
}

function syncSheetMaterialPrices() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  let updated = 0;
  node.config.lines.forEach(l => {
    if (l.matId) {
      const found = findMaterialGroupAndItem(l.matId);
      if (found) {
        l.defaultPrice = found.item.cost;
        l.unitPrice = found.item.cost;
        updated++;
      }
    }
  });
  saveData('pricingNodes'); renderCustomLines();
  showToast(updated ? `تم تحديث أسعار ${updated} بند من الماتيريالز` : 'لا توجد بنود مرتبطة بماتيريالز');
}

function duplicateCustomSheet() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  saveCustomSheetHeader();
  const copy = JSON.parse(JSON.stringify(node));
  copy.id = uid('pc');
  copy.name = node.name + ' (نسخة)';
  copy.starred = false;
  copy.createdAt = nowTrustedMs();
  appData.pricingNodes.push(copy);
  saveData('pricingNodes');
  openCustomBuilder(copy.id);
  showToast('تم إنشاء نسخة جديدة قابلة للتعديل');
}

async function shareCustomSheetToClient() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const cost = node.config.lines.reduce((acc, l) => acc + calcLineStats(l).total, 0);
  const margin = Number(node.config.margin) || 0;
  const sell = cost + cost * (margin / 100);
  const areaM2 = Number(node.config.areaM2) || 0;
  // NEVER expose internal material costs or profit margin to the client!
  let text = `*عرض سعر — الفاروق إيجيبت (Elfarouk Egypt)*\n• *${node.name}*\n`;
  if (node.config.areaLabel || areaM2) {
    text += `• المقاس: ${node.config.areaLabel || ''}${areaM2 ? ` (${areaM2} م²)` : ''}\n`;
  }
  text += `• *الإجمالي للعميل: ${fmt(sell)} ج.م*`;
  if (areaM2 > 0) text += `\n• متوسط سعر المتر: ${fmt(sell / areaM2)} ج.م/م²`;
  await shareTextAndMedia(node.name, text, null);
}

function calcLineStats(l) {
  if (l.enabled === false) return { effectiveUnits: 0, total: 0, formulaNote: 'بند موقوف مؤقتاً' };
  const qty = Math.max(0, Number(l.qty) || 0);
  const factor = Math.max(0, Number(l.factor) || 0);
  const price = Math.max(0, Number(l.unitPrice) || 0);
  let effectiveUnits = qty;
  let formulaNote = '';

  if (l.calcMode === 'meters_kg') {
    effectiveUnits = qty * factor;
    formulaNote = `${qty}م × ${factor} كجم/م = ${effectiveUnits.toFixed(1)} كجم`;
  } else if (l.calcMode === 'count_kg') {
    effectiveUnits = qty * factor;
    formulaNote = `${qty} قطعة × ${factor} كجم = ${effectiveUnits.toFixed(1)} كجم`;
  } else if (l.calcMode === 'dims_m2') {
    effectiveUnits = qty * factor;
    formulaNote = `${qty}م × ${factor}م = ${effectiveUnits.toFixed(1)} م²`;
  } else if (l.calcMode === 'kg') {
    formulaNote = `${qty} كجم`;
  } else if (l.calcMode === 'm2') {
    formulaNote = `${qty} م²`;
  } else if (l.calcMode === 'linear') {
    formulaNote = `${qty} م.ط`;
  } else {
    formulaNote = `${qty} وحدة`;
  }
  return { effectiveUnits, total: effectiveUnits * price, formulaNote };
}

function renderCustomLines() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const el = document.getElementById('cbLines');

  el.innerHTML = node.config.lines.map((l, idx) => {
    const isOn = l.enabled !== false;
    const st = calcLineStats(l);
    const unitLbl = matUnitLabel(l.priceMethod);

    const needsFactor = ['meters_kg', 'count_kg', 'dims_m2'].includes(l.calcMode);
    const qtyLbl = l.calcMode === 'meters_kg' ? 'الطول (م)' : (l.calcMode === 'count_kg' ? 'العدد' : (l.calcMode === 'dims_m2' ? 'الطول (م)' : (l.calcMode === 'kg' ? 'الوزن (كجم)' : (l.calcMode === 'm2' ? 'المساحة (م²)' : (l.calcMode === 'linear' ? 'الطول (م.ط)' : 'العدد')))));
    const factorLbl = l.calcMode === 'meters_kg' ? 'وزن المتر (كجم)' : (l.calcMode === 'count_kg' ? 'وزن الواحدة (كجم)' : 'العرض (م)');
    const isOverridden = l.defaultPrice && Number(l.unitPrice) !== Number(l.defaultPrice);

    return `
      <div class="${isOn ? 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700' : 'bg-zinc-100/60 dark:bg-zinc-900/40 border-dashed border-zinc-300 dark:border-zinc-800 opacity-60'} p-3 rounded-2xl border space-y-2 text-xs transition">
        <div class="flex items-center gap-2">
          <input type="checkbox" ${isOn ? 'checked' : ''} onchange="toggleCustomLine(${idx})" class="w-4 h-4 rounded accent-red-600 cursor-pointer shrink-0" />
          <input value="${escAttr(l.title || l.matName)}" onchange="editCustomLine(${idx}, 'title', this.value)" placeholder="عنوان البند"
            class="flex-1 min-w-0 text-xs font-extrabold text-zinc-900 dark:text-white bg-white dark:bg-zinc-900 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700" />
        </div>

        <div class="flex items-center justify-between gap-2">
          <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">${escHtml(l.matName)}${l.defaultPrice ? ` • ${fmt(l.defaultPrice)} ج/${unitLbl}` : ''}</div>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="moveCustomLine(${idx}, -1)" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500"><i data-lucide="chevron-up" class="w-3 h-3"></i></button>
            <button onclick="moveCustomLine(${idx}, 1)" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500"><i data-lucide="chevron-down" class="w-3 h-3"></i></button>
            <button onclick="duplicateCustomLine(${idx})" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-emerald-600"><i data-lucide="copy" class="w-3 h-3"></i></button>
            <button onclick="removeCustomLine(${idx})" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
          </div>
        </div>

        <div class="w-full">
          ${renderCustomSelect({
            id: `cbLineMode_${idx}`,
            value: l.calcMode || 'm2',
            title: 'طريقة حساب البند',
            btnClass: 'bg-white dark:bg-zinc-900 py-2 rounded-lg',
            options: [
              { value: 'm2', label: 'مساحة (م²)' },
              { value: 'dims_m2', label: 'طول × عرض (م²)' },
              { value: 'linear', label: 'متر طولي (م.ط)' },
              { value: 'kg', label: 'وزن مباشر (كجم)' },
              { value: 'meters_kg', label: 'أمتار × وزن المتر' },
              { value: 'count_kg', label: 'عدد × وزن القطعة' },
              { value: 'unit', label: 'عدد / وحدة' }
            ],
            onChange: (val) => editCustomLine(idx, 'calcMode', val)
          })}
        </div>

        <div class="grid ${needsFactor ? 'grid-cols-3' : 'grid-cols-2'} gap-2">
          <div>
            <label class="block text-[10px] text-zinc-500 mb-0.5">${qtyLbl}</label>
            <input type="number" step="0.1" value="${escAttr(l.qty)}" oninput="editCustomLine(${idx}, 'qty', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-bold" />
          </div>
          ${needsFactor ? `<div>
            <label class="block text-[10px] text-zinc-500 mb-0.5">${factorLbl}</label>
            <input type="number" step="0.1" value="${escAttr(l.factor)}" oninput="editCustomLine(${idx}, 'factor', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-bold" />
          </div>` : ''}
          <div>
            <label id="cbPriceLbl_${idx}" class="block text-[10px] ${isOverridden ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-zinc-500'} mb-0.5">السعر ${isOverridden ? '(معدّل)' : '(افتراضي)'}</label>
            <input id="cbPriceIn_${idx}" type="number" step="1" value="${escAttr(l.unitPrice)}" oninput="editCustomLine(${idx}, 'unitPrice', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border ${isOverridden ? 'border-amber-400' : 'border-zinc-200 dark:border-zinc-700'} rounded-xl text-xs font-bold" />
          </div>
        </div>

        <div class="flex items-center justify-between pt-1.5 border-t border-zinc-200/70 dark:border-zinc-700/70 text-[11px]">
          <span class="text-zinc-500">${isOn ? `${st.formulaNote} × ${fmt(l.unitPrice)} ج` : 'بند موقوف (غير محسوب)'}</span>
          <strong class="text-sm text-zinc-900 dark:text-white">${fmt(st.total)} ج.م</strong>
        </div>
      </div>`;
  }).join('') || '<div class="text-center py-8 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-2xl text-xs text-zinc-400">لا توجد بنود بعد</div>';

  renderLucide(el);
  updateCustomTotals();
}

function toggleCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  node.config.lines[idx].enabled = node.config.lines[idx].enabled === false ? true : false;
  saveData('pricingNodes'); renderCustomLines();
}

function duplicateCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  const copy = JSON.parse(JSON.stringify(node.config.lines[idx]));
  copy.title = (copy.title || copy.matName) + ' (2)';
  node.config.lines.splice(idx + 1, 0, copy);
  saveData('pricingNodes'); renderCustomLines(); showToast('تم تكرار البند');
}

function moveCustomLine(idx, dir) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const target = idx + dir;
  if (target < 0 || target >= node.config.lines.length) return;
  const arr = node.config.lines;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  saveData('pricingNodes'); renderCustomLines();
}

function editCustomLine(idx, key, val) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  const line = node.config.lines[idx];
  if (key === 'title' || key === 'calcMode') {
    line[key] = val;
    if (key === 'calcMode') renderCustomLines();
  } else {
    line[key] = Math.max(0, Number(toAsciiDigits(val)) || 0);
    saveData('pricingNodes');
    updateCustomTotals();
    const cards = document.getElementById('cbLines').children;
    if (cards[idx]) {
      const st = calcLineStats(line);
      const footer = cards[idx].lastElementChild;
      if (footer) {
        footer.children[0].textContent = line.enabled === false ? 'بند موقوف (غير محسوب)' : `${st.formulaNote} × ${fmt(line.unitPrice)} ج`;
        footer.children[1].textContent = `${fmt(st.total)} ج.م`;
      }
    }
    if (key === 'unitPrice') {
      const isOverridden = !!(line.defaultPrice && Number(line.unitPrice) !== Number(line.defaultPrice));
      const lbl = document.getElementById(`cbPriceLbl_${idx}`);
      const inp = document.getElementById(`cbPriceIn_${idx}`);
      if (lbl) {
        lbl.textContent = isOverridden ? 'السعر (معدّل)' : 'السعر (افتراضي)';
        lbl.className = `block text-[10px] ${isOverridden ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-zinc-500'} mb-0.5`;
      }
      if (inp) {
        inp.className = `w-full p-2 bg-white dark:bg-zinc-900 border ${isOverridden ? 'border-amber-400' : 'border-zinc-200 dark:border-zinc-700'} rounded-xl text-xs font-bold`;
      }
    }
    return;
  }
  saveData('pricingNodes');
  updateCustomTotals();
}

function removeCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  node.config.lines.splice(idx, 1);
  saveData('pricingNodes'); renderCustomLines();
}

function syncMarginNum(v) {
  const n = Math.min(500, Math.max(0, Number(toAsciiDigits(v)) || 0));
  const sliderEl = document.getElementById('cbMargin');
  if (sliderEl) sliderEl.value = Math.min(300, n);
  updateCustomTotals(n);
}

function syncMarginSlider(v) {
  const n = Math.max(0, Number(toAsciiDigits(v)) || 0);
  const numEl = document.getElementById('cbMarginNum');
  if (numEl) numEl.value = n;
  updateCustomTotals(n);
}

function updateCustomTotals(overrideMargin) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const numEl = document.getElementById('cbMarginNum');
  const sliderEl = document.getElementById('cbMargin');
  let margin = Number(node.config.margin) || 0;
  if (overrideMargin !== undefined) {
    margin = Math.max(0, Number(overrideMargin) || 0);
  } else if (numEl) {
    margin = Math.min(500, Math.max(0, Number(toAsciiDigits(numEl.value)) || 0));
  } else if (sliderEl) {
    margin = Math.max(0, Number(sliderEl.value) || 0);
  }
  node.config.margin = margin;
  document.getElementById('cbMarginLbl').textContent = '%';
  if (numEl && document.activeElement !== numEl) numEl.value = margin;
  if (sliderEl && document.activeElement !== sliderEl) sliderEl.value = Math.min(300, margin);

  const cost = node.config.lines.reduce((acc, l) => acc + calcLineStats(l).total, 0);
  const profit = cost * (margin / 100);
  const sell = cost + profit;

  document.getElementById('cbCostOut').textContent = fmt(cost) + ' ج.م';
  document.getElementById('cbProfitOut').textContent = fmt(profit) + ' ج.م';
  document.getElementById('cbSellOut').textContent = fmt(sell) + ' ج.م';

  const areaM2 = Number(node.config.areaM2) || 0;
  const row = document.getElementById('cbPerM2Row');
  if (areaM2 > 0) {
    row.classList.remove('hidden');
    document.getElementById('cbPerM2Out').textContent = fmt(sell / areaM2) + ' ج.م/م²';
  } else {
    row.classList.add('hidden');
  }
  saveData('pricingNodes');
}

/* ==================== 3. READY EXCEL VIEWER (LAZY PAYLOAD + PAGINATION FOR 20K+ ROWS) ==================== */
let xlZoom = 100;
const _colLetterCache = [];

function colIndexToLetter(c) {
  if (_colLetterCache[c]) return _colLetterCache[c];
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  _colLetterCache[c] = s;
  return s;
}

const MAX_EXCEL_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_EXCEL_SHEETS = 15;
const MAX_EXCEL_ROWS = 25000;
const MAX_EXCEL_COLS = 120;

async function uploadExcelFile(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('مكتبة الإكسيل غير محملة');
    return;
  }
  if (file.size > MAX_EXCEL_UPLOAD_BYTES) {
    showToast('حجم ملف الإكسيل كبير جداً (الحد الأقصى 15 ميجابايت)');
    if (ev && ev.target) ev.target.value = '';
    return;
  }
  showMediaProgress(30, 'جاري قراءة ومعالجة ملف الإكسيل...');
  try {
    const ab = await file.arrayBuffer();
    const buf = new Uint8Array(ab);
    const wb = XLSX.read(buf, { type: 'array', cellFormula: false, cellNF: true, sheetRows: MAX_EXCEL_ROWS });
    const sheets = (wb.SheetNames || []).slice(0, MAX_EXCEL_SHEETS).map(name => {
      const ws = wb.Sheets[name];
      const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
      const rows = (Array.isArray(rawRows) ? rawRows.slice(0, MAX_EXCEL_ROWS) : []).map(r =>
        Array.isArray(r) ? r.slice(0, MAX_EXCEL_COLS) : []
      );
      const merges = (ws['!merges'] || [])
        .filter(m => m && m.s && m.e && m.e.r < MAX_EXCEL_ROWS && m.e.c < MAX_EXCEL_COLS)
        .map(m => ({ sr: m.s.r, sc: m.s.c, er: m.e.r, ec: m.e.c }));
      return { name: String(name || 'Sheet').slice(0, 80), rows, merges };
    });
    const cleanSheets = typeof sanitizeJsonDeep === 'function' ? sanitizeJsonDeep(sheets) : sheets;

    const nodeId = uid('px');
    const totalRows = cleanSheets.reduce((acc, s) => acc + (s.rows ? s.rows.length : 0), 0);
    showMediaProgress(70, 'جاري حفظ الشيت في المجلد المستقل...');
    const savedPaths = await saveExcelPayload(nodeId, cleanSheets, buf, file.name);
    _loadedExcelCache.set(nodeId, cleanSheets);

    const newNode = {
      id: nodeId,
      parentId: currentPriceFolderId,
      rootType: 'ready',
      name: file.name.replace(/\.(xlsx|xls|csv)$/i, ''),
      fileName: file.name,
      icon: 'file-spreadsheet',
      type: 'excel_item',
      starred: false,
      createdAt: nowTrustedMs(),
      sheetCount: cleanSheets.length,
      totalRows,
      ...savedPaths
    };
    appData.pricingNodes.push(newNode);
    saveData('pricingNodes');
    hideMediaProgress();
    closeModal();
    openExcelViewer(newNode.id);
    showToast('تم حفظ الشيت في التخزين المستقل بنجاح');
  } catch (err) {
    hideMediaProgress();
    handleAppError('pricing.uploadExcelFile', err, { userMessage: 'تعذر قراءة ملف الإكسيل: ' + ((err && err.message) || 'صيغة غير صالحة') });
  } finally {
    if (ev && ev.target) ev.target.value = '';
  }
}

async function downloadOriginalExcel(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  const native = getNativePlugin();
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const safeOutName = (node.fileName || (node.name + '.xlsx')).replace(/[^\w.\-\u0600-\u06FF]/g, '_');

  if (native && node.rawFilePath) {
    try {
      await native.shareExternalFile({
        relPath: node.rawFilePath,
        title: node.fileName || node.name,
        mimeType: mime
      });
      return;
    } catch (e) {
      handleAppError('pricing.downloadOriginalExcel.shareNative', e, { silent: true });
    }
  }

  let blob = null;
  if (node.rawFilePath) {
    const url = await resolveExternalPathUrl(node.rawFilePath);
    if (url) {
      try { blob = await (await fetch(url)).blob(); } catch (e) { handleAppError('pricing.downloadOriginalExcel.fetchRaw', e, { silent: true }); }
    }
  }
  if (!blob && node.rawBlobKey) {
    blob = await getBlobFromIDB(node.rawBlobKey);
  }
  if (!blob && node.rawBase64) {
    const bin = atob(node.rawBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    blob = new Blob([bytes], { type: mime });
  }

  // Fallback: rebuild downloadable .xlsx cleanly from cached/external parsed sheets (e.g. after JSON backup transfer or sample)
  if (!blob && typeof XLSX !== 'undefined') {
    const sheets = _loadedExcelCache.get(nodeId) || await loadExcelPayload(node);
    if (Array.isArray(sheets) && sheets.length) {
      const wb = XLSX.utils.book_new();
      wb.Workbook = { Views: [{ RTL: true }] };
      sheets.forEach((sh, idx) => {
        const ws = XLSX.utils.aoa_to_sheet(sh.rows || []);
        ws['!views'] = [{ rightToLeft: true }];
        if (Array.isArray(sh.merges) && sh.merges.length) {
          ws['!merges'] = sh.merges.map(m => ({ s: { r: m.sr, c: m.sc }, e: { r: m.er, c: m.ec } }));
        }
        const safeSheetName = String(sh.name || `Sheet${idx + 1}`).replace(/[\\/?*\[\]:]/g, '_').slice(0, 31);
        XLSX.utils.book_append_sheet(wb, ws, safeSheetName || `Sheet${idx + 1}`);
      });
      if (native && native.saveBase64Media && native.shareExternalFile) {
        try {
          const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
          const relPath = `backups/${safeOutName}`;
          await native.saveBase64Media({ relPath, base64: b64 });
          await native.shareExternalFile({ relPath, title: node.name, text: node.name, mimeType: mime });
          showToast('تم تجهيز ومشاركة ملف Excel');
          return;
        } catch (e) {
          handleAppError('pricing.downloadOriginalExcel.rebuildNativeShare', e, { silent: true });
        }
      }
      XLSX.writeFile(wb, safeOutName);
      showToast('تم تحميل ملف Excel');
      return;
    }
  }

  if (!blob) {
    showToast('تعذر تجهيز ملف Excel للتصدير');
    return;
  }

  if (native && native.saveBase64Media && native.shareExternalFile && typeof blobToBase64 === 'function') {
    try {
      const b64 = await blobToBase64(blob);
      const relPath = `backups/${safeOutName}`;
      await native.saveBase64Media({ relPath, base64: b64 });
      await native.shareExternalFile({ relPath, title: node.name, text: node.name, mimeType: mime });
      showToast('تم تجهيز ومشاركة الملف الأصلي');
      return;
    } catch (e) {
      handleAppError('pricing.downloadOriginalExcel.blobNativeShare', e, { silent: true });
    }
  }

  const dlUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = dlUrl;
  a.download = node.fileName || (node.name + '.xlsx');
  a.click();
  setTimeout(() => URL.revokeObjectURL(dlUrl), 10000);
  showToast('تم تحميل الملف الأصلي');
}

function setXlZoom(delta) {
  xlZoom = Math.min(160, Math.max(55, xlZoom + delta));
  const lbl = document.getElementById('xlZoomLbl');
  if (lbl) lbl.textContent = xlZoom + '%';
  const tbl = document.getElementById('xlGridTable');
  if (tbl) tbl.style.fontSize = Math.round(12 * (xlZoom / 100)) + 'px';
}

function toggleXlMatchesOnly() {
  _xlMatchesOnly = !_xlMatchesOnly;
  _xlPage = 0;
  renderExcelTable();
}

function stepXlPage(delta) {
  _xlPage = Math.max(0, _xlPage + delta);
  renderExcelTable();
}

async function openExcelViewer(nodeId, sheetIdx = 0) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  activeExcelNodeId = nodeId;
  activeExcelSheetIdx = sheetIdx;
  _activePricingDetailMode = 'excel';
  _activePricingDetailId = nodeId;
  _xlPage = 0;

  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  page.innerHTML = `<div class="bg-white dark:bg-zinc-900 rounded-2xl p-8 text-center text-xs font-bold text-zinc-500">جاري تحميل بيانات الشيت...</div>`;

  let sheets = _loadedExcelCache.get(nodeId);
  if (!sheets) {
    sheets = await loadExcelPayload(node);
    if (sheets && sheets.length) _loadedExcelCache.set(nodeId, sheets);
  }
  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  if (!sheets || !sheets.length) {
    page.innerHTML = `
      <button onclick="goBackOrFallback(() => { closePricingPage(); renderPricingGrid(); })" class="text-xs font-bold bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border">${escHtml(backLbl)}</button>
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-8 text-center text-xs text-zinc-500">تعذر تحميل بيانات الشيت</div>`;
    return;
  }

  const tabsHtml = sheets.map((sh, i) => `
    <button onclick="openExcelViewer('${escAttr(nodeId)}', ${i})" class="px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 ${i === sheetIdx ? 'bg-emerald-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'}">${escHtml(sh.name)}</button>
  `).join('');

  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="goBackOrFallback(() => { closePricingPage(); renderPricingGrid(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <div class="flex items-center gap-1.5">
        <div class="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden text-xs">
          <button onclick="setXlZoom(-15)" class="px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-bold">−</button>
          <span id="xlZoomLbl" class="px-2 font-bold text-[11px]">${xlZoom}%</span>
          <button onclick="setXlZoom(15)" class="px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-bold">+</button>
        </div>
        <button onclick="downloadOriginalExcel('${escAttr(nodeId)}')" title="حفظ أو مشاركة الملف الأصلي" class="bg-emerald-600 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="download" class="w-3.5 h-3.5"></i> الأصلي
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-sm font-extrabold font-display truncate flex items-center gap-1.5">${renderIconHtml(node.icon || node.emoji, 'w-4 h-4 text-emerald-600 shrink-0', 'file-spreadsheet')} ${escHtml(node.name)}</h2>
          <div class="text-[10px] text-zinc-400 truncate">${escHtml(node.fileName || '')}</div>
        </div>
        <div class="relative w-40 shrink-0">
          <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-2.5 top-2"></i>
          <input id="xlFilter" oninput="debouncedRenderExcelTable()" placeholder="بحث في الشيت..." class="w-full pr-8 pl-2 py-1.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
        </div>
      </div>

      <div class="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">${tabsHtml}</div>
      <div id="xlMatchBar" class="hidden flex items-center justify-between gap-2 text-[11px]">
        <span id="xlMatchCount" class="font-bold text-emerald-700 dark:text-emerald-400"></span>
        <button id="xlMatchesToggle" onclick="toggleXlMatchesOnly()" class="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 font-bold text-zinc-700 dark:text-zinc-300"></button>
      </div>
      <div id="xlTableWrap" class="overflow-auto max-h-[58vh] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"></div>
      <div id="xlPager" class="hidden flex items-center justify-between text-xs pt-1"></div>
    </div>`;
  renderLucide(page);
  renderExcelTable();
}

function renderExcelTable() {
  const sheets = _loadedExcelCache.get(activeExcelNodeId);
  if (!sheets) return;
  const sheet = sheets[activeExcelSheetIdx] || { rows: [], merges: [] };
  const filterEl = document.getElementById('xlFilter');
  const q = normalizeAr(filterEl ? filterEl.value : '');
  const rows = sheet.rows || [];
  const merges = sheet.merges || [];

  if (!rows.length) {
    document.getElementById('xlTableWrap').innerHTML = '<div class="p-6 text-center text-xs text-zinc-400">الشيت فارغ</div>';
    return;
  }

  let maxCols = 1;
  for (let i = 0; i < Math.min(rows.length, 300); i++) {
    if (rows[i] && rows[i].length > maxCols) maxCols = rows[i].length;
  }

  // Filter row indices if searching and _xlMatchesOnly
  let matchCellCount = 0;
  let targetRowIndices = null;

  if (q) {
    targetRowIndices = [];
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      let rowMatched = false;
      for (let c = 0; c < row.length; c++) {
        const raw = row[c];
        if (raw === '' || raw === undefined || raw === null) continue;
        if (normalizeAr(String(raw)).includes(q)) {
          matchCellCount++;
          rowMatched = true;
        }
      }
      if (rowMatched || (!_xlMatchesOnly) || r === 0) {
        targetRowIndices.push(r);
      }
    }
  }

  const totalDisplayRows = targetRowIndices ? targetRowIndices.length : rows.length;
  const totalPages = Math.max(1, Math.ceil(totalDisplayRows / _xlPageSize));
  if (_xlPage >= totalPages) _xlPage = totalPages - 1;

  const startPos = _xlPage * _xlPageSize;
  const endPos = Math.min(totalDisplayRows, startPos + _xlPageSize);
  const canUseMerges = !q && merges.length > 0;

  const mergeStart = {};
  const mergeHidden = new Set();
  if (canUseMerges) {
    merges.forEach(m => {
      if (m.er >= startPos && m.sr < endPos) {
        mergeStart[`${m.sr}_${m.sc}`] = { rs: m.er - m.sr + 1, cs: m.ec - m.sc + 1 };
        for (let r = m.sr; r <= m.er; r++) {
          for (let c = m.sc; c <= m.ec; c++) {
            if (r !== m.sr || c !== m.sc) mergeHidden.add(`${r}_${c}`);
          }
        }
      }
    });
  }

  let headHtml = `<tr><th class="sticky top-0 right-0 z-20 bg-zinc-200 dark:bg-zinc-800 text-zinc-500 p-1.5 border border-zinc-300 dark:border-zinc-700 w-9 text-center">#</th>`;
  for (let c = 0; c < maxCols; c++) {
    headHtml += `<th class="sticky top-0 z-10 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 p-1.5 border border-zinc-300 dark:border-zinc-700 text-center font-bold">${colIndexToLetter(c)}</th>`;
  }
  headHtml += `</tr>`;

  let bodyHtml = '';
  for (let pos = startPos; pos < endPos; pos++) {
    const r = targetRowIndices ? targetRowIndices[pos] : pos;
    const row = rows[r] || [];
    const colCount = Math.max(maxCols, row.length);
    let rowCells = `<td class="sticky right-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-zinc-500 font-bold text-center p-1.5 border border-zinc-300 dark:border-zinc-700">${r + 1}</td>`;
    for (let c = 0; c < colCount; c++) {
      const key = `${r}_${c}`;
      if (canUseMerges && mergeHidden.has(key)) continue;
      const span = canUseMerges ? mergeStart[key] : null;
      const val = row[c] !== undefined && row[c] !== null ? String(row[c]) : '';
      const isMatch = q && val && normalizeAr(val).includes(q);
      const attrs = (span ? ` rowspan="${span.rs}" colspan="${span.cs}"` : '');
      const cls = isMatch
        ? 'bg-amber-200 dark:bg-amber-700 text-black dark:text-white font-extrabold'
        : (r === 0 ? 'bg-zinc-50 dark:bg-zinc-900/80 font-bold' : '');
      rowCells += `<td${attrs} class="p-1.5 border border-zinc-200 dark:border-zinc-800 whitespace-nowrap ${cls}">${escHtml(val)}</td>`;
    }
    bodyHtml += `<tr>${rowCells}</tr>`;
  }

  const matchBar = document.getElementById('xlMatchBar');
  const mcEl = document.getElementById('xlMatchCount');
  const tgEl = document.getElementById('xlMatchesToggle');
  if (q) {
    matchBar.classList.remove('hidden');
    mcEl.textContent = `تم العثور على ${fmt(matchCellCount)} خلية مطابقة`;
    tgEl.textContent = _xlMatchesOnly ? 'عرض كل الصفوف' : 'صفوف المطابقة فقط';
  } else {
    matchBar.classList.add('hidden');
  }

  document.getElementById('xlTableWrap').innerHTML = `
    <table id="xlGridTable" style="font-size:${Math.round(12 * (xlZoom / 100))}px" class="w-max min-w-full border-collapse text-right">
      <thead>${headHtml}</thead>
      <tbody>${bodyHtml}</tbody>
    </table>`;

  const pager = document.getElementById('xlPager');
  if (totalPages > 1) {
    pager.classList.remove('hidden');
    pager.innerHTML = `
      <button onclick="stepXlPage(-1)" ${_xlPage <= 0 ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold disabled:opacity-40">السابق</button>
      <span class="text-zinc-500 font-bold">صفحة ${_xlPage + 1} من ${totalPages} (${fmt(totalDisplayRows)} صف)</span>
      <button onclick="stepXlPage(1)" ${_xlPage >= totalPages - 1 ? 'disabled' : ''} class="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold disabled:opacity-40">التالي</button>`;
  } else {
    pager.classList.add('hidden');
  }
}
