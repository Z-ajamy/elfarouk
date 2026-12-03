// Elfarouk Egypt — Clients CRM Module
let activeClientId = null;
let mediaRecorder = null;
let audioChunks = [];
let recordTimer = null;
let recordSeconds = 0;

/* ==================== TAB 4: CLIENTS CRM (STATUSES + CAMERA PHOTO/VIDEO + VOICE + STARRED LOGS) ==================== */
let activeClientStatusFilter = 'all';

const STATUS_COLOR_CLASSES = {
  red: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300 border-red-200 dark:border-red-900',
  amber: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-900',
  emerald: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900',
  blue: 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-900',
  purple: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300 border-purple-200 dark:border-purple-900',
  zinc: 'bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700'
};

function getStatusObj(statusId) {
  return (appData.clientStatuses || []).find(st => st.id === statusId) || { id: 'none', name: 'بدون حالة', color: 'zinc' };
}

function statusBadgeHtml(statusId) {
  const st = getStatusObj(statusId);
  const cls = STATUS_COLOR_CLASSES[st.color] || STATUS_COLOR_CLASSES.zinc;
  return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${cls}">${st.name}</span>`;
}

function setClientStatusFilter(stId) {
  activeClientStatusFilter = stId;
  renderClients();
}

function renderClients() {
  if (activeClientId) return renderClientDetail(activeClientId);
  document.getElementById('clientsBrowseView').classList.remove('hidden');
  document.getElementById('clientDetail').classList.add('hidden');

  // Render Status Shortcut Pills
  const pillsEl = document.getElementById('clientStatusPills');
  const totalCount = appData.clients.length;
  const pills = [
    `<button onclick="setClientStatusFilter('all')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${activeClientStatusFilter === 'all' ? 'bg-zinc-900 dark:bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">الكل (${totalCount})</button>`
  ];
  (appData.clientStatuses || []).forEach(st => {
    const cnt = appData.clients.filter(c => c.statusId === st.id).length;
    const isAct = activeClientStatusFilter === st.id;
    pills.push(`<button onclick="setClientStatusFilter('${st.id}')" class="px-3 py-1.5 rounded-full text-xs font-bold shrink-0 border transition ${isAct ? 'bg-red-600 text-white border-transparent' : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'}">${st.name} (${cnt})</button>`);
  });
  pillsEl.innerHTML = pills.join('');

  // Filter by name/phone/area + status, then sort NEWEST FIRST
  const q = (document.getElementById('clientSearch').value || '').trim().toLowerCase().replace(/\s+/g, '');
  let list = appData.clients.filter(c => {
    if (activeClientStatusFilter !== 'all' && c.statusId !== activeClientStatusFilter) return false;
    if (!q) return true;
    const hay = ((c.name || '') + (c.phone || '') + (c.area || '')).toLowerCase().replace(/\s+/g, '');
    return hay.includes(q);
  });
  list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  document.getElementById('clientsList').innerHTML = list.map(c => {
    const lastLog = c.logs && c.logs.length ? [...c.logs].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] : null;
    return `
      <div onclick="openClient('${c.id}')" class="tile-card bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-[0_2px_8px_rgba(0,0,0,0.03)] hover:border-red-500 cursor-pointer space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-extrabold font-display truncate">${c.name}</div>
            <div class="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">${c.phone || 'بدون رقم'} • ${c.area || 'غير محدد'}</div>
          </div>
          <div class="flex flex-col items-end gap-1 shrink-0">
            ${statusBadgeHtml(c.statusId)}
            ${c.agreedPrice ? `<span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${c.agreedPrice}</span>` : ''}
          </div>
        </div>
        ${lastLog ? `<div class="text-[11px] text-zinc-500 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-800/70 px-2.5 py-1.5 rounded-xl truncate">آخر تحديث (${lastLog.date}): ${lastLog.text || 'مرفق/ميديا'}</div>` : ''}
      </div>`;
  }).join('') || '<div class="text-center text-xs text-zinc-400 py-10 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا يوجد عملاء مطابقون للبحث أو القائمة</div>';
  lucide.createIcons();
}

