// Elfarouk Egypt — Clients CRM Module (Zero-Bloat Media/Voice/Files + Safe Escaping + Large-Data Pagination)
let activeClientId = null;
let mediaRecorder = null;
let audioStream = null;
let audioChunks = [];
let recordTimer = null;
let recordSeconds = 0;
let _recordingCancelMode = false;
let activeClientStatusFilter = 'all';
let _clientsLimit = 35;
let _clientLogsLimit = 40;

const debouncedRenderClients = debounce(() => {
  _clientsLimit = 35;
  renderClients();
}, 120);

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

  const searchEl = document.getElementById('clientSearch');
  const q = normalizeAr(searchEl ? searchEl.value : '').replace(/\s+/g, '');
  let list = (appData.clients || []).filter(c => {
    if (activeClientStatusFilter !== 'all' && c.statusId !== activeClientStatusFilter) return false;
    if (!q) return true;
    const hay = normalizeAr(`${c.name || ''} ${c.phone || ''} ${c.area || ''} ${c.model || ''}`).replace(/\s+/g, '');
    return hay.includes(q);
  });
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  const visible = list.slice(0, _clientsLimit);
  const rem = list.length - visible.length;
  const statusMap = new Map((appData.clientStatuses || []).map(st => [st.id, st]));

  let html = visible.map(c => {
    let lastLog = null;
    if (Array.isArray(c.logs) && c.logs.length) {
      lastLog = c.logs.reduce((best, cur) => ((cur.createdAt || 0) > (best.createdAt || 0) ? cur : best), c.logs[0]);
    }
    return `
      <div onclick="openClient('${escAttr(c.id)}')" class="tile-card bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-red-500 cursor-pointer space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-extrabold font-display truncate">${escHtml(c.name)}</div>
            <div class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || 'غير محدد')}</div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            ${statusBadgeHtml(c.statusId, statusMap)}
            ${c.agreedPrice ? `<span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${escHtml(c.agreedPrice)}</span>` : ''}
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

function openClient(id) {
  activeClientId = id;
  _clientLogsLimit = 40;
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

function renderClientDetail(id) {
  const c = appData.clients.find(x => x.id === id);
  if (!c) { activeClientId = null; return renderClients(); }
  if (typeof ensureDraftRemindersForClient === 'function') ensureDraftRemindersForClient(id);
  document.getElementById('clientsBrowseView').classList.add('hidden');
  const el = document.getElementById('clientDetail');
  el.classList.remove('hidden');

  const statusSelectHtml = renderCustomSelect({
    id: 'clientDetailStatus',
    value: c.statusId,
    compact: true,
    showColorPill: true,
    title: 'تغيير حالة (تاج) العميل',
    options: (appData.clientStatuses || []).map(st => ({ value: st.id, label: st.name, color: st.color })),
    onChange: (val) => changeClientStatus(c.id, val)
  });
  const linkedProdNode = (c.productId && typeof getCatalogNodeById === 'function') ? getCatalogNodeById(c.productId) : null;
  const linkedProdPath = linkedProdNode && typeof getCatalogPathText === 'function' ? getCatalogPathText(linkedProdNode.id) : '';

  const sortedLogs = [...(c.logs || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  const mediaLogs = getSortedClientMediaLogs(c);
  const visibleLogs = sortedLogs.slice(0, _clientLogsLimit);
  const remLogs = sortedLogs.length - visibleLogs.length;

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

    return `
      <div id="clientLog_${escAttr(l.id)}" class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border ${l.starred ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-zinc-200 dark:border-zinc-800'} shadow-sm space-y-1.5 transition">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${escHtml(l.date)}</span>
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
  }).join('') || '<div class="text-center text-xs text-zinc-400 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد متابعات مسجلة لهذا العميل بعد</div>';

  const phoneNorm = normalizeEgyptPhone(c.phone || '');

  el.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button onclick="stopActiveVoiceRecorderIfAny(true); activeClientId=null; renderClients();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="phone" class="w-3.5 h-3.5"></i> اتصال</a>` : ''}
        ${phoneNorm.wa ? `<a href="https://wa.me/${escAttr(phoneNorm.wa)}" target="_blank" class="bg-emerald-600 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i> واتساب</a>` : ''}
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div class="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-xl font-extrabold text-red-600 dark:text-red-400 shrink-0 font-display">
        ${escHtml((c.name || 'ع').trim().charAt(0))}
      </div>
      <div class="flex-1 min-w-0 space-y-1.5">
        <h2 class="text-base font-extrabold font-display truncate">${escHtml(c.name)}</h2>
        <div class="text-xs text-zinc-500 dark:text-zinc-400">${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || 'غير محدد')}</div>
        <div class="flex flex-wrap items-center gap-2 pt-0.5">
          ${statusSelectHtml}
          ${c.agreedPrice ? `<span class="text-xs font-extrabold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-2.5 py-1 rounded-xl border border-red-200 dark:border-red-900">الاتفاق: ${escHtml(c.agreedPrice)}</span>` : ''}
        </div>
      </div>
      <button onclick="openClientSettingsModal('${escAttr(c.id)}')" title="إعدادات العميل" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
        <i data-lucide="settings" class="w-4 h-4"></i>
      </button>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">الموديل / المنتج</div>
        <div class="font-bold truncate mt-0.5">${escHtml(c.model || (linkedProdNode ? linkedProdNode.name : '—'))}</div>
        ${linkedProdNode ? `<button type="button" onclick="openTab('products'); openProductDetail('${escAttr(linkedProdNode.id)}');" class="text-[10px] text-red-600 dark:text-red-400 font-bold truncate max-w-full block mt-0.5 hover:underline">${escHtml(linkedProdPath)}</button>` : ''}
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">المساحة</div>
        <div class="font-bold truncate mt-0.5">${escHtml(c.projectArea || '—')}</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">سعر المتر</div>
        <div class="font-bold text-red-600 dark:text-red-400 truncate mt-0.5">${escHtml(c.pricePerM2 || '—')}</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">الخصم</div>
        <div class="font-bold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">${escHtml(c.discount || '—')}</div>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5 text-xs">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="font-extrabold font-display flex items-center gap-1.5"><i data-lucide="link" class="w-3.5 h-3.5 text-red-600"></i> عروض الأسعار وسابقة الأعمال</span>
        <div class="flex items-center gap-2">
          <button onclick="openLinkClientPricingModal('${escAttr(c.id)}')" class="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline">+ ربط عرض سعر</button>
          <button onclick="convertClientToPortfolio('${escAttr(c.id)}')" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline">+ تسليم لسابقة الأعمال</button>
        </div>
      </div>
      <div class="flex flex-wrap gap-1.5">
        ${(c.pricingIds || []).map(pid => {
          const pn = appData.pricingNodes.find(x => x.id === pid);
          if (!pn) return '';
          return `<div class="inline-flex items-center gap-1 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 px-2.5 py-1 rounded-xl font-bold">
            <button onclick="openTab('calculator'); openCustomBuilder('${escAttr(pn.id)}');" class="flex items-center gap-1"><i data-lucide="calculator" class="w-3 h-3"></i> ${escHtml(pn.name)}</button>
            <button onclick="unlinkClientPricing('${escAttr(c.id)}','${escAttr(pn.id)}')" title="فك الربط" class="text-red-400 hover:text-red-700 mr-1">×</button>
          </div>`;
        }).join('')}
        ${appData.portfolio.filter(w => w.clientId === c.id).map(w => `
          <button onclick="openPortfolioFromAnywhere('${escAttr(w.id)}')" class="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-xl font-bold">
            <i data-lucide="map-pinned" class="w-3 h-3"></i> عمل منفذ: ${escHtml(w.title)}
          </button>`).join('')}
        ${(!(c.pricingIds && c.pricingIds.length) && !appData.portfolio.some(w => w.clientId === c.id)) ? '<span class="text-[11px] text-zinc-400">لا توجد روابط</span>' : ''}
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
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
          <i data-lucide="paperclip" class="w-3.5 h-3.5 text-red-600"></i> ملف
        </button>
      </div>
    </div>

    <div class="space-y-2">
      ${logsHtml}
      ${remLogs > 0 ? `<button onclick="loadMoreClientLogs('${escAttr(c.id)}')" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد من المتابعات (متبقي ${remLogs})</button>` : ''}
    </div>`;

  renderLucide(el);
  hydrateAllVisibleThumbs(el);
  hydrateClientAudioElements(el);
  if (typeof renderDraftRemindersUI === 'function') renderDraftRemindersUI();
}

function openLinkClientPricingModal(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const customSheets = appData.pricingNodes.filter(n => n.type === 'custom_item');
  const linkedSet = new Set(c.pricingIds || []);
  openModal(`ربط عروض أسعار لـ: ${c.name}`, `
    <div class="space-y-2 text-xs">
      <div class="space-y-1.5 max-h-52 overflow-y-auto">
        ${customSheets.map(sh => `
          <label class="flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 cursor-pointer">
            <span class="font-bold">${escHtml(sh.emoji || '📝')} ${escHtml(sh.name)}</span>
            <input type="checkbox" name="cliPrLink" value="${escAttr(sh.id)}" ${linkedSet.has(sh.id) ? 'checked' : ''} class="rounded accent-red-600" />
          </label>`).join('') || '<div class="text-zinc-400 py-3 text-center">لا توجد صفحات تسعير مخصصة بعد</div>'}
      </div>
      <button onclick="saveClientPricingLinks('${escAttr(cid)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الربط</button>
      <button onclick="createPricingForClient('${escAttr(cid)}')" class="w-full bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 rounded-xl font-bold">+ إنشاء عرض سعر مخصص جديد لهذا العميل</button>
    </div>`);
}

function saveClientPricingLinks(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.pricingIds = [...document.querySelectorAll('input[name="cliPrLink"]:checked')].map(el => el.value);
  c.updatedAt = Date.now();
  saveData('clients'); closeModal(); renderClientDetail(cid); showToast('تم تحديث عروض الأسعار المرتبطة');
}

function unlinkClientPricing(cid, pid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.pricingIds = (c.pricingIds || []).filter(x => x !== pid);
  saveData('clients'); renderClientDetail(cid); showToast('تم فك الربط');
}

function createPricingForClient(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const newNode = {
    id: uid('pc'), parentId: 'pr_custom', rootType: 'custom',
    name: `عرض سعر: ${c.name}`, emoji: '📝', type: 'custom_item', starred: false, createdAt: Date.now(),
    linkedProductId: c.productId || null,
    config: { areaLabel: c.projectArea || '', areaM2: parseFloat(toAsciiDigits(c.projectArea)) || 0, margin: 50, lines: [] }
  };
  appData.pricingNodes.push(newNode);
  c.pricingIds = c.pricingIds || [];
  c.pricingIds.push(newNode.id);
  c.updatedAt = Date.now();
  saveData(['clients', 'pricingNodes']); closeModal();
  openTab('calculator');
  openCustomBuilder(newNode.id);
  showToast('تم إنشاء عرض سعر مرتبط بالعميل');
}

function convertClientToPortfolio(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const existing = appData.portfolio.find(w => w.clientId === cid);
  if (existing) {
    openModal('يوجد مشروع مسجل لهذا العميل', `
      <div class="space-y-2.5 text-xs">
        <p class="text-zinc-600 dark:text-zinc-300">العميل مرتبط بالفعل بمشروع «${escHtml(existing.title)}».</p>
        <button onclick="closeModal(); openPortfolioFromAnywhere('${escAttr(existing.id)}')" class="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-bold">فتح المشروع الحالي</button>
        <button onclick="closeModal(); createPortfolioFromClientConfirmed('${escAttr(cid)}')" class="w-full py-2.5 rounded-xl bg-zinc-900 dark:bg-zinc-700 text-white font-bold">+ إنشاء مشروع منفذ إضافي للعميل</button>
      </div>`);
    return;
  }
  createPortfolioFromClientConfirmed(cid);
}

function createPortfolioFromClientConfirmed(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const clientMedia = (c.logs || []).filter(l => l.media).map(l => ({ ...l.media, id: uid('pm') }));
  const newW = {
    id: uid('w'),
    title: c.model ? `${c.model}${c.projectArea ? ' — ' + c.projectArea : ''}`.trim() : `مشروع ${c.name}`,
    client: c.name, area: c.area || '', address: c.area || '',
    model: c.model || '', projectArea: c.projectArea || '',
    date: typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10),
    price: c.agreedPrice || '', mapsUrl: '', notes: '',
    productId: c.productId || null, clientId: c.id, pricingId: (c.pricingIds && c.pricingIds[0]) ? c.pricingIds[0] : null,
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
      <input id="cPrice" placeholder="الإجمالي المتفق عليه (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <button onclick="saveNewClient()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ العميل</button>
    </div>`);
}

