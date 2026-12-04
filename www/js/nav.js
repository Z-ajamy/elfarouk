// Elfarouk Egypt — Navigation & Android Hardware Back Button Handler
let activeTab = 'products';
let lastBackPressTime = 0;

function handleBackNavigation() {
  // 0. Close Active Alarm Ring Overlay
  const alarm = document.getElementById('alarmRingOverlay');
  if (alarm && !alarm.classList.contains('hidden')) { closeAlarmRingOverlay(); return true; }

  // 1. Close Fullscreen Lightbox
  const lb = document.getElementById('lightbox');
  if (lb && !lb.classList.contains('hidden')) { closeLightbox(); return true; }

  // 2. Close Stacked Pickers / Overlays
  const remMod = document.getElementById('uiReminderOverlay');
  if (remMod && !remMod.classList.contains('hidden')) { closeReminderModal(); return true; }

  const catMod = document.getElementById('uiCatalogOverlay');
  if (catMod && !catMod.classList.contains('hidden')) { closeCatalogPicker(); return true; }

  const selMod = document.getElementById('uiSelectOverlay');
  if (selMod && !selMod.classList.contains('hidden')) { closeCustomSelect(); return true; }

  // 3. Close Modal
  const mod = document.getElementById('modal');
  if (mod && !mod.classList.contains('hidden')) { closeModal(); return true; }

  // 3. Products tab: Detail -> Subfolder -> Root
  if (activeTab === 'products') {
    const page = document.getElementById('productPageView');
    if (page && !page.classList.contains('hidden')) {
      closeProductPage();
      renderProductsGrid();
      return true;
    }
    if (currentFolderId) {
      const cur = appData.nodes.find(n => n.id === currentFolderId);
      navigateFolder(cur ? cur.parentId : null);
      return true;
    }
  }

  // 4. Materials tab: Detail -> Group -> Root
  if (activeTab === 'materials') {
    const page = document.getElementById('materialPageView');
    if (page && !page.classList.contains('hidden')) {
      closeMaterialPage();
      renderMaterials();
      return true;
    }
    if (currentMatGroupId) { navigateMatGroup(null); return true; }
  }

  // 5. Pricing tab: Active tool -> Subfolder -> Root
  if (activeTab === 'calculator') {
    const page = document.getElementById('pricingPageView');
    if (page && !page.classList.contains('hidden')) {
      closePricingPage();
      renderPricingGrid();
      return true;
    }
    if (currentPriceFolderId) {
      const cur = appData.pricingNodes.find(n => n.id === currentPriceFolderId);
      navigatePricingFolder(cur ? cur.parentId : null);
      return true;
    }
  }

  // 6. Clients tab: Client detail -> List
  if (activeTab === 'clients' && activeClientId) {
    if (typeof stopActiveVoiceRecorderIfAny === 'function') stopActiveVoiceRecorderIfAny(true);
    activeClientId = null;
    renderClients();
    return true;
  }

  // 7. Portfolio tab: Project detail -> List
  if (activeTab === 'portfolio') {
    const page = document.getElementById('portfolioPageView');
    if (page && !page.classList.contains('hidden')) {
      closePortfolioPage();
      renderPortfolio();
      return true;
    }
  }

  // 8. If on another tab, return to Products root tab
  if (activeTab !== 'products') {
    openTab('products');
    return true;
  }

  // 9. Already at root: double-tap to exit
  const now = Date.now();
  if (now - lastBackPressTime < 2000) {
    const capApp = getCapPlugin('App');
    if (capApp && capApp.exitApp) capApp.exitApp();
    return false;
  }
  lastBackPressTime = now;
  showToast('اضغط زر الرجوع مرة أخرى للخروج');
  return true;
}

function initBackButtonSupport() {
  const capApp = getCapPlugin('App');
  if (capApp && capApp.addListener) {
    capApp.addListener('backButton', () => {
      handleBackNavigation();
    });
  }
  try {
    history.pushState({ guard: true }, '');
    window.addEventListener('popstate', () => {
      if (handleBackNavigation()) {
        history.pushState({ guard: true }, '');
      }
    });
  } catch (e) {}
}