function openClient(id) { activeClientId = id; renderClientDetail(id); }

function renderClientDetail(id) {
  const c = appData.clients.find(x => x.id === id);
  if (!c) { activeClientId = null; return renderClients(); }
  document.getElementById('clientsBrowseView').classList.add('hidden');
  const el = document.getElementById('clientDetail');
  el.classList.remove('hidden');

  const statusOpts = (appData.clientStatuses || []).map(st =>
    `<option value="${st.id}" ${c.statusId === st.id ? 'selected' : ''}>${st.name}</option>`
  ).join('');

  // Sort logs: STARRED FIRST, then NEWEST FIRST
  const sortedLogs = [...(c.logs || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });

  // Build media index map for Lightbox
  const mediaLogs = (c.logs || []).filter(l => l.media);

  const logsHtml = sortedLogs.map(l => {
    const mediaIdx = l.media ? mediaLogs.findIndex(x => x.id === l.id) : -1;
    let mediaBlock = '';
    if (l.media) {
      mediaBlock = l.media.kind === 'video'
        ? `<div onclick="openLightbox('${c.id}', ${mediaIdx}, 'client')" class="mt-1.5 p-3 rounded-xl bg-zinc-900 text-white flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-800 border border-zinc-700 transition">
             <div class="flex items-center gap-2.5 min-w-0">
               <div class="w-10 h-10 rounded-full bg-red-600 flex items-center justify-center shrink-0"><i data-lucide="play" class="w-5 h-5 fill-white"></i></div>
               <div class="min-w-0">
                 <div class="text-xs font-extrabold truncate">${l.media.name || 'فيديو متابعة'}</div>
                 <div class="text-[10px] text-zinc-400">تشغيل الفيديو</div>
               </div>
             </div>
             <i data-lucide="maximize-2" class="w-4 h-4 text-zinc-400 shrink-0"></i>
           </div>`
        : `<img onclick="openLightbox('${c.id}', ${mediaIdx}, 'client')" src="${l.media.thumbUrl || l.media.dataUrl}" class="w-full max-h-56 object-cover rounded-xl border border-zinc-200 dark:border-zinc-700 cursor-pointer mt-1.5" />`;
    }

    return `
      <div class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border ${l.starred ? 'border-amber-400 ring-1 ring-amber-400/40' : 'border-zinc-200 dark:border-zinc-800'} shadow-xs space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="text-[11px] font-extrabold text-red-600 dark:text-red-400">${l.date}</span>
            ${l.starred ? '<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">مثبت</span>' : ''}
          </div>
          <div class="flex items-center gap-1">
            <button onclick="toggleClientLogStar('${c.id}', '${l.id}')" title="تثبيت الملاحظة في الأعلى" class="p-1 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800">
              <i data-lucide="star" class="w-4 h-4 ${l.starred ? 'fill-amber-400 text-amber-400' : 'text-zinc-300 dark:text-zinc-600'}"></i>
            </button>
            <button onclick="deleteClientLog('${c.id}', '${l.id}')" title="حذف الملاحظة" class="p-1 text-zinc-400 hover:text-red-600">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
        ${l.text ? `<div class="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed whitespace-pre-wrap">${l.text}</div>` : ''}
        ${l.audio ? `<audio controls class="w-full h-10 mt-1"><source src="${l.audio}"></audio>` : ''}
        ${mediaBlock}
        ${l.file ? `<div class="inline-flex items-center gap-1.5 bg-zinc-100 dark:bg-zinc-800 px-3 py-1.5 rounded-xl text-xs font-bold mt-1"><i data-lucide="file-text" class="w-4 h-4 text-red-600"></i><span>${l.file.name} (${l.file.size})</span>${l.file.dataUrl ? `<a href="${l.file.dataUrl}" download="${l.file.name}" class="text-red-600 underline mr-1">فتح</a>` : ''}</div>` : ''}
      </div>`;
  }).join('') || '<div class="text-center text-xs text-zinc-400 py-8 bg-white dark:bg-zinc-900 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700">لا توجد متابعات مسجلة لهذا العميل بعد</div>';

  const cleanPhone = (c.phone || '').replace(/[^\d+]/g, '');

  el.innerHTML = `
    <!-- Top Actions Row (Matching Product Page) -->
    <div class="flex items-center justify-between gap-2">
      <button onclick="activeClientId=null; renderClients();" class="text-xs font-bold text-zinc-600 dark:text-zinc-300 hover:text-red-600 flex items-center gap-1 bg-white dark:bg-zinc-900 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
        <i data-lucide="arrow-right" class="w-4 h-4"></i> رجوع
      </button>
      <div class="flex items-center gap-1.5">
        ${cleanPhone ? `<a href="tel:${cleanPhone}" class="bg-zinc-900 dark:bg-zinc-800 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="phone" class="w-3.5 h-3.5"></i> اتصال</a>
        <a href="https://wa.me/2${cleanPhone.replace(/^0/, '')}" target="_blank" class="bg-emerald-600 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1"><i data-lucide="message-circle" class="w-3.5 h-3.5"></i> واتساب</a>` : ''}
      </div>
    </div>

    <!-- Client Header Card (Like Product Page + Status Switcher + Settings Gear) -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3.5 border border-zinc-200 dark:border-zinc-800 shadow-sm flex items-start gap-3">
      <div class="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center text-xl font-extrabold text-red-600 dark:text-red-400 shrink-0 font-display">
        ${(c.name || 'ع').trim().charAt(0)}
      </div>
      <div class="flex-1 min-w-0 space-y-1.5">
        <h2 class="text-base font-extrabold font-display truncate">${c.name}</h2>
        <div class="text-xs text-zinc-500 dark:text-zinc-400">${c.phone || 'بدون رقم'} • ${c.area || 'غير محدد'}</div>
        <div class="flex flex-wrap items-center gap-2 pt-0.5">
          <select onchange="changeClientStatus('${c.id}', this.value)" class="p-1.5 text-xs font-bold bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl">${statusOpts}</select>
          ${c.agreedPrice ? `<span class="text-xs font-extrabold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-2.5 py-1 rounded-xl border border-red-200 dark:border-red-900">الاتفاق: ${c.agreedPrice}</span>` : ''}
        </div>
      </div>
      <button onclick="openClientSettingsModal('${c.id}')" title="إعدادات العميل" class="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-red-50 hover:text-red-600 shrink-0">
        <i data-lucide="settings" class="w-4 h-4"></i>
      </button>
    </div>

    <!-- Client Deal Description Card (Model / Area / Price per m2 / Discount) -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-xs grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">الموديل</div>
        <div class="font-bold truncate mt-0.5">${c.model || '—'}</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">المساحة</div>
        <div class="font-bold truncate mt-0.5">${c.projectArea || '—'}</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">سعر المتر</div>
        <div class="font-bold text-red-600 dark:text-red-400 truncate mt-0.5">${c.pricePerM2 || '—'}</div>
      </div>
      <div class="bg-zinc-50 dark:bg-zinc-800/70 p-2 rounded-xl">
        <div class="text-[10px] text-zinc-400">الخصم</div>
        <div class="font-bold text-emerald-600 dark:text-emerald-400 truncate mt-0.5">${c.discount || '—'}</div>
      </div>
    </div>

    <!-- Cross-Links Card: Linked Pricing Sheets (Many-to-Many) & Executed Portfolio Projects -->
    <div class="bg-white dark:bg-zinc-900 rounded-2xl p-3 border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-2.5 text-xs">
      <div class="flex items-center justify-between">
        <span class="font-extrabold font-display flex items-center gap-1.5"><i data-lucide="link" class="w-3.5 h-3.5 text-red-600"></i> عروض الأسعار وسابقة الأعمال المرتبطة</span>
        <div class="flex items-center gap-2">
          <button onclick="openLinkClientPricingModal('${c.id}')" class="text-[11px] font-bold text-red-600 dark:text-red-400 hover:underline">+ ربط عرض سعر</button>
          <button onclick="convertClientToPortfolio('${c.id}')" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline">+ تسليم لسابقة الأعمال</button>
        </div>
      </div>
      <div class="flex flex-wrap gap-1.5">
        ${(c.pricingIds || []).map(pid => {
          const pn = appData.pricingNodes.find(x => x.id === pid);
          if (!pn) return '';
          return `<div class="inline-flex items-center gap-1 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 px-2.5 py-1 rounded-xl font-bold">
            <button onclick="openTab('calculator'); openCustomBuilder('${pn.id}');" class="flex items-center gap-1"><i data-lucide="calculator" class="w-3 h-3"></i> ${pn.name}</button>
            <button onclick="unlinkClientPricing('${c.id}','${pn.id}')" title="فك الربط" class="text-red-400 hover:text-red-700 mr-1">×</button>
          </div>`;
        }).join('')}
        ${appData.portfolio.filter(w => w.clientId === c.id).map(w => `
          <button onclick="openPortfolioFromAnywhere('${w.id}')" class="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 px-2.5 py-1 rounded-xl font-bold">
            <i data-lucide="map-pinned" class="w-3 h-3"></i> عمل منفذ: ${w.title}
          </button>`).join('')}
        ${(!(c.pricingIds && c.pricingIds.length) && !appData.portfolio.some(w => w.clientId === c.id)) ? '<span class="text-[11px] text-zinc-400">لا توجد روابط</span>' : ''}
      </div>
    </div>

    <!-- Rich Follow-Up Composer (Text + Voice + Photo + Video + File) -->
    <div class="bg-white dark:bg-zinc-900 p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 shadow-sm space-y-2.5">
      <textarea id="logText" rows="2" placeholder="اكتب تفاصيل الاتفاق أو المتابعة مع العميل..." class="w-full p-2.5 text-xs bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl"></textarea>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
        <button onclick="addClientTextLog('${c.id}')" class="col-span-2 sm:col-span-1 bg-red-600 hover:bg-red-700 text-white py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1">
          <i data-lucide="send" class="w-3.5 h-3.5"></i> حفظ
        </button>
        <button onclick="toggleVoiceRecord('${c.id}')" class="bg-zinc-900 dark:bg-zinc-800 text-white py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1">
          <i data-lucide="mic" class="w-3.5 h-3.5 text-red-400"></i> <span id="recLabel">صوت</span>
        </button>
        <button onclick="openClientCaptureModal('${c.id}', 'image')" class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="camera" class="w-3.5 h-3.5 text-red-600"></i> صورة
        </button>
        <button onclick="openClientCaptureModal('${c.id}', 'video')" class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="video" class="w-3.5 h-3.5 text-red-600"></i> فيديو
        </button>
        <label class="bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 py-2 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer border border-zinc-200 dark:border-zinc-700">
          <i data-lucide="paperclip" class="w-3.5 h-3.5 text-red-600"></i> ملف
          <input type="file" onchange="attachClientFile('${c.id}', event)" class="hidden" />
        </label>
      </div>
    </div>

    <!-- Starred & Chronological Timeline -->
    <div class="space-y-2">${logsHtml}</div>`;
  lucide.createIcons();
}


