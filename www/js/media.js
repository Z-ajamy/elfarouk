// Elfarouk Egypt — Unified Media Engine (Camera Photo/Video, Zero-RAM Streaming, Thumbnails, Lightbox Zoom/Draw & Share)
let lbSourceType = 'node';
let lbTargetId = null;
let lbIndex = 0;
let lbTouchX = 0;
let _activeLbRevokeUrl = null;
let _activeLbImgUrl = '';
let _mediaListenerReady = false;

// Lightbox Zoom, Pan & Markup State
let _lbZoom = 1;
let _lbPanX = 0;
let _lbPanY = 0;
let _lbPinchStartDist = 0;
let _lbPinchStartZoom = 1;
let _lbWasMultiTouch = false;
let _lbDragActive = false;
let _lbDragMoved = false;
let _lbDragStartX = 0;
let _lbDragStartY = 0;
let _lbStartPanX = 0;
let _lbStartPanY = 0;
let _lbLastTapTs = 0;

let _lbDrawMode = false;
let _lbDrawTool = 'pen'; // 'pen' | 'arrow' | 'rect'
let _lbDrawColor = '#dc2626';
let _lbDrawWidthIdx = 1;
const _LB_DRAW_WIDTHS = [0.004, 0.008, 0.015];
let _lbDrawStrokes = [];
let _lbActiveStroke = null;
let _lbSavingDrawing = false;

/* ==================== MEDIA PROGRESS OVERLAY ==================== */
function initMediaProgressListener() {
  if (_mediaListenerReady) return;
  _mediaListenerReady = true;
  const native = getNativePlugin();
  if (native && native.addListener) {
    try {
      native.addListener('mediaProgress', (info) => {
        if (!info) return;
        const pct = Number(info.percent) || 0;
        if (pct >= 100) {
          showMediaProgress(100, info.label || 'اكتمل');
          setTimeout(hideMediaProgress, 350);
        } else {
          showMediaProgress(pct, info.label || 'جاري المعالجة...');
        }
      });
    } catch (e) { handleAppError('mediaProgressListener', e); }
  }
}

function showMediaProgress(percent, label) {
  const box = document.getElementById('mediaProgressOverlay');
  const bar = document.getElementById('mediaProgressBar');
  const txt = document.getElementById('mediaProgressLabel');
  if (!box) return;
  box.classList.remove('hidden');
  if (bar) bar.style.width = `${Math.max(4, Math.min(100, Number(percent) || 0))}%`;
  if (txt) txt.textContent = label || 'جاري معالجة الملفات...';
}

function hideMediaProgress() {
  const box = document.getElementById('mediaProgressOverlay');
  if (box) box.classList.add('hidden');
}

/* ==================== SORTING & HERO HELPERS ==================== */
function getSortedMedia(entity) {
  return (entity && Array.isArray(entity.media) ? entity.media : [])
    .map((m, idx) => ({ ...m, _origIdx: idx }))
    .sort((a, b) => (Number(!!b.starred) - Number(!!a.starred)));
}

function getDirectHeroMediaInfo(entity) {
  const sorted = getSortedMedia(entity);
  if (!sorted.length) return { item: null, sortedIndex: -1 };
  const imgIdx = sorted.findIndex(m => m.kind === 'image');
  if (imgIdx >= 0) return { item: sorted[imgIdx], sortedIndex: imgIdx };
  return { item: sorted[0], sortedIndex: 0 };
}

function _sortCatalogChildrenForHero(list) {
  return [...(list || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    if ((b.createdAt || 0) !== (a.createdAt || 0)) return (b.createdAt || 0) - (a.createdAt || 0);
    return (a.name || '').localeCompare(b.name || '', 'ar');
  });
}

function getHeroMediaInfo(entity, visited = null) {
  const direct = getDirectHeroMediaInfo(entity);
  if (direct.item) return direct;
  if (!entity || !entity.id || typeof appData === 'undefined' || !appData) {
    return { item: null, sortedIndex: -1 };
  }
  const seen = visited || new Set();
  if (seen.has(entity.id)) return { item: null, sortedIndex: -1 };
  seen.add(entity.id);

  // Product folder: recursively resolve hero thumbnail bottom-up following display sort order
  if (entity.type === 'folder' && Array.isArray(appData.nodes)) {
    const children = _sortCatalogChildrenForHero(appData.nodes.filter(n => n && n.parentId === entity.id));
    for (const child of children) {
      const chHero = getHeroMediaInfo(child, seen);
      if (chHero && chHero.item) {
        return { item: chHero.item, sortedIndex: -1, fromChildId: child.id };
      }
    }
  }

  // Material folder: check sorted direct items first, then child subgroups recursively
  if (Array.isArray(entity.items)) {
    const items = _sortCatalogChildrenForHero(entity.items);
    for (const it of items) {
      const itHero = getDirectHeroMediaInfo(it);
      if (itHero && itHero.item) {
        return { item: itHero.item, sortedIndex: -1, fromChildId: it.id };
      }
    }
    const subGroups = _sortCatalogChildrenForHero((appData.materialGroups || []).filter(g => g && (g.parentId || null) === entity.id));
    for (const sub of subGroups) {
      const subHero = getHeroMediaInfo(sub, seen);
      if (subHero && subHero.item) {
        return { item: subHero.item, sortedIndex: -1, fromChildId: sub.id };
      }
    }
  }

  return { item: null, sortedIndex: -1 };
}

/* ==================== ASYNC THUMBNAIL HYDRATION (VIEWPORT LAZY + BOUNDED CONCURRENCY) ==================== */
const _thumbQueue = [];
let _activeThumbWorkers = 0;
const _MAX_CONCURRENT_THUMBS = 6;
let _thumbObserver = null;

function getMediaThumbSpec(mediaItem) {
  if (!mediaItem) return { inlineSrc: '', encodedThumb: '', hasVisual: false };
  const inlineSrc = mediaItem.thumbUrl || (mediaItem.kind === 'image' ? mediaItem.dataUrl : '') || '';
  const needsAsync = !inlineSrc && !!(
    mediaItem.thumbPath ||
    mediaItem.thumbBlobKey ||
    (mediaItem.kind === 'image' ? (mediaItem.filePath || mediaItem.blobKey) : '')
  );
  const encodedThumb = needsAsync
    ? encodeURIComponent(JSON.stringify({
        kind: mediaItem.kind,
        filePath: mediaItem.filePath || '',
        thumbPath: mediaItem.thumbPath || '',
        blobKey: mediaItem.blobKey || '',
        thumbBlobKey: mediaItem.thumbBlobKey || ''
      }))
    : '';
  return { inlineSrc, encodedThumb, hasVisual: !!(inlineSrc || encodedThumb) };
}

function buildMediaThumbImgTag(mediaItem, cls = 'w-full h-full object-cover transition-opacity') {
  const spec = getMediaThumbSpec(mediaItem);
  if (!spec.hasVisual) return '';
  return `<img ${spec.inlineSrc ? `src="${escAttr(spec.inlineSrc)}"` : ''} ${spec.encodedThumb ? `data-media-json="${spec.encodedThumb}"` : ''} loading="lazy" decoding="async" class="${cls} ${spec.inlineSrc ? '' : 'opacity-0'}" />`;
}

function renderHeroThumbContent(heroItem, fallbackHtml, showPlayBadge = true) {
  const spec = getMediaThumbSpec(heroItem);
  if (!spec.hasVisual) return fallbackHtml;
  const playOverlay = (showPlayBadge && heroItem && heroItem.kind === 'video')
    ? `<span class="absolute inset-0 flex items-center justify-center bg-black/30"><i data-lucide="play" class="w-6 h-6 text-white fill-white"></i></span>`
    : '';
  return `${buildMediaThumbImgTag(heroItem, 'w-full h-full object-cover transition-opacity')}${playOverlay}`;
}

async function hydrateMediaThumb(imgEl, mediaItem) {
  if (!imgEl || !mediaItem || !imgEl.isConnected) return;
  try {
    const res = await resolveMediaPlayableUrl(mediaItem, true);
    if (res && res.url && imgEl.isConnected) {
      imgEl.src = res.url;
      imgEl.classList.remove('opacity-0');
    }
  } catch (e) { handleAppError('hydrateMediaThumb', e); }
}

function enqueueThumbHydration(imgEl) {
  if (!imgEl || imgEl.dataset.queued) return;
  imgEl.dataset.queued = '1';
  _thumbQueue.push(imgEl);
  drainThumbQueue();
}

function drainThumbQueue() {
  while (_activeThumbWorkers < _MAX_CONCURRENT_THUMBS && _thumbQueue.length > 0) {
    const imgEl = _thumbQueue.shift();
    if (!imgEl || !imgEl.isConnected || !imgEl.dataset.mediaJson) continue;
    _activeThumbWorkers++;
    let parsed = null;
    try { parsed = JSON.parse(decodeURIComponent(imgEl.dataset.mediaJson)); } catch (e) { handleAppError('drainThumbQueue:parse', e); }
    hydrateMediaThumb(imgEl, parsed).finally(() => {
      _activeThumbWorkers = Math.max(0, _activeThumbWorkers - 1);
      drainThumbQueue();
    });
  }
}

function getThumbObserver() {
  if (_thumbObserver || typeof IntersectionObserver === 'undefined') return _thumbObserver;
  _thumbObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      _thumbObserver.unobserve(entry.target);
      enqueueThumbHydration(entry.target);
    });
  }, { rootMargin: '250px 0px' });
  return _thumbObserver;
}

function hydrateAllVisibleThumbs(rootEl) {
  if (!rootEl) return;
  const obs = getThumbObserver();
  rootEl.querySelectorAll('img[data-media-json]').forEach(img => {
    if (img.dataset.hydrated) return;
    img.dataset.hydrated = '1';
    if (obs) {
      obs.observe(img);
    } else {
      enqueueThumbHydration(img);
    }
  });
}

const _MEDIA_GRID_PAGE_SIZE = 36;
const _mediaGridLimits = new Map();

function mediaGridLimitKey(sourceType, targetId) {
  return `${sourceType || 'node'}:${targetId || ''}`;
}

function getMediaGridLimit(sourceType, targetId) {
  return _mediaGridLimits.get(mediaGridLimitKey(sourceType, targetId)) || _MEDIA_GRID_PAGE_SIZE;
}

