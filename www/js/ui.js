// Elfarouk Egypt — Custom Styled Dropdowns & Hierarchical Catalog Picker

/* ==================== SHARED MODAL HELPER ==================== */
function openModal(title, bodyHtml) {
  const mod = byId('modal');
  const titleEl = byId('modalTitle');
  const bodyEl = byId('modalBody');
  if (titleEl) titleEl.textContent = title || '';
  if (bodyEl) bodyEl.innerHTML = bodyHtml || '';
  if (mod) {
    mod.classList.remove('hidden');
    const card = mod.firstElementChild;
    if (card) card.scrollTop = 0;
  }
  if (bodyEl) {
    renderLucide(bodyEl);
    if (typeof hydrateAllVisibleThumbs === 'function') hydrateAllVisibleThumbs(bodyEl);
  }
}

/* ==================== CUSTOM STYLED DROPDOWN ==================== */
const UI_DOT_COLORS = {
  red: 'bg-red-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
  blue: 'bg-blue-500',
  purple: 'bg-purple-500',
  zinc: 'bg-zinc-400'
};

const UI_TAG_PILL_CLASSES = {
  red: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/70 dark:text-red-300 dark:border-red-900',
  amber: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-900',
  emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-900',
  blue: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-900',
  purple: 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/70 dark:text-purple-300 dark:border-purple-900',
  zinc: 'bg-zinc-100 text-zinc-700 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700'
};

const _customSelectRegistry = new Map();
let _activeCustomSelectKey = null;
let _activeCustomSelectGroupFilter = 'all';

function renderCustomSelectTriggerInner(opt, cfg) {
  const placeholder = cfg.placeholder || 'اختر...';
  if (!opt) {
    return `
      <span class="truncate text-zinc-400 font-semibold">${escHtml(placeholder)}</span>
      <i data-lucide="chevron-down" class="w-4 h-4 text-zinc-400 shrink-0"></i>`;
  }
  const dotCls = opt.color ? (UI_DOT_COLORS[opt.color] || 'bg-zinc-400') : '';
  const iconHtml = (opt.icon || opt.emoji) ? `<span class="shrink-0 text-zinc-600 dark:text-zinc-300 flex items-center">${renderIconHtml(opt.icon || opt.emoji, 'w-4 h-4', 'circle-dot')}</span>` : '';
  return `
    <span class="flex items-center gap-2 min-w-0 flex-1 text-right">
      ${dotCls ? `<span class="w-2.5 h-2.5 rounded-full ${dotCls} shrink-0"></span>` : ''}
      ${iconHtml}
      <span class="truncate font-bold">${escHtml(opt.label)}</span>
      ${opt.sublabel && !cfg.compact ? `<span class="text-[10px] text-zinc-400 shrink-0 hidden sm:inline">${escHtml(opt.sublabel)}</span>` : ''}
    </span>
    <i data-lucide="chevron-down" class="${cfg.compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} opacity-70 shrink-0"></i>`;
}

function getCustomSelectButtonClass(opt, cfg) {
  if (cfg.compact) {
    const pillCls = (opt && opt.color && UI_TAG_PILL_CLASSES[opt.color])
      ? UI_TAG_PILL_CLASSES[opt.color]
      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700';
    return `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-extrabold transition active:scale-95 hover:opacity-90 ${pillCls} ${cfg.btnClass || ''}`;
  }
  return `w-full px-3 py-2.5 bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 rounded-xl text-xs text-zinc-900 dark:text-zinc-100 flex items-center justify-between gap-2 text-right hover:border-red-500 focus:border-red-600 focus:outline-none transition active:scale-[0.99] ${cfg.btnClass || ''}`;
}

