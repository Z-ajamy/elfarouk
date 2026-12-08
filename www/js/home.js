/* ==================== HOME ANALYTICS DASHBOARD & FAILURE EXPLORER ==================== */

const DASHBOARD_STATUS_HEX = {
  amber: '#d97706',
  blue: '#2563eb',
  emerald: '#059669',
  red: '#dc2626',
  purple: '#7c3aed',
  zinc: '#71717a'
};

let _failureExplorerCategory = 'all';

function openClientsWithStatusFilter(statusId) {
  if (typeof activeClientStatusFilter !== 'undefined') {
    activeClientStatusFilter = statusId || 'all';
  }
  if (typeof activeClientId !== 'undefined') activeClientId = null;
  if (typeof openTab === 'function') openTab('clients');
  if (typeof renderClients === 'function') renderClients();
}

function getDashboardFailureClients() {
  const out = [];
  const seen = new Set();
  (appData.clients || []).forEach(c => {
    const failedProjs = (c.projects || []).filter(p => p && p.statusId === 'st_fail');
    const isClientFailed = c.statusId === 'st_fail' || failedProjs.length > 0;
    if (!isClientFailed || seen.has(c.id)) return;
    seen.add(c.id);
    const firstProj = failedProjs[0] || null;
    const category = c.failureCategory || (firstProj && firstProj.failureCategory) || 'delayed_other';
    const reasonText = c.failureReason || (firstProj && firstProj.failureReason) || 'لم يُسجل سبب مفصل';
    out.push({
      client: c,
      category,
      reasonText,
      failedAt: c.failedAt || (firstProj && firstProj.failedAt) || c.updatedAt || c.createdAt || 0
    });
  });
  return out.sort((a, b) => (Number(b.failedAt) || 0) - (Number(a.failedAt) || 0));
}

function computeDashboardSnapshot() {
  const clients = Array.isArray(appData.clients) ? appData.clients : [];
  const leads = Array.isArray(appData.marketingLeads) ? appData.marketingLeads : [];
  const statuses = Array.isArray(appData.clientStatuses) ? appData.clientStatuses : [];

  const statusCounts = new Map();
  statuses.forEach(s => statusCounts.set(s.id, 0));

  let totalInvoiced = 0;
  let totalPaid = 0;
  let totalRemaining = 0;

  clients.forEach(c => {
    const st = c.statusId || 'st_follow';
    statusCounts.set(st, (statusCounts.get(st) || 0) + 1);
    if (typeof getClientPaymentSummary === 'function') {
      const sum = getClientPaymentSummary(c);
      if (sum && sum.hasInvoice) {
        totalInvoiced += Number(sum.invoice) || 0;
        totalPaid += Number(sum.totalPaid) || 0;
        totalRemaining += Math.max(0, Number(sum.remaining) || 0);
      } else if (sum && sum.totalPaid > 0) {
        totalPaid += Number(sum.totalPaid) || 0;
      }
    }
  });

  const collectionPct = totalInvoiced > 0 ? Math.min(100, Math.round((totalPaid / totalInvoiced) * 100)) : 0;
  const followCount = statusCounts.get('st_follow') || 0;
  const contractCount = statusCounts.get('st_contract') || 0;
  const failCount = statusCounts.get('st_fail') || 0;
  const newMarketingLeads = leads.filter(l => (l.status || 'new') === 'new');

  const reasonOpts = typeof getFailureReasonOptions === 'function'
    ? getFailureReasonOptions()
    : (typeof FAILURE_REASON_OPTIONS !== 'undefined' ? FAILURE_REASON_OPTIONS : []);
  const reasonLabelMap = new Map(reasonOpts.map(o => [o.value, o]));
  const failedItems = getDashboardFailureClients();
  const failureByCat = new Map();
  reasonOpts.forEach(o => failureByCat.set(o.value, 0));
  failedItems.forEach(item => {
    const cat = reasonLabelMap.has(item.category) ? item.category : 'delayed_other';
    failureByCat.set(cat, (failureByCat.get(cat) || 0) + 1);
  });

  const todayStr = typeof localDateStr === 'function' ? localDateStr() : '';
  const allReminders = typeof getAllScheduledReminders === 'function' ? getAllScheduledReminders() : [];
  const todayPendingRems = allReminders.filter(r => !r.done && (!todayStr || r.date <= todayStr));

  return {
    totalClients: clients.length,
    totalProducts: (appData.nodes || []).filter(n => n.type === 'product').length,
    totalPortfolio: (appData.portfolio || []).length,
    followCount,
    contractCount,
    failCount,
    totalInvoiced,
    totalPaid,
    totalRemaining,
    collectionPct,
    newMarketingCount: newMarketingLeads.length,
    statuses,
    statusCounts,
    failedItems,
    failureByCat,
    reasonOpts,
    reasonLabelMap,
    todayPendingRems
  };
}

