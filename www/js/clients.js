// Elfarouk Egypt — Clients CRM Module (Projects Workspace, Staged Drafts, Multi-Attachment Notes, Modern Voice & Quote Math)
let activeClientId = null;
let _clientProjectPageId = null; // Non-null when inside dedicated Project Page
let _activeClientProjectId = 'all';
const _expandedClientProjects = new Set();
let _clientLogFilter = 'all'; // 'all' | 'starred' | 'media' | 'files' | 'audio' | 'reminders'
let _clientLogProjFilter = 'all'; // 'all' | 'general' | <projId>
let _clientLogSearch = '';
let _clientFilterByActiveProj = false;
const _clientExpandedLogIds = new Set();
const _clientExpandedTextLogIds = new Set();

let mediaRecorder = null;
let _nativeAudioRecordingClientId = null;
let audioStream = null;
let audioChunks = [];
let recordTimer = null;
let recordSeconds = 0;
let _recordingCancelMode = false;
let activeClientStatusFilter = 'all';
let _clientSortBy = 'recent'; // 'recent' | 'remaining_desc' | 'paid_desc' | 'name_asc'
let _clientsLimit = 35;
let _clientLogsLimit = 40;

let _clientNoteDraft = {
  clientId: null,
  projectId: '',
  text: '',
  mediaItems: [],
  files: [],
  audioItems: []
};

let _activeAudioEl = null;
let _activeAudioCardId = null;
const _AUDIO_WAVE_BARS = [35, 68, 45, 88, 52, 95, 40, 78, 62, 92, 48, 74, 38, 84, 66, 42, 72, 50];

function getLogMediaList(l) {
  if (!l) return [];
  if (Array.isArray(l.mediaItems) && l.mediaItems.length) return l.mediaItems;
  return l.media ? [l.media] : [];
}

function getLogFilesList(l) {
  if (!l) return [];
  if (Array.isArray(l.files) && l.files.length) return l.files;
  return l.file ? [l.file] : [];
}

function getLogAudioList(l) {
  if (!l) return [];
  if (Array.isArray(l.audioList) && l.audioList.length) return l.audioList;
  if (l.audioMedia) return [l.audioMedia];
  if (l.audioFilePath || l.audioBlobKey) {
    return [{
      kind: 'audio',
      id: l.audioId || l.id,
      name: l.audioName || 'تسجيل صوتي',
      filePath: l.audioFilePath || null,
      blobKey: l.audioBlobKey || null,
      mimeType: l.audioMimeType || 'audio/mp4',
      durationSec: l.durationSec || 0,
      size: l.size || 0
    }];
  }
  if (l.audio) return [{ kind: 'audio', dataUrl: l.audio, name: 'تسجيل صوتي' }];
  return [];
}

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
      createdAt: c.updatedAt || nowTrustedMs(),
      updatedAt: c.updatedAt || nowTrustedMs()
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
  c.updatedAt = nowTrustedMs();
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
  if (document.getElementById('clientLogsListWrap')) renderClientLogsListOnly(cid);
  else renderClientDetail(cid);
}

function stopActiveVoiceRecorderIfAny(discard = false) {
  clearInterval(recordTimer);
  _recordingCancelMode = discard;
  if (_nativeAudioRecordingClientId) {
    _nativeAudioRecordingClientId = null;
    const lbl = document.getElementById('recLabel');
    const btn = document.getElementById('recVoiceBtn');
    if (lbl) lbl.textContent = 'صوت';
    if (btn) btn.classList.remove('ring-2', 'ring-red-500');
    const native = getNativePlugin();
    if (native && native.stopNativeAudioRecord) {
      native.stopNativeAudioRecord({ discard: !!discard }).catch(e => handleAppError('clients.stopNativeRecorder', e, { silent: true }));
    }
  }
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    try { mediaRecorder.stop(); } catch (e) { handleAppError('clients.stopRecorder', e, { silent: true }); }
  }
  if (discard && audioStream) {
    try { audioStream.getTracks().forEach(t => t.stop()); } catch (e) { handleAppError('clients.stopAudioStream', e, { silent: true }); }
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
              ${hasMaps ? '<span class="text-[10px] font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-0.5"><i data-lucide="map-pin" class="w-3 h-3"></i> لوكيشن</span>' : ''}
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
  if (_clientNoteDraft.clientId && _clientNoteDraft.clientId !== id) {
    discardClientNoteDraftBinaries();
  }
  activeClientId = id;
  _clientProjectPageId = projectId || null;
  _activeClientProjectId = projectId || 'all';
  _clientLogFilter = 'all';
  _clientLogProjFilter = projectId || 'all';
  _clientLogSearch = '';
  _clientFilterByActiveProj = !!projectId;
  _clientLogsLimit = 40;
  _clientExpandedLogIds.clear();
  _clientExpandedTextLogIds.clear();
  _expandedClientProjects.clear();
  if (projectId) _expandedClientProjects.add(projectId);
  ensureClientNoteDraft(id, true);
  renderClientDetail(id);
}

function openClientProjectPage(cid, projId) {
  _clientProjectPageId = projId || null;
  _activeClientProjectId = projId || 'all';
  _clientLogProjFilter = projId || 'all';
  _clientLogFilter = 'all';
  _clientLogSearch = '';
  _clientLogsLimit = 40;
  if (_clientNoteDraft && _clientNoteDraft.clientId === cid && projId) {
    _clientNoteDraft.projectId = projId;
  }
  renderClientDetail(cid);
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { handleAppError('clients.scrollTopOpenProj', e, { silent: true }); }
}

function exitClientProjectPage(cid) {
  _clientProjectPageId = null;
  _activeClientProjectId = 'all';
  _clientLogProjFilter = 'all';
  _clientLogSearch = '';
  _clientLogsLimit = 40;
  renderClientDetail(cid);
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { handleAppError('clients.scrollTopExitProj', e, { silent: true }); }
}

function changeClientProjectStatusInline(cid, projId, newStatusId) {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  if (newStatusId === 'st_fail') {
    openFailureReasonModal(cid, newStatusId, projId);
    return;
  }
  proj.statusId = newStatusId;
  proj.updatedAt = nowTrustedMs();
  c.updatedAt = nowTrustedMs();
  saveData('clients');
  showToast('تم تحديث حالة المشروع');
}