function loadMoreEntityMedia(sourceType, targetId) {
  const key = mediaGridLimitKey(sourceType, targetId);
  _mediaGridLimits.set(key, getMediaGridLimit(sourceType, targetId) + _MEDIA_GRID_PAGE_SIZE);
  rerenderMediaOwner(sourceType, targetId);
}

function renderMediaGridHtml(entity, sourceType, targetId, emptyHtml) {
  const sorted = getSortedMedia(entity);
  if (!sorted.length) return emptyHtml || '';

  const limit = getMediaGridLimit(sourceType, targetId);
  const visible = sorted.slice(0, limit);
  const itemsHtml = visible.map((m, sortedPos) => {
    const isVid = m.kind === 'video';
    const spec = getMediaThumbSpec(m);
    const durLbl = isVid ? fmtDuration(m.durationMs) : '';
    const sizeLbl = m.size ? fmtBytes(m.size) : '';

    return `
      <div onclick="openLightbox('${escAttr(targetId)}', ${sortedPos}, '${escAttr(sourceType)}')"
        class="relative aspect-square rounded-xl overflow-hidden border ${m.starred ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-zinc-200 dark:border-zinc-700'} bg-zinc-900 cursor-pointer group">
        ${isVid ? `
          ${spec.hasVisual ? `
            ${buildMediaThumbImgTag(m, 'w-full h-full object-cover transition-opacity duration-200')}
            <div class="absolute inset-0 bg-black/35 group-hover:bg-black/25 transition"></div>
          ` : `<div class="w-full h-full bg-zinc-900"></div>`}
          <div class="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div class="w-10 h-10 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow-lg">
              <i data-lucide="play" class="w-5 h-5 fill-white"></i>
            </div>
          </div>
          <div class="absolute inset-x-0 bottom-0 px-1.5 py-1 bg-gradient-to-t from-black/85 to-transparent flex items-center justify-between text-[10px] text-white font-bold pointer-events-none">
            <span>${durLbl || 'فيديو'}</span>
            ${sizeLbl ? `<span class="text-zinc-300 font-normal">${sizeLbl}</span>` : ''}
          </div>
        ` : `
          ${buildMediaThumbImgTag(m, 'w-full h-full object-cover group-hover:scale-105 transition duration-300')}
        `}

        <button onclick="event.stopPropagation(); toggleEntityMediaStar('${escAttr(sourceType)}', '${escAttr(targetId)}', ${m._origIdx})"
          title="تثبيت في الأعلى"
          class="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/65 hover:bg-black/90 text-white">
          <i data-lucide="star" class="w-3 h-3 ${m.starred ? 'fill-amber-400 text-amber-400' : 'text-white/85'}"></i>
        </button>

        <button onclick="event.stopPropagation(); deleteEntityMedia('${escAttr(sourceType)}', '${escAttr(targetId)}', ${m._origIdx})"
          title="حذف الملف"
          class="absolute top-1.5 left-1.5 p-1 rounded-full bg-black/65 hover:bg-red-600 text-white/90">
          <i data-lucide="trash-2" class="w-3 h-3"></i>
        </button>
      </div>`;
  }).join('');

  const rem = sorted.length - visible.length;
  const moreHtml = rem > 0 ? `
    <div class="col-span-3 pt-1">
      <button type="button" onclick="loadMoreEntityMedia('${escAttr(sourceType)}', '${escAttr(targetId)}')"
        class="w-full py-2.5 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 flex items-center justify-center gap-1.5 transition">
        <i data-lucide="chevron-down" class="w-4 h-4"></i>
        <span>عرض المزيد من الوسائط (متبقي ${rem})</span>
      </button>
    </div>` : '';

  return itemsHtml + moreHtml;
}

function findMediaEntity(sourceType, targetId) {
  if (!appData) return null;
  if (sourceType === 'node') return appData.nodes.find(n => n.id === targetId) || null;
  if (sourceType === 'material') {
    for (const g of appData.materialGroups) {
      const it = g.items.find(i => i.id === targetId);
      if (it) return it;
    }
    return null;
  }
  if (sourceType === 'portfolio') return appData.portfolio.find(w => w.id === targetId) || null;
  if (sourceType === 'client') return appData.clients.find(c => c.id === targetId) || null;
  return null;
}

function rerenderMediaOwner(sourceType, targetId) {
  if (sourceType === 'node') openProductDetail(targetId);
  else if (sourceType === 'material') openMaterialDetail(targetId);
  else if (sourceType === 'portfolio') openPortfolioDetail(targetId);
  else if (sourceType === 'client') renderClientDetail(targetId);
}

function tableForMediaSource(sourceType) {
  if (sourceType === 'node') return 'nodes';
  if (sourceType === 'material') return 'materialGroups';
  if (sourceType === 'portfolio') return 'portfolio';
  if (sourceType === 'client') return 'clients';
  return null;
}

function toggleEntityMediaStar(sourceType, targetId, origIdx) {
  const ent = findMediaEntity(sourceType, targetId);
  if (!ent || !ent.media || !ent.media[origIdx]) return;
  ent.media[origIdx].starred = !ent.media[origIdx].starred;
  saveData(tableForMediaSource(sourceType));
  rerenderMediaOwner(sourceType, targetId);
  showToast(ent.media[origIdx].starred ? 'تم تثبيت الملف في الأعلى' : 'تم إلغاء التثبيت');
}

function deleteEntityMedia(sourceType, targetId, origIdx) {
  confirmAction('حذف صورة / فيديو', 'هل أنت متأكد من حذف هذا الملف؟', async () => {
    if (sourceType === 'client') {
      const c = appData.clients.find(x => x.id === targetId);
      if (!c) return;
      const flatMedia = getSortedClientMediaLogs(c);
      const targetItem = flatMedia[origIdx];
      if (targetItem) {
        const log = (c.logs || []).find(l => l.id === targetItem._logId);
        if (log) {
          if (Array.isArray(log.mediaItems) && log.mediaItems.length) {
            const removed = log.mediaItems.splice(targetItem._inLogIdx, 1)[0];
            if (removed) await deleteMediaBinaryFiles(removed);
            log.media = log.mediaItems[0] || null;
          } else if (log.media) {
            await deleteMediaBinaryFiles(log.media);
            log.media = null;
          }
          saveData('clients');
          renderClientDetail(targetId);
        }
      }
      showToast('تم حذف المرفق');
      return;
    }
    const ent = findMediaEntity(sourceType, targetId);
    if (!ent || !Array.isArray(ent.media) || !ent.media[origIdx]) return;
    const removed = ent.media.splice(origIdx, 1)[0];
    await deleteMediaBinaryFiles(removed);
    saveData(tableForMediaSource(sourceType));
    rerenderMediaOwner(sourceType, targetId);
    showToast('تم حذف الملف');
  });
}

/* ==================== UNIFIED CAMERA & GALLERY MEDIA CAPTURE ==================== */
function openMediaCaptureModal(sourceType, targetId, onlyKind = 'all') {
  const titleMap = {
    node: 'إضافة صور أو فيديو للمنتج',
    material: 'إضافة صور أو فيديو للخامة',
    portfolio: 'إضافة صور أو فيديو لسابقة الأعمال',
    client: onlyKind === 'video' ? 'إضافة فيديو لمتابعة العميل' : (onlyKind === 'image' ? 'إضافة صورة لمتابعة العميل' : 'إضافة صور أو فيديو للعميل')
  };
  const showPhoto = onlyKind === 'all' || onlyKind === 'image';
  const showVideo = onlyKind === 'all' || onlyKind === 'video';

  openModal(titleMap[sourceType] || 'إضافة صور أو فيديو', `
    <div class="grid grid-cols-1 gap-2.5 text-xs">
      ${showPhoto ? `
        <button onclick="closeModal(); handleMediaPickOrCapture('${escAttr(sourceType)}', '${escAttr(targetId)}', 'camera_photo')"
          class="w-full py-3.5 px-4 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2 shadow-sm">
          <i data-lucide="camera" class="w-5 h-5"></i>
          <span>التقاط صورة الآن بالكاميرا</span>
        </button>` : ''}
      ${showVideo ? `
        <button onclick="closeModal(); handleMediaPickOrCapture('${escAttr(sourceType)}', '${escAttr(targetId)}', 'camera_video')"
          class="w-full py-3.5 px-4 rounded-2xl bg-zinc-900 dark:bg-zinc-800 hover:opacity-90 text-white font-extrabold flex items-center justify-center gap-2 shadow-sm">
          <i data-lucide="video" class="w-5 h-5 text-red-400"></i>
          <span>تصوير فيديو الآن بالكاميرا</span>
        </button>` : ''}
      <button onclick="closeModal(); handleMediaPickOrCapture('${escAttr(sourceType)}', '${escAttr(targetId)}', 'gallery', '${escAttr(onlyKind)}')"
        class="w-full py-3.5 px-4 rounded-2xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 font-bold flex items-center justify-center gap-2">
        <i data-lucide="images" class="w-5 h-5 text-red-600"></i>
        <span>${onlyKind === 'video' ? 'اختيار فيديو من المعرض / الملفات' : (onlyKind === 'image' ? 'اختيار صورة من المعرض' : 'اختيار صور أو فيديوهات من المعرض')}</span>
      </button>
    </div>`);
}

