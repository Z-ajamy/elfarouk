/* ==================== MARKETING QUICK LEAD CAPTURE ==================== */

let _mktFilter = 'new';
let _mktRec = {
  isNative: false,
  nativeActive: false,
  nativeAudio: null,
  recorder: null,
  stream: null,
  chunks: [],
  timer: null,
  seconds: 0,
  blob: null,
  mimeType: 'audio/webm',
  previewUrl: ''
};

function resetMarketingRecorderState() {
  if (_mktRec.timer) {
    clearInterval(_mktRec.timer);
    _mktRec.timer = null;
  }
  if (_mktRec.nativeActive) {
    const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
    if (native && native.stopNativeAudioRecord) {
      native.stopNativeAudioRecord({ discard: true }).catch(e => handleAppError('marketing.discardNativeRec', e, { silent: true }));
    }
  }
  if (_mktRec.recorder && _mktRec.recorder.state !== 'inactive') {
    try { _mktRec.recorder.stop(); } catch (e) { handleAppError('marketing.stopRecorder', e, { silent: true }); }
  }
  if (_mktRec.stream) {
    try { _mktRec.stream.getTracks().forEach(t => t.stop()); } catch (e) { handleAppError('marketing.stopTracks', e, { silent: true }); }
  }
  if (_mktRec.previewUrl && _mktRec.previewUrl.startsWith('blob:')) {
    try { URL.revokeObjectURL(_mktRec.previewUrl); } catch (e) { handleAppError('marketing.revokePreview', e, { silent: true }); }
  }
  _mktRec = {
    isNative: false,
    nativeActive: false,
    nativeAudio: null,
    recorder: null,
    stream: null,
    chunks: [],
    timer: null,
    seconds: 0,
    blob: null,
    mimeType: 'audio/webm',
    previewUrl: ''
  };
}