function formatAudioClock(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function updateModernAudioCardUI(cardId, audEl) {
  if (!audEl) return;
  const playIc = document.getElementById(`${cardId}_icon`);
  const timeEl = document.getElementById(`${cardId}_time`);
  const barsWrap = document.getElementById(`${cardId}_bars`);
  const isPlaying = !audEl.paused && !audEl.ended;
  if (playIc) {
    playIc.setAttribute('data-lucide', isPlaying ? 'pause' : 'play');
    if (playIc.parentElement) renderLucide(playIc.parentElement);
  }
  const dur = isFinite(audEl.duration) && audEl.duration > 0 ? audEl.duration : (Number(audEl.dataset.fallbackDur) || 0);
  const cur = isFinite(audEl.currentTime) ? audEl.currentTime : 0;
  const pct = dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0;
  if (timeEl) {
    timeEl.textContent = dur > 0 ? `${formatAudioClock(cur)} / ${formatAudioClock(dur)}` : formatAudioClock(cur);
  }
  if (barsWrap) {
    const bars = barsWrap.children;
    const activeCount = Math.round(pct * bars.length);
    for (let i = 0; i < bars.length; i++) {
      const filled = i < activeCount || (isPlaying && i === 0 && pct > 0);
      bars[i].classList.toggle('bg-red-600', filled);
      bars[i].classList.toggle('dark:bg-red-500', filled);
      bars[i].classList.toggle('bg-zinc-300', !filled);
      bars[i].classList.toggle('dark:bg-zinc-600', !filled);
    }
  }
}

function bindModernAudioEl(audEl) {
  if (!audEl || audEl.dataset.boundModern) return;
  audEl.dataset.boundModern = '1';
  const cardId = audEl.dataset.cardId || '';
  audEl.onloadedmetadata = () => updateModernAudioCardUI(cardId, audEl);
  audEl.ontimeupdate = () => updateModernAudioCardUI(cardId, audEl);
  audEl.onplay = () => {
    if (_activeAudioEl && _activeAudioEl !== audEl) {
      try { _activeAudioEl.pause(); } catch (e) { handleAppError('clients.audioPause', e, { silent: true }); }
    }
    _activeAudioEl = audEl;
    _activeAudioCardId = cardId;
    updateModernAudioCardUI(cardId, audEl);
  };
  audEl.onpause = () => updateModernAudioCardUI(cardId, audEl);
  audEl.onended = () => {
    audEl.currentTime = 0;
    updateModernAudioCardUI(cardId, audEl);
  };
}

async function toggleModernAudioCard(cardId) {
  const audEl = document.getElementById(`${cardId}_aud`);
  if (!audEl) return;
  bindModernAudioEl(audEl);
  if (!audEl.src && audEl.dataset.audioJson) {
    try {
      const m = JSON.parse(decodeURIComponent(audEl.dataset.audioJson));
      const res = await resolveMediaPlayableUrl(m, false);
      if (res && res.url) audEl.src = res.url;
    } catch (e) {
      handleAppError('clients.toggleModernAudioCard', e, { silent: true });
    }
  }
  if (!audEl.src) return showToast('تعذر تحميل التسجيل الصوتي');
  if (audEl.paused) {
    audEl.play().catch(() => showToast('تعذر تشغيل الصوت'));
  } else {
    audEl.pause();
  }
}

function seekModernAudioCard(cardId, ev) {
  const audEl = document.getElementById(`${cardId}_aud`);
  const barsWrap = document.getElementById(`${cardId}_bars`);
  if (!audEl || !barsWrap) return;
  const dur = isFinite(audEl.duration) && audEl.duration > 0 ? audEl.duration : 0;
  if (!dur) return;
  const rect = barsWrap.getBoundingClientRect();
  const clientX = ev && ev.touches && ev.touches[0] ? ev.touches[0].clientX : (ev ? ev.clientX : rect.left);
  // LTR audio bar fill goes left-to-right regardless of page RTL
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
  audEl.currentTime = ratio * dur;
  updateModernAudioCardUI(cardId, audEl);
}

function cycleModernAudioSpeed(cardId) {
  const audEl = document.getElementById(`${cardId}_aud`);
  const btn = document.getElementById(`${cardId}_spd`);
  if (!audEl || !btn) return;
  const speeds = [1, 1.5, 2];
  const next = speeds[(speeds.indexOf(audEl.playbackRate || 1) + 1) % speeds.length];
  audEl.playbackRate = next;
  btn.textContent = next + 'x';
}

function renderModernAudioCardHtml(audioObj, cardId, opts = {}) {
  const durFallback = Number(audioObj && audioObj.durationSec) || 0;
  const srcAttr = audioObj && audioObj._draftUrl
    ? `src="${escAttr(audioObj._draftUrl)}"`
    : (audioObj && audioObj.dataUrl && !audioObj.filePath && !audioObj.blobKey
      ? `src="${escAttr(audioObj.dataUrl)}"`
      : `data-audio-json="${encodeURIComponent(JSON.stringify(audioObj || {}))}"`);
  const barsHtml = _AUDIO_WAVE_BARS.map((h, i) => `
    <span data-bar-idx="${i}" class="flex-1 rounded-full bg-zinc-300 dark:bg-zinc-600 transition-colors" style="height:${h}%"></span>
  `).join('');

  return `
    <div id="${escAttr(cardId)}" class="bg-zinc-50 dark:bg-zinc-800/85 border border-zinc-200/90 dark:border-zinc-700/80 rounded-2xl px-2.5 py-2 flex items-center gap-2.5 mt-1.5">
      <audio id="${escAttr(cardId)}_aud" preload="metadata" ${srcAttr} data-card-id="${escAttr(cardId)}" data-fallback-dur="${durFallback}" class="hidden"></audio>
      <button type="button" onclick="event.stopPropagation(); toggleModernAudioCard('${escAttr(cardId)}')"
        class="w-9 h-9 rounded-full bg-red-600 hover:bg-red-700 text-white flex items-center justify-center shrink-0 shadow-sm active:scale-95 transition">
        <i id="${escAttr(cardId)}_icon" data-lucide="play" class="w-4 h-4 fill-white"></i>
      </button>
      <div class="flex-1 min-w-0 space-y-1">
        <div id="${escAttr(cardId)}_bars" dir="ltr" onclick="event.stopPropagation(); seekModernAudioCard('${escAttr(cardId)}', event)"
          class="h-5 flex items-center gap-[2px] cursor-pointer select-none px-0.5">
          ${barsHtml}
        </div>
        <div class="flex items-center justify-between text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
          <span id="${escAttr(cardId)}_time">${durFallback > 0 ? `0:00 / ${formatAudioClock(durFallback)}` : '0:00'}</span>
          <span class="truncate max-w-[110px]">${escHtml((audioObj && audioObj.size) ? fmtBytes(audioObj.size) : 'تسجيل صوتي')}</span>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" id="${escAttr(cardId)}_spd" onclick="event.stopPropagation(); cycleModernAudioSpeed('${escAttr(cardId)}')"
          class="px-2 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-[10px] font-extrabold text-zinc-700 dark:text-zinc-200">1x</button>
        ${opts.shareExpr ? `<button type="button" onclick="event.stopPropagation(); ${opts.shareExpr}" title="مشاركة الصوت" class="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900"><i data-lucide="share-2" class="w-3.5 h-3.5"></i></button>` : ''}
        ${opts.removeExpr ? `<button type="button" onclick="event.stopPropagation(); ${opts.removeExpr}" title="إزالة الصوت" class="p-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>` : ''}
      </div>
    </div>`;
}

async function hydrateClientAudioElements(rootEl) {
  if (!rootEl) return;
  for (const el of rootEl.querySelectorAll('audio[data-card-id]')) {
    bindModernAudioEl(el);
    if (!el.dataset.hydrated && el.dataset.audioJson) {
      el.dataset.hydrated = '1';
      try {
        const m = JSON.parse(decodeURIComponent(el.dataset.audioJson));
        const res = await resolveMediaPlayableUrl(m, false);
        if (res && res.url && el.isConnected) {
          el.src = res.url;
        }
      } catch (e) {
        handleAppError('clients.hydrateAudio', e, { silent: true });
      }
    }
  }
}

/* ==================== STAGED NOTE DRAFT COMPOSER (ISOLATED PER CLIENT) ==================== */
const _clientDraftsById = new Map();

function ensureClientNoteDraft(cid, keepSame = true) {
  const key = String(cid || '');
  if (!key) return _clientNoteDraft;
  if (keepSame && _clientDraftsById.has(key)) {
    const existing = _clientDraftsById.get(key);
    _clientNoteDraft = existing;
    return existing;
  }
  const fresh = {
    clientId: key,
    projectId: _clientProjectPageId || '',
    text: '',
    mediaItems: [],
    files: [],
    audioItems: []
  };
  _clientDraftsById.set(key, fresh);
  _clientNoteDraft = fresh;
  return fresh;
}

function discardClientNoteDraftBinaries(cid = null) {
  const targets = cid
    ? (_clientDraftsById.has(String(cid)) ? [_clientDraftsById.get(String(cid))] : [])
    : Array.from(_clientDraftsById.values());
  targets.forEach(draft => {
    const all = [
      ...(draft.mediaItems || []),
      ...(draft.files || []),
      ...(draft.audioItems || [])
    ];
    all.forEach(item => {
      if (item && item._draftUrl) {
        try { URL.revokeObjectURL(item._draftUrl); } catch (e) { handleAppError('clients.revokeDraftUrl', e, { silent: true }); }
      }
      if (typeof deleteMediaBinaryFiles === 'function') {
        deleteMediaBinaryFiles(item).catch(err => handleAppError('clients.deleteDraftMedia', err, { silent: true }));
      }
    });
    if (draft.clientId) _clientDraftsById.delete(String(draft.clientId));
  });
  _clientNoteDraft = activeClientId && _clientDraftsById.has(String(activeClientId))
    ? _clientDraftsById.get(String(activeClientId))
    : { clientId: activeClientId || null, projectId: '', text: '', mediaItems: [], files: [], audioItems: [] };
}

function syncDraftComposerText(val) {
  const d = ensureClientNoteDraft(activeClientId, true);
  d.text = String(val || '');
}

function syncDraftComposerProj(val) {
  const d = ensureClientNoteDraft(activeClientId, true);
  d.projectId = String(val || '');
}

function stageClientDraftMedia(cid, formattedItems) {
  const d = ensureClientNoteDraft(cid, true);
  if (Array.isArray(formattedItems) && formattedItems.length) {
    d.mediaItems.push(...formattedItems);
  }
  if (activeClientId === cid) {
    renderClientNoteDraftTray(cid);
    const txt = document.getElementById('logText');
    if (txt) txt.focus();
  }
}

function stageClientDraftFiles(cid, fileObjs) {
  const d = ensureClientNoteDraft(cid, true);
  if (Array.isArray(fileObjs) && fileObjs.length) {
    d.files.push(...fileObjs);
  }
  if (activeClientId === cid) {
    renderClientNoteDraftTray(cid);
    const txt = document.getElementById('logText');
    if (txt) txt.focus();
  }
}

function stageClientDraftAudio(cid, audioObj) {
  const d = ensureClientNoteDraft(cid, true);
  if (audioObj) d.audioItems.push(audioObj);
  if (activeClientId === cid) {
    renderClientNoteDraftTray(cid);
    const txt = document.getElementById('logText');
    if (txt) txt.focus();
  }
}

function removeClientDraftItem(cid, category, idx) {
  const d = ensureClientNoteDraft(cid, true);
  const list = d[category];
  if (!Array.isArray(list) || idx < 0 || idx >= list.length) return;
  const removed = list.splice(idx, 1)[0];
  if (removed && removed._draftUrl) {
    try { URL.revokeObjectURL(removed._draftUrl); } catch (e) { handleAppError('clients.revokeRemovedDraft', e, { silent: true }); }
  }
  if (removed && typeof deleteMediaBinaryFiles === 'function') {
    deleteMediaBinaryFiles(removed).catch(err => handleAppError('clients.deleteRemovedDraft', err, { silent: true }));
  }
  renderClientNoteDraftTray(cid);
}

function clearClientNoteDraftConfirmed(cid) {
  discardClientNoteDraftBinaries(cid);
  ensureClientNoteDraft(cid, false);
  if (typeof _draftNoteClientId !== 'undefined' && _draftNoteClientId === cid && typeof _draftNoteReminders !== 'undefined') {
    _draftNoteReminders = [];
    if (typeof renderDraftRemindersUI === 'function') renderDraftRemindersUI();
  }
  const txt = document.getElementById('logText');
  if (txt) txt.value = '';
  renderClientNoteDraftTray(cid);
  showToast('تم تفريغ مسودة الملاحظة');
}

function renderClientNoteDraftTray(cid) {
  const tray = document.getElementById('noteDraftTray');
  const d = ensureClientNoteDraft(cid, true);
  const saveBadge = document.getElementById('saveDraftCountPill');
  const remList = (typeof _draftNoteClientId !== 'undefined' && _draftNoteClientId === cid && Array.isArray(_draftNoteReminders))
    ? _draftNoteReminders : [];
  const totalStaged = d.mediaItems.length + d.files.length + d.audioItems.length + remList.length;

  if (saveBadge) {
    if (totalStaged > 0) {
      saveBadge.textContent = `+${totalStaged}`;
      saveBadge.classList.remove('hidden');
    } else {
      saveBadge.classList.add('hidden');
    }
  }
  if (!tray) return;

  if (!d.mediaItems.length && !d.files.length && !d.audioItems.length) {
    tray.classList.add('hidden');
    tray.innerHTML = '';
    return;
  }

  tray.classList.remove('hidden');
  tray.innerHTML = `
    <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-2.5 space-y-2">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-extrabold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-red-600"></span>
          <span>مرفقات جاهزة في المسودة (${d.mediaItems.length + d.files.length + d.audioItems.length}) — اكتب ملاحظتك ثم اضغط حفظ</span>
        </span>
        <button type="button" onclick="clearClientNoteDraftConfirmed('${escAttr(cid)}')" class="text-[10px] font-bold text-red-600 hover:underline shrink-0">مسح</button>
      </div>

      ${d.mediaItems.length ? `
        <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          ${d.mediaItems.map((m, idx) => `
            <div class="relative w-14 h-14 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-900 shrink-0">
              ${m.kind === 'video' ? `
                ${buildMediaThumbImgTag(m, 'w-full h-full object-cover opacity-80')}
                <span class="absolute inset-0 flex items-center justify-center pointer-events-none"><i data-lucide="play" class="w-4 h-4 text-white fill-white"></i></span>
              ` : buildMediaThumbImgTag(m, 'w-full h-full object-cover')}
              <button type="button" onclick="removeClientDraftItem('${escAttr(cid)}', 'mediaItems', ${idx})"
                class="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-black/75 text-white flex items-center justify-center"><i data-lucide="x" class="w-2.5 h-2.5"></i></button>
            </div>`).join('')}
        </div>` : ''}

      ${d.files.length ? `
        <div class="flex flex-wrap gap-1.5">
          ${d.files.map((f, idx) => `
            <div class="inline-flex items-center gap-1.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1 text-[11px] font-bold max-w-full">
              <i data-lucide="file-text" class="w-3.5 h-3.5 text-red-600 shrink-0"></i>
              <span class="truncate max-w-[170px]">${escHtml(f.name)} (${escHtml(f.size || '')})</span>
              <button type="button" onclick="removeClientDraftItem('${escAttr(cid)}', 'files', ${idx})" class="text-zinc-400 hover:text-red-600"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </div>`).join('')}
        </div>` : ''}

      ${d.audioItems.length ? `
        <div class="space-y-1.5">
          ${d.audioItems.map((aud, idx) => renderModernAudioCardHtml(aud, `draftAud_${idx}`, {
            removeExpr: `removeClientDraftItem('${escAttr(cid)}', 'audioItems', ${idx})`
          })).join('')}
        </div>` : ''}
    </div>`;

  renderLucide(tray);
  hydrateAllVisibleThumbs(tray);
  hydrateClientAudioElements(tray);
}

/* ==================== CLIENT NOTES FILTERS, SEARCH & COMPACT TIMELINE ==================== */
function selectClientProjectView(cid, projId) {
  _activeClientProjectId = projId || 'all';
  if (_activeClientProjectId !== 'all') {
    _expandedClientProjects.add(_activeClientProjectId);
    _clientLogProjFilter = _activeClientProjectId;
  } else {
    _clientLogProjFilter = 'all';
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
  renderClientLogsSectionOnly(cid);
}

function setClientLogProjFilter(cid, projKey) {
  _clientLogProjFilter = projKey || 'all';
  _clientLogsLimit = 40;
  renderClientLogsSectionOnly(cid);
}

function onClientLogSearchInput(cid, q) {
  _clientLogSearch = String(q || '');
  _clientLogsLimit = 40;
  const clearBtn = document.getElementById('clearClientLogSearchBtn');
  if (clearBtn) clearBtn.classList.toggle('hidden', !_clientLogSearch.length);
  renderClientLogsListOnly(cid);
}

function clearClientLogSearch(cid) {
  _clientLogSearch = '';
  const inp = document.getElementById('clientLogSearchInput');
  if (inp) { inp.value = ''; inp.focus(); }
  const clearBtn = document.getElementById('clearClientLogSearchBtn');
  if (clearBtn) clearBtn.classList.add('hidden');
  renderClientLogsListOnly(cid);
}

function toggleExpandClientLog(logId, cid) {
  if (_clientExpandedLogIds.has(logId)) _clientExpandedLogIds.delete(logId);
  else _clientExpandedLogIds.add(logId);
  renderClientLogsListOnly(cid);
}

function toggleExpandClientLogText(logId, cid) {
  if (_clientExpandedTextLogIds.has(logId)) _clientExpandedTextLogIds.delete(logId);
  else _clientExpandedTextLogIds.add(logId);
  renderClientLogsListOnly(cid);
}

function toggleClientFilterByActiveProj(cid) {
  _clientFilterByActiveProj = !_clientFilterByActiveProj;
  _clientLogProjFilter = (_clientFilterByActiveProj && _activeClientProjectId !== 'all') ? _activeClientProjectId : 'all';
  _clientLogsLimit = 40;
  renderClientLogsSectionOnly(cid);
}

function openProductFromClient(productId) {
  if (!productId) return;
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('');
  openTab('products');
  openProductDetail(productId);
}

function openCustomPricingFromClient(pricingId) {
  if (!pricingId) return;
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('');
  openTab('calculator');
  openCustomBuilder(pricingId);
}

async function openClientDocItem(cid, lid, fileIdx = 0) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? (c.logs || []).find(x => x.id === lid) : null;
  const f = getLogFilesList(l)[fileIdx];
  if (!f) return;
  const native = getNativePlugin();
  if (native && f.filePath) {
    try {
      await native.openExternalFile({ relPath: f.filePath, mimeType: f.mimeType || '' });
      return;
    } catch (e) {
      handleAppError('clients.openExternalDoc', e, { silent: true });
    }
  }
  const resolved = await resolveMediaPlayableUrl(f, false);
  if (resolved && resolved.url) {
    const a = document.createElement('a');
    a.href = resolved.url;
    a.download = f.name || 'attachment';
    a.target = '_blank';
    a.click();
  } else {
    showToast('الملف غير متاح');
  }
}

async function shareClientDocItem(cid, lid, fileIdx = 0) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? (c.logs || []).find(x => x.id === lid) : null;
  const f = getLogFilesList(l)[fileIdx];
  if (!f) return;
  await shareTextAndMedia(f.name || 'مرفق', (l && l.text) || '', f);
}

async function shareClientAudioItem(cid, lid, audIdx = 0) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? (c.logs || []).find(x => x.id === lid) : null;
  const a = getLogAudioList(l)[audIdx];
  if (!a) return;
  await shareTextAndMedia(a.name || 'تسجيل صوتي', (l && l.text) || '', a);
}

function renderSingleClientLogHtml(c, l, projMap, mediaIndexMap) {
  const mediaList = getLogMediaList(l);
  const filesList = getLogFilesList(l);
  const audioList = getLogAudioList(l);
  const isExpanded = _clientExpandedLogIds.has(l.id);
  const logProj = l.projectId ? projMap.get(l.projectId) : null;

  const flatLbIdx = (idx) => {
    const k = `${l.id}:${idx}`;
    return mediaIndexMap.has(k) ? mediaIndexMap.get(k) : 0;
  };

  let mediaBlock = '';
  if (mediaList.length) {
    if (!isExpanded) {
      const previewItems = mediaList.slice(0, 4);
      const remMedia = mediaList.length - previewItems.length;
      mediaBlock = `
        <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
          ${previewItems.map((m, idx) => {
            const lbIdx = flatLbIdx(idx);
            const showMoreBadge = idx === 3 && remMedia > 0;
            return `
              <div onclick="${showMoreBadge ? `toggleExpandClientLog('${escAttr(l.id)}', '${escAttr(c.id)}')` : `openLightbox('${escAttr(c.id)}', ${lbIdx}, 'client')`}"
                class="relative w-14 h-14 rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-900 cursor-pointer shrink-0 group">
                ${m.kind === 'video' ? `
                  ${buildMediaThumbImgTag(m, 'w-full h-full object-cover opacity-80')}
                  <span class="absolute inset-0 flex items-center justify-center pointer-events-none"><span class="w-6 h-6 rounded-full bg-red-600/90 text-white flex items-center justify-center"><i data-lucide="play" class="w-3 h-3 fill-white"></i></span></span>
                ` : buildMediaThumbImgTag(m, 'w-full h-full object-cover group-hover:scale-105 transition')}
                ${showMoreBadge ? `<div class="absolute inset-0 bg-black/65 text-white text-xs font-extrabold flex items-center justify-center">+${remMedia}</div>` : ''}
              </div>`;
          }).join('')}
        </div>`;
    } else {
      mediaBlock = `
        <div class="grid grid-cols-3 sm:grid-cols-4 gap-1.5 pt-1">
          ${mediaList.map((m, idx) => {
            const lbIdx = flatLbIdx(idx);
            return `
              <div onclick="openLightbox('${escAttr(c.id)}', ${lbIdx}, 'client')"
                class="relative aspect-square rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-900 cursor-pointer group">
                ${m.kind === 'video' ? `
                  ${buildMediaThumbImgTag(m, 'w-full h-full object-cover opacity-85')}
                  <span class="absolute inset-0 flex items-center justify-center pointer-events-none"><span class="w-8 h-8 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow"><i data-lucide="play" class="w-4 h-4 fill-white"></i></span></span>
                ` : buildMediaThumbImgTag(m, 'w-full h-full object-cover group-hover:scale-105 transition')}
              </div>`;
          }).join('')}
        </div>`;
    }
  }

  let filesBlock = '';
  if (filesList.length) {
    if (!isExpanded && filesList.length > 1) {
      filesBlock = `
        <button type="button" onclick="toggleExpandClientLog('${escAttr(l.id)}', '${escAttr(c.id)}')"
          class="inline-flex items-center gap-1.5 bg-zinc-100 dark:bg-zinc-800 hover:border-red-400 border border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5 rounded-xl text-[11px] font-bold">
          <i data-lucide="files" class="w-3.5 h-3.5 text-red-600"></i>
          <span>${filesList.length} ملفات مرفقة (${escHtml(filesList.map(x => x.name).slice(0, 2).join('، '))}${filesList.length > 2 ? '...' : ''})</span>
        </button>`;
    } else {
      filesBlock = `
        <div class="space-y-1 pt-0.5">
          ${filesList.map((f, fIdx) => `
            <div class="flex items-center justify-between gap-2 bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 rounded-xl text-xs font-bold">
              <div class="flex items-center gap-2 min-w-0">
                <i data-lucide="file-text" class="w-4 h-4 text-red-600 shrink-0"></i>
                <span class="truncate">${escHtml(f.name || 'ملف')} ${f.size ? `(${escHtml(f.size)})` : ''}</span>
              </div>
              <div class="flex items-center gap-2 shrink-0">
                <button type="button" onclick="openClientDocItem('${escAttr(c.id)}', '${escAttr(l.id)}', ${fIdx})" class="text-red-600 dark:text-red-400 hover:underline">فتح</button>
                <button type="button" onclick="shareClientDocItem('${escAttr(c.id)}', '${escAttr(l.id)}', ${fIdx})" class="text-emerald-600 dark:text-emerald-400 hover:underline">مشاركة</button>
              </div>
            </div>`).join('')}
        </div>`;
    }
  }

  const hasExpandableAttachments = mediaList.length > 4 || filesList.length > 1 || (mediaList.length > 0 && filesList.length > 0);
  const expandBarHtml = hasExpandableAttachments ? `
    <div class="pt-0.5">
      <button type="button" onclick="toggleExpandClientLog('${escAttr(l.id)}', '${escAttr(c.id)}')"
        class="inline-flex items-center gap-1 text-[11px] font-extrabold text-zinc-600 dark:text-zinc-300 hover:text-red-600 bg-zinc-100/90 dark:bg-zinc-800 px-2.5 py-1 rounded-lg transition">
        <i data-lucide="${isExpanded ? 'chevron-up' : 'chevron-down'}" class="w-3.5 h-3.5"></i>
        <span>${isExpanded ? 'تصغير المرفقات' : `توسيع لعرض المرفقات (${mediaList.length ? `${mediaList.length} وسائط` : ''}${mediaList.length && filesList.length ? ' • ' : ''}${filesList.length ? `${filesList.length} ملف` : ''})`}</span>
      </button>
    </div>` : '';

  const audioBlock = audioList.length
    ? audioList.map((a, aIdx) => renderModernAudioCardHtml(a, `logAud_${escAttr(l.id)}_${aIdx}`, {
        shareExpr: `shareClientAudioItem('${escAttr(c.id)}', '${escAttr(l.id)}', ${aIdx})`
      })).join('')
    : '';

  const isLongText = (l.text || '').length > 260;
  const textExpanded = _clientExpandedTextLogIds.has(l.id);
  const hmInfo = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(l.createdAtUtc || l.createdAt || l.date) : null;
  const logDateLabel = hmInfo && hmInfo.isoDate ? `${hmInfo.isoDate}${hmInfo.hhmm24 ? ' • ' + hmInfo.hhmm24 : ''}` : (l.date || '');
  const isCreation = !!(l.isInitialCreationLog || l.type === 'created');
  const isFailure = l.type === 'failure';
  const cardBorder = isFailure
    ? 'border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-red-950/20'
    : (isCreation
      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/30 dark:bg-emerald-950/15'
      : (l.starred ? 'border-amber-400 ring-1 ring-amber-400/35 bg-white dark:bg-zinc-900' : 'border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900'));

  return `
    <div id="clientLog_${escAttr(l.id)}" class="p-3 rounded-2xl border ${cardBorder} shadow-[0_1px_6px_rgba(0,0,0,0.03)] space-y-1.5 transition">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 flex-wrap min-w-0">
          <span class="text-[11px] font-extrabold text-red-600 dark:text-red-400 inline-flex items-center gap-1" dir="ltr"><i data-lucide="clock" class="w-3 h-3"></i> ${escHtml(logDateLabel)}</span>
          ${isCreation ? '<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 inline-flex items-center gap-1"><i data-lucide="user-plus" class="w-3 h-3"></i> تأسيس الملف</span>' : ''}
          ${isFailure ? '<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300 inline-flex items-center gap-1"><i data-lucide="x-circle" class="w-3 h-3"></i> سبب فشل التعاقد</span>' : ''}
          ${logProj && !_clientProjectPageId ? `<button type="button" onclick="openClientProjectPage('${escAttr(c.id)}', '${escAttr(logProj.id)}')" class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-900 hover:border-purple-400 inline-flex items-center gap-1"><i data-lucide="folder" class="w-3 h-3"></i> ${escHtml(logProj.name)}</button>` : ''}
          ${l.starred ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">مثبت</span>' : ''}
        </div>
        <div class="flex items-center gap-0.5 shrink-0">
          <button onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(c.id)}', logId: '${escAttr(l.id)}' })" title="إضافة منبه / ربط بكالندر" class="p-1 text-zinc-400 hover:text-amber-600">
            <i data-lucide="bell" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="openEditClientLogModal('${escAttr(c.id)}', '${escAttr(l.id)}')" title="تعديل الملاحظة" class="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>
          <button onclick="toggleClientLogStar('${escAttr(c.id)}', '${escAttr(l.id)}')" title="تثبيت في الأعلى" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <i data-lucide="star" class="w-4 h-4 ${l.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
          </button>
          ${isCreation ? '' : `<button onclick="deleteClientLog('${escAttr(c.id)}', '${escAttr(l.id)}')" title="حذف الملاحظة" class="p-1 text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`}
        </div>
      </div>

      ${l.text ? `
        <div class="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap ${isLongText && !textExpanded ? 'line-clamp-4' : ''}">${escHtml(l.text)}</div>
        ${isLongText ? `<button type="button" onclick="toggleExpandClientLogText('${escAttr(l.id)}', '${escAttr(c.id)}')" class="text-[10px] font-extrabold text-red-600 dark:text-red-400 hover:underline">${textExpanded ? 'إخفاء' : 'قراءة النص كاملاً'}</button>` : ''}
      ` : ''}

      ${audioBlock}
      ${mediaBlock}
      ${filesBlock}
      ${expandBarHtml}
      ${typeof renderLogRemindersHtml === 'function' ? renderLogRemindersHtml(c.id, l) : ''}
    </div>`;
}

function computeClientLogsData(c) {
  const projects = ensureClientProjects(c);
  const projMap = new Map(projects.map(p => [p.id, p]));
  const sortedLogs = [...(c.logs || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const mediaLogs = getSortedClientMediaLogs(c);
  const mediaIndexMap = new Map();
  mediaLogs.forEach((m, idx) => {
    if (m._logId !== undefined && m._inLogIdx !== undefined) {
      mediaIndexMap.set(`${m._logId}:${m._inLogIdx}`, idx);
    }
  });

  const effectiveProjFilter = _clientProjectPageId ? _clientProjectPageId : _clientLogProjFilter;
  const qNorm = normalizeAr(_clientLogSearch || '').replace(/\s+/g, '');

  const logCounts = { all: 0, starred: 0, media: 0, files: 0, audio: 0, reminders: 0 };
  const projCounts = { all: 0, general: 0 };
  projects.forEach(p => { projCounts[p.id] = 0; });

  const filteredLogs = [];
  for (let i = 0; i < sortedLogs.length; i++) {
    const l = sortedLogs[i];
    if (!l.projectId || !projMap.has(l.projectId)) projCounts.general++;
    else projCounts[l.projectId] = (projCounts[l.projectId] || 0) + 1;
    projCounts.all++;

    if (effectiveProjFilter === 'general') {
      if (l.projectId && projMap.has(l.projectId)) continue;
    } else if (effectiveProjFilter && effectiveProjFilter !== 'all') {
      if (l.projectId !== effectiveProjFilter) continue;
    }

    const mList = getLogMediaList(l);
    const fList = getLogFilesList(l);
    const aList = getLogAudioList(l);
    const hasMedia = mList.length > 0;
    const hasFile = fList.length > 0;
    const hasAudio = aList.length > 0;
    const hasRem = !!(Array.isArray(l.reminders) && l.reminders.length);

    logCounts.all++;
    if (l.starred) logCounts.starred++;
    if (hasMedia) logCounts.media++;
    if (hasFile) logCounts.files++;
    if (hasAudio) logCounts.audio++;
    if (hasRem) logCounts.reminders++;

    const matchType =
      _clientLogFilter === 'all' ||
      (_clientLogFilter === 'starred' && !!l.starred) ||
      (_clientLogFilter === 'media' && hasMedia) ||
      (_clientLogFilter === 'files' && hasFile) ||
      (_clientLogFilter === 'audio' && hasAudio) ||
      (_clientLogFilter === 'reminders' && hasRem);
    if (!matchType) continue;

    if (qNorm) {
      const lp = l.projectId ? projMap.get(l.projectId) : null;
      const hay = normalizeAr([
        l.text || '',
        l.date || '',
        lp ? lp.name : '',
        ...fList.map(x => x.name || ''),
        ...mList.map(x => x.name || ''),
        ...(l.reminders || []).map(r => `${r.desc || ''} ${r.date || ''}`)
      ].join(' ')).replace(/\s+/g, '');
      if (!hay.includes(qNorm)) continue;
    }

    filteredLogs.push(l);
  }

  return { projects, projMap, mediaIndexMap, logCounts, projCounts, filteredLogs };
}

function renderClientLogsListOnly(cid) {
  const c = appData.clients.find(x => x.id === cid);
  const wrap = document.getElementById('clientLogsListWrap');
  if (!c || !wrap) return;
  const { projMap, mediaIndexMap, filteredLogs } = computeClientLogsData(c);
  const visibleLogs = filteredLogs.slice(0, _clientLogsLimit);
  const remLogs = filteredLogs.length - visibleLogs.length;

  wrap.innerHTML = (visibleLogs.length
    ? visibleLogs.map(l => renderSingleClientLogHtml(c, l, projMap, mediaIndexMap)).join('')
    : '<div class="text-center text-xs text-zinc-400 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد ملاحظات مطابقة للبحث أو الفلتر</div>'
  ) + (remLogs > 0 ? `<button onclick="loadMoreClientLogs('${escAttr(c.id)}')" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600 mt-2">عرض المزيد من الملاحظات (متبقي ${remLogs})</button>` : '');

  renderLucide(wrap);
  hydrateAllVisibleThumbs(wrap);
  hydrateClientAudioElements(wrap);
}

function renderClientLogsSectionOnly(cid) {
  const secWrap = document.getElementById('clientNotesSectionWrap');
  if (!secWrap) return;
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  secWrap.innerHTML = buildClientNotesTimelineInnerHtml(c);
  renderLucide(secWrap);
  hydrateAllVisibleThumbs(secWrap);
  hydrateClientAudioElements(secWrap);
}

function buildClientNotesTimelineInnerHtml(c) {
  const { projects, projMap, mediaIndexMap, logCounts, projCounts, filteredLogs } = computeClientLogsData(c);
  const visibleLogs = filteredLogs.slice(0, _clientLogsLimit);
  const remLogs = filteredLogs.length - visibleLogs.length;

  const logFilterPill = (key, label, count) => {
    const act = _clientLogFilter === key;
    return `<button type="button" onclick="setClientLogFilter('${escAttr(c.id)}', '${key}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${act ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${label} (${count})</button>`;
  };

  const showProjTags = !_clientProjectPageId && projects.length > 0;
  const projFilterStrip = showProjTags ? `
    <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
      <button type="button" onclick="setClientLogProjFilter('${escAttr(c.id)}', 'all')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${_clientLogProjFilter === 'all' ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}">كل المشاريع (${projCounts.all})</button>
      <button type="button" onclick="setClientLogProjFilter('${escAttr(c.id)}', 'general')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition ${_clientLogProjFilter === 'general' ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}">عام (${projCounts.general})</button>
      ${projects.map(p => {
        const act = _clientLogProjFilter === p.id;
        return `<button type="button" onclick="setClientLogProjFilter('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition truncate max-w-[160px] inline-flex items-center gap-1 ${act ? 'bg-purple-600 text-white border-transparent' : 'bg-purple-50/70 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-900'}"><i data-lucide="folder" class="w-3 h-3 shrink-0"></i> ${escHtml(p.name)} (${projCounts[p.id] || 0})</button>`;
      }).join('')}
    </div>` : '';

  const cardsHtml = (visibleLogs.length
    ? visibleLogs.map(l => renderSingleClientLogHtml(c, l, projMap, mediaIndexMap)).join('')
    : '<div class="text-center text-xs text-zinc-400 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد ملاحظات مطابقة للعرض الحالي</div>'
  ) + (remLogs > 0 ? `<button onclick="loadMoreClientLogs('${escAttr(c.id)}')" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600 mt-2">عرض المزيد من الملاحظات (متبقي ${remLogs})</button>` : '');

  return `
    <div class="bg-white dark:bg-zinc-900/95 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-extrabold font-display flex items-center gap-1.5">
          <i data-lucide="messages-square" class="w-4 h-4 text-red-600"></i>
          ${_clientProjectPageId ? 'ملاحظات هذا المشروع' : 'سجل الملاحظات والمتابعات'} (${logCounts.all})
        </span>
      </div>

      <div class="relative">
        <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-2.5 pointer-events-none"></i>
        <input id="clientLogSearchInput" type="text" value="${escAttr(_clientLogSearch)}"
          oninput="onClientLogSearchInput('${escAttr(c.id)}', this.value)"
          placeholder="ابحث داخل الملاحظات، الملفات، التواريخ أو التنبيهات..."
          class="w-full pr-8 pl-8 py-2 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
        <button id="clearClientLogSearchBtn" type="button" onclick="clearClientLogSearch('${escAttr(c.id)}')"
          class="${_clientLogSearch ? '' : 'hidden'} absolute left-2 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-red-600">
          <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
      </div>

      ${projFilterStrip}

      <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
        ${logFilterPill('all', 'الكل', logCounts.all)}
        ${logCounts.starred ? logFilterPill('starred', 'مثبتة', logCounts.starred) : ''}
        ${logFilterPill('media', 'صور/فيديو', logCounts.media)}
        ${logFilterPill('files', 'ملفات', logCounts.files)}
        ${logFilterPill('audio', 'صوت', logCounts.audio)}
        ${logFilterPill('reminders', 'منبهات', logCounts.reminders)}
      </div>
    </div>

    <div id="clientLogsListWrap" class="space-y-2">${cardsHtml}</div>`;
}

function buildComposerHtml(c, projects, lockedProj = null) {
  const draft = ensureClientNoteDraft(c.id, true);
  const defaultProjVal = lockedProj ? lockedProj.id : (draft.projectId !== undefined && draft.projectId !== '' ? draft.projectId : (_activeClientProjectId !== 'all' ? _activeClientProjectId : ''));
  const composerProjSelectHtml = (!lockedProj && projects.length) ? renderCustomSelect({
    id: 'logProjectId',
    value: defaultProjVal,
    compact: true,
    allowEmpty: false,
    title: 'تخصيص الملاحظة لمشروع',
    onChange: (val) => syncDraftComposerProj(val),
    options: [
      { value: '', label: 'عام للعميل', icon: 'user' },
      ...projects.map(p => ({ value: p.id, label: p.name, icon: 'folder' }))
    ]
  }) : '';

  const answeredCallHere = (typeof _answeredCallContext !== 'undefined' && _answeredCallContext && _answeredCallContext.clientId === c.id)
    ? _answeredCallContext : null;

  return `
    <div class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      ${answeredCallHere ? `
        <div id="answeredCallBanner" class="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
          <span class="flex items-center gap-1.5">
            <i data-lucide="phone-call" class="w-4 h-4 text-emerald-600 shrink-0"></i>
            <span>تم الرد على المكالمة${answeredCallHere.durationSec ? ` (${answeredCallHere.durationSec} ثانية)` : ''} — اكتب نتيجة الاتصال واضغط حفظ الملاحظة</span>
          </span>
          <button type="button" onclick="clearAnsweredCallContextBadge('${escAttr(c.id)}'); document.getElementById('answeredCallBanner')?.remove();" class="text-emerald-700 dark:text-emerald-300 hover:text-red-600"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
        </div>` : ''}
      ${lockedProj ? `
        <div class="flex items-center justify-between gap-2 text-[11px] bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-900/70 px-2.5 py-1.5 rounded-xl">
          <span class="font-extrabold text-purple-800 dark:text-purple-200 flex items-center gap-1"><i data-lucide="folder" class="w-3.5 h-3.5"></i> إضافة ملاحظة لمشروع: ${escHtml(lockedProj.name)}</span>
          <input type="hidden" id="logProjectId" value="${escAttr(lockedProj.id)}" />
        </div>
      ` : (composerProjSelectHtml ? `
        <div class="flex items-center justify-between gap-2 text-[11px]">
          <span class="font-bold text-zinc-500">ربط الملاحظة بـ:</span>
          <div>${composerProjSelectHtml}</div>
        </div>` : '')}

      <textarea id="logText" rows="2" oninput="syncDraftComposerText(this.value)" placeholder="اكتب ملاحظتك هنا... (ويمكنك إدراج صور أو فيديو أو صوت أو ملفات قبل الحفظ أو بعد الكتابة)"
        class="w-full p-2.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(draft.text || '')}</textarea>

      <div id="noteDraftTray" class="hidden"></div>
      <div id="draftRemindersStrip" class="hidden"></div>

      <button type="button" onclick="openDraftReminderModal()" class="w-full py-2 px-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/80 text-amber-800 dark:text-amber-300 text-xs font-extrabold flex items-center justify-center gap-1.5 hover:border-amber-400 transition">
        <i data-lucide="calendar" class="w-3.5 h-3.5 text-red-600"></i>
        <span>ربط بكالندر وضبط منبه لهذه الملاحظة</span>
        <span id="draftRemCountBadge" class="hidden px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">0</span>
      </button>

      <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        <button onclick="addClientTextLog('${escAttr(c.id)}')" class="col-span-2 sm:col-span-1 bg-red-600 hover:bg-red-700 text-white py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 shadow-sm">
          <i data-lucide="check" class="w-3.5 h-3.5"></i>
          <span>حفظ الملاحظة</span>
          <span id="saveDraftCountPill" class="hidden px-1.5 py-0.5 rounded-full bg-white/25 text-[10px] font-extrabold">+0</span>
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
    </div>`;
}

function renderClientDetail(id) {
  const c = appData.clients.find(x => x.id === id);
  if (!c) { activeClientId = null; _clientProjectPageId = null; return renderClients(); }
  ensureClientProjects(c);
  if (typeof ensureDraftRemindersForClient === 'function') ensureDraftRemindersForClient(id);
  document.getElementById('clientsBrowseView').classList.add('hidden');
  const el = document.getElementById('clientDetail');
  el.classList.remove('hidden');

  const projects = c.projects || [];
  if (_clientProjectPageId && !projects.some(p => p.id === _clientProjectPageId)) {
    _clientProjectPageId = null;
  }
  if (_activeClientProjectId !== 'all' && !projects.some(p => p.id === _activeClientProjectId)) {
    _activeClientProjectId = 'all';
  }

  const statusMap = new Map((appData.clientStatuses || []).map(st => [st.id, st]));

  // DEDICATED PROJECT PAGE MODE
  if (_clientProjectPageId) {
    const proj = projects.find(p => p.id === _clientProjectPageId);
    if (proj) {
      const projStatusSelect = renderCustomSelect({
        id: 'projPageStatus',
        value: proj.statusId || c.statusId || '',
        compact: true,
        showColorPill: true,
        title: 'حالة هذا المشروع',
        options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color })),
        onChange: (val) => changeClientProjectStatusInline(c.id, proj.id, val)
      });
      const linkedProdNode = (proj.productId && typeof getCatalogNodeById === 'function') ? getCatalogNodeById(proj.productId) : null;
      const linkedProdPath = linkedProdNode && typeof getCatalogPathText === 'function' ? getCatalogPathText(linkedProdNode.id) : '';
      const pricingIds = Array.isArray(proj.pricingIds) ? proj.pricingIds : [];
      const linkedPortfolios = (appData.portfolio || []).filter(w =>
        w.clientId === c.id && (w.projectId === proj.id || (!w.projectId && projects.length === 1))
      );
      const phoneNorm = normalizeEgyptPhone(c.phone || '');

      el.innerHTML = `
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <button type="button" onclick="stopActiveVoiceRecorderIfAny(true); exitClientProjectPage('${escAttr(c.id)}')"
            class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع لملف العميل
          </button>
          <div class="flex items-center gap-1.5 flex-wrap">
            ${phoneNorm.wa ? `<button type="button" onclick="openClientWhatsAppBusiness('${escAttr(c.id)}')" class="bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i> واتساب بيزنس</button>` : ''}
            <button type="button" onclick="openOfficeQuoteRequestModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
              <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i> طلب تسعير للمشروع
            </button>
          </div>
        </div>

        <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0 flex-1 space-y-1">
              <div class="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 flex items-center gap-1 truncate">
                <i data-lucide="user" class="w-3 h-3 text-red-600 shrink-0"></i>
                <span>عميل: ${escHtml(c.name)}</span>
              </div>
              <h2 class="text-base font-extrabold font-display text-zinc-900 dark:text-white truncate flex items-center gap-1.5"><i data-lucide="folder" class="w-4 h-4 text-purple-600 shrink-0"></i> ${escHtml(proj.name)}</h2>
              <div class="pt-0.5">${projStatusSelect}</div>
            </div>
            <button type="button" onclick="openClientProjectModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" title="تعديل بيانات المشروع"
              class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:text-red-600 shrink-0">
              <i data-lucide="settings" class="w-4 h-4"></i>
            </button>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] pt-1 border-t border-zinc-100 dark:border-zinc-800">
            <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
              <div class="text-[9px] text-zinc-400">المنتج / الموديل</div>
              <div class="font-bold truncate mt-0.5">${escHtml(proj.model || (linkedProdNode ? linkedProdNode.name : '—'))}</div>
              ${linkedProdNode ? `<button type="button" onclick="openProductFromClient('${escAttr(linkedProdNode.id)}')" class="text-[10px] text-red-600 dark:text-red-400 font-bold truncate max-w-full block mt-0.5 hover:underline">${escHtml(linkedProdPath)}</button>` : ''}
            </div>
            <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
              <div class="text-[9px] text-zinc-400">المساحة</div>
              <div class="font-bold truncate mt-0.5">${escHtml(proj.projectArea || '—')}</div>
            </div>
            <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
              <div class="text-[9px] text-zinc-400">سعر المتر</div>
              <div class="font-bold text-red-600 dark:text-red-400 truncate mt-0.5">${escHtml(proj.pricePerM2 || '—')}</div>
            </div>
            <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
              <div class="text-[9px] text-zinc-400">الخصم</div>
              <div class="font-bold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">${escHtml(proj.discount || '—')}</div>
            </div>
          </div>

          ${proj.notes ? `<div class="text-xs text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/60 px-3 py-2 rounded-xl whitespace-pre-wrap">${escHtml(proj.notes)}</div>` : ''}

          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" onclick="openLinkClientPricingModal('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="px-2.5 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px] font-bold">
              + ربط/إنشاء عرض سعر
            </button>
            <button type="button" onclick="convertClientToPortfolio('${escAttr(c.id)}', '${escAttr(proj.id)}')" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
              + تسليم لسابقة الأعمال
            </button>
          </div>

          ${(pricingIds.length || linkedPortfolios.length) ? `
            <div class="flex flex-wrap gap-1.5 pt-0.5">
              ${pricingIds.map(pid => {
                const pn = (appData.pricingNodes || []).find(x => x.id === pid);
                if (!pn) return '';
                return `<div class="inline-flex items-center gap-1 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 px-2.5 py-1 rounded-xl text-[11px] font-bold">
                  <button type="button" onclick="openCustomPricingFromClient('${escAttr(pn.id)}')" class="flex items-center gap-1"><i data-lucide="calculator" class="w-3 h-3"></i> ${escHtml(pn.name)}</button>
                  <button type="button" onclick="unlinkClientPricing('${escAttr(c.id)}','${escAttr(pn.id)}','${escAttr(proj.id)}')" title="فك الربط" class="text-red-400 hover:text-red-700 mr-1">×</button>
                </div>`;
              }).join('')}
              ${linkedPortfolios.map(w => `
                <button type="button" onclick="openPortfolioFromAnywhere('${escAttr(w.id)}')" class="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-xl text-[11px] font-bold">
                  <i data-lucide="map-pinned" class="w-3 h-3"></i> عمل منفذ: ${escHtml(w.title)}
                </button>`).join('')}
            </div>` : ''}
        </div>

        <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm">
          ${renderProjectPaymentLogHtml(c, proj)}
        </div>

        ${buildComposerHtml(c, projects, proj)}

        <div id="clientNotesSectionWrap" class="space-y-2.5">
          ${buildClientNotesTimelineInnerHtml(c)}
        </div>`;

      renderLucide(el);
      hydrateAllVisibleThumbs(el);
      hydrateClientAudioElements(el);
      renderClientNoteDraftTray(c.id);
      if (typeof renderDraftRemindersUI === 'function') renderDraftRemindersUI();
      return;
    }
  }

  // CLIENT OVERVIEW MODE
  const statusSelectHtml = renderCustomSelect({
    id: 'clientDetailStatus',
    value: c.statusId,
    compact: true,
    showColorPill: true,
    title: 'تغيير حالة (تاج) العميل',
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color })),
    onChange: (val) => changeClientStatus(c.id, val)
  });

  const phoneNorm = normalizeEgyptPhone(c.phone || '');
  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('رجوع') : 'رجوع';
  const totalSummary = getClientPaymentSummary(c);
  const locationCompactHtml = renderClientLocationSection(c);
  const projectsSectionHtml = renderClientProjectsSection(c, statusMap);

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
          ${(() => {
            const cHm = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(c.createdAtUtc || c.createdAt) : null;
            return cHm && cHm.displayHm ? `<div class="text-[10px] text-zinc-400 inline-flex items-center gap-1" dir="ltr"><i data-lucide="clock" class="w-3 h-3"></i> تأسيس: ${escHtml(cHm.displayHm)}</div>` : '';
          })()}
          <div class="flex flex-wrap items-center gap-1.5 pt-0.5">${statusSelectHtml}</div>
        </div>
        <button onclick="openClientSettingsModal('${escAttr(c.id)}')" title="إعدادات العميل" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
          <i data-lucide="settings" class="w-4 h-4"></i>
        </button>
      </div>
      ${c.statusId === 'st_fail' ? `
        <div class="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-xl p-2.5 text-xs space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-extrabold text-red-700 dark:text-red-300 flex items-center gap-1"><i data-lucide="alert-circle" class="w-3.5 h-3.5"></i> سبب فشل التعاقد</span>
            <button type="button" onclick="openFailureReasonModal('${escAttr(c.id)}', 'st_fail', '')" class="text-[11px] font-bold text-red-600 hover:underline">تعديل السبب</button>
          </div>
          <div class="text-zinc-700 dark:text-zinc-200 leading-relaxed">${escHtml(c.failureReason || 'لم يكتب سبب مفصل بعد — اضغط تعديل السبب')}</div>
        </div>` : ''}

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
              ${totalSummary.hasInvoice ? (totalSummary.remaining <= 0 ? 'خالص' : escHtml(formatMoneyEgp(totalSummary.remaining))) : '—'}
            </div>
          </div>
        </div>` : ''}

      ${locationCompactHtml}
    </div>

    ${projectsSectionHtml}

    ${buildComposerHtml(c, projects, null)}

    <div id="clientNotesSectionWrap" class="space-y-2.5">
      ${buildClientNotesTimelineInnerHtml(c)}
    </div>`;

  renderLucide(el);
  hydrateAllVisibleThumbs(el);
  hydrateClientAudioElements(el);
  renderClientNoteDraftTray(c.id);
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
            <span class="font-bold inline-flex items-center gap-1.5">${renderIconHtml(sh.icon || sh.emoji, 'w-3.5 h-3.5 text-red-600', 'calculator')} ${escHtml(sh.name)}</span>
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
    proj.updatedAt = nowTrustedMs();
    syncClientAggregates(c);
  } else {
    c.pricingIds = ids;
    c.updatedAt = nowTrustedMs();
  }
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تحديث عروض الأسعار المرتبطة');
}

function unlinkClientPricing(cid, pid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  if (proj) {
    proj.pricingIds = (proj.pricingIds || []).filter(x => x !== pid);
    proj.updatedAt = nowTrustedMs();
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
    name: `عرض سعر: ${titleName}`, icon: 'calculator', type: 'custom_item', starred: false, createdAt: nowTrustedMs(),
    linkedProductId: (proj ? proj.productId : c.productId) || null,
    config: { areaLabel: areaTxt || '', areaM2: parseAreaM2(areaTxt) || 0, margin: 50, lines: [] }
  };
  appData.pricingNodes.push(newNode);
  if (proj) {
    proj.pricingIds = proj.pricingIds || [];
    proj.pricingIds.push(newNode.id);
    proj.updatedAt = nowTrustedMs();
    syncClientAggregates(c);
  } else {
    c.pricingIds = c.pricingIds || [];
    c.pricingIds.push(newNode.id);
    c.updatedAt = nowTrustedMs();
  }
  saveData(['clients', 'pricingNodes']); closeModal();
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('');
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
  const projLogs = (c.logs || []).filter(l => (!proj || !l.projectId || l.projectId === proj.id));
  const clientMedia = [];
  projLogs.forEach(l => {
    getLogMediaList(l).forEach(m => {
      clientMedia.push({ ...m, id: uid('pm') });
    });
  });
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
  if (newStatusId === 'st_fail') {
    openFailureReasonModal(cid, newStatusId, '');
    return;
  }
  c.statusId = newStatusId;
  c.updatedAt = nowTrustedMs();
  saveData('clients'); showToast('تم تحديث حالة العميل');
}

function getFailureReasonOptions() {
  const defaults = typeof FAILURE_REASON_OPTIONS !== 'undefined' && Array.isArray(FAILURE_REASON_OPTIONS)
    ? FAILURE_REASON_OPTIONS.map(o => (typeof o === 'string'
      ? { value: o, label: o, icon: 'tag', isDefault: true }
      : { value: o.value, label: o.label, icon: o.icon || 'tag', isDefault: true }))
    : [
      { value: 'price_high', label: 'ارتفاع السعر مقارنة بميزانية العميل', icon: 'banknote', isDefault: true },
      { value: 'no_reply', label: 'تأخر الرد / العميل لا يرد', icon: 'phone-missed', isDefault: true },
      { value: 'unconvinced', label: 'فشل الإقناع / غير مقتنع بالعرض', icon: 'message-square-off', isDefault: true },
      { value: 'delayed_other', label: 'سبب آخر', icon: 'help-circle', isDefault: true }
    ];
  const customList = Array.isArray(appData && appData.failureReasons) ? appData.failureReasons : [];
  const seen = new Set(defaults.map(d => String(d.value)));
  const seenLabels = new Set(defaults.map(d => normalizeAr(d.label)));
  const out = [...defaults];
  customList.forEach(item => {
    if (!item || !item.label) return;
    const val = String(item.value || item.id || '').trim();
    const lbl = String(item.label).trim();
    if (!val || !lbl || seen.has(val) || seenLabels.has(normalizeAr(lbl))) return;
    seen.add(val);
    seenLabels.add(normalizeAr(lbl));
    out.push({ id: item.id || val, value: val, label: lbl, icon: item.icon || 'tag', isCustom: true });
  });
  return out;
}

function renderFailureReasonChipsHtml(selectedVal) {
  const opts = getFailureReasonOptions();
  return opts.map(opt => {
    const isSel = String(selectedVal) === String(opt.value);
    const chipCls = isSel
      ? 'bg-red-600 text-white border-red-600 shadow-sm'
      : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:border-red-400';
    return `
      <div class="inline-flex items-center rounded-xl border transition ${chipCls}">
        <button type="button" onclick="selectFailureReasonChip('${escAttr(opt.value)}')" class="px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1.5">
          <i data-lucide="${escAttr(opt.icon || 'tag')}" class="w-3.5 h-3.5 shrink-0"></i>
          <span>${escHtml(opt.label)}</span>
        </button>
        ${opt.isCustom ? `
          <button type="button" onclick="event.stopPropagation(); deleteCustomFailureReason('${escAttr(opt.id || opt.value)}')" title="حذف التصنيف المخصص" class="pl-2 pr-1 py-1.5 text-[10px] opacity-80 hover:opacity-100">
            <i data-lucide="x" class="w-3 h-3"></i>
          </button>` : ''}
      </div>`;
  }).join('');
}

function selectFailureReasonChip(val) {
  const hidden = document.getElementById('failReasonCat');
  const wrap = document.getElementById('failReasonChipsWrap');
  if (hidden) hidden.value = val;
  if (wrap) {
    wrap.innerHTML = renderFailureReasonChipsHtml(val);
    renderLucide(wrap);
  }
}

function addCustomFailureReasonLabel() {
  const inp = document.getElementById('newFailReasonInput');
  const label = inp ? String(inp.value || '').trim() : '';
  if (!label) {
    showToast('اكتب اسم السبب الجديد أولاً');
    if (inp) inp.focus();
    return;
  }
  const existing = getFailureReasonOptions().find(o => normalizeAr(o.label) === normalizeAr(label));
  if (existing) {
    selectFailureReasonChip(existing.value);
    if (inp) inp.value = '';
    showToast('هذا التصنيف موجود بالفعل وتم تحديده');
    return;
  }
  if (!Array.isArray(appData.failureReasons)) appData.failureReasons = [];
  const stamp = nextHlcStamp();
  const id = 'fr_' + stamp.hlcMs + '_' + Math.floor(Math.random() * 1000);
  appData.failureReasons.push({
    id,
    value: id,
    label,
    icon: 'tag',
    createdAt: stamp.hlcMs,
    updatedAt: stamp.hlcMs
  });
  saveData('failureReasons');
  if (inp) inp.value = '';
  selectFailureReasonChip(id);
  showToast('تمت إضافة ليبل السبب الجديد');
}

function deleteCustomFailureReason(reasonId) {
  if (!Array.isArray(appData.failureReasons)) return;
  const target = appData.failureReasons.find(r => r && (r.id === reasonId || r.value === reasonId));
  if (!target) return;
  appData.failureReasons = appData.failureReasons.filter(r => r && r.id !== target.id && r.value !== target.value);
  recordDeletionTombstone('failureReason', target.id);
  saveData(['failureReasons', 'tombstones']);
  const hidden = document.getElementById('failReasonCat');
  const nextVal = hidden && hidden.value === target.value ? getFailureReasonOptions()[0].value : (hidden ? hidden.value : '');
  selectFailureReasonChip(nextVal);
  showToast('تم حذف التصنيف المخصص');
}

function openFailureReasonModal(cid, targetStatusId = 'st_fail', projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const proj = projId ? findClientProject(c, projId) : null;
  const reasonOpts = getFailureReasonOptions();
  const initialVal = (proj && proj.failureCategory) || c.failureCategory || reasonOpts[0].value;
  const modalBody = `
    <div class="space-y-3 text-xs">
      <div class="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl p-2.5 text-[11px] font-bold text-red-700 dark:text-red-300">
        اختر ليبل سبب فشل التعاقد أو أضف تصنيفاً خاصاً بك لتتبّع أسباب خسارة الصفقات بدقة.
      </div>
      <input type="hidden" id="failReasonCat" value="${escAttr(initialVal)}" />
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1.5">اختر ليبل السبب *</label>
        <div id="failReasonChipsWrap" class="flex flex-wrap gap-1.5">
          ${renderFailureReasonChipsHtml(initialVal)}
        </div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/60 p-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-700/80 space-y-1.5">
        <label class="block text-[10px] font-extrabold text-zinc-500">إضافة ليبل سبب جديد (من البائع)</label>
        <div class="flex gap-1.5">
          <input id="newFailReasonInput" type="text" onkeydown="if(event.key==='Enter'){event.preventDefault();addCustomFailureReasonLabel();}" placeholder="مثال: رفض الضمان، عميل مستعجل..." class="flex-1 px-2.5 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
          <button type="button" onclick="addCustomFailureReasonLabel()" class="px-3 py-2 rounded-xl bg-zinc-900 dark:bg-red-600 text-white text-[11px] font-extrabold shrink-0 flex items-center gap-1">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i> إضافة
          </button>
        </div>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">تفاصيل إضافية (اختياري عند اختيار ليبل محدد)</label>
        <textarea id="failReasonText" rows="3" placeholder="اكتب تفاصيل الموقف (مثلاً: سعر المتر أعلى من عرض المنافس بـ 200ج، أو متابعة بعد شهرين)..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml((proj && proj.failureReason) || c.failureReason || '')}</textarea>
      </div>
      <div class="flex gap-2">
        <button onclick="cancelFailureReasonModal('${escAttr(cid)}')" class="flex-1 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold">تراجع</button>
        <button onclick="confirmFailureReason('${escAttr(cid)}', '${escAttr(targetStatusId)}', '${escAttr(projId)}')" class="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold">تأكيد وتحديث الحالة</button>
      </div>
    </div>`;
  openModal(`سبب فشل التعاقد — ${proj ? proj.name : c.name}`, modalBody);
}

function cancelFailureReasonModal(cid) {
  closeModal();
  if (activeClientId === cid) renderClientDetail(cid);
}

function confirmFailureReason(cid, targetStatusId, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const reasonOpts = getFailureReasonOptions();
  const cat = trimOf('failReasonCat') || (reasonOpts[0] ? reasonOpts[0].value : 'delayed_other');
  const reasonObj = reasonOpts.find(o => o.value === cat);
  const catLabel = reasonObj ? reasonObj.label : cat;
  const rawNote = trimOf('failReasonText');
  const note = rawNote || ((cat && cat !== 'delayed_other') ? catLabel : '');
  if (!note) {
    showToast('يجب كتابة ملاحظة توضح سبب فشل التعاقد قبل التأكيد');
    return;
  }
  const stamp = nextHlcStamp();
  const proj = projId ? findClientProject(c, projId) : null;
  if (proj) {
    proj.statusId = targetStatusId;
    proj.failureCategory = cat;
    proj.failureReason = note;
    proj.failedAt = stamp.hlcMs;
    proj.updatedAt = stamp.hlcMs;
    syncClientAggregates(c);
  }
  c.statusId = targetStatusId;
  c.failureCategory = cat;
  c.failureReason = note;
  c.failedAt = stamp.hlcMs;
  c.updatedAt = stamp.hlcMs;
  appendClientLogEntry(cid, {
    type: 'failure',
    projectId: proj ? proj.id : null,
    text: note === catLabel ? `فشل التعاقد (${catLabel})` : `فشل التعاقد (${catLabel}):\n${note}`,
    failureCategory: cat,
    deferSave: true
  }, '', true);
  saveData(['clients', 'tombstones']);
  closeModal();
  if (activeClientId === cid) renderClientDetail(cid);
  renderClients();
  showToast('تم توثيق سبب فشل التعاقد وتحديث الحالة');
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
            <div class="font-bold flex items-center gap-1 flex-wrap"><i data-lucide="calendar" class="w-3 h-3 text-zinc-500"></i> ${escHtml(r.date)} • <span class="text-red-600 dark:text-red-400 inline-flex items-center gap-0.5"><i data-lucide="alarm-clock" class="w-3 h-3"></i> ${escHtml(typeof formatTime12hAr === 'function' ? formatTime12hAr(r.time) : r.time)}</span></div>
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
  const projects = ensureClientProjects(c);
  const editProjHtml = projects.length ? renderCustomSelect({
    id: 'editLogProjId',
    value: l.projectId || '',
    title: 'تخصيص الملاحظة لمشروع',
    allowEmpty: false,
    options: [
      { value: '', label: 'عام للعميل', icon: 'user' },
      ...projects.map(p => ({ value: p.id, label: p.name, icon: 'folder' }))
    ]
  }) : '';

  openModal('تعديل الملاحظة والمنبهات', `
    <div class="space-y-3 text-xs">
      ${editProjHtml ? `
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">ارتباط الملاحظة بالمشروع:</label>
          ${editProjHtml}
        </div>` : ''}
      <textarea id="editLogTxt" rows="4" placeholder="اكتب نص الملاحظة..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${escHtml(l.text || '')}</textarea>
      <div id="editLogRemindersList">${renderEditLogRemindersSection(cid, l)}</div>
      <button onclick="saveEditedClientLog('${escAttr(cid)}', '${escAttr(lid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديل</button>
    </div>`);
}

function saveEditedClientLog(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l) return;
  l.text = document.getElementById('editLogTxt').value.trim();
  const projSel = document.getElementById('editLogProjId');
  if (projSel) l.projectId = projSel.value || null;
  l.updatedAt = nowTrustedMs();
  c.updatedAt = nowTrustedMs();
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تعديل الملاحظة');
}

function deleteClientLog(cid, lid) {
  const targetClient = appData.clients.find(x => x.id === cid);
  const targetLog = targetClient ? (targetClient.logs || []).find(x => x.id === lid) : null;
  if (targetLog && (targetLog.isInitialCreationLog || targetLog.type === 'created')) {
    return showToast('لا يمكن حذف سجل إنشاء العميل الأساسي');
  }
  confirmAction('حذف ملاحظة', 'هل أنت متأكد من حذف هذه الملاحظة وجميع مرفقاتها؟', async () => {
    const c = appData.clients.find(x => x.id === cid);
    if (!c) return;
    const target = c.logs.find(x => x.id === lid);
    if (target) {
      for (const m of getLogMediaList(target)) await deleteMediaBinaryFiles(m);
      for (const a of getLogAudioList(target)) await deleteMediaBinaryFiles(a);
      for (const f of getLogFilesList(target)) await deleteMediaBinaryFiles(f);
    }
    c.logs = c.logs.filter(x => x.id !== lid);
    c.updatedAt = nowTrustedMs();
    _clientExpandedLogIds.delete(lid);
    _clientExpandedTextLogIds.delete(lid);
    if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('log', lid);
    saveData(['clients', 'tombstones']);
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

let _addClientAfterCallMeta = null;

function openAddClientModal(opts = {}) {
  const cfg = (opts && typeof opts === 'object') ? opts : {};
  _addClientAfterCallMeta = cfg.afterAnsweredCall ? {
    durationSec: Number(cfg.callDurationSec) || 0,
    phone: cfg.prefillPhone || ''
  } : null;

  const defaultFollowSt = (appData.clientStatuses || []).find(st => st.id === 'st_follow');
  const defaultStatusId = defaultFollowSt ? defaultFollowSt.id : ((appData.clientStatuses && appData.clientStatuses[0]) ? appData.clientStatuses[0].id : 'st_follow');
  const statusSelectHtml = renderCustomSelect({
    id: 'cStatus',
    value: defaultStatusId,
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
  openModal(cfg.afterAnsweredCall ? 'تسجيل عميل جديد بعد المكالمة' : 'إضافة عميل جديد', `
    <div class="space-y-2.5 text-xs">
      ${cfg.afterAnsweredCall ? `
        <div class="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-2.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <i data-lucide="phone-call" class="w-4 h-4 text-emerald-600 shrink-0"></i>
          <span>تم الرد على المكالمة${cfg.callDurationSec ? ` (${cfg.callDurationSec} ثانية)` : ''} — أكمل بيانات العميل وسجل نتيجة الاتصال.</span>
        </div>` : ''}
      <input id="cName" value="${escAttr(cfg.prefillName || '')}" placeholder="اسم العميل / المكان" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold" />
      <input id="cPhone" type="tel" dir="ltr" value="${escAttr(cfg.prefillPhone || '')}" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-mono text-right" />
      <div class="grid grid-cols-2 gap-2">
        <input id="cArea" value="${escAttr(cfg.prefillArea || '')}" placeholder="المنطقة / العنوان" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <div>${statusSelectHtml}</div>
      </div>
      ${cfg.afterAnsweredCall ? `
        <div>
          <label class="block text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">نتيجة المكالمة الأولى (اختياري)</label>
          <textarea id="cCallNote" rows="2" placeholder="مثلاً: العميل طلب معاينة غداً الساعة 4 عصراً في الشيخ زايد..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-emerald-300 dark:border-emerald-800 rounded-xl"></textarea>
        </div>` : ''}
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
  const statusId = document.getElementById('cStatus').value || 'st_follow';
  const mapsUrl = normalizeLocationUrlInput(valOf('cMapsUrl'));
  const stamp = nextHlcStamp();
  const initialStId = statusId === 'st_fail' ? 'st_follow' : statusId;

  const projects = [];
  if (projNameTxt || productId || modelTxt || projArea || pricePerM2 || discount || invAmt) {
    projects.push({
      id: uid('proj'),
      name: projNameTxt || modelTxt || 'المشروع الأساسي',
      statusId: initialStId,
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
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso,
      updatedAt: stamp.hlcMs
    });
  }

  const newClientId = uid('c');
  const stName = getStatusObj(initialStId).name;
  const creationLog = {
    id: uid('lg'),
    date: stamp.isoDate,
    createdAt: stamp.hlcMs,
    createdAtUtc: stamp.utcIso,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    isInitialCreationLog: true,
    starred: false,
    projectId: projects[0] ? projects[0].id : null,
    type: 'created',
    text: `تم إنشاء ملف العميل والحالة: ${stName}${modelTxt ? ` — المنتج: ${modelTxt}` : ''}${projArea ? ` (${projArea})` : ''}`,
    files: [],
    audioList: [],
    mediaItems: [],
    reminders: []
  };

  const afterCallMeta = _addClientAfterCallMeta;
  _addClientAfterCallMeta = null;
  const callNoteTxt = trimOf('cCallNote');
  const initialLogs = [creationLog];
  if (afterCallMeta || callNoteTxt) {
    const callStamp = nextHlcStamp();
    const durPart = (afterCallMeta && afterCallMeta.durationSec > 0) ? ` (مدة المكالمة: ${afterCallMeta.durationSec} ثانية)` : '';
    initialLogs.push({
      id: uid('lg'),
      date: callStamp.isoDate,
      createdAt: callStamp.hlcMs,
      createdAtUtc: callStamp.utcIso,
      hlcMs: callStamp.hlcMs,
      hlcCounter: callStamp.hlcCounter,
      deviceId: callStamp.deviceId,
      starred: false,
      projectId: projects[0] ? projects[0].id : null,
      type: 'call',
      text: callNoteTxt
        ? `نتيجة مكالمة الهاتف${durPart}:\n${callNoteTxt}`
        : `تم التواصل هاتفياً مع العميل بنجاح${durPart}`,
      files: [],
      audioList: [],
      mediaItems: [],
      reminders: []
    });
  }

  appData.clients.unshift({
    id: newClientId,
    name,
    phone: document.getElementById('cPhone').value.trim(),
    area: document.getElementById('cArea').value.trim(),
    mapsUrl,
    statusId: initialStId,
    productId,
    model: projects.length ? projects.map(p => p.name).join(' + ') : modelTxt,
    projectArea: projArea,
    pricePerM2,
    discount,
    agreedPrice: invAmt ? formatMoneyEgp(invAmt) : agreedPrice,
    invoiceAmount: invAmt,
    projects,
    pricingIds: [],
    createdAt: stamp.hlcMs,
    createdAtUtc: stamp.utcIso,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    updatedAt: stamp.hlcMs,
    logs: initialLogs
  });
  saveData('clients'); closeModal();
  if (afterCallMeta) {
    openClient(newClientId);
  } else {
    renderClients();
  }
  if (typeof activeTab !== 'undefined' && activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
  showToast('تمت إضافة العميل وتوثيق سجل الإنشاء');
  if (statusId === 'st_fail') {
    openFailureReasonModal(newClientId, 'st_fail', projects[0] ? projects[0].id : '');
  }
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
  const nextStatusId = document.getElementById('ecStatus').value;
  const changedToFail = nextStatusId === 'st_fail' && c.statusId !== 'st_fail';
  c.name = nm;
  c.phone = document.getElementById('ecPhone').value.trim();
  c.area = document.getElementById('ecArea').value.trim();
  c.mapsUrl = normalizeLocationUrlInput(valOf('ecMapsUrl'));
  if (!changedToFail) c.statusId = nextStatusId;
  c.updatedAt = nowTrustedMs();
  syncClientAggregates(c);
  saveData('clients'); closeModal(); renderClientDetail(cid);
  if (changedToFail) {
    openFailureReasonModal(cid, 'st_fail', '');
  } else {
    showToast('تم تحديث بيانات العميل');
  }
}

