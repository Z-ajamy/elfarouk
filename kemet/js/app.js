// ============================================================
// KEMET HDPE MANUFACTURING — Interactive App, Color & Order JS
// ============================================================

(function () {
  const DATA = window.KEMET_DATA;
  const STORAGE_KEY = 'kemet_hdpe_order_state_v1';

  function formatNumber(n) {
    if (!isFinite(n)) return '0';
    // Show clean integer formatting when whole, up to 2 decimals otherwise
    const rounded = Math.round(n * 100) / 100;
    return rounded.toLocaleString('en-US', {
      maximumFractionDigits: 2
    });
  }

  function loadState() {
    let saved = { colorId: 'sand-cream', area: 25 };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          saved = { ...saved, ...parsed };
        }
      }
    } catch (_) {}

    // URL query parameters override stored defaults (e.g. from colors.html or applications.html)
    const params = new URLSearchParams(window.location.search);
    const qColor = params.get('color');
    const qArea = params.get('area');
    if (qColor && DATA.colors.some((c) => c.id === qColor)) {
      saved.colorId = qColor;
    }
    if (qArea && parseFloat(qArea) > 0) {
      saved.area = parseFloat(qArea);
    }
    return saved;
  }

  function saveState(patch) {
    const current = loadState();
    const next = { ...current, ...patch };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_) {}
    return next;
  }

  function getColorById(id) {
    return DATA.colors.find((c) => c.id === id) || DATA.colors[0];
  }

  // Sticky Header Shadow + Mobile Drawer
  function initNavigation() {
    const header = document.querySelector('.site-header');
    if (header) {
      const onScroll = () => {
        header.classList.toggle('scrolled', window.scrollY > 12);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }

    const openBtn = document.getElementById('mobileMenuOpen');
    const drawer = document.getElementById('mobileDrawer');
    const closeBtn = document.getElementById('mobileMenuClose');
    if (openBtn && drawer) {
      openBtn.addEventListener('click', () => drawer.classList.add('open'));
      if (closeBtn) {
        closeBtn.addEventListener('click', () => drawer.classList.remove('open'));
      }
      drawer.addEventListener('click', (e) => {
        if (e.target === drawer) drawer.classList.remove('open');
      });
    }
  }

  // Hero Giant Fabric Gallery Switcher (Home page)
  function initHeroGallery() {
    const mainImg = document.getElementById('heroMainFabricImg');
    const mainTitle = document.getElementById('heroMainFabricTitle');
    const mainSub = document.getElementById('heroMainFabricSub');
    const thumbs = document.querySelectorAll('[data-hero-slide]');
    if (!mainImg || !thumbs.length) return;

    thumbs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const slideId = btn.getAttribute('data-hero-slide');
        const item = DATA.heroGallery.find((g) => g.id === slideId);
        if (!item) return;
        mainImg.src = item.src;
        mainImg.alt = item.title;
        if (mainTitle) mainTitle.textContent = item.title;
        if (mainSub) mainSub.textContent = item.sub;
        thumbs.forEach((t) => t.classList.remove('active'));
        btn.classList.add('active');
      });
    });
  }

  // Live Textured Swatch Stage (Home & Colors Pages)
  function updateAllColorDisplays(colorId) {
    const color = getColorById(colorId);

    // Update live simulated canvas
    document.querySelectorAll('[data-live-fabric-stage]').forEach((stage) => {
      stage.style.setProperty('--active-fabric', color.hex);
    });
    document.querySelectorAll('[data-active-color-name]').forEach((el) => {
      el.textContent = color.nameAr;
    });
    document.querySelectorAll('[data-active-color-en]').forEach((el) => {
      el.textContent = color.nameEn;
    });
    document.querySelectorAll('[data-active-color-uv]').forEach((el) => {
      el.textContent = 'حجب UV ' + color.uv;
    });
    document.querySelectorAll('[data-active-color-heat]').forEach((el) => {
      el.textContent = 'خفض الحرارة ' + color.heatDrop;
    });
    document.querySelectorAll('[data-active-color-rec]').forEach((el) => {
      el.textContent = color.recommended;
    });
    document.querySelectorAll('[data-active-color-swatch]').forEach((el) => {
      el.style.backgroundColor = color.hex;
    });
    document.querySelectorAll('[data-order-color-link]').forEach((link) => {
      const state = loadState();
      link.href = 'order.html?color=' + encodeURIComponent(color.id) + '&area=' + encodeURIComponent(state.area || 25);
    });

    // Highlight matching swatch buttons / catalog cards
    document.querySelectorAll('[data-color-id]').forEach((btn) => {
      const match = btn.getAttribute('data-color-id') === color.id;
      btn.classList.toggle('selected', match);
      btn.setAttribute('aria-pressed', match ? 'true' : 'false');
    });

    // Sync select input if present
    document.querySelectorAll('[data-calc-color-select]').forEach((sel) => {
      if (sel.value !== color.id) sel.value = color.id;
    });
  }

  function renderSwatchGrid(container, subsetColors) {
    if (!container) return;
    const state = loadState();
    container.innerHTML = subsetColors
      .map(
        (c) => `
      <button type="button"
        class="swatch-btn ${c.id === state.colorId ? 'selected' : ''}"
        data-color-id="${c.id}"
        aria-label="اختيار لون ${c.nameAr}"
        aria-pressed="${c.id === state.colorId ? 'true' : 'false'}">
        <span class="swatch-check">✓</span>
        <span class="swatch-chip" style="background-color: ${c.hex};"></span>
        <span class="swatch-name">${c.nameAr}</span>
      </button>
    `
      )
      .join('');

    container.querySelectorAll('[data-color-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-color-id');
        saveState({ colorId: id });
        updateAllColorDisplays(id);
      });
    });
  }

  function initFabricSimulator() {
    const swatchGrids = document.querySelectorAll('[data-swatch-grid]');
    swatchGrids.forEach((grid) => {
      const mode = grid.getAttribute('data-swatch-grid');
      const list = mode === 'featured' ? DATA.colors.filter((c) => c.featured) : DATA.colors;
      renderSwatchGrid(grid, list);
    });

    document.querySelectorAll('[data-zoom-weave]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stage = btn.closest('[data-live-fabric-stage]');
        if (!stage) return;
        const zoomed = stage.classList.toggle('zoomed');
        btn.textContent = zoomed ? 'تصغير النسيج −' : 'تكبير نسيج الـ HDPE +';
      });
    });
  }

  // Full Colors Catalog Grid (colors.html)
  function initColorsCatalog() {
    const catalogEl = document.getElementById('fullColorCatalog');
    if (!catalogEl) return;

    const filterBtns = document.querySelectorAll('[data-color-filter]');
    let activeFilter = 'all';

    function renderCatalog() {
      const state = loadState();
      const filtered =
        activeFilter === 'all'
          ? DATA.colors
          : DATA.colors.filter((c) => c.category === activeFilter);

      catalogEl.innerHTML = filtered
        .map(
          (c) => `
        <article class="color-detail-card ${c.id === state.colorId ? 'selected' : ''}"
          data-color-id="${c.id}"
          tabindex="0"
          role="button"
          aria-label="معاينة لون ${c.nameAr}">
          <div class="color-detail-swatch" style="background-color: ${c.hex};">
            <span class="color-detail-uv">حجب UV ${c.uv}</span>
          </div>
          <div class="color-detail-body">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <h4>${c.nameAr}</h4>
              <span class="num-latin" style="font-size:0.78rem;color:var(--kemet-muted);">${c.nameEn}</span>
            </div>
            <small>مناسب لـ: ${c.recommended}</small>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:10px;border-top:1px solid var(--kemet-border);">
              <strong style="color:var(--kemet-teal-dark);font-size:0.9rem;">1,000 ج.م / م²</strong>
              <a href="order.html?color=${encodeURIComponent(c.id)}" class="btn btn-primary btn-sm" onclick="event.stopPropagation();">اطلب هذا اللون</a>
            </div>
          </div>
        </article>
      `
        )
        .join('');

      catalogEl.querySelectorAll('[data-color-id]').forEach((card) => {
        const selectCard = () => {
          const id = card.getAttribute('data-color-id');
          saveState({ colorId: id });
          updateAllColorDisplays(id);
          const stage = document.querySelector('[data-live-fabric-stage]');
          if (stage && window.innerWidth < 960) {
            stage.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        };
        card.addEventListener('click', selectCard);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectCard();
          }
        });
      });
    }

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        activeFilter = btn.getAttribute('data-color-filter');
        filterBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        renderCatalog();
      });
    });

    renderCatalog();
  }

  // Calculator + WhatsApp Order Form Engine (index.html & order.html)
  function initCalculators() {
    const forms = document.querySelectorAll('[data-kemet-calculator]');
    if (!forms.length) return;

    const modal = document.getElementById('waOrderModal');
    const modalPreview = document.getElementById('waModalPreview');
    const modalDirectLink = document.getElementById('waModalDirectLink');
    const modalCopyBtn = document.getElementById('waModalCopyBtn');
    const modalCloseBtn = document.getElementById('waModalCloseBtn');

    if (modal && modalCloseBtn) {
      modalCloseBtn.addEventListener('click', () => modal.classList.remove('open'));
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.classList.remove('open');
      });
    }

    if (modalCopyBtn && modalPreview) {
      modalCopyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(modalPreview.textContent);
          modalCopyBtn.textContent = 'تم نسخ بيانات الطلب ✓';
          setTimeout(() => {
            modalCopyBtn.textContent = 'نسخ نص الرسالة';
          }, 2200);
        } catch (_) {}
      });
    }

    forms.forEach((form) => {
      const state = loadState();
      const nameInput = form.querySelector('[data-field="name"]');
      const areaInput = form.querySelector('[data-field="area"]');
      const locationInput = form.querySelector('[data-field="location"]');
      const notesInput = form.querySelector('[data-field="notes"]');
      const colorSelect = form.querySelector('[data-calc-color-select]');

      const summaryPane = form.closest('.calculator-shell') || document;
      const summaryAreaEl = summaryPane.querySelector('[data-summary-area]');
      const summaryTotalEl = summaryPane.querySelector('[data-summary-total]');

      const dimToggle = form.querySelector('[data-dim-toggle]');
      const dimBox = form.querySelector('[data-dim-box]');
      const dimLength = form.querySelector('[data-dim-length]');
      const dimWidth = form.querySelector('[data-dim-width]');

      // Populate color dropdown if present
      if (colorSelect) {
        colorSelect.innerHTML = DATA.colors
          .map((c) => `<option value="${c.id}">${c.nameAr} (${c.nameEn}) — حجب ${c.uv}</option>`)
          .join('');
        colorSelect.value = state.colorId;
        colorSelect.addEventListener('change', () => {
          saveState({ colorId: colorSelect.value });
          updateAllColorDisplays(colorSelect.value);
        });
      }

      if (areaInput && state.area) {
        areaInput.value = state.area;
      }

      function recalc() {
        const rawVal = parseFloat(areaInput ? areaInput.value : 0);
        const area = rawVal > 0 ? rawVal : 0;
        const total = area * DATA.brand.pricePerM2;

        if (area > 0) saveState({ area });

        if (summaryAreaEl) {
          summaryAreaEl.textContent = formatNumber(area) + ' م²';
        }
        if (summaryTotalEl) {
          summaryTotalEl.textContent = formatNumber(total) + ' ' + DATA.brand.currency;
        }

        // Sync preset chips
        form.querySelectorAll('[data-area-preset]').forEach((chip) => {
          const v = parseFloat(chip.getAttribute('data-area-preset'));
          chip.classList.toggle('active', Math.abs(v - area) < 0.01);
        });
      }

      if (areaInput) {
        areaInput.addEventListener('input', () => {
          clearError(areaInput);
          recalc();
        });
      }

      form.querySelectorAll('[data-area-preset]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const val = parseFloat(chip.getAttribute('data-area-preset'));
          if (areaInput) {
            areaInput.value = val;
            clearError(areaInput);
            recalc();
          }
        });
      });

      if (dimToggle && dimBox) {
        dimToggle.addEventListener('click', () => {
          dimBox.classList.toggle('open');
        });
      }

      if (dimLength && dimWidth && areaInput) {
        const calcDim = () => {
          const l = parseFloat(dimLength.value);
          const w = parseFloat(dimWidth.value);
          if (l > 0 && w > 0) {
            areaInput.value = Math.round(l * w * 100) / 100;
            clearError(areaInput);
            recalc();
          }
        };
        dimLength.addEventListener('input', calcDim);
        dimWidth.addEventListener('input', calcDim);
      }

      [nameInput, locationInput].forEach((inp) => {
        if (inp) inp.addEventListener('input', () => clearError(inp));
      });

      function showError(input, msg) {
        if (!input) return;
        input.classList.add('is-invalid');
        const err = input.closest('.field-group')?.querySelector('.field-error');
        if (err) {
          if (msg) err.textContent = msg;
          err.classList.add('visible');
        }
      }

      function clearError(input) {
        if (!input) return;
        input.classList.remove('is-invalid');
        const err = input.closest('.field-group')?.querySelector('.field-error');
        if (err) err.classList.remove('visible');
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameVal = nameInput ? nameInput.value.trim() : '';
        const areaVal = areaInput ? parseFloat(areaInput.value) : 0;
        const locVal = locationInput ? locationInput.value.trim() : '';
        const notesVal = notesInput ? notesInput.value.trim() : '';
        const activeState = loadState();
        const chosenColor = getColorById(colorSelect ? colorSelect.value : activeState.colorId);

        let firstInvalid = null;

        if (nameVal.length < 2) {
          showError(nameInput, 'من فضلك أدخل اسمك الكامل');
          firstInvalid = firstInvalid || nameInput;
        }
        if (!(areaVal > 0)) {
          showError(areaInput, 'من فضلك أدخل مساحة صحيحة بالمتر المربع أكبر من 0');
          firstInvalid = firstInvalid || areaInput;
        }
        if (locVal.length < 2) {
          showError(locationInput, 'من فضلك أدخل الموقع أو العنوان');
          firstInvalid = firstInvalid || locationInput;
        }

        if (firstInvalid) {
          firstInvalid.focus();
          return;
        }

        const total = areaVal * DATA.brand.pricePerM2;
        const lines = [
          'السلام عليكم، أرغب في شراء قماش HDPE من شركة كيميت:',
          '',
          `• الاسم: ${nameVal}`,
          `• اللون المختار: ${chosenColor.nameAr} (${chosenColor.nameEn})`,
          `• المساحة: ${formatNumber(areaVal)} م²`,
          `• سعر المتر المربع: ${formatNumber(DATA.brand.pricePerM2)} ج.م`,
          `• الموقع: ${locVal}`,
          `• الإجمالي: ${formatNumber(total)} ج.م`
        ];
        if (notesVal) {
          lines.push(`• ملاحظات: ${notesVal}`);
        }

        const msgText = lines.join('\n');
        const waUrl = `https://wa.me/${DATA.brand.whatsappIntl}?text=${encodeURIComponent(msgText)}`;

        // Trigger WhatsApp window
        window.open(waUrl, '_blank', 'noopener,noreferrer');

        // Also display confirmation modal with instant direct link fallback & copy option
        if (modal && modalPreview && modalDirectLink) {
          modalPreview.textContent = msgText;
          modalDirectLink.href = waUrl;
          modal.classList.add('open');
        }
      });

      recalc();
    });
  }

  // FAQ Accordion (about.html)
  function initFaq() {
    document.querySelectorAll('.faq-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = btn.closest('.faq-item');
        if (!item) return;
        const isOpen = item.classList.toggle('open');
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const state = loadState();
    initNavigation();
    initHeroGallery();
    initFabricSimulator();
    initColorsCatalog();
    initCalculators();
    initFaq();
    updateAllColorDisplays(state.colorId);
  });
})();