function renderCustomSelect(cfg) {
  const id = cfg.id || uid('csel');
  const key = id;
  const options = Array.isArray(cfg.options) ? cfg.options : [];
  const hasExplicitVal = cfg.value !== undefined && cfg.value !== null && options.some(o => String(o.value) === String(cfg.value));
  const selectedOpt = hasExplicitVal
    ? options.find(o => String(o.value) === String(cfg.value))
    : (cfg.allowEmpty ? null : (options[0] || null));
  const selectedVal = selectedOpt ? String(selectedOpt.value) : (cfg.value != null ? String(cfg.value) : '');

  const normalizedCfg = {
    ...cfg,
    id,
    key,
    options,
    value: selectedVal
  };
  _customSelectRegistry.set(key, normalizedCfg);

  return `
    <input type="hidden" id="${escAttr(id)}" value="${escAttr(selectedVal)}" data-custom-select="${escAttr(key)}" />
    <button type="button" id="${escAttr(id)}_btn" onclick="event.stopPropagation(); openCustomSelect('${escAttr(key)}')"
      class="${getCustomSelectButtonClass(selectedOpt, normalizedCfg)}">
      ${renderCustomSelectTriggerInner(selectedOpt, normalizedCfg)}
    </button>`;
}

function updateCustomSelectDisplay(key) {
  const cfg = _customSelectRegistry.get(key);
  if (!cfg) return;
  const hiddenEl = document.getElementById(cfg.id);
  const btnEl = document.getElementById(`${cfg.id}_btn`);
  const curVal = hiddenEl ? hiddenEl.value : cfg.value;
  const opt = (cfg.options || []).find(o => String(o.value) === String(curVal)) || null;
  if (btnEl) {
    btnEl.className = getCustomSelectButtonClass(opt, cfg);
    btnEl.innerHTML = renderCustomSelectTriggerInner(opt, cfg);
    renderLucide(btnEl);
  }
}

function setCustomSelectValue(id, val, fireChange = false) {
  const cfg = _customSelectRegistry.get(id);
  const hiddenEl = document.getElementById(id);
  if (hiddenEl) hiddenEl.value = val != null ? String(val) : '';
  if (cfg) {
    cfg.value = val != null ? String(val) : '';
    updateCustomSelectDisplay(id);
    if (fireChange && typeof cfg.onChange === 'function') {
      const opt = (cfg.options || []).find(o => String(o.value) === String(cfg.value)) || null;
      cfg.onChange(cfg.value, opt);
    }
  }
}

function getCustomSelectSelectedLabel(id) {
  const cfg = _customSelectRegistry.get(id);
  const hiddenEl = document.getElementById(id);
  const curVal = hiddenEl ? hiddenEl.value : (cfg ? cfg.value : '');
  if (!cfg || !Array.isArray(cfg.options)) return '';
  const opt = cfg.options.find(o => String(o.value) === String(curVal));
  if (!opt) return '';
  return opt.sublabel ? `${opt.label} (${opt.sublabel})` : opt.label;
}

function openCustomSelect(key) {
  const cfg = _customSelectRegistry.get(key);
  if (!cfg) return;
  _activeCustomSelectKey = key;
  _activeCustomSelectGroupFilter = 'all';

  const overlay = document.getElementById('uiSelectOverlay');
  if (!overlay) return;

  const hiddenEl = document.getElementById(cfg.id);
  if (hiddenEl) cfg.value = hiddenEl.value;

  const groups = [];
  const seenGroups = new Set();
  (cfg.options || []).forEach(o => {
    if (o.group && !seenGroups.has(o.group)) {
      seenGroups.add(o.group);
      groups.push(o.group);
    }
  });

  const showSearch = cfg.searchable || (cfg.options || []).length > 7;
  const showGroupPills = groups.length > 1 && (cfg.groupTabs || (cfg.options || []).length > 8);

  document.getElementById('uiSelectTitle').textContent = cfg.title || 'اختر من القائمة';
  const searchWrap = document.getElementById('uiSelectSearchWrap');
  const searchInput = document.getElementById('uiSelectSearch');
  if (searchWrap && searchInput) {
    searchWrap.classList.toggle('hidden', !showSearch);
    searchInput.value = '';
    searchInput.placeholder = cfg.searchPlaceholder || 'ابحث في الخيارات...';
  }

  const groupWrap = document.getElementById('uiSelectGroups');
  if (groupWrap) {
    if (showGroupPills) {
      groupWrap.classList.remove('hidden');
      groupWrap.innerHTML = [
        `<button type="button" onclick="setCustomSelectGroupFilter('all')" data-group="all" class="ui-grp-pill px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition bg-red-600 text-white border-transparent">الكل</button>`,
        ...groups.map(g => `<button type="button" onclick="setCustomSelectGroupFilter('${escAttr(g)}')" data-group="${escAttr(g)}" class="ui-grp-pill px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700">${escHtml(g)}</button>`)
      ].join('');
    } else {
      groupWrap.classList.add('hidden');
      groupWrap.innerHTML = '';
    }
  }

  renderCustomSelectOptions();
  overlay.classList.remove('hidden');
  const listEl = document.getElementById('uiSelectList');
  if (listEl) listEl.scrollTop = 0;
  renderLucide(overlay);
  if (showSearch && searchInput && window.innerWidth >= 640) {
    setTimeout(() => { try { searchInput.focus(); } catch (e) { handleAppError('customSelect:focus', e); } }, 60);
  }
}