function deleteClient(cid) {
  const c = appData.clients.find(x => x.id === cid);
  confirmAction('حذف عميل', `هل أنت متأكد من حذف العميل «${c ? c.name : ''}» وكل سجل متابعاته؟`, async () => {
    if (c && Array.isArray(c.logs)) {
      for (const l of c.logs) {
        if (l.media) await deleteMediaBinaryFiles(l.media);
        if (l.audioMedia) await deleteMediaBinaryFiles(l.audioMedia);
        if (l.file) await deleteMediaBinaryFiles(l.file);
        if (l.id && typeof recordDeletionTombstone === 'function') recordDeletionTombstone('log', l.id);
      }
    }
    if (c && Array.isArray(c.projects) && typeof recordDeletionTombstone === 'function') {
      c.projects.forEach(p => {
        if (p && p.id) recordDeletionTombstone('project', p.id);
        (p && Array.isArray(p.payments) ? p.payments : []).forEach(pay => { if (pay && pay.id) recordDeletionTombstone('payment', pay.id); });
      });
    }
    if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('client', cid);
    appData.clients = appData.clients.filter(x => x.id !== cid);
    activeClientId = null;
    _clientProjectPageId = null;
    saveData(['clients', 'tombstones']);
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
    if (_clientProjectPageId) {
      projId = _clientProjectPageId;
    } else {
      const selEl = document.getElementById('logProjectId');
      if (selEl && selEl.value) projId = selEl.value;
      else if (_activeClientProjectId && _activeClientProjectId !== 'all') projId = _activeClientProjectId;
    }
  }
  const mediaItems = Array.isArray(logFields.mediaItems) ? logFields.mediaItems : (logFields.media ? [logFields.media] : []);
  const files = Array.isArray(logFields.files) ? logFields.files : (logFields.file ? [logFields.file] : []);
  const audioList = Array.isArray(logFields.audioList) ? logFields.audioList : (logFields.audioMedia ? [logFields.audioMedia] : []);
  const stamp = nextHlcStamp();
  const entry = {
    id: uid('l'),
    date: logFields.date || stamp.isoDate,
    createdAt: logFields.createdAt || stamp.hlcMs,
    createdAtUtc: logFields.createdAtUtc || stamp.utcIso,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    isInitialCreationLog: !!logFields.isInitialCreationLog,
    starred: !!logFields.starred,
    projectId: projId,
    type: logFields.type || 'text',
    text: logFields.text || '',
    file: files[0] || null,
    files,
    audio: null,
    audioMedia: audioList[0] || null,
    audioList,
    media: mediaItems[0] || null,
    mediaItems,
    reminders
  };
  c.logs = c.logs || [];
  c.logs.push(entry);
  c.updatedAt = stamp.hlcMs;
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
  if (_nativeAudioRecordingClientId || (mediaRecorder && mediaRecorder.state === 'recording')) {
    return showToast('أوقف التسجيل الصوتي أولاً قبل حفظ الملاحظة');
  }
  if (typeof clearAnsweredCallContextBadge === 'function') clearAnsweredCallContextBadge(cid);
  const inp = document.getElementById('logText');
  const draft = ensureClientNoteDraft(cid, true);
  let txt = inp ? inp.value.trim() : (draft.text || '').trim();
  const mediaItems = (draft.mediaItems || []).map(x => {
    const clean = { ...x };
    if (clean._draftUrl) delete clean._draftUrl;
    return clean;
  });
  const files = (draft.files || []).map(x => {
    const clean = { ...x };
    if (clean._draftUrl) delete clean._draftUrl;
    return clean;
  });
  const audioList = (draft.audioItems || []).map(x => {
    const clean = { ...x };
    if (clean._draftUrl) {
      try { URL.revokeObjectURL(clean._draftUrl); } catch (e) { handleAppError('clients.revokeAudioDraftUrl', e, { silent: true }); }
      delete clean._draftUrl;
    }
    return clean;
  });
  const reminders = typeof consumeDraftRemindersForClient === 'function' ? consumeDraftRemindersForClient(cid) : [];

  if (!txt && !mediaItems.length && !files.length && !audioList.length && !reminders.length) {
    return showToast('اكتب ملاحظة أو أضف صورة / فيديو / صوت / ملف / منبه أولاً');
  }
  if (!txt && reminders.length && !mediaItems.length && !files.length && !audioList.length) {
    txt = reminders[0].desc || 'موعد متابعة مجدول';
  }

  let selectedProjId = _clientProjectPageId || '';
  if (!selectedProjId) {
    const selEl = document.getElementById('logProjectId');
    selectedProjId = selEl ? selEl.value : (draft.projectId || (_activeClientProjectId !== 'all' ? _activeClientProjectId : ''));
  }

  const logType = mediaItems[0] ? mediaItems[0].kind : (audioList.length ? 'voice' : (files.length ? 'file' : 'text'));
  _clientDraftsById.set(String(cid), { clientId: String(cid), projectId: selectedProjId || '', text: '', mediaItems: [], files: [], audioItems: [] });
  _clientNoteDraft = _clientDraftsById.get(String(cid));
  if (inp) inp.value = '';

  appendClientLogEntry(
    cid,
    {
      type: logType,
      projectId: selectedProjId || null,
      text: txt,
      media: mediaItems[0] || null,
      mediaItems,
      file: files[0] || null,
      files,
      audioMedia: audioList[0] || null,
      audioList,
      reminders
    },
    reminders.length ? 'تم حفظ الملاحظة وضبط المنبهات في الكالندر' : 'تم حفظ الملاحظة والمرفقات بنجاح'
  );
}

function resetVoiceRecordButtonUi() {
  const lbl = document.getElementById('recLabel');
  const btn = document.getElementById('recVoiceBtn');
  if (lbl) lbl.textContent = 'صوت';
  if (btn) btn.classList.remove('ring-2', 'ring-red-500');
}

async function stopNativeClientVoiceRecord(targetCid) {
  clearInterval(recordTimer);
  _nativeAudioRecordingClientId = null;
  resetVoiceRecordButtonUi();
  const native = getNativePlugin();
  if (!native || !native.stopNativeAudioRecord) return;
  try {
    const res = await native.stopNativeAudioRecord({ discard: false });
    if (!res || res.cancelled || res.empty || !res.filePath) {
      showToast('التسجيل قصير جداً أو لم يلتقط صوتاً — حاول التحدث بوضوح ثم الإيقاف');
      return;
    }
    stageClientDraftAudio(targetCid, {
      kind: 'audio',
      id: res.id || uid('aud'),
      name: res.name || 'voice.m4a',
      filePath: res.filePath,
      blobKey: '',
      mimeType: res.mimeType || 'audio/mp4',
      size: Number(res.size) || 0,
      durationSec: Number(res.durationSec) || recordSeconds || 1,
      _draftUrl: res.streamUrl || ''
    });
    showToast('تمت إضافة التسجيل الصوتي للمسودة — اكتب ملاحظتك ثم اضغط حفظ');
  } catch (err) {
    handleAppError('clients.stopNativeVoiceRecord', err, { userMessage: 'تعذر حفظ التسجيل الصوتي' });
  }
}

async function toggleVoiceRecord(cid) {
  const native = getNativePlugin();

  if (_nativeAudioRecordingClientId) {
    await stopNativeClientVoiceRecord(_nativeAudioRecordingClientId || cid);
    return;
  }

  if (mediaRecorder && mediaRecorder.state === 'recording') {
    _recordingCancelMode = false;
    try { if (typeof mediaRecorder.requestData === 'function') mediaRecorder.requestData(); } catch (e) { handleAppError('clients.requestAudioData', e, { silent: true }); }
    mediaRecorder.stop();
    clearInterval(recordTimer);
    return;
  }

  const op = beginAsyncOp(`voiceRec:${cid}`, { clientId: cid });

  // Prefer Android native MediaRecorder on Capacitor APK so mic permissions & codecs never fail inside WebView
  if (native && native.startNativeAudioRecord) {
    try {
      const startRes = await native.startNativeAudioRecord();
      if (!isAsyncOpValid(op)) {
        if (native.stopNativeAudioRecord) {
          native.stopNativeAudioRecord({ discard: true }).catch(e => handleAppError('clients.discardStaleNativeRec', e, { silent: true }));
        }
        return;
      }
      if (startRes && startRes.started) {
        _nativeAudioRecordingClientId = op.snapshot.clientId;
        recordSeconds = 0;
        const lbl = document.getElementById('recLabel');
        const btn = document.getElementById('recVoiceBtn');
        if (lbl) lbl.textContent = 'إيقاف (0ث)';
        if (btn) btn.classList.add('ring-2', 'ring-red-500');
        clearInterval(recordTimer);
        recordTimer = setInterval(() => {
          recordSeconds++;
          const l = document.getElementById('recLabel');
          if (l) l.textContent = `إيقاف (${recordSeconds}ث)`;
          if (recordSeconds >= 180) {
            stopNativeClientVoiceRecord(_nativeAudioRecordingClientId || op.snapshot.clientId);
          }
        }, 1000);
        return;
      }
    } catch (nativeErr) {
      const msg = String((nativeErr && nativeErr.message) || nativeErr || '');
      handleAppError('clients.startNativeAudioRecord', nativeErr, { silent: true });
      if (msg.includes('صلاحية') || msg.includes('التسجيل') || msg.includes('الميكروفون')) {
        resetVoiceRecordButtonUi();
        showToast(msg);
        return;
      }
    }
  }

  if (native && native.ensureAudioPermission) {
    try {
      const p = await native.ensureAudioPermission();
      if (!p || !p.granted) {
        showToast('يرجى السماح بصلاحية الميكروفون للتسجيل الصوتي');
        return;
      }
    } catch (e) {
      handleAppError('clients.ensureAudioPermission', e, { silent: true });
    }
  }
  if (!isAsyncOpValid(op)) return;

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
    showToast('التسجيل الصوتي غير مدعوم في هذا المتصفح');
    return;
  }

  try {
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (!isAsyncOpValid(op)) {
      try { audioStream.getTracks().forEach(t => t.stop()); } catch (e) { handleAppError('clients.stopStaleAudio', e, { silent: true }); }
      audioStream = null;
      return;
    }
    audioChunks = [];
    _recordingCancelMode = false;

    const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4']
      .find(m => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';

    mediaRecorder = preferredMime ? new MediaRecorder(audioStream, { mimeType: preferredMime }) : new MediaRecorder(audioStream);
    mediaRecorder.ondataavailable = e => { if (e.data && e.data.size > 0) audioChunks.push(e.data); };
    mediaRecorder.onstop = async () => {
      if (audioStream) {
        try { audioStream.getTracks().forEach(t => t.stop()); } catch (e) { handleAppError('clients.stopAudioTracks', e, { silent: true }); }
        audioStream = null;
      }
      resetVoiceRecordButtonUi();
      if (_recordingCancelMode) return;
      const mimeType = (mediaRecorder && mediaRecorder.mimeType) || preferredMime || 'audio/webm';
      const ext = mimeType.includes('mp4') ? 'm4a' : (mimeType.includes('ogg') ? 'ogg' : 'webm');
      const blob = new Blob(audioChunks, { type: mimeType });
      if (!blob.size) {
        showToast('التسجيل قصير جداً أو لم يلتقط صوتاً');
        return;
      }

      const key = uid('aud');
      try {
        const saved = await saveMediaBinary(key, blob, ext, 'media');
        if (!saved || !saved.verified) {
          throw createTypedError('IO_VERIFICATION_FAILED', 'Voice clip write verification failed', 'فشل التحقق من حفظ التسجيل الصوتي');
        }
        let draftUrl = '';
        try { draftUrl = URL.createObjectURL(blob); } catch (e) { handleAppError('clients.audioDraftUrl', e, { silent: true }); }
        stageClientDraftAudio(op.snapshot.clientId, {
          kind: 'audio',
          id: key,
          name: `${key}.${ext}`,
          filePath: saved.filePath,
          blobKey: saved.blobKey,
          mimeType,
          size: saved.size || blob.size,
          durationSec: recordSeconds || 1,
          _draftUrl: draftUrl
        });
        showToast('تمت إضافة التسجيل الصوتي للمسودة — اكتب ملاحظتك ثم اضغط حفظ');
      } catch (err) {
        handleAppError('clients.saveVoiceClip', err, { userMessage: (err && err.userMessage) || 'تعذر حفظ التسجيل الصوتي' });
      }
    };

    mediaRecorder.start(500);
    recordSeconds = 0;
    const lbl = document.getElementById('recLabel');
    const btn = document.getElementById('recVoiceBtn');
    if (lbl) lbl.textContent = 'إيقاف (0ث)';
    if (btn) btn.classList.add('ring-2', 'ring-red-500');
    clearInterval(recordTimer);
    recordTimer = setInterval(() => {
      recordSeconds++;
      const l = document.getElementById('recLabel');
      if (l) l.textContent = `إيقاف (${recordSeconds}ث)`;
    }, 1000);
  } catch (e) {
    resetVoiceRecordButtonUi();
    handleAppError('clients.toggleVoiceRecord', e, { userMessage: 'تعذر تشغيل الميكروفون — تأكد من الصلاحية' });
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
  const op = beginAsyncOp(`attachDoc:${cid}`, { clientId: cid });
  const native = getNativePlugin();

  if (native && native.pickDocument) {
    try {
      const res = await native.pickDocument({ multiple: true });
      if (!isAsyncOpValid(op)) return;
      if (!res || res.cancelled) return;
      const docs = Array.isArray(res.items) && res.items.length
        ? res.items
        : (res.filePath ? [res] : []);
      if (res.rejectedMediaCount > 0 && !docs.length) {
        return showToast('خانة الملف للمستندات فقط — استخدم زر صورة أو فيديو للوسائط');
      }
      if (!docs.length) return;
      const formattedDocs = docs.map(doc => ({
        id: uid('doc'),
        name: doc.name,
        size: fmtBytes(doc.size || 0),
        filePath: doc.filePath,
        mimeType: doc.mimeType || ''
      }));
      stageClientDraftFiles(op.snapshot.clientId, formattedDocs);
      const warn = res.rejectedMediaCount > 0 ? ' (تم تجاهل صور/فيديو — استخدم خانتها)' : '';
      showToast((formattedDocs.length > 1 ? `تم تجهيز ${formattedDocs.length} ملفات في المسودة` : 'تم تجهيز الملف في المسودة') + warn);
      return;
    } catch (e) {
      handleAppError('clients.pickDocumentNative', e, { silent: true });
    }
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
    try {
      const formattedDocs = [];
      for (let i = 0; i < validDocs.length; i++) {
        const file = validDocs[i];
        const key = uid('doc');
        const ext = ((file.name || '').split('.').pop() || 'bin').toLowerCase();
        const saved = await saveMediaBinary(key, file, ext, 'media');
        if (!saved || !saved.verified) {
          throw createTypedError('IO_VERIFICATION_FAILED', 'Document attachment save failed verification', 'فشل التحقق من حفظ الملف المرفق');
        }
        formattedDocs.push({
          id: key,
          name: file.name,
          size: fmtBytes(file.size || 0),
          filePath: saved.filePath,
          blobKey: saved.blobKey,
          mimeType: file.type || ''
        });
      }
      stageClientDraftFiles(op.snapshot.clientId, formattedDocs);
      showToast((formattedDocs.length > 1 ? `تم تجهيز ${formattedDocs.length} ملفات في المسودة` : 'تم تجهيز الملف في المسودة') + (skippedCount ? ' (تم تجاهل الوسائط)' : ''));
    } catch (err) {
      handleAppError('clients.saveWebDoc', err, { userMessage: (err && err.userMessage) || 'تعذر حفظ الملف المرفق' });
    }
  };
  input.click();
}

async function openClientAttachedFile(cid, lid) {
  return openClientDocItem(cid, lid, 0);
}

async function shareClientAttachedFile(cid, lid) {
  return shareClientDocItem(cid, lid, 0);
}

/* ==================== LOCATION LINKS (GOOGLE MAPS / UBER / OTHER) ==================== */
function renderClientLocationSection(c) {
  const loc = buildLocationAppUrls(c);
  return `
    <div class="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5 text-xs">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-bold text-zinc-600 dark:text-zinc-300 flex items-center gap-1 min-w-0">
          <i data-lucide="map-pin" class="w-3.5 h-3.5 text-blue-600 shrink-0"></i>
          <span>${loc.hasSavedLink ? 'موقع محفوظ' : (c.area ? 'الموقع بالمنطقة' : 'بدون رابط موقع')}</span>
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
  } catch (e) {
    handleAppError('clients.pasteClipboard', e, { silent: true });
  }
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
        return `<button type="button" onclick="selectClientProjectView('${escAttr(c.id)}', '${escAttr(p.id)}')" class="px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 border transition truncate max-w-[160px] inline-flex items-center gap-1 ${act ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}"><i data-lucide="folder" class="w-3 h-3 shrink-0"></i> ${escHtml(p.name)}</button>`;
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
          ? `<span class="text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-full">خالص</span>`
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
              <span class="text-xs font-extrabold font-display truncate inline-flex items-center gap-1"><i data-lucide="folder" class="w-3.5 h-3.5 text-purple-600 shrink-0"></i> ${escHtml(p.name)}</span>
              ${stObj ? statusBadgeHtml(p.statusId, statusMap) : ''}
              ${remBadge}
            </div>
            <div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              ${escHtml(p.model || (linkedProdNode ? linkedProdNode.name : 'بدون منتج محدد'))}${p.projectArea ? ' • ' + escHtml(p.projectArea) : ''}${pricingIds.length ? ` • ${pricingIds.length} عرض سعر` : ''}
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="event.stopPropagation(); openClientProjectPage('${escAttr(c.id)}', '${escAttr(p.id)}')" title="فتح صفحة المشروع والملاحظات"
              class="px-2 py-1 rounded-lg bg-zinc-900 dark:bg-red-600 text-white text-[10px] font-extrabold hover:opacity-90 flex items-center gap-1">
              <span>صفحة المشروع</span>
              <i data-lucide="arrow-up-left" class="w-3 h-3"></i>
            </button>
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
    existing.updatedAt = nowTrustedMs();
    _activeClientProjectId = existing.id;
    _expandedClientProjects.add(existing.id);
  } else {
    const stamp = nextHlcStamp();
    const newProj = {
      id: uid('proj'),
      name: finalName,
      statusId: valOf('cpStatusId', c.statusId || 'st_follow'),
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
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso,
      updatedAt: stamp.hlcMs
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
    if (proj && Array.isArray(proj.payments) && typeof recordDeletionTombstone === 'function') {
      proj.payments.forEach(p => { if (p && p.id) recordDeletionTombstone('payment', p.id); });
    }
    if (typeof recordDeletionTombstone === 'function') {
      recordDeletionTombstone('project', projId);
    }
    c.projects = ensureClientProjects(c).filter(p => p.id !== projId);
    _expandedClientProjects.delete(projId);
    if (_activeClientProjectId === projId) _activeClientProjectId = 'all';
    syncClientAggregates(c);
    c.updatedAt = nowTrustedMs();
    saveData(['clients', 'tombstones']);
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
      remText = 'خالص';
      remClass = 'text-emerald-600 dark:text-emerald-400';
    } else {
      remText = formatMoneyEgp(summary.remaining);
      remClass = 'text-red-600 dark:text-red-400';
    }
  }

  const rowsHtml = newestFirst.length ? newestFirst.map(p => {
    const stageNum = stageMap.get(p.id) || 1;
    const hm = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(p.createdAtUtc || p.createdAt || p.date) : null;
    const friendlyDate = (typeof formatDateFriendlyAr === 'function' && p.date) ? formatDateFriendlyAr(p.date) : (p.date || '');
    const hmStr = hm && hm.hhmm24 ? ` • ${hm.hhmm24}` : '';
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
        <div class="text-[10px] text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1"><i data-lucide="calendar" class="w-3 h-3"></i> ${escHtml((friendlyDate || p.date || 'غير محدد') + hmStr)}</div>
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
            </button>` : '<span class="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">مسددة بالكامل</span>'}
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
  proj.updatedAt = nowTrustedMs();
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
    const newTotalPaid = Math.round((otherPaid + paidNum) * 100) / 100;
    const newRem = Math.max(0, Math.round((inv - newTotalPaid) * 100) / 100);
    hint.className = 'text-[11px] font-bold px-3 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200';
    hint.textContent = `بعد الحفظ: إجمالي المدفوع ${formatMoneyEgp(newTotalPaid)} • المتبقي ${newRem <= 0 ? 'خالص' : formatMoneyEgp(newRem)}`;
  } else {
    hint.className = 'text-[11px] font-bold px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300';
    hint.textContent = 'أدخل إجمالي الفاتورة أولاً للتحقق من عدم تجاوز المستحق';
  }
}

