// Elfarouk Egypt — Calendar, Multi-Alarm Note Reminders & Native Alarm Sync

let _draftNoteClientId = null;
let _draftNoteReminders = [];
let _highlightLogId = null;

let _calYear = new Date().getFullYear();
let _calMonth = new Date().getMonth(); // 0-11
let _calSelectedDate = '';
let _calFilter = 'upcoming';
let _calLimit = 40;
let _calViewMode = 'calendar'; // 'calendar' | 'route'
let _routeSmartOrder = false;

let _remModalState = null;
let _remCheckInterval = null;
let _remNextTimeout = null;
let _syncAlarmsTimer = null;
let _earliestDueCheckMs = 0; // 0 = unknown, Infinity = none due
let _activeRingItems = [];
let _alarmAudioCtx = null;
let _alarmChimeInterval = null;
let _alarmAutoStopTimer = null;
let _nativePermCache = null;

const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'
];
const AR_WEEKDAYS_FULL = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const AR_WEEKDAYS_SAT_FIRST = ['سبت', 'أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة'];

function localDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function localTimeStr(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function addDaysToDateStr(dateStr, days) {
  const parts = String(dateStr || localDateStr()).split('-').map(Number);
  const d = (parts.length === 3 && parts[0] && parts[1] && parts[2])
    ? new Date(parts[0], parts[1] - 1, parts[2])
    : new Date();
  d.setDate(d.getDate() + (Number(days) || 0));
  return localDateStr(d);
}

function parseReminderTimestamp(dateStr, timeStr) {
  const dParts = toAsciiDigits(dateStr || '').trim().split('-').map(Number);
  const tParts = toAsciiDigits(timeStr || '').trim().split(':').map(Number);
  if (dParts.length !== 3 || !dParts[0] || !dParts[1] || !dParts[2]) return 0;
  const hh = (tParts.length >= 1 && isFinite(tParts[0])) ? tParts[0] : 9;
  const mm = (tParts.length >= 2 && isFinite(tParts[1])) ? tParts[1] : 0;
  const dt = new Date(dParts[0], dParts[1] - 1, dParts[2], hh, mm, 0, 0);
  const ts = dt.getTime();
  return isFinite(ts) ? ts : 0;
}

function formatTime12hAr(timeStr) {
  const parts = toAsciiDigits(timeStr || '').split(':').map(Number);
  if (parts.length < 2 || !isFinite(parts[0]) || !isFinite(parts[1])) return timeStr || '';
  let h = parts[0];
  const m = String(parts[1]).padStart(2, '0');
  const period = h >= 12 ? 'م' : 'ص';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${period}`;
}

function formatDateFriendlyAr(dateStr) {
  const today = localDateStr();
  const tomorrow = addDaysToDateStr(today, 1);
  const yesterday = addDaysToDateStr(today, -1);
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || !parts[0]) return dateStr || '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  const wk = AR_WEEKDAYS_FULL[dt.getDay()] || '';
  if (dateStr === today) return `اليوم (${dateStr})`;
  if (dateStr === tomorrow) return `غداً (${dateStr})`;
  if (dateStr === yesterday) return `أمس (${dateStr})`;
  return `${wk} ${dateStr}`;
}

function deterministicNotifId(remId) {
  const s = String(remId || '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const pos = (h >>> 0) % 2000000000;
  return 10000 + pos;
}

function getAllReminders() {
  const list = [];
  if (!appData) return list;
  if (Array.isArray(appData.clients)) {
    appData.clients.forEach(c => {
      (c.logs || []).forEach(l => {
        (l.reminders || []).forEach(r => {
          if (!r || !r.id) return;
          const atMs = Number(r.atMs) || parseReminderTimestamp(r.date, r.time);
          list.push({
            client: c,
            log: l,
            reminder: { ...r, atMs },
            isPersonal: false
          });
        });
      });
    });
  }
  if (Array.isArray(appData.calendarReminders)) {
    appData.calendarReminders.forEach(r => {
      if (!r || !r.id) return;
      const atMs = Number(r.atMs) || parseReminderTimestamp(r.date, r.time);
      list.push({
        client: null,
        log: null,
        reminder: { ...r, atMs },
        isPersonal: true
      });
    });
  }
  return list;
}

function findReminderContext(clientId, logId, remId) {
  if (!clientId) {
    if (!Array.isArray(appData.calendarReminders)) appData.calendarReminders = [];
    const idx = appData.calendarReminders.findIndex(r => r && r.id === remId);
    return {
      client: null,
      log: null,
      reminder: idx >= 0 ? appData.calendarReminders[idx] : null,
      idx,
      isPersonal: true
    };
  }
  const client = (appData.clients || []).find(c => c.id === clientId);
  if (!client) return null;
  const log = (client.logs || []).find(l => l.id === logId);
  if (!log) return null;
  if (!Array.isArray(log.reminders)) log.reminders = [];
  const idx = log.reminders.findIndex(r => r.id === remId);
  return { client, log, reminder: idx >= 0 ? log.reminders[idx] : null, idx, isPersonal: false };
}

/* ==================== DRAFT REMINDERS IN CLIENT COMPOSER ==================== */
function ensureDraftRemindersForClient(cid) {
  if (_draftNoteClientId !== cid) {
    _draftNoteClientId = cid;
    _draftNoteReminders = [];
  }
}

function consumeDraftRemindersForClient(cid) {
  if (_draftNoteClientId !== cid || !_draftNoteReminders.length) return [];
  const copy = _draftNoteReminders.map(r => ({
    ...r,
    id: r.id || uid('rem'),
    atMs: parseReminderTimestamp(r.date, r.time),
    done: false,
    firedAt: 0,
    createdAt: r.createdAt || Date.now()
  }));
  _draftNoteReminders = [];
  return copy;
}

function removeDraftReminder(idx) {
  if (idx < 0 || idx >= _draftNoteReminders.length) return;
  _draftNoteReminders.splice(idx, 1);
  renderDraftRemindersUI();
}

function renderDraftRemindersUI() {
  const strip = document.getElementById('draftRemindersStrip');
  const badge = document.getElementById('draftRemCountBadge');
  if (badge) {
    if (_draftNoteReminders.length > 0) {
      badge.textContent = String(_draftNoteReminders.length);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }
  const savePill = document.getElementById('saveDraftCountPill');
  if (savePill && typeof _clientNoteDraft !== 'undefined' && _clientNoteDraft.clientId === _draftNoteClientId) {
    const cnt = (_clientNoteDraft.mediaItems?.length || 0) + (_clientNoteDraft.files?.length || 0) + (_clientNoteDraft.audioItems?.length || 0) + _draftNoteReminders.length;
    if (cnt > 0) {
      savePill.textContent = `+${cnt}`;
      savePill.classList.remove('hidden');
    } else {
      savePill.classList.add('hidden');
    }
  }
  if (!strip) return;
  if (!_draftNoteReminders.length) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  strip.classList.remove('hidden');
  strip.innerHTML = `
    <div class="bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/80 rounded-xl p-2.5 space-y-1.5">
      <div class="flex items-center justify-between gap-2 text-[11px]">
        <span class="font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1">
          <i data-lucide="alarm-clock" class="w-3.5 h-3.5"></i>
          منبهات مجدولة لهذه الملاحظة (${_draftNoteReminders.length})
        </span>
        <button type="button" onclick="openDraftReminderModal()" class="text-red-600 dark:text-red-400 font-extrabold hover:underline">+ منبه آخر</button>
      </div>
      <div class="space-y-1.5">
        ${_draftNoteReminders.map((r, i) => `
          <div class="bg-white dark:bg-zinc-900 border border-amber-200/80 dark:border-zinc-700 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
            <div class="min-w-0 flex-1">
              <div class="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 flex-wrap">
                <span class="inline-flex items-center gap-1"><i data-lucide="calendar" class="w-3 h-3 text-zinc-500"></i> ${escHtml(formatDateFriendlyAr(r.date))}</span>
                <span class="text-red-600 dark:text-red-400 font-extrabold inline-flex items-center gap-1"><i data-lucide="alarm-clock" class="w-3 h-3"></i> ${escHtml(formatTime12hAr(r.time))}</span>
              </div>
              ${r.desc ? `<div class="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">${escHtml(r.desc)}</div>` : ''}
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button type="button" onclick="openReminderModal({ mode: 'draft', draftIndex: ${i} })" class="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-white"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
              <button type="button" onclick="removeDraftReminder(${i})" class="p-1 text-zinc-400 hover:text-red-600"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
            </div>
          </div>`).join('')}
      </div>
    </div>`;
  renderLucide(strip);
}

function openDraftReminderModal() {
  if (!activeClientId) return;
  ensureDraftRemindersForClient(activeClientId);
  openReminderModal({ mode: 'draft', clientId: activeClientId });
}

/* ==================== RENDER REMINDERS ON SAVED CLIENT NOTES ==================== */
function renderLogRemindersHtml(clientId, log) {
  const rems = Array.isArray(log.reminders) ? log.reminders : [];
  if (!rems.length) return '';
  const now = Date.now();
  const sorted = [...rems].sort((a, b) => (a.atMs || 0) - (b.atMs || 0));

  return `
    <div class="mt-2 pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
      <div class="flex items-center justify-between gap-2 text-[10px]">
        <span class="font-extrabold text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
          <i data-lucide="calendar" class="w-3 h-3 text-red-600"></i>
          تنبيهات الكالندر (${sorted.length})
        </span>
        <button type="button" onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(clientId)}', logId: '${escAttr(log.id)}' })"
          class="font-extrabold text-red-600 dark:text-red-400 hover:underline">+ إضافة منبه</button>
      </div>
      <div class="space-y-1">
        ${sorted.map(r => {
          const atMs = Number(r.atMs) || parseReminderTimestamp(r.date, r.time);
          const isOverdue = !r.done && atMs <= now;
          const badge = r.done
            ? '<span class="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-bold">تم</span>'
            : (isOverdue
              ? '<span class="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 font-bold">مستحق</span>'
              : '<span class="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-bold">مجدول</span>');
          return `
            <div class="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] ${r.done ? 'bg-zinc-50/70 dark:bg-zinc-800/40 border-zinc-200/70 dark:border-zinc-800 opacity-70' : (isOverdue ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900' : 'bg-zinc-50 dark:bg-zinc-800/80 border-zinc-200 dark:border-zinc-700')}">
              <button type="button" onclick="toggleReminderDone('${escAttr(clientId)}', '${escAttr(log.id)}', '${escAttr(r.id)}')"
                title="${r.done ? 'إعادة التفعيل' : 'تحديد كمكتمل'}" class="shrink-0 p-0.5 text-zinc-500 hover:text-emerald-600">
                <i data-lucide="${r.done ? 'check-circle' : 'circle'}" class="w-4 h-4 ${r.done ? 'text-emerald-600' : ''}"></i>
              </button>
              <div class="min-w-0 flex-1 ${r.done ? 'line-through' : ''}">
                <div class="flex items-center gap-1.5 flex-wrap font-bold">
                  <span>${escHtml(formatDateFriendlyAr(r.date))}</span>
                  <span class="text-red-600 dark:text-red-400">${escHtml(formatTime12hAr(r.time))}</span>
                  ${badge}
                </div>
                ${r.desc ? `<div class="text-[10px] text-zinc-600 dark:text-zinc-300 mt-0.5 whitespace-pre-wrap">${escHtml(r.desc)}</div>` : ''}
              </div>
              <div class="flex items-center gap-0.5 shrink-0">
                <button type="button" onclick="openReminderModal({ mode: 'log', clientId: '${escAttr(clientId)}', logId: '${escAttr(log.id)}', reminderId: '${escAttr(r.id)}' })"
                  class="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><i data-lucide="pencil" class="w-3 h-3"></i></button>
                <button type="button" onclick="deleteLogReminder('${escAttr(clientId)}', '${escAttr(log.id)}', '${escAttr(r.id)}')"
                  class="p-1 text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3 h-3"></i></button>
              </div>
            </div>`;
        }).join('')}
      </div>
    </div>`;
}

/* ==================== REMINDER EDITOR MODAL (DRAFT / LOG / CALENDAR / PERSONAL) ==================== */
function openReminderModal(opts = {}) {
  const overlay = document.getElementById('uiReminderOverlay');
  if (!overlay) return;

  const mode = opts.mode || 'draft';
  const clientId = mode === 'calendar' ? (opts.clientId || '') : (opts.clientId || activeClientId || '');
  const logId = opts.logId || '';
  const reminderId = opts.reminderId || '';
  const draftIndex = typeof opts.draftIndex === 'number' ? opts.draftIndex : -1;

  let existing = null;
  if (mode === 'draft' && draftIndex >= 0 && _draftNoteReminders[draftIndex]) {
    existing = _draftNoteReminders[draftIndex];
  } else if ((mode === 'log' || mode === 'personal') && reminderId) {
    const ctx = findReminderContext(mode === 'personal' ? '' : clientId, logId, reminderId);
    if (ctx && ctx.reminder) existing = ctx.reminder;
  }

  const nowPlusHour = new Date(Date.now() + 60 * 60 * 1000);
  const defDate = existing ? existing.date : (opts.defaultDate || localDateStr());
  const defTime = existing ? existing.time : `${String(nowPlusHour.getHours()).padStart(2, '0')}:00`;
  const defDesc = existing ? (existing.desc || '') : '';
  const defNote = existing ? (existing.note || '') : '';

  _remModalState = { mode, clientId, logId, reminderId, draftIndex };

  const isEditing = !!existing;
  document.getElementById('uiReminderTitle').textContent = isEditing ? 'تعديل المنبه / الموعد' : 'ضبط منبه في الكالندر';

  let calendarTargetHtml = '';
  if (mode === 'calendar' && !isEditing) {
    const clients = appData.clients || [];
    const cliOptions = [
      {
        value: '',
        label: 'بدون عميل (موعد شخصي / عام)',
        sublabel: 'موعد مستقل أو ملاحظة شخصية في الكالندر غير مرتبط بعميل',
        icon: 'calendar-check'
      },
      ...clients.map(c => {
        const cleanDigits = typeof toAsciiDigits === 'function' ? toAsciiDigits(c.phone || '').replace(/\D+/g, '') : (c.phone || '');
        return {
          value: c.id,
          label: c.name,
          sublabel: `${c.phone || ''} ${c.area ? '• ' + c.area : ''}`.trim() || 'عميل مسجل',
          keywords: `${c.name || ''} ${c.phone || ''} ${cleanDigits}`,
          icon: 'user'
        };
      })
    ];
    calendarTargetHtml = `
      <div class="space-y-2 border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">العميل (اختياري — ابحث بالاسم أو الرقم)</label>
          ${renderCustomSelect({
            id: 'remClientPick',
            value: clientId,
            options: cliOptions,
            title: 'اختر العميل أو اتركه موعداً شخصياً',
            searchPlaceholder: 'ابحث باسم العميل أو رقم الهاتف...',
            searchable: true,
            onChange: (newCid) => { if (_remModalState) _remModalState.clientId = newCid || ''; }
          })}
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">تفاصيل الموعد أو الملاحظة (شخصية أو للعميل)</label>
          <textarea id="remNewNoteText" rows="2" placeholder="اكتب تفاصيل الموعد أو الملاحظة (مثلاً: شراء مستلزمات، متابعة، معاينة)..."
            class="w-full p-2.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl"></textarea>
        </div>
      </div>`;
  } else if (mode === 'personal' && isEditing) {
    calendarTargetHtml = `
      <div class="space-y-1.5 border-b border-zinc-100 dark:border-zinc-800 pb-2.5">
        <label class="block text-[11px] font-bold text-zinc-500">تفاصيل الملاحظة الشخصية</label>
        <textarea id="remPersonalNote" rows="2" placeholder="تفاصيل الموعد الشخصي..."
          class="w-full p-2.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(defNote)}</textarea>
      </div>`;
  }

  let existingListPreview = '';
  if (mode === 'draft' && _draftNoteReminders.length > 0 && !isEditing) {
    existingListPreview = renderRemModalQueuedList(_draftNoteReminders);
  } else if (mode === 'log' && logId && !isEditing) {
    const ctx = findReminderContext(clientId, logId, '');
    if (ctx && ctx.log && Array.isArray(ctx.log.reminders) && ctx.log.reminders.length > 0) {
      existingListPreview = renderRemModalQueuedList(ctx.log.reminders);
    }
  }

  document.getElementById('uiReminderBody').innerHTML = `
    <div class="space-y-3 text-xs">
      ${calendarTargetHtml}

      <div class="space-y-1.5">
        <label class="block text-[11px] font-bold text-zinc-500">التاريخ (اليوم)</label>
        <input id="remDate" type="date" value="${escAttr(defDate)}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold" />
        <div class="flex items-center gap-1.5 flex-wrap">
          <button type="button" onclick="setRemPresetDate(0)" class="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 font-bold text-[11px]">اليوم</button>
          <button type="button" onclick="setRemPresetDate(1)" class="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 font-bold text-[11px]">غداً</button>
          <button type="button" onclick="setRemPresetDate(2)" class="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 font-bold text-[11px]">بعد يومين</button>
          <button type="button" onclick="setRemPresetDate(7)" class="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 font-bold text-[11px]">بعد أسبوع</button>
        </div>
      </div>

      <div class="space-y-1.5">
        <label class="block text-[11px] font-bold text-zinc-500">الساعة (موعد التنبيه)</label>
        <input id="remTime" type="time" value="${escAttr(defTime)}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold" />
        <div class="flex items-center gap-1.5 flex-wrap">
          ${[
            ['10:00', '10:00 ص'],
            ['12:00', '12:00 م'],
            ['14:00', '2:00 م'],
            ['16:00', '4:00 م'],
            ['18:00', '6:00 م'],
            ['20:00', '8:00 م']
          ].map(([val, lbl]) => `<button type="button" onclick="setRemPresetTime('${val}')" class="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 hover:text-red-600 font-bold text-[11px]">${lbl}</button>`).join('')}
        </div>
      </div>

      <div class="space-y-1">
        <label class="block text-[11px] font-bold text-zinc-500">وصف التنبيه (اختياري)</label>
        <input id="remDesc" value="${escAttr(defDesc)}" placeholder="مثلاً: مكالمة تأكيد المقاس / تذكير قبل المعاينة بساعة..."
          class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>

      <div id="remModalQueuedWrap">${existingListPreview}</div>

      <div class="space-y-2 pt-1">
        <button type="button" onclick="saveReminderFromModal(false)" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-extrabold flex items-center justify-center gap-1.5 shadow-sm">
          <i data-lucide="bell-ring" class="w-4 h-4"></i>
          <span>${isEditing ? 'حفظ تعديل المنبه' : 'حفظ المنبه'}</span>
        </button>
        ${!isEditing ? `
          <button type="button" onclick="saveReminderFromModal(true)" class="w-full bg-zinc-900 dark:bg-zinc-800 hover:opacity-90 text-white py-2.5 rounded-xl font-bold flex items-center justify-center gap-1.5">
            <i data-lucide="plus" class="w-4 h-4 text-red-400"></i>
            <span>حفظ وإضافة منبه آخر لنفس الملاحظة</span>
          </button>` : ''}
      </div>
    </div>`;

  overlay.classList.remove('hidden');
  renderLucide(overlay);
}

function renderRemModalQueuedList(list) {
  if (!list || !list.length) return '';
  return `
    <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-xl p-2.5 space-y-1">
      <div class="text-[10px] font-extrabold text-zinc-500">المنبهات المضافة لهذه الملاحظة (${list.length}):</div>
      ${list.map(r => `
        <div class="text-[11px] font-bold flex items-center gap-1.5 flex-wrap text-zinc-800 dark:text-zinc-200">
          <span class="inline-flex items-center gap-1"><i data-lucide="bell" class="w-3 h-3 text-red-600"></i> ${escHtml(r.date)}</span>
          <span class="text-red-600 dark:text-red-400">${escHtml(formatTime12hAr(r.time))}</span>
          ${r.desc ? `<span class="text-zinc-500 font-normal truncate">— ${escHtml(r.desc)}</span>` : ''}
        </div>`).join('')}
    </div>`;
}

function setRemPresetDate(offsetDays) {
  const el = document.getElementById('remDate');
  if (el) el.value = addDaysToDateStr(localDateStr(), offsetDays);
}

function setRemPresetTime(hhmm) {
  const el = document.getElementById('remTime');
  if (el) el.value = hhmm;
}

function closeReminderModal() {
  const overlay = document.getElementById('uiReminderOverlay');
  if (overlay) overlay.classList.add('hidden');
  _remModalState = null;
}

async function saveReminderFromModal(addAnother = false) {
  if (!_remModalState) return;
  const dateStr = (document.getElementById('remDate') ? document.getElementById('remDate').value : '').trim();
  const timeStr = (document.getElementById('remTime') ? document.getElementById('remTime').value : '').trim();
  const desc = (document.getElementById('remDesc') ? document.getElementById('remDesc').value : '').trim();

  if (!dateStr || !timeStr) return showToast('اختر اليوم والساعة أولاً');
  const atMs = parseReminderTimestamp(dateStr, timeStr);
  if (!atMs) return showToast('تاريخ أو وقت غير صالح');

  const st = _remModalState;
  const isEditing = (st.mode === 'draft' && st.draftIndex >= 0) || ((st.mode === 'log' || st.mode === 'personal') && !!st.reminderId);

  if (st.mode === 'draft') {
    ensureDraftRemindersForClient(st.clientId || activeClientId);
    if (st.draftIndex >= 0 && _draftNoteReminders[st.draftIndex]) {
      _draftNoteReminders[st.draftIndex] = {
        ..._draftNoteReminders[st.draftIndex],
        date: dateStr, time: timeStr, atMs, desc, done: false, firedAt: 0
      };
    } else {
      _draftNoteReminders.push({
        id: uid('rem'), date: dateStr, time: timeStr, atMs, desc, done: false, firedAt: 0, createdAt: Date.now()
      });
    }
    renderDraftRemindersUI();
    showToast(isEditing ? 'تم تحديث المنبه' : 'تمت إضافة المنبه للملاحظة (احفظ الملاحظة لتفعيله)');
    if (addAnother) {
      const descEl = document.getElementById('remDesc');
      if (descEl) descEl.value = '';
      const qWrap = document.getElementById('remModalQueuedWrap');
      if (qWrap) qWrap.innerHTML = renderRemModalQueuedList(_draftNoteReminders);
    } else {
      closeReminderModal();
    }
    return;
  }

  if (st.mode === 'calendar') {
    const pickedClientEl = document.getElementById('remClientPick');
    const cid = (pickedClientEl ? pickedClientEl.value : st.clientId) || '';
    const noteEl = document.getElementById('remNewNoteText');
    const noteTxt = (noteEl ? noteEl.value.trim() : '');
    const stamp = nextHlcStamp();

    // Standalone / Personal reminder (no client attached)
    if (!cid) {
      if (!Array.isArray(appData.calendarReminders)) appData.calendarReminders = [];
      const newRem = {
        id: uid('crem'),
        date: dateStr,
        time: timeStr,
        atMs,
        desc: desc || noteTxt || 'موعد شخصي / عام',
        note: noteTxt,
        done: false,
        firedAt: 0,
        createdAt: stamp.hlcMs,
        updatedAt: stamp.hlcMs,
        createdAtUtc: stamp.utcIso
      };
      appData.calendarReminders.push(newRem);
      saveData('calendarReminders');
      await ensureNativeReminderPermissionIfNeeded();
      syncAllScheduledReminders();

      if (addAnother) {
        const descEl = document.getElementById('remDesc');
        if (descEl) descEl.value = '';
        if (noteEl) noteEl.value = '';
        showToast('تم حفظ الموعد الشخصي — أضف الموعد التالي');
      } else {
        closeReminderModal();
        showToast('تمت إضافة الموعد الشخصي في الكالندر');
      }
      if (activeTab === 'calendar') renderCalendarTab();
      if (activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
      return;
    }

    const c = (appData.clients || []).find(x => x.id === cid);
    if (!c) return showToast('العميل المحدد غير موجود');
    const newLog = {
      id: uid('l'),
      date: localDateStr(),
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso,
      starred: false,
      type: 'text',
      text: noteTxt || desc || 'موعد متابعة مجدول',
      file: null,
      audio: null,
      media: null,
      reminders: [{
        id: uid('rem'),
        date: dateStr,
        time: timeStr,
        atMs,
        desc,
        done: false,
        firedAt: 0,
        createdAt: stamp.hlcMs
      }]
    };
    c.logs = c.logs || [];
    c.logs.push(newLog);
    c.updatedAt = stamp.hlcMs;
    saveData('clients');
    await ensureNativeReminderPermissionIfNeeded();
    syncAllScheduledReminders();

    if (addAnother) {
      _remModalState = { mode: 'log', clientId: c.id, logId: newLog.id, reminderId: '', draftIndex: -1 };
      const descEl = document.getElementById('remDesc');
      if (descEl) descEl.value = '';
      if (noteEl && noteEl.parentElement && noteEl.parentElement.parentElement) {
        noteEl.parentElement.parentElement.classList.add('hidden');
      }
      const qWrap = document.getElementById('remModalQueuedWrap');
      if (qWrap) qWrap.innerHTML = renderRemModalQueuedList(newLog.reminders);
      showToast('تم حفظ الملاحظة والمنبه — أضف المنبه التالي');
    } else {
      closeReminderModal();
      showToast('تمت إضافة الموعد وربطه بملاحظة العميل');
    }
    if (activeTab === 'calendar') renderCalendarTab();
    if (activeTab === 'clients' && activeClientId === c.id) renderClientDetail(c.id);
    if (activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
    return;
  }

  if (st.mode === 'personal') {
    const ctx = findReminderContext('', '', st.reminderId);
    if (!ctx || !ctx.reminder) { closeReminderModal(); return; }
    const pNoteEl = document.getElementById('remPersonalNote');
    const pNote = pNoteEl ? pNoteEl.value.trim() : (ctx.reminder.note || '');
    ctx.reminder.date = dateStr;
    ctx.reminder.time = timeStr;
    ctx.reminder.atMs = atMs;
    ctx.reminder.desc = desc || pNote || 'موعد شخصي / عام';
    ctx.reminder.note = pNote;
    ctx.reminder.done = false;
    ctx.reminder.firedAt = 0;
    ctx.reminder.updatedAt = nowTrustedMs();
    saveData('calendarReminders');
    await ensureNativeReminderPermissionIfNeeded();
    syncAllScheduledReminders();
    closeReminderModal();
    showToast('تم تحديث الموعد الشخصي');
    if (activeTab === 'calendar') renderCalendarTab();
    if (activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
    return;
  }

  // mode === 'log'
  const ctx = findReminderContext(st.clientId, st.logId, st.reminderId);
  if (!ctx) { closeReminderModal(); return; }
  if (ctx.reminder) {
    ctx.reminder.date = dateStr;
    ctx.reminder.time = timeStr;
    ctx.reminder.atMs = atMs;
    ctx.reminder.desc = desc;
    ctx.reminder.done = false;
    ctx.reminder.firedAt = 0;
  } else {
    ctx.log.reminders.push({
      id: uid('rem'),
      date: dateStr,
      time: timeStr,
      atMs,
      desc,
      done: false,
      firedAt: 0,
      createdAt: Date.now()
    });
  }
  ctx.client.updatedAt = Date.now();
  saveData('clients');
  await ensureNativeReminderPermissionIfNeeded();
  syncAllScheduledReminders();

  if (addAnother) {
    const descEl = document.getElementById('remDesc');
    if (descEl) descEl.value = '';
    const qWrap = document.getElementById('remModalQueuedWrap');
    if (qWrap) qWrap.innerHTML = renderRemModalQueuedList(ctx.log.reminders);
    showToast('تم حفظ المنبه — يمكنك إضافة منبه آخر');
  } else {
    closeReminderModal();
    showToast(isEditing ? 'تم تحديث المنبه' : 'تم ضبط المنبه في الكالندر');
  }
  refreshReminderViews(ctx.client.id, ctx.log);
}

function refreshReminderViews(clientId, logObj) {
  if (clientId && activeTab === 'clients' && activeClientId === clientId) renderClientDetail(clientId);
  if (activeTab === 'calendar') renderCalendarTab();
  if (activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
  const editLogList = document.getElementById('editLogRemindersList');
  if (clientId && editLogList && logObj && typeof renderEditLogRemindersSection === 'function') {
    editLogList.innerHTML = renderEditLogRemindersSection(clientId, logObj);
    renderLucide(editLogList);
  }
}

function toggleReminderDone(clientId, logId, remId) {
  const ctx = findReminderContext(clientId, logId, remId);
  if (!ctx || !ctx.reminder) return;
  ctx.reminder.done = !ctx.reminder.done;
  if (ctx.reminder.done) ctx.reminder.firedAt = Date.now();
  if (ctx.isPersonal || !ctx.client) {
    ctx.reminder.updatedAt = nowTrustedMs();
    saveData('calendarReminders');
  } else {
    ctx.client.updatedAt = nowTrustedMs();
    saveData('clients');
  }
  syncAllScheduledReminders();
  refreshReminderViews(clientId, ctx.log);
  showToast(ctx.reminder.done ? 'تم إنهاء التنبيه' : 'تمت إعادة تفعيل التنبيه');
}

function deleteLogReminder(clientId, logId, remId) {
  const ctx = findReminderContext(clientId, logId, remId);
  if (!ctx || ctx.idx < 0) return;
  if (ctx.isPersonal || !ctx.client) {
    appData.calendarReminders.splice(ctx.idx, 1);
    if (typeof recordDeletionTombstone === 'function') recordDeletionTombstone('calendarReminder', remId);
    saveData(['calendarReminders', 'tombstones']);
  } else {
    ctx.log.reminders.splice(ctx.idx, 1);
    ctx.client.updatedAt = nowTrustedMs();
    saveData('clients');
  }
  syncAllScheduledReminders();
  refreshReminderViews(clientId, ctx.log);
  showToast('تم حذف المنبه');
}

/* ==================== CALENDAR TAB VIEW ==================== */
function stepCalendarMonth(delta) {
  _calMonth += delta;
  if (_calMonth < 0) { _calMonth = 11; _calYear--; }
  if (_calMonth > 11) { _calMonth = 0; _calYear++; }
  _calLimit = 40;
  renderCalendarTab();
}

function jumpCalendarToday() {
  const now = new Date();
  _calYear = now.getFullYear();
  _calMonth = now.getMonth();
  _calSelectedDate = localDateStr(now);
  _calFilter = 'today';
  _calLimit = 40;
  renderCalendarTab();
}

function selectCalendarDay(dateStr) {
  _calSelectedDate = dateStr;
  _calFilter = 'selected';
  _calLimit = 40;
  renderCalendarTab();
}

function setCalendarFilter(filter) {
  _calFilter = filter;
  _calLimit = 40;
  renderCalendarTab();
}

function loadMoreCalendarReminders() {
  _calLimit += 40;
  renderCalendarTab();
}

function setCalendarViewMode(mode) {
  _calViewMode = mode === 'route' ? 'route' : 'calendar';
  if (!_calSelectedDate) _calSelectedDate = localDateStr();
  renderCalendarTab();
}

function openDailyRouteTab(dateStr = '') {
  if (activeTab !== 'calendar' && typeof pushNavReturnContext === 'function') {
    pushNavReturnContext(activeTab === 'clients' && activeClientId ? 'رجوع لملف العميل' : (activeTab === 'clients' ? 'رجوع للعملاء' : ''));
  }
  _calViewMode = 'route';
  const target = dateStr || localDateStr();
  _calSelectedDate = target;
  const parts = target.split('-');
  if (parts.length === 3) {
    _calYear = parseInt(parts[0], 10) || _calYear;
    _calMonth = (parseInt(parts[1], 10) || 1) - 1;
  }
  openTab('calendar');
}

function stepRouteDate(deltaDays) {
  const cur = _calSelectedDate || localDateStr();
  const parts = cur.split('-').map(Number);
  const dt = (parts.length === 3) ? new Date(parts[0], parts[1] - 1, parts[2]) : new Date();
  dt.setDate(dt.getDate() + deltaDays);
  _calSelectedDate = localDateStr(dt);
  _calYear = dt.getFullYear();
  _calMonth = dt.getMonth();
  renderCalendarTab();
}

function jumpRouteToday() {
  const now = new Date();
  _calSelectedDate = localDateStr(now);
  _calYear = now.getFullYear();
  _calMonth = now.getMonth();
  renderCalendarTab();
}

function toggleRouteSmartOrder() {
  _routeSmartOrder = !_routeSmartOrder;
  renderCalendarTab();
}

function openCalendarClientWhatsApp(cid) {
  const c = (appData && appData.clients) ? appData.clients.find(x => x.id === cid) : null;
  if (!c) return;
  openWhatsAppBusiness(c.phone || '', '', null);
}

function getStopCoordsForRoute(client) {
  if (!client) return null;
  const direct = typeof parseCoordsFromLocationUrl === 'function' ? parseCoordsFromLocationUrl(client.mapsUrl || '') : null;
  if (direct) return { lat: direct.lat, lng: direct.lng, exact: true };
  if (client.area && typeof findEgyptZone === 'function') {
    const z = findEgyptZone(client.area);
    if (z) return { lat: z.lat, lng: z.lng, exact: false };
  }
  return null;
}

function orderDailyRouteStops(stops, smartOrder = false) {
  const chrono = [...stops].sort((a, b) => (a.reminder.atMs || 0) - (b.reminder.atMs || 0));
  if (!smartOrder || chrono.length < 3) return chrono;

  const withCoords = [];
  const withoutCoords = [];
  for (const item of chrono) {
    const coords = getStopCoordsForRoute(item.client);
    if (coords) withCoords.push({ item, coords });
    else withoutCoords.push(item);
  }
  if (withCoords.length < 3 || typeof haversineKm !== 'function') return chrono;

  const ordered = [withCoords.shift()];
  while (withCoords.length) {
    const last = ordered[ordered.length - 1];
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < withCoords.length; i++) {
      const d = haversineKm(last.coords.lat, last.coords.lng, withCoords[i].coords.lat, withCoords[i].coords.lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    ordered.push(withCoords.splice(bestIdx, 1)[0]);
  }
  return [...ordered.map(x => x.item), ...withoutCoords];
}

async function openMultiStopDailyRouteMaps(dateStr) {
  const target = dateStr || localDateStr();
  const all = getAllReminders();
  const dayActive = all.filter(x => x.reminder.date === target && !x.reminder.done);
  const pool = dayActive.length ? dayActive : all.filter(x => x.reminder.date === target);
  const stops = orderDailyRouteStops(pool, _routeSmartOrder);

  const waypoints = [];
  const validStops = [];
  for (const s of stops) {
    if (!s || !s.client) continue;
    const direct = typeof parseCoordsFromLocationUrl === 'function' ? parseCoordsFromLocationUrl(s.client.mapsUrl || '') : null;
    let wp = '';
    if (direct) wp = `${direct.lat},${direct.lng}`;
    else if (s.client.area) wp = `${s.client.area}, مصر`;
    if (wp && waypoints[waypoints.length - 1] !== wp) {
      waypoints.push(wp);
      validStops.push(s);
    }
  }

  if (!waypoints.length) {
    return showToast('أضف رابط لوكيشن أو منطقة لعملاء هذا اليوم أولاً');
  }
  if (waypoints.length === 1) {
    return openLocationTarget(validStops[0].client, 'maps');
  }

  const dest = waypoints[waypoints.length - 1];
  const mid = waypoints.slice(0, -1);
  let url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
  if (mid.length) url += `&waypoints=${encodeURIComponent(mid.join('|'))}`;

  const native = getNativePlugin();
  if (native && native.openLocationUrl) {
    try {
      await native.openLocationUrl({
        url,
        packageName: 'com.google.android.apps.maps',
        chooserTitle: 'فتح خط السير في خرائط جوجل'
      });
      return;
    } catch (e) {
      handleAppError('calendar.openMultiStopRouteMaps', e, { silent: true });
    }
  }
  window.open(url, '_blank');
}

function renderDailyVisitRouteView(sec, permBanner, all) {
  const targetDate = _calSelectedDate || localDateStr();
  const today = localDateStr();
  const now = nowTrustedMs();
  const dayStops = all.filter(x => x.reminder.date === targetDate);
  const activeRaw = dayStops.filter(x => !x.reminder.done);
  const doneRaw = dayStops.filter(x => !!x.reminder.done).sort((a, b) => (a.reminder.atMs || 0) - (b.reminder.atMs || 0));
  const orderedActive = orderDailyRouteStops(activeRaw, _routeSmartOrder);

  const stopCardsHtml = orderedActive.length ? orderedActive.map(({ client, log, reminder }, idx) => {
    const isPersonal = !client;
    const phoneNorm = client ? normalizeEgyptPhone(client.phone || '') : { tel: '', wa: '' };
    const isOverdue = reminder.atMs <= now;
    const hasLink = !!(client && safeExternalUrl(client.mapsUrl));
    const curCoords = getStopCoordsForRoute(client);
    const prevCoords = idx > 0 ? getStopCoordsForRoute(orderedActive[idx - 1].client) : null;
    let distBadge = '';
    if (curCoords && prevCoords && typeof haversineKm === 'function') {
      const km = haversineKm(prevCoords.lat, prevCoords.lng, curCoords.lat, curCoords.lng);
      distBadge = `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900">≈ ${km < 1 ? Math.round(km * 1000) + ' م' : km.toFixed(1) + ' كم'} عن السابقة</span>`;
    }
    const cidStr = client ? client.id : '';
    const lidStr = log ? log.id : '';

    return `
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border ${isOverdue ? 'border-red-400 ring-1 ring-red-400/25' : 'border-zinc-200 dark:border-zinc-800'} shadow-sm space-y-2.5">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-start gap-2.5 min-w-0 flex-1">
            <div class="w-7 h-7 rounded-xl ${isPersonal ? 'bg-indigo-600' : 'bg-red-600'} text-white font-extrabold text-xs flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
              ${idx + 1}
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-extrabold text-red-600 dark:text-red-400 inline-flex items-center gap-1"><i data-lucide="alarm-clock" class="w-3.5 h-3.5"></i> ${escHtml(formatTime12hAr(reminder.time))}</span>
                ${distBadge}
                ${isPersonal
                  ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900">موعد شخصي / عام</span>'
                  : (hasLink
                    ? `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 inline-flex items-center gap-1"><i data-lucide="map-pin" class="w-3 h-3"></i> رابط محفوظ</span>`
                    : `<button type="button" onclick="openClientLocationModal('${escAttr(client.id)}')" class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900 hover:border-amber-500">+ أضف لوكيشن</button>`)}
              </div>
              <div class="text-sm font-extrabold font-display text-zinc-900 dark:text-white mt-0.5 truncate">${escHtml(client ? client.name : (reminder.desc || 'موعد شخصي / عام'))}</div>
              ${client ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">${escHtml(client.area || 'منطقة غير محددة')} • ${escHtml(client.phone || 'بدون رقم')}</div>` : ''}
              ${reminder.desc && client ? `<div class="text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg mt-1 inline-block">${escHtml(reminder.desc)}</div>` : ''}
            </div>
          </div>
          <button type="button" onclick="toggleReminderDone('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}')"
            title="إنهاء الموعد" class="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 hover:text-emerald-600 shrink-0">
            <i data-lucide="circle" class="w-5 h-5"></i>
          </button>
        </div>

        ${(log && log.text) || reminder.note ? `<div class="text-[11px] text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/70 px-2.5 py-1.5 rounded-xl line-clamp-2 whitespace-pre-wrap">${escHtml((log && log.text) || reminder.note)}</div>` : ''}

        ${client ? `
          <div class="grid grid-cols-3 gap-1.5">
            <button type="button" onclick="openLocationTargetByClientId('${escAttr(client.id)}', 'maps')" class="py-1.5 px-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-300 text-[11px] font-bold flex items-center justify-center gap-1">
              <i data-lucide="map" class="w-3.5 h-3.5"></i> خرائط جوجل
            </button>
            <button type="button" onclick="openLocationTargetByClientId('${escAttr(client.id)}', 'uber')" class="py-1.5 px-2 rounded-xl bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-bold flex items-center justify-center gap-1">
              <i data-lucide="car" class="w-3.5 h-3.5"></i> أوبر
            </button>
            <button type="button" onclick="openLocationTargetByClientId('${escAttr(client.id)}', 'chooser')" class="py-1.5 px-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 text-[11px] font-bold flex items-center justify-center gap-1">
              <i data-lucide="navigation" class="w-3.5 h-3.5 text-red-600"></i> تطبيق آخر
            </button>
          </div>

          <div class="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
            <div class="flex items-center gap-1.5">
              ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="phone" class="w-3 h-3"></i> اتصال</a>` : ''}
              ${phoneNorm.wa ? `<button type="button" onclick="openCalendarClientWhatsApp('${escAttr(client.id)}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3 h-3"></i> واتساب بيزنس</button>` : ''}
              <button type="button" onclick="openClientLocationModal('${escAttr(client.id)}')" class="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[11px] font-bold">تعديل اللوكيشن</button>
            </div>
            <button type="button" onclick="openClientNoteFromReminder('${escAttr(client.id)}', '${escAttr(log.id)}')" class="text-[11px] font-extrabold text-red-600 dark:text-red-400 hover:underline flex items-center gap-1">
              <span>ملف العميل</span><i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
            </button>
          </div>` : ''}
      </div>`;
  }).join('') : `
    <div class="text-center py-9 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2.5">
      <div class="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950/50 text-blue-600 mx-auto flex items-center justify-center"><i data-lucide="map" class="w-6 h-6"></i></div>
      <div class="text-xs font-bold text-zinc-500">لا توجد زيارات مجدولة ليوم ${escHtml(formatDateFriendlyAr(targetDate))}</div>
      <button type="button" onclick="openReminderModal({ mode: 'calendar', defaultDate: '${escAttr(targetDate)}' })"
        class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ جدولة موعد في هذا اليوم</button>
    </div>`;

  const doneHtml = doneRaw.length ? `
    <details class="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm overflow-hidden">
      <summary class="px-4 py-3 text-xs font-extrabold cursor-pointer select-none flex items-center justify-between text-emerald-700 dark:text-emerald-400">
        <span class="inline-flex items-center gap-1"><i data-lucide="check-circle-2" class="w-4 h-4"></i> زيارات ومواعيد مكتملة (${doneRaw.length})</span>
        <i data-lucide="chevron-down" class="w-4 h-4"></i>
      </summary>
      <div class="px-3 pb-3 space-y-2 border-t border-zinc-100 dark:border-zinc-800 pt-2">
        ${doneRaw.map(({ client, log, reminder }) => {
          const cidStr = client ? client.id : '';
          const lidStr = log ? log.id : '';
          return `
          <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/60 text-xs opacity-80">
            <div class="flex items-center gap-2 min-w-0">
              <button type="button" onclick="toggleReminderDone('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}')" class="text-emerald-600 shrink-0"><i data-lucide="check-circle" class="w-4 h-4"></i></button>
              <div class="min-w-0">
                <div class="font-bold truncate">${escHtml(client ? client.name : (reminder.desc || 'موعد شخصي'))} • ${escHtml(formatTime12hAr(reminder.time))}</div>
                ${reminder.desc && client ? `<div class="text-[10px] text-zinc-500 truncate">${escHtml(reminder.desc)}</div>` : ''}
              </div>
            </div>
            ${client ? `<button type="button" onclick="openClientNoteFromReminder('${escAttr(client.id)}', '${escAttr(log.id)}')" class="text-[11px] font-bold text-red-600 shrink-0">فتح</button>` : ''}
          </div>`;
        }).join('')}
      </div>
    </details>` : '';

  const routeBackLbl = typeof getCurrentReturnBackLabel === 'function' && _navReturnStack.length ? getCurrentReturnBackLabel('الرئيسية') : 'الرئيسية';
  sec.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button type="button" onclick="goBackOrFallback(() => openTab('home'))" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(routeBackLbl)}
      </button>
      <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
        <i data-lucide="navigation" class="w-4 h-4 text-blue-600"></i>
        خط سير الزيارات
      </h2>
      <button type="button" onclick="openReminderModal({ mode: 'calendar', defaultDate: '${escAttr(targetDate)}' })"
        class="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
        <i data-lucide="plus" class="w-4 h-4"></i> زيارة
      </button>
    </div>

    <div class="grid grid-cols-2 gap-1.5 bg-zinc-200/70 dark:bg-zinc-800/80 p-1 rounded-2xl text-xs font-extrabold">
      <button type="button" onclick="setCalendarViewMode('calendar')" class="py-2 rounded-xl text-zinc-700 dark:text-zinc-300 flex items-center justify-center gap-1"><i data-lucide="calendar-days" class="w-3.5 h-3.5"></i> التقويم والمنبهات</button>
      <button type="button" onclick="setCalendarViewMode('route')" class="py-2 rounded-xl bg-white dark:bg-zinc-900 text-blue-600 dark:text-blue-400 shadow-sm flex items-center justify-center gap-1"><i data-lucide="car" class="w-3.5 h-3.5"></i> خط سير اليوم</button>
    </div>

    ${permBanner}

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-center justify-between gap-2">
        <button type="button" onclick="stepRouteDate(-1)" class="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:text-red-600"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
        <div class="text-center">
          <div class="text-xs font-extrabold font-display">${escHtml(formatDateFriendlyAr(targetDate))}</div>
          <div class="text-[10px] text-zinc-500">${targetDate === today ? 'خط سير اليوم' : escHtml(targetDate)} • ${orderedActive.length} محطة متبقية</div>
        </div>
        <button type="button" onclick="stepRouteDate(1)" class="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:text-red-600"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
      </div>
      <div class="flex flex-wrap items-center gap-1.5">
        ${targetDate !== today ? `<button type="button" onclick="jumpRouteToday()" class="px-2.5 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-bold">العودة لليوم</button>` : ''}
        <button type="button" onclick="toggleRouteSmartOrder()" class="px-2.5 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 ${_routeSmartOrder ? 'bg-blue-600 text-white border-blue-600' : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'}">
          ${_routeSmartOrder ? '<i data-lucide="check" class="w-3 h-3"></i> مرتب حسب الأقرب جغرافياً' : 'ترتيب حسب الأقرب جغرافياً'}
        </button>
        ${orderedActive.length >= 1 ? `
          <button type="button" onclick="openMultiStopDailyRouteMaps('${escAttr(targetDate)}')" class="flex-1 py-1.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-extrabold flex items-center justify-center gap-1 shadow-sm">
            <i data-lucide="map-pinned" class="w-3.5 h-3.5"></i> فتح المسار كله في Maps
          </button>` : ''}
      </div>
    </div>

    <div class="space-y-2.5">
      ${stopCardsHtml}
      ${doneHtml}
    </div>`;

  renderLucide(sec);
}

async function refreshNativeReminderPermStatus() {
  const native = getNativePlugin();
  if (!native || !native.getReminderPermissionStatus) return null;
  try {
    _nativePermCache = await native.getReminderPermissionStatus();
    return _nativePermCache;
  } catch (e) {
    handleAppError('calendar.refreshPerm', e, { silent: true });
    return null;
  }
}

async function ensureNativeReminderPermissionIfNeeded() {
  const native = getNativePlugin();
  if (!native || !native.requestNotificationPermission) return;
  try {
    const st = await native.getReminderPermissionStatus();
    _nativePermCache = st;
    if (!st.notificationsGranted) {
      await native.requestNotificationPermission();
      _nativePermCache = await native.getReminderPermissionStatus();
    }
  } catch (e) {
    handleAppError('calendar.ensurePerm', e, { silent: true });
  }
}

async function requestCalendarPermissionsUI() {
  const native = getNativePlugin();
  if (!native) return;
  try {
    if (native.requestNotificationPermission) {
      await native.requestNotificationPermission();
    }
    const st = await native.getReminderPermissionStatus();
    _nativePermCache = st;
    if (st && !st.exactAlarmsAllowed && native.openExactAlarmSettings) {
      await native.openExactAlarmSettings();
    }
    renderCalendarTab();
  } catch (e) {
    showToast('تأكد من صلاحيات الإشعارات والمنبهات من إعدادات الهاتف');
  }
}

async function renderCalendarTab() {
  const sec = document.getElementById('tab-calendar');
  if (!sec) return;
  if (!_calSelectedDate) _calSelectedDate = localDateStr();

  if (isNativeAndroid() && !_nativePermCache) {
    refreshNativeReminderPermStatus().then(st => {
      if (st && activeTab === 'calendar') renderCalendarTabBody(sec, st);
    });
  }
  renderCalendarTabBody(sec, _nativePermCache);
}

function renderCalendarTabBody(sec, permSt) {
  const today = localDateStr();
  const now = Date.now();
  const all = getAllReminders();

  const dayMap = new Map();
  let todayCount = 0;
  let selectedCount = 0;
  let upcomingCount = 0;
  let overdueCount = 0;
  let doneCount = 0;
  const filtered = [];

  for (let i = 0; i < all.length; i++) {
    const item = all[i];
    const r = item.reminder;
    if (r.date) {
      let entry = dayMap.get(r.date);
      if (!entry) {
        entry = { active: 0, overdue: 0, done: 0 };
        dayMap.set(r.date, entry);
      }
      if (r.done) entry.done++;
      else if (r.atMs <= now || r.date === today) entry.overdue++;
      else entry.active++;
    }
    if (r.date === _calSelectedDate) selectedCount++;
    if (r.done) {
      doneCount++;
    } else {
      if (r.date === today) todayCount++;
      if (r.atMs > now) upcomingCount++;
      else overdueCount++;
    }
    const matchesFilter =
      (_calFilter === 'today' && r.date === today && !r.done) ||
      (_calFilter === 'selected' && r.date === _calSelectedDate) ||
      (_calFilter === 'upcoming' && !r.done && r.atMs > now) ||
      (_calFilter === 'overdue' && !r.done && r.atMs <= now) ||
      (_calFilter === 'done' && !!r.done) ||
      (_calFilter === 'all');
    if (matchesFilter) filtered.push(item);
  }

  const firstDay = new Date(_calYear, _calMonth, 1);
  const daysInMonth = new Date(_calYear, _calMonth + 1, 0).getDate();
  const startOffset = (firstDay.getDay() + 1) % 7; // Saturday = 0

  let cellsHtml = '';
  for (let i = 0; i < startOffset; i++) {
    cellsHtml += `<div class="h-11 rounded-xl"></div>`;
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${_calYear}-${String(_calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const info = dayMap.get(ds);
    const isToday = ds === today;
    const isSelected = ds === _calSelectedDate && _calFilter === 'selected';
    const totalActive = info ? (info.overdue + info.active) : 0;

    let dotHtml = '';
    if (info) {
      if (info.overdue > 0) dotHtml = `<span class="w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-red-600'}"></span>`;
      else if (info.active > 0) dotHtml = `<span class="w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-amber-500'}"></span>`;
      else if (info.done > 0) dotHtml = `<span class="w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-emerald-500'}"></span>`;
    }

    cellsHtml += `
      <button type="button" onclick="selectCalendarDay('${ds}')"
        class="h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 text-xs font-extrabold transition relative border ${isSelected ? 'bg-red-600 text-white border-red-600 shadow-sm' : (isToday ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800' : 'bg-zinc-50/70 dark:bg-zinc-800/50 text-zinc-800 dark:text-zinc-200 border-transparent hover:border-zinc-300 dark:hover:border-zinc-600')}">
        <span>${d}</span>
        <span class="flex items-center gap-0.5 h-2">
          ${dotHtml}
          ${totalActive > 1 ? `<span class="text-[9px] leading-none ${isSelected ? 'text-white/90' : 'text-zinc-500'}">${totalActive}</span>` : ''}
        </span>
      </button>`;
  }

  filtered.sort((a, b) => {
    if (!!a.reminder.done !== !!b.reminder.done) return a.reminder.done ? 1 : -1;
    if (_calFilter === 'done') return (b.reminder.atMs || 0) - (a.reminder.atMs || 0);
    return (a.reminder.atMs || 0) - (b.reminder.atMs || 0);
  });
  const visibleItems = filtered.slice(0, _calLimit);
  const remItems = filtered.length - visibleItems.length;

  const permBanner = (permSt && (!permSt.notificationsGranted || !permSt.exactAlarmsAllowed)) ? `
    <div class="bg-amber-50 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-2xl p-3 text-xs space-y-2">
      <div class="font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
        <i data-lucide="bell-ring" class="w-4 h-4 text-amber-600 shrink-0"></i>
        <span>تفعيل رنين المنبهات عند إغلاق التطبيق</span>
      </div>
      <p class="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
        ${!permSt.notificationsGranted ? 'فعّل إذن الإشعارات ' : ''}${!permSt.exactAlarmsAllowed ? 'وإذن المنبهات الدقيقة ' : ''}ليرن المنبه في الوقت المحدد حتى لو التطبيق مغلق.
      </p>
      <button type="button" onclick="requestCalendarPermissionsUI()" class="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold">
        تفعيل الصلاحيات الآن
      </button>
    </div>` : '';

  if (_calViewMode === 'route') {
    return renderDailyVisitRouteView(sec, permBanner, all);
  }

  const filterBtn = (key, label, count) => {
    const act = _calFilter === key;
    return `<button type="button" onclick="setCalendarFilter('${key}')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${act ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${label} (${count})</button>`;
  };

  const agendaHtml = visibleItems.length ? visibleItems.map(({ client, log, reminder }) => {
    const isPersonal = !client;
    const isOverdue = !reminder.done && reminder.atMs <= now;
    const phoneNorm = client ? normalizeEgyptPhone(client.phone || '') : { tel: '', wa: '' };
    const cidStr = client ? client.id : '';
    const lidStr = log ? log.id : '';
    const editMode = isPersonal ? 'personal' : 'log';
    const noteBody = (log && log.text) || reminder.note || '';
    return `
      <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border ${reminder.done ? 'border-zinc-200 dark:border-zinc-800 opacity-75' : (isOverdue ? 'border-red-400 ring-1 ring-red-400/30' : 'border-zinc-200 dark:border-zinc-800')} shadow-sm space-y-2">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-start gap-2.5 min-w-0 flex-1">
            <button type="button" onclick="toggleReminderDone('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}')"
              class="mt-0.5 p-1 rounded-lg text-zinc-400 hover:text-emerald-600 shrink-0">
              <i data-lucide="${reminder.done ? 'check-circle' : 'circle'}" class="w-5 h-5 ${reminder.done ? 'text-emerald-600' : ''}"></i>
            </button>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="text-xs font-extrabold text-red-600 dark:text-red-400 inline-flex items-center gap-1"><i data-lucide="alarm-clock" class="w-3.5 h-3.5"></i> ${escHtml(formatTime12hAr(reminder.time))}</span>
                <span class="text-[11px] font-bold text-zinc-500">• ${escHtml(formatDateFriendlyAr(reminder.date))}</span>
                ${isPersonal ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-900">موعد شخصي / عام</span>' : ''}
                ${reminder.done
                  ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">مكتمل</span>'
                  : (isOverdue ? '<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">مستحق الآن</span>' : '')}
              </div>
              <div class="text-sm font-extrabold font-display text-zinc-900 dark:text-white mt-0.5 truncate">${escHtml(client ? client.name : (reminder.desc || 'موعد شخصي / عام'))}</div>
              ${reminder.desc && client ? `<div class="text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg mt-1 inline-block">${escHtml(reminder.desc)}</div>` : ''}
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="openReminderModal({ mode: '${editMode}', clientId: '${escAttr(cidStr)}', logId: '${escAttr(lidStr)}', reminderId: '${escAttr(reminder.id)}' })"
              class="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button type="button" onclick="deleteLogReminder('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}')"
              class="p-1.5 rounded-lg text-zinc-400 hover:text-red-600"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>

        ${noteBody ? `<div class="text-xs text-zinc-600 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/70 px-3 py-2 rounded-xl line-clamp-2 whitespace-pre-wrap">${escHtml(noteBody)}</div>` : ''}

        ${client ? `
          <div class="flex items-center justify-between gap-2 pt-1 flex-wrap">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-zinc-800 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="phone" class="w-3 h-3"></i> اتصال</a>` : ''}
              ${phoneNorm.wa ? `<button type="button" onclick="openCalendarClientWhatsApp('${escAttr(client.id)}')" class="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3 h-3"></i> واتساب بيزنس</button>` : ''}
              ${(client.mapsUrl || client.area) ? `<button type="button" onclick="openLocationTargetByClientId('${escAttr(client.id)}', 'chooser')" class="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 text-blue-700 dark:text-blue-300 text-[11px] font-bold flex items-center gap-1"><i data-lucide="map-pin" class="w-3 h-3"></i> الموقع</button>` : ''}
            </div>
            <button type="button" onclick="openClientNoteFromReminder('${escAttr(client.id)}', '${escAttr(log.id)}')"
              class="text-[11px] font-extrabold text-red-600 dark:text-red-400 hover:underline flex items-center gap-1">
              <span>فتح الملاحظة عند العميل</span>
              <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
            </button>
          </div>` : ''}
      </div>`;
  }).join('') : `
    <div class="text-center py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2">
      <div class="w-12 h-12 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center"><i data-lucide="calendar-days" class="w-6 h-6"></i></div>
      <div class="text-xs font-bold text-zinc-500">لا توجد منبهات في هذه القائمة</div>
      <button type="button" onclick="openReminderModal({ mode: 'calendar', defaultDate: '${escAttr(_calSelectedDate || today)}' })"
        class="bg-red-600 text-white px-4 py-2 rounded-xl text-xs font-bold">+ إضافة موعد في الكالندر</button>
    </div>`;

  const routeBackLbl = typeof getCurrentReturnBackLabel === 'function' && _navReturnStack.length ? getCurrentReturnBackLabel('الرئيسية') : 'الرئيسية';
  sec.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button type="button" onclick="goBackOrFallback(() => openTab('home'))" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(routeBackLbl)}
      </button>
      <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
        <i data-lucide="calendar-days" class="w-4 h-4 text-red-600"></i>
        التقويم والمنبهات
      </h2>
      <div class="flex items-center gap-1.5">
        <button type="button" onclick="openStrictFollowUpModal(true, 'settings')" title="إعدادات المتابعة الصارمة اليومية"
          class="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300">
          <i data-lucide="clipboard-check" class="w-4 h-4"></i>
        </button>
        <button type="button" onclick="openReminderModal({ mode: 'calendar', defaultDate: '${escAttr(_calSelectedDate || today)}' })"
          class="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 shadow-sm">
          <i data-lucide="plus" class="w-4 h-4"></i> موعد
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 gap-1.5 bg-zinc-200/70 dark:bg-zinc-800/80 p-1 rounded-2xl text-xs font-extrabold">
      <button type="button" onclick="setCalendarViewMode('calendar')" class="py-2 rounded-xl bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 shadow-sm flex items-center justify-center gap-1"><i data-lucide="calendar-days" class="w-3.5 h-3.5"></i> التقويم والمنبهات</button>
      <button type="button" onclick="setCalendarViewMode('route')" class="py-2 rounded-xl text-zinc-700 dark:text-zinc-300 flex items-center justify-center gap-1"><i data-lucide="car" class="w-3.5 h-3.5"></i> خط سير اليوم (${todayCount})</button>
    </div>

    ${permBanner}

    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1">
          <button type="button" onclick="stepCalendarMonth(-1)" class="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:text-red-600"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
          <button type="button" onclick="stepCalendarMonth(1)" class="p-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:text-red-600"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
        </div>
        <div class="text-sm font-extrabold font-display">${AR_MONTHS[_calMonth]} ${_calYear}</div>
        <button type="button" onclick="jumpCalendarToday()" class="px-2.5 py-1 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-bold hover:text-red-600">اليوم</button>
      </div>

      <div class="grid grid-cols-7 gap-1 text-center text-[10px] font-extrabold text-zinc-400">
        ${AR_WEEKDAYS_SAT_FIRST.map(w => `<div class="py-1">${w}</div>`).join('')}
      </div>

      <div class="grid grid-cols-7 gap-1">
        ${cellsHtml}
      </div>
    </div>

    <div class="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
      ${filterBtn('upcoming', 'القادمة', upcomingCount)}
      ${filterBtn('today', 'اليوم', todayCount)}
      ${filterBtn('selected', _calSelectedDate, selectedCount)}
      ${filterBtn('overdue', 'مستحقة', overdueCount)}
      ${filterBtn('all', 'الكل', all.length)}
      ${filterBtn('done', 'المكتملة', doneCount)}
    </div>

    ${selectedCount > 0 ? `
      <div class="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
        <span class="font-bold text-blue-800 dark:text-blue-200">زيارات يوم ${escHtml(formatDateFriendlyAr(_calSelectedDate))}: ${selectedCount}</span>
        <button type="button" onclick="openDailyRouteTab('${escAttr(_calSelectedDate)}')" class="px-2.5 py-1 rounded-xl bg-blue-600 text-white text-[11px] font-extrabold shrink-0 inline-flex items-center gap-1"><i data-lucide="car" class="w-3.5 h-3.5"></i> عرض خط السير</button>
      </div>` : ''}

    <div class="space-y-2.5">
      ${agendaHtml}
      ${remItems > 0 ? `<button type="button" onclick="loadMoreCalendarReminders()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-red-600">عرض المزيد (متبقي ${remItems})</button>` : ''}
    </div>`;

  renderLucide(sec);
}

