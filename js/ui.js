/* ============================================================
   QuickFile — shared UI components
   ============================================================ */
(function () {
  'use strict';
  const QF = window.QF;
  const { icon, escapeHtml, formatBytes, ext, toast, uid } = QF;

  /* ---------- Accept helpers ---------- */
  function acceptsFile(file, accept) {
    if (!accept || accept.includes('*')) return true;
    const e = ext(file.name);
    if (accept.includes(e)) return true;
    if (accept.includes('jpg') && /^image\/jpe?g$/.test(file.type)) return true;
    if (accept.includes('png') && file.type === 'image/png') return true;
    if (accept.includes('pdf') && file.type === 'application/pdf') return true;
    return false;
  }
  function acceptAttr(accept) {
    if (!accept || accept.includes('*')) return '';
    return accept.map((e) => '.' + e).join(',');
  }
  function describeAccept(accept) {
    if (!accept || accept.includes('*')) return 'Any file type';
    const nice = accept.filter((e) => e !== 'jpeg').map((e) => e.toUpperCase());
    return nice.length > 5 ? nice.slice(0, 5).join(', ') + ' and more' : nice.join(', ');
  }

  function filterFiles(list, accept) {
    const ok = [];
    let wrongType = 0, tooBig = 0, empty = 0;
    for (const f of list) {
      if (!acceptsFile(f, accept)) wrongType++;
      else if (f.size > QF.MAX_FILE_SIZE) tooBig++;
      else if (f.size === 0) empty++;
      else ok.push(f);
    }
    if (wrongType) toast(`${QF.pluralize(wrongType, 'file')} skipped: this tool accepts ${describeAccept(accept)}.`, 'error');
    if (tooBig) toast(`${QF.pluralize(tooBig, 'file')} skipped: larger than ${formatBytes(QF.MAX_FILE_SIZE)}.`, 'error');
    if (empty) toast(`${QF.pluralize(empty, 'empty file')} skipped.`, 'error');
    return ok;
  }

  /* ---------- Dropzone ---------- */
  function createDropzone(opts) {
    const o = Object.assign({ multiple: false, accept: ['*'], compact: false, folder: false }, opts);
    const zone = document.createElement('div');
    zone.className = 'dropzone' + (o.compact ? ' compact' : '');
    zone.tabIndex = 0;
    zone.setAttribute('role', 'button');
    zone.setAttribute('aria-label', o.title || 'Choose files');
    const hint = o.hint || `${describeAccept(o.accept)} · up to ${formatBytes(QF.MAX_FILE_SIZE)} each`;
    zone.innerHTML = `
      <div class="dz-icon">${icon('upload', o.compact ? 18 : 28)}</div>
      <div class="dz-text"><strong>${escapeHtml(o.title || (o.multiple ? 'Drop files here, or browse' : 'Drop a file here, or browse'))}</strong><span>${escapeHtml(hint)}</span></div>
      ${o.compact ? '' : `<span class="dz-browse">${icon('folder', 14)} Choose ${o.multiple ? 'files' : 'file'}</span>`}
      ${!o.compact && o.folder ? `<div class="dz-extra"><button type="button" class="btn btn-ghost btn-sm" data-folder>${icon('folder', 14)} Add a whole folder</button></div>` : ''}
      ${!o.compact && o.paste ? `<div class="dz-paste">Tip: you can also paste images with <kbd>Ctrl</kbd> + <kbd>V</kbd></div>` : ''}
      <input type="file" class="sr-only" tabindex="-1" ${o.multiple ? 'multiple' : ''} accept="${acceptAttr(o.accept)}">
      ${o.folder ? '<input type="file" class="sr-only" tabindex="-1" data-folder-input webkitdirectory multiple>' : ''}
    `;
    const input = zone.querySelector('input[type=file]:not([data-folder-input])');
    const folderInput = zone.querySelector('[data-folder-input]');

    function emit(fileList) {
      const files = filterFiles(Array.from(fileList || []), o.accept);
      if (!files.length) return;
      o.onFiles(o.multiple ? files : files.slice(0, 1));
    }

    zone.addEventListener('click', (e) => {
      if (e.target.closest('[data-folder]')) { folderInput.click(); return; }
      if (e.target.tagName !== 'INPUT') input.click();
    });
    zone.addEventListener('keydown', (e) => {
      if (e.target !== zone) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
    });
    input.addEventListener('change', () => { emit(input.files); input.value = ''; });
    if (folderInput) folderInput.addEventListener('change', () => { emit(folderInput.files); folderInput.value = ''; });

    let depth = 0;
    zone.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; zone.classList.add('dragover'); });
    zone.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    zone.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('dragover'); });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      depth = 0;
      zone.classList.remove('dragover');
      emit(e.dataTransfer.files);
    });

    zone.handleFiles = emit;
    return zone;
  }

  /* ---------- Sortable helper (HTML5 DnD for mouse; buttons for keyboard/touch) ---------- */
  function makeSortable(container, itemSelector, onMove, horizontal) {
    let dragId = null;
    container.addEventListener('dragstart', (e) => {
      const item = e.target.closest(itemSelector);
      if (!item) return;
      dragId = item.dataset.id;
      item.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', dragId); } catch (err) { /* IE */ }
    });
    container.addEventListener('dragend', () => {
      dragId = null;
      container.querySelectorAll('.dragging, .drop-before, .drop-after').forEach((n) => n.classList.remove('dragging', 'drop-before', 'drop-after'));
    });
    container.addEventListener('dragover', (e) => {
      if (!dragId) return;
      const item = e.target.closest(itemSelector);
      e.preventDefault();
      e.stopPropagation();
      container.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
      if (!item || item.dataset.id === dragId) return;
      const r = item.getBoundingClientRect();
      const before = horizontal ? e.clientX < r.left + r.width / 2 : e.clientY < r.top + r.height / 2;
      item.classList.add(before ? 'drop-before' : 'drop-after');
    });
    container.addEventListener('drop', (e) => {
      if (!dragId) return;
      e.preventDefault();
      e.stopPropagation();
      const item = e.target.closest(itemSelector);
      if (item && item.dataset.id !== dragId) {
        const before = item.classList.contains('drop-before');
        onMove(dragId, item.dataset.id, before);
      }
      container.querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    });
  }

  function moveInArray(arr, fromId, toId, before, key) {
    const k = key || 'id';
    const from = arr.findIndex((x) => String(x[k]) === String(fromId));
    if (from < 0) return;
    const [item] = arr.splice(from, 1);
    let to = arr.findIndex((x) => String(x[k]) === String(toId));
    if (to < 0) { arr.splice(from, 0, item); return; }
    if (!before) to++;
    arr.splice(to, 0, item);
  }

  /* ---------- File list ---------- */
  function fileBadge(name, cls) {
    const e = (ext(name) || 'file').slice(0, 4);
    const cat = cls || (['pdf'].includes(e) ? 'cat-pdf' : ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'svg'].includes(e) ? 'cat-image' : 'cat-util');
    return `<div class="file-badge ${cat}">${escapeHtml(e)}</div>`;
  }

  function renderFileList(container, state, opts) {
    const o = opts || {};
    const files = state.files;
    const total = files.reduce((s, f) => s + f.size, 0);
    container.innerHTML = `
      <div class="list-summary">
        <span>${QF.pluralize(files.length, 'file')} · ${formatBytes(total)}${o.reorder && files.length > 1 ? ' · drag to reorder' : ''}</span>
        ${files.length > 1 ? `<span class="toolbar">${o.sortable !== false && o.reorder ? `<button type="button" class="btn btn-ghost btn-sm" data-sort>Sort A–Z</button>` : ''}<button type="button" class="btn btn-danger-ghost btn-sm" data-clear>Remove all</button></span>` : ''}
      </div>
      <div class="file-list"></div>`;
    const list = container.querySelector('.file-list');
    files.forEach((f, i) => {
      const row = document.createElement('div');
      row.className = 'file-row';
      row.dataset.id = f.id;
      if (o.reorder) row.draggable = true;
      const thumb = f.thumb
        ? `<div class="file-thumb"><img src="${f.thumb}" alt="" loading="lazy"></div>`
        : fileBadge(f.name);
      const meta = [formatBytes(f.size)].concat(f.info ? [f.info] : []);
      row.innerHTML = `
        ${o.reorder ? `<span class="grip" aria-hidden="true">${icon('grip', 16)}</span><span class="file-index">${i + 1}</span>` : ''}
        ${thumb}
        <div class="file-info">
          <div class="file-name" title="${escapeHtml(f.path || f.name)}">${escapeHtml(f.path || f.name)}</div>
          <div class="file-meta">${meta.map((m) => `<span>${m}</span>`).join('')}</div>
        </div>
        <div class="file-actions">
          ${o.reorder ? `<button type="button" class="icon-btn sm" data-act="up" aria-label="Move ${escapeHtml(f.name)} up" ${i === 0 ? 'disabled' : ''}>${icon('up', 16)}</button>
          <button type="button" class="icon-btn sm" data-act="down" aria-label="Move ${escapeHtml(f.name)} down" ${i === files.length - 1 ? 'disabled' : ''}>${icon('down', 16)}</button>` : ''}
          <button type="button" class="icon-btn sm danger" data-act="remove" aria-label="Remove ${escapeHtml(f.name)}">${icon('x', 16)}</button>
        </div>`;
      list.appendChild(row);
    });

    container.onclick = (e) => {
      if (e.target.closest('[data-clear]')) { o.onRemove && o.onRemove(files.slice()); return; }
      if (e.target.closest('[data-sort]')) {
        files.sort((a, b) => (a.path || a.name).localeCompare(b.path || b.name, undefined, { numeric: true }));
        o.onChange && o.onChange();
        return;
      }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const id = btn.closest('.file-row').dataset.id;
      const idx = files.findIndex((f) => f.id === id);
      if (btn.dataset.act === 'remove') { o.onRemove && o.onRemove([files[idx]]); return; }
      const to = btn.dataset.act === 'up' ? idx - 1 : idx + 1;
      if (to < 0 || to >= files.length) return;
      [files[idx], files[to]] = [files[to], files[idx]];
      o.onChange && o.onChange();
      requestAnimationFrame(() => {
        const again = container.querySelector(`.file-row[data-id="${id}"] [data-act="${btn.dataset.act}"]`);
        if (again && !again.disabled) again.focus();
      });
    };
    if (o.reorder && !container._sortable) {
      container._sortable = true;
      makeSortable(container, '.file-row', (from, to, before) => {
        moveInArray(state.files, from, to, before);
        o.onChange && o.onChange();
      });
    }
  }

  /* ---------- Options form ---------- */
  function buildOptions(container, defs, vals, onChange) {
    container.innerHTML = '';
    const fields = [];
    defs.forEach((d) => {
      const wrap = document.createElement('div');
      wrap.className = 'field';
      wrap.dataset.id = d.id || '';
      const idAttr = 'opt-' + (d.id || uid());
      const label = d.label ? `<label class="field-label" for="${idAttr}">${escapeHtml(d.label)}${d.type === 'range' ? `<output data-out></output>` : ''}</label>` : '';
      const hint = d.hint ? `<div class="field-hint">${d.hint}</div>` : '';
      let control = '';
      switch (d.type) {
        case 'select':
          control = `<select class="select" id="${idAttr}">${d.choices.map((c) => `<option value="${escapeHtml(c.value)}">${escapeHtml(c.label)}</option>`).join('')}</select>`;
          break;
        case 'segmented':
          control = `<div class="segmented" role="radiogroup" aria-label="${escapeHtml(d.label || '')}">${d.choices.map((c) => `<button type="button" role="radio" data-value="${escapeHtml(c.value)}" title="${escapeHtml(c.title || c.label)}">${escapeHtml(c.label)}</button>`).join('')}</div>`;
          break;
        case 'range':
          control = `<input type="range" class="range" id="${idAttr}" min="${d.min}" max="${d.max}" step="${d.step || 1}">`;
          break;
        case 'number':
          control = `<input type="number" class="input" id="${idAttr}" ${d.min != null ? `min="${d.min}"` : ''} ${d.max != null ? `max="${d.max}"` : ''} step="${d.step || 1}" placeholder="${escapeHtml(d.placeholder || '')}">`;
          break;
        case 'text':
          control = `<input type="text" class="input" id="${idAttr}" placeholder="${escapeHtml(d.placeholder || '')}" autocomplete="off" spellcheck="false" ${d.maxlength ? `maxlength="${d.maxlength}"` : ''}>`;
          break;
        case 'textarea':
          control = `<textarea class="textarea" id="${idAttr}" placeholder="${escapeHtml(d.placeholder || '')}" rows="${d.rows || 3}"></textarea>`;
          break;
        case 'color':
          control = `<div class="color-input"><input type="color" id="${idAttr}" aria-label="${escapeHtml(d.label || 'Color')}"><input type="text" class="input" maxlength="7" aria-label="Hex color" spellcheck="false"></div>`;
          break;
        case 'checkbox':
          control = `<label class="check"><input type="checkbox" id="${idAttr}"><span>${escapeHtml(d.text || '')}${d.subtext ? `<small>${escapeHtml(d.subtext)}</small>` : ''}</span></label>`;
          break;
        case 'buttons':
          control = `<div class="btn-row">${d.actions.map((a, i) => `<button type="button" class="btn btn-outline btn-sm" data-action="${i}">${a.icon ? icon(a.icon, 14) : ''}${escapeHtml(a.label)}</button>`).join('')}</div>`;
          break;
        case 'note':
          control = `<div class="field-hint">${d.html}</div>`;
          break;
        default:
          break;
      }
      wrap.innerHTML = label + control + hint;
      container.appendChild(wrap);

      const field = { def: d, wrap };
      fields.push(field);

      const set = (v, silent) => {
        vals[d.id] = v;
        if (!silent) onChange && onChange(d.id, v);
        updateVisibility();
      };

      if (d.type === 'select') {
        const el = wrap.querySelector('select');
        el.value = String(vals[d.id]);
        el.addEventListener('change', () => set(el.value));
        field.sync = () => { el.value = String(vals[d.id]); };
      } else if (d.type === 'segmented') {
        const btns = wrap.querySelectorAll('button');
        const paint = () => btns.forEach((b) => { const on = b.dataset.value === String(vals[d.id]); b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
        btns.forEach((b) => b.addEventListener('click', () => { set(b.dataset.value); paint(); }));
        paint();
        field.sync = paint;
      } else if (d.type === 'range') {
        const el = wrap.querySelector('input');
        const out = wrap.querySelector('[data-out]');
        const fmt = d.format || ((v) => v);
        el.value = vals[d.id];
        out.textContent = fmt(Number(el.value));
        el.addEventListener('input', () => { out.textContent = fmt(Number(el.value)); set(Number(el.value)); });
        field.sync = () => { el.value = vals[d.id]; out.textContent = fmt(Number(el.value)); };
      } else if (d.type === 'number') {
        const el = wrap.querySelector('input');
        el.value = vals[d.id] == null ? '' : vals[d.id];
        el.addEventListener('input', () => set(el.value === '' ? null : Number(el.value)));
        field.sync = () => { el.value = vals[d.id] == null ? '' : vals[d.id]; };
      } else if (d.type === 'text' || d.type === 'textarea') {
        const el = wrap.querySelector('input, textarea');
        el.value = vals[d.id] == null ? '' : vals[d.id];
        el.addEventListener('input', () => set(el.value));
        field.sync = () => { el.value = vals[d.id] == null ? '' : vals[d.id]; };
      } else if (d.type === 'color') {
        const picker = wrap.querySelector('input[type=color]');
        const hex = wrap.querySelector('input[type=text]');
        picker.value = hex.value = vals[d.id];
        picker.addEventListener('input', () => { hex.value = picker.value; set(picker.value); });
        hex.addEventListener('input', () => {
          let v = hex.value.trim();
          if (!v.startsWith('#')) v = '#' + v;
          if (/^#[0-9a-f]{6}$/i.test(v)) { picker.value = v; set(v.toLowerCase()); hex.classList.remove('invalid'); }
          else hex.classList.add('invalid');
        });
        field.sync = () => { picker.value = hex.value = vals[d.id]; };
      } else if (d.type === 'checkbox') {
        const el = wrap.querySelector('input');
        el.checked = !!vals[d.id];
        el.addEventListener('change', () => set(el.checked));
        field.sync = () => { el.checked = !!vals[d.id]; };
      } else if (d.type === 'buttons') {
        wrap.querySelectorAll('[data-action]').forEach((b) => b.addEventListener('click', () => d.actions[Number(b.dataset.action)].onClick()));
      }
    });

    function updateVisibility() {
      fields.forEach((f) => { f.wrap.hidden = f.def.show ? !f.def.show(vals) : false; });
    }
    updateVisibility();
    return {
      update: updateVisibility,
      sync() { fields.forEach((f) => f.sync && f.sync()); updateVisibility(); }
    };
  }

  /* ---------- Modal ---------- */
  function openModal(title, bodyEl, opts) {
    const o = opts || {};
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="modal-head"><h3>${escapeHtml(title)}</h3>${o.actions || ''}<button type="button" class="icon-btn" data-close aria-label="Close">${icon('x', 18)}</button></div>
      <div class="modal-body"></div></div>`;
    backdrop.querySelector('.modal-body').appendChild(bodyEl);
    const prevFocus = document.activeElement;
    const close = () => {
      backdrop.remove();
      document.removeEventListener('keydown', onKey, true);
      o.onClose && o.onClose();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    backdrop.querySelector('[data-close]').focus();
    return { close, el: backdrop };
  }

  /* ---------- PDF page grid ---------- */
  /**
   * mode: 'select' | 'rotate' | 'organize' | 'view'
   */
  async function createPageGrid(bytes, opts) {
    const o = Object.assign({ mode: 'view', onChange: () => {} }, opts);
    const pdf = await QF.openPdfJs(bytes);
    const pages = Array.from({ length: pdf.numPages }, (_, i) => ({ id: String(i), index: i, rotation: 0, selected: false, aspect: 0.75, copy: 0 }));
    const el = document.createElement('div');
    el.className = 'page-grid';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rendered = new Map(); // page index -> dataURL
    let destroyed = false;

    // Lazy thumbnail rendering
    const queue = [];
    let rendering = false;
    async function pump() {
      if (rendering) return;
      rendering = true;
      while (queue.length && !destroyed) {
        const { idx, holder } = queue.shift();
        try {
          let url = rendered.get(idx);
          if (!url) {
            const page = await pdf.getPage(idx + 1);
            const base = page.getViewport({ scale: 1 });
            const canvas = await QF.renderPdfPage(page, (150 * dpr) / base.width);
            url = canvas.toDataURL('image/jpeg', 0.8);
            rendered.set(idx, url);
            pages.filter((p) => p.index === idx).forEach((p) => (p.aspect = base.width / base.height));
            page.cleanup();
          }
          el.querySelectorAll(`[data-thumb="${idx}"]`).forEach((h) => {
            if (!h.querySelector('img')) h.innerHTML = `<img src="${url}" alt="Page ${idx + 1}">`;
            applyRotation(h.closest('.page-card'));
          });
        } catch (e) { if (holder) holder.innerHTML = ''; }
      }
      rendering = false;
    }
    const io = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          const holder = en.target;
          io.unobserve(holder);
          queue.push({ idx: Number(holder.dataset.thumb), holder });
          pump();
        }
      });
    }, { rootMargin: '300px' }) : null;

    function applyRotation(card) {
      if (!card) return;
      const p = pages.find((x) => x.id === card.dataset.id);
      if (!p) return;
      const inner = card.querySelector('.page-thumb-inner');
      const rot = p.rotation;
      const sideways = rot % 180 !== 0;
      // When turned sideways, shrink so it still fits the 3:4 portrait slot.
      const a = p.aspect;
      const shrink = a >= 0.75 ? Math.min(1, a) : 0.75;
      inner.style.transform = `rotate(${rot}deg) scale(${sideways ? shrink : 1})`;
      let badge = card.querySelector('.page-rot-badge');
      if (rot) {
        if (!badge) { badge = document.createElement('span'); badge.className = 'page-rot-badge'; card.appendChild(badge); }
        badge.textContent = rot + '°';
      } else if (badge) badge.remove();
    }

    function cardHtml(p, pos) {
      const tools = o.mode === 'organize'
        ? `<div class="page-tools">
            <button type="button" class="icon-btn" data-pa="left" aria-label="Move page left" ${pos === 0 ? 'disabled' : ''}>${icon('left', 14)}</button>
            <button type="button" class="icon-btn" data-pa="rotl" aria-label="Rotate left">${icon('rotateLeft', 14)}</button>
            <button type="button" class="icon-btn" data-pa="rotr" aria-label="Rotate right">${icon('rotate', 14)}</button>
            <button type="button" class="icon-btn" data-pa="dup" aria-label="Duplicate page">${icon('duplicate', 14)}</button>
            <button type="button" class="icon-btn danger" data-pa="del" aria-label="Delete page">${icon('trash', 14)}</button>
            <button type="button" class="icon-btn" data-pa="right" aria-label="Move page right" ${pos === pages.length - 1 ? 'disabled' : ''}>${icon('right', 14)}</button>
          </div>`
        : o.mode === 'rotate'
          ? `<div class="page-tools">
              <button type="button" class="icon-btn" data-pa="rotl" aria-label="Rotate page ${p.index + 1} left">${icon('rotateLeft', 14)}</button>
              <button type="button" class="icon-btn" data-pa="rotr" aria-label="Rotate page ${p.index + 1} right">${icon('rotate', 14)}</button>
            </div>`
          : '';
      return `
        ${o.mode === 'select' ? `<span class="page-check">${icon('check', 12)}</span>` : ''}
        <div class="page-thumb"><div class="page-thumb-inner" data-thumb="${p.index}">${rendered.get(p.index) ? `<img src="${rendered.get(p.index)}" alt="Page ${p.index + 1}">` : '<div class="skeleton"></div>'}</div></div>
        <div class="page-label">${o.mode === 'organize' ? `${pos + 1} <span style="opacity:.55">· p.${p.index + 1}${p.copy ? ' copy' : ''}</span>` : `Page ${p.index + 1}`}</div>
        ${tools}`;
    }

    function render() {
      el.innerHTML = '';
      pages.forEach((p, pos) => {
        const card = document.createElement('div');
        card.className = 'page-card' + (o.mode === 'select' || o.mode === 'rotate' ? ' selectable' : '') + (p.selected ? ' selected' : '');
        card.dataset.id = p.id;
        if (o.mode === 'organize') card.draggable = true;
        if (o.mode === 'select') {
          card.tabIndex = 0;
          card.setAttribute('role', 'checkbox');
          card.setAttribute('aria-checked', String(p.selected));
          card.setAttribute('aria-label', `Page ${p.index + 1}`);
        }
        card.innerHTML = cardHtml(p, pos);
        el.appendChild(card);
        applyRotation(card);
        const holder = card.querySelector('[data-thumb]');
        if (!rendered.get(p.index)) {
          if (io) io.observe(holder); else { queue.push({ idx: p.index, holder }); pump(); }
        }
      });
    }

    let lastClicked = null;
    el.addEventListener('click', (e) => {
      const card = e.target.closest('.page-card');
      if (!card) return;
      const p = pages.find((x) => x.id === card.dataset.id);
      const pos = pages.indexOf(p);
      const act = e.target.closest('[data-pa]');
      if (act) {
        e.stopPropagation();
        const a = act.dataset.pa;
        if (a === 'rotl') p.rotation = QF.normDeg(p.rotation - 90);
        if (a === 'rotr') p.rotation = QF.normDeg(p.rotation + 90);
        if (a === 'rotl' || a === 'rotr') { applyRotation(card); o.onChange(); return; }
        if (a === 'del') {
          if (pages.length === 1) { toast('A PDF needs at least one page.', 'error'); return; }
          pages.splice(pos, 1);
        }
        if (a === 'dup') pages.splice(pos + 1, 0, Object.assign({}, p, { id: p.index + '-' + uid(), copy: 1 }));
        if (a === 'left' && pos > 0) [pages[pos - 1], pages[pos]] = [pages[pos], pages[pos - 1]];
        if (a === 'right' && pos < pages.length - 1) [pages[pos + 1], pages[pos]] = [pages[pos], pages[pos + 1]];
        render();
        o.onChange();
        return;
      }
      if (o.mode === 'select') {
        if (e.shiftKey && lastClicked != null) {
          const a = pages.findIndex((x) => x.id === lastClicked);
          const [s, t] = [Math.min(a, pos), Math.max(a, pos)];
          const target = !p.selected;
          for (let i = s; i <= t; i++) pages[i].selected = target;
          render();
        } else {
          p.selected = !p.selected;
          card.classList.toggle('selected', p.selected);
          card.setAttribute('aria-checked', String(p.selected));
        }
        lastClicked = p.id;
        o.onChange();
      } else if (o.mode === 'rotate') {
        p.rotation = QF.normDeg(p.rotation + 90);
        applyRotation(card);
        o.onChange();
      }
    });
    el.addEventListener('keydown', (e) => {
      if (o.mode !== 'select') return;
      if ((e.key === ' ' || e.key === 'Enter') && e.target.classList.contains('page-card')) { e.preventDefault(); e.target.click(); }
    });
    if (o.mode === 'organize') {
      makeSortable(el, '.page-card', (from, to, before) => { moveInArray(pages, from, to, before); render(); o.onChange(); }, true);
    }

    render();

    return {
      el, pdf, pages,
      numPages: pdf.numPages,
      render,
      selected() { return pages.filter((p) => p.selected).map((p) => p.index); },
      setSelection(fn) { pages.forEach((p, i) => (p.selected = !!fn(p, i))); render(); o.onChange(); },
      rotateAll(delta) { pages.forEach((p) => (p.rotation = QF.normDeg(p.rotation + delta))); el.querySelectorAll('.page-card').forEach(applyRotation); o.onChange(); },
      reset() {
        pages.length = 0;
        for (let i = 0; i < pdf.numPages; i++) pages.push({ id: String(i), index: i, rotation: 0, selected: false, aspect: 0.75, copy: 0 });
        render(); o.onChange();
      },
      reverse() { pages.reverse(); render(); o.onChange(); },
      async renderFull(index, scale) { const page = await pdf.getPage(index + 1); const c = await QF.renderPdfPage(page, scale); page.cleanup(); return c; },
      destroy() { destroyed = true; if (io) io.disconnect(); pdf.destroy(); }
    };
  }

  /* ---------- Generic file tool workspace ---------- */
  /**
   * spec: {
   *   accept, multiple, reorder, minFiles, actionLabel, dropTitle, dropHint, folder, paste,
   *   options: [defs] | (state) => [defs],
   *   inspect(entry, state): async, may set entry.info / entry.thumb / entry.bytes; throw to reject
   *   onFilesChanged(state, api)
   *   renderContent(state, container, api) -> custom main area (default: file list)
   *   validate(state) -> string | null
   *   process(state, vals, progress) -> { files: [{name, blob}], summary, savings }
   *   destroy(state)
   * }
   */
  function fileTool(spec) {
    return function mount(root, ctx) {
      const state = { files: [], vals: {}, extra: {}, busy: false, tool: ctx.tool };
      const getDefs = () => (typeof spec.options === 'function' ? spec.options(state) : spec.options || []);
      getDefs().forEach((d) => { if (d.id && 'value' in d) state.vals[d.id] = d.value; });

      root.innerHTML = `
        <div class="ws">
          <div class="ws-body">
            <div class="ws-main">
              <div class="ws-drop"></div>
              <div class="ws-content"></div>
            </div>
            <aside class="ws-side" aria-label="Options">
              <div class="ws-side-inner">
                <h2 class="ws-side-title">Options</h2>
                <div class="ws-options"></div>
                <div class="ws-error" role="alert"></div>
                <button type="button" class="btn btn-primary btn-lg btn-block ws-action" disabled>${escapeHtml(spec.actionLabel || 'Process')} ${icon('arrowRight', 16)}</button>
                <div class="ws-progress" hidden><div class="progress"><div class="progress-bar"></div></div><div class="progress-label" aria-live="polite"></div></div>
                <p class="ws-privacy">${icon('lock', 13)} Processed on your device. Nothing is uploaded.</p>
              </div>
            </aside>
          </div>
          <div class="ws-result" hidden></div>
        </div>`;
      const $ = (s) => root.querySelector(s);
      const dropHost = $('.ws-drop');
      const content = $('.ws-content');
      const optionsEl = $('.ws-options');
      const errorEl = $('.ws-error');
      const actionBtn = $('.ws-action');
      const progressWrap = $('.ws-progress');
      const progressBar = $('.progress-bar');
      const progressLabel = $('.progress-label');
      const body = $('.ws-body');
      const resultEl = $('.ws-result');

      const big = createDropzone({
        accept: spec.accept, multiple: !!spec.multiple, folder: spec.folder, paste: spec.paste,
        title: spec.dropTitle, hint: spec.dropHint, onFiles: (f) => addFiles(f)
      });
      const small = createDropzone({
        accept: spec.accept, multiple: !!spec.multiple, compact: true,
        title: spec.multiple ? 'Add more files' : 'Replace file',
        hint: spec.multiple ? 'Drop here or click to browse' : 'Drop a different file here',
        onFiles: (f) => addFiles(f)
      });
      dropHost.append(big, small);

      let optionsCtl = null;
      function rebuildOptions() {
        optionsCtl = buildOptions(optionsEl, getDefs(), state.vals, (id) => {
          setError('');
          spec.onOptionChange && spec.onOptionChange(id, state, api);
          refreshAction();
        });
      }

      function setError(msg) {
        errorEl.innerHTML = msg ? icon('alert', 16) + `<span>${escapeHtml(msg)}</span>` : '';
      }
      function progress(fraction, label) {
        progressWrap.hidden = false;
        progressBar.style.width = Math.round(QF.clamp(fraction, 0, 1) * 100) + '%';
        if (label != null) progressLabel.textContent = label;
      }
      function refreshAction() {
        const min = spec.minFiles || 1;
        actionBtn.disabled = state.busy || state.inspecting > 0 || state.files.length < min;
        if (state.busy) return;
        if (state.inspecting > 0) {
          actionBtn.innerHTML = '<span class="spinner"></span> Reading files…';
        } else if (spec.actionText) {
          actionBtn.innerHTML = escapeHtml(spec.actionText(state)) + ' ' + icon('arrowRight', 16);
        } else {
          actionBtn.innerHTML = escapeHtml(spec.actionLabel || 'Process') + ' ' + icon('arrowRight', 16);
        }
      }

      async function addFiles(list) {
        if (state.busy) { toast('Please wait for the current task to finish.', 'info'); return; }
        if (!resultEl.hidden) showWorkspace();
        setError('');
        if (!spec.multiple && state.files.length) {
          removeFiles(state.files.slice(), true);
          spec.onFilesChanged && spec.onFilesChanged(state, api);
        }
        const entries = list.map((file) => ({
          id: uid(), file, name: file.name, size: file.size,
          path: file.webkitRelativePath || file.name
        }));
        state.files.push(...entries);
        if (spec.inspect) state.inspecting = (state.inspecting || 0) + 1;
        render();
        if (spec.inspect) {
          const failed = [];
          try {
            for (const entry of entries) {
              if (!state.files.includes(entry)) continue; // removed while waiting
              try { await spec.inspect(entry, state, api); }
              catch (e) { failed.push(entry); toast(e.message || `Couldn't read ${entry.name}.`, 'error'); }
            }
          } finally {
            state.inspecting--;
          }
          if (failed.length) removeFiles(failed, true);
        }
        spec.onFilesChanged && spec.onFilesChanged(state, api);
        render();
      }

      function removeFiles(list, silent) {
        list.forEach((f) => {
          if (f.thumbUrl) URL.revokeObjectURL(f.thumbUrl);
          if (f.cleanup) f.cleanup();
        });
        const ids = new Set(list.map((f) => f.id));
        state.files = state.files.filter((f) => !ids.has(f.id));
        if (!silent) { spec.onFilesChanged && spec.onFilesChanged(state, api); render(); }
      }

      function render() {
        const has = state.files.length > 0;
        big.hidden = has;
        small.hidden = !has || spec.hideCompactDrop;
        if (spec.renderContent) spec.renderContent(state, content, api);
        else if (has) renderFileList(content, state, { reorder: spec.reorder, onChange: render, onRemove: (l) => removeFiles(l) });
        else content.innerHTML = '';
        refreshAction();
      }

      function showWorkspace() {
        resultEl.hidden = true;
        resultEl.innerHTML = '';
        body.hidden = false;
      }

      function reset() {
        removeFiles(state.files.slice(), true);
        spec.onFilesChanged && spec.onFilesChanged(state, api);
        showWorkspace();
        render();
        big.focus();
      }

      async function run() {
        if (state.busy) return;
        setError('');
        const err = spec.validate && spec.validate(state);
        if (err) { setError(err); return; }
        state.busy = true;
        refreshAction();
        actionBtn.innerHTML = `<span class="spinner"></span> Working…`;
        progress(0, 'Getting ready…');
        const started = performance.now();
        try {
          const result = await spec.process(state, state.vals, progress);
          progress(1, 'Done');
          QF.recordProcessed(state.files.length || 1);
          QF.app && QF.app.markUsed(ctx.tool.id);
          showResult(result, performance.now() - started);
        } catch (e) {
          console.error(e);
          setError(e && e.message ? e.message : 'Something went wrong. Please try again.');
        } finally {
          state.busy = false;
          actionBtn.innerHTML = escapeHtml(spec.actionLabel || 'Process') + ' ' + icon('arrowRight', 16);
          refreshAction();
          setTimeout(() => { progressWrap.hidden = true; }, 400);
        }
      }

      function showResult(result, ms) {
        body.hidden = true;
        resultEl.hidden = false;
        renderResult(resultEl, result, {
          ms,
          onBack: () => { showWorkspace(); },
          onReset: reset,
          tool: ctx.tool
        });
        resultEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }

      actionBtn.addEventListener('click', run);

      const api = { render, addFiles, removeFiles, setError, rebuildOptions, reset, get options() { return optionsCtl; } };
      rebuildOptions();
      render();

      if (ctx.files && ctx.files.length) addFiles(filterFiles(ctx.files, spec.accept));

      return {
        addFiles: (files) => { const ok = filterFiles(files, spec.accept); if (ok.length) addFiles(spec.multiple ? ok : ok.slice(0, 1)); },
        accept: spec.accept,
        paste: !!spec.paste,
        destroy() {
          removeFiles(state.files.slice(), true);
          spec.destroy && spec.destroy(state);
        }
      };
    };
  }

  /* ---------- Result view ---------- */
  function renderResult(container, result, opts) {
    const files = result.files || [];
    const single = files.length === 1;
    const total = files.reduce((s, f) => s + f.blob.size, 0);
    const urls = [];
    const mkUrl = (b) => { const u = URL.createObjectURL(b); urls.push(u); return u; };
    const first = files[0];
    const previewable = single && first && /^image\//.test(first.blob.type);
    const secs = opts.ms ? (opts.ms / 1000).toFixed(opts.ms < 10000 ? 1 : 0) : null;

    container.innerHTML = `
      <div class="result-card">
        <div class="result-check"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></div>
        <h2>${escapeHtml(result.title || (single ? 'Your file is ready' : `${files.length} files are ready`))}</h2>
        <p class="result-summary">${result.summary || `${single ? escapeHtml(first.name) + ' · ' : ''}${formatBytes(total)}`}${secs ? ` · done in ${secs}s` : ''}</p>
        ${result.savings != null ? `<div class="savings ${result.savings <= 0 ? 'neutral' : ''}">${icon(result.savings > 0 ? 'zap' : 'info', 14)} ${result.savings > 0 ? `${Math.round(result.savings)}% smaller` : 'Already well optimized'}</div><br>` : ''}
        ${previewable ? `<img class="result-preview" src="${mkUrl(first.blob)}" alt="Preview of ${escapeHtml(first.name)}">` : ''}
        <div class="result-actions">
          ${single
            ? `<button type="button" class="btn btn-primary btn-lg" data-dl="0">${icon('download', 18)} Download ${escapeHtml(QF.ext(first.name).toUpperCase())}</button>
               ${/pdf|image/.test(first.blob.type) ? `<a class="btn btn-outline btn-lg" target="_blank" rel="noopener" href="${mkUrl(first.blob)}">${icon('eye', 18)} Preview</a>` : ''}`
            : `<button type="button" class="btn btn-primary btn-lg" data-zip>${icon('archive', 18)} Download all (ZIP)</button>`}
        </div>
        ${!single ? `<div class="result-files file-list">${files.map((f, i) => `
          <div class="file-row">
            ${/^image\//.test(f.blob.type) ? `<div class="file-thumb"><img src="${mkUrl(f.blob)}" alt="" loading="lazy"></div>` : fileBadge(f.name)}
            <div class="file-info"><div class="file-name">${escapeHtml(f.name)}</div><div class="file-meta"><span>${formatBytes(f.blob.size)}</span>${f.note ? `<span>${f.note}</span>` : ''}</div></div>
            <button type="button" class="icon-btn" data-dl="${i}" aria-label="Download ${escapeHtml(f.name)}">${icon('download', 18)}</button>
          </div>`).join('')}</div>` : ''}
        <div class="result-secondary">
          <button type="button" class="btn btn-ghost" data-back>${icon('left', 16)} Back to edit</button>
          <button type="button" class="btn btn-ghost" data-reset>${icon('refresh', 16)} Start over</button>
          <a class="btn btn-ghost" href="#/tools">${icon('grid', 16)} More tools</a>
        </div>
        <a class="donate-nudge" href="#/donate">${icon('heart', 14)} Saved you some time? <span>Support the developer</span></a>
      </div>`;

    container.onclick = async (e) => {
      const dl = e.target.closest('[data-dl]');
      if (dl) { const f = files[Number(dl.dataset.dl)]; QF.download(f.blob, f.name); return; }
      const zipBtn = e.target.closest('[data-zip]');
      if (zipBtn) {
        zipBtn.disabled = true;
        const orig = zipBtn.innerHTML;
        zipBtn.innerHTML = '<span class="spinner"></span> Zipping…';
        try {
          const JSZip = await QF.libs.jszip();
          const zip = new JSZip();
          const used = new Set();
          files.forEach((f) => zip.file(uniqueName(f.name, used), f.blob));
          const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
          QF.download(blob, QF.withExt(result.zipName || `quickfile-${opts.tool.id}`, 'zip'));
        } catch (err) { toast(err.message, 'error'); }
        zipBtn.disabled = false;
        zipBtn.innerHTML = orig;
        return;
      }
      if (e.target.closest('[data-back]')) { cleanup(); opts.onBack(); return; }
      if (e.target.closest('[data-reset]')) { cleanup(); opts.onReset(); }
    };
    function cleanup() { urls.forEach((u) => URL.revokeObjectURL(u)); }
  }

  function uniqueName(name, used) {
    let n = name, i = 1;
    while (used.has(n.toLowerCase())) {
      const b = QF.baseName(name), e = QF.ext(name);
      n = `${b} (${i++})${e ? '.' + e : ''}`;
    }
    used.add(n.toLowerCase());
    return n;
  }

  QF.ui = {
    acceptsFile, filterFiles, describeAccept,
    createDropzone, renderFileList, buildOptions, openModal,
    createPageGrid, fileTool, renderResult, fileBadge, makeSortable, moveInArray, uniqueName
  };
})();