async function handleMediaPickOrCapture(sourceType, targetId, action, kind = 'all') {
  const capturedSource = sourceType;
  const capturedTarget = targetId;
  const opCtx = beginAsyncOp('media_capture', {
    sourceType: capturedSource,
    targetId: capturedTarget,
    clientProjectId: (capturedSource === 'client' && typeof _activeClientProjectId !== 'undefined') ? _activeClientProjectId : null
  });

  const native = getNativePlugin();
  initMediaProgressListener();

  if (native) {
    return await runSingleFlight(`capture:${capturedSource}:${capturedTarget}`, async () => {
      try {
        if (action === 'camera_photo') {
          showMediaProgress(25, 'جاري فتح الكاميرا...');
          const item = await native.capturePhoto();
          hideMediaProgress();
          if (!item || item.cancelled) return;
          if (!isAsyncOpValid(opCtx)) return;
          await appendCapturedItemsToEntity(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, [item], opCtx.snapshot);
          return;
        }
        if (action === 'camera_video') {
          const item = await native.recordVideo();
          hideMediaProgress();
          if (!item || item.cancelled) return;
          if (!isAsyncOpValid(opCtx)) return;
          await appendCapturedItemsToEntity(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, [item], opCtx.snapshot);
          return;
        }
        if (action === 'gallery') {
          const res = await native.pickMedia({ kind, multiple: true });
          hideMediaProgress();
          if (!res || res.cancelled || !Array.isArray(res.items) || !res.items.length) return;
          if (!isAsyncOpValid(opCtx)) return;
          await appendCapturedItemsToEntity(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, res.items, opCtx.snapshot);
          return;
        }
      } catch (err) {
        hideMediaProgress();
        handleAppError(`handleMediaPickOrCapture:${action}`, err, { notifyUser: true, fallbackMsg: 'تعذر تنفيذ العملية' });
        return;
      }
    });
  }

  const isMobileBrowser = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  if ((action === 'camera_photo' || action === 'camera_video') && !isMobileBrowser && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    openWebCameraModal(capturedSource, capturedTarget, action === 'camera_video' ? 'video' : 'image');
    return;
  }

  const input = document.createElement('input');
  input.type = 'file';
  if (action === 'camera_photo') {
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
  } else if (action === 'camera_video') {
    input.accept = 'video/*';
    input.setAttribute('capture', 'environment');
  } else {
    input.accept = kind === 'video' ? 'video/*' : (kind === 'image' ? 'image/*' : 'image/*,video/*');
    input.multiple = true;
  }
  input.onchange = async (ev) => {
    const files = Array.from(ev.target.files || []);
    if (!files.length || !isAsyncOpValid(opCtx)) return;
    await processWebMediaFiles(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, files, opCtx.snapshot);
  };
  input.click();
}

async function appendCapturedItemsToEntity(sourceType, targetId, items, snapshot = null) {
  if (!Array.isArray(items) || !items.length) return;
  const effectiveSource = (snapshot && snapshot.sourceType) || sourceType;
  const effectiveTarget = (snapshot && snapshot.targetId) || targetId;
  const targetEntity = findMediaEntity(effectiveSource, effectiveTarget);
  if (!targetEntity) {
    showToast('لم يعد السجل الهدف موجوداً — تم إلغاء إرفاق الملف لحماية البيانات');
    return;
  }

  const stamp = nextHlcStamp();
  const formatted = items.map(it => {
    if (it.streamUrl && it.filePath) cacheStreamUrl(it.filePath, it.streamUrl);
    if (it.thumbStreamUrl && it.thumbPath) cacheStreamUrl(it.thumbPath, it.thumbStreamUrl);
    return {
      id: uid(it.kind === 'video' ? 'mvid' : 'mimg'),
      kind: it.kind === 'video' ? 'video' : 'image',
      name: it.name || '',
      filePath: it.filePath || '',
      thumbPath: it.thumbPath || '',
      size: Number(it.size) || 0,
      durationMs: Number(it.durationMs) || 0,
      mimeType: it.mimeType || (it.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
      blobKey: it.blobKey || '',
      thumbBlobKey: it.thumbBlobKey || '',
      dataUrl: '',
      thumbUrl: '',
      starred: false,
      verified: true,
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso
    };
  });

  if (effectiveSource === 'client') {
    if (typeof stageClientDraftMedia === 'function') {
      stageClientDraftMedia(effectiveTarget, formatted);
      showToast(formatted.length > 1
        ? `تم تجهيز ${formatted.length} ملفات في المسودة — اكتب ملاحظتك ثم اضغط حفظ`
        : (formatted[0].kind === 'video' ? 'تم تجهيز الفيديو في المسودة — اكتب ملاحظتك ثم اضغط حفظ' : 'تم تجهيز الصورة في المسودة — اكتب ملاحظتك ثم اضغط حفظ'));
      return;
    }
    const projIdForClient = (snapshot && snapshot.clientProjectId && snapshot.clientProjectId !== 'all') ? snapshot.clientProjectId : null;
    if (typeof appendClientLogEntry === 'function') {
      appendClientLogEntry(effectiveTarget, {
        type: formatted[0].kind,
        projectId: projIdForClient,
        createdAt: stamp.hlcMs,
        text: '',
        media: formatted[0],
        mediaItems: formatted
      }, '', activeClientId !== effectiveTarget);
    }
    saveData('clients');
    if (typeof renderClientDetail === 'function' && activeClientId === effectiveTarget) renderClientDetail(effectiveTarget);
    showToast(formatted.length > 1 ? `تم حفظ ${formatted.length} ملفات` : (formatted[0].kind === 'video' ? 'تم حفظ الفيديو' : 'تم حفظ الصورة'));
    return;
  }

  targetEntity.media = targetEntity.media || [];
  targetEntity.media.push(...formatted);
  targetEntity.updatedAt = stamp.hlcMs;
  saveData(tableForMediaSource(effectiveSource));
  rerenderMediaOwner(effectiveSource, effectiveTarget);
  showToast(`تم حفظ ${formatted.length} ملف بنجاح`);
}

/* ==================== WEB IMAGE COMPRESSION + VIDEO THUMBNAIL EXTRACTOR (NO BASE64 VIDEO) ==================== */
function compressImageBlob(file, maxEdge, quality) {
  return new Promise((resolve) => {
    const imgUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const longest = Math.max(img.width, img.height) || 1;
      const scale = Math.min(1, maxEdge / longest);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(imgUrl);
      canvas.toBlob((blob) => resolve(blob || file), 'image/jpeg', quality);
    };
    img.onerror = () => {
      URL.revokeObjectURL(imgUrl);
      resolve(file);
    };
    img.src = imgUrl;
  });
}

function extractWebVideoThumbnail(file) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objUrl = URL.createObjectURL(file);
    let done = false;
    const finish = (thumbBlob, durationMs) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(objUrl);
      video.removeAttribute('src');
      video.load();
      resolve({ thumbBlob, durationMs });
    };

    const timeout = setTimeout(() => finish(null, 0), 4000);

    video.onloadeddata = () => {
      const durMs = isFinite(video.duration) ? Math.round(video.duration * 1000) : 0;
      const seekTo = video.duration > 1 ? 0.8 : 0;
      if (seekTo > 0) {
        video.currentTime = seekTo;
      } else {
        captureFrame(durMs);
      }
    };

    video.onseeked = () => {
      const durMs = isFinite(video.duration) ? Math.round(video.duration * 1000) : 0;
      captureFrame(durMs);
    };

    function captureFrame(durMs) {
      clearTimeout(timeout);
      try {
        const w = video.videoWidth || 360;
        const h = video.videoHeight || 360;
        const scale = Math.min(1, 360 / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
        c.toBlob((blob) => finish(blob, durMs), 'image/jpeg', 0.72);
      } catch (e) {
        finish(null, durMs);
      }
    }

    video.onerror = () => { clearTimeout(timeout); finish(null, 0); };
    video.src = objUrl;
  });
}

const _MAX_WEB_VIDEO_SECONDS = 180;
const _MAX_WEB_VIDEO_BYTES = 95 * 1024 * 1024;
const _MAX_UPLOAD_VIDEO_BYTES = 250 * 1024 * 1024;

async function processWebMediaFiles(sourceType, targetId, files, snapshot = null) {
  const effectiveSource = (snapshot && snapshot.sourceType) || sourceType;
  const effectiveTarget = (snapshot && snapshot.targetId) || targetId;
  const results = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    const pct = Math.round(((i + 0.5) / files.length) * 100);
    showMediaProgress(pct, `جاري التحقق وحفظ (${i + 1}/${files.length})...`);
    const isVid = (file.type && file.type.startsWith('video')) || /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i.test(file.name || '');

    try {
      if (isVid) {
        if ((file.size || 0) > _MAX_UPLOAD_VIDEO_BYTES) {
          throw createTypedError('STORAGE_FULL', 'Video exceeds 250MB limit', `تم تخطي الفيديو (${file.name}) لتجاوز الحد الأقصى (250 MB)`);
        }
        const key = uid('vid');
        const ext = ((file.name || '').split('.').pop() || 'mp4').toLowerCase();
        const saved = await saveMediaBinary(key, file, ext, 'media');
        if (!saved || !saved.verified) throw createTypedError('IO_VERIFICATION_FAILED', 'Video file could not be verified');
        const meta = await extractWebVideoThumbnail(file);
        let thumbSaved = { filePath: '', blobKey: '' };
        if (meta.thumbBlob) {
          try {
            thumbSaved = await saveMediaBinary(`${key}_thumb`, meta.thumbBlob, 'jpg', 'media/thumbs');
          } catch (te) {
            handleAppError('processWebMediaFiles:videoThumb', te);
          }
        }
        results.push({
          kind: 'video',
          name: file.name || `${key}.${ext}`,
          filePath: saved.filePath,
          thumbPath: thumbSaved.filePath || '',
          blobKey: saved.blobKey,
          thumbBlobKey: thumbSaved.blobKey || '',
          size: saved.size || file.size || 0,
          durationMs: meta.durationMs || 0,
          mimeType: file.type || 'video/mp4'
        });
      } else {
        const key = uid('img');
        const fullBlob = await compressImageBlob(file, 1600, 0.84);
        const thumbBlob = await compressImageBlob(file, 360, 0.72);
        const saved = await saveMediaBinary(key, fullBlob, 'jpg', 'media');
        if (!saved || !saved.verified) throw createTypedError('IO_VERIFICATION_FAILED', 'Image file could not be verified');
        let thumbSaved = { filePath: '', blobKey: '' };
        try {
          thumbSaved = await saveMediaBinary(`${key}_thumb`, thumbBlob, 'jpg', 'media/thumbs');
        } catch (te) {
          handleAppError('processWebMediaFiles:imgThumb', te);
        }
        results.push({
          kind: 'image',
          name: file.name || `${key}.jpg`,
          filePath: saved.filePath,
          thumbPath: thumbSaved.filePath || '',
          blobKey: saved.blobKey,
          thumbBlobKey: thumbSaved.blobKey || '',
          size: saved.size || fullBlob.size || 0,
          mimeType: 'image/jpeg'
        });
      }
    } catch (fileErr) {
      handleAppError(`processWebMediaFiles:${file.name || i}`, fileErr, { notifyUser: true });
    }
  }
  hideMediaProgress();
  if (results.length) {
    await appendCapturedItemsToEntity(effectiveSource, effectiveTarget, results, snapshot);
  }
}