function buildStatusDonutSvg(statuses, statusCounts, totalClients) {
  const size = 124;
  const strokeW = 18;
  const r = (size - strokeW) / 2;
  const circ = 2 * Math.PI * r;
  if (!totalClients) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="shrink-0">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-width="${strokeW}" class="text-zinc-200 dark:text-zinc-800" />
        <text x="${size / 2}" y="${size / 2 + 5}" text-anchor="middle" class="fill-zinc-500 text-sm font-extrabold">0</text>
      </svg>`;
  }

  let offset = 0;
  const segments = [];
  statuses.forEach(st => {
    const count = statusCounts.get(st.id) || 0;
    if (!count) return;
    const frac = count / totalClients;
    const len = frac * circ;
    const hex = DASHBOARD_STATUS_HEX[st.color] || '#dc2626';
    segments.push(
      `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${hex}" stroke-width="${strokeW}" stroke-dasharray="${len.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})" />`
    );
    offset += len;
  });

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="shrink-0">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="currentColor" stroke-width="${strokeW}" class="text-zinc-100 dark:text-zinc-800" />
      ${segments.join('')}
      <text x="${size / 2}" y="${size / 2 - 2}" text-anchor="middle" class="fill-zinc-900 dark:fill-white text-lg font-black">${totalClients}</text>
      <text x="${size / 2}" y="${size / 2 + 14}" text-anchor="middle" class="fill-zinc-400 text-[10px] font-bold">عميل</text>
    </svg>`;
}

function renderHomeTab() {
  const wrap = document.getElementById('tab-home');
  if (!wrap) return;

  const snap = computeDashboardSnapshot();
  const clockBadge = typeof getTrustedClockBadgeInfo === 'function' ? getTrustedClockBadgeInfo() : null;
  const clockNow = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(nowTrustedMs()) : { displayHm: '' };
  const maxFailCount = Math.max(1, ...Array.from(snap.failureByCat.values()));

  const statusLegendRows = snap.statuses.map(st => {
    const cnt = snap.statusCounts.get(st.id) || 0;
    const pct = snap.totalClients > 0 ? Math.round((cnt / snap.totalClients) * 100) : 0;
    const hex = DASHBOARD_STATUS_HEX[st.color] || '#dc2626';
    const isFail = st.id === 'st_fail';
    const actionAttr = isFail
      ? `openFailureReasonExplorer('all')`
      : `openClientsWithStatusFilter('${escAttr(st.id)}')`;
    return `
      <button type="button" onclick="${actionAttr}" class="w-full text-right flex items-center justify-between gap-2 p-1.5 rounded-xl hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition">
        <div class="flex items-center gap-2 min-w-0">
          <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${hex}"></span>
          <span class="text-xs font-bold truncate">${escHtml(st.name)}</span>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-xs font-extrabold">${cnt}</span>
          <span class="text-[10px] text-zinc-400 w-8 text-left" dir="ltr">${pct}%</span>
        </div>
      </button>`;
  }).join('');

  const failureBarsHtml = snap.reasonOpts.map(opt => {
    const cnt = snap.failureByCat.get(opt.value) || 0;
    const barW = Math.round((cnt / maxFailCount) * 100);
    return `
      <button type="button" onclick="openFailureReasonExplorer('${escAttr(opt.value)}')" class="w-full text-right space-y-1 p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 hover:border-red-400 border border-zinc-200/80 dark:border-zinc-700/70 transition">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-bold flex items-center gap-1.5 truncate"><i data-lucide="${escAttr(opt.icon || 'x-circle')}" class="w-3.5 h-3.5 text-red-600 shrink-0"></i> ${escHtml(opt.label)}</span>
          <span class="font-extrabold text-red-600 dark:text-red-400 shrink-0">${cnt} عميل</span>
        </div>
        <div class="h-1.5 rounded-full bg-zinc-200 dark:bg-zinc-700 overflow-hidden">
          <div class="h-full rounded-full bg-red-600 transition-all" style="width:${cnt ? Math.max(8, barW) : 0}%"></div>
        </div>
      </button>`;
  }).join('');

  const tamperWarningHtml = (clockBadge && clockBadge.suspectedRollback) ? `
    <div class="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
      <div class="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-bold min-w-0">
        <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0"></i>
        <span>تم رصد اختلاف أو إرجاع في ساعة الجهاز — تم تأمين الترتيب بالساعة الدولية الموثوقة.</span>
      </div>
      <button type="button" onclick="syncTrustedTime().then(() => renderHomeTab())" class="px-2.5 py-1.5 rounded-xl bg-amber-600 text-white text-[11px] font-bold shrink-0">مزامنة الآن</button>
    </div>` : '';

  wrap.innerHTML = `
    ${tamperWarningHtml}

    <div class="bg-gradient-to-l from-zinc-900 via-zinc-900 to-red-900 text-white rounded-3xl p-4 shadow-md space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h1 class="text-base font-black font-display">لوحة تحكم المبيعات — الفاروق إيجيبت</h1>
          <div class="text-[11px] text-zinc-300 flex items-center gap-1.5 mt-0.5" dir="ltr">
            <i data-lucide="clock" class="w-3 h-3 text-red-400"></i>
            <span>${escHtml(clockNow.displayHm || '')}</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <button id="homeDialerBtn" type="button" onclick="openPhoneDialerTab()" title="الهاتف وجهات الاتصال"
            class="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow active:scale-95 transition">
            <i data-lucide="phone" class="w-4 h-4"></i>
            <span>الهاتف</span>
          </button>
          <button type="button" onclick="openAddClientModal()" class="bg-red-600 hover:bg-red-700 text-white px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1 shadow active:scale-95 transition">
            <i data-lucide="user-plus" class="w-4 h-4"></i> عميل جديد
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
        <button type="button" onclick="openClientsWithStatusFilter('st_follow')" class="bg-white/10 hover:bg-white/15 rounded-2xl p-2.5 text-right border border-white/10 transition">
          <div class="text-[10px] text-zinc-300 flex items-center justify-between"><span>قائمة المتابعة</span><i data-lucide="phone-outgoing" class="w-3.5 h-3.5 text-amber-300"></i></div>
          <div class="text-xl font-black mt-1">${snap.followCount}</div>
        </button>
        <button type="button" onclick="switchRootTab('marketing')" class="bg-white/10 hover:bg-white/15 rounded-2xl p-2.5 text-right border border-white/10 transition">
          <div class="text-[10px] text-zinc-300 flex items-center justify-between"><span>تسويق بانتظار المكتب</span><i data-lucide="megaphone" class="w-3.5 h-3.5 text-sky-300"></i></div>
          <div class="text-xl font-black mt-1">${snap.newMarketingCount}</div>
        </button>
        <button type="button" onclick="openClientsWithStatusFilter('st_contract')" class="bg-white/10 hover:bg-white/15 rounded-2xl p-2.5 text-right border border-white/10 transition">
          <div class="text-[10px] text-zinc-300 flex items-center justify-between"><span>تم التعاقد</span><i data-lucide="check-circle-2" class="w-3.5 h-3.5 text-emerald-300"></i></div>
          <div class="text-xl font-black mt-1">${snap.contractCount}</div>
        </button>
        <button type="button" onclick="openFailureReasonExplorer('all')" class="bg-red-500/20 hover:bg-red-500/30 rounded-2xl p-2.5 text-right border border-red-400/30 transition">
          <div class="text-[10px] text-red-100 flex items-center justify-between"><span>فشل التعاقد</span><i data-lucide="x-circle" class="w-3.5 h-3.5 text-red-300"></i></div>
          <div class="text-xl font-black mt-1 text-red-200">${snap.failedItems.length}</div>
        </button>
      </div>
    </div>

    <div class="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-3 flex items-center justify-between gap-2 flex-wrap">
      <div class="flex items-center gap-2 min-w-0 text-xs">
        <span class="w-9 h-9 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
          <i data-lucide="clipboard-check" class="w-4 h-4"></i>
        </span>
        <div class="min-w-0">
          <div class="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5 flex-wrap">
            <span>المتابعة الصارمة (${snap.followCount} عميل قيد المتابعة)</span>
            <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 dark:bg-zinc-900 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              ${typeof isStrictFollowUpEnabled === 'function' && isStrictFollowUpEnabled()
                ? (typeof formatTime12hAr === 'function' && typeof getStrictFollowUpTimeStr === 'function' ? formatTime12hAr(getStrictFollowUpTimeStr()) : '12:00 م')
                : 'التنبيه متوقف'}
            </span>
          </div>
          <div class="text-[11px] text-amber-700 dark:text-amber-300 truncate">تحديث حالة العملاء وضبط ساعة التذكير اليومي</div>
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" onclick="if(typeof openStrictFollowUpModal==='function') openStrictFollowUpModal(true, 'settings')" class="px-2.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 text-xs font-bold">
          إعدادات الوقت
        </button>
        ${snap.followCount > 0 ? `
          <button type="button" onclick="if(typeof openStrictFollowUpModal==='function') openStrictFollowUpModal(true, 'list')" class="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold">
            بدء المتابعة
          </button>` : ''}
      </div>
    </div>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
            <i data-lucide="pie-chart" class="w-4 h-4 text-red-600"></i> توزيع حالات العملاء
          </h2>
          <button type="button" onclick="switchRootTab('clients')" class="text-[11px] font-bold text-red-600 hover:underline">عرض الكل</button>
        </div>
        <div class="flex items-center gap-4">
          ${buildStatusDonutSvg(snap.statuses, snap.statusCounts, snap.totalClients)}
          <div class="flex-1 min-w-0 space-y-0.5">${statusLegendRows}</div>
        </div>
      </div>

      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
            <i data-lucide="wallet" class="w-4 h-4 text-emerald-600"></i> التحصيل المالي والمديونيات
          </h2>
          <span class="text-xs font-extrabold text-emerald-600" dir="ltr">${snap.collectionPct}%</span>
        </div>

        <div class="space-y-2">
          <div class="h-3 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden flex">
            <div class="h-full bg-emerald-600 transition-all" style="width:${snap.collectionPct}%"></div>
            <div class="h-full bg-red-500 transition-all" style="width:${snap.totalInvoiced > 0 ? Math.max(0, 100 - snap.collectionPct) : 0}%"></div>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center text-xs pt-1">
            <div class="bg-zinc-50 dark:bg-zinc-800/70 rounded-xl p-2">
              <div class="text-[10px] text-zinc-400">إجمالي الفواتير</div>
              <div class="font-extrabold mt-0.5 truncate">${escHtml(formatMoneyEgp(snap.totalInvoiced, false))}</div>
            </div>
            <div class="bg-emerald-50 dark:bg-emerald-950/30 rounded-xl p-2">
              <div class="text-[10px] text-emerald-700 dark:text-emerald-400">تم تحصيله</div>
              <div class="font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 truncate">${escHtml(formatMoneyEgp(snap.totalPaid, false))}</div>
            </div>
            <div class="bg-red-50 dark:bg-red-950/30 rounded-xl p-2">
              <div class="text-[10px] text-red-700 dark:text-red-400">متبقي بالسوق</div>
              <div class="font-extrabold text-red-600 dark:text-red-400 mt-0.5 truncate">${escHtml(formatMoneyEgp(snap.totalRemaining, false))}</div>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
          <button type="button" onclick="switchRootTab('calendar')" class="flex items-center gap-1.5 font-bold text-zinc-700 dark:text-zinc-200 hover:text-red-600">
            <i data-lucide="calendar-clock" class="w-4 h-4 text-red-600"></i>
            <span>مواعيد اليوم المتبقية: <b>${snap.todayPendingRems.length}</b></span>
          </button>
          <button type="button" onclick="switchRootTab('backup')" class="px-2.5 py-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-bold flex items-center gap-1">
            <i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-600"></i> النسخ والحفظ
          </button>
        </div>
      </div>
    </div>

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div>
          <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
            <i data-lucide="bar-chart-3" class="w-4 h-4 text-red-600"></i> تحليل أسباب فشل التعاقد والوصول للعملاء
          </h2>
          <p class="text-[11px] text-zinc-500">اضغط على أي سبب لعرض العملاء ورقمهم ولوكيشن المعاينة للتواصل السريع</p>
        </div>
        <button type="button" onclick="openFailureReasonExplorer('all')" class="px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-bold shrink-0">
          عرض الكل (${snap.failedItems.length})
        </button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${failureBarsHtml}</div>
    </div>

    <div class="grid grid-cols-4 gap-2">
      <button type="button" onclick="switchRootTab('products')" class="bg-white dark:bg-zinc-900 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-1 hover:border-red-500 transition">
        <i data-lucide="layout-grid" class="w-5 h-5 text-red-600 mx-auto"></i>
        <div class="text-[11px] font-bold">الكتالوج (${snap.totalProducts})</div>
      </button>
      <button type="button" onclick="switchRootTab('materials')" class="bg-white dark:bg-zinc-900 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-1 hover:border-red-500 transition">
        <i data-lucide="layers" class="w-5 h-5 text-red-600 mx-auto"></i>
        <div class="text-[11px] font-bold">الماتيريالز</div>
      </button>
      <button type="button" onclick="switchRootTab('calculator')" class="bg-white dark:bg-zinc-900 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-1 hover:border-red-500 transition">
        <i data-lucide="calculator" class="w-5 h-5 text-red-600 mx-auto"></i>
        <div class="text-[11px] font-bold">الأسعار</div>
      </button>
      <button type="button" onclick="switchRootTab('portfolio')" class="bg-white dark:bg-zinc-900 p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 text-center space-y-1 hover:border-red-500 transition">
        <i data-lucide="images" class="w-5 h-5 text-red-600 mx-auto"></i>
        <div class="text-[11px] font-bold">الأعمال (${snap.totalPortfolio})</div>
      </button>
    </div>
  `;

  renderLucide(wrap);
}

function openFailureReasonExplorer(category = 'all') {
  _failureExplorerCategory = category || 'all';
  const snap = computeDashboardSnapshot();
  const filterTabs = [
    { value: 'all', label: `الكل (${snap.failedItems.length})` },
    ...snap.reasonOpts.map(o => ({ value: o.value, label: `${o.label} (${snap.failureByCat.get(o.value) || 0})` }))
  ];

  const list = snap.failedItems.filter(item =>
    _failureExplorerCategory === 'all' || item.category === _failureExplorerCategory
  );

  const cardsHtml = list.length ? list.map(item => {
    const c = item.client;
    const opt = snap.reasonLabelMap.get(item.category);
    const catName = opt ? opt.label : item.category;
    const phoneNorm = typeof normalizeEgyptPhone === 'function' ? normalizeEgyptPhone(c.phone || '') : { tel: c.phone || '', wa: c.phone || '' };
    const locObj = typeof buildLocationAppUrls === 'function' ? buildLocationAppUrls(c) : { hasSavedLink: !!(c.mapsUrl || c.locationUrl) };

    return `
      <div class="bg-zinc-50 dark:bg-zinc-800/70 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-700 space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <button type="button" onclick="closeModal(); openClientById('${escAttr(c.id)}')" class="text-sm font-extrabold text-zinc-900 dark:text-white hover:text-red-600 text-right truncate block max-w-full">
              ${escHtml(c.name)}
            </button>
            <div class="text-[11px] text-zinc-500 mt-0.5">${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || c.location || 'غير محدد')}</div>
          </div>
          <span class="px-2 py-0.5 rounded-lg bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 text-[10px] font-extrabold shrink-0">${escHtml(catName)}</span>
        </div>

        <div class="text-xs bg-white dark:bg-zinc-900 p-2.5 rounded-xl border border-red-200/80 dark:border-red-900/50 text-zinc-700 dark:text-zinc-200 leading-relaxed">
          ${escHtml(item.reasonText)}
        </div>

        <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
          ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="px-2.5 py-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-700 text-white text-[11px] font-bold inline-flex items-center gap-1"><i data-lucide="phone" class="w-3 h-3"></i> اتصال</a>` : ''}
          ${phoneNorm.wa ? `<button type="button" onclick="openWhatsAppBusiness('${escAttr(c.phone || '')}', '')" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1"><i data-lucide="message-circle" class="w-3 h-3"></i> واتساب بيزنس</button>` : ''}
          ${locObj.hasSavedLink ? `<button type="button" onclick="openLocationTargetByClientId('${escAttr(c.id)}', 'maps')" class="px-2.5 py-1.5 rounded-xl bg-blue-600 text-white text-[11px] font-bold inline-flex items-center gap-1"><i data-lucide="map-pin" class="w-3 h-3"></i> خرائط</button>` : ''}
          ${locObj.hasSavedLink ? `<button type="button" onclick="openLocationTargetByClientId('${escAttr(c.id)}', 'uber')" class="px-2.5 py-1.5 rounded-xl bg-zinc-800 text-white text-[11px] font-bold inline-flex items-center gap-1"><i data-lucide="car" class="w-3 h-3"></i> أوبر</button>` : ''}
          <button type="button" onclick="closeModal(); openClientById('${escAttr(c.id)}')" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-[11px] font-bold inline-flex items-center gap-1 mr-auto">
            <i data-lucide="folder-open" class="w-3 h-3 text-red-600"></i> فتح الملف
          </button>
        </div>
      </div>`;
  }).join('') : `
    <div class="text-center py-8 text-xs text-zinc-400">لا يوجد عملاء مسجلون تحت هذا السبب</div>`;

  openModal('تحليل أسباب فشل التعاقد والوصول للعملاء', `
    <div class="space-y-3 text-xs">
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        ${filterTabs.map(t => `
          <button type="button" onclick="openFailureReasonExplorer('${escAttr(t.value)}')" class="px-2.5 py-1.5 rounded-xl font-bold shrink-0 border ${_failureExplorerCategory === t.value ? 'bg-red-600 text-white border-red-600' : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'}">
            ${escHtml(t.label)}
          </button>`).join('')}
      </div>
      <div class="space-y-2.5 max-h-[60vh] overflow-y-auto">${cardsHtml}</div>
    </div>
  `);
}