function openClientNoteFromReminder(clientId, logId) {
  stopAlarmRingSound();
  closeAlarmRingOverlay();
  if (activeTab === 'calendar' && typeof pushNavReturnContext === 'function') {
    pushNavReturnContext(_calViewMode === 'route' ? 'رجوع لخط السير' : 'رجوع للتقويم');
  } else if (activeTab === 'home' && typeof pushNavReturnContext === 'function') {
    pushNavReturnContext('رجوع للرئيسية');
  }
  _highlightLogId = logId || null;
  activeClientId = clientId;
  _clientLogsLimit = 200;
  openTab('clients');
  setTimeout(() => {
    if (_highlightLogId) {
      const card = document.getElementById(`clientLog_${_highlightLogId}`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.add('ring-2', 'ring-red-500');
        setTimeout(() => card.classList.remove('ring-2', 'ring-red-500'), 3500);
      }
      _highlightLogId = null;
    }
  }, 120);
}

/* ==================== FOREGROUND MONITOR, SOUND & NATIVE SYNC ==================== */
function updateHeaderCalendarBadge(allCached) {
  const today = localDateStr();
  const now = Date.now();
  const all = allCached || getAllReminders();
  let urgentCount = 0;
  let activeTotal = 0;
  for (let i = 0; i < all.length; i++) {
    const r = all[i].reminder;
    if (!r.done) {
      activeTotal++;
      if (r.atMs <= now || r.date === today) urgentCount++;
    }
  }

  const badge = document.getElementById('headerCalCount');
  if (badge) {
    if (urgentCount > 0) {
      badge.textContent = urgentCount > 99 ? '99+' : String(urgentCount);
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }
  }

  const cliBadge = document.getElementById('clientsCalBadge');
  if (cliBadge) {
    cliBadge.textContent = activeTotal > 0 ? String(activeTotal) : '';
    cliBadge.classList.toggle('hidden', activeTotal === 0);
  }
}

