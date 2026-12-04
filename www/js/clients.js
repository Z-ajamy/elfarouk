// Elfarouk Egypt — Clients CRM Module (Zero-Bloat Media/Voice/Files + Safe Escaping + Large-Data Pagination)
let activeClientId = null;
let _activeClientProjectId = 'all';
const _expandedClientProjects = new Set();
let _clientLogFilter = 'all'; // 'all' | 'media' | 'files' | 'audio' | 'reminders'
let _clientFilterByActiveProj = false;
let mediaRecorder = null;
let audioStream = null;
let audioChunks = [];
let recordTimer = null;
let recordSeconds = 0;
let _recordingCancelMode = false;
let activeClientStatusFilter = 'all';
let _clientSortBy = 'recent'; // 'recent' | 'remaining_desc' | 'paid_desc' | 'name_asc'
let _clientsLimit = 35;
let _clientLogsLimit = 40;

const debouncedRenderClients = debounce(() => {
  _clientsLimit = 35;
  renderClients();
}, 120);

const PAYMENT_METHODS = [
  'كاش',
  'إنستاباي (InstaPay)',
  'تحويل بنكي',
  'فودافون كاش / محفظة',
  'شيك',
  'بطاقة بنكية',
  'أخرى'
];

function ensureClientProjects(c) {
  if (!c) return [];
  if (Array.isArray(c.projects)) {
    for (let i = 0; i < c.projects.length; i++) {
      const p = c.projects[i];
      if (!p) continue;
      if (!Array.isArray(p.payments)) p.payments = [];
      if (!Array.isArray(p.pricingIds)) p.pricingIds = [];
      if (!Array.isArray(p.portfolioIds)) p.portfolioIds = [];
    }
    return c.projects;
  }
  const hasLegacy = !!(
    c.model || c.productId || c.projectArea || c.pricePerM2 || c.discount ||
    c.agreedPrice || Number(c.invoiceAmount) > 0 ||
    (Array.isArray(c.payments) && c.payments.length) ||
    (Array.isArray(c.pricingIds) && c.pricingIds.length)
  );
  if (hasLegacy) {
    const parsedInv = (c.invoiceAmount !== undefined && c.invoiceAmount !== null && c.invoiceAmount !== '')
      ? Number(c.invoiceAmount)
      : parseMoneyAmount(c.agreedPrice);
    const inv = Number.isFinite(parsedInv) && parsedInv > 0 ? parsedInv : null;
    c.projects = [{
      id: uid('proj'),
      name: (c.model || 'المشروع الأساسي').trim(),
      statusId: c.statusId || '',
      productId: c.productId || null,
      model: c.model || '',
      projectArea: c.projectArea || '',
      pricePerM2: c.pricePerM2 || '',
      discount: c.discount || '',
      agreedPrice: c.agreedPrice || (inv ? formatMoneyEgp(inv) : ''),
      invoiceAmount: inv,
      payments: Array.isArray(c.payments) ? [...c.payments] : [],
      pricingIds: Array.isArray(c.pricingIds) ? [...c.pricingIds] : [],
      portfolioIds: [],
      notes: '',
      createdAt: c.updatedAt || Date.now(),
      updatedAt: c.updatedAt || Date.now()
    }];
  } else {
    c.projects = [];
  }
  return c.projects;
}

function getClientProjects(c) {
  return ensureClientProjects(c);
}

function findClientProject(c, projectId) {
  const projs = ensureClientProjects(c);
  if (!projectId) return projs[0] || null;
  return projs.find(p => p.id === projectId) || null;
}

function syncClientAggregates(c) {
  if (!c) return;
  const projs = ensureClientProjects(c);
  let totalInv = 0;
  const names = [];
  const pIds = new Set();
  projs.forEach(p => {
    const ps = getProjectPaymentSummary(p);
    if (ps.hasInvoice) totalInv += ps.invoice;
    if (p.model || p.name) names.push(p.name || p.model);
    (p.pricingIds || []).forEach(id => pIds.add(id));
  });
  c.invoiceAmount = totalInv > 0 ? totalInv : null;
  c.agreedPrice = totalInv > 0 ? formatMoneyEgp(totalInv) : '';
  if (projs.length) {
    c.model = names.join(' + ');
    c.productId = projs[0].productId || null;
    c.pricingIds = Array.from(pIds);
  }
  c.updatedAt = Date.now();
}

function getProjectPaymentSummary(proj) {
  const p = proj || {};
  let invoice = NaN;
  if (p.invoiceAmount !== undefined && p.invoiceAmount !== null && p.invoiceAmount !== '') {
    const parsedInv = Number(p.invoiceAmount);
    if (Number.isFinite(parsedInv)) invoice = parsedInv;
  }
  if (!Number.isFinite(invoice) && p.agreedPrice) {
    const parsedAgreed = parseMoneyAmount(p.agreedPrice);
    if (Number.isFinite(parsedAgreed)) invoice = parsedAgreed;
  }
  const hasInvoice = Number.isFinite(invoice) && invoice > 0;
  const rawPayments = Array.isArray(p.payments) ? p.payments : [];
  let totalPaid = 0;
  for (let i = 0; i < rawPayments.length; i++) {
    const amt = parseMoneyAmount(rawPayments[i] ? rawPayments[i].amount : 0);
    if (Number.isFinite(amt) && amt > 0) totalPaid += amt;
  }
  const remaining = hasInvoice ? Math.max(0, invoice - totalPaid) : 0;
  const pct = hasInvoice ? Math.min(100, Math.max(0, Math.round((totalPaid / invoice) * 100))) : 0;
  return {
    invoice: hasInvoice ? invoice : 0,
    hasInvoice,
    totalPaid,
    remaining,
    pct,
    count: rawPayments.length
  };
}

function getClientPaymentSummary(c, projectId = null) {
  const client = c || {};
  if (Array.isArray(client.projects)) {
    const projs = projectId ? client.projects.filter(x => x.id === projectId) : client.projects;
    let totalInvoice = 0;
    let totalPaid = 0;
    let count = 0;
    let hasInvoice = false;
    for (let i = 0; i < projs.length; i++) {
      const s = getProjectPaymentSummary(projs[i]);
      if (s.hasInvoice) {
        hasInvoice = true;
        totalInvoice += s.invoice;
      }
      totalPaid += s.totalPaid;
      count += s.count;
    }
    const remaining = hasInvoice ? Math.max(0, totalInvoice - totalPaid) : 0;
    const pct = (hasInvoice && totalInvoice > 0) ? Math.min(100, Math.max(0, Math.round((totalPaid / totalInvoice) * 100))) : 0;
    return { invoice: totalInvoice, hasInvoice, totalPaid, remaining, pct, count };
  }
  return getProjectPaymentSummary(client);
}

function openClientWhatsAppBusiness(cid, customText = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  openWhatsAppBusiness(c.phone || '', customText || '', null);
}

const STATUS_COLOR_CLASSES = {
  red: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 border-red-200 dark:border-red-900',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-900',
  emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-900',
  purple: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 border-purple-200 dark:border-purple-900',
  zinc: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700'
};

function getStatusObj(statusId, statusMap = null) {
  if (statusMap) return statusMap.get(statusId) || { id: 'none', name: 'بدون حالة', color: 'zinc' };
  return (appData.clientStatuses || []).find(st => st.id === statusId) || { id: 'none', name: 'بدون حالة', color: 'zinc' };
}

function statusBadgeHtml(statusId, statusMap = null) {
  const st = getStatusObj(statusId, statusMap);
  const cls = STATUS_COLOR_CLASSES[st.color] || STATUS_COLOR_CLASSES.zinc;
  return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${cls}">${escHtml(st.name)}</span>`;
}

function setClientStatusFilter(stId) {
  activeClientStatusFilter = stId;
  _clientsLimit = 35;
  renderClients();
}

function loadMoreClients() {
  _clientsLimit += 35;
  renderClients();
}

function loadMoreClientLogs(cid) {
  _clientLogsLimit += 40;
  renderClientDetail(cid);
}

function stopActiveVoiceRecorderIfAny(discard = false) {
  clearInterval(recordTimer);
  _recordingCancelMode = discard;
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    try { mediaRecorder.stop(); } catch (e) {}
  }
  if (discard && audioStream) {
    try { audioStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    audioStream = null;
  }
}