function saveClientPayment(cid, projId, paymentId = '') {
  const c = appData.clients.find(x => x.id === cid);
  const proj = c ? findClientProject(c, projId) : null;
  if (!c || !proj) return;
  const rawAmt = parseMoneyAmount(valOf('payAmount'));
  const amt = Math.round((rawAmt || 0) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) return showToast('أدخل مبلغ الدفعة بشكل صحيح');

  const summary = getProjectPaymentSummary(proj);
  let invoiceVal = summary.hasInvoice ? Math.round(summary.invoice * 100) / 100 : 0;
  const optInvEl = document.getElementById('payInvOpt');
  if (!summary.hasInvoice) {
    const optInv = optInvEl ? parseMoneyAmount(optInvEl.value) : NaN;
    if (!Number.isFinite(optInv) || optInv <= 0) {
      return showToast('أدخل إجمالي فاتورة المشروع أولاً (لا يمكن تسجيل دفعة بدون فاتورة)');
    }
    invoiceVal = Math.round(optInv * 100) / 100;
  }

  let otherPaid = 0;
  (proj.payments || []).forEach(x => {
    if (paymentId && x.id === paymentId) return;
    const a = parseMoneyAmount(x.amount);
    if (Number.isFinite(a) && a > 0) otherPaid = Math.round((otherPaid + a) * 100) / 100;
  });
  const maxAllowed = Math.max(0, Math.round((invoiceVal - otherPaid) * 100) / 100);

  if (maxAllowed <= 0) {
    return showToast(`تم سداد كامل الفاتورة بالفعل (${formatMoneyEgp(invoiceVal)})`);
  }
  if (amt > maxAllowed + 0.009) {
    return showToast(`مرفوض: لا يمكن دفع مبلغ أكبر من المتبقي المستحق للشركة (${formatMoneyEgp(maxAllowed)})`);
  }

  if (!summary.hasInvoice) {
    proj.invoiceAmount = invoiceVal;
    proj.agreedPrice = formatMoneyEgp(invoiceVal);
  }

  const stamp = nextHlcStamp();
  const dateVal = trimOf('payDate') || stamp.isoDate;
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
        updatedAt: stamp.hlcMs
      };
    }
  } else {
    proj.payments.push({
      id: uid('pay'),
      amount: amt,
      date: dateVal,
      method: methodVal,
      note: noteVal,
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso,
      hlcMs: stamp.hlcMs,
      hlcCounter: stamp.hlcCounter,
      deviceId: stamp.deviceId
    });
    const addLogChk = document.getElementById('payAddLogChk');
    if (addLogChk && addLogChk.checked) {
      const remAfter = Math.max(0, Math.round((maxAllowed - amt) * 100) / 100);
      appendClientLogEntry(cid, {
        type: 'text',
        projectId: proj.id,
        deferSave: true,
        text: `دفعة مسددة (${proj.name}): ${formatMoneyEgp(amt)} (${methodVal}) بتاريخ ${dateVal}${noteVal ? '\nملاحظة: ' + noteVal : ''}\nالمتبقي: ${remAfter <= 0 ? 'خالص' : formatMoneyEgp(remAfter)}`
      }, '', true);
    }
  }

  proj.updatedAt = stamp.hlcMs;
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
    proj.updatedAt = nowTrustedMs();
    if (typeof recordDeletionTombstone === 'function') {
      recordDeletionTombstone('payment', paymentId);
    }
    syncClientAggregates(c);
    saveData(['clients', 'tombstones']);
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
  msg += `• *العميل:* ${c.name}\n`;
  if (proj) msg += `• *المشروع:* ${proj.name}\n`;
  if (s.hasInvoice) msg += `• *إجمالي الفاتورة:* ${formatMoneyEgp(s.invoice)}\n`;
  msg += `• *إجمالي المدفوع:* ${formatMoneyEgp(s.totalPaid)}\n`;
  if (s.hasInvoice) {
    msg += `• *المتبقي:* ${s.remaining <= 0 ? 'مسدد بالكامل' : formatMoneyEgp(s.remaining)}\n`;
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
  try { return localStorage.getItem('elfarouk_office_wa') || ''; } catch (e) { handleAppError('clients.getOfficeWa', e, { silent: true }); return ''; }
}

