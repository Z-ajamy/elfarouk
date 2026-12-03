// Elfarouk Egypt — Pricing Hub (General / Custom Sheet / Excel Viewer)
/* ==================== TAB 3: PRICING HUB (3 FOLDERS: GENERAL / CUSTOM / READY EXCEL) ==================== */
let currentPriceFolderId = null;
let activeCustomNodeId = null;
let activeExcelNodeId = null;
let activeExcelSheetIdx = 0;

function closePricingPage() {
  document.getElementById('pricingPageView').classList.add('hidden');
  document.getElementById('pricingBrowseView').classList.remove('hidden');
}

function navigatePricingFolder(id) {
  currentPriceFolderId = id;
  document.getElementById('priceSearch').value = '';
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
  const q = (document.getElementById('priceSearch').value || '').trim().toLowerCase();
  const addBtn = document.getElementById('priceAddBtn');
  addBtn.classList.toggle('hidden', !currentPriceFolderId);

  // Breadcrumb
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
    <button onclick="navigatePricingFolder(null)" class="font-bold ${!currentPriceFolderId ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'} flex items-center gap-1">
      <i data-lucide="calculator" class="w-3.5 h-3.5"></i> الأسعار
    </button>
    ${path.map((n, idx) => `
      <span class="text-zinc-400">/</span>
      <button onclick="navigatePricingFolder('${n.id}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500'}">${n.emoji || ''} ${n.name}</button>
    `).join('')}`;

  let items = q
    ? appData.pricingNodes.filter(n => (n.name + ' ' + (n.desc || '')).toLowerCase().includes(q))
    : appData.pricingNodes.filter(n => n.parentId === currentPriceFolderId);

  // Keep the 3 root folders in fixed logical order if at root; otherwise starred then alphabetical
  if (currentPriceFolderId !== null || q) {
    items.sort((a, b) => {
      if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
      if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
      return a.name.localeCompare(b.name, 'ar');
    });
  }

  const grid = document.getElementById('pricingGrid');
  if (!items.length) {
    grid.innerHTML = `
      <div class="col-span-2 sm:col-span-3 text-center py-12 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
        <div class="text-3xl">📂</div>
        <div class="text-xs font-bold text-zinc-500">هذا المجلد فارغ حالياً</div>
        <button onclick="openAddPricingHere()" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة هنا</button>
      </div>`;
    lucide.createIcons();
    return;
  }

  const typeBadge = (n) => {
    if (n.type === 'folder') {
      const cnt = appData.pricingNodes.filter(k => k.parentId === n.id).length;
      return cnt ? `${cnt} عنصر` : 'مجلد';
    }
    if (n.type === 'general_item') return 'سعر عام';
    if (n.type === 'custom_item') return 'مخصص';
    if (n.type === 'excel_item') return 'Excel';
    return '';
  };

  grid.innerHTML = items.map(n => {
    const isRoot = n.parentId === null;
    const clickAction = n.type === 'folder'
      ? `navigatePricingFolder('${n.id}')`
      : (n.type === 'general_item' ? `openGeneralCalc('${n.id}')`
        : (n.type === 'custom_item' ? `openCustomBuilder('${n.id}')` : `openExcelViewer('${n.id}')`));

    return `
      <div class="relative bg-white dark:bg-zinc-900 border ${n.starred ? 'border-red-500 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800'} tile-card rounded-2xl p-3 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:shadow-md flex flex-col items-center text-center justify-between min-h-[140px]">
        <div class="w-full flex items-center justify-between">
          ${!isRoot ? `<button onclick="event.stopPropagation(); togglePricingStar('${n.id}')" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800"><i data-lucide="star" class="w-4 h-4 ${n.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i></button>` : '<span></span>'}
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded ${n.type === 'excel_item' ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300' : (n.type === 'folder' ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300' : 'bg-red-50 dark:bg-red-950 text-red-600 dark:text-red-400')}">${typeBadge(n)}</span>
        </div>

        <div onclick="${clickAction}" class="flex-1 flex flex-col items-center justify-center py-2 cursor-pointer w-full">
          <div class="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800/90 flex items-center justify-center text-2xl mb-2 shadow-inner">${n.emoji || '📁'}</div>
          <div class="text-xs font-extrabold leading-snug line-clamp-2">${n.name}</div>
          ${n.desc ? `<div class="text-[10px] text-zinc-400 mt-0.5 line-clamp-1">${n.desc}</div>` : ''}
        </div>

        <div class="w-full flex items-center justify-end pt-1.5 border-t border-zinc-100 dark:border-zinc-800 text-[10px]">
          ${!isRoot ? `<button onclick="event.stopPropagation(); deletePricingNode('${n.id}')" class="text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>` : '<span></span>'}
        </div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

function togglePricingStar(id) {
  const n = appData.pricingNodes.find(x => x.id === id);
  if (n) { n.starred = !n.starred; saveData(); renderPricingGrid(); }
}