function getAllScheduledReminders() {
  return getAllReminders();
}

function syncAllScheduledReminders() {
  const now = nowTrustedMs();
  const all = getAllReminders();
  updateHeaderCalendarBadge(all);

  let earliestUnfired = Infinity;
  const activeFuture = [];
  for (let i = 0; i < all.length; i++) {
    const item = all[i];
    const r = item.reminder;
    if (r.done) continue;
    if (!r.firedAt && r.atMs > 0 && r.atMs < earliestUnfired) {
      earliestUnfired = r.atMs;
    }
    if (r.atMs > now - 15000) activeFuture.push(item);
  }
  _earliestDueCheckMs = earliestUnfired;
  activeFuture.sort((a, b) => a.reminder.atMs - b.reminder.atMs);

  // Schedule tight local JS timeout for the very next reminder
  clearTimeout(_remNextTimeout);
  if (earliestUnfired < Infinity) {
    const delay = earliestUnfired - now;
    if (delay > 0 && delay <= 6 * 60 * 60 * 1000) {
      _remNextTimeout = setTimeout(() => checkDueReminders(), delay + 250);
    }
  }

  // Coalesce Android native AlarmManager sync calls
  const native = getNativePlugin();
  if (native && native.syncAlarms) {
    clearTimeout(_syncAlarmsTimer);
    _syncAlarmsTimer = setTimeout(() => {
      try {
        const payload = activeFuture.slice(0, 118).map(({ client, log, reminder }) => ({
          id: reminder.id,
          notifId: deterministicNotifId(reminder.id),
          atMs: reminder.atMs,
          title: client ? `تذكير: ${client.name}` : `تذكير شخصي: ${reminder.desc || 'موعد في الكالندر'}`,
          body: [reminder.desc, (log && log.text) || reminder.note].filter(Boolean).join(' — ') || (client ? 'لديك موعد متابعة مسجل مع العميل' : 'لديك موعد شخصي مسجل في الكالندر'),
          clientId: client ? client.id : '',
          logId: log ? log.id : ''
        }));
        if (typeof isStrictFollowUpEnabled === 'function' && isStrictFollowUpEnabled()) {
          const followPending = getPendingStrictFollowUpClients();
          if (followPending.length > 0) {
            const nextTrigger = getNextStrictFollowUpNoonMs();
            const strictTimeLabel = formatTime12hAr(getStrictFollowUpTimeStr());
            if (nextTrigger > now - 60000) {
              payload.push({
                id: 'strict_daily_followup',
                notifId: 771200,
                atMs: Math.max(now + 5000, nextTrigger),
                strictDailyFollowUp: true,
                title: `المتابعة الصارمة اليومية (${strictTimeLabel})`,
                body: `لديك ${followPending.length} عملاء قيد المتابعة بانتظار تسجيل الموقف اليومي`,
                clientId: followPending[0].id,
                logId: ''
              });
            }
          }
        }
        native.syncAlarms({ alarmsJson: JSON.stringify(payload) });
      } catch (e) {
        handleAppError('calendar.syncAlarms', e, { silent: true });
      }
    }, 60);
  }
}