/* ==================== CHUNKED LOW-RAM WEBCAM PHOTO & STREAMING VIDEO RECORDER ==================== */
let _webCamStream = null;
let _webCamRecorder = null;
let _webCamUploadId = '';
let _webCamChunkSeq = 0;
let _webCamTotalBytes = 0;
let _webCamChunkChain = Promise.resolve();
let _webCamDiscard = false;
let _webCamTimer = null;
let _webCamSec = 0;

function stopWebCameraStream(discardActive = false) {
  clearInterval(_webCamTimer);
  if (discardActive) _webCamDiscard = true;
  if (_webCamRecorder && _webCamRecorder.state === 'recording') {
    try { _webCamRecorder.stop(); } catch (e) { handleAppError('stopWebCamRecorder', e); }
  }
  if (_webCamStream) {
    _webCamStream.getTracks().forEach(t => {
      try { t.stop(); } catch (e) { handleAppError('stopWebCamTrack', e); }
    });
    _webCamStream = null;
  }
}

async function openWebCameraModal(sourceType, targetId, mode = 'video') {
  try {
    _webCamStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: mode === 'video'
    });
  } catch (e) {
    handleAppError('openWebCameraModal', e, { notifyUser: true, fallbackMsg: 'تعذر الوصول للكاميرا — جرب اختيار ملف من الجهاز' });
    return;
  }

  openModal(mode === 'video' ? 'تصوير فيديو بالكاميرا (بث مباشر منخفض الذاكرة)' : 'التقاط صورة بالكاميرا', `
    <div class="space-y-3 text-xs">
      <div class="relative rounded-2xl overflow-hidden bg-black aspect-video border border-zinc-700">
        <video id="webCamPreview" autoplay muted playsinline class="w-full h-full object-cover"></video>
        <div id="webCamRecBadge" class="hidden absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full bg-red-600 text-white font-bold text-[11px] flex items-center gap-1.5">
          <span class="w-2 h-2 rounded-full bg-white animate-pulse"></span>
          <span id="webCamTimerTxt">0:00 / 3:00</span>
        </div>
      </div>
      <div class="text-[10px] text-zinc-500 flex items-center justify-between">
        <span>الحد الأقصى للفيديو: 3 دقائق (95 MB) لتجنب امتلاء الذاكرة</span>
        <span id="webCamSizeTxt" class="font-bold">0 B</span>
      </div>
      <div class="flex items-center gap-2">
        ${mode === 'image' ? `
          <button onclick="captureWebCamPhoto('${escAttr(sourceType)}', '${escAttr(targetId)}')" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">التقاط وحفظ الصورة</button>
        ` : `
          <button id="webCamRecBtn" onclick="toggleWebCamVideoRec('${escAttr(sourceType)}', '${escAttr(targetId)}')" class="flex-1 bg-red-600 hover:bg-red-700 text-white py-2.5 rounded-xl font-bold">بدء تسجيل الفيديو</button>
        `}
        <button onclick="stopWebCameraStream(true); closeModal();" class="px-4 py-2.5 rounded-xl bg-zinc-200 dark:bg-zinc-800 font-bold">إلغاء</button>
      </div>
    </div>`);
  const prev = document.getElementById('webCamPreview');
  if (prev) prev.srcObject = _webCamStream;
}

function captureWebCamPhoto(sourceType, targetId) {
  const prev = document.getElementById('webCamPreview');
  if (!prev) return;
  const opCtx = beginAsyncOp('media_capture', {
    sourceType,
    targetId,
    clientProjectId: (sourceType === 'client' && typeof _activeClientProjectId !== 'undefined') ? _activeClientProjectId : null
  });
  const c = document.createElement('canvas');
  c.width = prev.videoWidth || 1280;
  c.height = prev.videoHeight || 720;
  c.getContext('2d').drawImage(prev, 0, 0, c.width, c.height);
  c.toBlob(async (blob) => {
    stopWebCameraStream(true);
    closeModal();
    if (!blob || !isAsyncOpValid(opCtx)) return;
    const f = new File([blob], `camera_${nowTrustedMs()}.jpg`, { type: 'image/jpeg' });
    await processWebMediaFiles(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, [f], opCtx.snapshot);
  }, 'image/jpeg', 0.88);
}

function toggleWebCamVideoRec(sourceType, targetId) {
  if (_webCamRecorder && _webCamRecorder.state === 'recording') {
    _webCamDiscard = false;
    _webCamRecorder.stop();
    clearInterval(_webCamTimer);
    return;
  }
  if (!_webCamStream) return;

  const opCtx = beginAsyncOp('media_capture', {
    sourceType,
    targetId,
    clientProjectId: (sourceType === 'client' && typeof _activeClientProjectId !== 'undefined') ? _activeClientProjectId : null
  });
  const uploadId = uid('recvid');
  _webCamUploadId = uploadId;
  _webCamChunkSeq = 0;
  _webCamTotalBytes = 0;
  _webCamDiscard = false;
  _webCamChunkChain = Promise.resolve();

  const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    .find(t => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';

  const recOpts = mimeType
    ? { mimeType, videoBitsPerSecond: 1400000, audioBitsPerSecond: 96000 }
    : { videoBitsPerSecond: 1400000 };
  _webCamRecorder = new MediaRecorder(_webCamStream, recOpts);
  const native = getNativePlugin();
  const ext = (mimeType || '').includes('mp4') ? 'mp4' : 'webm';

  _webCamRecorder.ondataavailable = (e) => {
    if (!e.data || e.data.size <= 0 || _webCamDiscard) return;
    const chunkBlob = e.data;
    const seq = _webCamChunkSeq++;
    _webCamTotalBytes += chunkBlob.size;

    const sizeEl = document.getElementById('webCamSizeTxt');
    if (sizeEl) sizeEl.textContent = fmtBytes(_webCamTotalBytes);

    // Flush chunk directly to IndexedDB / Native disk staging so JS heap stays near zero!
    _webCamChunkChain = _webCamChunkChain.then(async () => {
      if (_webCamDiscard) return;
      if (native && native.appendMediaChunk) {
        const b64 = await blobToBase64(chunkBlob);
        await native.appendMediaChunk({ uploadId, ext, base64: b64 });
      } else {
        await idbPutVideoChunk(uploadId, seq, chunkBlob);
      }
    }).catch((err) => {
      handleAppError('webCamChunkWrite', err, { notifyUser: true });
      if (_webCamRecorder && _webCamRecorder.state === 'recording') {
        try { _webCamRecorder.stop(); } catch (se) { handleAppError('autoStopRecorder', se); }
      }
    });

    if (_webCamTotalBytes >= _MAX_WEB_VIDEO_BYTES && _webCamRecorder && _webCamRecorder.state === 'recording') {
      showToast('تم بلوغ الحد الأقصى لحجم الفيديو (95 MB) — جاري الإيقاف والحفظ');
      _webCamRecorder.stop();
    }
  };

  _webCamRecorder.onstop = async () => {
    const usedMime = (_webCamRecorder && _webCamRecorder.mimeType) || mimeType || 'video/webm';
    const recordedCount = _webCamChunkSeq;
    const shouldDiscard = _webCamDiscard;
    stopWebCameraStream(false);
    closeModal();
    await _webCamChunkChain;

    if (shouldDiscard || recordedCount === 0) {
      if (native && native.finalizeChunkedMedia) {
        native.finalizeChunkedMedia({ uploadId, ext, discard: true }).catch((err) => handleAppError('discardNativeVid', err));
      } else {
        await idbPurgeVideoChunks(uploadId, recordedCount + 5);
      }
      return;
    }

    if (native && native.finalizeChunkedMedia) {
      try {
        showMediaProgress(65, 'جاري إنهاء وحفظ الفيديو من المقاطع...');
        const item = await native.finalizeChunkedMedia({ uploadId, ext, name: `camera_video_${nowTrustedMs()}.${ext}`, discard: false });
        hideMediaProgress();
        if (item && item.ok && isAsyncOpValid(opCtx)) {
          await appendCapturedItemsToEntity(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, [item], opCtx.snapshot);
        }
      } catch (err) {
        hideMediaProgress();
        handleAppError('finalizeNativeChunkedMedia', err, { notifyUser: true });
      }
      return;
    }

    try {
      showMediaProgress(55, 'جاري تجميع مقاطع الفيديو وحفظه...');
      const blob = await idbAssembleAndDeleteVideoChunks(uploadId, recordedCount, usedMime);
      if (blob.size > 0 && isAsyncOpValid(opCtx)) {
        const f = new File([blob], `camera_video_${nowTrustedMs()}.${ext}`, { type: usedMime });
        await processWebMediaFiles(opCtx.snapshot.sourceType, opCtx.snapshot.targetId, [f], opCtx.snapshot);
      } else {
        hideMediaProgress();
      }
    } catch (err) {
      hideMediaProgress();
      handleAppError('assembleIdbVideoChunks', err, { notifyUser: true });
    }
  };

  _webCamSec = 0;
  _webCamRecorder.start(2000);
  const badge = document.getElementById('webCamRecBadge');
  const btn = document.getElementById('webCamRecBtn');
  if (badge) badge.classList.remove('hidden');
  if (btn) { btn.textContent = 'إيقاف وحفظ الفيديو'; btn.classList.replace('bg-red-600', 'bg-zinc-900'); }
  _webCamTimer = setInterval(() => {
    _webCamSec++;
    const txt = document.getElementById('webCamTimerTxt');
    if (txt) txt.textContent = `${formatVidTime(_webCamSec)} / 3:00`;
    if (_webCamSec >= _MAX_WEB_VIDEO_SECONDS && _webCamRecorder && _webCamRecorder.state === 'recording') {
      showToast('تم بلوغ الحد الأقصى لمدة الفيديو (3 دقائق) — جاري الحفظ');
      _webCamRecorder.stop();
    }
  }, 1000);
}

/* ==================== MODERN VIDEO PLAYER & LIGHTBOX ==================== */
function formatVidTime(sec) {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = Math.floor(sec % 60);
  if (h > 0) return `${h}:${m < 10 ? '0' : ''}${m}:${ss < 10 ? '0' : ''}${ss}`;
  return `${m}:${ss < 10 ? '0' : ''}${ss}`;
}

function buildModernVideoPlayerHtml(srcUrl, mediaItem) {
  const hasNativeFile = !!(getNativePlugin() && mediaItem && mediaItem.filePath);
  return `
    <div class="w-full max-w-2xl mx-auto flex flex-col items-center justify-center relative">
      <div class="relative w-full rounded-2xl overflow-hidden bg-black shadow-2xl border border-white/10">
        <video id="modernVid" src="${escAttr(srcUrl)}" playsinline preload="metadata" onclick="toggleModernVidPlay()"
          class="w-full max-h-[65vh] object-contain bg-black cursor-pointer"></video>
        <div id="modernVidLoading" class="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none">
          <div class="w-10 h-10 rounded-full border-4 border-white/30 border-t-red-500 animate-spin"></div>
        </div>
        <button id="modernVidCenterPlay" onclick="toggleModernVidPlay()" class="hidden absolute inset-0 m-auto w-16 h-16 rounded-full bg-red-600/90 hover:bg-red-600 text-white flex items-center justify-center shadow-2xl transition">
          <i data-lucide="play" class="w-7 h-7 fill-white"></i>
        </button>
        <div id="modernVidErr" class="hidden absolute inset-0 bg-black/85 flex flex-col items-center justify-center gap-3 p-4 text-center text-white text-xs">
          <div>تعذر تشغيل صيغة الفيديو داخل التطبيق</div>
          ${hasNativeFile ? `<button onclick="openCurrentLightboxExternal()" class="bg-red-600 px-4 py-2 rounded-xl font-bold">فتح بمشغل الهاتف</button>` : ''}
        </div>
      </div>

      <div class="w-full mt-3 bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-2xl p-3 space-y-2 text-white">
        <div class="flex items-center gap-2">
          <span id="mvCurTime" class="text-[11px] font-bold text-zinc-300 w-10 text-center">0:00</span>
          <input id="mvSeek" type="range" min="0" max="100" value="0" step="0.1" oninput="seekModernVid(this.value)"
            class="flex-1 h-1.5 accent-red-600 cursor-pointer rounded-lg" />
          <span id="mvDurTime" class="text-[11px] font-bold text-zinc-400 w-10 text-center">0:00</span>
        </div>
        <div class="flex items-center justify-between gap-1 text-xs pt-0.5 flex-wrap">
          <div class="flex items-center gap-1.5">
            <button onclick="toggleModernVidPlay()" class="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 font-bold flex items-center gap-1">
              <i id="mvPlayIcon" data-lucide="play" class="w-3.5 h-3.5"></i> <span id="mvPlayTxt">تشغيل</span>
            </button>
            <button onclick="skipModernVid(-10)" title="رجوع 10 ثواني" class="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-[11px]">-10ث</button>
            <button onclick="skipModernVid(10)" title="تقديم 10 ثواني" class="px-2 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-[11px]">+10ث</button>
            <button onclick="toggleModernVidMute()" class="p-1.5 rounded-xl bg-white/10 hover:bg-white/20">
              <i id="mvMuteIcon" data-lucide="volume-2" class="w-4 h-4"></i>
            </button>
          </div>
          <div class="flex items-center gap-1.5">
            <button id="mvSpeedBtn" onclick="cycleModernVidSpeed()" class="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-[11px]">1x</button>
            <button onclick="fullscreenModernVid()" title="ملء الشاشة" class="p-1.5 rounded-xl bg-white/10 hover:bg-white/20">
              <i data-lucide="maximize" class="w-4 h-4"></i>
            </button>
            ${hasNativeFile ? `<button onclick="openCurrentLightboxExternal()" title="فتح بمشغل خارجي" class="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 font-bold text-[11px]">مشغل الهاتف</button>` : ''}
          </div>
        </div>
      </div>
    </div>`;
}

function initModernVidEvents() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  const loader = document.getElementById('modernVidLoading');
  const centerPlay = document.getElementById('modernVidCenterPlay');
  const errBox = document.getElementById('modernVidErr');

  v.onloadedmetadata = () => {
    const d = document.getElementById('mvDurTime');
    if (d) d.textContent = formatVidTime(v.duration);
  };
  v.oncanplay = () => {
    if (loader) loader.classList.add('hidden');
    if (centerPlay && v.paused) centerPlay.classList.remove('hidden');
  };
  v.onwaiting = () => { if (loader) loader.classList.remove('hidden'); };
  v.onplaying = () => { if (loader) loader.classList.add('hidden'); };
  v.ontimeupdate = () => {
    const c = document.getElementById('mvCurTime');
    const sk = document.getElementById('mvSeek');
    if (c) c.textContent = formatVidTime(v.currentTime);
    if (sk && v.duration) sk.value = (v.currentTime / v.duration) * 100;
  };
  v.onplay = () => {
    if (centerPlay) centerPlay.classList.add('hidden');
    const txt = document.getElementById('mvPlayTxt');
    const ic = document.getElementById('mvPlayIcon');
    if (txt) txt.textContent = 'إيقاف';
    if (ic) { ic.setAttribute('data-lucide', 'pause'); renderLucide(ic.parentElement); }
  };
  v.onpause = () => {
    if (centerPlay) centerPlay.classList.remove('hidden');
    const txt = document.getElementById('mvPlayTxt');
    const ic = document.getElementById('mvPlayIcon');
    if (txt) txt.textContent = 'تشغيل';
    if (ic) { ic.setAttribute('data-lucide', 'play'); renderLucide(ic.parentElement); }
  };
  v.onerror = () => {
    if (loader) loader.classList.add('hidden');
    if (centerPlay) centerPlay.classList.add('hidden');
    if (errBox) errBox.classList.remove('hidden');
  };
}