function deletePricingNode(id) {
  const target = appData.pricingNodes.find(n => n.id === id);
  confirmAction('حذف من الأسعار', `هل أنت متأكد من حذف «${target ? target.name : 'هذا العنصر'}»؟`, () => {
  const toDel = new Set([id]);
  let added = true;
  while (added) {
    added = false;
    appData.pricingNodes.forEach(n => { if (toDel.has(n.parentId) && !toDel.has(n.id)) { toDel.add(n.id); added = true; } });
  }
  appData.pricingNodes = appData.pricingNodes.filter(n => !toDel.has(n.id));
  saveData(); renderPricingGrid(); showToast('تم الحذف');
  });
}

function openAddPricingHere() {
  const rootType = getCurrentPriceRootType();
  if (!rootType) return;
  document.getElementById('modalTitle').textContent = rootType === 'ready' ? 'إضافة مجلد أو ملف إكسيل' : (rootType === 'custom' ? 'إضافة مجلد أو تسعيرة مخصصة' : 'إضافة مجلد في السعر العام');

  if (rootType === 'ready') {
    document.getElementById('modalBody').innerHTML = `
      <div class="space-y-3 text-xs">
        <div class="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 space-y-2">
          <div class="font-bold text-emerald-800 dark:text-emerald-300">رفع ملف إكسيل جاهز (.xlsx / .xls / .csv):</div>
          <label class="w-full py-2.5 bg-emerald-600 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 cursor-pointer">
            <i data-lucide="file-spreadsheet" class="w-4 h-4"></i> اختر ملف إكسيل من الجهاز
            <input type="file" accept=".xlsx,.xls,.csv" onchange="uploadExcelFile(event)" class="hidden" />
          </label>
        </div>
        <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
          <div class="font-bold">أو إنشاء مجلد فرعي جديد:</div>
          <div class="grid grid-cols-4 gap-2">
            <input id="pnEmoji" value="📁" class="col-span-1 p-2 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
            <input id="pnName" placeholder="اسم المجلد" class="col-span-3 p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
          </div>
          <button onclick="saveNewPricingFolder('ready')" class="w-full bg-zinc-900 dark:bg-zinc-700 text-white py-2 rounded-xl font-bold">إنشاء مجلد</button>
        </div>
      </div>`;
  } else if (rootType === 'custom') {
    document.getElementById('modalBody').innerHTML = `
      <div class="space-y-2.5 text-xs">
        <div class="grid grid-cols-4 gap-2">
          <input id="pnEmoji" value="🛠️" class="col-span-1 p-2 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
          <input id="pnName" placeholder="الاسم (مثلاً: لافيدا 37×15 جمالون)" class="col-span-3 p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        </div>
        <select id="pnKind" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-lg font-bold">
          <option value="custom_item">تسعيرة مخصصة جديدة (تجميع ماتيريالز + مارجين)</option>
          <option value="folder">مجلد فرعي</option>
        </select>
        <button onclick="saveNewCustomOrFolder()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">إنشاء</button>
      </div>`;
  } else {
    document.getElementById('modalBody').innerHTML = `
      <div class="space-y-2.5 text-xs">
        <div class="grid grid-cols-4 gap-2">
          <input id="pnEmoji" value="📁" class="col-span-1 p-2 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
          <input id="pnName" placeholder="اسم المجلد الفرعي" class="col-span-3 p-2 bg-zinc-50 dark:bg-zinc-800 border rounded-lg" />
        </div>
        <button onclick="saveNewPricingFolder('general')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">إنشاء مجلد</button>
      </div>`;
  }
  document.getElementById('modal').classList.remove('hidden');
  lucide.createIcons();
}

function saveNewPricingFolder(rootType) {
  const name = document.getElementById('pnName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  appData.pricingNodes.push({
    id: 'pf_' + Date.now(), parentId: currentPriceFolderId, rootType,
    name, emoji: document.getElementById('pnEmoji').value.trim() || '📁',
    type: 'folder', starred: false
  });
  saveData(); closeModal(); renderPricingGrid(); showToast('تم إنشاء المجلد');
}

function saveNewCustomOrFolder() {
  const name = document.getElementById('pnName').value.trim();
  if (!name) return showToast('اكتب الاسم أولاً');
  const kind = document.getElementById('pnKind').value;
  const newNode = {
    id: (kind === 'folder' ? 'pf_' : 'pc_') + Date.now(),
    parentId: currentPriceFolderId, rootType: 'custom',
    name, emoji: document.getElementById('pnEmoji').value.trim() || (kind === 'folder' ? '📁' : '🛠️'),
    type: kind, starred: false, createdAt: Date.now()
  };
  if (kind === 'custom_item') {
    newNode.config = { width: 6, depth: 6, isGable: false, gableHeight: 1.2, margin: 50, extraTransport: 0, lines: [] };
  }
  appData.pricingNodes.push(newNode);
  saveData(); closeModal();
  if (kind === 'custom_item') openCustomBuilder(newNode.id);
  else renderPricingGrid();
}