function playSingleChimeNotes() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!_alarmAudioCtx) _alarmAudioCtx = new AC();
    if (_alarmAudioCtx.state === 'suspended') _alarmAudioCtx.resume();
    const ctx = _alarmAudioCtx;
    const notes = [587.33, 739.99, 880.0, 1174.66]; // D5 F#5 A5 D6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + idx * 0.14 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.14);
      osc.stop(ctx.currentTime + idx * 0.14 + 0.38);
    });
  } catch (e) {
    handleAppError('calendar.playChime', e, { silent: true });
  }
}

function playAlarmRingSound() {
  stopAlarmRingSound();
  const native = getNativePlugin();
  if (native && native.startAlarmRingtone) {
    try { native.startAlarmRingtone(); } catch (e) { handleAppError('calendar.startNativeRing', e, { silent: true }); }
  }
  playSingleChimeNotes();
  try { if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 400]); } catch (e) { handleAppError('calendar.vibrate1', e, { silent: true }); }
  _alarmChimeInterval = setInterval(() => {
    playSingleChimeNotes();
    try { if (navigator.vibrate) navigator.vibrate([250, 150, 250]); } catch (e) { handleAppError('calendar.vibrate2', e, { silent: true }); }
  }, 2400);
  _alarmAutoStopTimer = setTimeout(() => stopAlarmRingSound(), 20000);
}