function getMarketingLeadStatusMeta(status) {
  const map = {
    new: { label: 'بانتظار المكتب', cls: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800', icon: 'clock' },
    converted: { label: 'تم التحويل لعميل', cls: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800', icon: 'check-circle-2' },
    archived: { label: 'مؤرشف', cls: 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700', icon: 'archive' }
  };
  return map[status] || map.new;
}

function setMarketingFilter(f) {
  _mktFilter = f || 'new';
  renderMarketingTab();
}

function renderMarketingTab() {
  const wrap = document.getElementById('tab-marketing');
  if (!wrap) return;
  const leads = Array.isArray(appData.marketingLeads) ? appData.marketingLeads : [];
  const q = normalizeAr((document.getElementById('mktSearch') && document.getElementById('mktSearch').value) || '');

  const newCount = leads.filter(l => (l.status || 'new') === 'new').length;
  const convCount = leads.filter(l => l.status === 'converted').length;

  const filtered = leads
    .filter(l => {
      const st = l.status || 'new';
      if (_mktFilter === 'new' && st !== 'new') return false;
      if (_mktFilter === 'converted' && st !== 'converted') return false;
      if (!q) return true;
      const blob = normalizeAr([
        l.name || '',
        ...(Array.isArray(l.phones) ? l.phones : [l.phone || '']),
        l.notes || '',
        l.areaTag || ''
      ].join(' '));
      return blob.includes(q);
    })
    .slice()
    .sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

  const filterBtns = [
    { id: 'new', label: `قائمة الاتصال (${newCount})` },
    { id: 'converted', label: `محوّل (${convCount})` },
    { id: 'all', label: `الكل (${leads.length})` }
  ].map(b => {
    const active = _mktFilter === b.id;
    return `<button onclick="setMarketingFilter('${b.id}')" class="px-3 py-1.5 rounded-xl text-[11px] font-bold transition border ${active ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${escHtml(b.label)}</button>`;
  }).join('');

  const cardsHtml = filtered.length ? filtered.map(lead => renderMarketingLeadCardHtml(lead)).join('') : `
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-6 text-center border border-zinc-200 dark:border-zinc-800 space-y-2">
      <div class="w-11 h-11 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 mx-auto flex items-center justify-center">
        <i data-lucide="megaphone" class="w-5 h-5"></i>
      </div>
      <div class="text-sm font-extrabold">لا توجد أرقام تسويق في هذه القائمة</div>
      <p class="text-xs text-zinc-500">سجّل رقم الهاتف والملاحظة الصوتية في ثوانٍ أثناء المكالمة، ثم حوّله لعميل متكامل بالمكتب لاحقاً.</p>
    </div>`;

  const prevSearchVal = document.getElementById('mktSearch') ? document.getElementById('mktSearch').value : '';
  wrap.innerHTML = `
    <div class="bg-gradient-to-l from-red-600 to-zinc-900 text-white rounded-2xl p-4 shadow-sm flex items-center justify-between gap-3">
      <div class="space-y-1 min-w-0">
        <div class="flex items-center gap-1.5 text-sm font-extrabold font-display">
          <i data-lucide="megaphone" class="w-4 h-4 text-red-200 shrink-0"></i>
          <span>التسويق الميداني السريع</span>
        </div>
        <p class="text-[11px] text-zinc-200 leading-relaxed">احفظ رقم أو أكثر مع تسجيل صوتي للمكالمة بسرعة، ثم حوّلهم لعملاء بضغطة زر في المكتب.</p>
      </div>
      <button onclick="openQuickMarketingModal()" class="shrink-0 bg-white text-red-700 hover:bg-red-50 px-3.5 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shadow">
        <i data-lucide="plus" class="w-4 h-4"></i> تسجيل جديد
      </button>
    </div>

    <div class="flex flex-col sm:flex-row gap-2 sm:items-center sm:justify-between">
      <div class="flex items-center gap-1.5 overflow-x-auto no-scrollbar">${filterBtns}</div>
      <div class="relative flex-1 sm:max-w-xs">
        <i data-lucide="search" class="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-2.5"></i>
        <input id="mktSearch" value="${escAttr(prevSearchVal)}" oninput="renderMarketingTab()" placeholder="بحث بالرقم أو الاسم أو المنطقة..." class="w-full pr-9 pl-3 py-2 text-xs bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl" />
      </div>
    </div>

    <div id="mktLeadsList" class="space-y-3">${cardsHtml}</div>
  `;

  renderLucide(wrap);
  hydrateMarketingAudioPlayers();
}

function renderMarketingLeadCardHtml(lead) {
  const phones = Array.isArray(lead.phones) && lead.phones.length ? lead.phones : (lead.phone ? [lead.phone] : []);
  const stMeta = getMarketingLeadStatusMeta(lead.status || 'new');
  const timeInfo = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(lead.createdAtUtc || lead.createdAt) : { isoDate: '', hhmm24: '' };
  const audioLogs = Array.isArray(lead.audioLogs) ? lead.audioLogs : [];

  const phoneChips = phones.map(p => {
    const cleanP = escAttr(p);
    return `
      <div class="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/80 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs">
        <span class="font-bold font-mono select-all" dir="ltr">${escHtml(p)}</span>
        <a href="tel:${cleanP}" title="اتصال" class="p-1 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg">
          <i data-lucide="phone-call" class="w-3.5 h-3.5"></i>
        </a>
        <button onclick="openWhatsAppBusiness('${cleanP}', '')" title="واتساب بيزنس" class="p-1 text-green-600 hover:bg-green-50 dark:hover:bg-green-950/40 rounded-lg">
          <i data-lucide="message-circle" class="w-3.5 h-3.5"></i>
        </button>
      </div>`;
  }).join('');

  const audioHtml = audioLogs.length ? `
    <div class="space-y-1.5 pt-1">
      ${audioLogs.map((a, idx) => {
        const aTime = typeof formatUtcOrMsToLocalHm === 'function' ? formatUtcOrMsToLocalHm(a.createdAtUtc || a.createdAt) : { displayHm: '' };
        const audioCardObj = {
          kind: 'audio',
          id: a.id || `ma_${idx}`,
          name: a.name || `تسجيل ${idx + 1}`,
          filePath: a.audioFilePath || null,
          blobKey: a.audioBlobKey || null,
          mimeType: a.audioMimeType || 'audio/mp4',
          durationSec: a.durationSec || 0,
          size: a.size || 0
        };
        const modernCard = typeof renderModernAudioCardHtml === 'function'
          ? renderModernAudioCardHtml(audioCardObj, `mktAud_${escAttr(lead.id)}_${idx}`)
          : `<div class="text-xs text-zinc-500 p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800">تسجيل صوتي ${idx + 1}</div>`;
        return `
          <div class="space-y-1">
            <div class="flex items-center justify-between text-[10px] text-zinc-500 px-1">
              <span class="font-bold flex items-center gap-1 text-red-600 dark:text-red-400">
                <i data-lucide="mic" class="w-3 h-3"></i> تسجيل صوتي ${idx + 1}
              </span>
              <span dir="ltr">${escHtml(aTime.displayHm || '')}</span>
            </div>
            ${modernCard}
            ${a.note ? `<div class="text-[11px] text-zinc-700 dark:text-zinc-200 px-1">${escHtml(a.note)}</div>` : ''}
          </div>`;
      }).join('')}
    </div>` : '';

  const actionFooter = lead.status === 'converted' && lead.convertedClientId
    ? `<button onclick="openClientById('${escAttr(lead.convertedClientId)}')" class="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5">
         <i data-lucide="external-link" class="w-3.5 h-3.5"></i> فتح ملف العميل
       </button>`
    : `<button onclick="openConvertMarketingLeadModal('${escAttr(lead.id)}')" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2 px-3 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm">
         <i data-lucide="user-plus" class="w-3.5 h-3.5"></i> تحويل إلى عميل كامل
       </button>`;

  return `
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 space-y-0.5">
          <div class="font-extrabold text-sm truncate">${escHtml(lead.name || (phones[0] ? `عميل تسويق (${phones[0]})` : 'رقم تسويق بدون اسم'))}</div>
          <div class="flex items-center gap-2 text-[10px] text-zinc-500 flex-wrap">
            <span class="flex items-center gap-1" dir="ltr"><i data-lucide="clock" class="w-3 h-3"></i> ${escHtml(timeInfo.displayHm || timeInfo.isoDate || '')}</span>
            ${lead.areaTag ? `<span class="flex items-center gap-1 text-zinc-600 dark:text-zinc-300 font-bold"><i data-lucide="map-pin" class="w-3 h-3 text-red-500"></i> ${escHtml(lead.areaTag)}</span>` : ''}
          </div>
        </div>
        <span class="px-2 py-0.5 rounded-lg text-[10px] font-extrabold border shrink-0 flex items-center gap-1 ${stMeta.cls}">
          <i data-lucide="${stMeta.icon}" class="w-3 h-3"></i> ${stMeta.label}
        </span>
      </div>

      ${phoneChips ? `<div class="flex flex-wrap gap-1.5">${phoneChips}</div>` : ''}
      ${lead.notes ? `<p class="text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-zinc-800/50 p-2.5 rounded-xl border border-zinc-100 dark:border-zinc-800 whitespace-pre-wrap">${escHtml(lead.notes)}</p>` : ''}
      ${audioHtml}

      <div class="flex items-center gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800">
        ${actionFooter}
        <button onclick="openAddMarketingVoiceModal('${escAttr(lead.id)}')" title="إضافة تسجيل صوتي إضافي" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="mic" class="w-4 h-4"></i>
        </button>
        <button onclick="openQuickMarketingModal('${escAttr(lead.id)}')" title="تعديل" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="edit-3" class="w-4 h-4"></i>
        </button>
        <button onclick="deleteMarketingLead('${escAttr(lead.id)}')" title="حذف" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500 hover:text-red-600 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>
    </div>`;
}

async function hydrateMarketingAudioPlayers() {
  const wrap = document.getElementById('mktLeadsList');
  if (wrap && typeof hydrateClientAudioElements === 'function') {
    await hydrateClientAudioElements(wrap);
  }
}

function openQuickMarketingModal(editLeadId = null) {
  resetMarketingRecorderState();
  const lead = editLeadId ? (appData.marketingLeads || []).find(l => l.id === editLeadId) : null;
  const initialPhones = lead && Array.isArray(lead.phones) && lead.phones.length ? lead.phones : [''];

  openModal(lead ? 'تعديل سجل تسويق' : 'تسجيل رقم تسويق سريع', `
    <div class="space-y-3 text-xs">
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <label class="font-bold text-zinc-600 dark:text-zinc-300">أرقام الهاتف *</label>
          <button type="button" onclick="addMarketingPhoneInputRow()" class="text-[11px] font-bold text-red-600 flex items-center gap-1">
            <i data-lucide="plus" class="w-3.5 h-3.5"></i> رقم إضافي
          </button>
        </div>
        <div id="mktPhoneRows" class="space-y-1.5">
          ${initialPhones.map((p, idx) => renderMarketingPhoneInputHtml(p, idx === 0)).join('')}
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input id="mktLeadName" value="${escAttr((lead && lead.name) || '')}" placeholder="اسم مبدئي للعميل (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold" />
        <input id="mktLeadArea" value="${escAttr((lead && lead.areaTag) || '')}" placeholder="المنطقة / الموقع (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>

      <textarea id="mktLeadNotes" rows="2" placeholder="تفاصيل المكالمة أو الطلب باختصار..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml((lead && lead.notes) || '')}</textarea>

      <div class="bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-3 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="font-bold flex items-center gap-1.5"><i data-lucide="mic" class="w-4 h-4 text-red-600"></i> ملاحظة صوتية ${lead ? '(إضافة تسجيل جديد)' : '(اختياري)'}</span>
          <span id="mktRecTimer" class="font-mono text-[11px] font-bold text-zinc-500">00:00</span>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" id="mktRecBtn" onclick="toggleMarketingVoiceRecording()" class="flex-1 py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold flex items-center justify-center gap-1.5">
            <i data-lucide="mic" class="w-4 h-4"></i> ابدأ التسجيل الصوتي
          </button>
          <label class="py-2.5 px-3 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer flex items-center gap-1">
            <i data-lucide="upload" class="w-3.5 h-3.5"></i> ملف
            <input type="file" accept="audio/*" class="hidden" onchange="onMarketingAudioFileChosen(event)" />
          </label>
        </div>
        <div id="mktRecPreviewWrap" class="hidden space-y-1.5">
          <div id="mktRecPreviewCardBox"></div>
        </div>
      </div>

      <button onclick="saveMarketingLead('${escAttr(editLeadId || '')}')" class="w-full bg-zinc-900 dark:bg-red-600 hover:opacity-95 text-white py-3 rounded-xl font-extrabold flex items-center justify-center gap-1.5 shadow">
        <i data-lucide="check" class="w-4 h-4"></i> ${lead ? 'حفظ تعديلات السجل' : 'حفظ سجل التسويق'}
      </button>
    </div>
  `);
}

function renderMarketingPhoneInputHtml(val = '', isFirst = false) {
  return `
    <div class="flex items-center gap-1.5 mkt-phone-row">
      <input type="tel" dir="ltr" value="${escAttr(val)}" placeholder="01xxxxxxxxx" class="flex-1 p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-right mkt-phone-input" />
      ${!isFirst ? `<button type="button" onclick="this.parentElement.remove()" class="p-2 text-zinc-400 hover:text-red-600"><i data-lucide="x" class="w-4 h-4"></i></button>` : ''}
    </div>`;
}

function addMarketingPhoneInputRow() {
  const box = document.getElementById('mktPhoneRows');
  if (!box) return;
  box.insertAdjacentHTML('beforeend', renderMarketingPhoneInputHtml('', false));
  renderLucide(box);
}

function openAddMarketingVoiceModal(leadId) {
  openQuickMarketingModal(leadId);
}

function updateMarketingRecTimerUi() {
  const el = document.getElementById('mktRecTimer');
  if (!el) return;
  const mm = String(Math.floor(_mktRec.seconds / 60)).padStart(2, '0');
  const ss = String(_mktRec.seconds % 60).padStart(2, '0');
  el.textContent = `${mm}:${ss}`;
}

function renderMarketingRecPreviewCard(audioObj) {
  const wrap = document.getElementById('mktRecPreviewWrap');
  const box = document.getElementById('mktRecPreviewCardBox');
  if (!wrap || !box) return;
  if (!audioObj) {
    box.innerHTML = '';
    wrap.classList.add('hidden');
    return;
  }
  box.innerHTML = typeof renderModernAudioCardHtml === 'function'
    ? renderModernAudioCardHtml(audioObj, 'mktRecPreviewAud', { removeExpr: 'clearMarketingRecordedAudio()' })
    : `<div class="text-xs font-bold text-zinc-600 p-2">تم تجهيز التسجيل الصوتي</div>`;
  wrap.classList.remove('hidden');
  renderLucide(wrap);
  if (typeof hydrateClientAudioElements === 'function') {
    hydrateClientAudioElements(wrap);
  }
}

function resetMarketingRecButtonUi(label = 'إعادة التسجيل الصوتي') {
  const btn = document.getElementById('mktRecBtn');
  if (!btn) return;
  btn.innerHTML = `<i data-lucide="mic" class="w-4 h-4"></i> ${label}`;
  btn.classList.remove('bg-zinc-900', 'animate-pulse');
  btn.classList.add('bg-red-600');
  renderLucide(btn);
}

async function stopNativeMarketingRecording() {
  if (_mktRec.timer) { clearInterval(_mktRec.timer); _mktRec.timer = null; }
  _mktRec.nativeActive = false;
  resetMarketingRecButtonUi('إعادة التسجيل الصوتي');
  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  if (!native || !native.stopNativeAudioRecord) return;
  try {
    const res = await native.stopNativeAudioRecord({ discard: false });
    if (!res || res.cancelled || res.empty || !res.filePath) {
      showToast('التسجيل قصير جداً أو لم يلتقط صوتاً');
      return;
    }
    _mktRec.isNative = true;
    _mktRec.nativeAudio = {
      id: res.id || uid('maud'),
      audioFilePath: res.filePath,
      audioBlobKey: '',
      audioMimeType: res.mimeType || 'audio/mp4',
      durationSec: Number(res.durationSec) || _mktRec.seconds || 1,
      size: Number(res.size) || 0,
      note: ''
    };
    renderMarketingRecPreviewCard({
      kind: 'audio',
      id: _mktRec.nativeAudio.id,
      filePath: res.filePath,
      mimeType: _mktRec.nativeAudio.audioMimeType,
      durationSec: _mktRec.nativeAudio.durationSec,
      size: _mktRec.nativeAudio.size,
      _draftUrl: res.streamUrl || ''
    });
  } catch (err) {
    handleAppError('marketing.stopNativeRec', err, { userMessage: 'تعذر حفظ التسجيل الصوتي' });
  }
}

async function toggleMarketingVoiceRecording() {
  const btn = document.getElementById('mktRecBtn');
  if (_mktRec.nativeActive) {
    await stopNativeMarketingRecording();
    return;
  }
  if (_mktRec.recorder && _mktRec.recorder.state === 'recording') {
    try {
      if (typeof _mktRec.recorder.requestData === 'function') _mktRec.recorder.requestData();
      _mktRec.recorder.stop();
    } catch (e) { handleAppError('marketing.stopRecBtn', e, { silent: true }); }
    return;
  }

  const native = typeof getNativePlugin === 'function' ? getNativePlugin() : null;
  if (native && native.startNativeAudioRecord) {
    try {
      resetMarketingRecorderState();
      const started = await native.startNativeAudioRecord();
      if (started && started.started) {
        _mktRec.isNative = true;
        _mktRec.nativeActive = true;
        _mktRec.seconds = 0;
        updateMarketingRecTimerUi();
        _mktRec.timer = setInterval(() => {
          _mktRec.seconds += 1;
          updateMarketingRecTimerUi();
          if (_mktRec.seconds >= 180) stopNativeMarketingRecording();
        }, 1000);
        if (btn) {
          btn.innerHTML = '<i data-lucide="square" class="w-4 h-4"></i> إيقاف التسجيل الآن';
          btn.classList.remove('bg-red-600');
          btn.classList.add('bg-zinc-900', 'animate-pulse');
          renderLucide(btn);
        }
        return;
      }
    } catch (nativeErr) {
      const msg = String((nativeErr && nativeErr.message) || nativeErr || '');
      if (msg.includes('صلاحية')) return showToast(msg);
      handleAppError('marketing.startNativeRec', nativeErr, { silent: true });
    }
  }

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
    showToast('التسجيل المباشر غير مدعوم في هذا المتصفح — يمكنك اختيار ملف صوتي');
    return;
  }

  try {
    resetMarketingRecorderState();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
      .find(m => MediaRecorder.isTypeSupported(m)) || '';
    const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    _mktRec.stream = stream;
    _mktRec.recorder = recorder;
    _mktRec.mimeType = mime || recorder.mimeType || 'audio/webm';
    _mktRec.chunks = [];
    _mktRec.seconds = 0;

    recorder.ondataavailable = ev => {
      if (ev.data && ev.data.size > 0) _mktRec.chunks.push(ev.data);
    };
    recorder.onstop = () => {
      if (_mktRec.timer) { clearInterval(_mktRec.timer); _mktRec.timer = null; }
      if (_mktRec.stream) {
        try { _mktRec.stream.getTracks().forEach(t => t.stop()); } catch (e) { handleAppError('marketing.streamStop', e, { silent: true }); }
        _mktRec.stream = null;
      }
      resetMarketingRecButtonUi('إعادة التسجيل الصوتي');
      if (_mktRec.chunks.length) {
        _mktRec.blob = new Blob(_mktRec.chunks, { type: _mktRec.mimeType });
        if (_mktRec.blob.size > 0) {
          _mktRec.previewUrl = URL.createObjectURL(_mktRec.blob);
          renderMarketingRecPreviewCard({
            kind: 'audio',
            id: 'mkt_rec_tmp',
            mimeType: _mktRec.mimeType,
            durationSec: _mktRec.seconds || 1,
            size: _mktRec.blob.size,
            _draftUrl: _mktRec.previewUrl
          });
        } else {
          showToast('التسجيل قصير جداً أو لم يلتقط صوتاً');
        }
      } else {
        showToast('التسجيل قصير جداً أو لم يلتقط صوتاً');
      }
    };

    recorder.start(500);
    _mktRec.timer = setInterval(() => {
      _mktRec.seconds += 1;
      updateMarketingRecTimerUi();
      if (_mktRec.seconds >= 180) {
        try { recorder.stop(); } catch (e) { handleAppError('marketing.capStop', e, { silent: true }); }
      }
    }, 1000);

    if (btn) {
      btn.innerHTML = '<i data-lucide="square" class="w-4 h-4"></i> إيقاف التسجيل الآن';
      btn.classList.remove('bg-red-600');
      btn.classList.add('bg-zinc-900', 'animate-pulse');
      renderLucide(btn);
    }
  } catch (err) {
    resetMarketingRecButtonUi('ابدأ التسجيل الصوتي');
    handleAppError('marketing.toggleVoiceRec', err, { userMessage: 'تعذر الوصول للميكروفون — تأكد من منح الصلاحية' });
  }
}

function onMarketingAudioFileChosen(ev) {
  const f = ev && ev.target && ev.target.files ? ev.target.files[0] : null;
  if (!f) return;
  resetMarketingRecorderState();
  _mktRec.blob = f;
  _mktRec.mimeType = f.type || 'audio/mpeg';
  _mktRec.previewUrl = URL.createObjectURL(f);
  renderMarketingRecPreviewCard({
    kind: 'audio',
    id: 'mkt_file_tmp',
    mimeType: _mktRec.mimeType,
    durationSec: 0,
    size: f.size || 0,
    _draftUrl: _mktRec.previewUrl
  });
}

function clearMarketingRecordedAudio() {
  if (_mktRec.nativeAudio && _mktRec.nativeAudio.audioFilePath && typeof deleteMediaBinaryFiles === 'function') {
    deleteMediaBinaryFiles({ filePath: _mktRec.nativeAudio.audioFilePath }).catch(e => handleAppError('marketing.deleteNativePreview', e, { silent: true }));
  }
  resetMarketingRecorderState();
  renderMarketingRecPreviewCard(null);
  const timer = document.getElementById('mktRecTimer');
  if (timer) timer.textContent = '00:00';
}

async function saveMarketingLead(editLeadId = '') {
  return runSingleFlight('mkt:saveLead', async () => {
    if (_mktRec.nativeActive || (_mktRec.recorder && _mktRec.recorder.state === 'recording')) {
      showToast('أوقف التسجيل الصوتي أولاً قبل الحفظ');
      return;
    }

    const phoneInputs = Array.from(document.querySelectorAll('.mkt-phone-input'));
    const rawPhones = phoneInputs.map(el => toAsciiDigits(el.value || '').trim()).filter(Boolean);
    const uniquePhones = Array.from(new Set(rawPhones));
    if (!uniquePhones.length) {
      showToast('أدخل رقم هاتف واحد على الأقل');
      return;
    }

    const name = trimOf('mktLeadName');
    const areaTag = trimOf('mktLeadArea');
    const notes = trimOf('mktLeadNotes');
    const stamp = nextHlcStamp();

    let newAudioEntry = null;
    if (_mktRec.nativeAudio && _mktRec.nativeAudio.audioFilePath) {
      newAudioEntry = {
        ..._mktRec.nativeAudio,
        createdAt: stamp.hlcMs,
        createdAtUtc: stamp.utcIso,
        hlcMs: stamp.hlcMs,
        hlcCounter: stamp.hlcCounter,
        deviceId: stamp.deviceId
      };
    } else if (_mktRec.blob) {
      const ext = (_mktRec.mimeType || '').includes('mp4') ? 'm4a' : ((_mktRec.mimeType || '').includes('mpeg') ? 'mp3' : 'webm');
      const aId = uid('maud');
      const blobKey = `mkt_${aId}.${ext}`;
      const saved = await saveMediaBinary(blobKey, _mktRec.blob, ext, 'audio');
      if (!saved || !saved.verified) {
        throw createTypedError('IO_VERIFICATION_FAILED', 'Marketing audio write failed verification', 'فشل التحقق من حفظ التسجيل الصوتي');
      }
      newAudioEntry = {
        id: aId,
        audioFilePath: saved.filePath || null,
        audioBlobKey: saved.blobKey || blobKey,
        audioMimeType: _mktRec.mimeType || 'audio/webm',
        durationSec: _mktRec.seconds || 0,
        note: '',
        createdAt: stamp.hlcMs,
        createdAtUtc: stamp.utcIso,
        hlcMs: stamp.hlcMs,
        hlcCounter: stamp.hlcCounter,
        deviceId: stamp.deviceId
      };
    }

    if (!Array.isArray(appData.marketingLeads)) appData.marketingLeads = [];
    if (editLeadId) {
      const lead = appData.marketingLeads.find(l => l.id === editLeadId);
      if (!lead) return;
      lead.phones = uniquePhones;
      lead.phone = uniquePhones[0];
      lead.name = name;
      lead.areaTag = areaTag;
      lead.notes = notes;
      lead.updatedAt = stamp.hlcMs;
      if (!Array.isArray(lead.audioLogs)) lead.audioLogs = [];
      if (newAudioEntry) lead.audioLogs.push(newAudioEntry);
    } else {
      appData.marketingLeads.push({
        id: uid('mkt'),
        name,
        phone: uniquePhones[0],
        phones: uniquePhones,
        areaTag,
        notes,
        audioLogs: newAudioEntry ? [newAudioEntry] : [],
        status: 'new',
        convertedClientId: null,
        convertedAt: null,
        createdAt: stamp.hlcMs,
        createdAtUtc: stamp.utcIso,
        hlcMs: stamp.hlcMs,
        hlcCounter: stamp.hlcCounter,
        deviceId: stamp.deviceId,
        updatedAt: stamp.hlcMs
      });
    }

    saveData('marketingLeads');
    resetMarketingRecorderState();
    closeModal();
    renderMarketingTab();
    showToast(editLeadId ? 'تم تحديث سجل التسويق' : 'تم حفظ الرقم والتسجيل في قائمة التسويق');
  }).catch(err => {
    handleAppError('marketing.saveMarketingLead', err, { userMessage: err && err.userMessage ? err.userMessage : 'تعذر حفظ سجل التسويق' });
  });
}

function openConvertMarketingLeadModal(leadId) {
  const lead = (appData.marketingLeads || []).find(l => l.id === leadId);
  if (!lead) return;
  const phones = Array.isArray(lead.phones) && lead.phones.length ? lead.phones : (lead.phone ? [lead.phone] : []);
  const prodCatHtml = typeof renderCatalogPickerField === 'function' ? renderCatalogPickerField({
    id: 'convProdPick',
    value: '',
    title: 'المنتج المطلوب (اختياري)',
    placeholder: 'اختر المنتج من الكتالوج (اختياري)...'
  }) : '';

  openModal('تحويل سجل التسويق إلى عميل كامل', `
    <div class="space-y-3 text-xs">
      <div class="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl p-2.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
        سيتم إنشاء العميل بالحالة الافتراضية «متابعة» مع ترحيل كافة التسجيلات الصوتية (${(lead.audioLogs || []).length}) والملاحظات وسجل الإنشاء بالساعة والدقيقة.
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">اسم العميل الكامل *</label>
        <input id="convClientName" value="${escAttr(lead.name || '')}" placeholder="مثلاً: م. كريم مصطفى / كافيه..." class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-bold" />
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">رقم الهاتف الأساسي *</label>
          <input id="convClientPhone" dir="ltr" value="${escAttr(phones[0] || '')}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-right" />
        </div>
        <div>
          <label class="block text-[11px] font-bold text-zinc-500 mb-1">أرقام إضافية (اختياري)</label>
          <input id="convClientPhone2" dir="ltr" value="${escAttr(phones.slice(1).join(' / '))}" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl font-mono text-right" />
        </div>
      </div>
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">المنطقة / رابط اللوكيشن</label>
        <input id="convClientArea" value="${escAttr(lead.areaTag || '')}" placeholder="مثلاً: التجمع الخامس أو رابط Google Maps" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl" />
      </div>
      ${prodCatHtml ? `<div><label class="block text-[11px] font-bold text-zinc-500 mb-1">المنتج المطلوب</label>${prodCatHtml}</div>` : ''}
      <div>
        <label class="block text-[11px] font-bold text-zinc-500 mb-1">تفاصيل وملاحظات البداية</label>
        <textarea id="convClientNotes" rows="3" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${escHtml(lead.notes || '')}</textarea>
      </div>
      <button onclick="confirmConvertMarketingLead('${escAttr(lead.id)}')" class="w-full bg-red-600 hover:bg-red-700 text-white py-3 rounded-xl font-extrabold flex items-center justify-center gap-1.5 shadow">
        <i data-lucide="user-check" class="w-4 h-4"></i> تأكيد التحويل وفتح ملف العميل
      </button>
    </div>
  `);
}

function confirmConvertMarketingLead(leadId) {
  const lead = (appData.marketingLeads || []).find(l => l.id === leadId);
  if (!lead) return;
  const name = trimOf('convClientName');
  const phone = toAsciiDigits(trimOf('convClientPhone'));
  const phone2 = toAsciiDigits(trimOf('convClientPhone2'));
  const area = trimOf('convClientArea');
  const notes = trimOf('convClientNotes');
  const prodEl = document.getElementById('convProdPick');
  const prodId = prodEl ? prodEl.value : '';
  const prodNode = prodId ? (appData.nodes || []).find(n => n.id === prodId) : null;

  if (!name) return showToast('اكتب اسم العميل الكامل');
  if (!phone) return showToast('رقم الهاتف مطلوب');

  const stamp = nextHlcStamp();
  const isMapUrl = /^https?:\/\//i.test(area);
  const fullPhoneStr = phone2 ? `${phone} | ${phone2}` : phone;
  const newClientId = uid('c');
  const initialLogs = [
    {
      id: uid('lg'),
      type: 'created',
      isInitialCreationLog: true,
      title: 'تم إنشاء العميل (محوّل من التسويق السريع)',
      text: `تم تحويل الرقم من قسم التسويق وتحديد الحالة الافتراضية «متابعة».${prodNode ? ` المنتج المهتم به: ${prodNode.name}.` : ''}${phone2 ? ` أرقام إضافية: ${phone2}.` : ''}`,
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso,
      hlcMs: stamp.hlcMs,
      hlcCounter: stamp.hlcCounter,
      deviceId: stamp.deviceId
    }
  ];

  if (notes) {
    const s2 = nextHlcStamp();
    initialLogs.push({
      id: uid('lg'),
      type: 'text',
      title: 'ملاحظات مكالمة التسويق',
      text: notes,
      createdAt: s2.hlcMs,
      createdAtUtc: s2.utcIso,
      hlcMs: s2.hlcMs,
      hlcCounter: s2.hlcCounter,
      deviceId: s2.deviceId
    });
  }

  (lead.audioLogs || []).forEach((a, i) => {
    const sa = nextHlcStamp();
    const audObj = {
      kind: 'audio',
      id: a.id || uid('aud'),
      name: a.name || `تسجيل تسويق ${i + 1}`,
      filePath: a.audioFilePath || null,
      blobKey: a.audioBlobKey || null,
      mimeType: a.audioMimeType || 'audio/mp4',
      durationSec: a.durationSec || 0,
      size: a.size || 0
    };
    initialLogs.push({
      id: uid('lg'),
      type: 'audio',
      title: `تسجيل صوتي من التسويق (${i + 1})`,
      text: a.note || 'تسجيل مكالمة التسويق الميداني',
      audioMedia: audObj,
      audioList: [audObj],
      audioFilePath: a.audioFilePath || null,
      audioBlobKey: a.audioBlobKey || null,
      audioMimeType: a.audioMimeType || 'audio/mp4',
      durationSec: a.durationSec || 0,
      createdAt: a.createdAt || sa.hlcMs,
      createdAtUtc: a.createdAtUtc || sa.utcIso,
      hlcMs: sa.hlcMs,
      hlcCounter: sa.hlcCounter,
      deviceId: sa.deviceId
    });
  });

  if (!Array.isArray(appData.clients)) appData.clients = [];
  appData.clients.push({
    id: newClientId,
    name,
    phone: fullPhoneStr,
    location: isMapUrl ? '' : area,
    locationUrl: isMapUrl ? area : '',
    productInterest: prodNode ? prodNode.name : '',
    statusId: 'st_follow',
    starred: false,
    projects: [],
    payments: [],
    quoteRequests: [],
    logs: initialLogs,
    createdAt: stamp.hlcMs,
    createdAtUtc: stamp.utcIso,
    hlcMs: stamp.hlcMs,
    hlcCounter: stamp.hlcCounter,
    deviceId: stamp.deviceId,
    updatedAt: stamp.hlcMs
  });

  lead.status = 'converted';
  lead.convertedClientId = newClientId;
  lead.convertedAt = stamp.hlcMs;
  lead.updatedAt = stamp.hlcMs;

  saveData(['clients', 'marketingLeads']);
  closeModal();
  if (typeof openTab === 'function') openTab('clients');
  if (typeof openClientById === 'function') openClientById(newClientId);
  showToast('تم تحويل العميل ونقل تسجيلاته بنجاح');
}

function deleteMarketingLead(leadId) {
  const lead = (appData.marketingLeads || []).find(l => l.id === leadId);
  if (!lead) return;
  showConfirmModal('حذف سجل تسويق', `هل تريد حذف السجل «${lead.name || lead.phone || 'بدون اسم'}»؟`, () => {
    appData.marketingLeads = (appData.marketingLeads || []).filter(l => l.id !== leadId);
    if (typeof recordDeletionTombstone === 'function') {
      recordDeletionTombstone('marketingLead', leadId);
    }
    saveData(['marketingLeads', 'tombstones']);
    renderMarketingTab();
    showToast('تم حذف سجل التسويق');
  });
}