function setSavedOfficeWhatsApp(val) {
  try { localStorage.setItem('elfarouk_office_wa', String(val || '').trim()); } catch (e) { handleAppError('clients.setOfficeWa', e, { silent: true }); }
  if (typeof idbSetMeta === 'function') {
    idbSetMeta('officeWaPhone', String(val || '').trim()).catch(err => handleAppError('clients.setOfficeWaIdb', err, { silent: true }));
  }
}

function parseQuoteDiscountValue(discRaw, grossBase = 0) {
  const s = toAsciiDigits(String(discRaw || '')).trim();
  if (!s) return 0;
  if (s.includes('%')) {
    const pct = parseMoneyAmount(s.replace('%', ''));
    if (Number.isFinite(pct) && pct > 0 && Number.isFinite(grossBase) && grossBase > 0) {
      return Math.round(((pct / 100) * grossBase) * 100) / 100;
    }
    return 0;
  }
  const v = parseMoneyAmount(s);
  return (Number.isFinite(v) && v > 0) ? v : 0;
}

function openOfficeQuoteRequestModal(cid, projId = '') {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const projects = ensureClientProjects(c);
  const targetProjId = projId || _clientProjectPageId || (_activeClientProjectId !== 'all' ? _activeClientProjectId : '') || (projects[0] ? projects[0].id : '');
  const proj = targetProjId ? findClientProject(c, targetProjId) : null;
  const srcObj = proj || c;
  const summary = proj ? getProjectPaymentSummary(proj) : getClientPaymentSummary(c);

  const areaNum = parseAreaM2(srcObj.projectArea);
  const invNum = summary.hasInvoice ? summary.invoice : parseMoneyAmount(srcObj.agreedPrice);
  const existingRate = parseMoneyAmount(srcObj.pricePerM2);
  const discNum = parseQuoteDiscountValue(srcObj.discount, 0);

  let initialMode = 'gross';
  let initialTotal = '';
  let initialRate = '';

  if (Number.isFinite(areaNum) && areaNum > 0 && Number.isFinite(existingRate) && existingRate > 0) {
    // Project already records pre-discount unit rate: compute clean pre-discount gross first!
    const grossFromRate = Math.round(areaNum * existingRate * 100) / 100;
    initialRate = String(existingRate);
    if (Number.isFinite(invNum) && invNum > 0 && discNum > 0 && Math.abs((grossFromRate - discNum) - invNum) <= Math.max(5, 0.01 * grossFromRate)) {
      initialMode = 'net';
      initialTotal = String(invNum);
    } else {
      initialMode = 'gross';
      initialTotal = String(grossFromRate);
    }
  } else if (Number.isFinite(invNum) && invNum > 0 && Number.isFinite(areaNum) && areaNum > 0) {
    // Stored invoiceAmount in CRM is Net (area*rate - discount), so derive pre-discount gross = net + discount before dividing!
    if (discNum > 0) {
      initialMode = 'net';
      initialTotal = String(invNum);
      const gross = invNum + discNum;
      initialRate = String(Math.round((gross / areaNum) * 100) / 100);
    } else {
      initialMode = 'gross';
      initialTotal = String(invNum);
      initialRate = String(Math.round((invNum / areaNum) * 100) / 100);
    }
  } else if (Number.isFinite(existingRate) && existingRate > 0) {
    initialRate = String(existingRate);
    if (Number.isFinite(areaNum) && areaNum > 0) {
      initialTotal = String(Math.round(areaNum * existingRate * 100) / 100);
    }
  } else if (Number.isFinite(invNum) && invNum > 0) {
    initialMode = discNum > 0 ? 'net' : 'gross';
    initialTotal = String(invNum);
  }

  const linkedProdNode = (srcObj.productId && typeof getCatalogNodeById === 'function') ? getCatalogNodeById(srcObj.productId) : null;
  const defaultProdLabel = linkedProdNode
    ? (typeof getCatalogPathText === 'function' ? getCatalogPathText(linkedProdNode.id) : linkedProdNode.name)
    : (srcObj.model || '');

  const clientImages = getSortedClientMediaLogs(c).filter(m => m.kind === 'image');
  _qrDraft = {
    clientId: cid,
    projectId: proj ? proj.id : '',
    calcMode: initialMode, // 'gross' (قبل الخصم) | 'net' (صافي بعد الخصم)
    saveAsNote: true,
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
        options: projects.map(p => ({ value: p.id, label: p.name, icon: 'folder' })),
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
        يُحسب سعر المتر دائماً من <b>الإجمالي قبل الخصم</b>، ثم يُخصم الخصم مرة واحدة للوصول للصافي النهائي حتى لا يخصمه المدير مرتين.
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
            <label class="block text-[11px] font-bold text-zinc-500 mb-1">4. المساحة بالمتر (م²)</label>
            <input id="qrArea" type="number" inputmode="decimal" step="any" min="0" value="${Number.isFinite(areaNum) && areaNum > 0 ? areaNum : ''}" placeholder="مثلاً: 36" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-bold" oninput="recalcQuotePricePerM2('area')" />
          </div>
          <div>
            <label class="block text-[11px] font-bold text-zinc-500 mb-1">7. الخصم (ج.م أو %)</label>
            <input id="qrDiscount" value="${escAttr(srcObj.discount || '')}" placeholder="مثلاً: 5000 أو 10%" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-bold text-emerald-700 dark:text-emerald-400" oninput="recalcQuotePricePerM2('discount')" />
          </div>
        </div>

        <div class="space-y-1">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <label id="qrTotalLabel" class="text-[11px] font-bold text-zinc-500">${initialMode === 'net' ? 'إجمالي الفاتورة (صافي بعد الخصم)' : 'التكلفة الكلية (قبل الخصم)'}</label>
            <div class="inline-flex rounded-lg bg-zinc-200/70 dark:bg-zinc-900 p-0.5 text-[10px] font-extrabold">
              <button type="button" id="qrModeGrossBtn" onclick="setQuoteCalcMode('gross')" class="px-2 py-0.5 rounded-md ${initialMode === 'gross' ? 'bg-white dark:bg-zinc-700 text-red-600 dark:text-red-300 shadow-sm' : 'text-zinc-600 dark:text-zinc-400'}">قبل الخصم</button>
              <button type="button" id="qrModeNetBtn" onclick="setQuoteCalcMode('net')" class="px-2 py-0.5 rounded-md ${initialMode === 'net' ? 'bg-white dark:bg-zinc-700 text-red-600 dark:text-red-300 shadow-sm' : 'text-zinc-600 dark:text-zinc-400'}">بعد الخصم</button>
            </div>
          </div>
          <input id="qrInvoiceRef" type="number" inputmode="decimal" step="any" min="0" value="${escAttr(initialTotal)}" placeholder="أدخل التكلفة أو دعها تُحسب من سعر المتر × الأمتار" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-bold" oninput="recalcQuotePricePerM2('total')" />
        </div>

        <div>
          <div class="flex items-center justify-between gap-2 mb-1">
            <label class="text-[11px] font-bold text-zinc-500">5. سعر المتر الواحد (قبل الخصم)</label>
            <button type="button" onclick="recalcQuotePricePerM2('force_from_total')" class="text-[10px] font-extrabold text-red-600 hover:underline">÷ احسب من الإجمالي والأمتار</button>
          </div>
          <input id="qrPricePerM2" type="number" inputmode="decimal" step="any" min="0" value="${escAttr(initialRate)}" placeholder="سعر المتر قبل الخصم (أو يُحسب تلقائياً)" class="w-full p-2 bg-white dark:bg-zinc-900 border rounded-xl font-extrabold text-red-600 dark:text-red-400" oninput="recalcQuotePricePerM2('rate')" />
          <div id="qrRateFormulaHint" class="mt-1.5"></div>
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

      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">رقم واتساب بيزنس لمدير المكتب</label>
        <input id="qrOfficeWa" type="tel" value="${escAttr(getSavedOfficeWhatsApp())}" placeholder="اختياري (أو اختر المحادثة يدوياً)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>

      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">8. تفاصيل إضافية (اختياري)</label>
        <textarea id="qrDetails" rows="3" placeholder="اكتب المقاسات الدقيقة، اللون، نوع التثبيت، موتور، نقل..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl">${proj && proj.notes ? escHtml(proj.notes) : ''}</textarea>
      </div>

      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 space-y-1.5">
        <div class="text-[11px] font-extrabold text-zinc-700 dark:text-zinc-200">هل يسجل طلب التسعير هذا كملاحظة في سجل العميل؟</div>
        <input type="hidden" id="qrSaveAsNote" value="1" />
        <div class="grid grid-cols-2 gap-2">
          <button type="button" id="qrSaveYesBtn" onclick="setQuoteSaveAsNote(true)"
            class="py-2 px-3 rounded-xl font-extrabold text-[11px] border flex items-center justify-center gap-1.5 bg-emerald-600 text-white border-emerald-600 shadow-sm transition">
            <i data-lucide="check" class="w-4 h-4"></i>
            <span>نعم، سجّل كملاحظة</span>
          </button>
          <button type="button" id="qrSaveNoBtn" onclick="setQuoteSaveAsNote(false)"
            class="py-2 px-3 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1.5 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 transition">
            <i data-lucide="x" class="w-4 h-4"></i>
            <span>لا، واتساب فقط</span>
          </button>
        </div>
      </div>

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

function setQuoteSaveAsNote(yes) {
  if (_qrDraft) _qrDraft.saveAsNote = !!yes;
  const h = document.getElementById('qrSaveAsNote');
  if (h) h.value = yes ? '1' : '0';
  const yBtn = document.getElementById('qrSaveYesBtn');
  const nBtn = document.getElementById('qrSaveNoBtn');
  if (yBtn) {
    yBtn.className = `py-2 px-3 rounded-xl font-extrabold text-[11px] border flex items-center justify-center gap-1.5 transition ${yes ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}`;
  }
  if (nBtn) {
    nBtn.className = `py-2 px-3 rounded-xl font-extrabold text-[11px] border flex items-center justify-center gap-1.5 transition ${!yes ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}`;
  }
}

function setQuoteCalcMode(mode) {
  if (!_qrDraft) return;
  const prevMode = _qrDraft.calcMode || 'gross';
  if (prevMode === mode) return;
  const invEl = document.getElementById('qrInvoiceRef');
  const curVal = invEl ? parseMoneyAmount(invEl.value) : NaN;
  const area = parseAreaM2(valOf('qrArea'));
  const rate = parseMoneyAmount(valOf('qrPricePerM2'));
  const discFixed = parseMoneyAmount(toAsciiDigits(valOf('qrDiscount')).replace('%', ''));

  _qrDraft.calcMode = mode;
  const lbl = document.getElementById('qrTotalLabel');
  if (lbl) lbl.textContent = mode === 'net' ? 'إجمالي الفاتورة (صافي بعد الخصم)' : 'التكلفة الكلية (قبل الخصم)';
  const gBtn = document.getElementById('qrModeGrossBtn');
  const nBtn = document.getElementById('qrModeNetBtn');
  if (gBtn) gBtn.className = `px-2 py-0.5 rounded-md ${mode === 'gross' ? 'bg-white dark:bg-zinc-700 text-red-600 dark:text-red-300 shadow-sm' : 'text-zinc-600 dark:text-zinc-400'}`;
  if (nBtn) nBtn.className = `px-2 py-0.5 rounded-md ${mode === 'net' ? 'bg-white dark:bg-zinc-700 text-red-600 dark:text-red-300 shadow-sm' : 'text-zinc-600 dark:text-zinc-400'}`;

  // Preserve current computed values when toggling the label perspective
  if (invEl && Number.isFinite(curVal) && curVal > 0 && !_qrDraft.userEditedRate) {
    recalcQuotePricePerM2('force_from_total');
  } else if (invEl && Number.isFinite(area) && area > 0 && Number.isFinite(rate) && rate > 0) {
    const gross = area * rate;
    const dAmt = parseQuoteDiscountValue(valOf('qrDiscount'), gross);
    invEl.value = String(Math.round((mode === 'net' ? Math.max(0, gross - dAmt) : gross) * 100) / 100);
    updateQuoteRateHint();
  } else {
    updateQuoteRateHint();
  }
}

function getQuoteComputedBreakdown() {
  const area = parseAreaM2(valOf('qrArea'));
  const enteredTotal = parseMoneyAmount(valOf('qrInvoiceRef'));
  const enteredRate = parseMoneyAmount(valOf('qrPricePerM2'));
  const discRaw = trimOf('qrDiscount');
  const mode = (_qrDraft && _qrDraft.calcMode) || 'gross';
  const hasArea = Number.isFinite(area) && area > 0;
  const hasTotal = Number.isFinite(enteredTotal) && enteredTotal > 0;
  const hasRate = Number.isFinite(enteredRate) && enteredRate > 0;

  let gross = 0;
  let rate = 0;
  let discountAmt = 0;
  let net = 0;

  if (hasRate && hasArea) {
    rate = enteredRate;
    gross = Math.round(area * rate * 100) / 100;
    discountAmt = parseQuoteDiscountValue(discRaw, gross);
    net = Math.max(0, Math.round((gross - discountAmt) * 100) / 100);
  } else if (hasTotal) {
    if (mode === 'net') {
      const pctStr = toAsciiDigits(discRaw).trim();
      if (pctStr.includes('%')) {
        const pct = parseMoneyAmount(pctStr.replace('%', ''));
        gross = (Number.isFinite(pct) && pct > 0 && pct < 100)
          ? Math.round((enteredTotal / (1 - pct / 100)) * 100) / 100
          : enteredTotal;
        discountAmt = Math.max(0, Math.round((gross - enteredTotal) * 100) / 100);
      } else {
        discountAmt = parseQuoteDiscountValue(discRaw, 0);
        gross = Math.round((enteredTotal + discountAmt) * 100) / 100;
      }
      net = enteredTotal;
    } else {
      gross = enteredTotal;
      discountAmt = parseQuoteDiscountValue(discRaw, gross);
      net = Math.max(0, Math.round((gross - discountAmt) * 100) / 100);
    }
    rate = hasArea ? Math.round((gross / area) * 100) / 100 : (hasRate ? enteredRate : 0);
  } else if (hasRate) {
    rate = enteredRate;
  }

  return { area: hasArea ? area : 0, rate, gross, discountAmt, discountRaw: discRaw, net, mode };
}

function showAllQuoteRequestThumbs() {
  if (!_qrDraft) return;
  _qrDraft.showAllThumbs = true;
  renderQuoteRequestMediaPreview();
}

function updateQuoteRateHint() {
  const hintEl = document.getElementById('qrRateFormulaHint');
  if (!hintEl) return;
  const b = getQuoteComputedBreakdown();
  if (b.gross > 0 || b.rate > 0) {
    hintEl.innerHTML = `
      <div class="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2 space-y-0.5 text-[10px]">
        ${b.area > 0 && b.rate > 0 ? `<div class="text-zinc-600 dark:text-zinc-300 font-bold">قبل الخصم: ${b.area} م² × ${escHtml(formatMoneyEgp(b.rate, false))} = <strong>${escHtml(formatMoneyEgp(b.gross))}</strong></div>` : (b.gross > 0 ? `<div class="text-zinc-600 dark:text-zinc-300 font-bold">الإجمالي قبل الخصم: <strong>${escHtml(formatMoneyEgp(b.gross))}</strong></div>` : '')}
        ${b.discountAmt > 0 ? `<div class="text-emerald-700 dark:text-emerald-400 font-bold">الخصم: − ${escHtml(formatMoneyEgp(b.discountAmt))}</div>` : ''}
        ${b.gross > 0 ? `<div class="text-red-600 dark:text-red-400 font-extrabold">الصافي النهائي للعميل: ${escHtml(formatMoneyEgp(b.net))}</div>` : ''}
      </div>`;
  } else {
    hintEl.innerHTML = `<div class="text-[10px] text-zinc-500">أدخل المساحة والإجمالي أو سعر المتر ليتم حساب المعادلة تلقائياً</div>`;
  }
}

function recalcQuotePricePerM2(trigger = 'auto') {
  const rateEl = document.getElementById('qrPricePerM2');
  const invEl = document.getElementById('qrInvoiceRef');
  if (!rateEl) return;

  const area = parseAreaM2(valOf('qrArea'));
  const hasArea = Number.isFinite(area) && area > 0;
  const discRaw = trimOf('qrDiscount');
  const mode = (_qrDraft && _qrDraft.calcMode) || 'gross';

  if (trigger === 'rate') {
    if (_qrDraft) _qrDraft.userEditedRate = rateEl.value.trim() !== '';
    const r = parseMoneyAmount(rateEl.value);
    if (invEl && hasArea && Number.isFinite(r) && r > 0) {
      const gross = Math.round(area * r * 100) / 100;
      const dAmt = parseQuoteDiscountValue(discRaw, gross);
      const valForInput = mode === 'net' ? Math.max(0, gross - dAmt) : gross;
      invEl.value = String(Math.round(valForInput * 100) / 100);
    }
    updateQuoteRateHint();
    return;
  }

  if (trigger === 'total' || trigger === 'force_from_total') {
    if (_qrDraft) _qrDraft.userEditedRate = false;
    const tot = invEl ? parseMoneyAmount(invEl.value) : NaN;
    if (hasArea && Number.isFinite(tot) && tot > 0) {
      let gross = tot;
      if (mode === 'net') {
        const pctStr = toAsciiDigits(discRaw).trim();
        if (pctStr.includes('%')) {
          const pct = parseMoneyAmount(pctStr.replace('%', ''));
          if (Number.isFinite(pct) && pct > 0 && pct < 100) gross = tot / (1 - pct / 100);
        } else {
          gross = tot + parseQuoteDiscountValue(discRaw, 0);
        }
      }
      rateEl.value = String(Math.round((gross / area) * 100) / 100);
    } else if (trigger === 'force_from_total') {
      showToast('أدخل المساحة وإجمالي التكلفة لحساب سعر المتر');
    }
    updateQuoteRateHint();
    return;
  }

  // Triggered by 'area' or 'discount'
  if (_qrDraft && _qrDraft.userEditedRate && rateEl.value.trim() !== '') {
    const r = parseMoneyAmount(rateEl.value);
    if (invEl && hasArea && Number.isFinite(r) && r > 0) {
      const gross = Math.round(area * r * 100) / 100;
      const dAmt = parseQuoteDiscountValue(discRaw, gross);
      invEl.value = String(Math.round((mode === 'net' ? Math.max(0, gross - dAmt) : gross) * 100) / 100);
    }
  } else if (invEl && invEl.value.trim() !== '' && hasArea) {
    const tot = parseMoneyAmount(invEl.value);
    if (Number.isFinite(tot) && tot > 0) {
      let gross = tot;
      if (mode === 'net') {
        const pctStr = toAsciiDigits(discRaw).trim();
        if (pctStr.includes('%')) {
          const pct = parseMoneyAmount(pctStr.replace('%', ''));
          if (Number.isFinite(pct) && pct > 0 && pct < 100) gross = tot / (1 - pct / 100);
        } else {
          gross = tot + parseQuoteDiscountValue(discRaw, 0);
        }
      }
      rateEl.value = String(Math.round((gross / area) * 100) / 100);
    }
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
  const capturedCid = _qrDraft.clientId;
  const op = beginAsyncOp(`qrMedia:${capturedCid}`, { clientId: capturedCid });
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
      if (!isAsyncOpValid(op) || !_qrDraft || _qrDraft.clientId !== capturedCid) return;
      if (!item) return;
      if (item.streamUrl && item.filePath) cacheStreamUrl(item.filePath, item.streamUrl);
      if (item.thumbStreamUrl && item.thumbPath) cacheStreamUrl(item.thumbPath, item.thumbStreamUrl);
      _qrDraft.selectedMedia = {
        id: uid('qimg'),
        kind: 'image',
        name: item.name || `quote_${nowTrustedMs()}.jpg`,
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
      handleAppError('clients.pickQuoteMediaNative', e, { userMessage: (e && e.message) ? e.message : 'تعذر اختيار الصورة' });
      return;
    }
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  if (mode === 'camera') input.setAttribute('capture', 'environment');
  input.onchange = async (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file || !_qrDraft || _qrDraft.clientId !== capturedCid) return;
    try {
      const key = uid('qimg');
      const fullBlob = await compressImageBlob(file, 1600, 0.84);
      const thumbBlob = await compressImageBlob(file, 360, 0.72);
      const savedFull = await saveMediaBinary(key, fullBlob, 'jpg', 'media');
      const savedThumb = await saveMediaBinary(`${key}_thumb`, thumbBlob, 'jpg', 'media/thumbs');
      if (!savedFull || !savedFull.verified || !savedThumb || !savedThumb.verified) {
        throw createTypedError('IO_VERIFICATION_FAILED', 'Quote media failed write verification', 'فشل التحقق من حفظ صورة عرض السعر');
      }
      if (!isAsyncOpValid(op) || !_qrDraft || _qrDraft.clientId !== capturedCid) return;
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
    } catch (err) {
      handleAppError('clients.pickQuoteMediaWeb', err, { userMessage: (err && err.userMessage) || 'تعذر حفظ صورة عرض السعر' });
    }
  };
  input.click();
}

function buildOfficeQuoteRequestText(data) {
  let msg = `*طلب تسعير — الفاروق إيجيبت*\n`;
  msg += `──────────────\n`;
  msg += `1. *اسم العميل:* ${data.name}\n`;
  msg += `2. *رقم الهاتف:* ${data.phone || 'غير مسجل'}\n`;
  if (data.projectName) msg += `• *المشروع:* ${data.projectName}\n`;
  msg += `3. *المنتج المراد:* ${data.productText || 'غير محدد'}\n`;
  msg += `4. *المساحة:* ${data.areaText || 'غير محددة'}\n`;
  msg += `5. *سعر المتر الواحد (قبل الخصم):* ${data.rateText || 'مطلوب تسعير من المكتب'}\n`;
  if (data.grossText) msg += `• *الإجمالي قبل الخصم:* ${data.grossText}\n`;
  if (data.hasMedia) msg += `6. *صورة مرفقة:* مرفقة مع الرسالة\n`;
  if (data.discountText) {
    msg += `7. *الخصم:* ${data.discountText}`;
    if (data.netText) msg += ` _(مشمول في الصافي أدناه — لا يُخصم مرتين)_`;
    msg += `\n`;
  }
  if (data.netText) msg += `• *الصافي النهائي بعد الخصم:* ${data.netText}\n`;
  if (data.details) msg += `8. *تفاصيل إضافية:*\n${data.details}\n`;
  return msg.trim();
}

async function sendOfficeQuoteRequestWhatsApp(cid) {
  return runSingleFlight(`quote:send:${cid}`, async () => {
    const c = appData.clients.find(x => x.id === cid);
    if (!c) return;
    const snapProjId = _qrDraft ? _qrDraft.projectId : '';
    const proj = snapProjId ? findClientProject(c, snapProjId) : null;
    const name = trimOf('qrName') || c.name;
    const phone = trimOf('qrPhone') || c.phone || '';
    const productText = trimOf('qrProductText') || (proj ? proj.model : c.model) || 'غير محدد';
    const b = getQuoteComputedBreakdown();
    const details = trimOf('qrDetails');
    const officeWa = trimOf('qrOfficeWa');

    if (!name) return showToast('أدخل اسم العميل أولاً');
    if (!productText) return showToast('اختر أو اكتب المنتج المراد');

    const areaText = b.area > 0 ? `${b.area} م²` : trimOf('qrArea');
    const rateText = b.rate > 0 ? formatMoneyEgp(b.rate) : '';
    const grossText = b.gross > 0 ? formatMoneyEgp(b.gross) : '';
    const discountText = b.discountAmt > 0
      ? formatMoneyEgp(b.discountAmt) + (b.discountRaw && b.discountRaw.includes('%') ? ` (${b.discountRaw})` : '')
      : (b.discountRaw || '');
    const netText = (b.gross > 0 && b.discountAmt > 0) ? formatMoneyEgp(b.net) : '';
    const mediaItem = _qrDraft && _qrDraft.selectedMedia ? { ..._qrDraft.selectedMedia } : null;
    const isNewMedia = !!(_qrDraft && _qrDraft.isNewlyAddedMedia);
    const saveNewMediaChk = document.getElementById('qrSaveNewMediaChk');
    const saveAsNoteVal = document.getElementById('qrSaveAsNote') ? document.getElementById('qrSaveAsNote').value === '1' : (_qrDraft ? !!_qrDraft.saveAsNote : true);
    const shouldSaveNewMedia = !!(mediaItem && isNewMedia && saveNewMediaChk && saveNewMediaChk.checked);

    const text = buildOfficeQuoteRequestText({
      name,
      phone,
      projectName: proj ? proj.name : '',
      productText,
      areaText,
      rateText,
      grossText,
      hasMedia: !!mediaItem,
      discountText,
      netText,
      details
    });

    setSavedOfficeWhatsApp(officeWa);

    let launchOk = true;
    try {
      const waResult = await openWhatsAppBusiness(officeWa, text, mediaItem);
      if (waResult === false || (waResult && waResult.ok === false)) {
        launchOk = false;
      }
    } catch (waErr) {
      launchOk = false;
      handleAppError('clients.sendQuoteWA', waErr, { userMessage: 'تعذر فتح واتساب بيزنس — لم يتم تسجيل الطلب كمرسل' });
    }

    if (!launchOk) {
      showToast('لم يكتمل الإرسال عبر واتساب بيزنس');
      return;
    }

    if (saveAsNoteVal) {
      const logMedia = shouldSaveNewMedia ? mediaItem : null;
      appendClientLogEntry(
        cid,
        {
          type: logMedia ? 'image' : 'text',
          projectId: proj ? proj.id : null,
          text: `تم إرسال طلب تسعير للمكتب${proj ? ' (' + proj.name + ')' : ''}: ${productText}${areaText ? ' • ' + areaText : ''}${rateText ? ' • سعر المتر ' + rateText : ''}${grossText ? ' • قبل الخصم ' + grossText : ''}${discountText ? ' • خصم ' + discountText : ''}${netText ? ' • الصافي ' + netText : ''}`,
          media: logMedia,
          mediaItems: logMedia ? [logMedia] : []
        },
        '',
        true
      );
    } else if (shouldSaveNewMedia) {
      appendClientLogEntry(
        cid,
        {
          type: 'image',
          projectId: proj ? proj.id : null,
          text: 'صورة مرفقة لطلب تسعير',
          media: mediaItem,
          mediaItems: [mediaItem]
        },
        '',
        true
      );
    }

    closeModal();
    _qrDraft = null;
    renderClientDetail(cid);
  }).catch(err => {
    handleAppError('clients.sendOfficeQuoteRequestWhatsApp', err, { userMessage: 'تعذر إرسال طلب التسعير' });
  });
}

function openClientById(cid, projectId = null) {
  if (!cid) return;
  if (typeof openTab === 'function') openTab('clients');
  openClient(cid, projectId);
}