function stopAlarmRingSound() {
  clearInterval(_alarmChimeInterval);
  _alarmChimeInterval = null;
  clearTimeout(_alarmAutoStopTimer);
  _alarmAutoStopTimer = null;
  const native = getNativePlugin();
  if (native && native.stopAlarmRingtone) {
    try { native.stopAlarmRingtone(); } catch (e) { handleAppError('calendar.stopNativeRing', e, { silent: true }); }
  }
}

let _alarmClockTicker = null;

function closeAlarmRingOverlay() {
  stopAlarmRingSound();
  clearInterval(_alarmClockTicker);
  _alarmClockTicker = null;
  const overlay = document.getElementById('alarmRingOverlay');
  if (overlay) overlay.classList.add('hidden');
  _activeRingItems = [];
}

function updateAlarmClockFace() {
  const clkEl = document.getElementById('alarmClockNow');
  if (!clkEl) return;
  const info = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(nowTrustedMs()) : null;
  clkEl.textContent = info && info.hhmm24 ? info.hhmm24 : localTimeStr();
}

function showInAppAlarmModal(dueItems) {
  if (!dueItems || !dueItems.length) return;
  _activeRingItems = dueItems;
  const overlay = document.getElementById('alarmRingOverlay');
  const body = document.getElementById('alarmRingBody');
  if (!overlay || !body) return;

  updateAlarmClockFace();
  clearInterval(_alarmClockTicker);
  _alarmClockTicker = setInterval(updateAlarmClockFace, 1000);

  body.innerHTML = dueItems.map(({ client, log, reminder }) => {
    const isPersonal = !client;
    const cidStr = client ? client.id : '';
    const lidStr = log ? log.id : '';
    const phoneNorm = client ? normalizeEgyptPhone(client.phone || '') : { tel: '', wa: '' };
    const noteBody = (log && log.text) || reminder.note || '';
    return `
    <div class="bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl p-3.5 space-y-2.5 text-xs text-white">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-sm font-extrabold font-display text-white">${escHtml(client ? client.name : (reminder.desc || 'موعد شخصي / عام'))}</div>
          <div class="text-[11px] font-bold text-red-300 mt-0.5 inline-flex items-center gap-1">
            <i data-lucide="alarm-clock" class="w-3.5 h-3.5"></i> ${escHtml(formatTime12hAr(reminder.time))} • ${escHtml(formatDateFriendlyAr(reminder.date))}
            ${isPersonal ? ' • موعد شخصي' : ''}
          </div>
        </div>
        ${client ? `
          <div class="flex items-center gap-1 shrink-0">
            ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" onclick="stopAlarmRingSound()" class="px-2 py-1 rounded-xl bg-zinc-900 text-white text-[11px] font-bold">اتصال</a>` : ''}
            ${phoneNorm.wa ? `<button type="button" onclick="stopAlarmRingSound(); openCalendarClientWhatsApp('${escAttr(client.id)}')" class="px-2 py-1 rounded-xl bg-emerald-600 text-white text-[11px] font-bold">واتساب</button>` : ''}
            ${(client.mapsUrl || client.area) ? `<button type="button" onclick="stopAlarmRingSound(); openLocationTargetByClientId('${escAttr(client.id)}', 'chooser')" class="px-2 py-1 rounded-xl bg-blue-600 text-white text-[11px] font-bold">الموقع</button>` : ''}
          </div>` : ''}
      </div>
      ${reminder.desc && client ? `<div class="bg-amber-500/20 border border-amber-400/30 text-amber-100 font-bold px-2.5 py-1.5 rounded-xl">${escHtml(reminder.desc)}</div>` : ''}
      ${noteBody ? `<div class="text-zinc-200 text-[11px] leading-relaxed whitespace-pre-wrap">${escHtml(noteBody)}</div>` : ''}
      <div class="grid ${client ? 'grid-cols-4' : 'grid-cols-3'} gap-1.5 pt-1">
        <button type="button" onclick="acknowledgeRingItem('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}')"
          class="py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] flex items-center justify-center gap-1"><i data-lucide="check" class="w-3.5 h-3.5"></i> تم</button>
        <button type="button" onclick="snoozeRingItem('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}', 10)"
          class="py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-[11px]">10د</button>
        <button type="button" onclick="snoozeRingItem('${escAttr(cidStr)}', '${escAttr(lidStr)}', '${escAttr(reminder.id)}', 60)"
          class="py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-extrabold text-[11px]">1س</button>
        ${client ? `
          <button type="button" onclick="openClientNoteFromReminder('${escAttr(client.id)}', '${escAttr(log.id)}')"
            class="py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white font-extrabold text-[11px]">الملف</button>` : ''}
      </div>
    </div>`;
  }).join('');

  overlay.classList.remove('hidden');
  renderLucide(overlay);
  playAlarmRingSound();
}