function setCustomSelectGroupFilter(grp) {
  _activeCustomSelectGroupFilter = grp;
  const groupWrap = document.getElementById('uiSelectGroups');
  if (groupWrap) {
    groupWrap.querySelectorAll('.ui-grp-pill').forEach(btn => {
      const isAct = btn.getAttribute('data-group') === grp;
      btn.className = `ui-grp-pill px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${isAct ? 'bg-red-600 text-white border-transparent' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}`;
    });
  }
  renderCustomSelectOptions();
}

function renderCustomSelectOptions() {
  const cfg = _customSelectRegistry.get(_activeCustomSelectKey);
  const listEl = document.getElementById('uiSelectList');
  if (!cfg || !listEl) return;

  const qEl = document.getElementById('uiSelectSearch');
  const q = normalizeAr(qEl ? qEl.value : '');
  const curVal = String(cfg.value != null ? cfg.value : '');

  const filtered = (cfg.options || []).map((opt, idx) => ({ opt, idx })).filter(({ opt }) => {
    if (_activeCustomSelectGroupFilter !== 'all' && opt.group !== _activeCustomSelectGroupFilter) return false;
    if (!q) return true;
    return normalizeAr(`${opt.label || ''} ${opt.sublabel || ''} ${opt.group || ''} ${opt.keywords || ''}`).includes(q);
  });

  if (!filtered.length) {
    listEl.innerHTML = '<div class="text-center py-8 text-xs text-zinc-400">لا توجد نتائج مطابقة</div>';
    return;
  }

  let lastGroup = null;
  const htmlParts = [];
  filtered.forEach(({ opt, idx }) => {
    if (opt.group && opt.group !== lastGroup) {
      lastGroup = opt.group;
      htmlParts.push(`<div class="px-2.5 py-1.5 text-[11px] font-extrabold text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/40 rounded-lg mt-1 first:mt-0">${escHtml(opt.group)}</div>`);
    }
    const isSel = String(opt.value) === curVal;
    const dotCls = opt.color ? (UI_DOT_COLORS[opt.color] || '') : '';
    const pillCls = (opt.color && UI_TAG_PILL_CLASSES[opt.color]) ? UI_TAG_PILL_CLASSES[opt.color] : '';
    const optIconHtml = (opt.icon || opt.emoji) ? `<span class="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-zinc-700 dark:text-zinc-200 shrink-0">${renderIconHtml(opt.icon || opt.emoji, 'w-4 h-4', 'tag')}</span>` : '';
    htmlParts.push(`
      <button type="button" onclick="pickCustomSelectOption(${idx})"
        class="w-full text-right p-2.5 rounded-xl border transition flex items-center justify-between gap-2.5 ${isSel ? 'bg-red-50 dark:bg-red-950/50 border-red-500 ring-1 ring-red-500/30' : 'bg-zinc-50 dark:bg-zinc-800/70 border-zinc-200/80 dark:border-zinc-700/80 hover:border-red-400'}">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          ${dotCls ? `<span class="w-3 h-3 rounded-full ${dotCls} shrink-0 ring-2 ring-white dark:ring-zinc-900 shadow-sm"></span>` : ''}
          ${optIconHtml}
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs font-extrabold ${isSel ? 'text-red-700 dark:text-red-300' : 'text-zinc-900 dark:text-zinc-100'}">${escHtml(opt.label)}</span>
              ${pillCls && cfg.showColorPill ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${pillCls}">${escHtml(opt.label)}</span>` : ''}
            </div>
            ${opt.sublabel ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">${escHtml(opt.sublabel)}</div>` : ''}
          </div>
        </div>
        ${isSel ? '<i data-lucide="check" class="w-4 h-4 text-red-600 dark:text-red-400 shrink-0"></i>' : ''}
      </button>`);
  });

  listEl.innerHTML = htmlParts.join('');
  renderLucide(listEl);
}

function pickCustomSelectOption(optIndex) {
  const cfg = _customSelectRegistry.get(_activeCustomSelectKey);
  if (!cfg || !cfg.options || !cfg.options[optIndex]) {
    closeCustomSelect();
    return;
  }
  const opt = cfg.options[optIndex];
  const val = String(opt.value);
  cfg.value = val;

  const hiddenEl = document.getElementById(cfg.id);
  if (hiddenEl) hiddenEl.value = val;

  updateCustomSelectDisplay(cfg.key);
  closeCustomSelect();

  if (typeof cfg.onChange === 'function') {
    cfg.onChange(val, opt);
  }
}

function closeCustomSelect() {
  const overlay = document.getElementById('uiSelectOverlay');
  if (overlay) overlay.classList.add('hidden');
  _activeCustomSelectKey = null;
}

/* ==================== HIERARCHICAL CATALOG PRODUCT PICKER ==================== */
const _catalogPickerRegistry = new Map();
let _activeCatalogPickerKey = null;
let _catalogPickFolderId = null;
let _catalogIndexRef = null;
let _catalogIndexLen = -1;
let _catalogNodeMap = new Map();

function invalidateCatalogIndex() {
  _catalogIndexRef = null;
  _catalogIndexLen = -1;
}

function getCatalogNodeMap() {
  const nodes = (appData && Array.isArray(appData.nodes)) ? appData.nodes : [];
  if (_catalogIndexRef !== nodes || _catalogIndexLen !== nodes.length) {
    _catalogNodeMap = new Map();
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i] && nodes[i].id) _catalogNodeMap.set(nodes[i].id, nodes[i]);
    }
    _catalogIndexRef = nodes;
    _catalogIndexLen = nodes.length;
  }
  return _catalogNodeMap;
}

function getCatalogNodeById(nodeId) {
  if (!nodeId) return null;
  return getCatalogNodeMap().get(nodeId) || null;
}

function getCatalogNodePath(nodeId) {
  const path = [];
  let cur = nodeId;
  const seen = new Set();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const node = getCatalogNodeById(cur);
    if (!node) break;
    path.unshift(node);
    cur = node.parentId;
  }
  return path;
}

function getCatalogPathText(nodeId) {
  const path = getCatalogNodePath(nodeId);
  return path.map(n => n.name).join(' › ');
}

function renderCatalogPickerTriggerContent(nodeId, cfg) {
  const node = getCatalogNodeById(nodeId);
  if (!node) {
    return `
      <div class="flex items-center gap-2.5 min-w-0 flex-1 text-right">
        <div class="w-8 h-8 rounded-xl bg-zinc-200/70 dark:bg-zinc-700/70 flex items-center justify-center shrink-0 text-zinc-500 dark:text-zinc-300">
          <i data-lucide="folder-tree" class="w-4 h-4"></i>
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-xs font-bold text-zinc-500 dark:text-zinc-400 truncate">${escHtml(cfg.placeholder || 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...')}</div>
          <div class="text-[10px] text-zinc-400">تصفح هرمي حسب أقسام الكتالوج</div>
        </div>
      </div>
      <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400 shrink-0"></i>`;
  }

  const path = getCatalogNodePath(node.id);
  const parentTrail = path.slice(0, -1).map(p => p.name).join(' › ');
  const hero = typeof getHeroMediaInfo === 'function' ? getHeroMediaInfo(node).item : null;
  const heroSpec = hero && typeof getMediaThumbSpec === 'function' ? getMediaThumbSpec(hero) : { hasVisual: false };
  const fallbackIcon = renderIconHtml(node.icon || node.emoji, 'w-5 h-5 text-red-600 dark:text-red-400', node.type === 'folder' ? 'folder' : 'package');
  return `
    <div class="flex items-center gap-2.5 min-w-0 flex-1 text-right">
      <div class="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center shrink-0 overflow-hidden relative">
        ${heroSpec.hasVisual ? buildMediaThumbImgTag(hero, 'w-full h-full object-cover transition-opacity') : fallbackIcon}
      </div>
      <div class="min-w-0 flex-1">
        ${parentTrail ? `<div class="text-[10px] text-zinc-400 truncate">${escHtml(parentTrail)}</div>` : ''}
        <div class="text-xs font-extrabold text-zinc-900 dark:text-white truncate">${escHtml(node.name)}</div>
      </div>
    </div>
    <div class="flex items-center gap-1 shrink-0">
      <span onclick="event.stopPropagation(); clearCatalogPickerValue('${escAttr(cfg.key)}')" title="إلغاء الربط"
        class="p-1 rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50">
        <i data-lucide="x" class="w-3.5 h-3.5"></i>
      </span>
      <i data-lucide="chevron-left" class="w-4 h-4 text-zinc-400"></i>
    </div>`;
}

function renderCatalogPickerField(cfg) {
  const id = cfg.id || uid('catpick');
  const key = id;
  const val = cfg.value || '';
  const normalizedCfg = {
    ...cfg,
    id,
    key,
    value: val,
    allowFolderSelect: cfg.allowFolderSelect !== false
  };
  _catalogPickerRegistry.set(key, normalizedCfg);

  return `
    <input type="hidden" id="${escAttr(id)}" value="${escAttr(val)}" />
    <button type="button" id="${escAttr(id)}_btn" onclick="event.stopPropagation(); openCatalogPicker('${escAttr(key)}')"
      class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800/90 border border-zinc-200 dark:border-zinc-700 rounded-xl flex items-center justify-between gap-2 hover:border-red-500 transition text-right">
      ${renderCatalogPickerTriggerContent(val, normalizedCfg)}
    </button>`;
}

function updateCatalogPickerDisplay(key) {
  const cfg = _catalogPickerRegistry.get(key);
  if (!cfg) return;
  const hiddenEl = document.getElementById(cfg.id);
  const btnEl = document.getElementById(`${cfg.id}_btn`);
  const val = hiddenEl ? hiddenEl.value : cfg.value;
  if (btnEl) {
    btnEl.innerHTML = renderCatalogPickerTriggerContent(val, cfg);
    renderLucide(btnEl);
    if (typeof hydrateAllVisibleThumbs === 'function') hydrateAllVisibleThumbs(btnEl);
  }
}

function clearCatalogPickerValue(key) {
  const cfg = _catalogPickerRegistry.get(key);
  if (!cfg) return;
  cfg.value = '';
  const hiddenEl = document.getElementById(cfg.id);
  if (hiddenEl) hiddenEl.value = '';
  updateCatalogPickerDisplay(key);
  if (typeof cfg.onChange === 'function') cfg.onChange('', null);
}

function openCatalogPicker(key) {
  const cfg = _catalogPickerRegistry.get(key);
  if (!cfg) return;
  _activeCatalogPickerKey = key;
  _catalogPickFolderId = null; // Always start at root so selection happens folder-by-folder

  const hiddenEl = document.getElementById(cfg.id);
  if (hiddenEl) cfg.value = hiddenEl.value || '';

  const overlay = document.getElementById('uiCatalogOverlay');
  if (!overlay) return;
  renderCatalogPickerView();
  overlay.classList.remove('hidden');
  const card = overlay.firstElementChild;
  if (card) card.scrollTop = 0;
  renderLucide(overlay);
}

function navigateCatalogPickFolder(folderId) {
  _catalogPickFolderId = folderId || null;
  renderCatalogPickerView();
}

function selectCatalogPickNode(nodeId) {
  const cfg = _catalogPickerRegistry.get(_activeCatalogPickerKey);
  if (!cfg) { closeCatalogPicker(); return; }
  const node = getCatalogNodeById(nodeId);
  cfg.value = node ? node.id : '';
  const hiddenEl = document.getElementById(cfg.id);
  if (hiddenEl) hiddenEl.value = cfg.value;
  updateCatalogPickerDisplay(cfg.key);
  closeCatalogPicker();
  if (typeof cfg.onChange === 'function') {
    cfg.onChange(cfg.value, node);
  }
}

function renderCatalogPickerView() {
  const cfg = _catalogPickerRegistry.get(_activeCatalogPickerKey);
  const body = document.getElementById('uiCatalogBody');
  if (!cfg || !body) return;

  const titleEl = document.getElementById('uiCatalogTitle');
  if (titleEl) titleEl.textContent = cfg.title || 'اختيار نوع المنتج من الكتالوج';

  const curNode = _catalogPickFolderId ? getCatalogNodeById(_catalogPickFolderId) : null;
  const path = _catalogPickFolderId ? getCatalogNodePath(_catalogPickFolderId) : [];

  const breadcrumbHtml = `
    <div class="flex items-center flex-wrap gap-1.5 text-xs bg-zinc-50 dark:bg-zinc-800/80 px-3 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700">
      <button type="button" onclick="navigateCatalogPickFolder(null)" class="font-bold ${!_catalogPickFolderId ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'} flex items-center gap-1">
        <i data-lucide="home" class="w-3.5 h-3.5"></i> الرئيسية
      </button>
      ${path.map((n, idx) => `
        <span class="text-zinc-400">/</span>
        <button type="button" onclick="navigateCatalogPickFolder('${escAttr(n.id)}')" class="font-bold ${idx === path.length - 1 ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'} inline-flex items-center gap-1">${renderIconHtml(n.icon || n.emoji, 'w-3.5 h-3.5', 'folder')} ${escHtml(n.name)}</button>
      `).join('')}
    </div>`;

  const selectedNode = cfg.value ? getCatalogNodeById(cfg.value) : null;
  const selectedBanner = selectedNode ? `
    <div class="flex items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-3 py-2 rounded-xl text-[11px]">
      <div class="min-w-0">
        <span class="text-emerald-700 dark:text-emerald-300 font-bold">المحدد حالياً: </span>
        <span class="font-extrabold text-zinc-900 dark:text-white">${escHtml(getCatalogPathText(selectedNode.id))}</span>
      </div>
      <button type="button" onclick="selectCatalogPickNode('')" class="text-red-600 dark:text-red-400 font-extrabold shrink-0 hover:underline">إلغاء الربط</button>
    </div>` : '';

  const allNodes = appData.nodes || [];
  const childCountMap = new Map();
  const children = [];
  for (let i = 0; i < allNodes.length; i++) {
    const n = allNodes[i];
    const pid = n.parentId || null;
    if (pid) childCountMap.set(pid, (childCountMap.get(pid) || 0) + 1);
    if (pid === _catalogPickFolderId) children.push(n);
  }
  children.sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    if ((a.type === 'folder') !== (b.type === 'folder')) return a.type === 'folder' ? -1 : 1;
    return (a.name || '').localeCompare(b.name || '', 'ar');
  });

  const folderControlsHtml = curNode ? `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <button type="button" onclick="navigateCatalogPickFolder(${curNode.parentId ? `'${escAttr(curNode.parentId)}'` : 'null'})"
        class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:text-red-600">
        <i data-lucide="arrow-right" class="w-3.5 h-3.5"></i> رجوع للمجلد السابق
      </button>
      ${cfg.allowFolderSelect && children.length > 0 ? `
        <button type="button" onclick="selectCatalogPickNode('${escAttr(curNode.id)}')"
          class="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-700 text-white text-xs font-extrabold shadow-sm">
          <i data-lucide="check" class="w-3.5 h-3.5"></i> اختيار قسم «${escHtml(curNode.name)}»
        </button>` : ''}
    </div>` : '';

  const itemsHtml = children.length ? children.map(n => {
    const isFolder = n.type === 'folder';
    const subCount = isFolder ? (childCountMap.get(n.id) || 0) : 0;
    const isSelected = String(cfg.value || '') === String(n.id);
    const nHero = typeof getHeroMediaInfo === 'function' ? getHeroMediaInfo(n).item : null;
    const nHeroSpec = nHero && typeof getMediaThumbSpec === 'function' ? getMediaThumbSpec(nHero) : { hasVisual: false };
    if (isFolder) {
      const fIcon = renderIconHtml(n.icon || n.emoji, 'w-5 h-5 text-zinc-600 dark:text-zinc-300', 'folder');
      return `
        <button type="button" onclick="navigateCatalogPickFolder('${escAttr(n.id)}')"
          class="w-full text-right p-3 rounded-2xl border ${isSelected ? 'border-red-500 bg-red-50/70 dark:bg-red-950/40' : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 hover:border-red-400'} flex items-center justify-between gap-2.5 transition active:scale-[0.99]">
          <div class="flex items-center gap-2.5 min-w-0 flex-1">
            <div class="w-12 h-12 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center shrink-0 overflow-hidden relative">
              ${nHeroSpec.hasVisual ? buildMediaThumbImgTag(nHero, 'w-full h-full object-cover transition-opacity') : fIcon}
            </div>
            <div class="min-w-0 flex-1">
              <div class="text-xs font-extrabold text-zinc-900 dark:text-white truncate">${escHtml(n.name)}</div>
              <div class="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">${subCount ? `مجلد • ${subCount} عنصر بداخله` : 'مجلد فارغ — اضغط لفتحه أو اختياره'}</div>
            </div>
          </div>
          <div class="flex items-center gap-1 text-[11px] font-bold text-red-600 dark:text-red-400 shrink-0">
            <span>فتح</span>
            <i data-lucide="chevron-left" class="w-4 h-4"></i>
          </div>
        </button>`;
    }

    const pIcon = renderIconHtml(n.icon || n.emoji, 'w-5 h-5 text-red-600 dark:text-red-400', 'package');
    const effData = typeof resolveEffectiveProductData === 'function' ? resolveEffectiveProductData(n.id) : null;
    const subBio = (effData && effData.appBio) || n.appBio || n.desc || '';
    return `
      <button type="button" onclick="selectCatalogPickNode('${escAttr(n.id)}')"
        class="w-full text-right p-3 rounded-2xl border ${isSelected ? 'border-red-500 bg-red-50 dark:bg-red-950/50 ring-1 ring-red-500/30' : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-red-500'} flex items-center justify-between gap-2.5 transition active:scale-[0.99]">
        <div class="flex items-center gap-2.5 min-w-0 flex-1">
          <div class="w-12 h-12 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200/80 dark:border-red-900 flex items-center justify-center shrink-0 overflow-hidden relative">
            ${nHeroSpec.hasVisual ? buildMediaThumbImgTag(nHero, 'w-full h-full object-cover transition-opacity') : pIcon}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-extrabold text-zinc-900 dark:text-white truncate">${escHtml(n.name)}</div>
            ${subBio ? `<div class="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">${escHtml(subBio)}</div>` : '<div class="text-[10px] text-red-600 dark:text-red-400 mt-0.5">منتج نهائي</div>'}
          </div>
        </div>
        <span class="px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1 ${isSelected ? 'bg-red-600 text-white' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'}">
          ${isSelected ? '<i data-lucide="check" class="w-3.5 h-3.5"></i> محدد' : 'اختيار'}
        </span>
      </button>`;
  }).join('') : `
    <div class="text-center py-8 bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
      <div class="flex justify-center"><i data-lucide="folder-open" class="w-8 h-8 text-zinc-400"></i></div>
      <div class="text-xs font-bold text-zinc-500">لا توجد منتجات فرعية داخل هذا المجلد بعد</div>
      ${curNode && cfg.allowFolderSelect ? `
        <button type="button" onclick="selectCatalogPickNode('${escAttr(curNode.id)}')" class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center gap-1">
          <i data-lucide="check" class="w-3.5 h-3.5"></i> اختيار «${escHtml(curNode.name)}» كنوع منتج
        </button>` : ''}
    </div>`;

  body.innerHTML = `
    ${selectedBanner}
    ${breadcrumbHtml}
    ${folderControlsHtml}
    <div class="space-y-2 max-h-[52vh] overflow-y-auto pr-0.5">
      ${itemsHtml}
    </div>`;
  renderLucide(body);
  if (typeof hydrateAllVisibleThumbs === 'function') hydrateAllVisibleThumbs(body);
}

function closeCatalogPicker() {
  const overlay = document.getElementById('uiCatalogOverlay');
  if (overlay) overlay.classList.add('hidden');
  _activeCatalogPickerKey = null;
}
