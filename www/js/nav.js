// Elfarouk Egypt — Navigation, Return Context Stack & Android Hardware Back Button Handler
let activeTab = 'home';
let lastBackPressTime = 0;
let _navReturnStack = [];

function clearNavReturnStack() {
  _navReturnStack = [];
}

function isAtTabRoot(tab) {
  if (activeTab !== tab) return false;
  if (tab === 'products') {
    const page = byId('productPageView');
    const inDetail = !!(page && !page.classList.contains('hidden'));
    return !inDetail && (typeof currentFolderId === 'undefined' || !currentFolderId);
  }
  if (tab === 'materials') {
    const page = byId('materialPageView');
    const inDetail = !!(page && !page.classList.contains('hidden'));
    return !inDetail && (typeof currentMatGroupId === 'undefined' || !currentMatGroupId);
  }
  if (tab === 'calculator') {
    const page = byId('pricingPageView');
    const inDetail = !!(page && !page.classList.contains('hidden'));
    return !inDetail && (typeof currentPriceFolderId === 'undefined' || !currentPriceFolderId);
  }
  if (tab === 'clients') {
    return (typeof activeClientId === 'undefined' || !activeClientId) &&
      (typeof _clientProjectPageId === 'undefined' || !_clientProjectPageId);
  }
  if (tab === 'portfolio') {
    const page = byId('portfolioPageView');
    return !(page && !page.classList.contains('hidden'));
  }
  return true;
}

function switchRootTab(tab) {
  clearNavReturnStack();
  if (isAtTabRoot(tab)) return;
  if (typeof openTab === 'function') openTab(tab, true);
}

function getDefaultReturnLabel() {
  const staticLabels = {
    home: 'رجوع للرئيسية',
    marketing: 'رجوع للتسويق',
    dialer: 'رجوع للهاتف'
  };
  if (staticLabels[activeTab]) return staticLabels[activeTab];
  if (activeTab === 'clients' && typeof activeClientId !== 'undefined' && activeClientId) {
    if (typeof _clientProjectPageId !== 'undefined' && _clientProjectPageId) return 'رجوع لصفحة المشروع';
    return 'رجوع لملف العميل';
  }
  if (activeTab === 'products' && !byId('productPageView')?.classList.contains('hidden')) return 'رجوع للمنتج';
  if (activeTab === 'materials' && !byId('materialPageView')?.classList.contains('hidden')) return 'رجوع للخامة';
  if (activeTab === 'calculator' && !byId('pricingPageView')?.classList.contains('hidden')) return 'رجوع للتسعيرة';
  if (activeTab === 'portfolio' && !byId('portfolioPageView')?.classList.contains('hidden')) return 'رجوع للمشروع المنفذ';
  if (activeTab === 'calendar') {
    return (typeof _calViewMode !== 'undefined' && _calViewMode === 'route') ? 'رجوع لخط السير' : 'رجوع للتقويم';
  }
  return 'رجوع';
}