function acknowledgeRingItem(cid, lid, rid) {
  const ctx = findReminderContext(cid, lid, rid);
  if (ctx && ctx.reminder) {
    ctx.reminder.done = true;
    ctx.reminder.firedAt = Date.now();
    if (ctx.isPersonal || !ctx.client) {
      ctx.reminder.updatedAt = nowTrustedMs();
      saveData('calendarReminders');
    } else {
      ctx.client.updatedAt = nowTrustedMs();
      saveData('clients');
    }
    syncAllScheduledReminders();
  }
  _activeRingItems = _activeRingItems.filter(x => x.reminder.id !== rid);
  if (_activeRingItems.length) showInAppAlarmModal(_activeRingItems);
  else closeAlarmRingOverlay();
  refreshReminderViews(cid, null);
}

function snoozeRingItem(cid, lid, rid, minutes = 10) {
  const ctx = findReminderContext(cid, lid, rid);
  if (ctx && ctx.reminder) {
    const nextDt = new Date(Date.now() + minutes * 60 * 1000);
    ctx.reminder.date = localDateStr(nextDt);
    ctx.reminder.time = localTimeStr(nextDt);
    ctx.reminder.atMs = nextDt.getTime();
    ctx.reminder.firedAt = 0;
    ctx.reminder.done = false;
    if (ctx.isPersonal || !ctx.client) {
      ctx.reminder.updatedAt = nowTrustedMs();
      saveData('calendarReminders');
    } else {
      ctx.client.updatedAt = nowTrustedMs();
      saveData('clients');
    }
    syncAllScheduledReminders();
    showToast(`تم تأجيل المنبه ${minutes} دقائق`);
  }
  _activeRingItems = _activeRingItems.filter(x => x.reminder.id !== rid);
  if (_activeRingItems.length) showInAppAlarmModal(_activeRingItems);
  else closeAlarmRingOverlay();
  refreshReminderViews(cid, null);
}