function toggleModernVidPlay() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  if (v.paused) v.play().catch(() => {}); else v.pause();
}

function skipModernVid(deltaSec) {
  const v = document.getElementById('modernVid');
  if (!v) return;
  const maxDur = isFinite(v.duration) ? v.duration : (v.currentTime + Math.abs(deltaSec));
  v.currentTime = Math.max(0, Math.min(maxDur, v.currentTime + deltaSec));
}

function seekModernVid(pct) {
  const v = document.getElementById('modernVid');
  if (v && isFinite(v.duration) && v.duration > 0) v.currentTime = (Number(pct) / 100) * v.duration;
}

function toggleModernVidMute() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  v.muted = !v.muted;
  const ic = document.getElementById('mvMuteIcon');
  if (ic) { ic.setAttribute('data-lucide', v.muted ? 'volume-x' : 'volume-2'); renderLucide(ic.parentElement); }
}

function cycleModernVidSpeed() {
  const v = document.getElementById('modernVid');
  const btn = document.getElementById('mvSpeedBtn');
  if (!v || !btn) return;
  const speeds = [1, 1.25, 1.5, 2];
  const next = speeds[(speeds.indexOf(v.playbackRate) + 1) % speeds.length];
  v.playbackRate = next;
  btn.textContent = next + 'x';
}

function fullscreenModernVid() {
  const v = document.getElementById('modernVid');
  if (!v) return;
  if (v.requestFullscreen) v.requestFullscreen().catch(() => {});
  else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen();
}

function getSortedClientMediaLogs(c) {
  if (!c) return [];
  const sortedLogs = [...(c.logs || [])].sort((a, b) => {
    if (!!a.starred !== !!b.starred) return a.starred ? -1 : 1;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  const flat = [];
  for (let i = 0; i < sortedLogs.length; i++) {
    const l = sortedLogs[i];
    const items = (typeof getLogMediaList === 'function')
      ? getLogMediaList(l)
      : (Array.isArray(l.mediaItems) && l.mediaItems.length ? l.mediaItems : (l.media ? [l.media] : []));
    for (let j = 0; j < items.length; j++) {
      const m = items[j];
      if (!m) continue;
      flat.push({
        ...m,
        _logId: l.id,
        _inLogIdx: j,
        _origIdx: flat.length
      });
    }
  }
  return flat;
}

function getLbTarget() {
  if (lbSourceType === 'material') {
    const it = findMediaEntity('material', lbTargetId);
    return it ? { name: it.name, list: getSortedMedia(it) } : null;
  }
  if (lbSourceType === 'client') {
    const c = appData.clients.find(x => x.id === lbTargetId);
    if (!c) return null;
    const flatMedia = getSortedClientMediaLogs(c);
    return { name: c.name, list: flatMedia };
  }
  if (lbSourceType === 'portfolio') {
    const w = appData.portfolio.find(x => x.id === lbTargetId);
    if (!w) return null;
    return { name: `${w.title} (${w.client || w.area})`, list: getSortedMedia(w) };
  }
  const n = appData.nodes.find(x => x.id === lbTargetId);
  return n ? { name: n.name, list: getSortedMedia(n) } : null;
}

function openLightbox(targetId, idx, sourceType = 'node') {
  lbSourceType = sourceType;
  lbTargetId = targetId;
  lbIndex = Math.max(0, Number(idx) || 0);
  _lbDrawMode = false;
  _lbDrawStrokes = [];
  _lbActiveStroke = null;
  resetLbZoomState();
  document.getElementById('lightbox').classList.remove('hidden');
  renderLightbox();
}

function closeLightbox() {
  const v = document.getElementById('modernVid');
  if (v) {
    v.pause();
    v.removeAttribute('src');
    v.load();
  }
  if (_activeLbRevokeUrl) {
    URL.revokeObjectURL(_activeLbRevokeUrl);
    _activeLbRevokeUrl = null;
  }
  _activeLbImgUrl = '';
  _lbDrawMode = false;
  _lbDrawStrokes = [];
  _lbActiveStroke = null;
  resetLbZoomState();
  const tb = document.getElementById('lbDrawToolbar');
  if (tb) tb.classList.add('hidden');
  const cap = document.getElementById('lbCaption');
  if (cap) cap.classList.remove('hidden');
  const imgCtrls = document.getElementById('lbImgControls');
  if (imgCtrls) imgCtrls.classList.add('hidden');
  document.getElementById('lightbox').classList.add('hidden');
  document.getElementById('lbContent').innerHTML = '';
}

function resetLbZoomState() {
  _lbZoom = 1;
  _lbPanX = 0;
  _lbPanY = 0;
  _lbDragActive = false;
  _lbWasMultiTouch = false;
  applyLbZoomTransform();
}

function lbResetZoom() {
  resetLbZoomState();
}

function lbAdjustZoom(delta) {
  if (_lbDrawMode) return showToast('أغلق وضع الرسم للتكبير أو استخدم إصبعين بعد الحفظ');
  const next = Math.max(1, Math.min(4, Math.round((_lbZoom + delta) * 100) / 100));
  _lbZoom = next;
  if (_lbZoom <= 1) {
    _lbPanX = 0;
    _lbPanY = 0;
  }
  applyLbZoomTransform();
}

function lbToggleDoubleZoom(ev) {
  if (_lbDrawMode) return;
  if (_lbZoom > 1.05) {
    resetLbZoomState();
  } else {
    _lbZoom = 2.5;
    _lbPanX = 0;
    _lbPanY = 0;
    applyLbZoomTransform();
  }
}

function lbWheelZoom(ev) {
  if (_lbDrawMode) return;
  ev.preventDefault();
  const delta = ev.deltaY < 0 ? 0.35 : -0.35;
  lbAdjustZoom(delta);
}

function clampLbPan() {
  const wrap = document.getElementById('lbTransformWrap');
  const vp = document.getElementById('lbImgViewport');
  if (!wrap || !vp || _lbZoom <= 1) {
    _lbPanX = 0;
    _lbPanY = 0;
    return;
  }
  const maxX = Math.max(80, (wrap.offsetWidth * (_lbZoom - 1)) / 2 + 40);
  const maxY = Math.max(80, (wrap.offsetHeight * (_lbZoom - 1)) / 2 + 40);
  _lbPanX = Math.max(-maxX, Math.min(maxX, _lbPanX));
  _lbPanY = Math.max(-maxY, Math.min(maxY, _lbPanY));
}

function applyLbZoomTransform() {
  clampLbPan();
  const wrap = document.getElementById('lbTransformWrap');
  if (wrap) {
    wrap.style.transform = `translate(${_lbPanX}px, ${_lbPanY}px) scale(${_lbZoom})`;
  }
  const badge = document.getElementById('lbZoomBadge');
  if (badge) badge.textContent = `${Math.round(_lbZoom * 100)}%`;
  const prevBtn = document.getElementById('lbPrevBtn');
  const nextBtn = document.getElementById('lbNextBtn');
  const hideNav = _lbDrawMode || _lbZoom > 1.05;
  if (prevBtn) prevBtn.classList.toggle('hidden', hideNav);
  if (nextBtn) nextBtn.classList.toggle('hidden', hideNav);
}

function lbStep(dir) {
  if (_lbDrawMode) return;
  const t = getLbTarget();
  const list = t ? t.list : [];
  if (!list.length) return;
  lbIndex = (lbIndex + dir + list.length) % list.length;
  renderLightbox();
}

function lbGetPointOnCanvas(clientX, clientY) {
  const canvas = document.getElementById('lbDrawCanvas');
  if (!canvas) return { x: 0.5, y: 0.5 };
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return { x: 0.5, y: 0.5 };
  return {
    x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height))
  };
}