function openLinkClientPricingModal(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const customSheets = appData.pricingNodes.filter(n => n.type === 'custom_item');
  const linkedSet = new Set(c.pricingIds || []);
  document.getElementById('modalTitle').textContent = `ربط عروض أسعار لـ: ${c.name}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2 text-xs">
      
      <div class="space-y-1.5 max-h-52 overflow-y-auto">
        ${customSheets.map(sh => `
          <label class="flex items-center justify-between p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 cursor-pointer">
            <span class="font-bold">${sh.emoji || '📝'} ${sh.name}</span>
            <input type="checkbox" name="cliPrLink" value="${sh.id}" ${linkedSet.has(sh.id) ? 'checked' : ''} class="rounded accent-red-600" />
          </label>`).join('') || '<div class="text-zinc-400 py-3 text-center">لا توجد صفحات تسعير مخصصة بعد</div>'}
      </div>
      <button onclick="saveClientPricingLinks('${cid}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ الربط</button>
      <button onclick="createPricingForClient('${cid}')" class="w-full bg-zinc-900 dark:bg-zinc-700 text-white py-2.5 rounded-xl font-bold">+ إنشاء عرض سعر مخصص جديد لهذا العميل</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveClientPricingLinks(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.pricingIds = [...document.querySelectorAll('input[name="cliPrLink"]:checked')].map(el => el.value);
  c.updatedAt = Date.now();
  saveData(); closeModal(); renderClientDetail(cid); showToast('تم تحديث عروض الأسعار المرتبطة');
}

function unlinkClientPricing(cid, pid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.pricingIds = (c.pricingIds || []).filter(x => x !== pid);
  saveData(); renderClientDetail(cid); showToast('تم فك الربط');
}

function createPricingForClient(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const newNode = {
    id: 'pc_' + Date.now(), parentId: 'pr_custom', rootType: 'custom',
    name: `عرض سعر: ${c.name}`, emoji: '📝', type: 'custom_item', starred: false,
    linkedProductId: null,
    config: { areaLabel: c.projectArea || '', areaM2: parseFloat(c.projectArea) || 0, margin: 50, lines: [] }
  };
  appData.pricingNodes.push(newNode);
  c.pricingIds = c.pricingIds || [];
  c.pricingIds.push(newNode.id);
  c.updatedAt = Date.now();
  saveData(); closeModal();
  openTab('calculator');
  openCustomBuilder(newNode.id);
  showToast('تم إنشاء عرض سعر مرتبط بالعميل');
}

function convertClientToPortfolio(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const newW = {
    id: 'w_' + Date.now(),
    title: c.model ? `${c.model} — ${c.projectArea || ''}`.trim() : `مشروع ${c.name}`,
    client: c.name, area: c.area || '', address: c.area || '',
    model: c.model || '', projectArea: c.projectArea || '',
    date: new Date().toISOString().slice(0, 10),
    price: c.agreedPrice || '', mapsUrl: '', notes: '',
    productId: null, clientId: c.id, pricingId: (c.pricingIds && c.pricingIds[0]) ? c.pricingIds[0] : null,
    media: []
  };
  appData.portfolio.unshift(newW);
  saveData();
  openPortfolioFromAnywhere(newW.id);
  showToast('تم إنشاء سابقة أعمال مرتبطة بالعميل — أضف صور التسليم الآن');
}

function changeClientStatus(cid, newStatusId) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  c.statusId = newStatusId;
  c.updatedAt = Date.now();
  saveData(); showToast('تم تحديث حالة العميل');
}

function toggleClientLogStar(cid, lid) {
  const c = appData.clients.find(x => x.id === cid);
  const l = c ? c.logs.find(x => x.id === lid) : null;
  if (!l) return;
  l.starred = !l.starred;
  saveData(); renderClientDetail(cid);
  showToast(l.starred ? 'تم تثبيت الملاحظة في الأعلى' : 'تم إلغاء التثبيت');
}

function deleteClientLog(cid, lid) {
  confirmAction('حذف ملاحظة', 'هل أنت متأكد من حذف هذه الملاحظة من سجل العميل؟', () => {
    const c = appData.clients.find(x => x.id === cid);
    if (!c) return;
    c.logs = c.logs.filter(x => x.id !== lid);
    saveData(); renderClientDetail(cid); showToast('تم حذف الملاحظة');
  });
}

function openManageStatusesModal() {
  document.getElementById('modalTitle').textContent = 'إدارة حالات وقوائم العملاء';
  const rows = (appData.clientStatuses || []).map(st => `
    <div class="flex items-center justify-between p-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
      ${statusBadgeHtml(st.id)}
      <button onclick="deleteClientStatus('${st.id}')" class="text-zinc-400 hover:text-red-600 p-1"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
    </div>`).join('');

  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-3 text-xs">
      <div class="space-y-1.5 max-h-48 overflow-y-auto">${rows}</div>
      <div class="border-t border-zinc-200 dark:border-zinc-700 pt-2.5 space-y-2">
        <div class="font-bold">إضافة حالة جديدة:</div>
        <div class="grid grid-cols-3 gap-2">
          <input id="newStName" placeholder="مثلاً: عميل VIP" class="col-span-2 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
          <select id="newStColor" class="col-span-1 p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold">
            <option value="red">أحمر</option>
            <option value="amber">برتقالي</option>
            <option value="emerald">أخضر</option>
            <option value="blue">أزرق</option>
            <option value="purple">بنفسجي</option>
            <option value="zinc">رمادي</option>
          </select>
        </div>
        <button onclick="addClientStatus()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">+ إضافة الحالة</button>
      </div>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
  lucide.createIcons();
}

function addClientStatus() {
  const name = document.getElementById('newStName').value.trim();
  if (!name) return;
  appData.clientStatuses.push({ id: 'st_' + Date.now(), name, color: document.getElementById('newStColor').value });
  saveData(); openManageStatusesModal(); renderClients(); showToast('تمت إضافة الحالة');
}

function deleteClientStatus(stId) {
  appData.clientStatuses = appData.clientStatuses.filter(s => s.id !== stId);
  if (activeClientStatusFilter === stId) activeClientStatusFilter = 'all';
  saveData(); openManageStatusesModal(); renderClients(); showToast('تم حذف الحالة');
}

function openClientCaptureModal(cid, kind) {
  const isVid = kind === 'video';
  document.getElementById('modalTitle').textContent = isVid ? 'إضافة فيديو لمتابعة العميل' : 'إضافة صورة لمتابعة العميل';
  document.getElementById('modalBody').innerHTML = `
    <div class="grid grid-cols-1 gap-2.5 text-xs">
      <label class="w-full py-3.5 px-4 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2 cursor-pointer shadow-sm">
        <i data-lucide="${isVid ? 'video' : 'camera'}" class="w-5 h-5"></i>
        <span>${isVid ? 'تصوير فيديو الآن بالكاميرا' : 'التقاط صورة الآن بالكاميرا'}</span>
        <input type="file" accept="${isVid ? 'video/*' : 'image/*'}" capture="environment" onchange="closeModal(); attachClientMedia('${cid}', event, '${kind}')" class="hidden" />
      </label>
      <label class="w-full py-3.5 px-4 rounded-2xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold flex items-center justify-center gap-2 cursor-pointer">
        <i data-lucide="${isVid ? 'film' : 'image'}" class="w-5 h-5 text-red-600"></i>
        <span>${isVid ? 'اختيار فيديو من الجهاز' : 'اختيار صورة من المعرض'}</span>
        <input type="file" accept="${isVid ? 'video/*' : 'image/*'}" onchange="closeModal(); attachClientMedia('${cid}', event, '${kind}')" class="hidden" />
      </label>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
  lucide.createIcons();
}

