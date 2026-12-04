// Elfarouk Egypt — Calm, Simple Home Page
function getHomeArabicDateLabel() {
  const now = new Date();
  const weekdays = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  return `${weekdays[now.getDay()]}، ${now.getDate()} ${months[now.getMonth()]}`;
}

function openCalendarFromHome() {
  if (typeof pushNavReturnContext === 'function') pushNavReturnContext('رجوع للرئيسية');
  if (typeof _calViewMode !== 'undefined') _calViewMode = 'calendar';
  openTab('calendar');
}

function renderHomeTab() {
  const sec = document.getElementById('tab-home');
  if (!sec || !appData) return;

  const today = typeof localDateStr === 'function' ? localDateStr() : new Date().toISOString().slice(0, 10);
  const nowMs = Date.now();
  const allRems = typeof getAllReminders === 'function' ? getAllReminders() : [];
  const activeRems = allRems
    .filter(x => x && x.reminder && !x.reminder.done)
    .sort((a, b) => (a.reminder.atMs || 0) - (b.reminder.atMs || 0));

  const urgentTodayRems = activeRems.filter(x => x.reminder.date === today || (x.reminder.atMs || 0) <= nowMs);
  const nextRem = activeRems[0] || null;
  const routeTodayCount = activeRems.filter(x => x.reminder.date === today).length;
  const routeSitesCount = (appData.clients || []).filter(c => c && (c.mapsUrl || c.area)).length;

  const prodsCount = (appData.nodes || []).length;
  const matsCount = (appData.materialGroups || []).reduce((acc, g) => acc + (g && Array.isArray(g.items) ? g.items.length : 0), 0);
  const pricingCount = (appData.pricingNodes || []).filter(n => n && n.type !== 'folder').length;
  const clientsCount = (appData.clients || []).length;
  const portCount = (appData.portfolio || []).length;

  const isIndependent = _storageStatus && (_storageStatus.activeMode === 'direct' || _storageStatus.activeMode === 'saf' || _storageStatus.activeMode === 'web-fs');
  const needsPerm = _storageStatus && _storageStatus.isNative && _storageStatus.activeMode === 'none';

  const storagePillHtml = needsPerm
    ? `<button type="button" onclick="openTab('backup')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-bold">
         <span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
         تفعيل الحفظ المستقل
       </button>`
    : (isIndependent
      ? `<button type="button" onclick="openTab('backup')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
           <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
           التخزين المستقل متصل
         </button>`
      : `<button type="button" onclick="openTab('backup')" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
           <span class="w-1.5 h-1.5 rounded-full bg-zinc-400"></span>
           حفظ محلي آمن
         </button>`);

  const todayFocusHtml = urgentTodayRems.length ? `
    <div class="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_2px_10px_rgba(0,0,0,0.03)] space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <div class="text-xs font-extrabold font-display text-zinc-900 dark:text-white flex items-center gap-2">
          <span class="w-2 h-2 rounded-full bg-red-600"></span>
          <span>متابعات اليوم (${urgentTodayRems.length})</span>
        </div>
        <button type="button" onclick="openCalendarFromHome()" class="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline">عرض الكل</button>
      </div>
      <div class="space-y-1.5">
        ${urgentTodayRems.slice(0, 3).map(({ client, log, reminder }) => {
          const isOverdue = (reminder.atMs || 0) <= nowMs;
          const timeLbl = typeof formatTime12hAr === 'function' ? formatTime12hAr(reminder.time) : (reminder.time || '');
          const subTxt = reminder.desc || log.text || 'متابعة عميل';
          return `
            <button type="button" onclick="openClientNoteFromReminder('${escAttr(client.id)}', '${escAttr(log.id)}')"
              class="w-full text-right p-2.5 rounded-2xl bg-zinc-50/90 dark:bg-zinc-800/60 hover:bg-red-50/60 dark:hover:bg-zinc-800 border border-zinc-200/70 dark:border-zinc-700/70 flex items-center justify-between gap-2.5 transition">
              <div class="min-w-0 flex-1">
                <div class="text-xs font-extrabold text-zinc-900 dark:text-white truncate">${escHtml(client.name)}</div>
                <div class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">${escHtml(subTxt)}</div>
              </div>
              <span class="shrink-0 text-[10px] font-extrabold px-2 py-1 rounded-xl ${isOverdue ? 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700'}">
                ${escHtml(timeLbl)}
              </span>
            </button>`;
        }).join('')}
      </div>
    </div>` : `
    <div class="bg-white/80 dark:bg-zinc-900/80 rounded-2xl px-4 py-3 border border-zinc-200/70 dark:border-zinc-800 flex items-center justify-between gap-2 text-xs">
      <div class="flex items-center gap-2 text-zinc-600 dark:text-zinc-300 font-bold">
        <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600 shrink-0"></i>
        <span>يومك هادئ — لا توجد منبهات مستحقة الآن</span>
      </div>
      <button type="button" onclick="openCalendarFromHome()" class="text-[11px] font-bold text-zinc-500 hover:text-red-600 shrink-0">التقويم</button>
    </div>`;

  const navCards = [
    { tab: 'products', icon: 'layout-grid', tone: 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400', title: 'المنتجات', sub: `${prodsCount} قسم ومنتج`, reset: false },
    { tab: 'materials', icon: 'layers', tone: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200', title: 'الماتيريالز', sub: `${matsCount} خامة ومواصفة`, reset: false },
    { tab: 'calculator', icon: 'calculator', tone: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200', title: 'الأسعار', sub: `${pricingCount} حاسبة وشيت`, reset: false },
    { tab: 'clients', icon: 'users', tone: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200', title: 'العملاء', sub: `${clientsCount} عميل ومتابعة`, reset: true },
    { tab: 'portfolio', icon: 'map-pinned', tone: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200', title: 'سابقة الأعمال', sub: `${portCount} مشروع منفذ`, reset: false },
    { tab: 'backup', icon: 'hard-drive', tone: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200', title: 'التخزين والنسخ', sub: 'استيراد • تصدير • Excel', reset: false }
  ];

  sec.innerHTML = `
    <div class="bg-white dark:bg-zinc-900 rounded-3xl p-4 sm:p-5 border border-zinc-200/80 dark:border-zinc-800 shadow-[0_2px_12px_rgba(0,0,0,0.03)] space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <span class="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">${escHtml(getHomeArabicDateLabel())}</span>
        ${storagePillHtml}
      </div>
      <div>
        <h1 class="text-base sm:text-lg font-extrabold font-display text-zinc-900 dark:text-white">أهلاً بك في الفاروق إيجيبت</h1>
        <p class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 leading-relaxed">مساحة عمل هادئة ومنظمة للوصول السريع للمنتجات والعملاء والمتابعات.</p>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2.5">
      <button type="button" onclick="openCalendarFromHome()"
        class="tile-card bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200/80 dark:border-zinc-800 hover:border-red-500/60 text-right space-y-2 shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
        <div class="flex items-center justify-between gap-2">
          <div class="w-9 h-9 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <i data-lucide="calendar-days" class="w-4 h-4"></i>
          </div>
          ${activeRems.length ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300">${activeRems.length}</span>` : ''}
        </div>
        <div>
          <div class="text-xs font-extrabold text-zinc-900 dark:text-white">التقويم والمنبهات</div>
          <div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
            ${nextRem ? escHtml(`${nextRem.client.name} • ${formatTime12hAr(nextRem.reminder.time)}`) : 'جدول المواعيد والتذكير'}
          </div>
        </div>
      </button>

      <button type="button" onclick="openDailyRouteTab()"
        class="tile-card bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200/80 dark:border-zinc-800 hover:border-blue-500/60 text-right space-y-2 shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
        <div class="flex items-center justify-between gap-2">
          <div class="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <i data-lucide="navigation" class="w-4 h-4"></i>
          </div>
          ${routeTodayCount ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">${routeTodayCount} اليوم</span>` : ''}
        </div>
        <div>
          <div class="text-xs font-extrabold text-zinc-900 dark:text-white">خط سير الزيارات</div>
          <div class="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">${routeTodayCount ? `${routeTodayCount} محطة مجدولة اليوم` : `${routeSitesCount} موقع عميل جاهز`}</div>
        </div>
      </button>
    </div>

    ${todayFocusHtml}

    <div class="space-y-2">
      <div class="px-1 text-[11px] font-extrabold text-zinc-500 dark:text-zinc-400">الأقسام الرئيسية</div>
      <div class="grid grid-cols-2 gap-2.5">
        ${navCards.map(c => `
          <button type="button" onclick="openTab('${c.tab}', ${c.reset ? 'true' : 'false'})"
            class="tile-card bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200/80 dark:border-zinc-800 hover:border-red-500/60 flex items-center gap-3 text-right shadow-[0_2px_8px_rgba(0,0,0,0.02)]">
            <div class="w-10 h-10 rounded-xl ${c.tone} flex items-center justify-center shrink-0">
              <i data-lucide="${c.icon}" class="w-5 h-5"></i>
            </div>
            <div class="min-w-0 flex-1">
              <div class="text-xs font-extrabold font-display text-zinc-900 dark:text-white truncate">${c.title}</div>
              <div class="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">${c.sub}</div>
            </div>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="grid grid-cols-2 gap-2.5 pt-0.5">
      <button type="button" onclick="openAddClientModal()"
        class="py-3 px-3.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]">
        <i data-lucide="user-plus" class="w-4 h-4"></i>
        <span>عميل جديد</span>
      </button>
      <button type="button" onclick="exportBackup(false)"
        class="py-3 px-3.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 text-zinc-800 dark:text-zinc-100 text-xs font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98]">
        <i data-lucide="share-2" class="w-4 h-4 text-red-600"></i>
        <span>نسخة احتياطية</span>
      </button>
    </div>
  `;
  renderLucide(sec);
}