function lbTouchStart(e) {
  if (_lbDrawMode) {
    if (e.touches && e.touches.length === 1) {
      const pt = lbGetPointOnCanvas(e.touches[0].clientX, e.touches[0].clientY);
      _lbActiveStroke = {
        tool: _lbDrawTool,
        color: _lbDrawColor,
        widthRatio: _LB_DRAW_WIDTHS[_lbDrawWidthIdx] || 0.008,
        points: [pt]
      };
      redrawLbCanvas();
    }
    return;
  }
  const hasImg = !!document.getElementById('lbZoomImg');
  if (hasImg && e.touches && e.touches.length === 2) {
    _lbWasMultiTouch = true;
    _lbDragActive = false;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    _lbPinchStartDist = Math.hypot(dx, dy) || 1;
    _lbPinchStartZoom = _lbZoom;
    return;
  }
  if (e.touches && e.touches.length === 1) {
    const now = Date.now();
    if (hasImg && now - _lbLastTapTs < 280) {
      _lbLastTapTs = 0;
      lbToggleDoubleZoom(e);
      return;
    }
    _lbLastTapTs = now;
    if (hasImg && _lbZoom > 1.05) {
      _lbDragActive = true;
      _lbDragMoved = false;
      _lbDragStartX = e.touches[0].clientX;
      _lbDragStartY = e.touches[0].clientY;
      _lbStartPanX = _lbPanX;
      _lbStartPanY = _lbPanY;
      return;
    }
    lbTouchX = e.changedTouches[0].screenX;
  }
}

function lbTouchMove(e) {
  if (_lbDrawMode) {
    if (_lbActiveStroke && e.touches && e.touches.length === 1) {
      e.preventDefault();
      const pt = lbGetPointOnCanvas(e.touches[0].clientX, e.touches[0].clientY);
      if (_lbActiveStroke.tool === 'pen') {
        _lbActiveStroke.points.push(pt);
      } else {
        _lbActiveStroke.points[1] = pt;
      }
      redrawLbCanvas();
    }
    return;
  }
  const hasImg = !!document.getElementById('lbZoomImg');
  if (hasImg && e.touches && e.touches.length === 2) {
    e.preventDefault();
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy) || 1;
    _lbZoom = Math.max(1, Math.min(4, _lbPinchStartZoom * (dist / Math.max(1, _lbPinchStartDist))));
    if (_lbZoom <= 1.02) { _lbZoom = 1; _lbPanX = 0; _lbPanY = 0; }
    applyLbZoomTransform();
    return;
  }
  if (hasImg && _lbDragActive && _lbZoom > 1.05 && e.touches && e.touches.length === 1) {
    e.preventDefault();
    const dx = e.touches[0].clientX - _lbDragStartX;
    const dy = e.touches[0].clientY - _lbDragStartY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) _lbDragMoved = true;
    _lbPanX = _lbStartPanX + dx;
    _lbPanY = _lbStartPanY + dy;
    applyLbZoomTransform();
  }
}

function lbTouchEnd(e) {
  if (_lbDrawMode) {
    if (_lbActiveStroke) {
      if (_lbActiveStroke.points.length >= 1) {
        if (_lbActiveStroke.tool !== 'pen' && _lbActiveStroke.points.length < 2) {
          _lbActiveStroke.points.push(_lbActiveStroke.points[0]);
        }
        _lbDrawStrokes.push(_lbActiveStroke);
      }
      _lbActiveStroke = null;
      redrawLbCanvas();
    }
    return;
  }
  if (_lbWasMultiTouch) {
    if (!e.touches || e.touches.length === 0) _lbWasMultiTouch = false;
    return;
  }
  if (_lbDragActive) {
    _lbDragActive = false;
    return;
  }
  if (_lbZoom <= 1.05 && e.changedTouches && e.changedTouches.length === 1) {
    const diff = e.changedTouches[0].screenX - lbTouchX;
    if (Math.abs(diff) > 45) lbStep(diff > 0 ? -1 : 1);
  }
}

function lbMouseDown(e) {
  if (_lbDrawMode) {
    if (e.button !== 0) return;
    e.preventDefault();
    const pt = lbGetPointOnCanvas(e.clientX, e.clientY);
    _lbActiveStroke = {
      tool: _lbDrawTool,
      color: _lbDrawColor,
      widthRatio: _LB_DRAW_WIDTHS[_lbDrawWidthIdx] || 0.008,
      points: [pt]
    };
    redrawLbCanvas();
    return;
  }
  if (_lbZoom > 1.05 && e.button === 0) {
    _lbDragActive = true;
    _lbDragStartX = e.clientX;
    _lbDragStartY = e.clientY;
    _lbStartPanX = _lbPanX;
    _lbStartPanY = _lbPanY;
  }
}

function lbMouseMove(e) {
  if (_lbDrawMode && _lbActiveStroke) {
    e.preventDefault();
    const pt = lbGetPointOnCanvas(e.clientX, e.clientY);
    if (_lbActiveStroke.tool === 'pen') _lbActiveStroke.points.push(pt);
    else _lbActiveStroke.points[1] = pt;
    redrawLbCanvas();
    return;
  }
  if (_lbDragActive && _lbZoom > 1.05) {
    _lbPanX = _lbStartPanX + (e.clientX - _lbDragStartX);
    _lbPanY = _lbStartPanY + (e.clientY - _lbDragStartY);
    applyLbZoomTransform();
  }
}

function lbMouseUp(e) {
  if (_lbDrawMode && _lbActiveStroke) {
    if (_lbActiveStroke.tool !== 'pen' && _lbActiveStroke.points.length < 2) {
      _lbActiveStroke.points.push(_lbActiveStroke.points[0]);
    }
    _lbDrawStrokes.push(_lbActiveStroke);
    _lbActiveStroke = null;
    redrawLbCanvas();
    return;
  }
  _lbDragActive = false;
}

/* ==================== IMAGE MARKUP / DRAWING OVERLAY ==================== */
function onLbZoomImgLoaded() {
  syncLbCanvasResolution();
  applyLbZoomTransform();
}

function syncLbCanvasResolution() {
  const img = document.getElementById('lbZoomImg');
  const canvas = document.getElementById('lbDrawCanvas');
  if (!img || !canvas) return;
  const w = img.clientWidth || img.naturalWidth || 400;
  const h = img.clientHeight || img.naturalHeight || 300;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  redrawLbCanvas();
}

