// Elfarouk Egypt — Products Catalog Module (Folder Inheritance, 3-Section Copy, Shareable Spec Sheet PNG Generator)
let currentFolderId = null;
let _activeProductDetailId = null;
let _prodLimit = 40;
let _salesNotesVisible = false;

const PRODUCT_ICON_OPTIONS = [
  { value: 'umbrella', label: 'شمسية', icon: 'umbrella' },
  { value: 'tent', label: 'خيمة / دومز', icon: 'tent' },
  { value: 'refresh-cw', label: 'تندة متحركة', icon: 'refresh-cw' },
  { value: 'pin', label: 'تندة ثابتة', icon: 'pin' },
  { value: 'car', label: 'جراشات سيارات', icon: 'car' },
  { value: 'network', label: 'تنسايل شد إنشائي', icon: 'network' },
  { value: 'landmark', label: 'برجولات', icon: 'landmark' },
  { value: 'grid-2x2', label: 'شاتر', icon: 'grid-2x2' },
  { value: 'square', label: 'زجاج', icon: 'square' },
  { value: 'shield-check', label: 'تغطية معزولة', icon: 'shield-check' },
  { value: 'sparkles', label: 'منتج مميز', icon: 'sparkles' },
  { value: 'folder', label: 'مجلد رئيسي / فرعي', icon: 'folder' },
  { value: 'package', label: 'منتج قياسي', icon: 'package' }
];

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

/* ==================== PRODUCT TEMPLATE PREFILL & SPEC RESOLVER ==================== */
function _normNodeField(val) {
  return String(val || '').trim();
}

function _cloneSpecsList(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter(sp => sp && sp.label)
    .map((sp, idx) => ({
      key: String(sp.key || sp.label || `spec_${idx}`).trim(),
      label: String(sp.label || '').trim(),
      value: String(sp.value || '').trim(),
      shareable: sp.shareable !== false
    }));
}

function resolveEffectiveProductData(nodeId) {
  const target = typeof getCatalogNodeById === 'function'
    ? getCatalogNodeById(nodeId)
    : (appData && Array.isArray(appData.nodes) ? appData.nodes.find(n => n.id === nodeId) : null);
  if (!target) return null;
  const path = typeof getCatalogNodePath === 'function' ? getCatalogNodePath(nodeId) : [target];
  return {
    node: target,
    path,
    appBio: _normNodeField(target.appBio) || _normNodeField(target.desc),
    shareCaption: _normNodeField(target.shareCaption),
    salesNotes: _normNodeField(target.salesNotes),
    specsList: _cloneSpecsList(target.specsList),
    materialIds: Array.isArray(target.materialIds) ? Array.from(new Set(target.materialIds.filter(Boolean))) : []
  };
}

function getProductCreationTemplate(parentId) {
  if (!parentId) {
    return { icon: 'umbrella', appBio: '', shareCaption: '', salesNotes: '', specsList: [], materialIds: [] };
  }
  const path = typeof getCatalogNodePath === 'function' ? getCatalogNodePath(parentId) : [];
  if (!path.length) {
    return { icon: 'umbrella', appBio: '', shareCaption: '', salesNotes: '', specsList: [], materialIds: [] };
  }
  const parent = path[path.length - 1];
  let appBio = '';
  let shareCaption = '';
  let salesNotes = '';
  const specsMap = new Map();
  let matSet = new Set();

  for (let i = 0; i < path.length; i++) {
    const cur = path[i];
    const b = _normNodeField(cur.appBio) || _normNodeField(cur.desc);
    const s = _normNodeField(cur.shareCaption);
    const n = _normNodeField(cur.salesNotes);
    if (b) appBio = b;
    if (s) shareCaption = s;
    if (n) salesNotes = n;
    _cloneSpecsList(cur.specsList).forEach(sp => specsMap.set(sp.key, { ...sp }));
    if (Array.isArray(cur.materialIds) && cur.materialIds.length) {
      matSet = new Set(cur.materialIds.filter(Boolean));
    }
  }

  return {
    icon: parent.icon || 'package',
    appBio,
    shareCaption,
    salesNotes,
    specsList: Array.from(specsMap.values()),
    materialIds: Array.from(matSet)
  };
}

let _modalDraftSpecs = [];

function renderModalSpecsEditor(containerId = 'nSpecsEditorWrap') {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  const rows = _modalDraftSpecs.map((sp, idx) => `
    <div class="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 space-y-1.5">
      <div class="flex items-center gap-1.5">
        <input type="text" value="${escAttr(sp.label)}" oninput="updateModalDraftSpecField(${idx}, 'label', this.value)"
          placeholder="اسم المواصفة (مثلاً: العزل)" class="flex-1 px-2 py-1.5 text-[11px] font-bold bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
        <button type="button" onclick="toggleModalDraftSpecShareable(${idx}, '${escAttr(containerId)}')" title="مشاركة في جدول المواصفات"
          class="px-2 py-1.5 rounded-lg text-[10px] font-bold border ${sp.shareable !== false ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 border-zinc-200 dark:border-zinc-700'}">
          ${sp.shareable !== false ? 'يشارك' : 'مخفي'}
        </button>
        <button type="button" onclick="removeModalDraftSpecRow(${idx}, '${escAttr(containerId)}')" class="p-1 text-zinc-400 hover:text-red-600">
          <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
      </div>
      <input type="text" value="${escAttr(sp.value)}" oninput="updateModalDraftSpecField(${idx}, 'value', this.value)"
        placeholder="القيمة / التفاصيل..." class="w-full px-2 py-1.5 text-[11px] bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
    </div>`).join('');

  wrap.innerHTML = `
    <div class="bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/80 rounded-2xl p-2.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-extrabold text-zinc-700 dark:text-zinc-200 flex items-center gap-1">
          <i data-lucide="table-properties" class="w-3.5 h-3.5 text-red-600"></i> جدول المواصفات الفنية (${_modalDraftSpecs.length})
        </span>
        <button type="button" onclick="addModalDraftSpecRow('${escAttr(containerId)}')" class="px-2 py-1 rounded-lg bg-red-600 text-white text-[10px] font-extrabold">+ إضافة مواصفة</button>
      </div>
      ${rows ? `<div class="space-y-1.5 max-h-44 overflow-y-auto">${rows}</div>` : '<div class="text-[11px] text-zinc-400 text-center py-1.5">لا توجد مواصفات مسجلة — اضغط + إضافة مواصفة</div>'}
    </div>`;
  renderLucide(wrap);
}