function pushNavReturnContext(customLabel = '') {
  const isProdDet = !!(byId('productPageView') && !byId('productPageView').classList.contains('hidden'));
  const isMatDet = !!(byId('materialPageView') && !byId('materialPageView').classList.contains('hidden'));
  const isPriceDet = !!(byId('pricingPageView') && !byId('pricingPageView').classList.contains('hidden'));
  const isPortDet = !!(byId('portfolioPageView') && !byId('portfolioPageView').classList.contains('hidden'));

  const snap = {
    label: customLabel || getDefaultReturnLabel(),
    tab: activeTab,
    scrollY: window.scrollY || 0,
    activeClientId: typeof activeClientId !== 'undefined' ? activeClientId : null,
    clientProjectPageId: typeof _clientProjectPageId !== 'undefined' ? _clientProjectPageId : null,
    activeClientProjectId: typeof _activeClientProjectId !== 'undefined' ? _activeClientProjectId : 'all',
    clientLogFilter: typeof _clientLogFilter !== 'undefined' ? _clientLogFilter : 'all',
    clientLogProjFilter: typeof _clientLogProjFilter !== 'undefined' ? _clientLogProjFilter : 'all',
    clientLogsLimit: typeof _clientLogsLimit !== 'undefined' ? _clientLogsLimit : 40,
    currentFolderId: typeof currentFolderId !== 'undefined' ? currentFolderId : null,
    productDetailId: isProdDet && typeof _activeProductDetailId !== 'undefined' ? _activeProductDetailId : null,
    currentMatGroupId: typeof currentMatGroupId !== 'undefined' ? currentMatGroupId : null,
    materialDetailId: isMatDet && typeof _activeMaterialDetailId !== 'undefined' ? _activeMaterialDetailId : null,
    currentPriceFolderId: typeof currentPriceFolderId !== 'undefined' ? currentPriceFolderId : null,
    pricingDetailMode: isPriceDet && typeof _activePricingDetailMode !== 'undefined' ? _activePricingDetailMode : null,
    pricingDetailId: isPriceDet && typeof _activePricingDetailId !== 'undefined' ? _activePricingDetailId : null,
    excelSheetIdx: typeof activeExcelSheetIdx !== 'undefined' ? activeExcelSheetIdx : 0,
    portfolioDetailId: isPortDet && typeof _activePortfolioDetailId !== 'undefined' ? _activePortfolioDetailId : null,
    calViewMode: typeof _calViewMode !== 'undefined' ? _calViewMode : 'calendar',
    calSelectedDate: typeof _calSelectedDate !== 'undefined' ? _calSelectedDate : ''
  };
  if (_navReturnStack.length >= 16) _navReturnStack.shift();
  _navReturnStack.push(snap);
}

function getCurrentReturnBackLabel(fallback = 'رجوع') {
  if (!_navReturnStack.length) return fallback;
  return _navReturnStack[_navReturnStack.length - 1].label || fallback;
}

function popNavReturnContext() {
  if (!_navReturnStack.length) return false;
  const snap = _navReturnStack.pop();
  if (typeof stopActiveVoiceRecorderIfAny === 'function') stopActiveVoiceRecorderIfAny(true);

  if (typeof currentFolderId !== 'undefined') currentFolderId = snap.currentFolderId;
  if (typeof currentMatGroupId !== 'undefined') currentMatGroupId = snap.currentMatGroupId;
  if (typeof currentPriceFolderId !== 'undefined') currentPriceFolderId = snap.currentPriceFolderId;
  if (typeof activeClientId !== 'undefined') activeClientId = snap.tab === 'clients' ? snap.activeClientId : null;
  if (typeof _clientProjectPageId !== 'undefined' && snap.tab === 'clients') _clientProjectPageId = snap.clientProjectPageId || null;
  if (typeof _activeClientProjectId !== 'undefined' && snap.tab === 'clients') _activeClientProjectId = snap.activeClientProjectId || 'all';
  if (typeof _clientLogFilter !== 'undefined' && snap.tab === 'clients') _clientLogFilter = snap.clientLogFilter || 'all';
  if (typeof _clientLogProjFilter !== 'undefined' && snap.tab === 'clients') _clientLogProjFilter = snap.clientLogProjFilter || 'all';
  if (typeof _clientLogsLimit !== 'undefined' && snap.tab === 'clients') _clientLogsLimit = snap.clientLogsLimit || 40;
  if (typeof _calViewMode !== 'undefined' && snap.tab === 'calendar') _calViewMode = snap.calViewMode || 'calendar';
  if (typeof _calSelectedDate !== 'undefined' && snap.tab === 'calendar') _calSelectedDate = snap.calSelectedDate || '';

  openTab(snap.tab, false);

  if (snap.tab === 'products' && snap.productDetailId && typeof openProductDetail === 'function') {
    openProductDetail(snap.productDetailId);
  } else if (snap.tab === 'materials' && snap.materialDetailId && typeof openMaterialDetail === 'function') {
    openMaterialDetail(snap.materialDetailId);
  } else if (snap.tab === 'portfolio' && snap.portfolioDetailId && typeof openPortfolioDetail === 'function') {
    openPortfolioDetail(snap.portfolioDetailId);
  } else if (snap.tab === 'calculator' && snap.pricingDetailMode && snap.pricingDetailId) {
    if (snap.pricingDetailMode === 'custom' && typeof openCustomBuilder === 'function') openCustomBuilder(snap.pricingDetailId);
    else if (snap.pricingDetailMode === 'general' && typeof openGeneralCalc === 'function') openGeneralCalc(snap.pricingDetailId);
    else if (snap.pricingDetailMode === 'excel' && typeof openExcelViewer === 'function') openExcelViewer(snap.pricingDetailId, snap.excelSheetIdx || 0);
  }

  requestAnimationFrame(() => {
    try { window.scrollTo(0, snap.scrollY || 0); } catch (e) { handleAppError('nav.restoreScroll', e, { silent: true }); }
  });
  return true;
}