function drawStrokeOnCtx(ctx, w, h, stroke) {
  if (!stroke || !Array.isArray(stroke.points) || !stroke.points.length) return;
  const lw = Math.max(2, (stroke.widthRatio || 0.008) * Math.min(w, h));
  ctx.save();
  ctx.strokeStyle = stroke.color || '#dc2626';
  ctx.fillStyle = stroke.color || '#dc2626';
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const pts = stroke.points;
  if (stroke.tool === 'rect') {
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const x = p0.x * w, y = p0.y * h;
    const rw = (p1.x - p0.x) * w, rh = (p1.y - p0.y) * h;
    ctx.strokeRect(x, y, rw, rh);
  } else if (stroke.tool === 'arrow') {
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const x1 = p0.x * w, y1 = p0.y * h;
    const x2 = p1.x * w, y2 = p1.y * h;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, lw * 3.8);
    if (Math.hypot(x2 - x1, y2 - y1) > 4) {
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
  } else {
    ctx.beginPath();
    if (pts.length === 1) {
      ctx.arc(pts[0].x * w, pts[0].y * h, lw / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(pts[0].x * w, pts[0].y * h);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x * w, pts[i].y * h);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function redrawLbCanvas() {
  const canvas = document.getElementById('lbDrawCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < _lbDrawStrokes.length; i++) {
    drawStrokeOnCtx(ctx, canvas.width, canvas.height, _lbDrawStrokes[i]);
  }
  if (_lbActiveStroke) {
    drawStrokeOnCtx(ctx, canvas.width, canvas.height, _lbActiveStroke);
  }
}

function toggleLbDrawMode(forceState = null) {
  const img = document.getElementById('lbZoomImg');
  if (!img) return;
  _lbDrawMode = (forceState === null) ? !_lbDrawMode : !!forceState;
  const canvas = document.getElementById('lbDrawCanvas');
  const tb = document.getElementById('lbDrawToolbar');
  const cap = document.getElementById('lbCaption');
  const toggleBtn = document.getElementById('lbDrawToggleBtn');

  if (_lbDrawMode) {
    resetLbZoomState();
    if (canvas) canvas.classList.remove('hidden');
    if (tb) tb.classList.remove('hidden');
    if (cap) cap.classList.add('hidden');
    if (toggleBtn) {
      toggleBtn.classList.add('bg-red-600', 'text-white');
      toggleBtn.classList.remove('bg-white/10');
    }
    syncLbCanvasResolution();
    renderLbDrawToolbar();
  } else {
    _lbActiveStroke = null;
    if (canvas) canvas.classList.add('hidden');
    if (tb) tb.classList.add('hidden');
    if (cap) cap.classList.remove('hidden');
    if (toggleBtn) {
      toggleBtn.classList.remove('bg-red-600', 'text-white');
      toggleBtn.classList.add('bg-white/10');
    }
    applyLbZoomTransform();
  }
}

function setLbDrawTool(tool) {
  _lbDrawTool = tool || 'pen';
  renderLbDrawToolbar();
}

function setLbDrawColor(color) {
  _lbDrawColor = color || '#dc2626';
  renderLbDrawToolbar();
}

function cycleLbDrawWidth() {
  _lbDrawWidthIdx = (_lbDrawWidthIdx + 1) % _LB_DRAW_WIDTHS.length;
  renderLbDrawToolbar();
}

function lbUndoDraw() {
  if (!_lbDrawStrokes.length) return;
  _lbDrawStrokes.pop();
  redrawLbCanvas();
}

function lbClearDraw() {
  _lbDrawStrokes = [];
  _lbActiveStroke = null;
  redrawLbCanvas();
}

function renderLbDrawToolbar() {
  const tb = document.getElementById('lbDrawToolbar');
  if (!tb || !_lbDrawMode) return;
  const widthLabels = ['رفيع', 'وسط', 'عريض'];
  const colors = ['#dc2626', '#eab308', '#2563eb', '#16a34a', '#ffffff', '#18181b'];
  const toolBtn = (key, label, icon) => `
    <button type="button" onclick="setLbDrawTool('${key}')"
      class="px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1 ${_lbDrawTool === key ? 'bg-red-600 text-white' : 'bg-white/10 text-zinc-200 hover:bg-white/20'}">
      <i data-lucide="${icon}" class="w-3.5 h-3.5"></i> ${label}
    </button>`;

  tb.innerHTML = `
    <div class="flex items-center justify-between gap-2 flex-wrap">
      <div class="flex items-center gap-1">
        ${toolBtn('pen', 'قلم', 'pencil')}
        ${toolBtn('arrow', 'سهم', 'move-up-left')}
        ${toolBtn('rect', 'مربع', 'square')}
      </div>
      <div class="flex items-center gap-1">
        <button type="button" onclick="cycleLbDrawWidth()" class="px-2 py-1.5 rounded-xl bg-white/10 text-[11px] font-bold">سمك: ${widthLabels[_lbDrawWidthIdx]}</button>
        <button type="button" onclick="lbUndoDraw()" title="تراجع" class="p-1.5 rounded-xl bg-white/10 hover:bg-white/20"><i data-lucide="undo-2" class="w-4 h-4"></i></button>
        <button type="button" onclick="lbClearDraw()" title="مسح الرسم" class="p-1.5 rounded-xl bg-white/10 hover:bg-red-600/80"><i data-lucide="eraser" class="w-4 h-4"></i></button>
      </div>
    </div>

    <div class="flex items-center justify-between gap-2 flex-wrap">
      <div class="flex items-center gap-2">
        ${colors.map(col => `
          <button type="button" onclick="setLbDrawColor('${col}')"
            style="background-color:${col}"
            class="w-6 h-6 rounded-full border-2 ${_lbDrawColor === col ? 'border-white ring-2 ring-red-500 scale-110' : 'border-white/30'} transition"></button>
        `).join('')}
      </div>
      <div class="flex items-center gap-1.5 flex-wrap">
        <button type="button" onclick="toggleLbDrawMode(false)" class="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-bold">إلغاء</button>
        <button type="button" onclick="saveLbDrawing('replace')" class="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-extrabold">استبدال الأصلية</button>
        <button type="button" onclick="saveLbDrawing('copy')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-extrabold flex items-center gap-1">
          <i data-lucide="check" class="w-3.5 h-3.5"></i> حفظ نسخة
        </button>
      </div>
    </div>`;
  renderLucide(tb);
}

function loadBitmapImageSafe(url) {
  return new Promise(async (resolve, reject) => {
    try {
      const resp = await fetch(url);
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(objUrl);
        resolve(im);
      };
      im.onerror = (e) => {
        URL.revokeObjectURL(objUrl);
        reject(e);
      };
      im.src = objUrl;
    } catch (e) {
      const img = document.getElementById('lbZoomImg');
      if (img && img.complete && img.naturalWidth) resolve(img);
      else reject(e);
    }
  });
}

async function saveLbDrawing(mode = 'copy') {
  if (_lbSavingDrawing) return;
  if (!_lbDrawStrokes.length) {
    return showToast('ارسم أو حدد على الصورة أولاً قبل الحفظ');
  }
  const t = getLbTarget();
  const origMedia = t && t.list[lbIndex];
  if (!origMedia || origMedia.kind !== 'image') return;

  const capSourceType = lbSourceType;
  const capTargetId = lbTargetId;
  const capOrigMedia = { ...origMedia };
  _lbSavingDrawing = true;
  showMediaProgress(35, 'جاري دمج الرسم وحفظ الصورة...');
  try {
    const resolved = await resolveMediaPlayableUrl(capOrigMedia, false);
    const srcUrl = (resolved && resolved.url) || _activeLbImgUrl;
    if (!srcUrl) throw createTypedError('IO_FAILED', 'تعذر تحميل الصورة الأصلية');
    const srcImg = await loadBitmapImageSafe(srcUrl);

    const w = srcImg.naturalWidth || srcImg.width || 1200;
    const h = srcImg.naturalHeight || srcImg.height || 900;
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    ctx.drawImage(srcImg, 0, 0, w, h);
    for (let i = 0; i < _lbDrawStrokes.length; i++) {
      drawStrokeOnCtx(ctx, w, h, _lbDrawStrokes[i]);
    }

    const fullBlob = await new Promise((res) => off.toBlob(b => res(b), 'image/jpeg', 0.9));
    if (!fullBlob) throw createTypedError('IO_FAILED', 'تعذر تصدير الصورة');
    const thumbBlob = await compressImageBlob(fullBlob, 360, 0.72);

    const key = uid('draw');
    const saved = await saveMediaBinary(key, fullBlob, 'jpg', 'media');
    if (!saved || !saved.verified) throw createTypedError('IO_VERIFICATION_FAILED', 'فشل التحقق من حفظ الصورة المعدّلة');
    let thumbSaved = { filePath: '', blobKey: '' };
    try {
      thumbSaved = await saveMediaBinary(`${key}_thumb`, thumbBlob, 'jpg', 'media/thumbs');
    } catch (te) { handleAppError('saveLbDrawing:thumb', te); }

    const baseName = String(capOrigMedia.name || 'image.jpg').replace(/\.[^.]+$/, '');
    const stamp = nextHlcStamp();
    const newMediaObj = {
      id: uid('mimg'),
      kind: 'image',
      name: mode === 'copy' ? `${baseName}_edited.jpg` : (capOrigMedia.name || `${key}.jpg`),
      filePath: saved.filePath,
      thumbPath: thumbSaved.filePath || '',
      blobKey: saved.blobKey,
      thumbBlobKey: thumbSaved.blobKey || '',
      size: saved.size || fullBlob.size,
      mimeType: 'image/jpeg',
      starred: !!capOrigMedia.starred,
      verified: true,
      createdAt: stamp.hlcMs,
      createdAtUtc: stamp.utcIso
    };

    if (capSourceType === 'client') {
      const c = appData.clients.find(x => x.id === capTargetId);
      if (c) {
        const log = (c.logs || []).find(l => l.id === capOrigMedia._logId);
        if (log) {
          if (!Array.isArray(log.mediaItems)) log.mediaItems = log.media ? [log.media] : [];
          if (mode === 'replace') {
            const old = log.mediaItems[capOrigMedia._inLogIdx];
            if (old) await deleteMediaBinaryFiles(old);
            log.mediaItems[capOrigMedia._inLogIdx] = newMediaObj;
          } else {
            log.mediaItems.push(newMediaObj);
          }
          log.media = log.mediaItems[0] || null;
          c.updatedAt = stamp.hlcMs;
          saveData('clients');
          if (typeof renderClientDetail === 'function' && activeClientId === c.id) renderClientDetail(c.id);
          if (mode === 'copy' && lbTargetId === capTargetId) {
            const refreshed = getLbTarget();
            const newIdx = refreshed ? refreshed.list.findIndex(x => x.id === newMediaObj.id) : -1;
            if (newIdx >= 0) lbIndex = newIdx;
          }
        }
      }
    } else {
      const ent = findMediaEntity(capSourceType, capTargetId);
      if (ent) {
        ent.media = ent.media || [];
        if (mode === 'replace' && ent.media[capOrigMedia._origIdx]) {
          await deleteMediaBinaryFiles(ent.media[capOrigMedia._origIdx]);
          ent.media[capOrigMedia._origIdx] = newMediaObj;
        } else {
          ent.media.push(newMediaObj);
          if (lbTargetId === capTargetId) {
            const refreshed = getLbTarget();
            const newIdx = refreshed ? refreshed.list.findIndex(x => x.id === newMediaObj.id) : -1;
            if (newIdx >= 0) lbIndex = newIdx;
          }
        }
        ent.updatedAt = stamp.hlcMs;
        saveData(tableForMediaSource(capSourceType));
        rerenderMediaOwner(capSourceType, capTargetId);
      }
    }

    hideMediaProgress();
    _lbDrawStrokes = [];
    _lbActiveStroke = null;
    toggleLbDrawMode(false);
    await renderLightbox();
    showToast(mode === 'copy' ? 'تم حفظ الصورة المرسومة كنسخة جديدة' : 'تم حفظ التعديلات على الصورة');
  } catch (e) {
    hideMediaProgress();
    handleAppError('saveLbDrawing', e, { notifyUser: true, fallbackMsg: 'تعذر حفظ الرسم على الصورة' });
  } finally {
    _lbSavingDrawing = false;
  }
}

async function renderLightbox() {
  const t = getLbTarget();
  const list = t ? t.list : [];
  if (!list.length) { closeLightbox(); return; }
  if (lbIndex >= list.length) lbIndex = list.length - 1;
  if (lbIndex < 0) lbIndex = 0;

  _lbDrawMode = false;
  _lbDrawStrokes = [];
  _lbActiveStroke = null;
  resetLbZoomState();
  const tb = document.getElementById('lbDrawToolbar');
  if (tb) tb.classList.add('hidden');
  const cap = document.getElementById('lbCaption');
  if (cap) cap.classList.remove('hidden');

  const m = list[lbIndex];
  const prevVid = document.getElementById('modernVid');
  if (prevVid) { prevVid.pause(); prevVid.removeAttribute('src'); prevVid.load(); }
  if (_activeLbRevokeUrl) { URL.revokeObjectURL(_activeLbRevokeUrl); _activeLbRevokeUrl = null; }

  const imgCtrls = document.getElementById('lbImgControls');
  if (imgCtrls) imgCtrls.classList.toggle('hidden', m.kind === 'video');

  document.getElementById('lbCounter').textContent = `${lbIndex + 1} / ${list.length}`;
  const metaParts = [t.name];
  if (m.name) metaParts.push(m.name);
  if (m.size) metaParts.push(fmtBytes(m.size));
  if (m.durationMs) metaParts.push(fmtDuration(m.durationMs));
  document.getElementById('lbCaption').textContent = metaParts.join(' — ');

  const lbContent = document.getElementById('lbContent');
  lbContent.innerHTML = '<div class="text-white/80 text-xs font-bold">جاري التحميل...</div>';

  const resolved = await resolveMediaPlayableUrl(m, false);
  if (resolved.revoke) _activeLbRevokeUrl = resolved.url;
  _activeLbImgUrl = resolved.url || '';

  if (m.kind === 'video') {
    if (!resolved.url) {
      lbContent.innerHTML = '<div class="text-white text-xs">تعذر تحميل الفيديو — تأكد من وجود الملف في المجلد المستقل</div>';
      return;
    }
    lbContent.innerHTML = buildModernVideoPlayerHtml(resolved.url, m);
    renderLucide(lbContent);
    initModernVidEvents();
  } else {
    if (!resolved.url) {
      lbContent.innerHTML = '<div class="text-white text-xs">تعذر تحميل الصورة</div>';
      return;
    }
    lbContent.innerHTML = `
      <div id="lbImgViewport" class="relative w-full h-full flex items-center justify-center overflow-hidden touch-none"
           onwheel="lbWheelZoom(event)" onmousedown="lbMouseDown(event)" onmousemove="lbMouseMove(event)" onmouseup="lbMouseUp(event)" ondblclick="lbToggleDoubleZoom(event)">
        <div id="lbTransformWrap" class="relative inline-flex items-center justify-center origin-center transition-transform duration-75" style="transform: translate(0px, 0px) scale(1);">
          <img id="lbZoomImg" crossorigin="anonymous" src="${escAttr(resolved.url)}" onload="onLbZoomImgLoaded()"
            class="max-w-full max-h-[78vh] object-contain rounded-xl shadow-2xl pointer-events-none select-none" />
          <canvas id="lbDrawCanvas" class="hidden absolute inset-0 w-full h-full touch-none cursor-crosshair"></canvas>
        </div>
      </div>`;
    renderLucide(lbContent);
    applyLbZoomTransform();
  }
}

async function openCurrentLightboxExternal() {
  const native = getNativePlugin();
  const t = getLbTarget();
  const m = t && t.list[lbIndex];
  if (!native || !m || !m.filePath) return;
  try {
    await native.openExternalFile({ relPath: m.filePath, mimeType: m.mimeType || '' });
  } catch (e) {
    handleAppError('openCurrentLightboxExternal', e, { notifyUser: true, fallbackMsg: 'لا يوجد تطبيق مناسب لفتح الملف' });
  }
}

function deleteCurrentLightboxMedia() {
  const t = getLbTarget();
  const m = t && t.list[lbIndex];
  if (!m) return;
  const origIdx = m._origIdx;
  const sType = lbSourceType;
  const tId = lbTargetId;
  closeLightbox();
  deleteEntityMedia(sType, tId, origIdx);
}

/* ==================== UNIFIED CLIENT-SAFE SHARING (TEXT + PHOTO/VIDEO) ==================== */
function buildClientShareText(p) {
  if (!p) return '';
  const eff = typeof resolveEffectiveProductData === 'function' ? resolveEffectiveProductData(p.id) : null;
  const shareCaption = (eff && eff.shareCaption) || p.shareCaption || p.appBio || p.desc || '';
  const specsList = (eff && Array.isArray(eff.specsList)) ? eff.specsList : (Array.isArray(p.specsList) ? p.specsList : []);
  const publicSpecs = specsList.filter(s => s && s.label && s.value && s.shareable !== false);

  let text = `*الفاروق إيجيبت (Elfarouk Egypt)*\n`;
  text += `*${p.name}*\n`;
  if (shareCaption) text += `\n${shareCaption}\n`;
  if (publicSpecs.length) {
    text += `\n*المواصفات الفنية:*\n`;
    publicSpecs.forEach(s => {
      text += `• *${s.label}:* ${s.value}\n`;
    });
  }
  return text.trim();
}

async function dataUrlToFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename || 'media.jpg', { type: blob.type || 'image/jpeg' });
}