function addModalDraftSpecRow(containerId = 'nSpecsEditorWrap') {
  _modalDraftSpecs.push({ key: uid('sp'), label: '', value: '', shareable: true });
  renderModalSpecsEditor(containerId);
}

function updateModalDraftSpecField(idx, field, val) {
  if (!_modalDraftSpecs[idx]) return;
  _modalDraftSpecs[idx][field] = String(val || '');
}

function toggleModalDraftSpecShareable(idx, containerId = 'nSpecsEditorWrap') {
  if (!_modalDraftSpecs[idx]) return;
  _modalDraftSpecs[idx].shareable = _modalDraftSpecs[idx].shareable === false;
  renderModalSpecsEditor(containerId);
}

function removeModalDraftSpecRow(idx, containerId = 'nSpecsEditorWrap') {
  _modalDraftSpecs.splice(idx, 1);
  renderModalSpecsEditor(containerId);
}

function collectCleanModalDraftSpecs() {
  return _modalDraftSpecs
    .map((sp, idx) => ({
      key: String(sp.key || `sp_${idx}`).trim() || uid('sp'),
      label: String(sp.label || '').trim(),
      value: String(sp.value || '').trim(),
      shareable: sp.shareable !== false
    }))
    .filter(sp => sp.label && sp.value);
}

function toggleSalesNotesVisibility(pid) {
  _salesNotesVisible = !_salesNotesVisible;
  if (_activeProductDetailId === pid) openProductDetail(pid);
}