function openAddClientModal() {
  const statusOpts = (appData.clientStatuses || []).map(st => `<option value="${st.id}">${st.name}</option>`).join('');
  document.getElementById('modalTitle').textContent = 'إضافة عميل جديد';
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <input id="cName" placeholder="اسم العميل / المكان" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="cPhone" type="tel" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="cArea" placeholder="المنطقة / العنوان" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <select id="cStatus" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold">${statusOpts}</select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cModel" placeholder="الموديل (مثلاً: لافيدا متحرك)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cProjArea" placeholder="المساحة (مثلاً: 36 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="cRate" placeholder="سعر المتر (مثلاً: 4,000 ج)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="cDiscount" placeholder="الخصم (مثلاً: 5,000 ج)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="cPrice" placeholder="الإجمالي المتفق عليه (اختياري)" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <button onclick="saveNewClient()" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ العميل</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveNewClient() {
  const name = document.getElementById('cName').value.trim();
  if (!name) return showToast('اكتب اسم العميل أولاً');
  appData.clients.unshift({
    id: 'c_' + Date.now(), name,
    phone: document.getElementById('cPhone').value.trim(),
    area: document.getElementById('cArea').value.trim(),
    statusId: document.getElementById('cStatus').value,
    model: document.getElementById('cModel').value.trim(),
    projectArea: document.getElementById('cProjArea').value.trim(),
    pricePerM2: document.getElementById('cRate').value.trim(),
    discount: document.getElementById('cDiscount').value.trim(),
    agreedPrice: document.getElementById('cPrice').value.trim(),
    updatedAt: Date.now(),
    logs: []
  });
  saveData(); closeModal(); renderClients(); showToast('تمت إضافة العميل');
}