/* ==================== 1. GENERAL PRICING CALCULATOR ==================== */
function openGeneralCalc(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  const cid = node.calcId;
  let subSelectHtml = '';
  let showDims = true;
  let showDepth = true;
  let showMount = false;
  let widthLbl = 'الواجهة / الطول (م)';

  if (cid === 'shams_group') {
    showDims = true; showDepth = false; widthLbl = 'العدد (شمسية)';
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">اختر نوع ومقاس الشمسية</label>
        <select id="gcSub" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">
          <option value="10500">عادي خشب — مربعة 3×3 (10,500 ج)</option>
          <option value="10000">عادي خشب — مثمنة 3×3 (10,000 ج)</option>
          <option value="12800">عادي خشب — مربعة 4×4 (12,800 ج)</option>
          <option value="12300">عادي خشب — مثمنة 4×4 (12,300 ج)</option>
          <option value="19500">عادي ألومنيوم — مربعة 3×3 (19,500 ج)</option>
          <option value="19000">عادي ألومنيوم — مثمنة 3×3 (19,000 ج)</option>
          <option value="22500">عادي ألومنيوم — مربعة 4×4 (22,500 ج)</option>
          <option value="22000">عادي ألومنيوم — مثمنة 4×4 (22,000 ج)</option>
          <option value="18500">كانتليفر خشب — مربعة 3×3 (18,500 ج)</option>
          <option value="18000">كانتليفر خشب — مثمنة 3×3 (18,000 ج)</option>
          <option value="23500">كانتليفر خشب — مربعة 4×4 (23,500 ج)</option>
          <option value="23000">كانتليفر خشب — مثمنة 4×4 (23,000 ج)</option>
          <option value="28500">كانتليفر ألومنيوم — مربعة 3×3 (28,500 ج)</option>
          <option value="28000">كانتليفر ألومنيوم — مثمنة 3×3 (28,000 ج)</option>
          <option value="34500">كانتليفر ألومنيوم — مربعة 4×4 (34,500 ج)</option>
          <option value="34000">كانتليفر ألومنيوم — مثمنة 4×4 (34,000 ج)</option>
        </select>
      </div>`;
  } else if (cid === 'fc_group') {
    showDepth = false; widthLbl = 'العدد (قطعة)';
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">المقاس</label>
        <select id="gcSub" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border rounded-xl">
          <option value="100000">فول كاسيت 5 متر (100,000 ج)</option>
          <option value="85000">فول كاسيت 4 متر (85,000 ج)</option>
        </select>
      </div>`;
  } else if (cid === 'glass_group') {
    showMount = true;
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">نوع الزجاج</label>
        <select id="gcSub" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border rounded-xl">
          <option value="fixed">زجاج ثابت (3,000/م²)</option>
          <option value="folding">زجاج فولدنج (5,700/م²)</option>
          <option value="sliding">زجاج سلايدنج (5,500/م²)</option>
          <option value="accordion">زجاج كورديون (8,700/م²)</option>
          <option value="triplex">زجاج تربلكس 3×6مم (7,000/م² + قاعدة التثبيت)</option>
        </select>
      </div>`;
  } else if (cid === 'curtain_group') {
    subSelectHtml = `
      <div>
        <label class="block text-xs font-bold mb-1">نوع الستارة</label>
        <select id="gcSub" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border rounded-xl">
          <option value="pvc">ستارة PVC (1,800/م² + 15,000 موتور)</option>
          <option value="fv">ستارة Face View (4,500/م² + 5,000 موتور)</option>
          <option value="claro">ستارة كلارو ثابتة (1,200/م²)</option>
        </select>
      </div>`;
  } else if (cid === 'logo') {
    showDepth = false; widthLbl = 'العدد (لوجو)';
  } else if (cid === 'arms') {
    widthLbl = 'الطول (متر طولي)';
  }

  if (['lavida_m','wire','claro','fixed_nolight','fixed_light','tensile','panel'].includes(cid)) showMount = true;

  page.innerHTML = `
    <div class="flex items-center justify-between">
      <button onclick="closePricingPage()" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <span class="text-xs font-bold text-zinc-500">السعر العام</span>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
      <div class="flex items-center gap-2 border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
        <span class="text-2xl">${node.emoji || '🏷️'}</span>
        <h2 class="text-base font-extrabold font-display">${node.name}</h2>
      </div>

      ${subSelectHtml}

      <div class="grid ${showDepth ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
        <div>
          <label class="block text-xs font-bold mb-1">${widthLbl}</label>
          <input id="gcW" type="number" step="0.1" min="0.5" value="${showDepth ? 6 : 1}" oninput="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
        </div>
        ${showDepth ? `<div>
          <label class="block text-xs font-bold mb-1">الرمي / العرض (م)</label>
          <input id="gcD" type="number" step="0.1" min="0.5" value="${cid === 'arms' ? 3 : 5}" oninput="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
        </div>` : ''}
      </div>

      <div class="grid ${showMount ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
        ${showMount ? `<div>
          <label class="block text-xs font-bold mb-1">التثبيت</label>
          <select id="gcMount" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">
            <option value="none">قياسي</option>
            <option value="plates">بلتات</option>
            <option value="columns">أعمدة</option>
          </select>
        </div>` : ''}
        <div>
          <label class="block text-xs font-bold mb-1">المحافظة (النقل)</label>
          <select id="gcGov" onchange="runGeneralCalc('${cid}')" class="w-full p-2.5 text-sm bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">
            <option value="cairo">القاهرة / الجيزة (0 ج)</option>
            <option value="sokhna">السخنة (2,000/نقلة)</option>
            <option value="coast">الساحل / إسكندرية / أسوان (5,000/نقلة)</option>
          </select>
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
  lucide.createIcons();
  runGeneralCalc(cid);
}

function runGeneralCalc(cid) {
  const w = Math.max(0.1, Number(document.getElementById('gcW').value) || 0);
  const dEl = document.getElementById('gcD');
  const d = dEl ? Math.max(0.1, Number(dEl.value) || 0) : 1;
  const mount = document.getElementById('gcMount') ? document.getElementById('gcMount').value : 'none';
  const gov = document.getElementById('gcGov').value;
  const sub = document.getElementById('gcSub') ? document.getElementById('gcSub').value : '';

  const alerts = [];
  let area = w * d;
  let rate = 0;
  let motors = 0;
  let motorCost = 0;
  let isMoving = false;
  let unitLbl = 'م²';
  let applyStdMount = false;
  let compareHtml = '';

  if (cid === 'shams_group' || cid === 'fc_group' || cid === 'logo') {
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

  const tripPrice = gov === 'cairo' ? 0 : (gov === 'sokhna' ? 2000 : 5000);
  const trips = isMoving ? 3 : 2;
  const transport = tripPrice * trips;
  const total = finalRate * area + motorCost + transport;

  document.getElementById('gcAlerts').innerHTML = alerts.map(a => `<div class="bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px] p-2.5 rounded-xl font-bold">${a}</div>`).join('');
  document.getElementById('gcTotal').textContent = fmt(total) + ' ج.م';
  document.getElementById('gcRate').textContent = `${fmt(finalRate)} ج/${unitLbl}`;
  document.getElementById('gcArea').textContent = `${Number(area.toFixed(1))} ${unitLbl}`;
  document.getElementById('gcMotors').textContent = motors ? `${motors} (${fmt(motorCost)} ج)` : 'بدون';
  document.getElementById('gcTrans').textContent = `${fmt(transport)} ج (${trips} نقلات)`;
  document.getElementById('gcCompare').innerHTML = compareHtml;
}

/* ==================== 2. CUSTOM SHEET BUILDER (BLANK SHEET + FLEXIBLE UNITS + PRICE OVERRIDE) ==================== */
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
    openTab('calculator');
    openCustomBuilder(linked[0].id);
    return;
  }
  if (linked.length > 1) {
    document.getElementById('modalTitle').textContent = `صفحات التسعير المرتبطة بـ: ${prod.name}`;
    document.getElementById('modalBody').innerHTML = `
      <div class="space-y-2 text-xs">
        ${linked.map(l => `
          <button onclick="closeModal(); openTab('calculator'); openCustomBuilder('${l.id}')" class="w-full text-right p-3 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold flex items-center justify-between hover:border-red-500">
            <span>${l.emoji || '📝'} ${l.name}</span>
            <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400"></i>
          </button>`).join('')}
        <button onclick="closeModal(); createLinkedCustomSheet('${prod.id}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">+ إنشاء صفحة تسعير مخصصة جديدة لهذا المنتج</button>
      </div>`;
    document.getElementById('modal').classList.remove('hidden');
    lucide.createIcons();
    return;
  }
  createLinkedCustomSheet(productId);
}