function dismissAllActiveAlarms() {
  closeAlarmRingOverlay();
  updateHeaderCalendarBadge();
}

function checkDueReminders() {
  if (!appData) return;
  const now = Date.now();
  if (_earliestDueCheckMs > 0 && now < _earliestDueCheckMs) return;

  const dueList = [];
  let clientsChanged = false;
  let personalChanged = false;

  (appData.clients || []).forEach(c => {
    (c.logs || []).forEach(l => {
      (l.reminders || []).forEach(r => {
        if (!r || r.done || r.firedAt) return;
        const atMs = Number(r.atMs) || parseReminderTimestamp(r.date, r.time);
        if (atMs > 0 && atMs <= now) {
          r.firedAt = now;
          clientsChanged = true;
          dueList.push({ client: c, log: l, reminder: { ...r, atMs }, isPersonal: false });
        }
      });
    });
  });

  (appData.calendarReminders || []).forEach(r => {
    if (!r || r.done || r.firedAt) return;
    const atMs = Number(r.atMs) || parseReminderTimestamp(r.date, r.time);
    if (atMs > 0 && atMs <= now) {
      r.firedAt = now;
      personalChanged = true;
      dueList.push({ client: null, log: null, reminder: { ...r, atMs }, isPersonal: true });
    }
  });

  if (clientsChanged) saveData('clients');
  if (personalChanged) saveData('calendarReminders');
  if (clientsChanged || personalChanged) {
    syncAllScheduledReminders();
    if (activeTab === 'clients' && activeClientId) renderClientDetail(activeClientId);
    if (activeTab === 'calendar') renderCalendarTab();
  }
  if (dueList.length) {
    showInAppAlarmModal(dueList);
  }
}

function handleNativeAlarmTapPayload(res) {
  if (!res || !res.hasTap) return;
  if (res.strictDailyFollowUp || res.reminderId === 'strict_daily_followup') {
    openStrictFollowUpModal(true, 'list');
    return;
  }
  if (res.launchAlarmScreen && res.reminderId) {
    const ctx = findReminderContext(res.clientId || '', res.logId || '', res.reminderId);
    if (ctx && ctx.reminder) {
      showInAppAlarmModal([ctx]);
      return;
    }
  }
  if (res.clientId) {
    openClientNoteFromReminder(res.clientId, res.logId || '');
  } else if (res.reminderId && typeof openTab === 'function') {
    openTab('calendar');
  }
}

async function checkPendingNativeReminderTap() {
  const native = getNativePlugin();
  if (!native || !native.getPendingReminderTap) return;
  try {
    const res = await native.getPendingReminderTap();
    handleNativeAlarmTapPayload(res);
  } catch (e) {
    handleAppError('calendar.getPendingReminderTap', e, { silent: true });
  }
}

function startReminderMonitor() {
  // Unlock Web Audio silently on first user interaction
  const unlock = () => {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !_alarmAudioCtx) {
        _alarmAudioCtx = new AC();
        if (_alarmAudioCtx.state === 'suspended') _alarmAudioCtx.resume();
      }
    } catch (e) {
      handleAppError('calendar.unlockAudio', e, { silent: true });
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  const native = getNativePlugin();
  if (native && native.addListener) {
    try {
      native.addListener('reminderTapped', (info) => {
        handleNativeAlarmTapPayload({ ...info, hasTap: true });
      });
    } catch (e) {
      handleAppError('calendar.addListener', e, { silent: true });
    }
  }

  syncStrictFollowUpToggleUi();
  syncAllScheduledReminders();
  checkDueReminders();
  checkPendingNativeReminderTap();
  checkStrictDailyFollowUp(false);

  clearInterval(_remCheckInterval);
  _remCheckInterval = setInterval(() => {
    checkDueReminders();
    checkStrictDailyFollowUp(false);
  }, 15000);
}

/* ==================== STRICT DAILY CONFIGURABLE FOLLOW-UP SYSTEM ==================== */
const STRICT_FOLLOWUP_ENABLED_KEY = 'elfarouk_strict_followup';
const STRICT_FOLLOWUP_TIME_KEY = 'elfarouk_strict_followup_time';
const STRICT_FOLLOWUP_SNOOZE_KEY = 'elfarouk_strict_snooze_until';
const STRICT_FOLLOWUP_DONE_KEY = 'elfarouk_strict_done_date';
let _strictModalView = 'list'; // 'list' | 'settings'

function normalizeStrictTimeStr(raw) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(raw || '').trim());
  if (!m) return '12:00';
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function getStrictFollowUpTimeStr() {
  try {
    return normalizeStrictTimeStr(localStorage.getItem(STRICT_FOLLOWUP_TIME_KEY) || '12:00');
  } catch (e) {
    return '12:00';
  }
}

function setStrictFollowUpTimeStr(hhmm) {
  const clean = normalizeStrictTimeStr(hhmm);
  try {
    localStorage.setItem(STRICT_FOLLOWUP_TIME_KEY, clean);
    localStorage.removeItem(STRICT_FOLLOWUP_SNOOZE_KEY);
    // Allow re-trigger today if newly chosen time is still upcoming today
    const [h, m] = clean.split(':').map(n => parseInt(n, 10));
    const now = new Date();
    const targetToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0, 0).getTime();
    if (targetToday > now.getTime()) {
      localStorage.removeItem(STRICT_FOLLOWUP_DONE_KEY);
    }
  } catch (e) {
    handleAppError('calendar.setStrictTime', e, { silent: true });
  }
  syncStrictFollowUpToggleUi();
  syncAllScheduledReminders();
  if (typeof activeTab !== 'undefined' && activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
  showToast(`تم ضبط وقت المتابعة الصارمة يومياً الساعة ${formatTime12hAr(clean)}`);
}

function saveStrictFollowUpTimeFromUi(presetTime = '') {
  const inp = document.getElementById('strictFollowUpTimeInput');
  const raw = presetTime || (inp ? inp.value : '');
  if (!raw) return showToast('اختر الوقت أولاً');
  if (inp && presetTime) inp.value = normalizeStrictTimeStr(presetTime);
  setStrictFollowUpTimeStr(raw);
  const overlay = document.getElementById('strictFollowUpOverlay');
  if (overlay && !overlay.classList.contains('hidden')) {
    openStrictFollowUpModal(true, 'settings');
  }
}

function isStrictFollowUpEnabled() {
  try {
    const val = localStorage.getItem(STRICT_FOLLOWUP_ENABLED_KEY);
    return val !== 'false' && val !== '0';
  } catch (e) {
    return true;
  }
}

function setStrictFollowUpEnabled(val) {
  const flag = !!val;
  try { localStorage.setItem(STRICT_FOLLOWUP_ENABLED_KEY, flag ? 'true' : 'false'); } catch (e) { handleAppError('calendar.setStrictFlag', e, { silent: true }); }
  syncStrictFollowUpToggleUi();
  syncAllScheduledReminders();
  if (typeof activeTab !== 'undefined' && activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
}

function toggleStrictFollowUpSetting() {
  const next = !isStrictFollowUpEnabled();
  setStrictFollowUpEnabled(next);
  const tLbl = formatTime12hAr(getStrictFollowUpTimeStr());
  showToast(next ? `تم تفعيل المتابعة الصارمة يومياً (${tLbl})` : 'تم إيقاف التنبيه التلقائي للمتابعة الصارمة');
  const overlay = document.getElementById('strictFollowUpOverlay');
  if (overlay && !overlay.classList.contains('hidden') && _strictModalView === 'settings') {
    openStrictFollowUpModal(true, 'settings');
  }
}

function syncStrictFollowUpToggleUi() {
  const on = isStrictFollowUpEnabled();
  const timeStr = getStrictFollowUpTimeStr();
  const timeFriendly = formatTime12hAr(timeStr);

  const btn = document.getElementById('strictFollowUpToggleBtn');
  if (btn) {
    btn.textContent = on ? 'مفعل' : 'معطل';
    btn.className = on
      ? 'px-2.5 py-1.5 rounded-lg bg-red-600 text-white text-[11px] font-bold'
      : 'px-2.5 py-1.5 rounded-lg bg-zinc-300 dark:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-[11px] font-bold';
  }
  const timeLblEl = document.getElementById('strictFollowUpTimeLabel');
  if (timeLblEl) {
    timeLblEl.textContent = `(${timeFriendly})`;
  }
  const hdrTimeEl = document.getElementById('strictModalTimeHeader');
  if (hdrTimeEl) {
    hdrTimeEl.textContent = on ? `المتابعة الصارمة اليومية (${timeFriendly})` : 'المتابعة الصارمة اليومية (متوقفة)';
  }
}

function getNextStrictFollowUpNoonMs() {
  const now = new Date();
  const [h, m] = getStrictFollowUpTimeStr().split(':').map(n => parseInt(n, 10));
  const trigger = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h || 12, m || 0, 0, 0);
  if (now.getTime() >= trigger.getTime()) {
    trigger.setDate(trigger.getDate() + 1);
  }
  return trigger.getTime();
}

function getStrictCheckedTodaySet() {
  const day = localDateStr();
  try {
    const raw = JSON.parse(localStorage.getItem(`elfarouk_strict_checked_${day}`) || '[]');
    return new Set(Array.isArray(raw) ? raw : []);
  } catch (e) {
    return new Set();
  }
}

function markStrictClientCheckedToday(cid) {
  const day = localDateStr();
  const s = getStrictCheckedTodaySet();
  s.add(String(cid));
  try {
    localStorage.setItem(`elfarouk_strict_checked_${day}`, JSON.stringify(Array.from(s)));
  } catch (e) {
    handleAppError('calendar.markStrictChecked', e, { silent: true });
  }
}

