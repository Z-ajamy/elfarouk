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
  ['products', 'materials', 'calculator', 'clients', 'portfolio', 'backup'].forEach(id => {
    const sec = document.getElementById('tab-' + id);
    if (sec) sec.classList.toggle('hidden', id !== tab);
    const nav = document.getElementById('nav-' + id);
    if (nav) {
      nav.classList.toggle('nav-active', id === tab);
      nav.classList.toggle('text-zinc-500', id !== tab);
      nav.classList.toggle('dark:text-zinc-400', id !== tab);
    }
  });
  if (tab === 'products') { closeProductPage(); renderProductsGrid(); }
  if (tab === 'materials') { closeMaterialPage(); renderMaterials(); }
  if (tab === 'calculator') { closePricingPage(); renderPricingGrid(); }
  if (tab === 'clients') {
    if (resetToRoot) activeClientId = null;
    renderClients();
  }
  if (tab === 'portfolio') { closePortfolioPage(); renderPortfolio(); }
  if (tab === 'backup') { updateStorageStatusUI(); }
  renderLucide();
}

window.onload = async () => {
  initTheme();
  initMediaProgressListener();
  await initPersistentStorage();
  initBackButtonSupport();

  const capApp = getCapPlugin('App');
  if (capApp && capApp.addListener) {
    try {
      capApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) recheckStorageOnResume();
      });
    } catch (e) {}
  }
  window.addEventListener('focus', () => recheckStorageOnResume());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) recheckStorageOnResume();
  });
  document.addEventListener('keydown', (e) => {
    const lb = document.getElementById('lightbox');
    if (lb && !lb.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') lbStep(1);
      else if (e.key === 'ArrowRight') lbStep(-1);
      return;
    }
    const mod = document.getElementById('modal');
    if (mod && !mod.classList.contains('hidden') && e.key === 'Escape') {
      closeModal();
    }
  });

  openTab('products');
};

let _pendingConfirmFn = null;

function confirmAction(title, message, onConfirm) {
  _pendingConfirmFn = onConfirm;
  document.getElementById('modalTitle').textContent = title || 'تأكيد الحذف';
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-4 text-xs">
      <p class="text-zinc-600 dark:text-zinc-300 leading-relaxed">${escHtml(message || 'هل أنت متأكد من إتمام الحذف؟ لا يمكن التراجع عن هذه الخطوة.')}</p>
      <div class="grid grid-cols-2 gap-2">
        <button onclick="closeModal()" class="py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 font-bold">إلغاء</button>
        <button onclick="executeConfirmedAction()" class="py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold">تأكيد الحذف</button>
      </div>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function executeConfirmedAction() {
  const fn = _pendingConfirmFn;
  _pendingConfirmFn = null;
  closeModal();
  if (typeof fn === 'function') fn();
}