function openClientSettingsModal(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const statusOpts = (appData.clientStatuses || []).map(st => `<option value="${st.id}" ${c.statusId === st.id ? 'selected' : ''}>${st.name}</option>`).join('');
  document.getElementById('modalTitle').textContent = `إعدادات: ${c.name}`;
  document.getElementById('modalBody').innerHTML = `
    <div class="space-y-2.5 text-xs">
      <input id="ecName" value="${c.name}" placeholder="اسم العميل" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <input id="ecPhone" value="${c.phone || ''}" placeholder="رقم الهاتف" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <div class="grid grid-cols-2 gap-2">
        <input id="ecArea" value="${c.area || ''}" placeholder="المنطقة" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <select id="ecStatus" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl font-bold">${statusOpts}</select>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="ecModel" value="${c.model || ''}" placeholder="الموديل" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ecProjArea" value="${c.projectArea || ''}" placeholder="المساحة (مثلاً: 36 م²)" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <div class="grid grid-cols-2 gap-2">
        <input id="ecRate" value="${c.pricePerM2 || ''}" placeholder="سعر المتر" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
        <input id="ecDiscount" value="${c.discount || ''}" placeholder="الخصم" class="p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      </div>
      <input id="ecPrice" value="${c.agreedPrice || ''}" placeholder="الإجمالي المتفق عليه" class="w-full p-2.5 bg-zinc-50 dark:bg-zinc-800 border rounded-xl" />
      <button onclick="saveClientEdits('${c.id}')" class="w-full bg-red-600 text-white py-2.5 rounded-xl font-bold">حفظ التعديلات</button>
      <button onclick="deleteClient('${c.id}')" class="w-full border border-red-300 text-red-600 py-2 rounded-xl font-bold">حذف العميل</button>
    </div>`;
  document.getElementById('modal').classList.remove('hidden');
}