function getPendingStrictFollowUpClients() {
  const checked = getStrictCheckedTodaySet();
  return (appData.clients || [])
    .filter(c => c && c.statusId === 'st_follow' && !checked.has(String(c.id)))
    .sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0));
}

function checkStrictDailyFollowUp(force = false) {
  if (!appData || !Array.isArray(appData.clients)) return;
  if (!force && !isStrictFollowUpEnabled()) return;
  const overlay = document.getElementById('strictFollowUpOverlay');
  if (!force && overlay && !overlay.classList.contains('hidden')) return;

  const now = new Date();
  const today = localDateStr(now);
  if (!force) {
    const [cfgH, cfgM] = getStrictFollowUpTimeStr().split(':').map(n => parseInt(n, 10));
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const cfgMin = (cfgH || 12) * 60 + (cfgM || 0);
    if (nowMin < cfgMin) return;
    try {
      if (localStorage.getItem(STRICT_FOLLOWUP_DONE_KEY) === today) return;
      const snoozeUntil = Number(localStorage.getItem(STRICT_FOLLOWUP_SNOOZE_KEY) || 0);
      if (snoozeUntil > nowTrustedMs()) return;
    } catch (e) {
      handleAppError('calendar.checkStrictState', e, { silent: true });
    }
  }
  const pending = getPendingStrictFollowUpClients();
  if (pending.length > 0) {
    openStrictFollowUpModal(force, 'list');
  }
}

function renderStrictFollowUpSettingsBodyHtml() {
  const on = isStrictFollowUpEnabled();
  const timeStr = getStrictFollowUpTimeStr();
  const timeFriendly = formatTime12hAr(timeStr);
  const pendingCount = getPendingStrictFollowUpClients().length;
  const presets = [
    ['10:00', '10:00 ص'],
    ['12:00', '12:00 ظ'],
    ['15:00', '3:00 م'],
    ['18:00', '6:00 م'],
    ['21:00', '9:00 م']
  ];

  return `
    <div class="space-y-3 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 flex items-center justify-between gap-2">
        <div>
          <div class="font-extrabold text-zinc-900 dark:text-white">تفعيل التنبيه اليومي التلقائي</div>
          <div class="text-[11px] text-zinc-500 mt-0.5">${on ? `نشط — يذكّرك يومياً الساعة ${escHtml(timeFriendly)}` : 'متوقف حالياً (لن يفتح تلقائياً)'}</div>
        </div>
        <button type="button" onclick="toggleStrictFollowUpSetting()"
          class="px-3.5 py-2 rounded-xl font-extrabold text-xs ${on ? 'bg-red-600 text-white' : 'bg-zinc-300 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200'}">
          ${on ? 'مفعل' : 'معطل'}
        </button>
      </div>

      <div class="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <label class="font-extrabold text-zinc-800 dark:text-zinc-100 flex items-center gap-1.5">
            <i data-lucide="alarm-clock" class="w-4 h-4 text-red-600"></i>
            <span>ساعة التنبيه اليومية:</span>
          </label>
          <span class="text-xs font-extrabold text-red-600 dark:text-red-400">${escHtml(timeFriendly)}</span>
        </div>
        <div class="flex items-center gap-2">
          <input id="strictFollowUpTimeInput" type="time" value="${escAttr(timeStr)}"
            class="flex-1 p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold text-center" />
          <button type="button" onclick="saveStrictFollowUpTimeFromUi()"
            class="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold shrink-0">حفظ الوقت</button>
        </div>
        <div class="flex items-center gap-1.5 flex-wrap pt-0.5">
          ${presets.map(([val, lbl]) => `
            <button type="button" onclick="saveStrictFollowUpTimeFromUi('${val}')"
              class="px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${timeStr === val ? 'bg-red-600 text-white border-red-600' : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:border-red-400'}">${lbl}</button>
          `).join('')}
        </div>
      </div>

      <div class="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-2xl p-3 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed space-y-1.5">
        <div class="font-extrabold flex items-center gap-1.5"><i data-lucide="info" class="w-4 h-4 text-amber-600 shrink-0"></i> آلية عمل المتابعة الصارمة:</div>
        <p>عند الوصول للوقت المحدد يومياً، يصدر التطبيق تنبيهاً صوتياً ويعرض عملاء حالة «متابعة» (${pendingCount} عميل متبقٍ اليوم) لتوثيق مكالمتك أو نقل أي عميل غير جاد.</p>
      </div>

      <div class="flex items-center gap-2">
        <button type="button" onclick="openStrictFollowUpModal(true, 'list')"
          class="flex-1 py-2.5 px-3 rounded-xl bg-zinc-900 dark:bg-red-600 text-white font-extrabold text-xs">
          مراجعة قائمة المتابعة (${pendingCount})
        </button>
        <button type="button" onclick="closeStrictFollowUpModal()"
          class="py-2.5 px-4 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold text-xs">إغلاق</button>
      </div>
    </div>`;
}

function openStrictFollowUpModal(force = false, viewMode = 'list') {
  const overlay = document.getElementById('strictFollowUpOverlay');
  const body = document.getElementById('strictFollowUpBody');
  if (!overlay || !body) return;
  _strictModalView = viewMode === 'settings' ? 'settings' : 'list';

  syncStrictFollowUpToggleUi();
  const tabListBtn = document.getElementById('strictTabListBtn');
  const tabSetBtn = document.getElementById('strictTabSettingsBtn');
  if (tabListBtn && tabSetBtn) {
    tabListBtn.className = _strictModalView === 'list'
      ? 'flex-1 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 font-extrabold text-[11px] shadow-sm'
      : 'flex-1 py-1.5 rounded-xl text-zinc-600 dark:text-zinc-300 font-bold text-[11px]';
    tabSetBtn.className = _strictModalView === 'settings'
      ? 'flex-1 py-1.5 rounded-xl bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 font-extrabold text-[11px] shadow-sm'
      : 'flex-1 py-1.5 rounded-xl text-zinc-600 dark:text-zinc-300 font-bold text-[11px]';
  }

  if (_strictModalView === 'settings') {
    body.innerHTML = renderStrictFollowUpSettingsBodyHtml();
    overlay.classList.remove('hidden');
    renderLucide(overlay);
    return;
  }

  const pending = getPendingStrictFollowUpClients();

  if (!pending.length) {
    if (force) {
      body.innerHTML = `
        <div class="text-center py-6 space-y-2.5 text-xs">
          <div class="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 mx-auto flex items-center justify-center">
            <i data-lucide="check-circle-2" class="w-6 h-6"></i>
          </div>
          <div class="font-extrabold text-sm">أحسنت! تمت متابعة جميع عملاء «متابعة» لليوم.</div>
          <div class="flex items-center justify-center gap-2 pt-1">
            <button type="button" onclick="openStrictFollowUpModal(true, 'settings')" class="px-4 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold">ضبط الوقت</button>
            <button type="button" onclick="closeStrictFollowUpModal()" class="px-4 py-2 rounded-xl bg-zinc-900 dark:bg-red-600 text-white font-bold">إغلاق</button>
          </div>
        </div>`;
      overlay.classList.remove('hidden');
      renderLucide(overlay);
    } else {
      try { localStorage.setItem(STRICT_FOLLOWUP_DONE_KEY, localDateStr()); } catch (e) { handleAppError('calendar.setStrictDone', e, { silent: true }); }
      closeStrictFollowUpModal();
    }
    return;
  }

  body.innerHTML = pending.map(c => {
    const phoneNorm = typeof normalizeEgyptPhone === 'function' ? normalizeEgyptPhone(c.phone || '') : { tel: c.phone || '', wa: c.phone || '' };
    const lastLog = (c.logs && c.logs.length) ? c.logs[c.logs.length - 1] : null;
    const lastHm = lastLog && typeof formatUtcOrMsToLocalHm === 'function'
      ? formatUtcOrMsToLocalHm(lastLog.createdAtUtc || lastLog.createdAt || lastLog.date)
      : { displayHm: '' };
    return `
      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 space-y-2 text-xs">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <button type="button" onclick="closeStrictFollowUpModal(); openClientById('${escAttr(c.id)}')" class="text-sm font-extrabold text-right hover:text-red-600 truncate block max-w-full">${escHtml(c.name)}</button>
            <div class="text-[11px] text-zinc-500">${escHtml(c.phone || 'بدون رقم')} • ${escHtml(c.area || 'غير محدد')}</div>
            ${lastHm.displayHm ? `<div class="text-[10px] text-zinc-400 mt-0.5" dir="ltr">آخر تحديث: ${escHtml(lastHm.displayHm)}</div>` : ''}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${phoneNorm.tel ? `<a href="tel:${escAttr(phoneNorm.tel)}" class="p-1.5 rounded-lg bg-zinc-900 text-white"><i data-lucide="phone" class="w-3.5 h-3.5"></i></a>` : ''}
            ${phoneNorm.wa ? `<button type="button" onclick="openWhatsAppBusiness('${escAttr(c.phone || '')}', '')" class="p-1.5 rounded-lg bg-emerald-600 text-white"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i></button>` : ''}
          </div>
        </div>
        ${lastLog && lastLog.text ? `<div class="text-[11px] bg-white dark:bg-zinc-900 p-2 rounded-xl border border-zinc-200 dark:border-zinc-800 line-clamp-2 text-zinc-600 dark:text-zinc-300">${escHtml(lastLog.text)}</div>` : ''}
        <textarea id="strictNote_${escAttr(c.id)}" rows="2" placeholder="اكتب ما تم اليوم مع العميل (تواصل، عرض جديد، موعد)..." class="w-full p-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl"></textarea>
        <div class="flex items-center gap-1.5">
          <button type="button" onclick="saveStrictFollowUpNoteForClient('${escAttr(c.id)}')" class="flex-1 py-2 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-1">
            <i data-lucide="check" class="w-3.5 h-3.5"></i> تسجيل المتابعة الآن
          </button>
          <button type="button" onclick="closeStrictFollowUpModal(); openFailureReasonModal('${escAttr(c.id)}', 'st_fail', '')" class="py-2 px-2.5 rounded-xl bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-100 font-bold text-[11px]">
            فشل تعاقد
          </button>
        </div>
      </div>`;
  }).join('');

  overlay.classList.remove('hidden');
  renderLucide(overlay);
}

function closeStrictFollowUpModal() {
  const overlay = document.getElementById('strictFollowUpOverlay');
  if (overlay) overlay.classList.add('hidden');
}

function saveStrictFollowUpNoteForClient(cid) {
  const note = trimOf(`strictNote_${cid}`);
  if (!note) {
    showToast('اكتب ملاحظة توضح موقف العميل اليوم أولاً');
    return;
  }
  if (typeof appendClientLogEntry === 'function') {
    appendClientLogEntry(cid, { type: 'follow', text: `متابعة يومية:\n${note}` }, '', true);
  }
  markStrictClientCheckedToday(cid);
  const remaining = getPendingStrictFollowUpClients();
  if (!remaining.length) {
    try { localStorage.setItem(STRICT_FOLLOWUP_DONE_KEY, localDateStr()); } catch (e) { handleAppError('calendar.setStrictDoneSave', e, { silent: true }); }
    closeStrictFollowUpModal();
    if (typeof activeTab !== 'undefined' && activeTab === 'home' && typeof renderHomeTab === 'function') renderHomeTab();
    showToast('تم استكمال جميع متابعات اليوم بنجاح');
  } else {
    openStrictFollowUpModal(true, 'list');
    showToast('تم حفظ المتابعة — باقي ' + remaining.length);
  }
}

function snoozeStrictFollowUpOneHour() {
  try {
    localStorage.setItem(STRICT_FOLLOWUP_SNOOZE_KEY, String(nowTrustedMs() + 60 * 60 * 1000));
  } catch (e) {
    handleAppError('calendar.snoozeStrict', e, { silent: true });
  }
  closeStrictFollowUpModal();
  showToast('تم تأجيل المتابعة الصارمة لمدة ساعة واحدة');
}