function createLinkedCustomSheet(productId) {
  const prod = appData.nodes.find(n => n.id === productId);
  const newNode = {
    id: 'pc_' + Date.now(),
    parentId: 'pr_custom',
    rootType: 'custom',
    name: prod ? `تسعيرة: ${prod.name}` : 'تسعيرة مخصصة جديدة',
    emoji: '📝',
    type: 'custom_item',
    starred: false,
    linkedProductId: productId || null,
    config: { areaLabel: '', areaM2: 0, margin: 50, lines: [] }
  };
  appData.pricingNodes.push(newNode);
  saveData();
  openTab('calculator');
  openCustomBuilder(newNode.id);
  showToast('تم إنشاء صفحة تسعير مرتبطة بالمنتج');
}

function openCustomBuilder(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  activeCustomNodeId = nodeId;
  if (!node.config) node.config = { areaLabel: '', areaM2: 0, margin: 50, lines: [] };
  if (!Array.isArray(node.config.lines)) node.config.lines = [];

  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  const catalogOpts = `<option value="">— غير مرتبط بمنتج في الكتالوج —</option>` +
    appData.nodes.map(n => `<option value="${n.id}" ${node.linkedProductId === n.id ? 'selected' : ''}>${n.emoji || ''} ${n.name}</option>`).join('');

  const matOptions = appData.materialGroups.map(g => `
    <optgroup label="${g.emoji || ''} ${g.name}">
      ${g.items.map(i => `<option value="${i.id}">${i.name} — (السوق: ${fmt(i.cost)} ج/${matUnitLabel(i.priceMethod)})</option>`).join('')}
    </optgroup>`).join('');

  const c = node.config;
  page.innerHTML = `
    <div class="flex items-center justify-between">
      <button onclick="closePricingPage(); renderPricingGrid();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        <button onclick="syncSheetMaterialPrices()" title="تحديث أسعار البنود من قاعدة الماتيريالز" class="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i> تحديث الأسعار
        </button>
        <button onclick="duplicateCustomSheet()" title="حفظ كنسخة جديدة" class="bg-zinc-800 dark:bg-zinc-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i> نسخة
        </button>
        <button onclick="saveCustomSheetHeader(); showToast('تم حفظ الصفحة بنجاح');" class="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
          <i data-lucide="save" class="w-3.5 h-3.5"></i> حفظ
        </button>
      </div>
    </div>

    <!-- Clean White Sheet -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-4">
      <!-- Sheet Title, Linked Catalog Item & Area -->
      <div class="space-y-2.5 border-b border-zinc-100 dark:border-zinc-800 pb-3.5">
        <input id="csName" value="${node.name}" onchange="saveCustomSheetHeader()" placeholder="عنوان صفحة التسعير (مثلاً: لافيدا جمالون 6×6)"
          class="w-full text-base font-extrabold font-display bg-transparent border-b border-zinc-200 dark:border-zinc-700 pb-1.5 focus:border-red-600 focus:outline-none" />
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div>
            <label class="block text-[11px] text-zinc-500 mb-0.5">ربط بمنتج في الكتالوج (اختياري)</label>
            <select id="csLinked" onchange="saveCustomSheetHeader()" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${catalogOpts}</select>
          </div>
          <div class="grid grid-cols-2 gap-1.5">
            <div>
              <label class="block text-[11px] text-zinc-500 mb-0.5">وصف المقاس</label>
              <input id="csAreaLbl" value="${c.areaLabel || ''}" onchange="saveCustomSheetHeader()" placeholder="مثلاً 6×6 م" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
            </div>
            <div>
              <label class="block text-[11px] text-zinc-500 mb-0.5">المساحة (م²)</label>
              <input id="csAreaM2" type="number" step="0.5" value="${c.areaM2 || ''}" oninput="saveCustomSheetHeader(); updateCustomTotals();" placeholder="36" class="w-full p-2 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
            </div>
          </div>
        </div>
      </div>

      <!-- Add Material Bar (Clean Stacked Mobile-Safe Layout) -->
      <div class="bg-zinc-50 dark:bg-zinc-800/50 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2">
        <label class="block text-[11px] font-bold text-zinc-500">اختر خامة من قاعدة الماتيريالز</label>
        <select id="cbMatPick" class="w-full min-w-0 p-2.5 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl">${matOptions}</select>
        <div class="grid grid-cols-2 gap-2">
          <button onclick="addCustomMatLine()" class="bg-red-600 hover:bg-red-700 text-white py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1 shadow-xs">
            <i data-lucide="plus" class="w-4 h-4"></i> إضافة خامة
          </button>
          <button onclick="addCustomFreeLine()" class="bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
            <i data-lucide="plus-circle" class="w-4 h-4"></i> بند حر
          </button>
        </div>
      </div>

      <!-- Clean Lines List -->
      <div id="cbLines" class="space-y-2.5"></div>

      <!-- Margin & Final Summary -->
      <div class="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
        <div class="bg-zinc-50 dark:bg-zinc-800/70 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold">نسبة المارجين (الربح)</span>
            <div class="flex items-center gap-1">
              <input id="cbMarginNum" type="number" min="0" max="200" value="${c.margin}" oninput="syncMarginNum(this.value)" class="w-16 p-1.5 text-center text-xs font-extrabold bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
              <span id="cbMarginLbl" class="text-xs font-extrabold text-red-600 dark:text-red-400">%</span>
            </div>
          </div>
          <input id="cbMargin" type="range" min="0" max="100" value="${c.margin}" oninput="updateCustomTotals()" class="w-full accent-red-600" />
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

  lucide.createIcons();
  renderCustomLines();
}

function saveCustomSheetHeader() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const nm = document.getElementById('csName').value.trim();
  if (nm) node.name = nm;
  node.linkedProductId = document.getElementById('csLinked').value || null;
  node.config.areaLabel = document.getElementById('csAreaLbl').value.trim();
  node.config.areaM2 = Number(document.getElementById('csAreaM2').value) || 0;
  saveData();
}

function addCustomMatLine() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  const mid = document.getElementById('cbMatPick').value;
  const found = findMaterialGroupAndItem(mid);
  if (!node || !found) return;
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
  saveData(); renderCustomLines();
}

function addCustomFreeLine() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  node.config.lines.push({
    matId: null, title: 'بند مخصص (مصنعيات / نقل)', matName: 'بند حر',
    priceMethod: 'unit', calcMode: 'unit', qty: 1, factor: 1, defaultPrice: 0, unitPrice: 1000
  });
  saveData(); renderCustomLines();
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
  saveData(); renderCustomLines();
  showToast(updated ? `تم تحديث أسعار ${updated} بند من الماتيريالز` : 'لا توجد بنود مرتبطة بماتيريالز');
}

function duplicateCustomSheet() {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  saveCustomSheetHeader();
  const copy = JSON.parse(JSON.stringify(node));
  copy.id = 'pc_' + Date.now();
  copy.name = node.name + ' (نسخة)';
  copy.starred = false;
  appData.pricingNodes.push(copy);
  saveData();
  openCustomBuilder(copy.id);
  showToast('تم إنشاء نسخة جديدة قابلة للتعديل');
}

function calcLineStats(l) {
  if (l.enabled === false) return { effectiveUnits: 0, total: 0, formulaNote: 'بند موقوف مؤقتاً' };
  const qty = Number(l.qty) || 0;
  const factor = Number(l.factor) || 0;
  const price = Number(l.unitPrice) || 0;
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

    // Unrestricted mode selector: user has 100% control over how each line is computed
    const modeSelect = `
      <select onchange="editCustomLine(${idx}, 'calcMode', this.value)" class="p-1.5 text-[11px] bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-lg font-bold">
        <option value="m2" ${l.calcMode === 'm2' ? 'selected' : ''}>مساحة (م²)</option>
        <option value="dims_m2" ${l.calcMode === 'dims_m2' ? 'selected' : ''}>طول × عرض (م²)</option>
        <option value="linear" ${l.calcMode === 'linear' ? 'selected' : ''}>متر طولي (م.ط)</option>
        <option value="kg" ${l.calcMode === 'kg' ? 'selected' : ''}>وزن مباشر (كجم)</option>
        <option value="meters_kg" ${l.calcMode === 'meters_kg' ? 'selected' : ''}>أمتار × وزن المتر</option>
        <option value="count_kg" ${l.calcMode === 'count_kg' ? 'selected' : ''}>عدد × وزن القطعة</option>
        <option value="unit" ${l.calcMode === 'unit' ? 'selected' : ''}>عدد / وحدة</option>
      </select>`;

    const needsFactor = ['meters_kg', 'count_kg', 'dims_m2'].includes(l.calcMode);
    const qtyLbl = l.calcMode === 'meters_kg' ? 'الطول (م)' : (l.calcMode === 'count_kg' ? 'العدد' : (l.calcMode === 'dims_m2' ? 'الطول (م)' : (l.calcMode === 'kg' ? 'الوزن (كجم)' : (l.calcMode === 'm2' ? 'المساحة (م²)' : (l.calcMode === 'linear' ? 'الطول (م.ط)' : 'العدد')))));
    const factorLbl = l.calcMode === 'meters_kg' ? 'وزن المتر (كجم)' : (l.calcMode === 'count_kg' ? 'وزن الواحدة (كجم)' : 'العرض (م)');
    const isOverridden = l.defaultPrice && Number(l.unitPrice) !== Number(l.defaultPrice);

    return `
      <div class="${isOn ? 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700' : 'bg-zinc-100/60 dark:bg-zinc-900/40 border-dashed border-zinc-300 dark:border-zinc-800 opacity-60'} p-3 rounded-2xl border space-y-2 text-xs transition">
        <div class="flex items-center gap-2">
          <input type="checkbox" ${isOn ? 'checked' : ''} onchange="toggleCustomLine(${idx})" class="w-4 h-4 rounded accent-red-600 cursor-pointer shrink-0" />
          <input value="${l.title || l.matName}" onchange="editCustomLine(${idx}, 'title', this.value)" placeholder="عنوان البند"
            class="flex-1 min-w-0 text-xs font-extrabold text-zinc-900 dark:text-white bg-white dark:bg-zinc-900 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700" />
        </div>

        <div class="flex items-center justify-between gap-2">
          <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">${l.matName}${l.defaultPrice ? ` • ${fmt(l.defaultPrice)} ج/${unitLbl}` : ''}</div>
          <div class="flex items-center gap-1 shrink-0">
            <button onclick="moveCustomLine(${idx}, -1)" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500"><i data-lucide="chevron-up" class="w-3 h-3"></i></button>
            <button onclick="moveCustomLine(${idx}, 1)" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500"><i data-lucide="chevron-down" class="w-3 h-3"></i></button>
            <button onclick="duplicateCustomLine(${idx})" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-emerald-600"><i data-lucide="copy" class="w-3 h-3"></i></button>
            <button onclick="removeCustomLine(${idx})" class="p-1 rounded bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
          </div>
        </div>

        <div class="w-full">${modeSelect.replace('p-1.5 text-[11px]', 'w-full p-2 text-xs')}</div>

        <div class="grid ${needsFactor ? 'grid-cols-3' : 'grid-cols-2'} gap-2">
          <div>
            <label class="block text-[10px] text-zinc-500 mb-0.5">${qtyLbl}</label>
            <input type="number" step="0.1" value="${l.qty}" oninput="editCustomLine(${idx}, 'qty', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-bold" />
          </div>
          ${needsFactor ? `<div>
            <label class="block text-[10px] text-zinc-500 mb-0.5">${factorLbl}</label>
            <input type="number" step="0.1" value="${l.factor}" oninput="editCustomLine(${idx}, 'factor', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs font-bold" />
          </div>` : ''}
          <div>
            <label class="block text-[10px] ${isOverridden ? 'text-amber-600 dark:text-amber-400 font-bold' : 'text-zinc-500'} mb-0.5">السعر ${isOverridden ? '(معدّل)' : '(افتراضي)'}</label>
            <input type="number" step="1" value="${l.unitPrice}" oninput="editCustomLine(${idx}, 'unitPrice', this.value)"
              class="w-full p-2 bg-white dark:bg-zinc-900 border ${isOverridden ? 'border-amber-400' : 'border-zinc-200 dark:border-zinc-700'} rounded-xl text-xs font-bold" />
          </div>
        </div>

        <div class="flex items-center justify-between pt-1.5 border-t border-zinc-200/70 dark:border-zinc-700/70 text-[11px]">
          <span class="text-zinc-500">${isOn ? `${st.formulaNote} × ${fmt(l.unitPrice)} ج` : 'بند موقوف (غير محسوب)'}</span>
          <strong class="text-sm text-zinc-900 dark:text-white">${fmt(st.total)} ج.م</strong>
        </div>
      </div>`;
  }).join('') || '<div class="text-center py-8 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-2xl text-xs text-zinc-400">لا توجد بنود بعد</div>';

  lucide.createIcons();
  updateCustomTotals();
}

function toggleCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  node.config.lines[idx].enabled = node.config.lines[idx].enabled === false ? true : false;
  saveData(); renderCustomLines();
}

function duplicateCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  const copy = JSON.parse(JSON.stringify(node.config.lines[idx]));
  copy.title = (copy.title || copy.matName) + ' (2)';
  node.config.lines.splice(idx + 1, 0, copy);
  saveData(); renderCustomLines(); showToast('تم تكرار البند');
}

function moveCustomLine(idx, dir) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const target = idx + dir;
  if (target < 0 || target >= node.config.lines.length) return;
  const arr = node.config.lines;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  saveData(); renderCustomLines();
}

function editCustomLine(idx, key, val) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node || !node.config.lines[idx]) return;
  const line = node.config.lines[idx];
  if (key === 'title' || key === 'calcMode') {
    line[key] = val;
    if (key === 'calcMode') renderCustomLines();
  } else {
    line[key] = Number(val) || 0;
    saveData();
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
    return;
  }
  saveData();
  updateCustomTotals();
}

function removeCustomLine(idx) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  node.config.lines.splice(idx, 1);
  saveData(); renderCustomLines();
}

function syncMarginNum(v) {
  const n = Math.max(0, Number(v) || 0);
  document.getElementById('cbMargin').value = Math.min(100, n);
  updateCustomTotals(n);
}

function updateCustomTotals(overrideMargin) {
  const node = appData.pricingNodes.find(n => n.id === activeCustomNodeId);
  if (!node) return;
  const margin = overrideMargin !== undefined ? overrideMargin : (Number(document.getElementById('cbMargin').value) || 0);
  node.config.margin = margin;
  document.getElementById('cbMarginLbl').textContent = '%';
  const numEl = document.getElementById('cbMarginNum');
  if (numEl && document.activeElement !== numEl) numEl.value = margin;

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
  saveData();
}

/* ==================== 3. READY EXCEL VIEWER (FAITHFUL GRID + ZOOM + SEARCH + UNTOUCHED DOWNLOAD) ==================== */
let xlZoom = 100;

function colIndexToLetter(c) {
  let s = '';
  let n = c + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function uploadExcelFile(ev) {
  const file = ev.target.files[0];
  if (!file) return;
  if (typeof XLSX === 'undefined') {
    showToast('مكتبة الإكسيل لم تتحمل بعد — تأكد من الاتصال ثم أعد المحاولة');
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const buf = new Uint8Array(e.target.result);
      // Store raw base64 untouched so formulas & formatting are never corrupted on download/export
      let bin = '';
      for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      const rawBase64 = btoa(bin);

      const wb = XLSX.read(buf, { type: 'array', cellFormula: true, cellNF: true });
      const sheets = wb.SheetNames.map(name => {
        const ws = wb.Sheets[name];
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
        const merges = (ws['!merges'] || []).map(m => ({ sr: m.s.r, sc: m.s.c, er: m.e.r, ec: m.e.c }));
        return { name, rows, merges };
      });
      const newNode = {
        id: 'px_' + Date.now(), parentId: currentPriceFolderId, rootType: 'ready',
        name: file.name.replace(/\.(xlsx|xls|csv)$/i, ''), fileName: file.name,
        emoji: '📗', type: 'excel_item', starred: false, sheets, rawBase64
      };
      appData.pricingNodes.push(newNode);
      saveData(); closeModal(); openExcelViewer(newNode.id); showToast('تم حفظ وعرض شيت الإكسيل بدون المساس بمعادلاته');
    } catch (err) {
      showToast('تعذر قراءة ملف الإكسيل');
    }
  };
  reader.readAsArrayBuffer(file);
}

function downloadOriginalExcel(nodeId) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node) return;
  if (node.rawBase64) {
    const bin = atob(node.rawBase64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = node.fileName || (node.name + '.xlsx');
    a.click();
    showToast('تم تحميل الملف الأصلي بمعادلاته');
  } else {
    showToast('هذا مثال استرشادي — ارفع ملف إكسيل حقيقي لتنزيله الأصلي');
  }
}

function setXlZoom(delta) {
  xlZoom = Math.min(160, Math.max(55, xlZoom + delta));
  const lbl = document.getElementById('xlZoomLbl');
  if (lbl) lbl.textContent = xlZoom + '%';
  const tbl = document.getElementById('xlGridTable');
  if (tbl) tbl.style.fontSize = Math.round(12 * (xlZoom / 100)) + 'px';
}

function openExcelViewer(nodeId, sheetIdx = 0) {
  const node = appData.pricingNodes.find(n => n.id === nodeId);
  if (!node || !node.sheets) return;
  activeExcelNodeId = nodeId;
  activeExcelSheetIdx = sheetIdx;

  document.getElementById('pricingBrowseView').classList.add('hidden');
  const page = document.getElementById('pricingPageView');
  page.classList.remove('hidden');

  const tabsHtml = node.sheets.map((sh, i) => `
    <button onclick="openExcelViewer('${nodeId}', ${i})" class="px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 ${i === sheetIdx ? 'bg-emerald-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'}">${sh.name}</button>
  `).join('');

  page.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="closePricingPage(); renderPricingGrid();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        <div class="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden text-xs">
          <button onclick="setXlZoom(-15)" class="px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-bold">−</button>
          <span id="xlZoomLbl" class="px-2 font-bold text-[11px]">${xlZoom}%</span>
          <button onclick="setXlZoom(15)" class="px-2.5 py-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-bold">+</button>
        </div>
        <button onclick="downloadOriginalExcel('${nodeId}')" title="تحميل الملف الأصلي" class="bg-emerald-600 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1">
          <i data-lucide="download" class="w-3.5 h-3.5"></i> الأصلي
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <h2 class="text-sm font-extrabold font-display truncate">${node.emoji || '📗'} ${node.name}</h2>
          <div class="text-[10px] text-zinc-400 truncate">${node.fileName || ''}</div>
        </div>
        <div class="relative w-36 shrink-0">
          <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-2.5 top-2"></i>
          <input id="xlFilter" oninput="renderExcelTable()" placeholder="بحث في الشيت..." class="w-full pr-8 pl-2 py-1.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-lg" />
        </div>
      </div>

      <div class="flex gap-1.5 overflow-x-auto pb-1">${tabsHtml}</div>
      <div id="xlMatchCount" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hidden"></div>
      <div id="xlTableWrap" class="overflow-auto max-h-[62vh] rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950"></div>
    </div>`;
  lucide.createIcons();
  renderExcelTable();
}

