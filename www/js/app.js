// Elfarouk Egypt — App Bootstrap & Shared UI Helpers
function initTheme() {
  let dark = false;
  try { dark = localStorage.getItem(THEME_KEY) === 'dark'; } catch (e) {}
  document.documentElement.classList.toggle('dark', dark);
  updateThemeIcon(dark);
}

function toggleTheme() {
  const isDark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light'); } catch (e) {}
  updateThemeIcon(isDark);
}

function updateThemeIcon(isDark) {
  const icon = document.getElementById('themeIcon');
  if (icon) {
    icon.setAttribute('data-lucide', isDark ? 'sun' : 'moon');
    renderLucide(icon.parentElement);
  }
}

let _toastShownAt = 0;
let _toastHideTimer = null;
let _toastFadeTimer = null;

function hideToast(immediate = false) {
  const t = document.getElementById('toast');
  if (!t || t.classList.contains('hidden')) return;
  clearTimeout(_toastHideTimer);
  clearTimeout(_toastFadeTimer);
  if (immediate) {
    t.classList.add('hidden', 'opacity-0', 'translate-y-2');
    t.classList.remove('opacity-100', 'translate-y-0');
    return;
  }
  t.classList.remove('opacity-100', 'translate-y-0');
  t.classList.add('opacity-0', 'translate-y-2');
  _toastFadeTimer = setTimeout(() => {
    t.classList.add('hidden');
  }, 190);
}

function showToast(msg, durationMs = 1300) {
  const t = document.getElementById('toast');
  if (!t) return;
  clearTimeout(_toastHideTimer);
  clearTimeout(_toastFadeTimer);
  t.textContent = msg;
  _toastShownAt = Date.now();
  t.classList.remove('hidden', 'opacity-100', 'translate-y-0');
  t.classList.add('opacity-0', 'translate-y-2');
  void t.offsetWidth;
  t.classList.remove('opacity-0', 'translate-y-2');
  t.classList.add('opacity-100', 'translate-y-0');
  _toastHideTimer = setTimeout(() => hideToast(false), durationMs);
}

/* ==================== DEVELOPER SIGNATURE & FLOATING MUSIC SPEED-DIAL ==================== */
const DEVELOPER_LINKEDIN_URL = 'https://www.linkedin.com/in/abd-al-rahman-al-ajamy-813bb7204/';
const MUSIC_LINKS_KEY = 'elfarouk_music_links';
let _musicFabOpen = false;

async function openExternalBrowserUrl(rawUrl, chooserTitle = 'فتح الرابط') {
  const safe = typeof safeExternalUrl === 'function' ? safeExternalUrl(rawUrl) : rawUrl;
  if (!safe) return showToast('رابط غير صالح');
  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  if (native && native.openLocationUrl) {
    try {
      await native.openLocationUrl({ url: safe, chooserTitle });
      return;
    } catch (e) {}
  }
  window.open(safe, '_blank', 'noopener,noreferrer');
}

function openDeveloperLinkedIn() {
  openExternalBrowserUrl(DEVELOPER_LINKEDIN_URL, 'فتح حساب المطور على LinkedIn');
}

function getSavedMusicLinks() {
  try {
    const raw = localStorage.getItem(MUSIC_LINKS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter(x => x && x.url) : [];
  } catch (e) {
    return [];
  }
}

function setSavedMusicLinks(list) {
  try {
    localStorage.setItem(MUSIC_LINKS_KEY, JSON.stringify(list || []));
  } catch (e) {}
  if (typeof writeExternalMetaMarker === 'function') {
    writeExternalMetaMarker().catch(() => {});
  }
}

function normalizeMusicUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:\/\//i.test(u)) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const parsed = new URL(u);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.')) return '';
    return parsed.href;
  } catch (e) {
    return '';
  }
}

function closeMusicFabMenu() {
  _musicFabOpen = false;
  const menu = document.getElementById('musicFabMenu');
  const btn = document.getElementById('musicFabBtn');
  if (menu) {
    menu.classList.add('hidden');
    menu.classList.remove('flex');
  }
  if (btn) btn.classList.remove('rotate-12', 'ring-4', 'ring-red-500/30');
}