/* ==================== CATALOG BROWSE GRID ==================== */
function renderProductsGrid() {
  const searchEl = document.getElementById('prodSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '');

  const bcEl = document.getElementById('prodBreadcrumb');
  const path = [];
  let cur = currentFolderId;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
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
        <button onclick="navigateFolder('${escAttr(n.id)}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} inline-flex items-center gap-1">
          ${renderIconHtml(n.icon || n.emoji, 'w-3.5 h-3.5', 'folder')}
          <span>${escHtml(n.name)}</span>
        </button>
      `).join('')}
    </div>
    ${currentFolderId ? `
      <div class="flex items-center gap-1.5 shrink-0">
        <button onclick="openProductSettingsModal('${escAttr(currentFolderId)}')" title="تعديل مواصفات وبيانات المجلد الحالي"
          class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 dark:hover:text-red-400 text-[11px] font-bold text-zinc-700 dark:text-zinc-200 transition">
          <i data-lucide="pencil" class="w-3 h-3"></i> تعديل المجلد
        </button>
      </div>` : ''}`;

  let items = q
    ? appData.nodes.filter(n => normalizeAr(`${n.name} ${n.appBio || ''} ${n.desc || ''} ${n.shareCaption || ''}`).includes(q))
    : appData.nodes.filter(n => n.parentId === currentFolderId);

  items.sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
    return (a.name || '').localeCompare(b.name || '', 'ar');
  });

  const grid = document.getElementById('productsGrid');
  if (!items.length) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2.5">
        <div class="flex justify-center"><i data-lucide="package-open" class="w-10 h-10 text-zinc-400"></i></div>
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
    const iconHtml = renderIconHtml(n.icon || n.emoji, 'w-7 h-7 text-red-600 dark:text-red-400', isFolder ? 'folder' : 'package');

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
          ` : `<div class="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center mb-2 shadow-inner">${iconHtml}</div>`}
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
  if (n) {
    n.starred = !n.starred;
    n.updatedAt = nowTrustedMs();
    saveData('nodes');
    renderProductsGrid();
  }
}

/* ==================== ADD / EDIT PRODUCT OR FOLDER (CREATION PREFILL + FULL SPECS) ==================== */
function openAddNodeModal() {
  const parentNode = currentFolderId ? appData.nodes.find(n => n.id === currentFolderId) : null;
  const tpl = getProductCreationTemplate(currentFolderId);
  const preSelectedMats = new Set(tpl.materialIds || []);
  _modalDraftSpecs = (tpl.specsList || []).map(sp => ({ ...sp }));

  const matCheckboxes = (appData.materialGroups || []).map(g => `
    <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
      <div class="font-bold text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">${renderIconHtml(g.icon || g.emoji, 'w-3.5 h-3.5', 'layers')} ${escHtml(g.name)}</div>
      ${(g.items || []).map(i => `
        <label class="flex items-center gap-2 text-[11px] cursor-pointer">
          <input type="checkbox" name="nMats" value="${escAttr(i.id)}" ${preSelectedMats.has(i.id) ? 'checked' : ''} class="rounded accent-red-600" />
          <span>${escHtml(i.name)}</span>
        </label>`).join('')}
    </div>`).join('');

  const nTypeSelect = renderCustomSelect({
    id: 'nType',
    value: parentNode ? 'product' : 'folder',
    title: 'نوع العنصر',
    options: [
      { value: 'folder', label: 'مجلد', sublabel: 'مجلد يحتوي منتجات أو مجلدات فرعية مع قالب مواصفات جاهز', icon: 'folder' },
      { value: 'product', label: 'منتج نهائي', sublabel: 'صفحة منتج مستقل جاهز للعرض والتسعير', icon: 'package' }
    ]
  });

  const nIconSelect = renderCustomSelect({
    id: 'nIcon',
    value: parentNode ? tpl.icon : 'umbrella',
    title: 'أيقونة العنصر',
    options: PRODUCT_ICON_OPTIONS
  });

  openModal(parentNode ? `إضافة داخل: ${parentNode.name}` : 'إضافة قسم / مجلد رئيسي جديد', `
    <div class="space-y-2.5 text-xs">
      <input id="nName" placeholder="الاسم (مثلاً: شمسية 6×6 أو لافيدا)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold" />
      <div class="grid grid-cols-2 gap-2">
        <div>${nTypeSelect}</div>
        <div>${nIconSelect}</div>
      </div>

      ${parentNode ? `
        <div class="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-xl p-2.5 text-[11px] text-emerald-800 dark:text-emerald-200 font-bold">
          تم تعبئة المواصفات والبيانات تلقائياً من «${escHtml(parentNode.name)}» — يمكنك تعديل أي خانة هنا، وتُحفظ بشكل مستقل تماماً مع هذا العنصر.
        </div>` : `
        <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 text-[11px] text-zinc-600 dark:text-zinc-300">
          البيانات التي تدخلها للمجلد ستُعبّأ تلقائياً في كل المنتجات والمجلدات الجديدة التي تُنشأ بداخله.
        </div>`}

      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-zinc-600 dark:text-zinc-300">1. بايو المنتج في التطبيق (داخلي)</label>
        <textarea id="nAppBio" rows="2" placeholder="شرح المنتج ومواصفاته الفنية داخل التطبيق..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(tpl.appBio || '')}</textarea>
      </div>
      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400">2. نص المشاركة للعميل عند إرسال الصور</label>
        <textarea id="nShareCaption" rows="2" placeholder="النص التسويقي النظيف الذي سيُرسل للعميل مع الصورة فقط..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(tpl.shareCaption || '')}</textarea>
      </div>
      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-amber-700 dark:text-amber-400">3. معلومات للسيلز فقط (تُخفى عن العميل)</label>
        <textarea id="nSalesNotes" rows="2" placeholder="تنبيهات التركيب والعيوب والأسرار البيعية..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(tpl.salesNotes || '')}</textarea>
      </div>

      <div id="nSpecsEditorWrap"></div>

      <div>
        <div class="font-bold mb-1">4. ربط ماتيريالز مرجعية للتسعير:</div>
        <div class="space-y-1.5 max-h-36 overflow-y-auto">${matCheckboxes}</div>
      </div>
      <button onclick="saveNewNode()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ في الكتالوج</button>
    </div>`);
  renderModalSpecsEditor('nSpecsEditorWrap');
}

function saveNewNode() {
  const name = document.getElementById('nName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const matIds = [...document.querySelectorAll('input[name="nMats"]:checked')].map(el => el.value);
  const appBio = trimOf('nAppBio');
  const shareCaption = trimOf('nShareCaption');
  const salesNotes = trimOf('nSalesNotes');
  const specsList = collectCleanModalDraftSpecs();
  const typeVal = valOf('nType', 'folder');
  const iconVal = valOf('nIcon', typeVal === 'folder' ? 'folder' : 'package');
  const stamp = nextHlcStamp();

  appData.nodes.push({
    id: uid('n'),
    parentId: currentFolderId,
    name,
    icon: iconVal,
    type: typeVal,
    starred: false,
    createdAt: stamp.hlcMs,
    updatedAt: stamp.hlcMs,
    createdAtUtc: stamp.utcIso,
    desc: appBio,
    appBio,
    shareCaption,
    salesNotes,
    specsList,
    materialIds: matIds,
    media: []
  });
  saveData('nodes'); closeModal(); renderProductsGrid(); showToast('تمت الإضافة بنجاح');
}

function deleteNode(id) {
  const target = getCatalogNodeById(id);
  confirmAction('حذف من الكتالوج', `هل أنت متأكد من حذف «${target ? target.name : 'هذا العنصر'}»؟`, async () => {
    const toDelete = getDescendantNodeIds(appData.nodes || [], id);
    for (const n of appData.nodes) {
      if (toDelete.has(n.id) && Array.isArray(n.media)) {
        for (const m of n.media) await deleteMediaBinaryFiles(m);
      }
    }
    toDelete.forEach(delId => {
      if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('node', delId);
    });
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

/* ==================== PRODUCT / FOLDER DETAIL VIEW (3 SECTIONS + SPEC TABLE + IMAGE EXPORT) ==================== */
function openProductDetail(id) {
  const p = appData.nodes.find(n => n.id === id);
  if (!p) return;
  _activeProductDetailId = id;

  const eff = resolveEffectiveProductData(id);
  document.getElementById('productsBrowseView').classList.add('hidden');
  const page = document.getElementById('productPageView');
  page.classList.remove('hidden');

  const sortedMedia = getSortedMedia(p);
  const heroInfo = getHeroMediaInfo(p);
  const heroItem = heroInfo.item;
  const heroIdx = heroInfo.sortedIndex;
  const linkedMats = (eff.materialIds || []).map(mid => getMaterialById(mid)).filter(Boolean);

  const matsHtml = linkedMats.length ? linkedMats.map(m => `
    <div class="bg-zinc-50 dark:bg-zinc-800/80 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-start justify-between gap-2">
      <div>
        <div class="font-bold text-xs text-zinc-900 dark:text-zinc-100">${escHtml(m.name)}</div>
        ${m.note ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">${escHtml(m.note)}</div>` : ''}
      </div>
      ${m.warranty && m.warranty !== '-' ? `<span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">ضمان ${escHtml(m.warranty)}</span>` : ''}
    </div>`).join('') : '<div class="text-zinc-400 text-xs py-1">لا توجد خامات مرتبطة للتسعير المخصص بعد</div>';

  const specsRowsHtml = eff.specsList.length ? eff.specsList.map((sp) => `
    <div class="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 flex items-center justify-between gap-2">
      <div class="min-w-0 flex-1">
        <div class="text-xs font-extrabold text-zinc-900 dark:text-white">${escHtml(sp.label)}</div>
        <div class="text-[11px] text-zinc-600 dark:text-zinc-300 mt-0.5">${escHtml(sp.value)}</div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" onclick="toggleProductSpecShareable('${escAttr(p.id)}', '${escAttr(sp.key)}')"
          title="تبديل الظهور في المشاركة والصورة"
          class="px-2 py-1 rounded-lg text-[10px] font-extrabold border flex items-center gap-1 transition ${sp.shareable ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900' : 'bg-zinc-200/70 dark:bg-zinc-700 text-zinc-500 border-zinc-300 dark:border-zinc-600'}">
          <i data-lucide="${sp.shareable ? 'eye' : 'eye-off'}" class="w-3 h-3"></i>
          <span>${sp.shareable ? 'يشارك' : 'مخفي'}</span>
        </button>
        <button type="button" onclick="openProductSpecEditModal('${escAttr(p.id)}', '${escAttr(sp.key)}')" title="تعديل" class="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600">
          <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
        </button>
        <button type="button" onclick="deleteProductSpec('${escAttr(p.id)}', '${escAttr(sp.key)}')" title="حذف المواصفة" class="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:text-red-600">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    </div>`).join('')
    : '<div class="text-xs text-zinc-400 py-2">لا توجد مواصفات مجدولة بعد — أضف مواصفة لعرضها ومشاركتها كجدول مصوّر.</div>';

  const mediaHtml = renderMediaGridHtml(p, 'node', p.id, `
    <button onclick="openMediaCaptureModal('node', '${escAttr(p.id)}')" class="col-span-3 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 text-zinc-400 hover:border-red-500">
      <i data-lucide="image-plus" class="w-6 h-6"></i>
      <span class="text-xs font-bold">اضغط لالتقاط صورة / تصوير فيديو / اختيار من المعرض</span>
    </button>`);

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  const heroFallbackIcon = `<div class="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/50 flex items-center justify-center">${renderIconHtml(p.icon || p.emoji, 'w-8 h-8 text-red-600 dark:text-red-400', p.type === 'folder' ? 'folder' : 'package')}</div>`;

  page.innerHTML = `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <button onclick="goBackOrFallback(() => { closeProductPage(); renderProductsGrid(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="openMediaCaptureModal('node', '${escAttr(p.id)}')" class="inline-flex items-center gap-1 bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="camera" class="w-3.5 h-3.5"></i> صور/فيديو
        </button>
        <button onclick="shareProductToClient('${escAttr(p.id)}', ${heroIdx >= 0 ? heroIdx : 0})" class="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة صورة
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div onclick="${heroItem && heroIdx >= 0 ? `openLightbox('${escAttr(p.id)}', ${heroIdx}, 'node')` : ''}" class="w-24 h-24 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${heroItem && heroIdx >= 0 ? 'cursor-pointer' : ''} relative">
        ${renderHeroThumbContent(heroItem, heroFallbackIcon)}
      </div>

      <div class="flex-1 min-w-0 pt-0.5">
        <div class="flex items-center gap-1.5">
          ${renderIconHtml(p.icon || p.emoji, 'w-5 h-5 text-red-600 dark:text-red-400 shrink-0', p.type === 'folder' ? 'folder' : 'package')}
          <h2 class="text-base font-extrabold font-display text-zinc-900 dark:text-white truncate">${escHtml(p.name)}</h2>
        </div>
        <div class="text-[10px] text-zinc-400 mt-0.5 truncate">${escHtml(getCatalogPathText(p.id))}</div>
        <div class="mt-2 flex items-center gap-1.5 flex-wrap">
          ${p.type === 'folder' ? `<button onclick="closeProductPage(); navigateFolder('${escAttr(p.id)}');" class="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 px-2.5 py-1 rounded-lg">فتح محتويات المجلد <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i></button>` : ''}
        </div>
      </div>

      <div class="flex flex-col gap-1.5 shrink-0">
        <button onclick="openProductSettingsModal('${escAttr(p.id)}')" title="تعديل البيانات والمواصفات"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="settings" class="w-4 h-4"></i>
        </button>
        <button onclick="jumpToProductPricing('${escAttr(p.id)}')" title="صفحة التسعير المخصص لهذا المنتج"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="calculator" class="w-4 h-4"></i>
        </button>
      </div>
    </div>

    <!-- Section 1: Internal App Bio & Section 2: Public Share Text -->
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 space-y-1.5">
        <span class="text-xs font-extrabold text-zinc-900 dark:text-white flex items-center gap-1.5">
          <i data-lucide="book-open" class="w-4 h-4 text-red-600"></i> بايو المنتج في التطبيق
        </span>
        <p class="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">${escHtml(eff.appBio || 'لم يُضف بايو بعد')}</p>
      </div>

      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-emerald-200/80 dark:border-emerald-900/60 space-y-1.5">
        <span class="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
          <i data-lucide="message-square-share" class="w-4 h-4 text-emerald-600"></i> النص المرافق لمشاركة الصورة
        </span>
        <p class="text-xs text-zinc-700 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">${escHtml(eff.shareCaption || 'سيُستخدم اسم المنتج والمواصفات المحددة للمشاركة فقط')}</p>
      </div>
    </div>

    <!-- Section 3: Confidential Sales-Only Notes (Blurred/Hidden by Default) -->
    <div class="bg-amber-50/70 dark:bg-amber-950/30 rounded-2xl p-3.5 border border-amber-200 dark:border-amber-900/70 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <i data-lucide="shield-alert" class="w-4 h-4 text-amber-600"></i>
          <span class="text-xs font-extrabold text-amber-900 dark:text-amber-200">معلومات للسيلز فقط (لا تظهر للعميل)</span>
        </div>
        <button type="button" onclick="toggleSalesNotesVisibility('${escAttr(p.id)}')"
          class="px-2.5 py-1 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-800 text-[11px] font-extrabold text-amber-900 dark:text-amber-200 inline-flex items-center gap-1">
          <i data-lucide="${_salesNotesVisible ? 'eye-off' : 'eye'}" class="w-3.5 h-3.5"></i>
          <span>${_salesNotesVisible ? 'إخفاء' : 'إظهار للسيلز'}</span>
        </button>
      </div>
      ${_salesNotesVisible
        ? `<div class="text-xs text-amber-950 dark:text-amber-100 leading-relaxed whitespace-pre-wrap bg-white/75 dark:bg-zinc-900/60 p-2.5 rounded-xl">${escHtml(eff.salesNotes || 'لا توجد ملاحظات داخلية للسيلز')}</div>`
        : `<div class="text-[11px] text-amber-800/80 dark:text-amber-300/80 font-bold">محتوى خاص بفريق المبيعات — محجوب لحماية البيانات أثناء جلوسك مع العميل</div>`}
    </div>

    <!-- Configurable Spec Table + Generate & Share PNG Table Image -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-xs font-extrabold font-display flex items-center gap-1.5">
          <i data-lucide="table-properties" class="w-4 h-4 text-red-600"></i>
          جدول المواصفات الفنية (${eff.specsList.length})
        </span>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="openProductSpecEditModal('${escAttr(p.id)}')" class="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-bold hover:text-red-600">+ مواصفة</button>
          <button type="button" onclick="openShareSpecTableModal('${escAttr(p.id)}')" class="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-sm">
            <i data-lucide="image" class="w-3.5 h-3.5"></i> إرسال جدول المواصفات كصورة
          </button>
        </div>
      </div>
      <div class="space-y-1.5">${specsRowsHtml}</div>
    </div>

    <!-- Linked Materials strictly for Custom Pricing calculation -->
    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-xs sm:text-sm font-display">
        <span class="flex items-center gap-1.5">
          <i data-lucide="layers" class="w-4 h-4 text-red-600"></i>
          خامات مرجعية للتسعير المخصص (${linkedMats.length})
        </span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-3 pb-3 pt-1 space-y-1.5 border-t border-zinc-100 dark:border-zinc-800">
        ${matsHtml}
      </div>
    </details>

    <div class="space-y-2">
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-extrabold font-display text-zinc-700 dark:text-zinc-300">المعرض والصور (${sortedMedia.length})</span>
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
        <input id="prodProjSearch" oninput="renderProductLinkedProjects('${escAttr(p.id)}')" placeholder="ابحث باسم مشروع أو مكان..."
          class="w-full pr-8 pl-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>
      <div id="prodLinkedProjectsGrid" class="grid grid-cols-2 gap-2"></div>
    </div>
  `;
  renderProductLinkedProjects(p.id);
  renderLucide(page);
  hydrateAllVisibleThumbs(page);
}

/* ==================== SPEC TABLE MANAGEMENT & SPEC IMAGE GENERATOR ==================== */
function toggleProductSpecShareable(pid, specKey) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  p.specsList = Array.isArray(p.specsList) ? p.specsList : [];
  let own = p.specsList.find(s => String(s.key || s.label) === String(specKey));
  if (!own) {
    const eff = resolveEffectiveProductData(pid);
    const inherited = eff ? eff.specsList.find(s => String(s.key) === String(specKey)) : null;
    if (!inherited) return;
    own = { key: inherited.key, label: inherited.label, value: inherited.value, shareable: !inherited.shareable };
    p.specsList.push(own);
  } else {
    own.shareable = own.shareable === false ? true : false;
  }
  p.updatedAt = nowTrustedMs();
  saveData('nodes');
  openProductDetail(pid);
  showToast(own.shareable ? 'تم تحديد المواصفة للظهور في المشاركة' : 'تم إخفاء المواصفة من المشاركة');
}

function openProductSpecEditModal(pid, specKey = '') {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const eff = resolveEffectiveProductData(pid);
  const existing = specKey && eff ? eff.specsList.find(s => String(s.key) === String(specKey)) : null;
  openModal(existing ? `تعديل / تخصيص مواصفة: ${existing.label}` : `إضافة مواصفة جديدة لـ: ${p.name}`, `
    <div class="space-y-3 text-xs">
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">اسم المواصفة *</label>
        <input id="psLabel" value="${escAttr(existing ? existing.label : '')}" placeholder="مثلاً: تحمل الحرارة / العزل / سمك القطاع" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">القيمة / التفاصيل *</label>
        <input id="psValue" value="${escAttr(existing ? existing.value : '')}" placeholder="مثلاً: عزل UV 95% ودرجة حرارة حتى 70°م" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <label class="flex items-center gap-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 cursor-pointer font-bold">
        <input id="psShareable" type="checkbox" ${(existing ? existing.shareable !== false : true) ? 'checked' : ''} class="rounded accent-red-600" />
        <span>إظهار هذه المواصفة عند المشاركة وفي صورة جدول المواصفات</span>
      </label>
      <button type="button" onclick="saveProductSpec('${escAttr(p.id)}', '${escAttr(specKey)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-extrabold">حفظ المواصفة</button>
    </div>`);
}

function saveProductSpec(pid, origKey = '') {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const label = trimOf('psLabel');
  const value = trimOf('psValue');
  if (!label || !value) return showToast('أدخل اسم المواصفة وقيمتها');
  const chk = document.getElementById('psShareable');
  const shareable = !!(chk && chk.checked);
  p.specsList = Array.isArray(p.specsList) ? p.specsList : [];

  const targetKey = origKey || uid('sp');
  const idx = p.specsList.findIndex(s => String(s.key || s.label) === String(targetKey));
  if (idx !== -1) {
    p.specsList[idx] = { key: targetKey, label, value, shareable };
  } else {
    p.specsList.push({ key: targetKey, label, value, shareable });
  }
  p.updatedAt = nowTrustedMs();
  saveData('nodes');
  closeModal();
  openProductDetail(pid);
  showToast('تم حفظ المواصفة');
}

function deleteProductSpec(pid, specKey) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p || !Array.isArray(p.specsList)) return;
  p.specsList = p.specsList.filter(s => String(s.key || s.label) !== String(specKey));
  p.updatedAt = nowTrustedMs();
  saveData('nodes');
  openProductDetail(pid);
  showToast('تم حذف المواصفة المخصصة');
}

function _wrapCanvasLines(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = line + ' ' + words[i];
    if (ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = words[i];
    } else {
      line = test;
    }
  }
  lines.push(line);
  return lines;
}

async function generateSpecSheetPngBlob(pid) {
  const eff = resolveEffectiveProductData(pid);
  if (!eff) return null;
  const publicSpecs = eff.specsList.filter(s => s && s.label && s.value && s.shareable !== false);
  const width = 1080;
  const pad = 54;
  const colSplit = 360;

  const probe = document.createElement('canvas').getContext('2d');
  probe.font = 'bold 26px sans-serif';
  const preparedRows = publicSpecs.map(sp => {
    const lblLines = _wrapCanvasLines(probe, sp.label, colSplit - 44);
    const valLines = _wrapCanvasLines(probe, sp.value, (width - pad * 2) - colSplit - 44);
    const lines = Math.max(lblLines.length, valLines.length);
    return { lblLines, valLines, rowH: Math.max(66, lines * 36 + 26) };
  });

  probe.font = '24px sans-serif';
  const captionLines = eff.shareCaption ? _wrapCanvasLines(probe, eff.shareCaption, width - pad * 2 - 40).slice(0, 4) : [];
  const capH = captionLines.length ? captionLines.length * 34 + 36 : 0;
  const headerH = 190;
  const tblHeadH = 62;
  const rowsH = preparedRows.reduce((acc, r) => acc + r.rowH, 0) || 88;
  const footerH = 74;
  const height = headerH + capH + tblHeadH + rowsH + footerH + 36;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.direction = 'rtl';

  // Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Header Brand Band
  ctx.fillStyle = '#18181b';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, headerH - 8, width, 8);

  // Try load logo safely
  try {
    const logoImg = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = 'assets/logo.png';
    });
    const ratio = logoImg.width / Math.max(1, logoImg.height);
    const lh = 72;
    const lw = lh * ratio;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(pad, 36, lw + 20, lh + 14);
    ctx.drawImage(logoImg, pad + 10, 43, lw, lh);
  } catch (e) { handleAppError('specCanvasLogo', e); }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('ELFAROUK EGYPT — المواصفات الفنية المعتمدة', width - pad, 62);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(String(eff.node.name || ''), width - pad, 122);

  let curY = headerH + 22;
  if (captionLines.length) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#e4e4e7';
    ctx.lineWidth = 2;
    ctx.fillRect(pad, curY, width - pad * 2, capH);
    ctx.strokeRect(pad, curY, width - pad * 2, capH);
    ctx.fillStyle = '#27272a';
    ctx.font = '24px sans-serif';
    captionLines.forEach((ln, idx) => {
      ctx.fillText(ln, width - pad - 20, curY + 38 + idx * 34);
    });
    curY += capH + 18;
  }

  // Table Header
  const tblX = pad;
  const tblW = width - pad * 2;
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(tblX, curY, tblW, tblHeadH);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 25px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('المواصفة الفنية', width - pad - 22, curY + 40);
  ctx.fillText('البيان / القيمة المعتمدة', width - pad - colSplit - 22, curY + 40);
  curY += tblHeadH;

  if (!preparedRows.length) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(tblX, curY, tblW, 88);
    ctx.fillStyle = '#71717a';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('لا توجد مواصفات محددة للمشاركة حالياً', width / 2, curY + 52);
    curY += 88;
  } else {
    preparedRows.forEach((r, idx) => {
      ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f4f4f5';
      ctx.fillRect(tblX, curY, tblW, r.rowH);
      ctx.strokeStyle = '#e4e4e7';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tblX, curY, tblW, r.rowH);

      // Vertical divider between Label & Value columns (RTL: from right edge minus colSplit)
      const divX = width - pad - colSplit;
      ctx.beginPath();
      ctx.moveTo(divX, curY);
      ctx.lineTo(divX, curY + r.rowH);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#18181b';
      ctx.font = 'bold 24px sans-serif';
      r.lblLines.forEach((ln, li) => {
        ctx.fillText(ln, width - pad - 22, curY + 42 + li * 34);
      });
      ctx.fillStyle = '#3f3f46';
      ctx.font = '24px sans-serif';
      r.valLines.forEach((ln, li) => {
        ctx.fillText(ln, divX - 22, curY + 42 + li * 34);
      });
      curY += r.rowH;
    });
  }

  // Footer
  ctx.fillStyle = '#71717a';
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('الفاروق إيجيبت للتند والشماسي والبرجولات — TENTS • TEND • UMBRELLAS', width / 2, height - 28);

  const blob = await new Promise((res) => canvas.toBlob(b => res(b), 'image/png'));
  return { blob, eff, shareText: buildClientShareText(eff.node) };
}

let _generatedSpecBlob = null;
async function openShareSpecTableModal(pid) {
  showMediaProgress(45, 'جاري توليد صورة جدول المواصفات...');
  try {
    const out = await generateSpecSheetPngBlob(pid);
    hideMediaProgress();
    if (!out || !out.blob) return showToast('تعذر توليد صورة الجدول');
    _generatedSpecBlob = out.blob;
    const previewUrl = URL.createObjectURL(out.blob);
    openModal(`صورة جدول مواصفات: ${out.eff.node.name}`, `
      <div class="space-y-3 text-xs">
        <div class="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 max-h-[54vh] overflow-y-auto">
          <img src="${escAttr(previewUrl)}" class="w-full h-auto object-contain" />
        </div>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="shareGeneratedSpecSheetImage('${escAttr(pid)}')" class="bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-extrabold flex items-center justify-center gap-1.5">
            <i data-lucide="share-2" class="w-4 h-4"></i> إرسال للعميل
          </button>
          <button type="button" onclick="saveGeneratedSpecSheetToProduct('${escAttr(pid)}')" class="bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-1.5">
            <i data-lucide="download" class="w-4 h-4"></i> حفظ بالمنتج
          </button>
        </div>
      </div>`);
  } catch (e) {
    hideMediaProgress();
    handleAppError('openShareSpecTableModal', e, { notifyUser: true });
  }
}

async function shareGeneratedSpecSheetImage(pid) {
  const p = getCatalogNodeById(pid);
  const blob = _generatedSpecBlob;
  if (!p || !blob) return;
  const key = uid('specimg');
  try {
    const saved = await saveMediaBinary(key, blob, 'png', 'media');
    const item = { kind: 'image', name: `${p.name}_specs.png`, filePath: saved.filePath, blobKey: saved.blobKey, mimeType: 'image/png', size: saved.size };
    await shareTextAndMedia(`مواصفات ${p.name}`, buildClientShareText(p), item);
  } catch (e) {
    handleAppError('shareGeneratedSpecSheetImage', e, { notifyUser: true });
  }
}

async function saveGeneratedSpecSheetToProduct(pid) {
  const p = getCatalogNodeById(pid);
  const blob = _generatedSpecBlob;
  if (!p || !blob) return;
  try {
    const key = uid('specimg');
    const saved = await saveMediaBinary(key, blob, 'png', 'media');
    const thumbBlob = await compressImageBlob(blob, 360, 0.78);
    const thumbSaved = await saveMediaBinary(`${key}_thumb`, thumbBlob, 'jpg', 'media/thumbs');
    const stamp = nextHlcStamp();
    p.media = p.media || [];
    p.media.push({
      id: uid('mimg'),
      kind: 'image',
      name: `جدول_مواصفات_${p.name}.png`,
      filePath: saved.filePath,
      thumbPath: thumbSaved.filePath,
      blobKey: saved.blobKey,
      thumbBlobKey: thumbSaved.blobKey,
      size: saved.size,
      mimeType: 'image/png',
      starred: false,
      verified: true,
      createdAt: stamp.hlcMs
    });
    p.updatedAt = stamp.hlcMs;
    saveData('nodes');
    closeModal();
    openProductDetail(pid);
    showToast('تم حفظ صورة جدول المواصفات في صور المنتج');
  } catch (e) {
    handleAppError('saveGeneratedSpecSheetToProduct', e, { notifyUser: true });
  }
}

/* ==================== LINKED PORTFOLIO & PRODUCT SETTINGS ==================== */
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
  w.updatedAt = nowTrustedMs();
  saveData('portfolio'); closeModal(); renderProductLinkedProjects(productId); showToast('تم ربط المشروع بالمنتج');
}

function openProductSettingsModal(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const eff = resolveEffectiveProductData(pid);
  _modalDraftSpecs = (eff && Array.isArray(eff.specsList) ? eff.specsList : []).map(sp => ({ ...sp }));
  const blocked = getDescendantNodeIds(appData.nodes || [], pid);
  const folderOpts = [
    { value: '', label: 'القسم الرئيسي (الجذر)', icon: 'home' },
    ...(appData.nodes || [])
      .filter(n => n.type === 'folder' && !blocked.has(n.id))
      .map(f => ({
        value: f.id,
        label: f.name,
        sublabel: typeof getCatalogPathText === 'function' ? getCatalogPathText(f.id) : '',
        icon: f.icon || f.emoji || 'folder'
      }))
  ];
  const epParentSelect = renderCustomSelect({
    id: 'epParentId',
    value: p.parentId || '',
    title: 'نقل إلى مجلد آخر (يحتفظ العنصر ببياناته)',
    searchable: folderOpts.length > 6,
    options: folderOpts
  });
  const epTypeSelect = renderCustomSelect({
    id: 'epType',
    value: p.type === 'folder' ? 'folder' : 'product',
    title: 'نوع العنصر',
    options: [
      { value: 'folder', label: 'مجلد', sublabel: 'يحتوي عناصر فرعية ويُعبئ بياناتها عند الإنشاء', icon: 'folder' },
      { value: 'product', label: 'منتج نهائي', sublabel: 'صفحة منتج مباشر', icon: 'package' }
    ]
  });
  const epIconSelect = renderCustomSelect({
    id: 'epIcon',
    value: resolveIconName(p.icon || p.emoji, p.type === 'folder' ? 'folder' : 'package'),
    title: 'الأيقونة',
    options: PRODUCT_ICON_OPTIONS
  });

  openModal(`تعديل ${p.type === 'folder' ? 'المجلد' : 'المنتج'}: ${p.name}`, `
    <div class="space-y-2.5 text-xs">
      <input id="epName" value="${escAttr(p.name)}" placeholder="الاسم" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      <div class="grid grid-cols-3 gap-2">
        <div><label class="block text-[10px] font-bold text-zinc-500 mb-1">النوع</label>${epTypeSelect}</div>
        <div><label class="block text-[10px] font-bold text-zinc-500 mb-1">الأيقونة</label>${epIconSelect}</div>
        <div><label class="block text-[10px] font-bold text-zinc-500 mb-1">المجلد الأب</label>${epParentSelect}</div>
      </div>

      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-zinc-600 dark:text-zinc-300">1. بايو المنتج في التطبيق</label>
        <textarea id="epAppBio" rows="2" placeholder="شرح المنتج ومواصفاته الفنية..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(p.appBio || p.desc || '')}</textarea>
      </div>

      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-emerald-700 dark:text-emerald-400">2. نص المشاركة للعميل عند إرسال الصور</label>
        <textarea id="epShareCaption" rows="2" placeholder="النص التسويقي النظيف للعميل..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(p.shareCaption || '')}</textarea>
      </div>

      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-amber-700 dark:text-amber-400">3. معلومات السيلز فقط (سرية)</label>
        <textarea id="epSalesNotes" rows="2" placeholder="ملاحظات السيلز والتركيب..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(p.salesNotes || '')}</textarea>
      </div>

      <div id="epSpecsEditorWrap"></div>

      <button onclick="saveProductEdits('${escAttr(p.id)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="openEditProductMaterials('${escAttr(p.id)}')" class="w-full bg-zinc-900 dark:bg-zinc-800 text-white py-2.5 rounded-xl font-bold">تعديل الماتيريالز المرجعية للتسعير (${(p.materialIds || []).length})</button>
      <button onclick="deleteNode('${escAttr(p.id)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف من الكتالوج</button>
    </div>`);
  renderModalSpecsEditor('epSpecsEditorWrap');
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
  const appBio = trimOf('epAppBio');
  const shareCaption = trimOf('epShareCaption');
  const salesNotes = trimOf('epSalesNotes');

  p.name = name;
  p.type = valOf('epType', p.type);
  p.icon = valOf('epIcon', p.type === 'folder' ? 'folder' : 'package');
  p.parentId = newParent;
  p.appBio = appBio;
  p.desc = appBio;
  p.shareCaption = shareCaption;
  p.salesNotes = salesNotes;
  p.specsList = collectCleanModalDraftSpecs();
  delete p.overrideBio;
  delete p.overrideShare;
  delete p.overrideSales;
  delete p.overrideMaterials;
  delete p.overrideSpecs;
  p.updatedAt = nowTrustedMs();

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
  const eff = resolveEffectiveProductData(pid);
  const selected = new Set(eff ? eff.materialIds : (p.materialIds || []));
  openModal(`ربط ماتيريالز التسعير لـ: ${p.name}`, `
    <div class="space-y-2.5 text-xs">
      <div class="space-y-2 max-h-72 overflow-y-auto">
        ${(appData.materialGroups || []).map(g => `
          <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
            <div class="font-bold text-red-600 dark:text-red-400 flex items-center gap-1">${renderIconHtml(g.icon || g.emoji, 'w-3.5 h-3.5', 'layers')} ${escHtml(g.name)}</div>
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
  p.updatedAt = nowTrustedMs();
  saveData('nodes'); closeModal(); openProductDetail(pid); showToast('تم تحديث الماتيريالز المرجعية');
}