function saveClientEdits(cid) {
  const c = appData.clients.find(x => x.id === cid);
  if (!c) return;
  const nm = document.getElementById('ecName').value.trim();
  if (nm) c.name = nm;
  c.phone = document.getElementById('ecPhone').value.trim();
  c.area = document.getElementById('ecArea').value.trim();
  c.statusId = document.getElementById('ecStatus').value;
  c.model = document.getElementById('ecModel').value.trim();
  c.projectArea = document.getElementById('ecProjArea').value.trim();
  c.pricePerM2 = document.getElementById('ecRate').value.trim();
  c.discount = document.getElementById('ecDiscount').value.trim();
  c.agreedPrice = document.getElementById('ecPrice').value.trim();
  c.updatedAt = Date.now();
  saveData(); closeModal(); renderClientDetail(cid); showToast('تم تحديث بيانات العميل');
}

function deleteClient(cid) {
  const c = appData.clients.find(x => x.id === cid);
  confirmAction('حذف عميل', `هل أنت متأكد من حذف العميل «${c ? c.name : ''}» وكل سجل متابعاته؟`, () => {
    appData.clients = appData.clients.filter(x => x.id !== cid);
    activeClientId = null;
    saveData(); renderClients(); showToast('تم حذف العميل');
  });
}

function addClientTextLog(cid) {
  const txt = document.getElementById('logText').value.trim();
  if (!txt) return;
  const c = appData.clients.find(x => x.id === cid);
  c.logs.push({ id: 'l_' + Date.now(), date: new Date().toISOString().slice(0, 10), createdAt: Date.now(), starred: false, type: 'text', text: txt, file: null, audio: null, media: null });
  c.updatedAt = Date.now();
  saveData(); renderClientDetail(cid); showToast('تم حفظ الملاحظة');
}