function renderMusicFabMenu() {
  const menu = document.getElementById('musicFabMenu');
  if (!menu) return;
  const links = getSavedMusicLinks();
  const itemsHtml = links.map((item, idx) => `
    <button type="button" onclick="event.stopPropagation(); openMusicLinkByIdx(${idx})" title="${escAttr(item.url)}"
      class="w-11 h-11 rounded-full bg-white dark:bg-zinc-900 border-2 border-red-500/80 shadow-lg flex items-center justify-center text-xl hover:scale-110 active:scale-95 transition animate-fade-up">
      ${escHtml(item.emoji || '🎧')}
    </button>
  `).join('');

  const addBtnHtml = `
    <button type="button" onclick="event.stopPropagation(); closeMusicFabMenu(); openAddMusicLinkModal()" title="إضافة رابط موسيقى جديد"
      class="w-11 h-11 rounded-full bg-zinc-900 dark:bg-zinc-800 hover:bg-zinc-800 text-white border border-white/25 shadow-lg flex items-center justify-center text-lg font-black hover:scale-110 active:scale-95 transition animate-fade-up">
      +
    </button>`;

  menu.innerHTML = itemsHtml + addBtnHtml;
}

function toggleMusicFabMenu() {
  const menu = document.getElementById('musicFabMenu');
  const btn = document.getElementById('musicFabBtn');
  if (!menu) return;
  _musicFabOpen = !_musicFabOpen;
  if (_musicFabOpen) {
    renderMusicFabMenu();
    menu.classList.remove('hidden');
    menu.classList.add('flex');
    if (btn) btn.classList.add('rotate-12', 'ring-4', 'ring-red-500/30');
  } else {
    closeMusicFabMenu();
  }
}

function openMusicLinkByIdx(idx) {
  const links = getSavedMusicLinks();
  const item = links[idx];
  closeMusicFabMenu();
  if (!item || !item.url) return;
  openExternalBrowserUrl(item.url, 'تشغيل الرابط عبر');
}

function setMusicEmojiPreset(emoji) {
  const inp = document.getElementById('musicEmojiInput');
  if (inp) inp.value = emoji;
}

function openAddMusicLinkModal() {
  const links = getSavedMusicLinks();
  const presets = ['🎧', '🎵', '🎶', '📻', '🎷', '🚗', '🔥', '☪️'];
  const savedRows = links.length ? `
    <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-1.5">
      <div class="text-[11px] font-bold text-zinc-500">الروابط المحفوظة (${links.length}):</div>
      <div class="space-y-1.5 max-h-36 overflow-y-auto">
        ${links.map((x, idx) => `
          <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
            <button type="button" onclick="openMusicLinkByIdx(${idx})" class="flex items-center gap-2 min-w-0 flex-1 text-right">
              <span class="text-lg shrink-0">${escHtml(x.emoji || '🎧')}</span>
              <span class="text-[11px] font-bold truncate text-zinc-700 dark:text-zinc-200" dir="ltr">${escHtml(x.url)}</span>
            </button>
            <button type="button" onclick="deleteMusicLinkByIdx(${idx})" class="p-1 text-zinc-400 hover:text-red-600 shrink-0"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          </div>
        `).join('')}
      </div>
    </div>` : '';

  openModal('إضافة رابط موسيقى / استماع سريع', `
    <div class="space-y-3 text-xs">
      <p class="text-[11px] text-zinc-500 leading-relaxed">أضف رابط Spotify أو YouTube Music أو SoundCloud مع إيموجي مميز ليفتح مباشرة بضغطة واحدة من زر الموسيقى العائم.</p>
      <div class="grid grid-cols-4 gap-2">
        <div>
          <label class="block text-[10px] font-bold text-zinc-500 mb-1">الإيموجي</label>
          <input id="musicEmojiInput" value="🎧" class="w-full p-2.5 text-center text-lg bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        </div>
        <div class="col-span-3">
          <div class="flex items-center justify-between mb-1">
            <label class="text-[10px] font-bold text-zinc-500">الرابط *</label>
            <button type="button" onclick="pasteLocationUrlInto('musicUrlInput')" class="text-[10px] font-bold text-blue-600 hover:underline">لصق من الحافظة</button>
          </div>
          <input id="musicUrlInput" type="url" dir="ltr" placeholder="https://open.spotify.com/..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl text-left" />
        </div>
      </div>
      <div class="flex items-center gap-1.5 flex-wrap">
        ${presets.map(em => `<button type="button" onclick="setMusicEmojiPreset('${em}')" class="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-red-50 border border-zinc-200 dark:border-zinc-700 text-base flex items-center justify-center">${em}</button>`).join('')}
      </div>
      <button type="button" onclick="saveNewMusicLink()" class="w-full bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">حفظ الرابط</button>
      ${savedRows}
    </div>`);
}

