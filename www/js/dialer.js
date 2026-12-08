/* ==================== CONTACTS & SMART CLIENT PHONE DIALER ==================== */

const DIALER_RECENT_KEY = 'elfarouk_dialer_recent_v1';

let _dialerMode = 'contacts'; // 'contacts' | 'keypad'
let _dialerFilter = 'all'; // 'all' | 'device' | 'clients' | 'marketing' | 'recent'
let _dialerSearch = '';
let _dialerNumber = '';
let _dialerLimit = 60;
let _deviceContacts = [];
let _contactsLoaded = false;
let _dialerPermStatus = {
  contactsGranted: false,
  callPhoneGranted: false,
  readCallLogGranted: false,
  readPhoneStateGranted: false
};
let _webPendingCall = null;
let _postCallCheckInFlight = false;
let _answeredCallContext = null; // { clientId, phone, durationSec, atMs }

function normalizePhoneTailKey(raw) {
  const ascii = typeof toAsciiDigits === 'function' ? toAsciiDigits(String(raw || '')) : String(raw || '');
  const digits = ascii.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) return digits.slice(2);
  if (digits.startsWith('20') && digits.length >= 12) return digits.slice(2);
  if (digits.length > 10) return digits.slice(-10);
  return digits;
}

function phonesMatchLoose(a, b) {
  const asciiA = typeof toAsciiDigits === 'function' ? toAsciiDigits(String(a || '')) : String(a || '');
  const asciiB = typeof toAsciiDigits === 'function' ? toAsciiDigits(String(b || '')) : String(b || '');
  const da = asciiA.replace(/[^\d]/g, '');
  const db = asciiB.replace(/[^\d]/g, '');
  if (!da || !db) return false;
  if (da === db) return true;
  const minLen = Math.min(da.length, db.length);
  const tail = minLen >= 9 ? 9 : minLen;
  if (tail < 5) return false;
  return da.slice(-tail) === db.slice(-tail);
}

function extractClientPhoneVariants(c) {
  if (!c) return [];
  const raw = [c.phone, c.phone2].filter(Boolean).join('/');
  return raw.split(/[\/,\n|]+/).map(s => s.trim()).filter(Boolean);
}

function findClientByPhoneMatch(rawPhone) {
  if (!rawPhone || !appData || !Array.isArray(appData.clients)) return null;
  for (let i = 0; i < appData.clients.length; i++) {
    const c = appData.clients[i];
    const vars = extractClientPhoneVariants(c);
    if (vars.some(v => phonesMatchLoose(v, rawPhone))) return c;
  }
  return null;
}

function findMarketingLeadByPhoneMatch(rawPhone) {
  if (!rawPhone || !appData || !Array.isArray(appData.marketingLeads)) return null;
  for (let i = 0; i < appData.marketingLeads.length; i++) {
    const lead = appData.marketingLeads[i];
    const phones = Array.isArray(lead.phones) && lead.phones.length ? lead.phones : (lead.phone ? [lead.phone] : []);
    if (phones.some(p => phonesMatchLoose(p, rawPhone))) return lead;
  }
  return null;
}

