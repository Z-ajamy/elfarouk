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
    if (window.lucide) lucide.createIcons();
  }
}

function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), 2600);
}

function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }

function closeModal() { document.getElementById('modal').classList.add('hidden'); }

function openTab(tab) {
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
  if (tab === 'clients') renderClients();
  if (tab === 'portfolio') { closePortfolioPage(); renderPortfolio(); }
  if (window.lucide) lucide.createIcons();
}

window.onload = async () => {
  initTheme();
  await initPersistentStorage();
  initBackButtonSupport();
  openTab('products');
};

let _pendingConfirmFn = null;

function confirmAction(title, message, onConfirm) {
  _pendingConfirmFn = onConfirm;
  document.getElementById('modalTitle').textContent = title || 'تأكيد الحذف';
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-4 text-xs">
      <p class="text-zinc-600 dark:text-zinc-300 leading-relaxed">${message || 'هل أنت متأكد من إتمام الحذف؟ لا يمكن التراجع عن هذه الخطوة.'}</p>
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