async function getMediaFileForShare(m) {
  if (!m) return null;
  if (m.filePath) {
    const url = await resolveExternalPathUrl(m.filePath);
    if (url) {
      try {
        const res = await fetch(url);
        const blob = await res.blob();
        return new File([blob], m.name || (m.kind === 'video' ? 'video.mp4' : 'image.jpg'), {
          type: m.mimeType || blob.type || (m.kind === 'video' ? 'video/mp4' : 'image/jpeg')
        });
      } catch (e) { handleAppError('getMediaFileForShare:fetch', e); }
    }
  }
  if (m.blobKey) {
    const blob = await getBlobFromIDB(m.blobKey);
    if (blob) {
      return new File([blob], m.name || (m.kind === 'video' ? 'video.mp4' : 'image.jpg'), {
        type: m.mimeType || blob.type || (m.kind === 'video' ? 'video/mp4' : 'image/jpeg')
      });
    }
  }
  if (m.dataUrl) {
    return await dataUrlToFile(m.dataUrl, m.name || (m.kind === 'video' ? 'video.mp4' : 'image.jpg'));
  }
  return null;
}

async function shareTextAndMedia(title, text, mediaItem) {
  const frozenTitle = String(title || 'الفاروق إيجيبت');
  const frozenText = String(text || '');
  const frozenMedia = mediaItem ? { ...mediaItem } : null;

  return await runSingleFlight('share_media', async () => {
    const native = getNativePlugin();
    if (native && frozenMedia && frozenMedia.filePath) {
      try {
        await native.shareExternalFile({
          relPath: frozenMedia.filePath,
          text: frozenText,
          title: frozenTitle,
          mimeType: frozenMedia.mimeType || ''
        });
        return true;
      } catch (e) { handleAppError('shareTextAndMedia:nativeFile', e); }
    }

    if (navigator.share) {
      try {
        const payload = { title: frozenTitle, text: frozenText };
        if (frozenMedia) {
          const file = await getMediaFileForShare(frozenMedia);
          if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
            payload.files = [file];
          }
        }
        await navigator.share(payload);
        return true;
      } catch (e) {
        if (e && e.name === 'AbortError') return false;
        handleAppError('shareTextAndMedia:webShare', e);
      }
    }

    if (native && frozenText) {
      try {
        await native.shareExternalFile({ relPath: '', text: frozenText, title: frozenTitle });
        return true;
      } catch (e) { handleAppError('shareTextAndMedia:nativeText', e); }
    }

    if (frozenText) {
      try { await navigator.clipboard.writeText(frozenText); } catch (e) {
        handleAppError('shareTextAndMedia:clipboard', e);
        const ta = document.createElement('textarea');
        ta.value = frozenText; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); document.body.removeChild(ta);
      }
      showToast('تم نسخ التفاصيل للعميل (بدون أسعار أو ملاحظات داخلية) — جاري فتح واتساب');
      window.open('https://wa.me/?text=' + encodeURIComponent(frozenText), '_blank');
      return true;
    }
    return false;
  });
}

async function shareProductToClient(pid, mediaIdx = 0) {
  const p = appData.nodes.find(n => n.id === pid);
  if (!p) return;
  const text = buildClientShareText(p);
  const sorted = getSortedMedia(p);
  const mediaItem = sorted[mediaIdx] ? { ...sorted[mediaIdx] } : null;
  await shareTextAndMedia(p.name, text, mediaItem);
}

async function shareCurrentLightboxMedia() {
  const capTarget = lbTargetId;
  const capType = lbSourceType;
  const capIndex = lbIndex;
  if (!capTarget) return;
  if (capType === 'material') return shareMaterialToClient(capTarget, capIndex);
  if (capType === 'node') return shareProductToClient(capTarget, capIndex);
  if (capType === 'portfolio') return sharePortfolioToClient(capTarget, capIndex);

  const t = getLbTarget();
  const m = t && t.list[capIndex] ? { ...t.list[capIndex] } : null;
  if (!m) return;
  await shareTextAndMedia(t.name, '', m);
}

window.addEventListener('resize', () => {
  if (_lbDrawMode) syncLbCanvasResolution();
});