function getRecentDialerCalls() {
  try {
    const raw = localStorage.getItem(DIALER_RECENT_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (e) {
    handleAppError('dialer.getRecentCalls', e, { silent: true });
    return [];
  }
}

function pushRecentDialerCall(entry) {
  try {
    const list = getRecentDialerCalls();
    list.unshift({
      id: entry.id || uid('call'),
      phone: String(entry.phone || '').trim(),
      name: String(entry.name || '').trim(),
      isClientCall: !!entry.isClientCall,
      outcome: entry.outcome || 'placed', // 'answered' | 'no_answer' | 'normal' | 'placed'
      durationSec: Number(entry.durationSec) || 0,
      clientId: entry.clientId || '',
      ts: typeof nowTrustedMs === 'function' ? nowTrustedMs() : Date.now()
    });
    if (list.length > 40) list.length = 40;
    localStorage.setItem(DIALER_RECENT_KEY, JSON.stringify(list));
  } catch (e) {
    handleAppError('dialer.pushRecentCall', e, { silent: true });
  }
}

function updateLatestRecentCallOutcome(phone, outcome, durationSec = 0, clientId = '') {
  try {
    const list = getRecentDialerCalls();
    const idx = list.findIndex(x => phonesMatchLoose(x.phone, phone));
    if (idx >= 0) {
      list[idx].outcome = outcome;
      if (durationSec > 0) list[idx].durationSec = durationSec;
      if (clientId) list[idx].clientId = clientId;
      localStorage.setItem(DIALER_RECENT_KEY, JSON.stringify(list));
    }
  } catch (e) {
    handleAppError('dialer.updateRecentOutcome', e, { silent: true });
  }
}

function openPhoneDialerTab(defaultMode = 'contacts') {
  _dialerMode = defaultMode === 'keypad' ? 'keypad' : 'contacts';
  if (typeof activeTab !== 'undefined' && activeTab !== 'dialer' && typeof pushNavReturnContext === 'function') {
    pushNavReturnContext('رجوع للرئيسية');
  }
  if (typeof openTab === 'function') openTab('dialer');
}

async function refreshDialerPermissionsAndContacts(promptContactsIfMissing = false) {
  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  if (!native) return;

  try {
    if (native.getDialerPermissionsStatus) {
      _dialerPermStatus = await native.getDialerPermissionsStatus();
    }
    if (promptContactsIfMissing && !_dialerPermStatus.contactsGranted && native.requestContactsPermission) {
      const p = await native.requestContactsPermission();
      _dialerPermStatus.contactsGranted = !!(p && p.granted);
    }
    if (_dialerPermStatus.contactsGranted && native.getDeviceContacts) {
      const res = await native.getDeviceContacts();
      if (res && !res.permissionRequired && Array.isArray(res.contacts)) {
        _deviceContacts = res.contacts;
        _contactsLoaded = true;
      }
    }
  } catch (e) {
    handleAppError('dialer.refreshContacts', e, { silent: true });
  }
  if (typeof activeTab !== 'undefined' && activeTab === 'dialer') {
    renderDialerContactsListOnly();
  }
}

function setDialerMode(mode) {
  _dialerMode = mode === 'keypad' ? 'keypad' : 'contacts';
  renderDialerTab();
}

function setDialerFilter(f) {
  _dialerFilter = f || 'all';
  _dialerLimit = 60;
  renderDialerTab();
}

function onDialerSearchInput(val) {
  _dialerSearch = String(val || '');
  _dialerLimit = 60;
  const clr = document.getElementById('clearDialerSearchBtn');
  if (clr) clr.classList.toggle('hidden', !_dialerSearch.length);
  renderDialerContactsListOnly();
}

function clearDialerSearch() {
  _dialerSearch = '';
  const inp = document.getElementById('dialerSearchInput');
  if (inp) inp.value = '';
  const clr = document.getElementById('clearDialerSearchBtn');
  if (clr) clr.classList.add('hidden');
  renderDialerContactsListOnly();
}

function dialerAppendDigit(ch) {
  if (_dialerNumber.length >= 20) return;
  _dialerNumber += String(ch);
  updateKeypadDisplayUI();
}

function dialerBackspace() {
  if (!_dialerNumber.length) return;
  _dialerNumber = _dialerNumber.slice(0, -1);
  updateKeypadDisplayUI();
}

function dialerClearNumber() {
  _dialerNumber = '';
  updateKeypadDisplayUI();
}

function onDialerNumberTyped(val) {
  const clean = typeof toAsciiDigits === 'function' ? toAsciiDigits(val || '') : String(val || '');
  _dialerNumber = clean.replace(/[^\d+*#\s-]/g, '');
  updateKeypadDisplayUI(false);
}

function updateKeypadDisplayUI(syncInput = true) {
  const inp = document.getElementById('dialerKeypadInput');
  if (inp && syncInput) inp.value = _dialerNumber;
  const matchBox = document.getElementById('dialerKeypadMatchInfo');
  if (!matchBox) return;

  const clean = _dialerNumber.replace(/[^\d+*#]/g, '');
  if (clean.length < 4) {
    matchBox.innerHTML = '<span class="text-[11px] text-zinc-400">أدخل الرقم ثم اختر هل هو مكالمة عميل أم مكالمة عادية</span>';
    return;
  }
  const matchedClient = findClientByPhoneMatch(clean);
  if (matchedClient) {
    matchBox.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-extrabold"><i data-lucide="user-check" class="w-3.5 h-3.5"></i> عميل مسجل: ${escHtml(matchedClient.name)}</span>`;
    renderLucide(matchBox);
    return;
  }
  const matchedContact = _deviceContacts.find(dc => phonesMatchLoose(dc.phone, clean));
  if (matchedContact) {
    matchBox.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[11px] font-extrabold"><i data-lucide="contact" class="w-3.5 h-3.5"></i> جهة اتصال: ${escHtml(matchedContact.name)}</span>`;
    renderLucide(matchBox);
    return;
  }
  const matchedLead = findMarketingLeadByPhoneMatch(clean);
  if (matchedLead) {
    matchBox.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-extrabold"><i data-lucide="megaphone" class="w-3.5 h-3.5"></i> رقم في التسويق: ${escHtml(matchedLead.name || matchedLead.phone)}</span>`;
    renderLucide(matchBox);
    return;
  }
  matchBox.innerHTML = '<span class="text-[11px] text-red-600 dark:text-red-400 font-bold">رقم جديد غير مسجل — إذا اخترت "مكالمة عميل" وردّ العميل ستفتح شاشة تسجيله</span>';
}

function buildUnifiedDialerDirectory() {
  const entries = [];
  const seenKeys = new Set();

  // 1. Registered CRM Clients first
  (appData && Array.isArray(appData.clients) ? appData.clients : []).forEach(c => {
    const phones = extractClientPhoneVariants(c);
    phones.forEach(ph => {
      const k = `cli|${c.id}|${normalizePhoneTailKey(ph)}`;
      if (seenKeys.has(k)) return;
      seenKeys.add(k);
      entries.push({
        source: 'client',
        name: c.name || ph,
        phone: ph,
        sub: `${c.area || 'بدون منطقة'}`,
        clientId: c.id,
        statusId: c.statusId || ''
      });
    });
  });

  // 2. Device Contacts (annotated if matched to CRM Client)
  (_deviceContacts || []).forEach(dc => {
    const ph = String(dc.phone || '').trim();
    if (!ph) return;
    const matchedClient = findClientByPhoneMatch(ph);
    entries.push({
      source: 'device',
      name: dc.name || ph,
      phone: ph,
      sub: matchedClient ? `عميل بالنظام: ${matchedClient.name}` : 'جهة اتصال على الهاتف',
      clientId: matchedClient ? matchedClient.id : ''
    });
  });

  // 3. Marketing Leads
  (appData && Array.isArray(appData.marketingLeads) ? appData.marketingLeads : []).forEach(l => {
    const phones = Array.isArray(l.phones) && l.phones.length ? l.phones : (l.phone ? [l.phone] : []);
    phones.forEach(ph => {
      const matchedClient = l.convertedClientId
        ? (appData.clients || []).find(c => c.id === l.convertedClientId)
        : findClientByPhoneMatch(ph);
      entries.push({
        source: 'marketing',
        name: l.name || (matchedClient ? matchedClient.name : `تسويق (${ph})`),
        phone: ph,
        sub: l.areaTag ? `التسويق • ${l.areaTag}` : 'قائمة التسويق',
        clientId: matchedClient ? matchedClient.id : ''
      });
    });
  });

  return entries;
}

function openDialerCallChoiceModal(rawPhone, displayName = '', matchedClientId = '') {
  const cleanPhone = String(rawPhone || '').trim();
  if (!cleanPhone) return showToast('أدخل رقم الهاتف أولاً');
  const clientObj = matchedClientId
    ? (appData.clients || []).find(c => c.id === matchedClientId)
    : findClientByPhoneMatch(cleanPhone);
  const resolvedClientId = clientObj ? clientObj.id : '';
  const leadObj = !clientObj ? findMarketingLeadByPhoneMatch(cleanPhone) : null;
  const resolvedName = String(displayName || (clientObj && clientObj.name) || (leadObj && leadObj.name) || '').trim();

  const statusBadge = clientObj
    ? `<div class="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl p-2.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
         <i data-lucide="user-check" class="w-4 h-4 shrink-0"></i>
         <span>هذا الرقم لعميل مسجل: «${escHtml(clientObj.name)}» — إذا ردّ سيتم فتح صفحة ملاحظاته لإضافة نتيجة الاتصال.</span>
       </div>`
    : `<div class="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-xl p-2.5 text-[11px] font-bold text-blue-800 dark:text-blue-200 flex items-center gap-2">
         <i data-lucide="user-plus" class="w-4 h-4 shrink-0"></i>
         <span>رقم غير مسجل كعميل — إذا اخترت «مكالمة عميل» وردّ ستُفتح شاشة تسجيله فوراً.</span>
       </div>`;

  openModal('تحديد نوع المكالمة قبل الاتصال', `
    <div class="space-y-3 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 text-center space-y-1">
        <div class="text-sm font-extrabold text-zinc-900 dark:text-white">${escHtml(resolvedName || 'رقم جديد')}</div>
        <div class="text-sm font-mono font-bold text-red-600 dark:text-red-400" dir="ltr">${escHtml(cleanPhone)}</div>
      </div>

      ${statusBadge}

      <div class="space-y-2 pt-1">
        <button type="button" onclick="confirmAndPlaceDialerCall('${escAttr(cleanPhone)}', '${escAttr(resolvedName)}', true, '${escAttr(resolvedClientId)}')"
          class="w-full p-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-right shadow-sm flex items-center justify-between gap-2 transition active:scale-[0.99]">
          <div class="space-y-0.5">
            <div class="text-xs font-extrabold flex items-center gap-1.5"><i data-lucide="phone-call" class="w-4 h-4"></i> نعم — الاتصال على أنه عميل</div>
            <div class="text-[10px] text-emerald-100">عند الرد فقط يفتح ${clientObj ? 'ملاحظات العميل' : 'تسجيل العميل'}، ولو لم يرد لا يفتح</div>
          </div>
          <i data-lucide="chevron-left" class="w-4 h-4 shrink-0"></i>
        </button>

        <button type="button" onclick="confirmAndPlaceDialerCall('${escAttr(cleanPhone)}', '${escAttr(resolvedName)}', false, '')"
          class="w-full p-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 hover:border-zinc-400 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 text-right flex items-center justify-between gap-2 transition active:scale-[0.99]">
          <div class="space-y-0.5">
            <div class="text-xs font-extrabold flex items-center gap-1.5"><i data-lucide="phone" class="w-4 h-4 text-zinc-500"></i> لا — اتصال عادي (شخصي)</div>
            <div class="text-[10px] text-zinc-500 dark:text-zinc-400">مكالمة هاتفية عادية بدون فتح تبويبة العملاء بعدها</div>
          </div>
          <i data-lucide="chevron-left" class="w-4 h-4 shrink-0"></i>
        </button>
      </div>
    </div>`);
}

async function initiateDialerKeypadCall(isClientCall) {
  const num = _dialerNumber.trim();
  if (!num) return showToast('أدخل رقم الهاتف أولاً');
  const clientObj = findClientByPhoneMatch(num);
  const leadObj = !clientObj ? findMarketingLeadByPhoneMatch(num) : null;
  const dcObj = !clientObj ? _deviceContacts.find(dc => phonesMatchLoose(dc.phone, num)) : null;
  const displayName = (clientObj && clientObj.name) || (dcObj && dcObj.name) || (leadObj && leadObj.name) || '';
  await confirmAndPlaceDialerCall(num, displayName, !!isClientCall, clientObj ? clientObj.id : '');
}

async function confirmAndPlaceDialerCall(rawPhone, displayName = '', isClientCall = true, matchedClientId = '') {
  closeModal();
  const cleanPhone = String(rawPhone || '').trim();
  if (!cleanPhone) return showToast('رقم الهاتف غير صالح');

  pushRecentDialerCall({
    phone: cleanPhone,
    name: displayName || cleanPhone,
    isClientCall: !!isClientCall,
    outcome: isClientCall ? 'placed' : 'normal',
    clientId: matchedClientId || ''
  });

  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  if (native && native.startTrackedPhoneCall) {
    try {
      if (isClientCall && native.ensurePhoneCallPermissions) {
        const permSt = await native.ensurePhoneCallPermissions();
        if (permSt) {
          _dialerPermStatus.callPhoneGranted = !!permSt.callPhoneGranted;
          _dialerPermStatus.readCallLogGranted = !!permSt.readCallLogGranted;
          _dialerPermStatus.readPhoneStateGranted = !!permSt.readPhoneStateGranted;
        }
      }
      await native.startTrackedPhoneCall({
        phone: cleanPhone,
        contactName: displayName || '',
        isClientCall: !!isClientCall,
        matchedClientId: matchedClientId || ''
      });
      return;
    } catch (e) {
      handleAppError('dialer.startNativeCall', e, { silent: true });
    }
  }

  // Web Browser fallback
  if (isClientCall) {
    _webPendingCall = {
      phone: cleanPhone,
      contactName: displayName || '',
      isClientCall: true,
      matchedClientId: matchedClientId || '',
      startedAt: Date.now()
    };
  }
  const telNorm = typeof normalizeEgyptPhone === 'function' ? normalizeEgyptPhone(cleanPhone).tel : cleanPhone;
  window.location.href = `tel:${telNorm || cleanPhone}`;
}

async function checkPendingDialerCallOutcome() {
  if (_postCallCheckInFlight) return;
  _postCallCheckInFlight = true;
  try {
    const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
    if (native && native.checkPendingPhoneCallOutcome) {
      const res = await native.checkPendingPhoneCallOutcome();
      if (res && res.hasPending) {
        handleCompletedDialerCallPayload(res);
      }
      return;
    }

    if (_webPendingCall && _webPendingCall.isClientCall) {
      const elapsedMs = Date.now() - _webPendingCall.startedAt;
      const snap = _webPendingCall;
      _webPendingCall = null;
      if (elapsedMs >= 2500) {
        handleCompletedDialerCallPayload({
          hasPending: true,
          isClientCall: true,
          phone: snap.phone,
          contactName: snap.contactName,
          matchedClientId: snap.matchedClientId,
          outcome: 'unknown',
          durationSec: 0,
          elapsedMs
        });
      }
    }
  } catch (e) {
    handleAppError('dialer.checkCallOutcome', e, { silent: true });
  } finally {
    _postCallCheckInFlight = false;
  }
}

function handleCompletedDialerCallPayload(res) {
  if (!res || !res.isClientCall) return;

  if (res.outcome === 'no_answer') {
    updateLatestRecentCallOutcome(res.phone, 'no_answer', 0, res.matchedClientId || '');
    if (typeof activeTab !== 'undefined' && activeTab === 'dialer') renderDialerContactsListOnly();
    showToast('العميل لم يرد على المكالمة');
    return;
  }

  if (res.outcome === 'answered') {
    routeAfterAnsweredClientCall(res);
    return;
  }

  // outcome === 'unknown' (e.g. READ_CALL_LOG permission denied or dialer cancelled without calling)
  if ((Number(res.elapsedMs) || 0) < 2500) {
    return;
  }
  const labelName = res.contactName || res.phone || 'الرقم';
  openModal('تأكيد نتيجة الاتصال', `
    <div class="space-y-3 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 text-center space-y-1">
        <div class="font-extrabold text-sm">${escHtml(labelName)}</div>
        <div class="font-mono text-xs text-zinc-500" dir="ltr">${escHtml(res.phone || '')}</div>
      </div>
      <div class="text-center font-bold text-zinc-700 dark:text-zinc-200">هل ردّ العميل على المكالمة؟</div>
      <div class="grid grid-cols-2 gap-2">
        <button type="button" onclick="confirmManualCallAnswered()" class="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">نعم، تم الرد</button>
        <button type="button" onclick="dismissManualCallNoAnswer()" class="py-2.5 px-3 rounded-xl bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-bold">لم يرد</button>
      </div>
    </div>`);
  window._pendingManualCallConfirm = res;
}

function confirmManualCallAnswered() {
  const res = window._pendingManualCallConfirm;
  window._pendingManualCallConfirm = null;
  closeModal();
  if (res) routeAfterAnsweredClientCall(res);
}

function dismissManualCallNoAnswer() {
  const res = window._pendingManualCallConfirm;
  window._pendingManualCallConfirm = null;
  closeModal();
  if (res) {
    updateLatestRecentCallOutcome(res.phone, 'no_answer', 0, res.matchedClientId || '');
    if (typeof activeTab !== 'undefined' && activeTab === 'dialer') renderDialerContactsListOnly();
  }
}

function routeAfterAnsweredClientCall(res) {
  const matchedClient = findClientByPhoneMatch(res.phone)
    || (res.matchedClientId && appData && Array.isArray(appData.clients) ? appData.clients.find(c => c.id === res.matchedClientId) : null);

  updateLatestRecentCallOutcome(res.phone, 'answered', Number(res.durationSec) || 0, matchedClient ? matchedClient.id : '');

  if (matchedClient) {
    _answeredCallContext = {
      clientId: matchedClient.id,
      phone: res.phone,
      durationSec: Number(res.durationSec) || 0,
      atMs: Date.now()
    };
    if (typeof clearNavReturnStack === 'function') clearNavReturnStack();
    if (typeof openClientById === 'function') {
      openClientById(matchedClient.id);
    } else if (typeof openTab === 'function') {
      activeClientId = matchedClient.id;
      openTab('clients');
    }
    setTimeout(() => {
      const inp = document.getElementById('logText');
      if (inp) {
        inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inp.focus();
      }
    }, 120);
    return;
  }

  // New client not yet registered: open Client Registration modal pre-filled
  const leadMatch = findMarketingLeadByPhoneMatch(res.phone);
  const contactMatch = _deviceContacts.find(dc => phonesMatchLoose(dc.phone, res.phone));
  const bestName = res.contactName || (contactMatch && contactMatch.name) || (leadMatch && leadMatch.name) || '';
  const bestArea = (leadMatch && leadMatch.areaTag) || '';

  if (typeof clearNavReturnStack === 'function') clearNavReturnStack();
  if (typeof openTab === 'function') openTab('clients', true);
  if (typeof openAddClientModal === 'function') {
    openAddClientModal({
      prefillName: bestName,
      prefillPhone: res.phone || '',
      prefillArea: bestArea,
      afterAnsweredCall: true,
      callDurationSec: Number(res.durationSec) || 0
    });
  }
}

function clearAnsweredCallContextBadge(cid) {
  if (_answeredCallContext && _answeredCallContext.clientId === cid) {
    _answeredCallContext = null;
  }
}

function loadMoreDialerList() {
  _dialerLimit += 60;
  renderDialerContactsListOnly();
}

function renderDialerTab() {
  const sec = document.getElementById('tab-dialer');
  if (!sec) return;

  if (!_contactsLoaded && !_dialerPermStatus.contactsGranted) {
    refreshDialerPermissionsAndContacts(false);
  }

  const backLbl = typeof getCurrentReturnBackLabel === 'function' ? getCurrentReturnBackLabel('الرئيسية') : 'الرئيسية';

  sec.innerHTML = `
    <div class="flex items-center justify-between gap-2">
      <button type="button" onclick="goBackOrFallback(() => openTab('home'))" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> ${escHtml(backLbl)}
      </button>
      <h2 class="text-sm font-extrabold font-display flex items-center gap-1.5">
        <i data-lucide="phone" class="w-4 h-4 text-emerald-600"></i>
        <span>الهاتف وجهات الاتصال</span>
      </h2>
      <button type="button" onclick="refreshDialerPermissionsAndContacts(true)" title="تحديث جهات الاتصال" class="p-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-200 hover:text-emerald-600">
        <i data-lucide="refresh-cw" class="w-4 h-4"></i>
      </button>
    </div>

    <div class="grid grid-cols-2 gap-1.5 bg-zinc-200/70 dark:bg-zinc-800/80 p-1 rounded-2xl text-xs font-extrabold">
      <button type="button" onclick="setDialerMode('contacts')" class="py-2 rounded-xl flex items-center justify-center gap-1.5 transition ${_dialerMode === 'contacts' ? 'bg-white dark:bg-zinc-900 text-emerald-600 dark:text-emerald-400 shadow-sm' : 'text-zinc-600 dark:text-zinc-300'}">
        <i data-lucide="users" class="w-3.5 h-3.5"></i> جهات الاتصال والعملاء
      </button>
      <button type="button" onclick="setDialerMode('keypad')" class="py-2 rounded-xl flex items-center justify-center gap-1.5 transition ${_dialerMode === 'keypad' ? 'bg-white dark:bg-zinc-900 text-red-600 dark:text-red-400 shadow-sm' : 'text-zinc-600 dark:text-zinc-300'}">
        <i data-lucide="grid-3x3" class="w-3.5 h-3.5"></i> لوحة الأرقام (اتصال سريع)
      </button>
    </div>

    ${_dialerMode === 'keypad' ? renderDialerKeypadPanelHtml() : renderDialerContactsPanelHtml()}
  `;

  renderLucide(sec);
  if (_dialerMode === 'contacts') {
    renderDialerContactsListOnly();
  } else {
    updateKeypadDisplayUI(true);
  }
}

function renderDialerKeypadPanelHtml() {
  const keys = [
    ['1', ''], ['2', 'ABC'], ['3', 'DEF'],
    ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'],
    ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'],
    ['*', ''], ['0', '+'], ['#', '']
  ];
  return `
    <div class="bg-white dark:bg-zinc-900 rounded-3xl p-4 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-3">
      <div class="flex items-center gap-2 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-2xl px-3 py-2">
        <input id="dialerKeypadInput" type="tel" dir="ltr" value="${escAttr(_dialerNumber)}" oninput="onDialerNumberTyped(this.value)" placeholder="أدخل رقم الهاتف..."
          class="flex-1 bg-transparent text-xl font-mono font-extrabold text-center text-zinc-900 dark:text-white focus:outline-none" />
        <button type="button" onclick="dialerBackspace()" title="مسح" class="p-2 rounded-xl text-zinc-500 hover:text-red-600 hover:bg-zinc-200/70 dark:hover:bg-zinc-700">
          <i data-lucide="delete" class="w-5 h-5"></i>
        </button>
      </div>

      <div id="dialerKeypadMatchInfo" class="text-center min-h-[26px] flex items-center justify-center"></div>

      <div class="grid grid-cols-3 gap-2" dir="ltr">
        ${keys.map(([d, sub]) => `
          <button type="button" onclick="dialerAppendDigit('${d}')" ${d === '0' ? 'oncontextmenu="event.preventDefault();dialerAppendDigit(\'+\')"' : ''}
            class="h-14 rounded-2xl bg-zinc-50 dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 border border-zinc-200/80 dark:border-zinc-700 flex flex-col items-center justify-center active:scale-95 transition">
            <span class="text-xl font-extrabold font-mono text-zinc-900 dark:text-white leading-none">${d}</span>
            ${sub ? `<span class="text-[9px] font-bold tracking-widest text-zinc-400 mt-0.5">${sub}</span>` : ''}
          </button>`).join('')}
      </div>

      <div class="grid grid-cols-2 gap-2 pt-1">
        <button type="button" onclick="initiateDialerKeypadCall(true)"
          class="py-3 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition">
          <i data-lucide="phone-call" class="w-4 h-4"></i> اتصال بعميل
        </button>
        <button type="button" onclick="initiateDialerKeypadCall(false)"
          class="py-3 px-3 rounded-2xl bg-zinc-800 dark:bg-zinc-700 hover:opacity-90 text-white font-bold text-xs flex items-center justify-center gap-1.5 active:scale-95 transition">
          <i data-lucide="phone" class="w-4 h-4"></i> اتصال عادي
        </button>
      </div>
    </div>`;
}

function renderDialerContactsPanelHtml() {
  const filters = [
    { id: 'all', label: 'الكل' },
    { id: 'device', label: 'الهاتف' },
    { id: 'clients', label: 'العملاء' },
    { id: 'marketing', label: 'التسويق' },
    { id: 'recent', label: 'السجل' }
  ];
  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  const needContactsBanner = native && !_dialerPermStatus.contactsGranted;

  return `
    ${needContactsBanner ? `
      <div class="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-2xl p-3 flex items-center justify-between gap-2 text-xs">
        <div class="space-y-0.5 min-w-0">
          <div class="font-extrabold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
            <i data-lucide="contact" class="w-4 h-4 text-blue-600 shrink-0"></i>
            <span>عرض جميع جهات اتصال الهاتف</span>
          </div>
          <div class="text-[11px] text-blue-700 dark:text-blue-300">اسمح بصلاحية جهات الاتصال للبحث والاتصال بأي رقم محفوظ على هاتفك.</div>
        </div>
        <button type="button" onclick="refreshDialerPermissionsAndContacts(true)" class="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-[11px] shrink-0">
          تفعيل الآن
        </button>
      </div>` : ''}

    <div class="relative">
      <i data-lucide="search" class="w-4 h-4 text-zinc-400 absolute right-3 top-2.5 pointer-events-none"></i>
      <input id="dialerSearchInput" value="${escAttr(_dialerSearch)}" oninput="onDialerSearchInput(this.value)" placeholder="ابحث بالاسم أو الرقم..."
        class="w-full pr-9 pl-8 py-2 text-sm bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
      <button id="clearDialerSearchBtn" type="button" onclick="clearDialerSearch()" class="${_dialerSearch ? '' : 'hidden'} absolute left-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-zinc-400 hover:text-red-600"><i data-lucide="x" class="w-3.5 h-3.5"></i></button>
    </div>

    <div class="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
      ${filters.map(f => `
        <button type="button" onclick="setDialerFilter('${f.id}')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${_dialerFilter === f.id ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${f.label}</button>
      `).join('')}
    </div>

    <div id="dialerContactsListWrap" class="space-y-2"></div>
  `;
}

function renderDialerContactsListOnly() {
  const wrap = document.getElementById('dialerContactsListWrap');
  if (!wrap) return;

  const qRaw = String(_dialerSearch || '').trim();
  const qNorm = normalizeAr(qRaw);
  const qDigits = typeof toAsciiDigits === 'function' ? toAsciiDigits(qRaw).replace(/[^\d]/g, '') : '';

  if (_dialerFilter === 'recent') {
    const recents = getRecentDialerCalls().filter(r => {
      if (!qRaw) return true;
      const d = typeof toAsciiDigits === 'function' ? toAsciiDigits(r.phone || '').replace(/[^\d]/g, '') : '';
      return normalizeAr(r.name || '').includes(qNorm) || (qDigits && d.includes(qDigits));
    });
    wrap.innerHTML = recents.length ? recents.slice(0, _dialerLimit).map(r => {
      const outcomeBadge = r.outcome === 'answered'
        ? `<span class="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">تم الرد${r.durationSec ? ` (${r.durationSec}ث)` : ''}</span>`
        : (r.outcome === 'no_answer'
          ? '<span class="px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 text-[10px] font-bold">لم يرد</span>'
          : (r.isClientCall
            ? '<span class="px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-[10px] font-bold">عميل</span>'
            : '<span class="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[10px] font-bold">عادي</span>'));
      const hm = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(r.ts) : { displayHm: '' };
      return `
        <div onclick="openDialerCallChoiceModal('${escAttr(r.phone)}', '${escAttr(r.name)}', '${escAttr(r.clientId || '')}')"
          class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2.5 cursor-pointer hover:border-emerald-500 transition">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="text-xs font-extrabold truncate">${escHtml(r.name || r.phone)}</span>
              ${outcomeBadge}
            </div>
            <div class="text-[11px] text-zinc-500 flex items-center gap-2 mt-0.5">
              <span class="font-mono" dir="ltr">${escHtml(r.phone)}</span>
              ${hm.displayHm ? `<span dir="ltr">${escHtml(hm.displayHm)}</span>` : ''}
            </div>
          </div>
          <span class="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 flex items-center justify-center shrink-0">
            <i data-lucide="phone-outgoing" class="w-4 h-4"></i>
          </span>
        </div>`;
    }).join('') : '<div class="text-center py-8 text-xs text-zinc-400">لا توجد مكالمات مسجلة في السجل بعد</div>';
    renderLucide(wrap);
    return;
  }

  let pool = buildUnifiedDialerDirectory();
  if (_dialerFilter === 'clients') pool = pool.filter(x => x.source === 'client');
  else if (_dialerFilter === 'device') pool = pool.filter(x => x.source === 'device');
  else if (_dialerFilter === 'marketing') pool = pool.filter(x => x.source === 'marketing');

  if (qRaw) {
    pool = pool.filter(item => {
      const pDigits = typeof toAsciiDigits === 'function' ? toAsciiDigits(item.phone || '').replace(/[^\d]/g, '') : '';
      return normalizeAr(`${item.name} ${item.sub}`).includes(qNorm) || (qDigits && pDigits.includes(qDigits));
    });
  }

  const visible = pool.slice(0, _dialerLimit);
  const remaining = pool.length - visible.length;

  const srcBadge = (item) => {
    if (item.source === 'client' || item.clientId) {
      return '<span class="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900 text-[9px] font-bold">عميل مسجل</span>';
    }
    if (item.source === 'marketing') {
      return '<span class="px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-900 text-[9px] font-bold">تسويق</span>';
    }
    return '<span class="px-1.5 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[9px] font-bold">هاتف</span>';
  };

  let html = visible.length ? visible.map(item => `
    <div onclick="openDialerCallChoiceModal('${escAttr(item.phone)}', '${escAttr(item.name)}', '${escAttr(item.clientId || '')}')"
      class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2.5 cursor-pointer hover:border-emerald-500 active:scale-[0.99] transition">
      <div class="flex items-center gap-2.5 min-w-0 flex-1">
        <div class="w-10 h-10 rounded-xl ${item.clientId ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'} font-extrabold text-sm flex items-center justify-center shrink-0">
          ${escHtml((item.name || '?').trim().charAt(0))}
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="text-xs font-extrabold truncate">${escHtml(item.name)}</span>
            ${srcBadge(item)}
          </div>
          <div class="text-[11px] text-zinc-500 flex items-center gap-2 mt-0.5">
            <span class="font-mono" dir="ltr">${escHtml(item.phone)}</span>
            <span class="truncate text-zinc-400">• ${escHtml(item.sub)}</span>
          </div>
        </div>
      </div>
      <span class="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-sm">
        <i data-lucide="phone" class="w-4 h-4"></i>
      </span>
    </div>`).join('') : `
    <div class="text-center py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 space-y-2.5 text-xs">
      <div class="text-zinc-500 font-bold">لا توجد نتائج مطابقة</div>
      ${qDigits && qDigits.length >= 4 ? `
        <button type="button" onclick="openDialerCallChoiceModal('${escAttr(qRaw)}', '', '')" class="bg-emerald-600 text-white px-4 py-2 rounded-xl font-extrabold inline-flex items-center gap-1.5">
          <i data-lucide="phone" class="w-3.5 h-3.5"></i> اتصال بالرقم ${escHtml(qRaw)}
        </button>` : ''}
    </div>`;

  if (remaining > 0) {
    html += `<button type="button" onclick="loadMoreDialerList()" class="w-full py-2.5 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-extrabold text-emerald-600">عرض المزيد (متبقي ${remaining})</button>`;
  }

  wrap.innerHTML = html;
  renderLucide(wrap);
}