function saveNewClient() {
  const name = document.getElementById('cName').value.trim();
  if (!name) return showToast('اكتب اسم العميل أولاً');
  const productId = (document.getElementById('cProductId') ? document.getElementById('cProductId').value : '') || null;
  const prodNode = productId && typeof getCatalogNodeById === 'function' ? getCatalogNodeById(productId) : null;
  const modelTxt = document.getElementById('cModel').value.trim() || (prodNode ? prodNode.name : '');
  appData.clients.unshift({
    id: uid('c'), name,
    phone: document.getElementById('cPhone').value.trim(),
    area: document.getElementById('cArea').value.trim(),
    statusId: document.getElementById('cStatus').value,
    productId,
    model: modelTxt,
    projectArea: document.getElementById('cProjArea').value.trim(),
    pricePerM2: document.getElementById('cRate').value.trim(),
    discount: document.getElementById('cDiscount').value.trim(),
    agreedPrice: document.getElementById('cPrice').value.trim(),
    pricingIds: [],
    updatedAt: Date.now(),
    logs: []
  });
  saveData('clients'); closeModal(); renderClients(); showToast('تمت إضافة العميل');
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
  const productPickerHtml = renderCatalogPickerField({
    id: 'ecProductId',
    value: c.productId || '',
    title: 'تحديد نوع المنتج من الكتالوج',
    placeholder: 'اختر نوع المنتج من الكتالوج (مجلد بمجلد)...',
    onChange: (pid, node) => {
      const mEl = document.getElementById('ecModel');
      if (mEl && node) mEl.value = node.name;
    }
  });
  openModal(`إعدادات: ${c.name}`, `
    <div class="space-y-2.5 text-xs">
      <input id="ecName" value="${escAttr(c.name)}" placeholder="اسم العميل" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ecPhone" value="${escAttr(c.phone || '')}" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ecArea" value="${escAttr(c.area || '')}" placeholder="المنطقة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <div>${statusSelectHtml}</div>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">تحديد نوع المنتج من الكتالوج</label>
        ${productPickerHtml}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="ecModel" value="${escAttr(c.model || '')}" placeholder="تفاصيل الموديل" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ecProjArea" value="${escAttr(c.projectArea || '')}" placeholder="المساحة (مثلاً: 36 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="ecRate" value="${escAttr(c.pricePerM2 || '')}" placeholder="سعر المتر" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ecDiscount" value="${escAttr(c.discount || '')}" placeholder="الخصم" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ecPrice" value="${escAttr(c.agreedPrice || '')}" placeholder="الإجمالي المتفق عليه" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <button onclick="saveClientEdits('${escAttr(c.id)}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteClient('${escAttr(c.id)}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف العميل</button>
    </div>`);
}