function saveNewMusicLink() {
  const emoji = (document.getElementById('musicEmojiInput')?.value || '').trim() || '🎧';
  const rawUrl = document.getElementById('musicUrlInput')?.value || '';
  const url = normalizeMusicUrl(rawUrl);
  if (!url) return showToast('أدخل رابطاً صحيحاً يبدأ بـ https://');
  const links = getSavedMusicLinks();
  links.push({ id: uid('mus'), emoji, url });
  setSavedMusicLinks(links);
  closeModal();
  renderMusicFabMenu();
  showToast('تمت إضافة رابط الموسيقى');
}

function deleteMusicLinkByIdx(idx) {
  const links = getSavedMusicLinks();
  if (idx < 0 || idx >= links.length) return;
  links.splice(idx, 1);
  setSavedMusicLinks(links);
  openAddMusicLinkModal();
  renderMusicFabMenu();
  showToast('تم حذف الرابط');
}

function hideAppSplashOverlay() {
  const sp = document.getElementById('appSplashOverlay');
  if (!sp || sp.dataset.closing) return;
  sp.dataset.closing = '1';
  sp.classList.add('opacity-0', 'pointer-events-none');
  setTimeout(() => {
    sp.classList.add('hidden');
  }, 320);
}

function closeModal() {
  if (typeof stopWebCameraStream === 'function') stopWebCameraStream();
  const m = document.getElementById('modal');
  if (m) m.classList.add('hidden');
}

function openTab(tab, resetToRoot = false) {
  closeMusicFabMenu();
  if (typeof stopActiveVoiceRecorderIfAny === 'function' && tab !== 'clients') {
    stopActiveVoiceRecorderIfAny(true);
  }
  activeTab = tab;
  ['home', 'products', 'materials', 'calculator', 'clients', 'portfolio', 'calendar', 'backup'].forEach(id => {
    const sec = document.getElementById('tab-' + id);
    if (sec) sec.classList.toggle('hidden', id !== tab);
    const nav = document.getElementById('nav-' + id);
    if (nav) {
      nav.classList.toggle('nav-active', id === tab);
      nav.classList.toggle('text-zinc-500', id !== tab);
      nav.classList.toggle('dark:text-zinc-400', id !== tab);
    }
  });
  const homeBtn = document.getElementById('headerHomeBtn');
  if (homeBtn) {
    homeBtn.classList.toggle('bg-red-50/70', tab === 'home');
    homeBtn.classList.toggle('dark:bg-red-950/30', tab === 'home');
    homeBtn.classList.toggle('ring-1', tab === 'home');
    homeBtn.classList.toggle('ring-red-500/30', tab === 'home');
  }
  const calBtn = document.getElementById('headerCalBadge');
  if (calBtn) {
    calBtn.classList.toggle('border-red-500', tab === 'calendar');
    calBtn.classList.toggle('bg-red-50', tab === 'calendar');
    calBtn.classList.toggle('text-red-600', tab === 'calendar');
    calBtn.classList.toggle('dark:bg-red-950/60', tab === 'calendar');
    calBtn.classList.toggle('dark:text-red-400', tab === 'calendar');
  }
  if (tab === 'home' && typeof renderHomeTab === 'function') { renderHomeTab(); }
  if (tab === 'products') { closeProductPage(); renderProductsGrid(); }
  if (tab === 'materials') { closeMaterialPage(); renderMaterials(); }
  if (tab === 'calculator') { closePricingPage(); renderPricingGrid(); }
  if (tab === 'clients') {
    if (resetToRoot) activeClientId = null;
    renderClients();
  }
  if (tab === 'portfolio') { closePortfolioPage(); renderPortfolio(); }
  if (tab === 'calendar' && typeof renderCalendarTab === 'function') { renderCalendarTab(); }
  if (tab === 'backup') {
    updateStorageStatusUI();
    renderLucide(byId('tab-backup'));
  }
  if (typeof updateHeaderCalendarBadge === 'function') updateHeaderCalendarBadge();
  syncAllSearchClearButtons();
}

function syncSearchClearBtnForInput(inputEl) {
  if (!inputEl || !inputEl.id) return;
  const btn = document.querySelector(`[data-clear-for="${inputEl.id}"]`);
  if (btn) btn.classList.toggle('hidden', !String(inputEl.value || '').length);
}

function syncAllSearchClearButtons() {
  document.querySelectorAll('[data-clear-for]').forEach(btn => {
    const id = btn.getAttribute('data-clear-for');
    const inp = id ? document.getElementById(id) : null;
    if (inp) btn.classList.toggle('hidden', !String(inp.value || '').length);
  });
}