function renderExcelTable() {
  const node = appData.pricingNodes.find(n => n.id === activeExcelNodeId);
  if (!node) return;
  const sheet = node.sheets[activeExcelSheetIdx] || { rows: [], merges: [] };
  const q = (document.getElementById('xlFilter').value || '').trim().toLowerCase();
  const rows = sheet.rows || [];
  const merges = sheet.merges || [];

  if (!rows.length) {
    document.getElementById('xlTableWrap').innerHTML = '<div class="p-6 text-center text-xs text-zinc-400">الشيت فارغ</div>';
    return;
  }

  const maxCols = Math.max(1, ...rows.map(r => r.length));
  // Build merge lookup maps
  const mergeStart = {};
  const mergeHidden = new Set();
  merges.forEach(m => {
    mergeStart[`${m.sr}_${m.sc}`] = { rs: m.er - m.sr + 1, cs: m.ec - m.sc + 1 };
    for (let r = m.sr; r <= m.er; r++) {
      for (let c = m.sc; c <= m.ec; c++) {
        if (r !== m.sr || c !== m.sc) mergeHidden.add(`${r}_${c}`);
      }
    }
  });

  let matchCount = 0;
  let headHtml = `<tr><th class="sticky top-0 right-0 z-20 bg-zinc-200 dark:bg-zinc-800 text-zinc-500 p-1.5 border border-zinc-300 dark:border-zinc-700 w-8 text-center">#</th>`;
  for (let c = 0; c < maxCols; c++) {
    headHtml += `<th class="sticky top-0 z-10 bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 p-1.5 border border-zinc-300 dark:border-zinc-700 text-center font-bold">${colIndexToLetter(c)}</th>`;
  }
  headHtml += `</tr>`;

  let bodyHtml = '';
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] || [];
    let rowCells = `<td class="sticky right-0 z-10 bg-zinc-100 dark:bg-zinc-900 text-zinc-500 font-bold text-center p-1.5 border border-zinc-300 dark:border-zinc-700">${r + 1}</td>`;
    for (let c = 0; c < maxCols; c++) {
      const key = `${r}_${c}`;
      if (mergeHidden.has(key)) continue;
      const span = mergeStart[key];
      const val = row[c] !== undefined && row[c] !== null ? String(row[c]) : '';
      const isMatch = q && val.toLowerCase().includes(q);
      if (isMatch) matchCount++;
      const attrs = (span ? ` rowspan="${span.rs}" colspan="${span.cs}"` : '');
      const cls = isMatch
        ? 'bg-amber-200 dark:bg-amber-700 text-black dark:text-white font-extrabold'
        : (r === 0 ? 'bg-zinc-50 dark:bg-zinc-900/80 font-bold' : '');
      rowCells += `<td${attrs} class="p-1.5 border border-zinc-200 dark:border-zinc-800 whitespace-nowrap ${cls}">${val}</td>`;
    }
    bodyHtml += `<tr>${rowCells}</tr>`;
  }

  const mcEl = document.getElementById('xlMatchCount');
  if (q) {
    mcEl.textContent = `تم العثور على ${matchCount} خلية مطابقة للبحث «${q}»`;
    mcEl.classList.remove('hidden');
  } else {
    mcEl.classList.add('hidden');
  }

  document.getElementById('xlTableWrap').innerHTML = `
    <table id="xlGridTable" style="font-size:${Math.round(12 * (xlZoom / 100))}px" class="w-max min-w-full border-collapse text-right">
      <thead>${headHtml}</thead>
      <tbody>${bodyHtml}</tbody>
    </table>`;
}