async function toggleVoiceRecord(cid) {
  if (mediaRecorder && mediaRecorder.state === 'recording') { mediaRecorder.stop(); clearInterval(recordTimer); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = []; mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = e => audioChunks.push(e.data);
    mediaRecorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      const reader = new FileReader();
      reader.onload = () => {
        const c = appData.clients.find(x => x.id === cid);
        const noteTxt = (document.getElementById('logText') ? document.getElementById('logText').value.trim() : '') || `ملاحظة صوتية (${recordSeconds} ثانية)`;
        c.logs.push({ id: 'l_' + Date.now(), date: new Date().toISOString().slice(0, 10), createdAt: Date.now(), starred: false, type: 'voice', text: noteTxt, audio: reader.result, file: null, media: null });
        c.updatedAt = Date.now();
        saveData(); renderClientDetail(cid); showToast('تم حفظ التسجيل الصوتي');
      };
      reader.readAsDataURL(new Blob(audioChunks, { type: 'audio/webm' }));
    };
    mediaRecorder.start(); recordSeconds = 0;
    document.getElementById('recLabel').textContent = 'إيقاف (0ث)';
    recordTimer = setInterval(() => { recordSeconds++; const lbl = document.getElementById('recLabel'); if (lbl) lbl.textContent = `إيقاف (${recordSeconds}ث)`; }, 1000);
  } catch (e) { showToast('يعمل التسجيل الصوتي بصلاحية أصلية في Capacitor APK'); }
}