function goBackOrFallback(fallbackFn) {
  if (popNavReturnContext()) return;
  if (typeof fallbackFn === 'function') fallbackFn();
}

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

  // 3. Products tab: Detail -> Return Stack -> Subfolder -> Root
  if (activeTab === 'products') {
    const page = document.getElementById('productPageView');
    if (page && !page.classList.contains('hidden')) {
      if (popNavReturnContext()) return true;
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

  // 4. Materials tab: Detail -> Return Stack -> Parent Group -> Root
  if (activeTab === 'materials') {
    const page = document.getElementById('materialPageView');
    if (page && !page.classList.contains('hidden')) {
      if (popNavReturnContext()) return true;
      closeMaterialPage();
      renderMaterials();
      return true;
    }
    if (currentMatGroupId) {
      const cur = (appData.materialGroups || []).find(g => g.id === currentMatGroupId);
      navigateMatGroup(cur ? (cur.parentId || null) : null);
      return true;
    }
  }

  // 5. Pricing tab: Active tool -> Return Stack -> Subfolder -> Root
  if (activeTab === 'calculator') {
    const page = document.getElementById('pricingPageView');
    if (page && !page.classList.contains('hidden')) {
      if (popNavReturnContext()) return true;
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

  // 6. Clients tab: Project page -> Return Stack -> Client overview -> List
  if (activeTab === 'clients' && activeClientId) {
    if (typeof stopActiveVoiceRecorderIfAny === 'function') stopActiveVoiceRecorderIfAny(true);
    if (popNavReturnContext()) return true;
    if (typeof _clientProjectPageId !== 'undefined' && _clientProjectPageId) {
      _clientProjectPageId = null;
      if (typeof renderClientDetail === 'function') renderClientDetail(activeClientId);
      return true;
    }
    activeClientId = null;
    renderClients();
    return true;
  }

  // 7. Portfolio tab: Project detail -> Return Stack -> List
  if (activeTab === 'portfolio') {
    const page = document.getElementById('portfolioPageView');
    if (page && !page.classList.contains('hidden')) {
      if (popNavReturnContext()) return true;
      closePortfolioPage();
      renderPortfolio();
      return true;
    }
  }

  // 8. If on another tab with return stack (e.g. Calendar/Route opened from Client), pop stack first
  if (_navReturnStack.length > 0 && popNavReturnContext()) {
    return true;
  }

  // 9. If on another tab, return to Home root tab
  if (activeTab !== 'home') {
    openTab('home');
    return true;
  }

  // 10. Already at root: double-tap to exit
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

function saveActiveNavState() {
  try {
    const snap = {
      tab: typeof activeTab !== 'undefined' ? activeTab : 'home',
      activeClientId: typeof activeClientId !== 'undefined' ? activeClientId : null,
      activeClientProjectId: typeof _activeClientProjectId !== 'undefined' ? _activeClientProjectId : 'all',
      clientProjectPageId: typeof _clientProjectPageId !== 'undefined' ? _clientProjectPageId : null,
      folderId: typeof currentFolderId !== 'undefined' ? currentFolderId : null,
      matGroupId: typeof currentMatGroupId !== 'undefined' ? currentMatGroupId : null,
      priceFolderId: typeof currentPriceFolderId !== 'undefined' ? currentPriceFolderId : null,
      pricingDetailMode: typeof _activePricingDetailMode !== 'undefined' ? _activePricingDetailMode : null,
      pricingDetailId: typeof _activePricingDetailId !== 'undefined' ? _activePricingDetailId : null,
      scrollY: window.scrollY || 0,
      ts: typeof nowTrustedMs === 'function' ? nowTrustedMs() : Date.now()
    };
    localStorage.setItem('elfarouk_nav_snapshot_v1', JSON.stringify(snap));
  } catch (e) {
    handleAppError('nav.saveState', e, { silent: true });
  }
}

function restoreActiveNavState() {
  try {
    const raw = localStorage.getItem('elfarouk_nav_snapshot_v1');
    if (!raw) return false;
    const snap = JSON.parse(raw);
    if (!snap || typeof snap !== 'object') return false;
    const ageMs = Math.abs((typeof nowTrustedMs === 'function' ? nowTrustedMs() : Date.now()) - (Number(snap.ts) || 0));
    if (ageMs > 24 * 60 * 60 * 1000) return false;

    const validTabs = new Set(['home', 'products', 'materials', 'marketing', 'clients', 'calculator', 'portfolio', 'calendar', 'dialer', 'backup']);
    const targetTab = validTabs.has(snap.tab) ? snap.tab : 'home';

    if (typeof currentFolderId !== 'undefined' && snap.folderId) currentFolderId = snap.folderId;
    if (typeof currentMatGroupId !== 'undefined' && (snap.matGroupId || snap.matFolderId)) currentMatGroupId = snap.matGroupId || snap.matFolderId;
    if (typeof currentPriceFolderId !== 'undefined' && snap.priceFolderId) currentPriceFolderId = snap.priceFolderId;
    if (typeof _activeClientProjectId !== 'undefined' && snap.activeClientProjectId) _activeClientProjectId = snap.activeClientProjectId;
    if (typeof _clientProjectPageId !== 'undefined') _clientProjectPageId = snap.clientProjectPageId || null;

    if (targetTab === 'clients' && snap.activeClientId && (appData.clients || []).some(c => c.id === snap.activeClientId)) {
      if (typeof openTab === 'function') openTab('clients');
      if (typeof openClient === 'function') openClient(snap.activeClientId, snap.clientProjectPageId || null);
    } else if (typeof openTab === 'function') {
      openTab(targetTab);
      if (targetTab === 'calculator' && snap.pricingDetailMode === 'custom' && snap.pricingDetailId && typeof openCustomBuilder === 'function') {
        openCustomBuilder(snap.pricingDetailId);
      } else if (targetTab === 'calculator' && snap.pricingDetailMode === 'general' && snap.pricingDetailId && typeof openGeneralCalc === 'function') {
        openGeneralCalc(snap.pricingDetailId);
      } else if (targetTab === 'calculator' && snap.pricingDetailMode === 'excel' && snap.pricingDetailId && typeof openExcelViewer === 'function') {
        openExcelViewer(snap.pricingDetailId);
      }
    }
    if (snap.scrollY > 0) {
      setTimeout(() => {
        try { window.scrollTo(0, snap.scrollY); } catch (e) { handleAppError('nav.restoreScrollPos', e, { silent: true }); }
      }, 30);
    }
    return true;
  } catch (e) {
    handleAppError('nav.restoreState', e, { silent: true });
    return false;
  }
}

function initBackButtonSupport() {
  window.addEventListener('pagehide', () => saveActiveNavState());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      saveActiveNavState();
    } else if (document.visibilityState === 'visible') {
      if (typeof syncTrustedTime === 'function') syncTrustedTime();
      if (typeof retryPendingStorageWrites === 'function') retryPendingStorageWrites(true);
      if (typeof checkPendingDialerCallOutcome === 'function') checkPendingDialerCallOutcome();
    }
  });
  const capApp = getCapPlugin('App');
  if (capApp && capApp.addListener) {
    try {
      capApp.addListener('appStateChange', ({ isActive }) => {
        if (!isActive) {
          saveActiveNavState();
        } else {
          if (typeof checkPendingNativeReminderTap === 'function') checkPendingNativeReminderTap();
          if (typeof retryPendingStorageWrites === 'function') retryPendingStorageWrites(true);
          if (typeof checkPendingDialerCallOutcome === 'function') checkPendingDialerCallOutcome();
        }
      });
      capApp.addListener('backButton', () => {
        handleBackNavigation();
      });
    } catch (e) {
      handleAppError('nav.capAppListener', e, { silent: true });
    }
  }
  try {
    history.pushState({ guard: true }, '');
    window.addEventListener('popstate', () => {
      if (handleBackNavigation()) {
        history.pushState({ guard: true }, '');
      }
    });
  } catch (e) {
    handleAppError('nav.initPopstate', e, { silent: true });
  }
}