function renderClients() {
  if (activeClientId) return renderClientDetail(activeClientId);
  document.getElementById('clientsBrowseView').classList.remove('hidden');
  document.getElementById('clientDetail').classList.add('hidden');

  const pillsEl = document.getElementById('clientStatusPills');
  const totalCount = (appData.clients || []).length;
  const statusCounts = new Map();
  (appData.clients || []).forEach(c => {
    statusCounts.set(c.statusId, (statusCounts.get(c.statusId) || 0) + 1);
  });

  const pills = [
    `<button onclick="setClientStatusFilter('all')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${activeClientStatusFilter === 'all' ? 'bg-zinc-900 dark:bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">الكل (${totalCount})</button>`
  ];
  (appData.clientStatuses || []).forEach(st => {
    const cnt = statusCounts.get(st.id) || 0;
    const isAct = activeClientStatusFilter === st.id;
    pills.push(`<button onclick="setClientStatusFilter('${escAttr(st.id)}')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${isAct ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${escHtml(st.name)} (${cnt})</button>`);
  });
  pillsEl.innerHTML = pills.join('');

  const sortWrap = document.getElementById('clientSortWrap');
  if (sortWrap) {
    sortWrap.innerHTML = renderCustomSelect({
      id: 'clientSortSel',
      value: _clientSortBy,
      compact: true,
      title: 'ترتيب قائمة العملاء',
      options: [
        { value: 'recent', label: 'الأحدث' },
        { value: 'remaining_desc', label: 'الأعلى متبقي' },
        { value: 'paid_desc', label: 'الأعلى سداداً' },
        { value: 'name_asc', label: 'الاسم (أ-ي)' }
      ],
      onChange: (val) => {
        _clientSortBy = val || 'recent';
        _clientsLimit = 35;
        renderClients();
      }
    });
    renderLucide(sortWrap);
  }

  const searchEl = document.getElementById('clientSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '').replace(/\s+/g, '');
  let list = (appData.clients || []).filter(c => {
    if (activeClientStatusFilter !== 'all' && c.statusId !== activeClientStatusFilter) return false;
    if (!q) return true;
    const hay = normalizeAr(`${c.name || ''} ${c.phone || ''} ${c.area || ''} ${c.model || ''} ${(c.projects || []).map(p => `${p.name || ''} ${p.model || ''}`).join(' ')}`).replace(/\s+/g, '');
    return hay.includes(q);
  });
  if (_clientSortBy === 'remaining_desc') {
    list.sort((a, b) => {
      const ra = getClientPaymentSummary(a).remaining || 0;
      const rb = getClientPaymentSummary(b).remaining || 0;
      if (rb !== ra) return rb - ra;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  } else if (_clientSortBy === 'paid_desc') {
    list.sort((a, b) => {
      const pa = getClientPaymentSummary(a).totalPaid || 0;
      const pb = getClientPaymentSummary(b).totalPaid || 0;
      if (pb !== pa) return pb - pa;
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  } else if (_clientSortBy === 'name_asc') {
    list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ar'));
  } else {
    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  const visible = list.slice(0, _clientsLimit);
  const rem = list.length - visible.length;
  const statusMap = new Map((appData.clientStatuses || []).map(st => [st.id, st]));

  let html = visible.map(c => {
    let lastLog = null;
    if (Array.isArray(c.logs) && c.logs.length) {
      lastLog = c.logs.reduce((best, cur) => ((cur.createdAt || 0) > (best.createdAt || 0) ? cur : best), c.logs[0]);
    }
    const paySum = getClientPaymentSummary(c);
    const hasMaps = !!safeExternalUrl(c.mapsUrl);
    const projCount = Array.isArray(c.projects) ? c.projects.length : ((c.model || c.agreedPrice || c.productId) ? 1 : 0);
    let payPill = '';
    if (paySum.hasInvoice || paySum.count > 0) {
      if (paySum.hasInvoice && paySum.remaining <= 0 && paySum.totalPaid > 0) {
        payPill = `<span class="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">خالص (${formatMoneyEgp(paySum.totalPaid, false)})</span>`;
      } else if (paySum.hasInvoice) {
        payPill = `<span class="text-[10px] font-extrabold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 px-2 py-0.5 rounded-full">متبقي ${formatMoneyEgp(paySum.remaining, false)}</span>`;
      } else {
        payPill = `<span class="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">دفع ${formatMoneyEgp(paySum.totalPaid, false)}</span>`;
      }
    }
    return `
      <div onclick="openClient('${escAttr(c.id)}')" class="tile-card bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-red-500 cursor-pointer space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-extrabold font-display truncate">${escHtml(c.name)}</div>
            <div class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span>${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || 'غير محدد')}</span>
              ${projCount > 1 ? `<span class="text-[10px] font-extrabold text-purple-600 dark:text-purple-400">${projCount} مشاريع</span>` : ''}
              ${hasMaps ? '<span class="text-[10px] font-bold text-blue-600 dark:text-blue-400">📍 لوكيشن</span>' : ''}
            </div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            ${statusBadgeHtml(c.statusId, statusMap)}
            ${payPill || (c.agreedPrice ? `<span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${escHtml(c.agreedPrice)}</span>` : '')}
          </div>
        </div>
        ${lastLog ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800/70 px-2.5 py-1.5 rounded-xl truncate">آخر تحديث (${escHtml(lastLog.date)}): ${escHtml(lastLog.text || 'مرفق/ميديا')}</div>` : ''}
      </div>`;
  }).join('') || '<div class="text-center text-xs text-zinc-400 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا يوجد عملاء مطابقون للبحث أو القائمة</div>';

  if (rem > 0) {
    html += `<button onclick="loadMoreClients()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${rem} عميل)</button>`;
  }

  const listEl = document.getElementById('clientsList');
  listEl.innerHTML = html;
  renderLucide(listEl);
  if (typeof updateHeaderCalendarBadge === 'function') updateHeaderCalendarBadge();
}

function openClient(id, projectId = null) {
  activeClientId = id;
  _activeClientProjectId = projectId || 'all';
  _clientLogFilter = 'all';
  _clientFilterByActiveProj = false;
  _clientLogsLimit = 40;
  _expandedClientProjects.clear();
  if (projectId) _expandedClientProjects.add(projectId);
  renderClientDetail(id);
}

async function hydrateClientAudioElements(rootEl) {
  if (!rootEl) return;
  for (const el of rootEl.querySelectorAll('audio[data-audio-json]')) {
    if (el.dataset.hydrated) continue;
    el.dataset.hydrated = '1';
    try {
      const m = JSON.parse(decodeURIComponent(el.dataset.audioJson));
      const res = await resolveMediaPlayableUrl(m, false);
      if (res && res.url && el.isConnected) {
        el.src = res.url;
      }
    } catch (e) {}
  }
}

function selectClientProjectView(cid, projId) {
  _activeClientProjectId = projId || 'all';
  if (_activeClientProjectId !== 'all') {
    _expandedClientProjects.add(_activeClientProjectId);
  }
  _clientLogsLimit = 40;
  renderClientDetail(cid);
}

function toggleClientProjectExpand(cid, projId) {
  if (_expandedClientProjects.has(projId)) _expandedClientProjects.delete(projId);
  else _expandedClientProjects.add(projId);
  renderClientDetail(cid);
}

function setClientLogFilter(cid, filterKey) {
  _clientLogFilter = filterKey || 'all';
  _clientLogsLimit = 40;
  renderClientDetail(cid);
}

function toggleClientFilterByActiveProj(cid) {
  _clientFilterByActiveProj = !_clientFilterByActiveProj;
  _clientLogsLimit = 40;
  renderClientDetail(cid);
}

function openProductFromClient(productId) {
  if (!productId) return;
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع لملف العميل');
  openTab('products');
  openProductDetail(productId);
}

function openCustomPricingFromClient(pricingId) {
  if (!pricingId) return;
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع لملف العميل');
  openTab('calculator');
  openCustomBuilder(pricingId);
}

function renderClientDetail(id) {
  const c = appData.clients.find(x => x.id === id);
  if (!c) { activeClientId = null; return renderClients(); }
  ensureClientProjects(c);
  if (typeof ensureDraftRemindersForClient === 'function') ensureDraftRemindersForClient(id);
  document.getElementById('clientsBrowseView').classList.add('hidden');
  const el = document.getElementById('clientDetail');
  el.classList.remove('hidden');

  const projects = c.projects || [];
  if (_activeClientProjectId !== 'all' && !projects.some(p => p.id === _activeClientProjectId)) {
    _activeClientProjectId = 'all';
  }
  if (projects.length === 1 && !_expandedClientProjects.size && _activeClientProjectId === 'all') {
    // Keep 1-project view compact unless toggled or focused, or auto-focus if desired
  }

  const statusSelectHtml = renderCustomSelect({
    id: 'clientDetailStatus',
    value: c.statusId,
    compact: true,
    showColorPill: true,
    title: 'تغيير حالة (تاج) العميل',
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color })),
    onChange: (val) => changeClientStatus(c.id, val)
  });

  const projMap = new Map(projects.map(p => [p.id, p]));
  const statusMap = new Map((appData.clientStatuses || []).map(st => [st.id, st]));

  const sortedLogs = [...(c.logs || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const mediaLogs = getSortedClientMediaLogs(c);
  const logCounts = { all: 0, media: 0, files: 0, audio: 0, reminders: 0 };
  const filteredLogs = [];
  for (let i = 0; i < sortedLogs.length; i++) {
    const l = sortedLogs[i];
    if (_clientFilterByActiveProj && _activeClientProjectId !== 'all' && l.projectId !== _activeClientProjectId) {
      continue;
    }
    logCounts.all++;
    const hasMedia = !!l.media;
    const hasFile = !!l.file;
    const hasAudio = !!(l.audioMedia || l.audio);
    const hasRem = !!(Array.isArray(l.reminders) && l.reminders.length);
    if (hasMedia) logCounts.media++;
    if (hasFile) logCounts.files++;
    if (hasAudio) logCounts.audio++;
    if (hasRem) logCounts.reminders++;

    const matchType =
      _clientLogFilter === 'all' ||
      (_clientLogFilter === 'media' && hasMedia) ||
      (_clientLogFilter === 'files' && hasFile) ||
      (_clientLogFilter === 'audio' && hasAudio) ||
      (_clientLogFilter === 'reminders' && hasRem);
    if (matchType) filteredLogs.push(l);
  }

  const visibleLogs = filteredLogs.slice(0, _clientLogsLimit);
  const remLogs = filteredLogs.length - visibleLogs.length;

  const logsHtml = visibleLogs.map(l => {
    const mediaIdx = l.media ? mediaLogs.findIndex(x => x.id === l.id) : -1;
    let mediaBlock = '';
    if (l.media) {
      if (l.media.kind === 'video') {
        const dur = fmtDuration(l.media.durationMs);
        const sz = l.media.size ? fmtBytes(l.media.size) : '';
        mediaBlock = `
          <div onclick="openLightbox('${escAttr(c.id)}', ${mediaIdx}, 'client')" class="mt-1.5 p-3 rounded-xl bg-zinc-900 text-white flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-800 border border-zinc-700 transition">
            <div class="flex items-center gap-2.5 min-w-0">
              <div class="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center shrink-0"><i data-lucide="play" class="w-5 h-5 fill-white"></i></div>
              <div class="min-w-0">
                <div class="text-xs font-extrabold truncate">${escHtml(l.media.name || 'فيديو متابعة')}</div>
                <div class="text-[10px] text-zinc-400">تشغيل الفيديو${dur ? ` • ${dur}` : ''}${sz ? ` • ${sz}` : ''}</div>
              </div>
            </div>
            <i data-lucide="maximize-2" class="w-4 h-4 text-zinc-400 shrink-0"></i>
          </div>`;
      } else {
        const imgTag = buildMediaThumbImgTag(l.media, 'w-full max-h-56 object-cover rounded-xl border border-zinc-200 dark:border-zinc-700 cursor-pointer mt-1.5 transition-opacity');
        mediaBlock = `<div onclick="openLightbox('${escAttr(c.id)}', ${mediaIdx}, 'client')">${imgTag}</div>`;
      }
    }

    let audioBlock = '';
    if (l.audioMedia) {
      const aEnc = encodeURIComponent(JSON.stringify(l.audioMedia));
      audioBlock = `<audio controls preload="metadata" data-audio-json="${aEnc}" class="w-full h-10 mt-1"></audio>`;
    } else if (l.audio) {
      audioBlock = `<audio controls class="w-full h-10 mt-1" src="${escAttr(l.audio)}"></audio>`;
    }

    let fileBlock = '';
    if (l.file) {
      fileBlock = `
        <div class="inline-flex flex-wrap items-center gap-2 bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 rounded-xl text-xs font-bold mt-1">
          <i data-lucide="file-text" class="w-4 h-4 text-red-600 shrink-0"></i>
          <span class="truncate max-w-[180px]">${escHtml(l.file.name)} (${escHtml(l.file.size)})</span>
          <button onclick="openClientAttachedFile('${escAttr(c.id)}', '${escAttr(l.id)}')" class="text-red-600 dark:text-red-400 underline">فتح</button>
          <button onclick="shareClientAttachedFile('${escAttr(c.id)}', '${escAttr(l.id)}')" class="text-emerald-600 dark:text-emerald-400 underline">مشاركة</button>
        </div>`;
    }

    const logProj = l.projectId ? projMap.get(l.projectId) : null;

    return `
      <div id="clientLog_${escAttr(l.id)}" class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border ${l.starred ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-zinc-200 dark:border-zinc-800'} shadow-sm space-y-1.5 transition">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${escHtml(l.date)}</span>
            ${logProj ? `<button type="button" onclick="selectClientProjectView('${escAttr(c.id)}', '${escAttr(logProj.id)}')" class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-900">📁 ${escHtml(logProj.name)}</button>` : ''}
            ${l.starred ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">مثبت</span>' : ''}
          </div>
          <div class="flex items-center gap-1">
            <button onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(c.id)}', logId: '${escAttr(l.id)}' })" title="إضافة منبه / ربط بكالندر" class="p-1 text-zinc-400 hover:text-amber-600">
              <i data-lucide="bell" class="w-3.5 h-3.5"></i>
            </button>
            <button onclick="openEditClientLogModal('${escAttr(c.id)}', '${escAttr(l.id)}')" title="تعديل الملاحظة والمنبهات" class="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            </button>
            <button onclick="toggleClientLogStar('${escAttr(c.id)}', '${escAttr(l.id)}')" title="تثبيت الملاحظة في الأعلى" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <i data-lucide="star" class="w-4 h-4 ${l.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
            </button>
            <button onclick="deleteClientLog('${escAttr(c.id)}', '${escAttr(l.id)}')" title="حذف الملاحظة" class="p-1 text-zinc-400 hover:text-red-600">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
        ${l.text ? `<div class="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">${escHtml(l.text)}</div>` : ''}
        ${audioBlock}
        ${mediaBlock}
        ${fileBlock}
        ${typeof renderLogRemindersHtml === 'function' ? renderLogRemindersHtml(c.id, l) : ''}
      </div>`;
  }).join('') || '<div class="text-center text-xs text-zinc-400 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد متابعات مطابقة للعرض الحالي</div>';

  const phoneNorm = normalizeEgyptPhone(c.phone || '');
  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  const totalSummary = getClientPaymentSummary(c);
  const locationCompactHtml = renderClientLocationSection(c);
  const projectsSectionHtml = renderClientProjectsSection(c, statusMap);

  const composerProjSelectHtml = projects.length ? renderCustomSelect({
    id: 'logProjectId',
    value: (_activeClientProjectId !== 'all') ? _activeClientProjectId : '',
    compact: true,
    allowEmpty: false,
    title: 'ربط الملاحظة بمشروع معين',
    options: [
      { value: '', label: 'عام للعميل', emoji: '👤' },
      ...projects.map(p => ({ value: p.id, label: p.name, emoji: '📁' }))
    ]
  }) : '';

  const logFilterPill = (key, label, count) => {
    const act = _clientLogFilter === key;
    return `<button type="button" onclick="setClientLogFilter('${escAttr(c.id)}', '${key}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${act ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${label} (${count})</button>`;
  };

  el.innerHTML = `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <button onclick="stopActiveVoiceRecorderIfAny(true); goBackOrFallback(() => { activeClientId=null; renderClients(); })" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <div class="flex items-center gap-1.5 flex-wrap">
        ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="phone" class="w-3.5 h-3.5"></i> اتصال</a>` : ''}
        ${phoneNorm.wa ? `<button type="button" onclick="openClientWhatsAppBusiness('${escAttr(c.id)}')" title="فتح في واتساب بيزنس فقط" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i> واتساب بيزنس</button>` : ''}
        <button type="button" onclick="openOfficeQuoteRequestModal('${escAttr(c.id)}', '${escAttr(_activeClientProjectId !== 'all' ? _activeClientProjectId : '')}')" class="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
          <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> طلب تسعير للمكتب
        </button>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-start gap-3">
        <div class="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-lg font-extrabold text-red-600 dark:text-red-400 shrink-0 font-display">
          ${escHtml((c.name || 'ع').trim().charAt(0))}
        </div>
        <div class="flex-1 min-w-0 space-y-1">
          <h2 class="text-base font-extrabold font-display truncate">${escHtml(c.name)}</h2>
          <div class="text-xs text-zinc-500 dark:text-zinc-400">${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || 'غير محدد')}</div>
          <div class="flex flex-wrap items-center gap-1.5 pt-0.5">${statusSelectHtml}</div>
        </div>
        <button onclick="openClientSettingsModal('${escAttr(c.id)}')" title="إعدادات العميل" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
          <i data-lucide="settings" class="w-4 h-4"></i>
        </button>
      </div>

      ${(totalSummary.hasInvoice || totalSummary.totalPaid > 0) ? `
        <div class="grid grid-cols-3 gap-1.5 pt-1 border-t border-zinc-100 dark:border-zinc-800 text-center text-[11px]">
          <div class="bg-zinc-50 dark:bg-zinc-800/70 rounded-xl px-2 py-1.5">
            <div class="text-[9px] text-zinc-400">إجمالي الفواتير (${projects.length})</div>
            <div class="font-extrabold truncate">${escHtml(formatMoneyEgp(totalSummary.invoice))}</div>
          </div>
          <div class="bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl px-2 py-1.5">
            <div class="text-[9px] text-emerald-700 dark:text-emerald-400">المدفوع</div>
            <div class="font-extrabold text-emerald-700 dark:text-emerald-300 truncate">${escHtml(formatMoneyEgp(totalSummary.totalPaid))}</div>
          </div>
          <div class="bg-zinc-50 dark:bg-zinc-800/70 rounded-xl px-2 py-1.5">
            <div class="text-[9px] text-zinc-400">المتبقي عليه</div>
            <div class="font-extrabold ${totalSummary.remaining <= 0 && totalSummary.hasInvoice ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'} truncate">
              ${totalSummary.hasInvoice ? (totalSummary.remaining <= 0 ? 'خالص ✓' : escHtml(formatMoneyEgp(totalSummary.remaining))) : '—'}
            </div>
          </div>
        </div>` : ''}

      ${locationCompactHtml}
    </div>

    ${projectsSectionHtml}

    <div class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      ${composerProjSelectHtml ? `
        <div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="font-bold text-zinc-500">ربط الملاحظة بمشروع:</span>
          <div>${composerProjSelectHtml}</div>
        </div>` : ''}
      <textarea id="logText" rows="2" placeholder="اكتب تفاصيل الاتفاق أو المتابعة مع العميل..." class="w-full p-2.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl"></textarea>
      <div id="draftRemindersStrip" class="hidden"></div>
      <button type="button" onclick="openDraftReminderModal()" class="w-full py-2 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/80 text-amber-800 dark:text-amber-300 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:border-amber-400 transition">
        <i data-lucide="calendar" class="w-3.5 h-3.5 text-red-600"></i>
        <span>ربط بكالندر وضبط منبه لهذه الملاحظة</span>
        <span id="draftRemCountBadge" class="hidden px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">0</span>
      </button>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        <button onclick="addClientTextLog('${escAttr(c.id)}')" class="col-span-2 sm:col-span-1 bg-red-600 hover:bg-red-700 text-white py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
          <i data-lucide="send" class="w-3.5 h-3.5"></i> حفظ
        </button>
        <button id="recVoiceBtn" onclick="toggleVoiceRecord('${escAttr(c.id)}')" class="bg-zinc-900 dark:bg-zinc-800 text-white py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1">
          <i data-lucide="mic" class="w-3.5 h-3.5 text-red-400"></i> <span id="recLabel">صوت</span>
        </button>
        <button onclick="openClientCaptureModal('${escAttr(c.id)}', 'image')" class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="camera" class="w-3.5 h-3.5 text-red-600"></i> صورة
        </button>
        <button onclick="openClientCaptureModal('${escAttr(c.id)}', 'video')" class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="video" class="w-3.5 h-3.5 text-red-600"></i> فيديو
        </button>
        <button onclick="triggerAttachClientFile('${escAttr(c.id)}')" class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="paperclip" class="w-3.5 h-3.5 text-red-600"></i> ملفات
        </button>
      </div>
    </div>

    <div class="space-y-2">
      <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        ${logFilterPill('all', 'الكل', logCounts.all)}
        ${logFilterPill('media', 'صور وفيديو', logCounts.media)}
        ${logFilterPill('files', 'ملفات 📄', logCounts.files)}
        ${logFilterPill('audio', 'صوت 🎙️', logCounts.audio)}
        ${logFilterPill('reminders', 'منبهات ⏰', logCounts.reminders)}
        ${(_activeClientProjectId !== 'all') ? `
          <button type="button" onclick="toggleClientFilterByActiveProj('${escAttr(c.id)}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${_clientFilterByActiveProj ? 'bg-purple-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-900'}">
            ${_clientFilterByActiveProj ? '✓ المشروع المحدد فقط' : 'فلترة بالمحدد'}
          </button>` : ''}
      </div>
      ${logsHtml}
      ${remLogs > 0 ? `<button onclick="loadMoreClientLogs('${escAttr(c.id)}')" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد من المتابعات (متبقي ${remLogs})</button>` : ''}
    </div>`;

  renderLucide(el);
  hydrateAllVisibleThumbs(el);
  hydrateClientAudioElements(el);
  if (typeof renderDraftRemindersUI === 'function') renderDraftRemindersUI();
}

function openLinkClientPricingModal(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const customSheets = appData.pricingNodes.filter(n => n.type === 'custom_item');
  const linkedSet = new Set(proj ? (proj.pricingIds || []) : (c.pricingIds || []));
  openModal(`ربط عروض أسعار لـ: ${proj ? proj.name : c.name}`, `
    <div class="space-y-2 text-xs">
      <div class="space-y-1.5 max-h-52 overflow-y-auto">
        ${customSheets.map(sh => `
          <label class="flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 cursor-pointer">
            <span class="font-bold">${escHtml(sh.emoji || '📝')} ${escHtml(sh.name)}</span>
            <input type="checkbox" name="cliPrLink" value="${escAttr(sh.id)}" ${linkedSet.has(sh.id) ? 'checked' : ''} class="rounded accent-red-600" />
          </label>`).join('') || '<div class="text-zinc-400 py-3 text-center">لا توجد صفحات تسعير مخصصة بعد</div>'}
      </div>
      <button onclick="saveClientPricingLinks('${escAttr(cid)}', '${escAttr(proj ? proj.id : '')}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الربط</button>
      <button onclick="createPricingForClient('${escAttr(cid)}', '${escAttr(proj ? proj.id : '')}')" class="w-full bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 rounded-xl font-bold">+ إنشاء عرض سعر مخصص جديد لهذا المشروع</button>
    </div>`);
}

function saveClientPricingLinks(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const ids = [...document.querySelectorAll('input[name="cliPrLink"]:checked')].map(el => el.value);
  const proj = projId ? findClientProject(c, projId) : null;
  if (proj) {
    proj.pricingIds = ids;
    proj.updatedAt = Date.now();
    syncClientAggregates(c);
  } else {
    c.pricingIds = ids;
    c.updatedAt = Date.now();
  }
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تحديث عروض الأسعار المرتبطة');
}

function unlinkClientPricing(cid, pid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  if (proj) {
    proj.pricingIds = (proj.pricingIds || []).filter(x => x !== pid);
    proj.updatedAt = Date.now();
    syncClientAggregates(c);
  } else {
    c.pricingIds = (c.pricingIds || []).filter(x => x !== pid);
  }
  saveData('clients'); renderClientDetail(cid); showToast('تم فك الربط');
}

function createPricingForClient(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const titleName = proj ? `${c.name} — ${proj.name}` : c.name;
  const areaTxt = proj ? proj.projectArea : c.projectArea;
  const newNode = {
    id: uid('pc'), parentId: 'pr_custom', rootType: 'custom',
    name: `عرض سعر: ${titleName}`, emoji: '📝', type: 'custom_item', starred: false, createdAt: Date.now(),
    linkedProductId: (proj ? proj.productId : c.productId) || null,
    config: { areaLabel: areaTxt || '', areaM2: parseAreaM2(areaTxt) || 0, margin: 50, lines: [] }
  };
  appData.pricingNodes.push(newNode);
  if (proj) {
    proj.pricingIds = proj.pricingIds || [];
    proj.pricingIds.push(newNode.id);
    proj.updatedAt = Date.now();
    syncClientAggregates(c);
  } else {
    c.pricingIds = c.pricingIds || [];
    c.pricingIds.push(newNode.id);
    c.updatedAt = Date.now();
  }
  saveData(['clients', 'pricingNodes']); closeModal();
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع لملف العميل');
  openTab('calculator');
  openCustomBuilder(newNode.id);
  showToast('تم إنشاء عرض سعر مرتبط بالمشروع');
}

function convertClientToPortfolio(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const existing = (appData.portfolio || []).find(w => w.clientId === cid && (!projId || !w.projectId || w.projectId === projId));
  if (existing) {
    openModal('يوجد مشروع منفذ مسجل', `
      <div class="space-y-2.5 text-xs">
        <p class="text-zinc-600 dark:text-zinc-300">مرتبط بالفعل بمشروع «${escHtml(existing.title)}».</p>
        <button onclick="closeModal(); openPortfolioFromAnywhere('${escAttr(existing.id)}')" class="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold">فتح المشروع الحالي</button>
        <button onclick="closeModal(); createPortfolioFromClientConfirmed('${escAttr(cid)}', '${escAttr(projId)}')" class="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-700 text-white font-bold">+ إنشاء مشروع منفذ إضافي</button>
      </div>`);
    return;
  }
  createPortfolioFromClientConfirmed(cid, projId);
}

function createPortfolioFromClientConfirmed(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const projLogs = (c.logs || []).filter(l => l.media && (!proj || !l.projectId || l.projectId === proj.id));
  const clientMedia = projLogs.map(l => ({ ...l.media, id: uid('pm') }));
  const modelTxt = proj ? (proj.model || proj.name) : (c.model || '');
  const areaTxt = proj ? (proj.projectArea || '') : (c.projectArea || '');
  const newW = {
    id: uid('w'),
    title: modelTxt ? `${modelTxt}${areaTxt ? ' — ' + areaTxt : ''}`.trim() : `مشروع ${c.name}`,
    client: c.name, area: c.area || '', address: c.area || '',
    model: modelTxt, projectArea: areaTxt,
    date: typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10),
    price: proj ? (proj.agreedPrice || '') : (c.agreedPrice || ''),
    mapsUrl: c.mapsUrl || '', notes: proj ? (proj.notes || '') : '',
    productId: (proj ? proj.productId : c.productId) || null,
    clientId: c.id,
    projectId: proj ? proj.id : null,
    pricingId: (proj && proj.pricingIds && proj.pricingIds[0]) ? proj.pricingIds[0] : ((c.pricingIds && c.pricingIds[0]) ? c.pricingIds[0] : null),
    media: clientMedia
  };
  appData.portfolio.unshift(newW);
  saveData('portfolio');
  openPortfolioFromAnywhere(newW.id);
  showToast('تم تسليم المشروع لسابقة الأعمال بنجاح');
}

function changeClientStatus(cid, newStatusId) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.statusId = newStatusId;
  c.updatedAt = Date.now();
  saveData('clients'); showToast('تم تحديث حالة العميل');
}

function toggleClientLogStar(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l) return;
  l.starred = !l.starred;
  saveData('clients'); renderClientDetail(cid);
  showToast(l.starred ? 'تم تثبيت الملاحظة في الأعلى' : 'تم إلغاء التثبيت');
}

function renderEditLogRemindersSection(cid, l) {
  const rems = Array.isArray(l.reminders) ? l.reminders : [];
  return `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="font-extrabold text-[11px] text-zinc-600 dark:text-zinc-300 flex items-center gap-1">
          <i data-lucide="calendar" class="w-3.5 h-3.5 text-red-600"></i>
          منبهات الكالندر (${rems.length})
        </span>
        <button type="button" onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(cid)}', logId: '${escAttr(l.id)}' })"
          class="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 font-extrabold text-[11px]">
          + إضافة منبه
        </button>
      </div>
      ${rems.length ? rems.map(r => `
        <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[11px]">
          <div class="min-w-0 flex-1 ${r.done ? 'line-through opacity-60' : ''}">
            <div class="font-bold">📅 ${escHtml(r.date)} • <span class="text-red-600 dark:text-red-400">⏰ ${escHtml(typeof formatTime12hAr === 'function' ? formatTime12hAr(r.time) : r.time)}</span></div>
            ${r.desc ? `<div class="text-[10px] text-zinc-500 truncate">${escHtml(r.desc)}</div>` : ''}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="toggleReminderDone('${escAttr(cid)}', '${escAttr(l.id)}', '${escAttr(r.id)}')" class="p-1 text-zinc-500 hover:text-emerald-600">
              <i data-lucide="${r.done ? 'check-circle' : 'circle'}" class="w-3.5 h-3.5 ${r.done ? 'text-emerald-600' : ''}"></i>
            </button>
            <button type="button" onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(cid)}', logId: '${escAttr(l.id)}', reminderId: '${escAttr(r.id)}' })" class="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" onclick="deleteLogReminder('${escAttr(cid)}', '${escAttr(l.id)}', '${escAttr(r.id)}')" class="p-1 text-zinc-400 hover:text-red-600">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>`).join('') : '<div class="text-[11px] text-zinc-400">لا توجد منبهات مضبوطة لهذه الملاحظة بعد</div>'}
    </div>`;
}

function openEditClientLogModal(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l) return;
  openModal('تعديل الملاحظة والمنبهات', `
    <div class="space-y-3 text-xs">
      <textarea id="editLogTxt" rows="4" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(l.text || '')}</textarea>
      <div id="editLogRemindersList">${renderEditLogRemindersSection(cid, l)}</div>
      <button onclick="saveEditedClientLog('${escAttr(cid)}', '${escAttr(lid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديل</button>
    </div>`);
}

function saveEditedClientLog(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l) return;
  l.text = document.getElementById('editLogTxt').value.trim();
  c.updatedAt = Date.now();
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تعديل الملاحظة');
}

function deleteClientLog(cid, lid) {
  confirmAction('حذف ملاحظة', 'هل أنت متأكد من حذف هذه الملاحظة من سجل العميل؟', async () => {
    const c = appData.clients.find(x => x.id === cid);
    if (!c) return;
    const target = c.logs.find(x => x.id === lid);
    if (target) {
      if (target.media) await deleteMediaBinaryFiles(target.media);
      if (target.audioMedia) await deleteMediaBinaryFiles(target.audioMedia);
      if (target.file) await deleteMediaBinaryFiles(target.file);
    }
    c.logs = c.logs.filter(x => x.id !== lid);
    saveData('clients');
    if (typeof syncAllScheduledReminders === 'function') syncAllScheduledReminders();
    renderClientDetail(cid); showToast('تم حذف الملاحظة');
  });
}

function openManageStatusesModal() {
  const rows = (appData.clientStatuses || []).map(st => `
    <div class="flex items-center justify-between p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
      ${statusBadgeHtml(st.id)}
      <button onclick="deleteClientStatus('${escAttr(st.id)}')" class="text-zinc-400 hover:text-red-600 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
    </div>`).join('');

  const colorSelectHtml = renderCustomSelect({
    id: 'newStColor',
    value: 'red',
    title: 'اختر لون الحالة',
    showColorPill: true,
    options: [
      { value: 'red', label: 'أحمر', color: 'red' },
      { value: 'amber', label: 'برتقالي', color: 'amber' },
      { value: 'emerald', label: 'أخضر', color: 'emerald' },
      { value: 'blue', label: 'أزرق', color: 'blue' },
      { value: 'purple', label: 'بنفسجي', color: 'purple' },
      { value: 'zinc', label: 'رمادي', color: 'zinc' }
    ]
  });

  openModal('إدارة حالات وقوائم العملاء', `
    <div class="space-y-3 text-xs">
      <div class="space-y-1.5 max-h-48 overflow-y-auto">${rows}</div>
      <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
        <div class="font-bold">إضافة حالة جديدة:</div>
        <div class="grid grid-cols-3 gap-2">
          <input id="newStName" placeholder="مثلاً: عميل VIP" class="col-span-2 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
          <div class="col-span-1">${colorSelectHtml}</div>
        </div>
        <button onclick="addClientStatus()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">+ إضافة الحالة</button>
      </div>
    </div>`);
}

function addClientStatus() {
  const name = document.getElementById('newStName').value.trim();
  if (!name) return showToast('اكتب اسم الحالة أولاً');
  appData.clientStatuses.push({ id: uid('st'), name, color: document.getElementById('newStColor').value });
  saveData('clientStatuses'); openManageStatusesModal(); renderClients(); showToast('تمت إضافة الحالة');
}

function deleteClientStatus(stId) {
  appData.clientStatuses = appData.clientStatuses.filter(s => s.id !== stId);
  if (activeClientStatusFilter === stId) activeClientStatusFilter = 'all';
  saveData('clientStatuses'); openManageStatusesModal(); renderClients(); showToast('تم حذف الحالة');
}

function openClientCaptureModal(cid, kind) {
  openMediaCaptureModal('client', cid, kind);
}

function openAddClientModal() {
  const statusSelectHtml = renderCustomSelect({
    id: 'cStatus',
    value: (appData.clientStatuses && appData.clientStatuses[0]) ? appData.clientStatuses[0].id : '',
    title: 'اختر حالة العميل',
    showColorPill: true,
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color }))
  });
  const productPickerHtml = renderCatalogPickerField({
    id: 'cProductId',
    value: '',
    title: 'اختيار نوع المنتج من الكتالوج',
    placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...',
    onChange: (pid, node) => {
      const mEl = document.getElementById('cModel');
      if (mEl && node) mEl.value = node.name;
    }
  });
  openModal('إضافة عميل جديد', `
    <div class="space-y-2.5 text-xs">
      <input id="cName" placeholder="اسم العميل / المكان" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="cPhone" type="tel" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="cArea" placeholder="المنطقة / العنوان" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <div>${statusSelectHtml}</div>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">اسم المشروع الأول (اختياري — مثل: الكافيه / الفيلا / مظلة البوول)</label>
        <input id="cProjName" placeholder="المشروع الأساسي" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">تحديد نوع المنتج من الكتالوج</label>
        ${productPickerHtml}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cModel" placeholder="تفاصيل الموديل (تُملأ تلقائياً أو يدوياً)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cProjArea" placeholder="المساحة (مثلاً: 36 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cRate" placeholder="سعر المتر (مثلاً: 4,000 ج)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cDiscount" placeholder="الخصم (مثلاً: 5,000 ج)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="cPrice" placeholder="إجمالي الفاتورة / الاتفاق للمشروع (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2">
          <label class="text-[11px] font-bold text-zinc-500">رابط اللوكيشن (Google Maps / إحداثيات)</label>
          <button type="button" onclick="pasteLocationUrlInto('cMapsUrl')" class="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline">لصق من الحافظة</button>
        </div>
        <input id="cMapsUrl" dir="ltr" placeholder="https://maps.app.goo.gl/... أو 30.044,31.235" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-left" />
      </div>
      <button onclick="saveNewClient()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ العميل</button>
    </div>`);
}

function saveNewClient() {
  const name = document.getElementById('cName').value.trim();
  if (!name) return showToast('اكتب اسم العميل أولاً');
  const productId = (document.getElementById('cProductId') ? document.getElementById('cProductId').value : '') || null;
  const prodNode = productId && typeof getCatalogNodeById === 'function' ? getCatalogNodeById(productId) : null;
  const modelTxt = document.getElementById('cModel').value.trim() || (prodNode ? prodNode.name : '');
  const projNameTxt = trimOf('cProjName');
  const projArea = document.getElementById('cProjArea').value.trim();
  const pricePerM2 = document.getElementById('cRate').value.trim();
  const discount = document.getElementById('cDiscount').value.trim();
  const agreedPrice = document.getElementById('cPrice').value.trim();
  const parsedInv = parseMoneyAmount(agreedPrice);
  const invAmt = Number.isFinite(parsedInv) && parsedInv > 0 ? parsedInv : null;
  const statusId = document.getElementById('cStatus').value;
  const mapsUrl = normalizeLocationUrlInput(valOf('cMapsUrl'));

  const projects = [];
  if (projNameTxt || productId || modelTxt || projArea || pricePerM2 || discount || invAmt) {
    projects.push({
      id: uid('proj'),
      name: projNameTxt || modelTxt || 'المشروع الأساسي',
      statusId,
      productId,
      model: modelTxt,
      projectArea: projArea,
      pricePerM2,
      discount,
      agreedPrice: invAmt ? formatMoneyEgp(invAmt) : agreedPrice,
      invoiceAmount: invAmt,
      payments: [],
      pricingIds: [],
      portfolioIds: [],
      notes: '',
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
  }

  appData.clients.unshift({
    id: uid('c'),
    name,
    phone: document.getElementById('cPhone').value.trim(),
    area: document.getElementById('cArea').value.trim(),
    mapsUrl,
    statusId,
    productId,
    model: projects.length ? projects.map(p => p.name).join(' + ') : modelTxt,
    projectArea: projArea,
    pricePerM2,
    discount,
    agreedPrice: invAmt ? formatMoneyEgp(invAmt) : agreedPrice,
    invoiceAmount: invAmt,
    projects,
    pricingIds: [],
    updatedAt: Date.now(),
    logs: []
  });
  saveData('clients'); closeModal(); renderClients();
  if (typeof activeTab !== 'undefined' && activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
  showToast('تمت إضافة العميل');
}

function openClientSettingsModal(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const statusSelectHtml = renderCustomSelect({
    id: 'ecStatus',
    value: c.statusId,
    title: 'اختر حالة العميل',
    showColorPill: true,
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color }))
  });
  openModal(`إعدادات بيانات: ${c.name}`, `
    <div class="space-y-2.5 text-xs">
      <input id="ecName" value="${escAttr(c.name)}" placeholder="اسم العميل" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      <input id="ecPhone" value="${escAttr(c.phone || '')}" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ecArea" value="${escAttr(c.area || '')}" placeholder="المنطقة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <div>${statusSelectHtml}</div>
      </div>
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2">
          <label class="text-[11px] font-bold text-zinc-500">رابط اللوكيشن (Google Maps / إحداثيات)</label>
          <button type="button" onclick="pasteLocationUrlInto('ecMapsUrl')" class="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline">لصق من الحافظة</button>
        </div>
        <input id="ecMapsUrl" dir="ltr" value="${escAttr(c.mapsUrl || '')}" placeholder="https://maps.app.goo.gl/... أو 30.044,31.235" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-left" />
      </div>
      <button onclick="saveClientEdits('${escAttr(c.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="openClientProjectModal('${escAttr(c.id)}')" class="w-full bg-zinc-900 dark:bg-zinc-800 text-white py-2.5 rounded-xl font-bold">+ إضافة مشروع جديد لهذا العميل</button>
      <button onclick="deleteClient('${escAttr(c.id)}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف العميل</button>
    </div>`);
}

function saveClientEdits(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const nm = document.getElementById('ecName').value.trim();
  if (!nm) return showToast('اكتب اسم العميل أولاً');
  c.name = nm;
  c.phone = document.getElementById('ecPhone').value.trim();
  c.area = document.getElementById('ecArea').value.trim();
  c.mapsUrl = normalizeLocationUrlInput(valOf('ecMapsUrl'));
  c.statusId = document.getElementById('ecStatus').value;
  syncClientAggregates(c);
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تحديث بيانات العميل');
}

function deleteClient(cid) {
  const c = appData.clients.find(x => x.id === cid);
  confirmAction('حذف عميل', `هل أنت متأكد من حذف العميل «${c ? c.name : ''}» وكل سجل متابعاته؟`, async () => {
    if (c && Array.isArray(c.logs)) {
      for (const l of c.logs) {
        if (l.media) await deleteMediaBinaryFiles(l.media);
        if (l.audioMedia) await deleteMediaBinaryFiles(l.audioMedia);
        if (l.file) await deleteMediaBinaryFiles(l.file);
      }
    }
    appData.clients = appData.clients.filter(x => x.id !== cid);
    activeClientId = null;
    saveData('clients');
    if (typeof syncAllScheduledReminders === 'function') syncAllScheduledReminders();
    renderClients(); showToast('تم حذف العميل');
  });
}

function appendClientLogEntry(cid, logFields, toastMsg = 'تم حفظ الملاحظة', skipRender = false) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return null;
  const reminders = Array.isArray(logFields.reminders)
    ? logFields.reminders
    : (typeof consumeDraftRemindersForClient === 'function' ? consumeDraftRemindersForClient(cid) : []);
  const dtStr = typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10);
  let projId = logFields.projectId !== undefined ? (logFields.projectId || null) : null;
  if (projId === null && logFields.projectId === undefined) {
    const selEl = document.getElementById('logProjectId');
    if (selEl && selEl.value) projId = selEl.value;
    else if (_activeClientProjectId && _activeClientProjectId !== 'all') projId = _activeClientProjectId;
  }
  const entry = {
    id: uid('l'),
    date: dtStr,
    createdAt: logFields.createdAt || Date.now(),
    starred: false,
    projectId: projId,
    type: logFields.type || 'text',
    text: logFields.text || '',
    file: logFields.file || null,
    audio: null,
    audioMedia: logFields.audioMedia || null,
    media: logFields.media || null,
    reminders
  };
  c.logs = c.logs || [];
  c.logs.push(entry);
  c.updatedAt = Date.now();
  if (!logFields.deferSave) saveData('clients');
  if (reminders.length) {
    if (typeof ensureNativeReminderPermissionIfNeeded === 'function') ensureNativeReminderPermissionIfNeeded();
    if (typeof syncAllScheduledReminders === 'function') syncAllScheduledReminders();
  }
  if (!skipRender) {
    renderClientDetail(cid);
    if (toastMsg) showToast(toastMsg);
  }
  return entry;
}

function addClientTextLog(cid) {
  const inp = document.getElementById('logText');
  let txt = inp ? inp.value.trim() : '';
  const reminders = typeof consumeDraftRemindersForClient === 'function' ? consumeDraftRemindersForClient(cid) : [];
  if (!txt && !reminders.length) return showToast('اكتب نص المتابعة أو أضف منبهاً أولاً');
  if (!txt && reminders.length) txt = reminders[0].desc || 'موعد متابعة مجدول';
  appendClientLogEntry(
    cid,
    { type: 'text', text: txt, reminders },
    reminders.length ? 'تم حفظ الملاحظة وضبط المنبهات في الكالندر' : 'تم حفظ الملاحظة'
  );
}

async function toggleVoiceRecord(cid) {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    _recordingCancelMode = false;
    mediaRecorder.stop();
    clearInterval(recordTimer);
    return;
  }
  const native = getNativePlugin();
  if (native && native.ensureAudioPermission) {
    try {
      const p = await native.ensureAudioPermission();
      if (!p || !p.granted) {
        showToast('يرجى السماح بصلاحية الميكروفون للتسجيل الصوتي');
        return;
      }
    } catch (e) {}
  }

  try {
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    _recordingCancelMode = false;

    const preferredMime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg']
      .find(m => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';

    mediaRecorder = preferredMime ? new MediaRecorder(audioStream, { mimeType: preferredMime }) : new MediaRecorder(audioStream);
    mediaRecorder.ondataavailable = e => { if (e.data && e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.onstop = async () => {
      if (audioStream) {
        try { audioStream.getTracks().forEach(t => t.stop()); } catch (e) {}
        audioStream = null;
      }
      if (_recordingCancelMode) return;
      const mimeType = (mediaRecorder && mediaRecorder.mimeType) || preferredMime || 'audio/webm';
      const ext = mimeType.includes('mp4') ? 'm4a' : (mimeType.includes('ogg') ? 'ogg' : 'webm');
      const blob = new Blob(audioChunks, { type: mimeType });
      if (!blob.size) return;

      const key = uid('aud');
      const saved = await saveMediaBinary(key, blob, ext, 'media');
      const noteTxt = trimOf('logText') || `ملاحظة صوتية (${recordSeconds} ثانية)`;
      appendClientLogEntry(cid, {
        type: 'voice',
        text: noteTxt,
        audioMedia: {
          kind: 'audio', name: `${key}.${ext}`,
          filePath: saved.filePath, blobKey: saved.blobKey,
          mimeType, size: saved.size || blob.size
        }
      }, 'تم حفظ التسجيل الصوتي');
    };

    mediaRecorder.start(400);
    recordSeconds = 0;
    const lbl = document.getElementById('recLabel');
    const btn = document.getElementById('recVoiceBtn');
    if (lbl) lbl.textContent = 'إيقاف (0ث)';
    if (btn) btn.classList.add('ring-2', 'ring-red-500');
    recordTimer = setInterval(() => {
      recordSeconds++;
      const l = document.getElementById('recLabel');
      if (l) l.textContent = `إيقاف (${recordSeconds}ث)`;
    }, 1000);
  } catch (e) {
    showToast('تعذر تشغيل الميكروفون — تأكد من الصلاحية');
  }
}

function isMediaAttachmentDisallowed(file) {
  if (!file) return false;
  const t = String(file.type || '').toLowerCase();
  const n = String(file.name || '').toLowerCase();
  if (t.startsWith('video/') || t.startsWith('image/') || t.startsWith('audio/')) {
    if (!t.includes('dwg') && !t.includes('dxf')) return true;
  }
  return /\.(mp4|mov|m4v|webm|mkv|3gp|avi|jpg|jpeg|png|webp|gif|heic|heif|bmp|mp3|m4a|wav|aac|ogg|opus)$/i.test(n);
}

async function triggerAttachClientFile(cid) {
  const native = getNativePlugin();
  const baseTxt = trimOf('logText');
  const selectedProjId = valOf('logProjectId', _activeClientProjectId !== 'all' ? _activeClientProjectId : '') || null;

  if (native && native.pickDocument) {
    try {
      const res = await native.pickDocument({ multiple: true });
      if (!res || res.cancelled) return;
      const docs = Array.isArray(res.items) && res.items.length
        ? res.items
        : (res.filePath ? [res] : []);
      if (res.rejectedMediaCount > 0 && !docs.length) {
        return showToast('خانة الملف للمستندات فقط — استخدم زر صورة أو فيديو للوسائط');
      }
      if (!docs.length) return;
      docs.forEach((doc, i) => {
        appendClientLogEntry(cid, {
          type: 'file',
          projectId: selectedProjId,
          createdAt: Date.now() + i,
          text: baseTxt || 'مرفق للعميل',
          deferSave: i < docs.length - 1,
          file: {
            name: doc.name,
            size: fmtBytes(doc.size || 0),
            filePath: doc.filePath,
            mimeType: doc.mimeType || ''
          }
        }, '', true);
      });
      saveData('clients');
      renderClientDetail(cid);
      const warn = res.rejectedMediaCount > 0 ? ' (تم تجاهل صور/فيديو — استخدم خانتها)' : '';
      showToast((docs.length > 1 ? `تم إرفاق ${docs.length} ملفات` : 'تم إرفاق الملف') + warn);
      return;
    } catch (e) {}
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.accept = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.txt,.rtf,.zip,.rar,.7z,.dwg,.dxf,.json';
  input.onchange = async (ev) => {
    const files = Array.from(ev.target.files || []);
    if (!files.length) return;
    const validDocs = files.filter(f => !isMediaAttachmentDisallowed(f));
    const skippedCount = files.length - validDocs.length;
    if (!validDocs.length) {
      return showToast('خانة الملف للمستندات فقط — استخدم زر صورة أو فيديو');
    }
    for (let i = 0; i < validDocs.length; i++) {
      const file = validDocs[i];
      const key = uid('doc');
      const ext = ((file.name || '').split('.').pop() || 'bin').toLowerCase();
      const saved = await saveMediaBinary(key, file, ext, 'media');
      appendClientLogEntry(cid, {
        type: 'file',
        projectId: selectedProjId,
        createdAt: Date.now() + i,
        text: baseTxt || 'مرفق للعميل',
        deferSave: i < validDocs.length - 1,
        file: {
          name: file.name,
          size: fmtBytes(file.size || 0),
          filePath: saved.filePath,
          blobKey: saved.blobKey,
          mimeType: file.type || ''
        }
      }, '', true);
    }
    saveData('clients');
    renderClientDetail(cid);
    showToast((validDocs.length > 1 ? `تم إرفاق ${validDocs.length} ملفات` : 'تم إرفاق الملف') + (skippedCount ? ' (تم تجاهل الوسائط)' : ''));
  };
  input.click();
}

async function openClientAttachedFile(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l || !l.file) return;
  const native = getNativePlugin();
  if (native && l.file.filePath) {
    try {
      await native.openExternalFile({ relPath: l.file.filePath, mimeType: l.file.mimeType || '' });
      return;
    } catch (e) {}
  }
  const resolved = await resolveMediaPlayableUrl(l.file, false);
  if (resolved && resolved.url) {
    const a = document.createElement('a');
    a.href = resolved.url;
    a.download = l.file.name || 'attachment';
    a.target = '_blank';
    a.click();
  } else {
    showToast('الملف غير متاح');
  }
}

async function shareClientAttachedFile(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l || !l.file) return;
  await shareTextAndMedia(l.file.name || 'مرفق', l.text || '', l.file);
}

/* ==================== LOCATION LINKS (GOOGLE MAPS / UBER / OTHER) ==================== */
function renderClientLocationSection(c) {
  const loc = buildLocationAppUrls(c);
  return `
    <div class="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5 text-xs">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-bold text-zinc-600 dark:text-zinc-300 flex items-center gap-1 min-w-0">
          <i data-lucide="map-pin" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
          <span>${loc.hasSavedLink ? 'موقع محفوظ ✓' : (c.area ? 'الموقع بالمنطقة' : 'بدون رابط موقع')}</span>
        </span>
        <button type="button" onclick="openClientLocationModal('${escAttr(c.id)}')" class="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline shrink-0">
          ${loc.hasSavedLink ? 'تعديل اللوكيشن' : '+ إضافة لوكيشن'}
        </button>
      </div>
      <div class="grid grid-cols-3 gap-1.5">
        <button type="button" onclick="openLocationTargetByClientId('${escAttr(c.id)}', 'maps')" class="py-1.5 px-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-300 font-bold text-[11px] flex items-center justify-center gap-1">
          <i data-lucide="map" class="w-3.5 h-3.5"></i> خرائط
        </button>
        <button type="button" onclick="openLocationTargetByClientId('${escAttr(c.id)}', 'uber')" class="py-1.5 px-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 text-white font-bold text-[11px] flex items-center justify-center gap-1">
          <i data-lucide="car" class="w-3.5 h-3.5"></i> أوبر
        </button>
        <button type="button" onclick="openLocationTargetByClientId('${escAttr(c.id)}', 'chooser')" class="py-1.5 px-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-bold text-[11px] flex items-center justify-center gap-1">
          <i data-lucide="navigation" class="w-3.5 h-3.5 text-red-600"></i> تطبيق آخر
        </button>
      </div>
    </div>`;
}

function openLocationTargetByClientId(cid, mode = 'maps') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  openLocationTarget(c, mode);
}

async function pasteLocationUrlInto(inputId) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  try {
    if (navigator.clipboard && navigator.clipboard.readText) {
      const txt = await navigator.clipboard.readText();
      if (txt && txt.trim()) {
        inp.value = txt.trim();
        showToast('تم لصق الرابط من الحافظة');
        return;
      }
    }
  } catch (e) {}
  inp.focus();
  showToast('اضغط مطولاً داخل الخانة واختر لصق (Paste)');
}

function openClientLocationModal(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  openModal(`موقع العميل: ${c.name}`, `
    <div class="space-y-3 text-xs">
      <div class="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-2.5 text-[11px] text-blue-800 dark:text-blue-200 leading-relaxed">
        انسخ رابط الموقع من واتساب أو خرائط جوجل (أو الإحداثيات مثل 30.044,31.235) والصقه هنا ليفتح مباشرة في جوجل مابس وأوبر وأي تطبيق توصيل.
      </div>
      <div>
        <div class="flex items-center justify-between mb-1">
          <label class="text-[11px] font-bold text-zinc-500">رابط الموقع (Maps URL)</label>
          <button type="button" onclick="pasteLocationUrlInto('cliLocUrl')" class="text-[11px] font-bold text-blue-600 hover:underline">لصق من الحافظة</button>
        </div>
        <input id="cliLocUrl" dir="ltr" value="${escAttr(c.mapsUrl || '')}" placeholder="https://maps.app.goo.gl/... أو 30.044,31.235" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-left" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">المنطقة / العنوان</label>
        <input id="cliLocArea" value="${escAttr(c.area || '')}" placeholder="مثلاً: الشيخ زايد — الحي الثامن" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="flex gap-2">
        <button type="button" onclick="saveClientLocationUrl('${escAttr(c.id)}')" class="flex-1 bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الموقع</button>
        <button type="button" onclick="openLocationTarget({ name: '${escAttr(c.name)}', area: valOf('cliLocArea'), mapsUrl: valOf('cliLocUrl') }, 'maps')" class="px-3.5 py-2.5 rounded-xl bg-blue-600 text-white font-bold">معاينة في Maps</button>
      </div>
    </div>`);
}

function saveClientLocationUrl(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.mapsUrl = normalizeLocationUrlInput(valOf('cliLocUrl'));
  c.area = trimOf('cliLocArea');
  c.updatedAt = Date.now();
  saveData('clients');
  closeModal();
  if (activeTab === 'clients' && activeClientId === cid) renderClientDetail(cid);
  else if (activeTab === 'calendar' && typeof renderCalendarTab === 'function') renderCalendarTab();
  showToast('تم حفظ رابط موقع العميل');
}

/* ==================== MULTI-PROJECT WORKSPACE & STRICT PAYMENT LOG ==================== */
function renderClientProjectsSection(c, statusMap) {
  const projects = ensureClientProjects(c);
  if (!projects.length) {
    return `
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-center justify-between gap-2 text-xs">
        <span class="font-bold text-zinc-500">لا توجد مشاريع أو حسابات مسجلة بعد</span>
        <button type="button" onclick="openClientProjectModal('${escAttr(c.id)}')" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold flex items-center gap-1 shrink-0">
          <i data-lucide="plus" class="w-3.5 h-3.5"></i> مشروع / حساب جديد
        </button>
      </div>`;
  }

  const pillsHtml = `
    <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
      <button type="button" onclick="selectClientProjectView('${escAttr(c.id)}', 'all')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${_activeClientProjectId === 'all' ? 'bg-zinc-900 dark:bg-red-600 text-white border-transparent' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}">الكل (${projects.length})</button>
      ${projects.map(p => {
        const act = _activeClientProjectId === p.id;
        return `<button type="button" onclick="selectClientProjectView('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition truncate max-w-[160px] ${act ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}">📁 ${escHtml(p.name)}</button>`;
      }).join('')}
    </div>`;

  const visibleProjs = _activeClientProjectId === 'all'
    ? projects
    : projects.filter(p => p.id === _activeClientProjectId);

  const cardsHtml = visibleProjs.map(p => {
    const isExpanded = _activeClientProjectId === p.id || _expandedClientProjects.has(p.id);
    const sum = getProjectPaymentSummary(p);
    const stObj = p.statusId ? getStatusObj(p.statusId, statusMap) : null;
    const remBadge = sum.hasInvoice
      ? (sum.remaining <= 0
          ? `<span class="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">خالص ✓</span>`
          : `<span class="text-[10px] font-extrabold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-2 py-0.5 rounded-full">متبقي ${escHtml(formatMoneyEgp(sum.remaining, false))}</span>`)
      : '';

    const linkedProdNode = (p.productId && typeof getCatalogNodeById === 'function') ? getCatalogNodeById(p.productId) : null;
    const linkedProdPath = linkedProdNode && typeof getCatalogPathText === 'function' ? getCatalogPathText(linkedProdNode.id) : '';
    const pricingIds = Array.isArray(p.pricingIds) ? p.pricingIds : [];
    const linkedPortfolios = (appData.portfolio || []).filter(w =>
      w.clientId === c.id && (w.projectId === p.id || (!w.projectId && projects.length === 1))
    );

    return `
      <div class="bg-zinc-50/70 dark:bg-zinc-800/50 rounded-2xl border ${isExpanded ? 'border-red-300 dark:border-red-900/70' : 'border-zinc-200 dark:border-zinc-700/80'} overflow-hidden">
        <div onclick="toggleClientProjectExpand('${escAttr(c.id)}', '${escAttr(p.id)}')" class="p-2.5 flex items-center justify-between gap-2 cursor-pointer select-none hover:bg-zinc-100/70 dark:hover:bg-zinc-800 transition">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs font-extrabold font-display truncate">📁 ${escHtml(p.name)}</span>
              ${stObj ? statusBadgeHtml(p.statusId, statusMap) : ''}
              ${remBadge}
            </div>
            <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              ${escHtml(p.model || (linkedProdNode ? linkedProdNode.name : 'بدون منتج محدد'))}${p.projectArea ? ' • ' + escHtml(p.projectArea) : ''}${pricingIds.length ? ` • ${pricingIds.length} عرض سعر` : ''}
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="event.stopPropagation(); openClientProjectModal('${escAttr(c.id)}', '${escAttr(p.id)}')" title="تعديل المشروع" class="p-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:text-red-600"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <i data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}" class="w-4 h-4 text-zinc-400"></i>
          </div>
        </div>

        ${isExpanded ? `
          <div class="p-3 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/80 bg-white dark:bg-zinc-900 space-y-2.5">
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
              <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
                <div class="text-[9px] text-zinc-400">المنتج / الموديل</div>
                <div class="font-bold truncate mt-0.5">${escHtml(p.model || (linkedProdNode ? linkedProdNode.name : '—'))}</div>
                ${linkedProdNode ? `<button type="button" onclick="openProductFromClient('${escAttr(linkedProdNode.id)}')" class="text-[10px] text-red-600 dark:text-red-400 font-bold truncate max-w-full block mt-0.5 hover:underline">${escHtml(linkedProdPath)}</button>` : ''}
              </div>
              <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
                <div class="text-[9px] text-zinc-400">المساحة</div>
                <div class="font-bold truncate mt-0.5">${escHtml(p.projectArea || '—')}</div>
              </div>
              <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
                <div class="text-[9px] text-zinc-400">سعر المتر</div>
                <div class="font-bold text-red-600 dark:text-red-400 truncate mt-0.5">${escHtml(p.pricePerM2 || '—')}</div>
              </div>
              <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
                <div class="text-[9px] text-zinc-400">الخصم</div>
                <div class="font-bold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">${escHtml(p.discount || '—')}</div>
              </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" onclick="openOfficeQuoteRequestModal('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold flex items-center gap-1">
                <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> طلب تسعير للمكتب
              </button>
              <button type="button" onclick="openLinkClientPricingModal('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px] font-bold">
                + ربط/إنشاء عرض سعر
              </button>
              <button type="button" onclick="convertClientToPortfolio('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                + سابقة الأعمال
              </button>
            </div>

            ${(pricingIds.length || linkedPortfolios.length) ? `
              <div class="flex flex-wrap gap-1.5">
                ${pricingIds.map(pid => {
                  const pn = (appData.pricingNodes || []).find(x => x.id === pid);
                  if (!pn) return '';
                  return `<div class="inline-flex items-center gap-1 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 px-2.5 py-1 rounded-xl text-[11px] font-bold">
                    <button type="button" onclick="openCustomPricingFromClient('${escAttr(pn.id)}')" class="flex items-center gap-1"><i data-lucide="calculator" class="w-3 h-3"></i> ${escHtml(pn.name)}</button>
                    <button type="button" onclick="unlinkClientPricing('${escAttr(c.id)}','${escAttr(pn.id)}','${escAttr(p.id)}')" title="فك الربط" class="text-red-400 hover:text-red-700 mr-1">×</button>
                  </div>`;
                }).join('')}
                ${linkedPortfolios.map(w => `
                  <button type="button" onclick="openPortfolioFromAnywhere('${escAttr(w.id)}')" class="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-xl text-[11px] font-bold">
                    <i data-lucide="map-pinned" class="w-3 h-3"></i> عمل منفذ: ${escHtml(w.title)}
                  </button>`).join('')}
              </div>` : ''}

            ${renderProjectPaymentLogHtml(c, p)}
          </div>` : ''}
      </div>`;
  }).join('');

  return `
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5 text-xs">
      <div class="flex items-center justify-between gap-2">
        <span class="font-extrabold font-display flex items-center gap-1.5">
          <i data-lucide="briefcase" class="w-4 h-4 text-red-600"></i> مشاريع العميل وحساباتها (${projects.length})
        </span>
        <button type="button" onclick="openClientProjectModal('${escAttr(c.id)}')" class="px-2.5 py-1 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold flex items-center gap-1">
          <i data-lucide="plus" class="w-3.5 h-3.5"></i> مشروع جديد
        </button>
      </div>
      ${projects.length > 1 ? pillsHtml : ''}
      <div class="space-y-2">${cardsHtml}</div>
    </div>`;
}

function openClientProjectModal(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const stSelect = renderCustomSelect({
    id: 'cpStatusId',
    value: proj ? (proj.statusId || c.statusId) : (c.statusId || ''),
    title: 'حالة المشروع',
    showColorPill: true,
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color }))
  });
  const prodPicker = renderCatalogPickerField({
    id: 'cpProductId',
    value: proj ? (proj.productId || '') : '',
    title: 'تحديد نوع المنتج للمشروع من الكتالوج',
    placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...',
    onChange: (pid, node) => {
      const mEl = document.getElementById('cpModel');
      const nmEl = document.getElementById('cpName');
      if (mEl && node) mEl.value = node.name;
      if (nmEl && node && !nmEl.value.trim()) nmEl.value = node.name;
    }
  });
  openModal(proj ? `تعديل مشروع: ${proj.name}` : `إضافة مشروع جديد لـ: ${c.name}`, `
    <div class="space-y-2.5 text-xs">
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">اسم المشروع * (مثلاً: الكافيه / الفيلا / مظلة البوول)</label>
        <input id="cpName" value="${escAttr(proj ? proj.name : '')}" placeholder="مثلاً: مظلة على البوول" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">حالة المشروع</label>
        ${stSelect}
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">المنتج من الكتالوج</label>
        ${prodPicker}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cpModel" value="${escAttr(proj ? (proj.model || '') : '')}" placeholder="تفاصيل الموديل" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cpArea" value="${escAttr(proj ? (proj.projectArea || '') : '')}" placeholder="المساحة (مثلاً: 36 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cpRate" value="${escAttr(proj ? (proj.pricePerM2 || '') : '')}" placeholder="سعر المتر" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cpDiscount" value="${escAttr(proj ? (proj.discount || '') : '')}" placeholder="الخصم" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">إجمالي فاتورة المشروع (جنيه — اختياري)</label>
        <input id="cpInvoice" type="number" inputmode="decimal" step="any" min="0" value="${proj && proj.invoiceAmount ? escAttr(String(proj.invoiceAmount)) : ''}" placeholder="مثلاً: 169000" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <textarea id="cpNotes" rows="2" placeholder="ملاحظات المشروع (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${proj ? escHtml(proj.notes || '') : ''}</textarea>
      <button type="button" onclick="saveClientProject('${escAttr(c.id)}', '${escAttr(proj ? proj.id : '')}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">
        ${proj ? 'حفظ تعديلات المشروع' : 'إضافة المشروع'}
      </button>
      ${proj ? `<button type="button" onclick="deleteClientProject('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="w-full border border-red-300 dark:border-red-900 text-red-600 dark:text-red-400 py-2 rounded-xl font-bold">حذف المشروع وسجل دفعاته</button>` : ''}
    </div>`);
}

function saveClientProject(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const projects = ensureClientProjects(c);
  const name = trimOf('cpName');
  const productId = valOf('cpProductId', '') || null;
  const prodNode = productId && typeof getCatalogNodeById === 'function' ? getCatalogNodeById(productId) : null;
  const model = trimOf('cpModel') || (prodNode ? prodNode.name : '');
  const finalName = name || model;
  if (!finalName) return showToast('اكتب اسم المشروع أو اختر المنتج');

  const invRaw = trimOf('cpInvoice');
  let invNum = null;
  if (invRaw !== '') {
    invNum = parseMoneyAmount(invRaw);
    if (!Number.isFinite(invNum) || invNum < 0) return showToast('أدخل رقم فاتورة صحيحاً');
    if (invNum === 0) invNum = null;
  }

  if (projId) {
    const existing = projects.find(p => p.id === projId);
    if (!existing) return;
    const paidAlready = getProjectPaymentSummary(existing).totalPaid;
    if (paidAlready > 0 && (!invNum || invNum < paidAlready)) {
      return showToast(`مرفوض: إجمالي الفاتورة لا يمكن أن يقل عن المدفوع بالفعل (${formatMoneyEgp(paidAlready)})`);
    }
    existing.name = finalName;
    existing.statusId = valOf('cpStatusId', '');
    existing.productId = productId;
    existing.model = model;
    existing.projectArea = trimOf('cpArea');
    existing.pricePerM2 = trimOf('cpRate');
    existing.discount = trimOf('cpDiscount');
    existing.invoiceAmount = invNum;
    existing.agreedPrice = invNum ? formatMoneyEgp(invNum) : '';
    existing.notes = trimOf('cpNotes');
    existing.updatedAt = Date.now();
    _activeClientProjectId = existing.id;
    _expandedClientProjects.add(existing.id);
  } else {
    const newProj = {
      id: uid('proj'),
      name: finalName,
      statusId: valOf('cpStatusId', c.statusId || ''),
      productId,
      model,
      projectArea: trimOf('cpArea'),
      pricePerM2: trimOf('cpRate'),
      discount: trimOf('cpDiscount'),
      invoiceAmount: invNum,
      agreedPrice: invNum ? formatMoneyEgp(invNum) : '',
      payments: [],
      pricingIds: [],
      portfolioIds: [],
      notes: trimOf('cpNotes'),
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    projects.push(newProj);
    _activeClientProjectId = newProj.id;
    _expandedClientProjects.add(newProj.id);
  }

  syncClientAggregates(c);
  saveData('clients');
  closeModal();
  renderClientDetail(cid);
  showToast(projId ? 'تم تحديث بيانات المشروع' : 'تمت إضافة المشروع بنجاح');
}

function deleteClientProject(cid, projId) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = findClientProject(c, projId);
  confirmAction('حذف مشروع', `هل أنت متأكد من حذف مشروع «${proj ? proj.name : ''}» ودفعاته؟ (الملاحظات المرفقة ستبقى في سجل العميل)`, () => {
    c.projects = ensureClientProjects(c).filter(p => p.id !== projId);
    _expandedClientProjects.delete(projId);
    if (_activeClientProjectId === projId) _activeClientProjectId = 'all';
    syncClientAggregates(c);
    saveData('clients');
    renderClientDetail(cid);
    showToast('تم حذف المشروع');
  });
}

function renderProjectPaymentLogHtml(c, proj) {
  const summary = getProjectPaymentSummary(proj);
  const raw = Array.isArray(proj.payments) ? [...proj.payments] : [];
  const chrono = raw.sort((a, b) => {
    const da = String(a.date || '');
    const db = String(b.date || '');
    if (da !== db) return da.localeCompare(db);
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
  const stageMap = new Map();
  chrono.forEach((p, idx) => stageMap.set(p.id, idx + 1));
  const newestFirst = [...chrono].reverse();

  let remText = '—';
  let remClass = 'text-zinc-600 dark:text-zinc-300';
  if (summary.hasInvoice) {
    if (summary.remaining <= 0) {
      remText = 'خالص ✓';
      remClass = 'text-emerald-600 dark:text-emerald-400';
    } else {
      remText = formatMoneyEgp(summary.remaining);
      remClass = 'text-red-600 dark:text-red-400';
    }
  }

  const rowsHtml = newestFirst.length ? newestFirst.map(p => {
    const stageNum = stageMap.get(p.id) || 1;
    const friendlyDate = (typeof formatDateFriendlyAr === 'function' && p.date) ? formatDateFriendlyAr(p.date) : (p.date || '');
    return `
      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700/80 rounded-xl p-2 space-y-1">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 flex-wrap min-w-0">
            <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-zinc-900 dark:bg-zinc-700 text-white">مرحلة #${stageNum}</span>
            <span class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">${escHtml(formatMoneyEgp(parseMoneyAmount(p.amount) || 0))}</span>
            ${p.method ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300">${escHtml(p.method)}</span>` : ''}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="openClientPaymentModal('${escAttr(c.id)}', '${escAttr(proj.id)}', '${escAttr(p.id)}')" title="تعديل الدفعة" class="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button type="button" onclick="deleteClientPayment('${escAttr(c.id)}', '${escAttr(proj.id)}', '${escAttr(p.id)}')" title="حذف الدفعة" class="p-1 text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>
        <div class="text-[10px] text-zinc-500 dark:text-zinc-400">📅 ${escHtml(friendlyDate || p.date || 'غير محدد')}</div>
        ${p.note ? `<div class="text-[11px] text-zinc-700 dark:text-zinc-200 bg-white dark:bg-zinc-900 px-2 py-1 rounded-lg border border-zinc-200/70 dark:border-zinc-700 whitespace-pre-wrap">${escHtml(p.note)}</div>` : ''}
      </div>`;
  }).join('') : `
    <div class="text-center py-3 text-[11px] text-zinc-400 bg-zinc-50/80 dark:bg-zinc-800/40 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-700">
      لم تُسجل دفعات لهذا المشروع بعد
    </div>`;

  const canAddPayment = !summary.hasInvoice || summary.remaining > 0;

  return `
    <div class="border-t border-zinc-200/80 dark:border-zinc-700/80 pt-2.5 space-y-2 text-xs">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="font-extrabold font-display flex items-center gap-1.5 text-[11px]">
          <i data-lucide="wallet" class="w-3.5 h-3.5 text-emerald-600"></i> سجل دفعات: ${escHtml(proj.name)}
        </span>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="openClientInvoiceModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold hover:border-red-500">
            تعديل الفاتورة
          </button>
          ${canAddPayment ? `
            <button type="button" onclick="openClientPaymentModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold flex items-center gap-1">
              <i data-lucide="plus" class="w-3 h-3"></i> دفعة جديدة
            </button>` : '<span class="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">مسددة بالكامل ✓</span>'}
        </div>
      </div>

      <div class="grid grid-cols-3 gap-1.5 text-center">
        <button type="button" onclick="openClientInvoiceModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="bg-zinc-50 dark:bg-zinc-800/80 p-2 rounded-xl border border-zinc-200/80 dark:border-zinc-700/70 hover:border-red-400">
          <div class="text-[9px] text-zinc-400">الفاتورة</div>
          <div class="font-extrabold mt-0.5 truncate text-[11px]">${summary.hasInvoice ? escHtml(formatMoneyEgp(summary.invoice)) : 'غير محدد'}</div>
        </button>
        <div class="bg-emerald-50/70 dark:bg-emerald-950/30 p-2 rounded-xl border border-emerald-200/70 dark:border-emerald-900/60">
          <div class="text-[9px] text-emerald-700 dark:text-emerald-400">المدفوع</div>
          <div class="font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 truncate text-[11px]">${escHtml(formatMoneyEgp(summary.totalPaid))}</div>
        </div>
        <div class="bg-zinc-50 dark:bg-zinc-800/80 p-2 rounded-xl border border-zinc-200/80 dark:border-zinc-700/70">
          <div class="text-[9px] text-zinc-400">المتبقي</div>
          <div class="font-extrabold mt-0.5 truncate text-[11px] ${remClass}">${escHtml(remText)}</div>
        </div>
      </div>

      ${summary.hasInvoice ? `
        <div class="space-y-1">
          <div class="flex items-center justify-between text-[10px] font-bold text-zinc-500">
            <span>نسبة السداد: ${summary.pct}%</span>
            <span>${summary.count} ${summary.count === 1 ? 'مرحلة' : 'مراحل'}</span>
          </div>
          <div class="w-full h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
            <div class="h-full rounded-full ${summary.pct >= 100 ? 'bg-emerald-500' : 'bg-red-600'} transition-all" style="width:${summary.pct}%"></div>
          </div>
        </div>` : ''}

      <div class="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">${rowsHtml}</div>

      ${(summary.count > 0 || summary.hasInvoice) ? `
        <div class="flex justify-end">
          <button type="button" onclick="shareClientPaymentStatementWhatsApp('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1">
            <i data-lucide="message-circle" class="w-3.5 h-3.5"></i> كشف حساب واتساب بيزنس
          </button>
        </div>` : ''}
    </div>`;
}

function openClientInvoiceModal(cid, projId) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  const summary = getProjectPaymentSummary(proj);
  openModal(`فاتورة مشروع: ${proj.name}`, `
    <div class="space-y-3 text-xs">
      ${summary.totalPaid > 0 ? `<div class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 rounded-xl">المدفوع حالياً: ${escHtml(formatMoneyEgp(summary.totalPaid))} (لا يمكن جعل الفاتورة أقل من هذا المبلغ)</div>` : ''}
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">إجمالي الفاتورة المستحقة للمشروع (جنيه)</label>
        <input id="invAmtInput" type="number" inputmode="decimal" step="any" min="${summary.totalPaid}" value="${summary.hasInvoice ? summary.invoice : ''}" placeholder="مثلاً: 169000" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      </div>
      <button type="button" onclick="calcInvoiceFromClientFields('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="w-full py-2 px-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold text-[11px] hover:border-red-500">
        حساب تلقائي من بيانات المشروع (المساحة × سعر المتر - الخصم)
      </button>
      <button type="button" onclick="saveClientInvoiceAmount('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ إجمالي الفاتورة</button>
    </div>`);
}

function calcInvoiceFromClientFields(cid, projId) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!proj) return;
  const area = parseAreaM2(proj.projectArea);
  const rate = parseMoneyAmount(proj.pricePerM2);
  const disc = parseMoneyAmount(proj.discount);
  if (!Number.isFinite(area) || area <= 0 || !Number.isFinite(rate) || rate <= 0) {
    return showToast('أدخل المساحة وسعر المتر في بيانات المشروع أولاً');
  }
  const total = Math.max(0, Math.round(area * rate - (Number.isFinite(disc) && disc > 0 ? disc : 0)));
  const inp = document.getElementById('invAmtInput');
  if (inp) inp.value = total;
  showToast(`تم الحساب: ${formatMoneyEgp(total)}`);
}

function saveClientInvoiceAmount(cid, projId) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  const summary = getProjectPaymentSummary(proj);
  const raw = valOf('invAmtInput').trim();
  if (!raw) {
    if (summary.totalPaid > 0) {
      return showToast(`مرفوض: توجد دفعات مسجلة بقيمة ${formatMoneyEgp(summary.totalPaid)} — لا يمكن مسح الفاتورة`);
    }
    proj.invoiceAmount = null;
    proj.agreedPrice = '';
  } else {
    const val = parseMoneyAmount(raw);
    if (!Number.isFinite(val) || val <= 0) return showToast('أدخل رقماً موجباً صحيحاً للفاتورة');
    if (val < summary.totalPaid) {
      return showToast(`مرفوض: لا يمكن جعل الفاتورة أقل من إجمالي المدفوع بالفعل (${formatMoneyEgp(summary.totalPaid)})`);
    }
    proj.invoiceAmount = val;
    proj.agreedPrice = formatMoneyEgp(val);
  }
  proj.updatedAt = Date.now();
  syncClientAggregates(c);
  saveData('clients');
  closeModal();
  renderClientDetail(cid);
  showToast('تم تحديث فاتورة المشروع');
}

function openClientPaymentModal(cid, projId, paymentId = null) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  const p = paymentId ? (proj.payments || []).find(x => x.id === paymentId) : null;
  const summary = getProjectPaymentSummary(proj);

  let otherPaid = 0;
  (proj.payments || []).forEach(x => {
    if (paymentId && x.id === paymentId) return;
    const a = parseMoneyAmount(x.amount);
    if (Number.isFinite(a) && a > 0) otherPaid += a;
  });

  if (summary.hasInvoice && summary.invoice - otherPaid <= 0 && !p) {
    return showToast('تم سداد كامل الفاتورة المستحقة لهذا المشروع بالفعل');
  }

  const maxAllowed = summary.hasInvoice ? Math.max(0, summary.invoice - otherPaid) : 0;
  const todayStr = typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10);
  const methodSelect = renderCustomSelect({
    id: 'payMethod',
    value: p ? (p.method || PAYMENT_METHODS[0]) : PAYMENT_METHODS[0],
    title: 'طريقة الدفع',
    options: PAYMENT_METHODS.map(m => ({ value: m, label: m }))
  });

  openModal(p ? `تعديل دفعة (${proj.name})` : `إضافة دفعة: ${proj.name}`, `
    <div class="space-y-3 text-xs">
      ${!summary.hasInvoice ? `
        <div class="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl p-2.5 space-y-1.5">
          <div class="text-[11px] font-bold text-amber-800 dark:text-amber-300">إجمالي فاتورة المشروع مطلوب لتسجيل الدفعات *</div>
          <input id="payInvOpt" type="number" inputmode="decimal" step="any" min="1" placeholder="إجمالي الفاتورة المستحقة (مثلاً: 169000)" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-lg text-xs font-bold" oninput="updatePaymentPreviewHint('${escAttr(cid)}', '${escAttr(proj.id)}', '${escAttr(paymentId || '')}')" />
        </div>` : `
        <div class="flex items-center justify-between gap-2 bg-zinc-100 dark:bg-zinc-800 px-3 py-2 rounded-xl text-[11px]">
          <span class="font-bold">المتبقي المسموح سداده: <strong class="text-red-600 dark:text-red-400">${escHtml(formatMoneyEgp(maxAllowed))}</strong></span>
          ${maxAllowed > 0 ? `<button type="button" onclick="fillFullRemainingPayment('${escAttr(String(maxAllowed))}')" class="px-2 py-1 rounded-lg bg-emerald-600 text-white font-extrabold text-[10px]">سداد الكل</button>` : ''}
        </div>`}
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">المبلغ المدفوع (جنيه) *</label>
          <input id="payAmount" type="number" inputmode="decimal" step="any" min="0.01" ${summary.hasInvoice ? `max="${maxAllowed}"` : ''} value="${p ? escAttr(String(p.amount)) : ''}" placeholder="مثلاً: 50000" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" oninput="updatePaymentPreviewHint('${escAttr(cid)}', '${escAttr(proj.id)}', '${escAttr(paymentId || '')}')" />
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">تاريخ الدفع *</label>
          <input id="payDate" type="date" value="${escAttr((p && p.date) || todayStr)}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        </div>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">وسيلة الدفع</label>
        ${methodSelect}
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">ملاحظة المرحلة</label>
        <textarea id="payNote" rows="2" placeholder="مثلاً: دفعة تعاقد 50% / عند نزول الحديد / شيك مستحق في..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${p ? escHtml(p.note || '') : ''}</textarea>
      </div>
      ${!p ? `
        <label class="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer">
          <input id="payAddLogChk" type="checkbox" checked class="rounded accent-red-600" />
          <span>إظهار إشعار الدفعة أيضاً في الملاحظات</span>
        </label>` : ''}
      <div id="payPreviewHint" class="text-[11px] font-bold px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"></div>
      <button type="button" onclick="saveClientPayment('${escAttr(c.id)}', '${escAttr(proj.id)}', '${escAttr(paymentId || '')}')" class="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-bold">
        ${p ? 'حفظ تعديل الدفعة' : 'تسجيل الدفعة'}
      </button>
    </div>`);
  updatePaymentPreviewHint(cid, proj.id, paymentId || '');
}

function fillFullRemainingPayment(valStr) {
  const inp = document.getElementById('payAmount');
  if (!inp) return;
  inp.value = valStr;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
}

function updatePaymentPreviewHint(cid, projId, editingPayId = '') {
  const hint = document.getElementById('payPreviewHint');
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!hint || !proj) return;
  const baseSum = getProjectPaymentSummary(proj);
  const optInvEl = document.getElementById('payInvOpt');
  const optInv = optInvEl ? parseMoneyAmount(optInvEl.value) : NaN;
  const inv = baseSum.hasInvoice ? baseSum.invoice : (Number.isFinite(optInv) && optInv > 0 ? optInv : 0);

  let otherPaid = 0;
  (proj.payments || []).forEach(x => {
    if (editingPayId && x.id === editingPayId) return;
    const a = parseMoneyAmount(x.amount);
    if (Number.isFinite(a) && a > 0) otherPaid += a;
  });
  const curAmt = parseMoneyAmount(valOf('payAmount'));
  const paidNum = Number.isFinite(curAmt) && curAmt > 0 ? curAmt : 0;

  if (inv > 0) {
    const maxAllowed = Math.max(0, inv - otherPaid);
    if (paidNum > maxAllowed + 0.0001) {
      hint.className = 'text-[11px] font-extrabold px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-900 text-red-700 dark:text-red-300';
      hint.textContent = `مرفوض: المبلغ (${formatMoneyEgp(paidNum)}) أكبر من المستحق للشركة (${formatMoneyEgp(maxAllowed)})`;
      return;
    }
    const newTotalPaid = otherPaid + paidNum;
    const newRem = Math.max(0, inv - newTotalPaid);
    hint.className = 'text-[11px] font-bold px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200';
    hint.textContent = `بعد الحفظ: إجمالي المدفوع ${formatMoneyEgp(newTotalPaid)} • المتبقي ${newRem <= 0 ? 'خالص ✓' : formatMoneyEgp(newRem)}`;
  } else {
    hint.className = 'text-[11px] font-bold px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300';
    hint.textContent = 'أدخل إجمالي الفاتورة أولاً للتحقق من عدم تجاوز المستحق';
  }
}

function saveClientPayment(cid, projId, paymentId = '') {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  const amt = parseMoneyAmount(valOf('payAmount'));
  if (!Number.isFinite(amt) || amt <= 0) return showToast('أدخل مبلغ الدفعة بشكل صحيح');

  const summary = getProjectPaymentSummary(proj);
  let invoiceVal = summary.hasInvoice ? summary.invoice : 0;
  const optInvEl = document.getElementById('payInvOpt');
  if (!summary.hasInvoice) {
    const optInv = optInvEl ? parseMoneyAmount(optInvEl.value) : NaN;
    if (!Number.isFinite(optInv) || optInv <= 0) {
      return showToast('أدخل إجمالي فاتورة المشروع أولاً (لا يمكن تسجيل دفعة بدون فاتورة)');
    }
    invoiceVal = optInv;
  }

  let otherPaid = 0;
  (proj.payments || []).forEach(x => {
    if (paymentId && x.id === paymentId) return;
    const a = parseMoneyAmount(x.amount);
    if (Number.isFinite(a) && a > 0) otherPaid += a;
  });
  const maxAllowed = Math.max(0, invoiceVal - otherPaid);

  if (maxAllowed <= 0) {
    return showToast(`تم سداد كامل الفاتورة بالفعل (${formatMoneyEgp(invoiceVal)})`);
  }
  if (amt > maxAllowed + 0.0001) {
    return showToast(`مرفوض: لا يمكن دفع مبلغ أكبر من المتبقي المستحق للشركة (${formatMoneyEgp(maxAllowed)})`);
  }

  if (!summary.hasInvoice) {
    proj.invoiceAmount = invoiceVal;
    proj.agreedPrice = formatMoneyEgp(invoiceVal);
  }

  const dateVal = trimOf('payDate') || (typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10));
  const methodVal = valOf('payMethod') || PAYMENT_METHODS[0];
  const noteVal = trimOf('payNote');

  proj.payments = Array.isArray(proj.payments) ? proj.payments : [];
  if (paymentId) {
    const idx = proj.payments.findIndex(x => x.id === paymentId);
    if (idx !== -1) {
      proj.payments[idx] = {
        ...proj.payments[idx],
        amount: amt,
        date: dateVal,
        method: methodVal,
        note: noteVal,
        updatedAt: Date.now()
      };
    }
  } else {
    proj.payments.push({
      id: uid('pay'),
      amount: amt,
      date: dateVal,
      method: methodVal,
      note: noteVal,
      createdAt: Date.now()
    });
    const addLogChk = document.getElementById('payAddLogChk');
    if (addLogChk && addLogChk.checked) {
      const remAfter = Math.max(0, maxAllowed - amt);
      appendClientLogEntry(cid, {
        type: 'text',
        projectId: proj.id,
        deferSave: true,
        text: `💰 دفعة مسددة (${proj.name}): ${formatMoneyEgp(amt)} (${methodVal}) بتاريخ ${dateVal}${noteVal ? '\nملاحظة: ' + noteVal : ''}\nالمتبقي: ${remAfter <= 0 ? 'خالص ✓' : formatMoneyEgp(remAfter)}`
      }, '', true);
    }
  }

  proj.updatedAt = Date.now();
  syncClientAggregates(c);
  saveData('clients');
  closeModal();
  renderClientDetail(cid);
  showToast(paymentId ? 'تم تحديث بيانات الدفعة' : 'تم تسجيل الدفعة في حساب المشروع');
}

function deleteClientPayment(cid, projId, paymentId) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  confirmAction('حذف دفعة', 'هل تريد حذف هذه المرحلة من سجل الدفعات؟', () => {
    proj.payments = (proj.payments || []).filter(p => p.id !== paymentId);
    proj.updatedAt = Date.now();
    syncClientAggregates(c);
    saveData('clients');
    renderClientDetail(cid);
    showToast('تم حذف الدفعة');
  });
}

function shareClientPaymentStatementWhatsApp(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const s = proj ? getProjectPaymentSummary(proj) : getClientPaymentSummary(c);
  const paymentsList = proj ? (proj.payments || []) : (c.payments || []);
  const chrono = [...paymentsList].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.createdAt || 0) - (b.createdAt || 0));
  let msg = `*ملخص حساب العميل — الفاروق إيجيبت*\n`;
  msg += `👤 *العميل:* ${c.name}\n`;
  if (proj) msg += `📁 *المشروع:* ${proj.name}\n`;
  if (s.hasInvoice) msg += `📄 *إجمالي الفاتورة:* ${formatMoneyEgp(s.invoice)}\n`;
  msg += `✅ *إجمالي المدفوع:* ${formatMoneyEgp(s.totalPaid)}\n`;
  if (s.hasInvoice) {
    msg += `⏳ *المتبقي:* ${s.remaining <= 0 ? 'مسدد بالكامل ✓' : formatMoneyEgp(s.remaining)}\n`;
  }
  if (chrono.length) {
    msg += `\n*تفاصيل الدفعات:*\n`;
    chrono.forEach((p, idx) => {
      msg += `${idx + 1}. ${formatMoneyEgp(parseMoneyAmount(p.amount) || 0)} (${p.method || 'كاش'}) — بتاريخ ${p.date || '-'}`;
      if (p.note) msg += `\n   ملاحظة: ${p.note}`;
      msg += `\n`;
    });
  }
  openWhatsAppBusiness(c.phone || '', msg.trim(), null);
}

/* ==================== OFFICE QUOTE REQUEST (طلب تسعير لمدير المكتب) ==================== */
let _qrDraft = null;

function getSavedOfficeWhatsApp() {
  try { return localStorage.getItem('elfarouk_office_wa') || ''; } catch (e) { return ''; }
}

function setSavedOfficeWhatsApp(val) {
  try { localStorage.setItem('elfarouk_office_wa', String(val || '').trim()); } catch (e) {}
  if (typeof idbSetMeta === 'function') {
    idbSetMeta('officeWaPhone', String(val || '').trim()).catch(() => {});
  }
}

function openOfficeQuoteRequestModal(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const projects = ensureClientProjects(c);
  const targetProjId = projId || (_activeClientProjectId !== 'all' ? _activeClientProjectId : '') || (projects[0] ? projects[0].id : '');
  const proj = targetProjId ? findClientProject(c, targetProjId) : null;
  const srcObj = proj || c;
  const summary = proj ? getProjectPaymentSummary(proj) : getClientPaymentSummary(c);

  const areaNum = parseAreaM2(srcObj.projectArea);
  const invNum = summary.hasInvoice ? summary.invoice : NaN;
  const existingRate = parseMoneyAmount(srcObj.pricePerM2);
  let initialRate = '';
  if (Number.isFinite(invNum) && invNum > 0 && Number.isFinite(areaNum) && areaNum > 0) {
    initialRate = String(Math.round((invNum / areaNum) * 100) / 100);
  } else if (Number.isFinite(existingRate) && existingRate > 0) {
    initialRate = String(existingRate);
  }

  const linkedProdNode = (srcObj.productId && typeof getCatalogNodeById === 'function') ? getCatalogNodeById(srcObj.productId) : null;
  const defaultProdLabel = linkedProdNode
    ? (typeof getCatalogPathText === 'function' ? getCatalogPathText(linkedProdNode.id) : linkedProdNode.name)
    : (srcObj.model || '');

  const clientImages = getSortedClientMediaLogs(c).filter(m => m.kind === 'image');
  _qrDraft = {
    clientId: cid,
    projectId: proj ? proj.id : '',
    clientImages,
    showAllThumbs: false,
    selectedMedia: null,
    isNewlyAddedMedia: false,
    userEditedRate: !(Number.isFinite(invNum) && invNum > 0 && Number.isFinite(areaNum) && areaNum > 0) && !!initialRate
  };

  const projSwitchHtml = projects.length > 1 ? `
    <div>
      <label class="block text-[11px] font-bold text-zinc-500 mb-1">المشروع المطلوب تسعيره لهذا العميل</label>
      ${renderCustomSelect({
        id: 'qrProjSel',
        value: proj ? proj.id : '',
        title: 'اختر المشروع لتعبئة بياناته',
        options: projects.map(p => ({ value: p.id, label: p.name, emoji: '📁' })),
        onChange: (newPid) => {
          closeModal();
          openOfficeQuoteRequestModal(cid, newPid);
        }
      })}
    </div>` : '';

  const productPickerHtml = renderCatalogPickerField({
    id: 'qrProductId',
    value: srcObj.productId || '',
    title: 'اختيار المنتج المطلوب تسعيره',
    placeholder: 'اختر المنتج من الكتالوج (مجلد بمجلد)...',
    onChange: (pid, node) => {
      const txtEl = document.getElementById('qrProductText');
      if (txtEl && node) {
        txtEl.value = typeof getCatalogPathText === 'function' ? getCatalogPathText(node.id) : node.name;
      }
    }
  });

  openModal('طلب تسعير لمدير المكتب (واتساب بيزنس)', `
    <div class="space-y-2.5 text-xs">
      <div class="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-2.5 text-[11px] text-blue-800 dark:text-blue-200 leading-relaxed">
        بيانات العميل تُجهز تلقائياً لإرسال طلب التسعير لمدير المكتب عبر واتساب بيزنس فقط.
      </div>

      ${projSwitchHtml}

      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">1. اسم العميل *</label>
          <input id="qrName" value="${escAttr(c.name || '')}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">2. رقم هاتفه *</label>
          <input id="qrPhone" type="tel" value="${escAttr(c.phone || '')}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        </div>
      </div>

      <div class="space-y-1.5">
        <label class="block text-[11px] font-bold text-zinc-500">3. المنتج المراد *</label>
        ${productPickerHtml}
        <input id="qrProductText" value="${escAttr(defaultProdLabel)}" placeholder="اسم / مواصفة المنتج المطلوب..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>

      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 space-y-2">
        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="block text-[11px] font-bold text-zinc-500 mb-1">4. المساحة بالمتر المربع (م²)</label>
            <input id="qrArea" type="number" inputmode="decimal" step="any" min="0" value="${Number.isFinite(areaNum) && areaNum > 0 ? areaNum : ''}" placeholder="مثلاً: 36" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-bold" oninput="recalcQuotePricePerM2(false)" />
          </div>
          <div>
            <label class="block text-[11px] font-bold text-zinc-500 mb-1">إجمالي الفاتورة المرجعي (اختياري)</label>
            <input id="qrInvoiceRef" type="number" inputmode="decimal" step="any" min="0" value="${Number.isFinite(invNum) && invNum > 0 ? invNum : ''}" placeholder="مثلاً: 169000" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl" oninput="recalcQuotePricePerM2(false)" />
          </div>
        </div>
        <div>
          <div class="flex items-center justify-between gap-2 mb-1">
            <label class="text-[11px] font-bold text-zinc-500">5. سعر المتر الواحد (الفاتورة ÷ الأمتار)</label>
            <button type="button" onclick="recalcQuotePricePerM2(true)" class="text-[10px] font-extrabold text-red-600 hover:underline">÷ احسب من الفاتورة</button>
          </div>
          <input id="qrPricePerM2" type="number" inputmode="decimal" step="any" min="0" value="${escAttr(initialRate)}" placeholder="يُحسب تلقائياً أو أدخله يدوياً" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-extrabold text-red-600 dark:text-red-400" oninput="if(_qrDraft) _qrDraft.userEditedRate = true; updateQuoteRateHint();" />
          <div id="qrRateFormulaHint" class="text-[10px] text-zinc-500 mt-1"></div>
        </div>
      </div>

      <div class="space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <label class="text-[11px] font-bold text-zinc-500">6. صورة معينة (اختياري)</label>
          <div class="flex items-center gap-1.5">
            <button type="button" onclick="pickQuoteRequestMedia('camera')" class="px-2 py-1 rounded-lg bg-zinc-900 text-white text-[10px] font-bold">+ كاميرا</button>
            <button type="button" onclick="pickQuoteRequestMedia('gallery')" class="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-[10px] font-bold">+ معرض</button>
          </div>
        </div>
        <div id="qrMediaPreview" class="space-y-1.5"></div>
        <label id="qrSaveMediaWrap" class="hidden items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer pt-0.5">
          <input id="qrSaveNewMediaChk" type="checkbox" checked class="rounded accent-red-600" />
          <span>حفظ الصورة الملتقطة أيضاً في سجل العميل</span>
        </label>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">7. خصم (اختياري)</label>
          <input id="qrDiscount" value="${escAttr(srcObj.discount || '')}" placeholder="مثلاً: 5,000 ج أو بدون" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">رقم واتساب بيزنس لمدير المكتب</label>
          <input id="qrOfficeWa" type="tel" value="${escAttr(getSavedOfficeWhatsApp())}" placeholder="اختياري (أو اختر المحادثة يدوياً)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        </div>
      </div>

      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">8. تفاصيل إضافية (اختياري)</label>
        <textarea id="qrDetails" rows="3" placeholder="اكتب المقاسات الدقيقة، اللون، نوع التثبيت، موتور، نقل..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${proj && proj.notes ? escHtml(proj.notes) : ''}</textarea>
      </div>

      <label class="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer">
        <input id="qrSaveLogChk" type="checkbox" checked class="rounded accent-red-600" />
        <span>حفظ إشعار بإرسال طلب التسعير في سجل متابعات العميل</span>
      </label>

      <div class="flex gap-2 pt-1">
        <button type="button" onclick="sendOfficeQuoteRequestWhatsApp('${escAttr(c.id)}')" class="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-xl font-extrabold flex items-center justify-center gap-1.5 shadow-sm">
          <i data-lucide="message-circle" class="w-4 h-4"></i> إرسال لمدير المكتب (واتساب بيزنس)
        </button>
      </div>
    </div>`);

  updateQuoteRateHint();
  renderQuoteRequestMediaPreview();
  const modalBox = document.getElementById('modalBody');
  if (modalBox) renderLucide(modalBox);
}

function showAllQuoteRequestThumbs() {
  if (!_qrDraft) return;
  _qrDraft.showAllThumbs = true;
  renderQuoteRequestMediaPreview();
}

function updateQuoteRateHint() {
  const hintEl = document.getElementById('qrRateFormulaHint');
  if (!hintEl) return;
  const inv = parseMoneyAmount(valOf('qrInvoiceRef'));
  const area = parseAreaM2(valOf('qrArea'));
  const rate = parseMoneyAmount(valOf('qrPricePerM2'));
  if (Number.isFinite(inv) && inv > 0 && Number.isFinite(area) && area > 0) {
    const computed = Math.round((inv / area) * 100) / 100;
    hintEl.textContent = `الحساب: ${formatMoneyEgp(inv, false)} ÷ ${area} م² = ${formatMoneyEgp(computed)} / م²`;
  } else if (Number.isFinite(rate) && rate > 0 && Number.isFinite(area) && area > 0) {
    hintEl.textContent = `التقدير: ${area} م² × ${formatMoneyEgp(rate, false)} = ${formatMoneyEgp(area * rate)}`;
  } else {
    hintEl.textContent = 'أدخل الفاتورة والمساحة لحساب سعر المتر تلقائياً، أو اكتب السعر يدوياً';
  }
}

function recalcQuotePricePerM2(force = false) {
  const rateEl = document.getElementById('qrPricePerM2');
  if (!rateEl) return;
  if (_qrDraft && _qrDraft.userEditedRate && !force && rateEl.value.trim() !== '') {
    updateQuoteRateHint();
    return;
  }
  const inv = parseMoneyAmount(valOf('qrInvoiceRef'));
  const area = parseAreaM2(valOf('qrArea'));
  if (Number.isFinite(inv) && inv > 0 && Number.isFinite(area) && area > 0) {
    const computed = Math.round((inv / area) * 100) / 100;
    rateEl.value = String(computed);
    if (force && _qrDraft) _qrDraft.userEditedRate = false;
  } else if (force) {
    showToast('أدخل إجمالي الفاتورة والمساحة لحساب سعر المتر');
  }
  updateQuoteRateHint();
}

function renderQuoteRequestMediaPreview() {
  const wrap = document.getElementById('qrMediaPreview');
  const saveWrap = document.getElementById('qrSaveMediaWrap');
  if (!wrap || !_qrDraft) return;

  const sel = _qrDraft.selectedMedia;
  const allThumbs = _qrDraft.clientImages || [];
  const cap = _qrDraft.showAllThumbs ? allThumbs.length : 24;
  const thumbs = allThumbs.slice(0, cap);
  let html = '';

  if (sel) {
    html += `
      <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
        <div class="flex items-center gap-2 min-w-0">
          ${(sel.filePath || sel.blobKey || sel.dataUrl)
            ? buildMediaThumbImgTag(sel, 'w-11 h-11 rounded-lg object-cover bg-zinc-200 shrink-0')
            : ''}
          <div class="min-w-0">
            <div class="font-bold text-emerald-800 dark:text-emerald-300 truncate">${escHtml(sel.name || 'صورة مختارة للإرسال')}</div>
            <div class="text-[10px] text-emerald-600 dark:text-emerald-400">ستُرفق مع طلب التسعير في واتساب بيزنس</div>
          </div>
        </div>
        <button type="button" onclick="clearQuoteRequestMedia()" class="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border text-[10px] font-bold text-red-600 shrink-0">إزالة</button>
      </div>`;
  }

  if (thumbs.length) {
    html += `<div class="text-[10px] font-bold text-zinc-400">أو اختر من صور العميل (${allThumbs.length}):</div>
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        ${thumbs.map((m, idx) => {
          const isAct = sel && ((sel.id && m.id === sel.id) || (sel.filePath && m.filePath === sel.filePath));
          return `
            <button type="button" onclick="selectExistingQuoteMedia(${idx})" class="w-14 h-14 rounded-xl overflow-hidden border-2 ${isAct ? 'border-emerald-500 ring-2 ring-emerald-400/40' : 'border-zinc-200 dark:border-zinc-700'} shrink-0 bg-zinc-100 dark:bg-zinc-800">
              ${buildMediaThumbImgTag(m, 'w-full h-full object-cover')}
            </button>`;
        }).join('')}
        ${(!_qrDraft.showAllThumbs && allThumbs.length > 24) ? `<button type="button" onclick="showAllQuoteRequestThumbs()" class="px-3 h-14 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-[10px] font-extrabold shrink-0">+${allThumbs.length - 24}</button>` : ''}
      </div>`;
  } else if (!sel) {
    html += `<div class="text-[11px] text-zinc-400 bg-zinc-50 dark:bg-zinc-800/60 px-2.5 py-2 rounded-xl border border-dashed border-zinc-200 dark:border-zinc-700">اختياري: التقط صورة أو اختر من المعرض</div>`;
  }

  wrap.innerHTML = html;
  if (saveWrap) {
    if (_qrDraft.isNewlyAddedMedia && sel) {
      saveWrap.classList.remove('hidden');
      saveWrap.classList.add('flex');
    } else {
      saveWrap.classList.add('hidden');
      saveWrap.classList.remove('flex');
    }
  }
  hydrateAllVisibleThumbs(wrap);
}

function selectExistingQuoteMedia(idx) {
  if (!_qrDraft || !_qrDraft.clientImages || !_qrDraft.clientImages[idx]) return;
  _qrDraft.selectedMedia = _qrDraft.clientImages[idx];
  _qrDraft.isNewlyAddedMedia = false;
  renderQuoteRequestMediaPreview();
}

function clearQuoteRequestMedia() {
  if (!_qrDraft) return;
  _qrDraft.selectedMedia = null;
  _qrDraft.isNewlyAddedMedia = false;
  renderQuoteRequestMediaPreview();
}

async function pickQuoteRequestMedia(mode) {
  if (!_qrDraft) return;
  const native = getNativePlugin();
  if (native) {
    try {
      let item = null;
      if (mode === 'camera') {
        const res = await native.capturePhoto();
        if (res && !res.cancelled) item = res;
      } else {
        const res = await native.pickMedia({ kind: 'image', multiple: false });
        if (res && !res.cancelled && Array.isArray(res.items) && res.items.length) item = res.items[0];
      }
      if (!item) return;
      if (item.streamUrl && item.filePath) cacheStreamUrl(item.filePath, item.streamUrl);
      if (item.thumbStreamUrl && item.thumbPath) cacheStreamUrl(item.thumbPath, item.thumbStreamUrl);
      _qrDraft.selectedMedia = {
        id: uid('qimg'),
        kind: 'image',
        name: item.name || `quote_${Date.now()}.jpg`,
        filePath: item.filePath || '',
        thumbPath: item.thumbPath || '',
        size: Number(item.size) || 0,
        mimeType: item.mimeType || 'image/jpeg',
        streamUrl: item.streamUrl || '',
        thumbStreamUrl: item.thumbStreamUrl || ''
      };
      _qrDraft.isNewlyAddedMedia = true;
      renderQuoteRequestMediaPreview();
      return;
    } catch (e) {
      showToast((e && e.message) ? e.message : 'تعذر اختيار الصورة');
      return;
    }
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (mode === 'camera') input.setAttribute('capture', 'environment');
  input.onchange = async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file || !_qrDraft) return;
    const key = uid('qimg');
    const fullBlob = await compressImageBlob(file, 1600, 0.84);
    const thumbBlob = await compressImageBlob(file, 360, 0.72);
    const savedFull = await saveMediaBinary(key, fullBlob, 'jpg', 'media');
    const savedThumb = await saveMediaBinary(`${key}_thumb`, thumbBlob, 'jpg', 'media/thumbs');
    _qrDraft.selectedMedia = {
      id: key,
      kind: 'image',
      name: file.name || `${key}.jpg`,
      filePath: savedFull.filePath,
      thumbPath: savedThumb.filePath,
      blobKey: savedFull.blobKey,
      thumbBlobKey: savedThumb.blobKey,
      size: savedFull.size || fullBlob.size,
      mimeType: 'image/jpeg'
    };
    _qrDraft.isNewlyAddedMedia = true;
    renderQuoteRequestMediaPreview();
  };
  input.click();
}

function buildOfficeQuoteRequestText(data) {
  let msg = `*📋 طلب تسعير — الفاروق إيجيبت*\n`;
  msg += `━━━━━━━━━━━━━━\n`;
  msg += `1️⃣ *اسم العميل:* ${data.name}\n`;
  msg += `2️⃣ *رقم الهاتف:* ${data.phone || 'غير مسجل'}\n`;
  if (data.projectName) msg += `📁 *المشروع:* ${data.projectName}\n`;
  msg += `3️⃣ *المنتج المراد:* ${data.productText || 'غير محدد'}\n`;
  msg += `4️⃣ *المساحة:* ${data.areaText || 'غير محددة'}\n`;
  msg += `5️⃣ *سعر المتر الواحد:* ${data.rateText || 'مطلوب تسعير من المكتب'}\n`;
  if (data.invoiceText) msg += `📄 *إجمالي مرجعي:* ${data.invoiceText}\n`;
  if (data.hasMedia) msg += `6️⃣ *صورة مرفقة:* مرفقة مع الرسالة 📷\n`;
  if (data.discount) msg += `7️⃣ *الخصم المطلوب:* ${data.discount}\n`;
  if (data.details) msg += `8️⃣ *تفاصيل إضافية:*\n${data.details}\n`;
  return msg.trim();
}

async function sendOfficeQuoteRequestWhatsApp(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const projId = _qrDraft ? _qrDraft.projectId : '';
  const proj = projId ? findClientProject(c, projId) : null;
  const name = trimOf('qrName') || c.name;
  const phone = trimOf('qrPhone') || c.phone || '';
  const productText = trimOf('qrProductText') || (proj ? proj.model : c.model) || 'غير محدد';
  const areaNum = parseAreaM2(valOf('qrArea'));
  const invNum = parseMoneyAmount(valOf('qrInvoiceRef'));
  const rateNum = parseMoneyAmount(valOf('qrPricePerM2'));
  const discount = trimOf('qrDiscount');
  const details = trimOf('qrDetails');
  const officeWa = trimOf('qrOfficeWa');

  if (!name) return showToast('أدخل اسم العميل أولاً');
  if (!productText) return showToast('اختر أو اكتب المنتج المراد');

  setSavedOfficeWhatsApp(officeWa);

  const areaText = Number.isFinite(areaNum) && areaNum > 0 ? `${areaNum} م²` : trimOf('qrArea');
  const rateText = Number.isFinite(rateNum) && rateNum > 0 ? formatMoneyEgp(rateNum) : '';
  const invoiceText = Number.isFinite(invNum) && invNum > 0 ? formatMoneyEgp(invNum) : '';
  const mediaItem = _qrDraft ? _qrDraft.selectedMedia : null;

  const text = buildOfficeQuoteRequestText({
    name,
    phone,
    projectName: proj ? proj.name : '',
    productText,
    areaText,
    rateText,
    invoiceText,
    hasMedia: !!mediaItem,
    discount,
    details
  });

  const saveNewMediaChk = document.getElementById('qrSaveNewMediaChk');
  const saveLogChk = document.getElementById('qrSaveLogChk');
  const shouldSaveNewMedia = !!(mediaItem && _qrDraft && _qrDraft.isNewlyAddedMedia && saveNewMediaChk && saveNewMediaChk.checked);
  const shouldSaveLog = !!(saveLogChk && saveLogChk.checked);

  if (shouldSaveNewMedia || shouldSaveLog) {
    appendClientLogEntry(
      cid,
      {
        type: shouldSaveNewMedia ? 'image' : 'text',
        projectId: proj ? proj.id : null,
        text: `تم إرسال طلب تسعير للمكتب${proj ? ' (' + proj.name + ')' : ''}: ${productText}${areaText ? ' • ' + areaText : ''}${rateText ? ' • سعر المتر ' + rateText : ''}${discount ? ' • خصم ' + discount : ''}`,
        media: shouldSaveNewMedia ? mediaItem : null
      },
      '',
      true
    );
  }

  closeModal();
  _qrDraft = null;
  renderClientDetail(cid);
  await openWhatsAppBusiness(officeWa, text, mediaItem);
}