function saveClientEdits(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const nm = document.getElementById('ecName').value.trim();
  if (!nm) return showToast('اكتب اسم العميل أولاً');
  const productId = (document.getElementById('ecProductId') ? document.getElementById('ecProductId').value : '') || null;
  const prodNode = productId && typeof getCatalogNodeById === 'function' ? getCatalogNodeById(productId) : null;
  c.name = nm;
  c.phone = document.getElementById('ecPhone').value.trim();
  c.area = document.getElementById('ecArea').value.trim();
  c.statusId = document.getElementById('ecStatus').value;
  c.productId = productId;
  c.model = document.getElementById('ecModel').value.trim() || (prodNode ? prodNode.name : '');
  c.projectArea = document.getElementById('ecProjArea').value.trim();
  c.pricePerM2 = document.getElementById('ecRate').value.trim();
  c.discount = document.getElementById('ecDiscount').value.trim();
  c.agreedPrice = document.getElementById('ecPrice').value.trim();
  c.updatedAt = Date.now();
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
  const entry = {
    id: uid('l'),
    date: dtStr,
    createdAt: logFields.createdAt || Date.now(),
    starred: false,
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
  saveData('clients');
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

async function triggerAttachClientFile(cid) {
  const native = getNativePlugin();
  if (native && native.pickDocument) {
    try {
      const res = await native.pickDocument();
      if (!res || res.cancelled) return;
      const noteTxt = trimOf('logText') || 'مرفق للعميل';
      appendClientLogEntry(cid, {
        type: 'file',
        text: noteTxt,
        file: {
          name: res.name,
          size: fmtBytes(res.size || 0),
          filePath: res.filePath,
          mimeType: res.mimeType || ''
        }
      }, 'تم إرفاق الملف');
      return;
    } catch (e) {}
  }

  const input = document.createElement('input');
  input.type = 'file';
  input.onchange = async (ev) => {
    const file = ev.target.files[0];
    if (!file) return;
    const key = uid('doc');
    const ext = ((file.name || '').split('.').pop() || 'bin').toLowerCase();
    const saved = await saveMediaBinary(key, file, ext, 'media');
    const noteTxt = trimOf('logText') || 'مرفق للعميل';
    appendClientLogEntry(cid, {
      type: 'file',
      text: noteTxt,
      file: {
        name: file.name,
        size: fmtBytes(file.size || 0),
        filePath: saved.filePath,
        blobKey: saved.blobKey,
        mimeType: file.type || ''
      }
    }, 'تم إرفاق الملف');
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