function clearSearchInput(inputId) {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  inp.value = '';
  syncSearchClearBtnForInput(inp);
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.focus();
}

window.onload = async () => {
  const splashStartedAt = Date.now();
  const splashFailsafe = setTimeout(hideAppSplashOverlay, 4500);
  initTheme();
  renderLucide(document.querySelector('header'));
  renderLucide(document.querySelector('nav'));
  document.addEventListener('pointerdown', (e) => {
    if (Date.now() - _toastShownAt > 120) hideToast(false);
    const wrap = document.getElementById('musicFabWrap');
    if (_musicFabOpen && wrap && e.target && !wrap.contains(e.target)) {
      closeMusicFabMenu();
    }
  }, { passive: true });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id) syncSearchClearBtnForInput(e.target);
  });
  syncAllSearchClearButtons();
  initMediaProgressListener();
  await initPersistentStorage();
  initBackButtonSupport();
  if (typeof startReminderMonitor === 'function') startReminderMonitor();

  const capApp = getCapPlugin('App');
  if (capApp && capApp.addListener) {
    try {
      capApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          recheckStorageOnResume();
          if (typeof checkDueReminders === 'function') checkDueReminders();
          if (typeof checkPendingNativeReminderTap === 'function') checkPendingNativeReminderTap();
        }
      });
    } catch (e) {}
  }
  window.addEventListener('focus', () => {
    recheckStorageOnResume();
    if (typeof checkDueReminders === 'function') checkDueReminders();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      recheckStorageOnResume();
      if (typeof checkDueReminders === 'function') checkDueReminders();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (_musicFabOpen) { closeMusicFabMenu(); return; }
      const alarm = document.getElementById('alarmRingOverlay');
      if (alarm && !alarm.classList.contains('hidden')) { closeAlarmRingOverlay(); return; }
      const lb = document.getElementById('lightbox');
      if (lb && !lb.classList.contains('hidden')) { closeLightbox(); return; }
      const remMod = document.getElementById('uiReminderOverlay');
      if (remMod && !remMod.classList.contains('hidden')) { closeReminderModal(); return; }
      const catMod = document.getElementById('uiCatalogOverlay');
      if (catMod && !catMod.classList.contains('hidden')) { closeCatalogPicker(); return; }
      const selMod = document.getElementById('uiSelectOverlay');
      if (selMod && !selMod.classList.contains('hidden')) { closeCustomSelect(); return; }
      const mod = document.getElementById('modal');
      if (mod && !mod.classList.contains('hidden')) { closeModal(); return; }
      return;
    }
    const lb = document.getElementById('lightbox');
    if (lb && !lb.classList.contains('hidden')) {
      if (e.key === 'ArrowLeft') lbStep(1);
      else if (e.key === 'ArrowRight') lbStep(-1);
    }
  });

  openTab('home');
  const elapsed = Date.now() - splashStartedAt;
  const minHold = Math.max(0, 750 - elapsed);
  clearTimeout(splashFailsafe);
  setTimeout(hideAppSplashOverlay, minHold);
};

let _pendingConfirmFn = null;

function confirmAction(title, message, onConfirm, opts = {}) {
  _pendingConfirmFn = onConfirm;
  const confirmText = opts.confirmText || 'تأكيد الحذف';
  const cancelText = opts.cancelText || 'إلغاء';
  const tone = opts.tone || 'red';
  const btnClass = tone === 'emerald'
    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
    : (tone === 'blue' ? 'bg-blue-600 hover:bg-blue-700 text-white' : 'bg-red-600 hover:bg-red-700 text-white');
  openModal(title || 'تأكيد الإجراء', `
    <div class="space-y-4 text-xs">
      <p class="text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">${escHtml(message || 'هل أنت متأكد من إتمام الإجراء؟ لا يمكن التراجع عن هذه الخطوة.')}</p>
      <div class="grid grid-cols-2 gap-2">
        <button onclick="closeModal()" class="py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-bold">${escHtml(cancelText)}</button>
        <button onclick="executeConfirmedAction()" class="py-2.5 rounded-xl ${btnClass} font-bold">${escHtml(confirmText)}</button>
      </div>
    </div>`);
}

function executeConfirmedAction() {
  const fn = _pendingConfirmFn;
  _pendingConfirmFn = null;
  closeModal();
  if (typeof fn === 'function') fn();
}