async function attachClientMedia(cid, ev, kind) {
  const file = ev.target.files[0];
  if (!file) return;
  const c = appData.clients.find(x => x.id === cid);
  const noteTxt = (document.getElementById('logText') ? document.getElementById('logText').value.trim() : '') || (kind === 'video' ? 'فيديو متابعة/معاينة' : 'صورة متابعة/معاينة');
  let mediaObj = null;
  if (kind === 'video' || file.type.startsWith('video')) {
    const blobKey = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase();
    const saved = await saveMediaBinary(blobKey, file, ext);
    mediaObj = { kind: 'video', name: file.name, blobKey: saved.blobKey, filePath: saved.filePath, dataUrl: '', thumbUrl: '' };
  } else {
    const thumbUrl = await compressImageFile(file, 360, 0.68);
    const fullUrl = await compressImageFile(file, 1280, 0.80);
    const blobKey = 'img_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const saved = await saveMediaBinary(blobKey, await (await fetch(fullUrl)).blob(), 'jpg');
    mediaObj = { kind: 'image', name: file.name, thumbUrl, blobKey: saved.blobKey, filePath: saved.filePath, dataUrl: '' };
  }
  c.logs.push({ id: 'l_' + Date.now(), date: new Date().toISOString().slice(0, 10), createdAt: Date.now(), starred: false, type: kind, text: noteTxt, file: null, audio: null, media: mediaObj });
  c.updatedAt = Date.now();
  saveData(); renderClientDetail(cid); showToast(kind === 'video' ? 'تم حفظ الفيديو' : 'تم حفظ الصورة');
}

function attachClientFile(cid, ev) {
  const file = ev.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const c = appData.clients.find(x => x.id === cid);
    const noteTxt = (document.getElementById('logText') ? document.getElementById('logText').value.trim() : '') || 'مرفق للعميل';
    c.logs.push({ id: 'l_' + Date.now(), date: new Date().toISOString().slice(0, 10), createdAt: Date.now(), starred: false, type: 'file', text: noteTxt, file: { name: file.name, size: Math.round(file.size / 1024) + ' KB', dataUrl: reader.result }, audio: null, media: null });
    c.updatedAt = Date.now();
    saveData(); renderClientDetail(cid); showToast('تم إرفاق الملف');
  };
  reader.readAsDataURL(file);
}
