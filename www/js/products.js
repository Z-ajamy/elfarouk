// Elfarouk Egypt — Products Catalog Module
let currentFolderId = null;

/* ==================== TAB 1: PRODUCTS DRILL-DOWN TILES ==================== */
function getMaterialById(matId) {
  for (const g of appData.materialGroups) {
    const found = g.items.find(i => i.id === matId);
    if (found) return { ...found, groupName: g.name };
  }
  return null;
}

function renderProductsGrid() {
  const q = (document.getElementById('prodSearch').value || '').trim().toLowerCase();

  // Breadcrumb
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
    <button onclick="navigateFolder(null)" class="font-bold ${!currentFolderId ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'} flex items-center gap-1">
      <i data-lucide="home" class="w-3.5 h-3.5"></i> الرئيسية
    </button>
    ${path.map((n, idx) => `
      <span class="text-zinc-400">/</span>
      <button onclick="navigateFolder('${n.id}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'}">${n.emoji || ''} ${n.name}</button>
    `).join('')}`;

  // Filter items in current folder (or global if searching)
  let items = q
    ? appData.nodes.filter(n => (n.name + ' ' + (n.desc || '')).toLowerCase().includes(q))
    : appData.nodes.filter(n => n.parentId === currentFolderId);

  // Sort: Starred first, then Newest first (fallback Alphabetical)
  items.sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
    return a.name.localeCompare(b.name, 'ar');
  });

  const grid = document.getElementById('productsGrid');
  if (!items.length) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="text-3xl">📦</div>
        <div class="text-xs font-bold text-zinc-500">هذا المجلد فارغ حالياً</div>
        <button onclick="openAddNodeModal()" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة منتج أو مجلد هنا</button>
      </div>`;
    lucide.createIcons();
    return;
  }

  grid.innerHTML = items.map(n => {
    const subCount = appData.nodes.filter(k => k.parentId === n.id).length;
    const isFolder = n.type === 'folder';
    return `
      <div class="relative bg-white dark:bg-zinc-900 border ${n.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[138px]">
        <!-- Top actions: Star & Delete -->
        <div class="w-full flex items-center justify-between">
          <button onclick="event.stopPropagation(); toggleStar('${n.id}')" title="تثبيت في الأعلى" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <i data-lucide="star" class="w-4 h-4 ${n.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
          </button>
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${isFolder ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300' : 'bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400'}">
            ${isFolder ? (subCount ? `${subCount} فرع` : 'مجلد') : 'منتج'}
          </span>
        </div>

        <!-- Clickable Center -->
        <div onclick="${isFolder ? `navigateFolder('${n.id}')` : `openProductDetail('${n.id}')`}" class="flex-1 flex flex-col items-center justify-center py-2 cursor-pointer w-full">
          <div class="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center text-2xl mb-2 shadow-inner">${n.emoji || (isFolder ? '📁' : '📦')}</div>
          <div class="text-xs font-extrabold leading-snug line-clamp-2">${n.name}</div>
        </div>

        <!-- Bottom subtle action -->
        <div class="w-full flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          <button onclick="${isFolder ? `openProductDetail('${n.id}')` : `openProductDetail('${n.id}')`}" class="text-zinc-500 hover:text-red-600 font-semibold">التفاصيل</button>
          <button onclick="event.stopPropagation(); deleteNode('${n.id}')" class="text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

function navigateFolder(id) {
  currentFolderId = id;
  document.getElementById('prodSearch').value = '';
  renderProductsGrid();
}

function toggleStar(id) {
  const n = appData.nodes.find(x => x.id === id);
  if (n) { n.starred = !n.starred; saveData(); renderProductsGrid(); }
}

function openAddNodeModal() {
  const parentNode = currentFolderId ? appData.nodes.find(n => n.id === currentFolderId) : null;
  document.getElementById('modalTitle').textContent = parentNode ? `إضافة داخل: ${parentNode.name}` : 'إضافة قسم رئيسي جديد';

  const matCheckboxes = appData.materialGroups.map(g => `
    <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
      <div class="font-bold text-[11px] text-red-600 dark:text-red-400">${g.emoji} ${g.name}</div>
      ${g.items.map(i => `
        <label class="flex items-center gap-2 text-[11px] cursor-pointer">
          <input type="checkbox" name="nMats" value="${i.id}" class="rounded accent-red-600" />
          <span>${i.name}</span>
        </label>`).join('')}
    </div>`).join('');

  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="nEmoji" value="⛱️" placeholder="إيموجي" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
        <input id="nName" placeholder="الاسم (مثلاً: شمسية 6×6)" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
      </div>
      <select id="nType" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg">
        <option value="folder">مجلد (يحتوي أنواع أخرى بداخله)</option>
        <option value="product">منتج نهائي</option>
      </select>
      <textarea id="nDesc" rows="2" placeholder="الوصف والشرح (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg"></textarea>
      <div>
        <div class="font-bold mb-1">ربط بالماتيريالز (اختياري — مفتاح مرجعي):</div>
        <div class="space-y-1.5 max-h-40 overflow-y-auto">${matCheckboxes}</div>
      </div>
      <button onclick="saveNewNode()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveNewNode() {
  const name = document.getElementById('nName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const matIds = [...document.querySelectorAll('input[name="nMats"]:checked')].map(el => el.value);
  appData.nodes.push({
    id: 'n_' + Date.now(),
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
  saveData(); closeModal(); renderProductsGrid(); showToast('تمت الإضافة');
}

function deleteNode(id) {
  const target = appData.nodes.find(n => n.id === id);
  confirmAction('حذف من الكتالوج', `هل أنت متأكد من حذف «${target ? target.name : 'هذا العنصر'}»؟`, () => {
  const toDelete = new Set([id]);
  let added = true;
  while (added) {
    added = false;
    appData.nodes.forEach(n => {
      if (toDelete.has(n.parentId) && !toDelete.has(n.id)) { toDelete.add(n.id); added = true; }
    });
  }
  appData.nodes = appData.nodes.filter(n => !toDelete.has(n.id));
  saveData(); closeProductPage(); renderProductsGrid(); showToast('تم الحذف');
  });
}



function getSortedMedia(p) {
  return (p.media || []).map((m, idx) => ({ ...m, _origIdx: idx }))
    .sort((a, b) => (!!b.starred - !!a.starred));
}

function toggleMediaStar(pid, origIdx) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p || !p.media || !p.media[origIdx]) return;
  p.media[origIdx].starred = !p.media[origIdx].starred;
  saveData();
  openProductDetail(pid);
  showToast(p.media[origIdx].starred ? 'تم تثبيت الصورة في الأعلى' : 'تم إلغاء التثبيت');
}

function closeProductPage() {
  document.getElementById('productPageView').classList.add('hidden');
  document.getElementById('productsBrowseView').classList.remove('hidden');
}

function openProductDetail(id) {
  const p = appData.nodes.find(n => n.id === id);
  if (!p) return;

  document.getElementById('productsBrowseView').classList.add('hidden');
  const page = document.getElementById('productPageView');
  page.classList.remove('hidden');

  const sortedMedia = getSortedMedia(p);
  const heroItem = sortedMedia.find(m => m.kind === 'image') || null;
  const linkedMats = (p.materialIds || []).map(mid => getMaterialById(mid)).filter(Boolean);

  const matsHtml = linkedMats.length ? linkedMats.map(m => `
    <div class="bg-zinc-50 dark:bg-zinc-800/80 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-start justify-between gap-2">
      <div>
        <div class="font-bold text-xs text-zinc-900 dark:text-zinc-100">${m.name}</div>
        ${m.note ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">${m.note}</div>` : ''}
      </div>
      ${m.warranty && m.warranty !== '-' ? `<span class="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900">ضمان ${m.warranty}</span>` : ''}
    </div>`).join('') : '<div class="text-zinc-400 text-xs py-1">لا توجد خامات مرتبطة بعد</div>';

  // 3-Column Photo/Video Grid matching the sketch
  const mediaHtml = sortedMedia.map((m, sortedPos) => `
    <div onclick="openLightbox('${p.id}', ${sortedPos})" class="relative aspect-square rounded-xl overflow-hidden border ${m.starred ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-zinc-200 dark:border-zinc-700'} bg-black cursor-pointer group">
      ${m.kind === 'video'
        ? `<div class="w-full h-full flex flex-col items-center justify-center bg-zinc-900 text-white gap-1"><i data-lucide="play-circle" class="w-9 h-9 text-red-500"></i><span class="text-[10px] text-zinc-300 px-1 truncate max-w-full">فيديو</span></div>`
        : `<img src="${m.thumbUrl || m.dataUrl}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" />`}
      <button onclick="event.stopPropagation(); toggleMediaStar('${p.id}', ${m._origIdx})" title="تثبيت في الأعلى"
        class="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 hover:bg-black/85">
        <i data-lucide="star" class="w-3 h-3 ${m.starred ? 'fill-amber-400 text-amber-400' : 'text-white/80'}"></i>
      </button>
    </div>`).join('');

  page.innerHTML = `
    <!-- Back + Share Row -->
    <div class="flex items-center justify-between">
      <button onclick="closeProductPage()" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        <label class="inline-flex items-center gap-1 bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer">
          <i data-lucide="image-plus" class="w-3.5 h-3.5"></i> صور/فيديو
          <input type="file" accept="image/*,video/*" multiple onchange="attachProductMedia('${p.id}', event)" class="hidden" />
        </label>
        <button onclick="shareProductToClient('${p.id}', 0)" class="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold">
          <i data-lucide="share-2" class="w-3.5 h-3.5"></i> مشاركة
        </button>
      </div>
    </div>

    <!-- Sketch Top Header: [Photo/Emoji Right] + [Title & Desc Center] + [Gear Left] -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <!-- Square Image / Emoji Box -->
      <div onclick="${heroItem ? `openLightbox('${p.id}', 0)` : ''}" class="w-20 h-20 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 flex items-center justify-center overflow-hidden shrink-0 ${heroItem ? 'cursor-pointer' : ''}">
        ${heroItem
          ? `<img src="${heroItem.thumbUrl || heroItem.dataUrl}" class="w-full h-full object-cover" />`
          : `<span class="text-4xl">${p.emoji || '📦'}</span>`}
      </div>

      <!-- Title & Description -->
      <div class="flex-1 min-w-0 pt-0.5">
        <div class="flex items-center gap-1.5">
          <span class="text-lg leading-none">${p.emoji || ''}</span>
          <h2 class="text-base font-extrabold font-display text-zinc-900 dark:text-white truncate">${p.name}</h2>
        </div>
        <p class="text-xs text-zinc-600 dark:text-zinc-300 mt-1 leading-relaxed">${p.desc || 'لا يوجد وصف'}</p>
      </div>

      <!-- Product Settings Gear + Discreet Pricing Jump -->
      <div class="flex flex-col gap-1.5 shrink-0">
        <button onclick="openProductSettingsModal('${p.id}')" title="إعدادات المنتج"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="settings" class="w-4 h-4"></i>
        </button>
        <button onclick="jumpToProductPricing('${p.id}')" title="صفحة التسعير المخصص لهذا المنتج"
          class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600">
          <i data-lucide="calculator" class="w-4 h-4"></i>
        </button>
      </div>
    </div>

    <!-- Collapsible Materials Accordion (خامات v) -->
    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden group">
      <summary class="px-4 py-3 flex items-center justify-between cursor-pointer select-none font-bold text-sm font-display">
        <span>خامات (${linkedMats.length})</span>
        <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-500 transition-transform group-open:rotate-180"></i>
      </summary>
      <div class="px-3 pb-3 pt-1 space-y-1.5 border-t border-zinc-100 dark:border-zinc-800">
        ${matsHtml}
      </div>
    </details>

    <!-- Section A: General / Unattributed Media ("عام") -->
    <div class="space-y-2">
      <div class="flex items-center justify-between px-1">
        <span class="text-xs font-extrabold font-display text-zinc-700 dark:text-zinc-300">عام (${sortedMedia.length})</span>
      </div>
      <div class="grid grid-cols-3 gap-2">
        ${mediaHtml || `
          <label class="col-span-3 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 flex flex-col items-center justify-center gap-1.5 cursor-pointer text-zinc-400 hover:border-red-500">
            <i data-lucide="image-plus" class="w-6 h-6"></i>
            <span class="text-xs font-bold">اضغط لإضافة صور أو فيديوهات عامة</span>
            <input type="file" accept="image/*,video/*" multiple onchange="attachProductMedia('${p.id}', event)" class="hidden" />
          </label>`}
      </div>
    </div>

    <!-- Section B: Linked Executed Projects Folders (Searchable right inside Product Page, ZERO prices) -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-extrabold font-display flex items-center gap-1.5">
          <i data-lucide="folder-kanban" class="w-4 h-4 text-red-600"></i>
          مشاريع منفذة من «${p.name}»
        </span>
        <button onclick="openLinkPortfolioToProductModal('${p.id}')" class="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline">+ ربط مشروع</button>
      </div>
      <div class="relative">
        <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-2.5"></i>
        <input id="prodProjSearch" oninput="renderProductLinkedProjects('${p.id}')" placeholder="ابحث باسم مشروع أو مكان (مثلاً: روف 9، الشامي، زايد...)"
          class="w-full pr-8 pl-3 py-2 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>
      <div id="prodLinkedProjectsGrid" class="grid grid-cols-2 gap-2"></div>
    </div>
  `;
  renderProductLinkedProjects(p.id);
  lucide.createIcons();
}

function renderProductLinkedProjects(productId) {
  const el = document.getElementById('prodLinkedProjectsGrid');
  if (!el) return;
  const q = normalizeAr(document.getElementById('prodProjSearch') ? document.getElementById('prodProjSearch').value : '');
  const linked = appData.portfolio
    .filter(w => w.productId === productId)
    .filter(w => !q || normalizeAr(`${w.title} ${w.client} ${w.area} ${w.address}`).includes(q))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  if (!linked.length) {
    el.innerHTML = '<div class="col-span-2 text-center py-5 text-[11px] text-zinc-400">لا توجد مشاريع منفذة مرتبطة بهذا المنتج مطابقة للبحث</div>';
    return;
  }

  el.innerHTML = linked.map(w => {
    const media = w.media || [];
    const hero = media.length ? (getSortedMedia(w).find(m => m.kind === 'image') || null) : null;
    return `
      <div onclick="openPortfolioFromAnywhere('${w.id}')" class="tile-card bg-zinc-50 dark:bg-zinc-800/70 rounded-xl p-2.5 border border-zinc-200 dark:border-zinc-700 hover:border-red-500 cursor-pointer flex flex-col gap-1.5">
        <div class="h-20 w-full rounded-lg overflow-hidden bg-zinc-200 dark:bg-zinc-900 flex items-center justify-center">
          ${hero ? `<img src="${hero.thumbUrl || hero.dataUrl}" class="w-full h-full object-cover" />` : `<i data-lucide="folder-open" class="w-6 h-6 text-red-600"></i>`}
        </div>
        <div class="text-xs font-extrabold truncate">${w.client || w.title}</div>
        <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">${w.area} • ${media.length} ملف</div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

function openPortfolioFromAnywhere(wid) {
  openTab('portfolio');
  openPortfolioDetail(wid);
}

function openLinkPortfolioToProductModal(productId) {
  const p = appData.nodes.find(n => n.id === productId);
  const unlinked = appData.portfolio.filter(w => w.productId !== productId);
  document.getElementById('modalTitle').textContent = `ربط مشروع منفذ بـ: ${p ? p.name : ''}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2 text-xs">
      ${unlinked.length ? unlinked.map(w => `
        <button onclick="linkPortfolioToProduct('${w.id}', '${productId}')" class="w-full text-right p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:border-red-500 flex items-center justify-between">
          <div>
            <div class="font-bold">${w.client || w.title}</div>
            <div class="text-[10px] text-zinc-400">${w.area} — ${w.title}</div>
          </div>
          <span class="text-red-600 font-bold">+ ربط</span>
        </button>`).join('') : '<div class="text-center text-zinc-400 py-3">كل المشاريع المسجلة مرتبطة بالفعل</div>'}
      <button onclick="closeModal(); openAddProjectModal('${productId}');" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold mt-2">+ إنشاء مشروع جديد مرتبط بهذا المنتج</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function linkPortfolioToProduct(wid, productId) {
  const w = appData.portfolio.find(x => x.id === wid);
  if (!w) return;
  w.productId = productId;
  saveData(); closeModal(); renderProductLinkedProjects(productId); showToast('تم ربط المشروع بالمنتج');
}

function openProductSettingsModal(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  document.getElementById('modalTitle').textContent = `إعدادات: ${p.name}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <div class="grid grid-cols-4 gap-2">
        <input id="epEmoji" value="${p.emoji || '📦'}" class="col-span-1 p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        <input id="epName" value="${p.name}" class="col-span-3 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
      </div>
      <textarea id="epDesc" rows="3" placeholder="وصف المنتج" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg">${p.desc || ''}</textarea>
      <button onclick="saveProductEdits('${p.id}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="openEditProductMaterials('${p.id}')" class="w-full bg-zinc-900 dark:bg-zinc-800 text-white py-2.5 rounded-xl font-bold">تعديل الخامات المرتبطة</button>
      <button onclick="deleteNode('${p.id}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف المنتج</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveProductEdits(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const name = document.getElementById('epName').value.trim();
  if (name) p.name = name;
  p.emoji = document.getElementById('epEmoji').value.trim() || '📦';
  p.desc = document.getElementById('epDesc').value.trim();
  saveData(); closeModal(); openProductDetail(pid); showToast('تم حفظ التعديلات');
}

function openEditProductMaterials(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const selected = new Set(p.materialIds || []);
  document.getElementById('modalTitle').textContent = `ربط ماتيريالز لـ: ${p.name}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2 text-xs">
      ${appData.materialGroups.map(g => `
        <div class="border border-zinc-200 dark:border-zinc-700 rounded-lg p-2 space-y-1">
          <div class="font-bold text-red-600 dark:text-red-400">${g.emoji} ${g.name}</div>
          ${g.items.map(i => `
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" name="editMats" value="${i.id}" ${selected.has(i.id) ? 'checked' : ''} class="rounded accent-red-600" />
              <span>${i.name}</span>
            </label>`).join('')}
        </div>`).join('')}
      <button onclick="saveProductMaterials('${pid}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الربط</button>
    </div>`;
}

function saveProductMaterials(pid) {
  const p = appData.nodes.find(n => n.id === pid);
  p.materialIds = [...document.querySelectorAll('input[name="editMats"]:checked')].map(el => el.value);
  saveData(); closeModal(); openProductDetail(pid); showToast('تم تحديث الماتيريالز المرتبطة');
}
