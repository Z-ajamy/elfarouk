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

function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), 2800);
}

function closeModal() {
  if (typeof stopWebCameraStream === 'function') stopWebCameraStream();
  const m = document.getElementById('modal');
  if (m) m.classList.add('hidden');
}

function openTab(tab, resetToRoot = false) {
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
  initTheme();
  renderLucide(document.querySelector('header'));
  renderLucide(document.querySelector('nav'));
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
