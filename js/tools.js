/* ============================================================
   QuickFile — tool definitions
   ============================================================ */
(function () {
  'use strict';
  const QF = window.QF;
  const { libs, icon, escapeHtml, formatBytes, pluralize, baseName, withExt, toast } = QF;
  const { fileTool, renderFileList, buildOptions, createPageGrid, openModal } = QF.ui;

  const IMG_ACCEPT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'];
  const ZIP_ACCEPT = ['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'epub', 'jar', 'apk', 'cbz'];

  /* ============================================================
     Shared inspectors & helpers
     ============================================================ */
  async function pdfInspect(entry) {
    entry.bytes = new Uint8Array(await entry.file.arrayBuffer());
    const pdf = await QF.openPdfJs(entry.bytes);
    entry.pages = pdf.numPages;
    entry.info = pluralize(pdf.numPages, 'page');
    try {
      const page = await pdf.getPage(1);
      const c = await QF.renderPdfPage(page, 96 / page.getViewport({ scale: 1 }).width);
      entry.thumb = c.toDataURL('image/jpeg', 0.75);
    } catch (e) { /* thumbnail is optional */ }
    pdf.destroy();
  }

  async function imageInspect(entry) {
    const im = await QF.loadImage(entry.file);
    entry.width = im.width;
    entry.height = im.height;
    entry.thumbUrl = im.url;
    entry.thumb = im.url;
    entry.info = `${im.width} × ${im.height}`;
  }

  const sumSize = (files) => files.reduce((s, f) => s + (f.size || (f.blob && f.blob.size) || 0), 0);
  const savingsPct = (before, after) => (before > 0 ? ((before - after) / before) * 100 : 0);

  function sizeSummary(before, after) {
    return `<strong>${formatBytes(before)}</strong> → <strong>${formatBytes(after)}</strong>`;
  }

  // Pages-based tool (split / rotate / organize / pdf-to-images)
  function pdfPagesTool(cfg) {
    return fileTool(Object.assign({
      accept: ['pdf'],
      multiple: false,
      async inspect(entry, state, api) {
        entry.bytes = new Uint8Array(await entry.file.arrayBuffer());
        const grid = await createPageGrid(entry.bytes, {
          mode: cfg.mode,
          onChange: () => { updateStatus(state); cfg.onGridChange && cfg.onGridChange(state, api); }
        });
        entry.grid = grid;
        entry.info = pluralize(grid.numPages, 'page');
        entry.cleanup = () => grid.destroy();
        state.grid = grid;
      },
      onFilesChanged(state, api) {
        if (!state.files.length) state.grid = null;
        cfg.onFilesChanged && cfg.onFilesChanged(state, api);
      },
      renderContent(state, content, api) {
        const f = state.files[0];
        if (!f) { content.innerHTML = ''; content._grid = null; return; }
        if (!state.grid) {
          content._grid = null;
          content.innerHTML = `<div class="panel"><div class="panel-head">${QF.ui.fileBadge(f.name)}<div class="file-info"><div class="file-name">${escapeHtml(f.name)}</div><div class="file-meta"><span class="spinner" style="width:12px;height:12px"></span> Reading pages…</div></div></div></div>`;
          return;
        }
        if (content._grid === state.grid) { updateStatus(state); return; }
        content._grid = state.grid;
        content.innerHTML = `
          <div class="panel">
            <div class="panel-head">
              ${QF.ui.fileBadge(f.name)}
              <div class="file-info"><div class="file-name">${escapeHtml(f.name)}</div><div class="file-meta"><span>${formatBytes(f.size)}</span><span>${f.info}</span><span data-status></span></div></div>
              <span class="spacer"></span>
              <button type="button" class="icon-btn danger" data-remove aria-label="Remove file">${icon('x', 18)}</button>
            </div>
            ${cfg.hint ? `<p class="field-hint" style="margin-bottom:var(--space-3)">${cfg.hint}</p>` : ''}
            <div class="toolbar" data-toolbar style="margin-bottom:var(--space-3)"></div>
            <div data-grid></div>
          </div>`;
        content.querySelector('[data-grid]').appendChild(state.grid.el);
        content.querySelector('[data-remove]').onclick = () => api.removeFiles(state.files.slice());
        const tb = content.querySelector('[data-toolbar]');
        if (cfg.toolbar) cfg.toolbar(tb, state, api); else tb.remove();
        updateStatus(state);
      }
    }, cfg));

    function updateStatus(state) {
      const el = document.querySelector('[data-status]');
      if (el && cfg.status && state.grid) el.innerHTML = cfg.status(state);
    }
  }

  function toolbarButtons(tb, buttons) {
    tb.innerHTML = buttons.map((b, i) => `<button type="button" class="btn btn-outline btn-sm" data-tb="${i}">${b.icon ? icon(b.icon, 14) : ''}${escapeHtml(b.label)}</button>`).join('');
    tb.onclick = (e) => { const b = e.target.closest('[data-tb]'); if (b) buttons[Number(b.dataset.tb)].onClick(); };
  }

  // File list + live preview of first page (watermark / page numbers)
  function listWithPreview(state, content, api, draw) {
    if (!content._lp) {
      content.innerHTML = `<div data-list></div>
        <div class="panel" data-prev hidden>
          <div class="panel-head"><h3>Live preview</h3><span class="muted">First page of the first file</span></div>
          <canvas style="margin:0 auto;width:100%;max-width:440px;height:auto;box-shadow:var(--shadow-card);border-radius:4px"></canvas>
        </div>`;
      content._lp = true;
    }
    const listEl = content.querySelector('[data-list]');
    if (state.files.length) renderFileList(listEl, state, { onChange: api.render, onRemove: (l) => api.removeFiles(l) });
    else listEl.innerHTML = '';
    drawPreview(state, content, draw);
  }

  async function drawPreview(state, content, draw) {
    const panel = content.querySelector('[data-prev]');
    const f = state.files[0];
    if (!f || !f.bytes) { panel.hidden = true; return; }
    const token = (state.extra.previewToken = (state.extra.previewToken || 0) + 1);
    let p = state.extra.preview;
    try {
      if (!p || p.id !== f.id) {
        const pdf = await QF.openPdfJs(f.bytes);
        const page = await pdf.getPage(1);
        const vp = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, 1100 / Math.max(vp.width, vp.height));
        const base = await QF.renderPdfPage(page, scale);
        pdf.destroy();
        p = state.extra.preview = { id: f.id, base, W: vp.width, H: vp.height, scale: base.width / vp.width, pages: f.pages || 1 };
      }
      if (token !== state.extra.previewToken) return;
      const canvas = panel.querySelector('canvas');
      canvas.width = p.base.width;
      canvas.height = p.base.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(p.base, 0, 0);
      ctx.save();
      draw(ctx, p, state.vals);
      ctx.restore();
      panel.hidden = false;
    } catch (e) { panel.hidden = true; }
  }

  // Draw text on preview canvas using PDF coordinates (origin bottom-left)
  function canvasText(ctx, p, text, x, y, angle, size, fontCss, color, opacity) {
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.font = `${fontCss.replace('{s}', size * p.scale + 'px')}`;
    ctx.textBaseline = 'alphabetic';
    ctx.translate(x * p.scale, (p.H - y) * p.scale);
    ctx.rotate(-angle);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }

  const PDF_FONTS = {
    helveticaBold: { std: 'HelveticaBold', css: 'bold {s} Helvetica, Arial, sans-serif', label: 'Sans bold' },
    helvetica: { std: 'Helvetica', css: '{s} Helvetica, Arial, sans-serif', label: 'Sans' },
    timesBold: { std: 'TimesRomanBold', css: 'bold {s} "Times New Roman", Times, serif', label: 'Serif bold' },
    courier: { std: 'Courier', css: '{s} "Courier New", Courier, monospace', label: 'Mono' }
  };

  function measureCanvasText(text, size, css) {
    const c = measureCanvasText.c || (measureCanvasText.c = document.createElement('canvas').getContext('2d'));
    c.font = css.replace('{s}', size + 'px');
    return c.measureText(text).width;
  }

  function wmPlacements(W, H, tw, size, layout) {
    if (layout === 'center') return [{ x: W / 2 - tw / 2, y: H / 2 - size * 0.35, a: 0 }];
    if (layout === 'diagonal') {
      const a = Math.atan2(H, W);
      const h = size * 0.7;
      const cx = (tw / 2) * Math.cos(a) - (h / 2) * Math.sin(a);
      const cy = (tw / 2) * Math.sin(a) + (h / 2) * Math.cos(a);
      return [{ x: W / 2 - cx, y: H / 2 - cy, a }];
    }
    const a = Math.PI / 6;
    const out = [];
    const sx = tw + size * 1.6;
    const sy = size * 3.4;
    let row = 0;
    for (let y = -H * 0.6; y < H * 1.4; y += sy, row++) {
      for (let x = -W * 0.6 + (row % 2 ? sx / 2 : 0); x < W * 1.2; x += sx) out.push({ x, y, a });
    }
    return out;
  }

  function pageNumberText(fmt, n, total) {
    return fmt.replace('{n}', n).replace('{total}', total);
  }
  function pageNumberPos(pos, W, H, tw, size, margin) {
    const [v, h] = pos.split('-');
    const y = v === 'top' ? H - margin - size * 0.75 : margin;
    const x = h === 'left' ? margin : h === 'right' ? W - margin - tw : W / 2 - tw / 2;
    return { x, y };
  }

  // Characters outside Windows-1252 can't be drawn with the standard PDF fonts.
  const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
  function needsRasterText(text) {
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (c >= 0x20 && c <= 0x7e) continue;
      if (c >= 0xa0 && c <= 0xff) continue;
      if (WIN_ANSI_EXTRA.includes(ch)) continue;
      return true;
    }
    return false;
  }

  // Render text to a transparent PNG at 4× for print-quality sharpness.
  async function rasterizeText(text, v) {
    const k = 4;
    const css = PDF_FONTS[v.font].css;
    const px = v.size * k;
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.font = css.replace('{s}', px + 'px');
    const m = ctx.measureText(text);
    const ascent = Math.ceil(m.actualBoundingBoxAscent || px * 0.8) + k * 2;
    const descent = Math.ceil(m.actualBoundingBoxDescent || px * 0.25) + k * 2;
    c.width = Math.max(1, Math.ceil(m.width) + k * 4);
    c.height = ascent + descent;
    ctx.font = css.replace('{s}', px + 'px');
    ctx.fillStyle = v.color;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, k * 2, ascent);
    const blob = await QF.canvasToBlob(c, 'image/png');
    return { png: await blob.arrayBuffer(), width: c.width / k, height: c.height / k, descent: descent / k };
  }

  // Convert any image file into something pdf-lib can embed
  async function imageForPdf(entry, out) {
    const e = QF.ext(entry.name);
    if (e === 'png' || entry.file.type === 'image/png') {
      try {
        const img = await out.embedPng(await entry.file.arrayBuffer());
        return img;
      } catch (err) { /* fall through to canvas path */ }
    }
    // JPEG and others go through canvas: fixes EXIF rotation and unsupported formats
    const res = await QF.processImage(entry.file, { type: 'image/jpeg', quality: 0.92 });
    return out.embedJpg(await res.blob.arrayBuffer());
  }

  const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008], a5: [419.53, 595.28] };

  /* ============================================================
     PDF TOOLS
     ============================================================ */
  const mergePdf = fileTool({
    accept: ['pdf'], multiple: true, reorder: true,
    dropTitle: 'Drop PDFs here, or browse',
    actionLabel: 'Merge PDFs',
    actionText: (s) => (s.files.length > 1 ? `Merge ${s.files.length} PDFs` : 'Merge PDFs'),
    options: [
      { id: 'name', type: 'text', label: 'Output file name', value: 'merged', placeholder: 'merged' },
      { id: 'blank', type: 'checkbox', value: false, text: 'Insert a blank page between files', subtext: 'Handy for double-sided printing' },
      { type: 'note', html: 'Files are merged in the order shown. Drag rows or use the arrows to reorder.' }
    ],
    inspect: pdfInspect,
    validate: (s) => (s.files.length < 2 ? 'Add at least two PDFs to merge.' : null),
    async process(state, vals, progress) {
      const { PDFDocument } = await libs.pdfLib();
      const out = await PDFDocument.create();
      let total = 0;
      for (let i = 0; i < state.files.length; i++) {
        const f = state.files[i];
        progress(i / state.files.length, `Adding ${f.name}`);
        const src = await QF.loadPdfDoc(f.bytes, f.name);
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach((p) => out.addPage(p));
        total += pages.length;
        if (vals.blank && i < state.files.length - 1) {
          const last = pages[pages.length - 1];
          const { width, height } = last ? last.getSize() : { width: 595.28, height: 841.89 };
          out.addPage([width, height]);
        }
        await QF.tick();
      }
      progress(0.95, 'Saving…');
      const bytes = await out.save();
      const name = withExt(vals.name || 'merged', 'pdf');
      return { files: [{ name, blob: QF.pdfBlob(bytes) }], summary: `${pluralize(state.files.length, 'file')} combined into <strong>${pluralize(total, 'page')}</strong> · ${formatBytes(bytes.length)}` };
    }
  });

  const splitPdf = pdfPagesTool({
    mode: 'select',
    actionLabel: 'Split PDF',
    hint: 'Click pages to select them. Shift-click selects a range.',
    options: [
      { id: 'mode', type: 'segmented', label: 'How to split', value: 'select', choices: [
        { value: 'select', label: 'Pick pages' }, { value: 'ranges', label: 'By ranges' }, { value: 'every', label: 'Every N pages' }] },
      { id: 'separate', type: 'checkbox', value: false, text: 'Save each selected page as its own file', show: (v) => v.mode === 'select' },
      { id: 'ranges', type: 'text', label: 'Page ranges', value: '', placeholder: 'e.g. 1-3, 4-6, 9', hint: 'Each range becomes a separate PDF. Use "5-" for page 5 to the end.', show: (v) => v.mode === 'ranges' },
      { id: 'every', type: 'number', label: 'Pages per file', value: 1, min: 1, show: (v) => v.mode === 'every' }
    ],
    status: (s) => {
      const n = s.grid.selected().length;
      return n ? `<span class="good">${n} selected</span>` : '';
    },
    toolbar(tb, state) {
      const g = state.grid;
      toolbarButtons(tb, [
        { label: 'All', onClick: () => g.setSelection(() => true) },
        { label: 'None', onClick: () => g.setSelection(() => false) },
        { label: 'Odd', onClick: () => g.setSelection((p) => p.index % 2 === 0) },
        { label: 'Even', onClick: () => g.setSelection((p) => p.index % 2 === 1) },
        { label: 'Invert', onClick: () => g.setSelection((p) => !p.selected) }
      ]);
    },
    validate(state) {
      if (!state.grid) return 'Still reading the PDF. One moment.';
      const v = state.vals;
      if (v.mode === 'select' && !state.grid.selected().length) return 'Select at least one page, or choose another split method.';
      if (v.mode === 'ranges') { try { QF.parseRanges(v.ranges, state.grid.numPages); } catch (e) { return e.message; } }
      if (v.mode === 'every' && !(v.every >= 1)) return 'Enter how many pages each file should have.';
      return null;
    },
    async process(state, vals, progress) {
      const { PDFDocument } = await libs.pdfLib();
      const f = state.files[0];
      const n = state.grid.numPages;
      const src = await QF.loadPdfDoc(f.bytes, f.name);
      let groups = [];
      if (vals.mode === 'select') {
        const sel = state.grid.selected();
        groups = vals.separate ? sel.map((i) => [i]) : [sel];
      } else if (vals.mode === 'ranges') {
        groups = QF.parseRanges(vals.ranges, n).map((r) => Array.from({ length: r.end - r.start + 1 }, (_, k) => r.start - 1 + k));
      } else {
        const per = Math.max(1, Math.floor(vals.every));
        for (let i = 0; i < n; i += per) groups.push(Array.from({ length: Math.min(per, n - i) }, (_, k) => i + k));
      }
      const base = baseName(f.name);
      const files = [];
      for (let g = 0; g < groups.length; g++) {
        progress(g / groups.length, `Creating file ${g + 1} of ${groups.length}`);
        const idx = groups[g];
        const doc = await PDFDocument.create();
        const pages = await doc.copyPages(src, idx);
        pages.forEach((p) => doc.addPage(p));
        const bytes = await doc.save();
        const label = isContiguous(idx) ? (idx.length === 1 ? `p${idx[0] + 1}` : `p${idx[0] + 1}-${idx[idx.length - 1] + 1}`) : `${idx.length}-pages`;
        files.push({ name: `${base}-${label}.pdf`, blob: QF.pdfBlob(bytes), note: pluralize(idx.length, 'page') });
        await QF.tick();
      }
      return { files, zipName: `${base}-split` };
    }
  });

  function isContiguous(arr) { return arr.every((v, i) => i === 0 || v === arr[i - 1] + 1); }

  const compressPdf = fileTool({
    accept: ['pdf'], multiple: true,
    dropTitle: 'Drop PDFs to compress',
    actionLabel: 'Compress PDF',
    options: [
      { id: 'level', type: 'segmented', label: 'Compression level', value: 'balanced', choices: [
        { value: 'light', label: 'Light' }, { value: 'balanced', label: 'Balanced' }, { value: 'strong', label: 'Strong' }] },
      { type: 'note', html: '<b>Light</b> cleans up the file structure and keeps text selectable.', show: (v) => v.level === 'light' },
      { type: 'note', html: '<b>Balanced</b> re-renders pages at 144 dpi. Best for scans and image-heavy PDFs. Text will no longer be selectable.', show: (v) => v.level === 'balanced' },
      { type: 'note', html: '<b>Strong</b> re-renders pages at 96 dpi with lower quality for the smallest file. Text will no longer be selectable.', show: (v) => v.level === 'strong' },
      { id: 'gray', type: 'checkbox', value: false, text: 'Convert to grayscale', subtext: 'Saves even more space', show: (v) => v.level !== 'light' }
    ],
    inspect: pdfInspect,
    async process(state, vals, progress) {
      const { PDFDocument } = await libs.pdfLib();
      const files = [];
      let before = 0, after = 0;
      for (let fi = 0; fi < state.files.length; fi++) {
        const f = state.files[fi];
        const label = state.files.length > 1 ? `${f.name}: ` : '';
        let bytes;
        if (vals.level === 'light') {
          progress(fi / state.files.length, `${label}Optimizing structure…`);
          const doc = await QF.loadPdfDoc(f.bytes, f.name);
          bytes = await doc.save({ useObjectStreams: true });
        } else {
          const dpi = vals.level === 'balanced' ? 144 : 96;
          const quality = vals.level === 'balanced' ? 0.72 : 0.5;
          const pdf = await QF.openPdfJs(f.bytes);
          const out = await PDFDocument.create();
          for (let i = 1; i <= pdf.numPages; i++) {
            progress((fi + (i - 1) / pdf.numPages) / state.files.length, `${label}Page ${i} of ${pdf.numPages}`);
            const page = await pdf.getPage(i);
            const vp = page.getViewport({ scale: 1 });
            const canvas = await QF.renderPdfPage(page, dpi / 72);
            if (vals.gray) toGrayscale(canvas);
            const blob = await QF.canvasToBlob(canvas, 'image/jpeg', quality);
            const img = await out.embedJpg(await blob.arrayBuffer());
            const p = out.addPage([vp.width, vp.height]);
            p.drawImage(img, { x: 0, y: 0, width: vp.width, height: vp.height });
            canvas.width = canvas.height = 0;
            page.cleanup();
          }
          pdf.destroy();
          bytes = await out.save({ useObjectStreams: true });
        }
        const kept = bytes.length >= f.size;
        const blob = kept ? f.file : QF.pdfBlob(bytes);
        before += f.size;
        after += blob.size;
        files.push({
          name: `${baseName(f.name)}-compressed.pdf`,
          blob: kept ? new Blob([f.bytes], { type: 'application/pdf' }) : blob,
          note: kept ? '<span class="bad">Already optimized, original kept</span>' : `<span class="good">−${Math.round(savingsPct(f.size, blob.size))}%</span>`
        });
      }
      return { files, summary: sizeSummary(before, after), savings: savingsPct(before, after), zipName: 'compressed-pdfs' };
    }
  });

  function toGrayscale(canvas) {
    const ctx = canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      d[i] = d[i + 1] = d[i + 2] = y;
    }
    ctx.putImageData(img, 0, 0);
  }

  const rotatePdf = pdfPagesTool({
    mode: 'rotate',
    actionLabel: 'Apply rotation',
    hint: 'Click a page to turn it 90° clockwise, or use the buttons under each page.',
    options: (state) => [
      { type: 'buttons', label: 'All pages', actions: [
        { label: 'Left', icon: 'rotateLeft', onClick: () => state.grid && state.grid.rotateAll(-90) },
        { label: 'Right', icon: 'rotate', onClick: () => state.grid && state.grid.rotateAll(90) },
        { label: 'Reset', onClick: () => state.grid && state.grid.reset() }] },
      { id: 'name', type: 'text', label: 'Output file name', value: '', placeholder: 'Same as original + "-rotated"' }
    ],
    status: (s) => {
      const n = s.grid.pages.filter((p) => p.rotation).length;
      return n ? `<span class="good">${pluralize(n, 'page')} rotated</span>` : '';
    },
    validate: (s) => (!s.grid ? 'Still reading the PDF. One moment.' : !s.grid.pages.some((p) => p.rotation) ? 'Rotate at least one page first.' : null),
    async process(state, vals, progress) {
      const { degrees } = await libs.pdfLib();
      const f = state.files[0];
      progress(0.2, 'Rotating pages…');
      const doc = await QF.loadPdfDoc(f.bytes, f.name);
      const pages = doc.getPages();
      state.grid.pages.forEach((p) => {
        const page = pages[p.index];
        page.setRotation(degrees(QF.normDeg(page.getRotation().angle + p.rotation)));
      });
      progress(0.8, 'Saving…');
      const bytes = await doc.save();
      return { files: [{ name: withExt(vals.name || `${baseName(f.name)}-rotated`, 'pdf'), blob: QF.pdfBlob(bytes) }] };
    }
  });

  const organizePdf = pdfPagesTool({
    mode: 'organize',
    actionLabel: 'Save new PDF',
    hint: 'Drag pages to reorder them. Use the buttons to move, rotate, duplicate or delete pages.',
    options: (state) => [
      { type: 'buttons', label: 'Quick actions', actions: [
        { label: 'Reverse', onClick: () => state.grid && state.grid.reverse() },
        { label: 'Reset', icon: 'refresh', onClick: () => state.grid && state.grid.reset() }] },
      { id: 'name', type: 'text', label: 'Output file name', value: '', placeholder: 'Same as original + "-organized"' }
    ],
    status: (s) => {
      const changed = s.grid.pages.length !== s.grid.numPages || s.grid.pages.some((p, i) => p.index !== i || p.rotation);
      return `${pluralize(s.grid.pages.length, 'page')} in output${changed ? ' · <span class="good">edited</span>' : ''}`;
    },
    validate: (s) => (!s.grid ? 'Still reading the PDF. One moment.' : null),
    async process(state, vals, progress) {
      const { PDFDocument, degrees } = await libs.pdfLib();
      const f = state.files[0];
      progress(0.2, 'Rebuilding document…');
      const src = await QF.loadPdfDoc(f.bytes, f.name);
      const out = await PDFDocument.create();
      const order = state.grid.pages;
      const copied = await out.copyPages(src, order.map((p) => p.index));
      copied.forEach((pg, i) => {
        pg.setRotation(degrees(QF.normDeg(pg.getRotation().angle + order[i].rotation)));
        out.addPage(pg);
      });
      progress(0.8, 'Saving…');
      const bytes = await out.save();
      return { files: [{ name: withExt(vals.name || `${baseName(f.name)}-organized`, 'pdf'), blob: QF.pdfBlob(bytes) }], summary: `${pluralize(order.length, 'page')} · ${formatBytes(bytes.length)}` };
    }
  });

  const watermarkPdf = fileTool({
    accept: ['pdf'], multiple: true,
    dropTitle: 'Drop PDFs to watermark',
    actionLabel: 'Add watermark',
    options: [
      { id: 'text', type: 'text', label: 'Watermark text', value: 'CONFIDENTIAL', maxlength: 80 },
      { id: 'layout', type: 'segmented', label: 'Layout', value: 'diagonal', choices: [
        { value: 'diagonal', label: 'Diagonal' }, { value: 'center', label: 'Center' }, { value: 'tile', label: 'Tiled' }] },
      { id: 'font', type: 'select', label: 'Font', value: 'helveticaBold', choices: Object.keys(PDF_FONTS).map((k) => ({ value: k, label: PDF_FONTS[k].label })) },
      { id: 'size', type: 'range', label: 'Size', value: 64, min: 12, max: 160, format: (v) => v + ' pt' },
      { id: 'opacity', type: 'range', label: 'Opacity', value: 18, min: 5, max: 100, format: (v) => v + '%' },
      { id: 'color', type: 'color', label: 'Color', value: '#e5484d' }
    ],
    inspect: pdfInspect,
    onOptionChange: (id, state, api) => api.render(),
    renderContent(state, content, api) { listWithPreview(state, content, api, drawWatermarkPreview); },
    validate: (s) => (!String(s.vals.text || '').trim() ? 'Enter some watermark text.' : null),
    async process(state, vals, progress) {
      const { StandardFonts, rgb, degrees } = await libs.pdfLib();
      const [r, g, b] = QF.hexToRgb01(vals.color);
      const text = vals.text.trim();
      const files = [];
      // Built-in PDF fonts only cover Latin text. For anything else (Cyrillic,
      // Arabic, CJK, emoji…) render the text as a crisp transparent image instead.
      const raster = needsRasterText(text) ? await rasterizeText(text, vals) : null;
      for (let fi = 0; fi < state.files.length; fi++) {
        const f = state.files[fi];
        progress(fi / state.files.length, `Watermarking ${f.name}`);
        const doc = await QF.loadPdfDoc(f.bytes, f.name);
        const opacity = vals.opacity / 100;
        if (raster) {
          const img = await doc.embedPng(raster.png);
          for (const page of doc.getPages()) {
            const box = page.getCropBox();
            for (const pl of wmPlacements(box.width, box.height, raster.width, vals.size, vals.layout)) {
              // Image bottom sits below the baseline by the descent; rotate that offset too.
              const dx = raster.descent * Math.sin(pl.a), dy = -raster.descent * Math.cos(pl.a);
              page.drawImage(img, { x: box.x + pl.x + dx, y: box.y + pl.y + dy, width: raster.width, height: raster.height, opacity, rotate: degrees((pl.a * 180) / Math.PI) });
            }
          }
        } else {
          const font = await doc.embedFont(StandardFonts[PDF_FONTS[vals.font].std]);
          const tw = font.widthOfTextAtSize(text, vals.size);
          for (const page of doc.getPages()) {
            const box = page.getCropBox();
            for (const pl of wmPlacements(box.width, box.height, tw, vals.size, vals.layout)) {
              page.drawText(text, { x: box.x + pl.x, y: box.y + pl.y, size: vals.size, font, color: rgb(r, g, b), opacity, rotate: degrees((pl.a * 180) / Math.PI) });
            }
          }
        }
        const bytes = await doc.save();
        files.push({ name: `${baseName(f.name)}-watermarked.pdf`, blob: QF.pdfBlob(bytes) });
      }
      return { files, zipName: 'watermarked-pdfs' };
    }
  });

  function drawWatermarkPreview(ctx, p, v) {
    const text = String(v.text || '').trim();
    if (!text) return;
    const css = PDF_FONTS[v.font].css;
    const tw = measureCanvasText(text, v.size, css);
    wmPlacements(p.W, p.H, tw, v.size, v.layout).forEach((pl) => canvasText(ctx, p, text, pl.x, pl.y, pl.a, v.size, css, v.color, v.opacity / 100));
  }

  const pageNumbers = fileTool({
    accept: ['pdf'], multiple: true,
    dropTitle: 'Drop PDFs to number',
    actionLabel: 'Add page numbers',
    options: [
      { id: 'pos', type: 'select', label: 'Position', value: 'bottom-center', choices: [
        { value: 'bottom-center', label: 'Bottom center' }, { value: 'bottom-right', label: 'Bottom right' }, { value: 'bottom-left', label: 'Bottom left' },
        { value: 'top-center', label: 'Top center' }, { value: 'top-right', label: 'Top right' }, { value: 'top-left', label: 'Top left' }] },
      { id: 'fmt', type: 'select', label: 'Format', value: '{n}', choices: [
        { value: '{n}', label: '1' }, { value: 'Page {n}', label: 'Page 1' }, { value: 'Page {n} of {total}', label: 'Page 1 of 10' },
        { value: '{n} / {total}', label: '1 / 10' }, { value: '- {n} -', label: '- 1 -' }] },
      { id: 'start', type: 'number', label: 'Start at', value: 1, min: 0 },
      { id: 'size', type: 'range', label: 'Font size', value: 11, min: 6, max: 32, format: (v) => v + ' pt' },
      { id: 'margin', type: 'range', label: 'Distance from edge', value: 28, min: 8, max: 96, format: (v) => v + ' pt' },
      { id: 'color', type: 'color', label: 'Color', value: '#374151' },
      { id: 'skipFirst', type: 'checkbox', value: false, text: "Don't number the first page", subtext: 'Useful for cover pages' }
    ],
    inspect: pdfInspect,
    onOptionChange: (id, state, api) => api.render(),
    renderContent(state, content, api) { listWithPreview(state, content, api, drawNumbersPreview); },
    async process(state, vals, progress) {
      const { StandardFonts, rgb } = await libs.pdfLib();
      const [r, g, b] = QF.hexToRgb01(vals.color);
      const files = [];
      for (let fi = 0; fi < state.files.length; fi++) {
        const f = state.files[fi];
        progress(fi / state.files.length, `Numbering ${f.name}`);
        const doc = await QF.loadPdfDoc(f.bytes, f.name);
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const pages = doc.getPages();
        const offset = vals.skipFirst ? 1 : 0;
        const start = vals.start == null ? 1 : vals.start;
        const total = pages.length - offset + start - 1;
        pages.forEach((page, i) => {
          if (i < offset) return;
          const text = pageNumberText(vals.fmt, i - offset + start, total);
          const box = page.getCropBox();
          const tw = font.widthOfTextAtSize(text, vals.size);
          const pos = pageNumberPos(vals.pos, box.width, box.height, tw, vals.size, vals.margin);
          page.drawText(text, { x: box.x + pos.x, y: box.y + pos.y, size: vals.size, font, color: rgb(r, g, b) });
        });
        const bytes = await doc.save();
        files.push({ name: `${baseName(f.name)}-numbered.pdf`, blob: QF.pdfBlob(bytes) });
      }
      return { files, zipName: 'numbered-pdfs' };
    }
  });

  function drawNumbersPreview(ctx, p, v) {
    if (v.skipFirst) return; // first page stays unnumbered
    const css = PDF_FONTS.helvetica.css;
    const start = v.start == null ? 1 : v.start;
    const text = pageNumberText(v.fmt, start, p.pages - 1 + start);
    const tw = measureCanvasText(text, v.size, css);
    const pos = pageNumberPos(v.pos, p.W, p.H, tw, v.size, v.margin);
    canvasText(ctx, p, text, pos.x, pos.y, 0, v.size, css, v.color, 1);
  }

  const imagesToPdf = fileTool({
    accept: IMG_ACCEPT, multiple: true, reorder: true, paste: true,
    dropTitle: 'Drop images here, or browse',
    actionLabel: 'Create PDF',
    actionText: (s) => (s.files.length ? `Create PDF (${pluralize(s.files.length, 'page')})` : 'Create PDF'),
    options: [
      { id: 'size', type: 'select', label: 'Page size', value: 'a4', choices: [
        { value: 'fit', label: 'Same as image' }, { value: 'a4', label: 'A4 (210 × 297 mm)' }, { value: 'letter', label: 'US Letter (8.5 × 11 in)' },
        { value: 'legal', label: 'US Legal (8.5 × 14 in)' }, { value: 'a5', label: 'A5 (148 × 210 mm)' }] },
      { id: 'orient', type: 'segmented', label: 'Orientation', value: 'auto', show: (v) => v.size !== 'fit', choices: [
        { value: 'auto', label: 'Auto' }, { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }] },
      { id: 'margin', type: 'segmented', label: 'Margin', value: '0', show: (v) => v.size !== 'fit', choices: [
        { value: '0', label: 'None' }, { value: '18', label: 'Small' }, { value: '40', label: 'Large' }] },
      { id: 'name', type: 'text', label: 'Output file name', value: 'images', placeholder: 'images' }
    ],
    inspect: imageInspect,
    async process(state, vals, progress) {
      const { PDFDocument } = await libs.pdfLib();
      const out = await PDFDocument.create();
      const margin = vals.size === 'fit' ? 0 : Number(vals.margin);
      for (let i = 0; i < state.files.length; i++) {
        const f = state.files[i];
        progress(i / state.files.length, `Adding image ${i + 1} of ${state.files.length}`);
        const img = await imageForPdf(f, out);
        let pw, ph;
        if (vals.size === 'fit') {
          pw = img.width * 0.75; ph = img.height * 0.75; // 96 dpi → points
        } else {
          [pw, ph] = PAGE_SIZES[vals.size];
          const landscape = vals.orient === 'landscape' || (vals.orient === 'auto' && img.width > img.height);
          if (landscape) [pw, ph] = [ph, pw];
        }
        const page = out.addPage([pw, ph]);
        const aw = pw - margin * 2, ah = ph - margin * 2;
        const s = Math.min(aw / img.width, ah / img.height);
        const w = img.width * s, h = img.height * s;
        page.drawImage(img, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
        await QF.tick();
      }
      progress(0.95, 'Saving…');
      const bytes = await out.save();
      return { files: [{ name: withExt(vals.name || 'images', 'pdf'), blob: QF.pdfBlob(bytes) }], summary: `${pluralize(state.files.length, 'page')} · ${formatBytes(bytes.length)}` };
    }
  });

  const pdfToImages = pdfPagesTool({
    mode: 'select',
    actionLabel: 'Convert to images',
    hint: 'Select the pages to export, or leave none selected to export every page.',
    actionText: (s) => {
      if (!s.grid) return 'Convert to images';
      const n = s.grid.selected().length || s.grid.numPages;
      return `Export ${pluralize(n, 'image')}`;
    },
    onGridChange: (state, api) => api.render(),
    options: [
      { id: 'format', type: 'segmented', label: 'Format', value: 'png', choices: [{ value: 'png', label: 'PNG' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }] },
      { id: 'dpi', type: 'segmented', label: 'Resolution', value: '150', choices: [
        { value: '96', label: 'Screen', title: '96 dpi' }, { value: '150', label: 'Standard', title: '150 dpi' }, { value: '300', label: 'Print', title: '300 dpi' }] },
      { id: 'quality', type: 'range', label: 'Quality', value: 88, min: 30, max: 100, format: (v) => v + '%', show: (v) => v.format !== 'png' }
    ],
    status: (s) => { const n = s.grid.selected().length; return n ? `<span class="good">${n} selected</span>` : 'All pages'; },
    toolbar(tb, state) {
      const g = state.grid;
      toolbarButtons(tb, [
        { label: 'All', onClick: () => g.setSelection(() => true) },
        { label: 'None', onClick: () => g.setSelection(() => false) },
        { label: 'Odd', onClick: () => g.setSelection((p) => p.index % 2 === 0) },
        { label: 'Even', onClick: () => g.setSelection((p) => p.index % 2 === 1) }
      ]);
    },
    validate: (s) => (!s.grid ? 'Still reading the PDF. One moment.' : null),
    async process(state, vals, progress) {
      const f = state.files[0];
      let idx = state.grid.selected();
      if (!idx.length) idx = Array.from({ length: state.grid.numPages }, (_, i) => i);
      const mime = QF.mimeForExt(vals.format);
      const scale = Number(vals.dpi) / 72;
      const files = [];
      const base = baseName(f.name);
      for (let k = 0; k < idx.length; k++) {
        progress(k / idx.length, `Rendering page ${idx[k] + 1} (${k + 1} of ${idx.length})`);
        const canvas = await state.grid.renderFull(idx[k], scale);
        let type = mime;
        if (type !== 'image/png' && !(await QF.canEncode(type))) type = 'image/png';
        const blob = await QF.canvasToBlob(canvas, type, vals.quality / 100);
        files.push({ name: `${base}-page-${String(idx[k] + 1).padStart(String(state.grid.numPages).length, '0')}.${QF.MIME_EXT[type]}`, blob, note: `${canvas.width} × ${canvas.height}` });
        canvas.width = canvas.height = 0;
      }
      return { files, zipName: `${base}-images` };
    }
  });

  /* ============================================================
     IMAGE TOOLS
     ============================================================ */
  const FORMAT_CHOICES = [{ value: 'jpg', label: 'JPG' }, { value: 'png', label: 'PNG' }, { value: 'webp', label: 'WebP' }];

  async function batchImages(state, progress, perFile) {
    const files = [];
    let before = 0, after = 0, fellBack = false;
    for (let i = 0; i < state.files.length; i++) {
      const f = state.files[i];
      progress(i / state.files.length, `Processing ${f.name}`);
      const r = await perFile(f);
      if (r.fallback) fellBack = true;
      before += f.size;
      after += r.blob.size;
      files.push(r);
      await QF.tick();
    }
    if (fellBack) toast("Your browser can't create that format, so PNG was used instead.", 'info');
    return { files, before, after };
  }

  const convertImage = fileTool({
    accept: IMG_ACCEPT, multiple: true, paste: true,
    dropTitle: 'Drop images to convert',
    actionLabel: 'Convert images',
    options: [
      { id: 'format', type: 'segmented', label: 'Convert to', value: 'jpg', choices: FORMAT_CHOICES },
      { id: 'quality', type: 'range', label: 'Quality', value: 90, min: 10, max: 100, format: (v) => v + '%', show: (v) => v.format !== 'png' },
      { id: 'bg', type: 'color', label: 'Background for transparent areas', value: '#ffffff', show: (v) => v.format === 'jpg', hint: 'JPG has no transparency, so transparent pixels are filled with this color.' }
    ],
    inspect: imageInspect,
    async process(state, vals, progress) {
      const type = QF.mimeForExt(vals.format);
      const { files, before, after } = await batchImages(state, progress, async (f) => {
        const r = await QF.processImage(f.file, { type, quality: vals.quality / 100, background: vals.bg });
        return { name: `${baseName(f.name)}.${r.ext}`, blob: r.blob, fallback: r.fallback, note: `${r.width} × ${r.height}` };
      });
      return { files, summary: sizeSummary(before, after), zipName: `converted-${vals.format}` };
    }
  });

  const resizeImage = fileTool({
    accept: IMG_ACCEPT, multiple: true, paste: true,
    dropTitle: 'Drop images to resize',
    actionLabel: 'Resize images',
    options: [
      { id: 'mode', type: 'segmented', label: 'Resize by', value: 'percent', choices: [
        { value: 'percent', label: 'Percentage' }, { value: 'size', label: 'Exact size' }, { value: 'fit', label: 'Max side' }] },
      { id: 'percent', type: 'range', label: 'Scale', value: 50, min: 5, max: 200, step: 5, format: (v) => v + '%', show: (v) => v.mode === 'percent' },
      { id: 'width', type: 'number', label: 'Width (px)', value: 1200, min: 1, show: (v) => v.mode === 'size' },
      { id: 'height', type: 'number', label: 'Height (px)', value: null, min: 1, placeholder: 'Auto', show: (v) => v.mode === 'size' },
      { id: 'keep', type: 'checkbox', value: true, text: 'Keep aspect ratio', subtext: 'Fits inside the size you enter', show: (v) => v.mode === 'size' },
      { id: 'max', type: 'number', label: 'Longest side (px)', value: 1920, min: 1, show: (v) => v.mode === 'fit', hint: 'Smaller images are left at their original size.' },
      { id: 'format', type: 'select', label: 'Output format', value: 'keep', choices: [{ value: 'keep', label: 'Same as original' }].concat(FORMAT_CHOICES) },
      { id: 'quality', type: 'range', label: 'Quality', value: 92, min: 10, max: 100, format: (v) => v + '%', show: (v) => v.format !== 'png' }
    ],
    inspect: imageInspect,
    validate(s) {
      const v = s.vals;
      if (v.mode === 'size' && !v.width && !v.height) return 'Enter a width, a height, or both.';
      if (v.mode === 'fit' && !(v.max > 0)) return 'Enter the maximum size for the longest side.';
      return null;
    },
    async process(state, vals, progress) {
      const { files, before, after } = await batchImages(state, progress, async (f) => {
        const { w, h } = targetSize(f.width, f.height, vals);
        const e = vals.format === 'keep' ? QF.ext(f.name) : vals.format;
        const type = QF.mimeForExt(e);
        const r = await QF.processImage(f.file, { type, quality: vals.quality / 100, width: w, height: h });
        return { name: `${baseName(f.name)}-${r.width}x${r.height}.${r.ext}`, blob: r.blob, fallback: r.fallback && vals.format !== 'keep', note: `${f.width} × ${f.height} → ${r.width} × ${r.height}` };
      });
      return { files, summary: sizeSummary(before, after), zipName: 'resized-images' };
    }
  });

  function targetSize(w, h, v) {
    if (v.mode === 'percent') return { w: Math.max(1, Math.round((w * v.percent) / 100)), h: Math.max(1, Math.round((h * v.percent) / 100)) };
    if (v.mode === 'fit') {
      const m = Math.max(w, h);
      if (m <= v.max) return { w, h };
      const s = v.max / m;
      return { w: Math.round(w * s), h: Math.round(h * s) };
    }
    const tw = v.width, th = v.height;
    if (v.keep) {
      if (tw && th) { const s = Math.min(tw / w, th / h); return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }; }
      if (tw) return { w: tw, h: Math.max(1, Math.round((h * tw) / w)) };
      return { w: Math.max(1, Math.round((w * th) / h)), h: th };
    }
    return { w: tw || w, h: th || h };
  }

  const compressImage = fileTool({
    accept: IMG_ACCEPT, multiple: true, paste: true,
    dropTitle: 'Drop images to compress',
    actionLabel: 'Compress images',
    options: [
      { id: 'quality', type: 'range', label: 'Quality', value: 72, min: 10, max: 95, format: (v) => (v >= 85 ? v + '% · high' : v >= 60 ? v + '% · balanced' : v + '% · small') },
      { id: 'max', type: 'select', label: 'Limit dimensions', value: '0', choices: [
        { value: '0', label: 'Keep original size' }, { value: '3840', label: 'Max 3840 px (4K)' }, { value: '2560', label: 'Max 2560 px' },
        { value: '1920', label: 'Max 1920 px (Full HD)' }, { value: '1280', label: 'Max 1280 px' }, { value: '800', label: 'Max 800 px' }] },
      { id: 'format', type: 'segmented', label: 'Output', value: 'auto', choices: [
        { value: 'auto', label: 'Smart', title: 'Keeps photos as JPG and transparent images as WebP' }, { value: 'jpg', label: 'JPG' }, { value: 'webp', label: 'WebP' }] },
      { type: 'note', html: 'If a compressed image would come out larger, the original is kept.' }
    ],
    inspect: imageInspect,
    async process(state, vals, progress) {
      const webpOk = await QF.canEncode('image/webp');
      const { files, before, after } = await batchImages(state, progress, async (f) => {
        const e = QF.ext(f.name);
        let type;
        if (vals.format === 'auto') type = e === 'webp' || e === 'png' || e === 'gif' ? (webpOk ? 'image/webp' : 'image/png') : 'image/jpeg';
        else type = QF.mimeForExt(vals.format);
        const max = Number(vals.max);
        const dims = max ? targetSize(f.width, f.height, { mode: 'fit', max }) : { w: f.width, h: f.height };
        const r = await QF.processImage(f.file, { type, quality: vals.quality / 100, width: dims.w, height: dims.h });
        const resized = dims.w !== f.width;
        if (r.blob.size >= f.size && !resized) {
          return { name: f.name, blob: f.file, note: '<span class="bad">Original kept (already small)</span>' };
        }
        return { name: `${baseName(f.name)}-min.${r.ext}`, blob: r.blob, fallback: r.fallback && vals.format !== 'auto', note: `<span class="good">−${Math.max(0, Math.round(savingsPct(f.size, r.blob.size)))}%</span>${resized ? ` · ${r.width} × ${r.height}` : ''}` };
      });
      return { files, summary: sizeSummary(before, after), savings: savingsPct(before, after), zipName: 'compressed-images' };
    }
  });

  /* ============================================================
     UTILITIES
     ============================================================ */
  const createZip = fileTool({
    accept: ['*'], multiple: true, folder: true,
    dropTitle: 'Drop files or folders to zip',
    dropHint: 'Any file type · folders keep their structure',
    actionLabel: 'Create ZIP',
    actionText: (s) => (s.files.length ? `Create ZIP (${pluralize(s.files.length, 'file')})` : 'Create ZIP'),
    options: [
      { id: 'name', type: 'text', label: 'Archive name', value: 'archive', placeholder: 'archive' },
      { id: 'level', type: 'segmented', label: 'Compression', value: '6', choices: [
        { value: '0', label: 'None', title: 'Fastest, no size reduction' }, { value: '6', label: 'Normal' }, { value: '9', label: 'Maximum', title: 'Smallest, slowest' }] },
      { type: 'note', html: 'Photos, videos and PDFs are usually already compressed, so they won\'t shrink much.' }
    ],
    async process(state, vals, progress) {
      const JSZip = await libs.jszip();
      const zip = new JSZip();
      const used = new Set();
      state.files.forEach((f) => zip.file(QF.ui.uniqueName(f.path || f.name, used), f.file, { date: new Date(f.file.lastModified || Date.now()) }));
      const level = Number(vals.level);
      const blob = await zip.generateAsync(
        { type: 'blob', compression: level ? 'DEFLATE' : 'STORE', compressionOptions: { level: level || 1 } },
        (meta) => progress(meta.percent / 100, meta.currentFile ? `Compressing ${meta.currentFile.split('/').pop()}` : 'Finishing…')
      );
      const before = sumSize(state.files);
      return { files: [{ name: withExt(vals.name || 'archive', 'zip'), blob }], summary: `${pluralize(state.files.length, 'file')} · ${sizeSummary(before, blob.size)}`, savings: level ? savingsPct(before, blob.size) : null };
    }
  });

  const TEXT_EXT = ['txt', 'md', 'json', 'csv', 'tsv', 'xml', 'html', 'htm', 'css', 'js', 'ts', 'log', 'ini', 'yml', 'yaml', 'svg', 'py', 'java', 'c', 'cpp', 'h', 'sh', 'bat', 'sql', 'rels', 'env', 'toml', 'gitignore'];
  const IMG_VIEW = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml', avif: 'image/avif' };
  const MIME_GUESS = Object.assign({ pdf: 'application/pdf', txt: 'text/plain', json: 'application/json', html: 'text/html', csv: 'text/csv' }, IMG_VIEW);

  const extractArchive = fileTool({
    accept: ZIP_ACCEPT, multiple: false,
    dropTitle: 'Drop a ZIP archive here',
    dropHint: 'ZIP, plus Office files, EPUB, JAR and other ZIP-based formats',
    actionLabel: 'Extract files',
    actionText: (s) => {
      const a = s.extra.archive;
      if (!a) return 'Extract files';
      const n = a.entries.filter((e) => e.selected).length;
      return n === a.entries.length ? `Extract all ${pluralize(n, 'file')}` : `Extract ${pluralize(n, 'file')}`;
    },
    async inspect(entry, state) {
      const JSZip = await libs.jszip();
      let zip;
      try { zip = await JSZip.loadAsync(entry.file); }
      catch (e) {
        if (/encrypt/i.test(e.message)) throw new Error('This archive is password-protected, which isn\'t supported yet.');
        throw new Error(`"${entry.name}" isn't a valid ZIP archive.`);
      }
      const entries = [];
      const dirs = new Set();
      zip.forEach((path, obj) => {
        if (obj.dir) { dirs.add(path); return; }
        if (/^__MACOSX\/|\/\.DS_Store$|^\.DS_Store$/.test(path)) return;
        const parts = path.split('/');
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/') + '/');
        entries.push({ path, obj, size: obj._data && obj._data.uncompressedSize, date: obj.date, selected: true });
      });
      entries.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
      state.extra.archive = { zip, entries, dirs: dirs.size, filter: '' };
      entry.info = pluralize(entries.length, 'file');
    },
    onFilesChanged(state) { if (!state.files.length) state.extra.archive = null; },
    renderContent: renderArchive,
    validate(s) {
      const a = s.extra.archive;
      if (!a) return 'Still reading the archive. One moment.';
      if (!a.entries.some((e) => e.selected)) return 'Select at least one file to extract.';
      return null;
    },
    async process(state, vals, progress) {
      const sel = state.extra.archive.entries.filter((e) => e.selected);
      const files = [];
      const used = new Set();
      for (let i = 0; i < sel.length; i++) {
        const e = sel[i];
        progress(i / sel.length, `Extracting ${e.path.split('/').pop()}`);
        const blob = await e.obj.async('blob');
        const typed = new Blob([blob], { type: MIME_GUESS[QF.ext(e.path)] || 'application/octet-stream' });
        files.push({ name: QF.ui.uniqueName(e.path.split('/').pop(), used), blob: typed, note: e.path.includes('/') ? escapeHtml(e.path.split('/').slice(0, -1).join('/')) : '' });
      }
      return { files, zipName: baseName(state.files[0].name) + '-selection', title: files.length === 1 ? 'File extracted' : `${files.length} files extracted` };
    }
  });

  function renderArchive(state, content, api) {
    const f = state.files[0];
    const a = state.extra.archive;
    if (!f) { content.innerHTML = ''; return; }
    if (!a) {
      content.innerHTML = `<div class="panel"><div class="panel-head">${QF.ui.fileBadge(f.name)}<div class="file-info"><div class="file-name">${escapeHtml(f.name)}</div><div class="file-meta"><span class="spinner" style="width:12px;height:12px"></span> Reading archive…</div></div></div></div>`;
      return;
    }
    const total = a.entries.reduce((s, e) => s + (e.size || 0), 0);
    const q = a.filter.toLowerCase();
    const visible = a.entries.filter((e) => !q || e.path.toLowerCase().includes(q));
    const LIMIT = 400;
    const shown = visible.slice(0, LIMIT);
    const allSel = visible.length > 0 && visible.every((e) => e.selected);
    const hadFocus = document.activeElement && document.activeElement.matches('[data-filter]');
    content.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          ${QF.ui.fileBadge(f.name)}
          <div class="file-info"><div class="file-name">${escapeHtml(f.name)}</div><div class="file-meta"><span>${formatBytes(f.size)}</span></div></div>
          <span class="spacer"></span>
          <button type="button" class="icon-btn danger" data-remove aria-label="Remove archive">${icon('x', 18)}</button>
        </div>
        <div class="archive-stats">
          <div class="stat"><b>${a.entries.length}</b><span>files</span></div>
          <div class="stat"><b>${a.dirs}</b><span>folders</span></div>
          <div class="stat"><b>${formatBytes(total)}</b><span>uncompressed</span></div>
        </div>
        <div class="search-field" style="max-width:none;margin-bottom:var(--space-3)">
          ${icon('search', 16)}
          <input type="search" class="input" data-filter placeholder="Filter files…" value="${escapeHtml(a.filter)}" style="height:40px;padding-left:40px" aria-label="Filter files">
        </div>
        <div class="archive-scroll">
          <table class="archive-table">
            <thead><tr><th style="width:28px"><input type="checkbox" data-all ${allSel ? 'checked' : ''} aria-label="Select all"></th><th>Name</th><th class="num">Size</th><th style="width:72px"></th></tr></thead>
            <tbody>${shown.map((e) => {
              const i = a.entries.indexOf(e);
              const parts = e.path.split('/');
              const name = parts.pop();
              const ex = QF.ext(name);
              const canView = IMG_VIEW[ex] || TEXT_EXT.includes(ex) || ex === 'pdf';
              return `<tr>
                <td><input type="checkbox" data-sel="${i}" ${e.selected ? 'checked' : ''} aria-label="Select ${escapeHtml(name)}"></td>
                <td class="path">${parts.length ? `<span class="dir">${escapeHtml(parts.join('/'))}/</span>` : ''}${escapeHtml(name)}</td>
                <td class="num">${e.size != null ? formatBytes(e.size) : '—'}</td>
                <td><div class="file-actions" style="justify-content:flex-end">
                  ${canView ? `<button type="button" class="icon-btn sm" data-view="${i}" aria-label="Preview ${escapeHtml(name)}">${icon('eye', 15)}</button>` : ''}
                  <button type="button" class="icon-btn sm" data-get="${i}" aria-label="Download ${escapeHtml(name)}">${icon('download', 15)}</button>
                </div></td></tr>`;
            }).join('')}</tbody>
          </table>
          ${!visible.length ? '<p class="field-hint" style="text-align:center;padding:var(--space-6)">No files match your filter.</p>' : ''}
          ${visible.length > LIMIT ? `<p class="field-hint" style="text-align:center;padding:var(--space-3)">Showing ${LIMIT} of ${visible.length}. Use the filter to narrow down.</p>` : ''}
        </div>
      </div>`;

    const filter = content.querySelector('[data-filter]');
    filter.addEventListener('input', QF.debounce(() => { a.filter = filter.value; renderArchive(state, content, api); }, 150));
    if (hadFocus) { filter.focus(); filter.setSelectionRange(filter.value.length, filter.value.length); }
    content.querySelector('[data-remove]').onclick = () => api.removeFiles(state.files.slice());
    content.querySelector('[data-all]').onchange = (ev) => { visible.forEach((e) => (e.selected = ev.target.checked)); api.render(); };
    content.onchange = (ev) => {
      const s = ev.target.closest('[data-sel]');
      if (s) { a.entries[Number(s.dataset.sel)].selected = s.checked; api.render(); }
    };
    content.onclick = async (ev) => {
      const g = ev.target.closest('[data-get]');
      const v = ev.target.closest('[data-view]');
      if (g) {
        const e = a.entries[Number(g.dataset.get)];
        QF.download(await e.obj.async('blob'), e.path.split('/').pop());
      } else if (v) {
        previewEntry(a.entries[Number(v.dataset.view)]);
      }
    };
  }

  async function previewEntry(e) {
    const name = e.path.split('/').pop();
    const ex = QF.ext(name);
    const body = document.createElement('div');
    let url = null;
    try {
      if (IMG_VIEW[ex]) {
        const blob = new Blob([await e.obj.async('blob')], { type: IMG_VIEW[ex] });
        url = URL.createObjectURL(blob);
        body.innerHTML = `<img src="${url}" alt="${escapeHtml(name)}">`;
      } else if (ex === 'pdf') {
        const blob = new Blob([await e.obj.async('blob')], { type: 'application/pdf' });
        url = URL.createObjectURL(blob);
        body.innerHTML = `<iframe src="${url}" title="${escapeHtml(name)}" style="width:100%;height:60vh;border:0;border-radius:8px"></iframe>`;
      } else {
        let text = await e.obj.async('string');
        const cut = text.length > 200000;
        if (cut) text = text.slice(0, 200000);
        body.innerHTML = `<pre></pre>${cut ? '<p class="field-hint">Preview truncated to the first 200 KB.</p>' : ''}`;
        body.querySelector('pre').textContent = text;
      }
    } catch (err) { body.textContent = "This file couldn't be previewed."; }
    openModal(e.path, body, { onClose: () => url && URL.revokeObjectURL(url) });
  }

  /* ---------- QR code generator (custom layout) ---------- */
  function qrGenerator(root, ctx) {
    const TYPES = {
      url: { label: 'Link', fields: [{ id: 'url', type: 'text', label: 'Website address', value: 'https://', placeholder: 'https://example.com' }],
        build: (v) => { const u = (v.url || '').trim(); return u === 'https://' || u === 'http://' ? '' : u; } },
      text: { label: 'Text', fields: [{ id: 'text', type: 'textarea', label: 'Text', value: '', placeholder: 'Any text, up to about 2,900 characters', rows: 4 }],
        build: (v) => v.text || '' },
      wifi: { label: 'Wi-Fi', fields: [
        { id: 'ssid', type: 'text', label: 'Network name (SSID)', value: '' },
        { id: 'pass', type: 'text', label: 'Password', value: '', show: (v) => v.enc !== 'nopass' },
        { id: 'enc', type: 'segmented', label: 'Security', value: 'WPA', choices: [{ value: 'WPA', label: 'WPA/WPA2/WPA3' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'None' }] },
        { id: 'hidden', type: 'checkbox', value: false, text: 'Hidden network' }],
        build: (v) => (v.ssid ? `WIFI:T:${v.enc};S:${wifiEsc(v.ssid)};${v.enc !== 'nopass' ? `P:${wifiEsc(v.pass || '')};` : ''}${v.hidden ? 'H:true;' : ''};` : '') },
      email: { label: 'Email', fields: [
        { id: 'to', type: 'text', label: 'Email address', value: '', placeholder: 'name@example.com' },
        { id: 'subject', type: 'text', label: 'Subject', value: '' },
        { id: 'body', type: 'textarea', label: 'Message', value: '', rows: 3 }],
        build: (v) => {
          if (!v.to) return '';
          const q = [];
          if (v.subject) q.push('subject=' + encodeURIComponent(v.subject));
          if (v.body) q.push('body=' + encodeURIComponent(v.body));
          return `mailto:${v.to.trim()}${q.length ? '?' + q.join('&') : ''}`;
        } },
      phone: { label: 'Phone', fields: [{ id: 'tel', type: 'text', label: 'Phone number', value: '', placeholder: '+1 555 123 4567' }],
        build: (v) => (v.tel ? 'tel:' + v.tel.replace(/[^\d+]/g, '') : '') },
      sms: { label: 'SMS', fields: [
        { id: 'smsTo', type: 'text', label: 'Phone number', value: '' },
        { id: 'smsBody', type: 'textarea', label: 'Message', value: '', rows: 3 }],
        build: (v) => (v.smsTo ? `SMSTO:${v.smsTo.replace(/[^\d+]/g, '')}:${v.smsBody || ''}` : '') },
      vcard: { label: 'Contact', fields: [
        { id: 'first', type: 'text', label: 'First name', value: '' },
        { id: 'last', type: 'text', label: 'Last name', value: '' },
        { id: 'org', type: 'text', label: 'Company', value: '' },
        { id: 'vtel', type: 'text', label: 'Phone', value: '' },
        { id: 'vmail', type: 'text', label: 'Email', value: '' },
        { id: 'vurl', type: 'text', label: 'Website', value: '' }],
        build: (v) => {
          if (!v.first && !v.last && !v.org) return '';
          const e = (s) => String(s || '').replace(/([,;\\])/g, '\\$1');
          return ['BEGIN:VCARD', 'VERSION:3.0', `N:${e(v.last)};${e(v.first)};;;`, `FN:${e([v.first, v.last].filter(Boolean).join(' ') || v.org)}`,
            v.org && `ORG:${e(v.org)}`, v.vtel && `TEL;TYPE=CELL:${v.vtel}`, v.vmail && `EMAIL:${v.vmail}`, v.vurl && `URL:${v.vurl}`, 'END:VCARD'].filter(Boolean).join('\n');
        } }
    };
    const DESIGN = [
      { id: 'fg', type: 'color', label: 'Foreground', value: '#111827' },
      { id: 'bg', type: 'color', label: 'Background', value: '#ffffff' },
      { id: 'style', type: 'segmented', label: 'Module style', value: 'square', choices: [{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Rounded' }, { value: 'dots', label: 'Dots' }] },
      { id: 'ecl', type: 'segmented', label: 'Error correction', value: 'M', choices: [{ value: 'L', label: 'Low' }, { value: 'M', label: 'Medium' }, { value: 'Q', label: 'High' }, { value: 'H', label: 'Max' }], hint: 'Higher levels survive scratches and smudges but make a denser code.' },
      { id: 'margin', type: 'range', label: 'Quiet zone', value: 4, min: 0, max: 10, format: (v) => v + ' modules' },
      { id: 'size', type: 'select', label: 'Download size', value: '1024', choices: [{ value: '512', label: '512 × 512 px' }, { value: '1024', label: '1024 × 1024 px' }, { value: '2048', label: '2048 × 2048 px' }] }
    ];
    const saved = QF.store.get('qr', {});
    const vals = { type: 'url' };
    Object.values(TYPES).forEach((t) => t.fields.forEach((f) => (vals[f.id] = f.value)));
    DESIGN.forEach((f) => (vals[f.id] = f.value));
    ['fg', 'bg', 'style', 'ecl', 'margin', 'size'].forEach((k) => { if (saved[k] != null) vals[k] = saved[k]; });

    root.innerHTML = `
      <div class="qr-layout">
        <div class="panel" style="padding:var(--space-5)">
          <div class="segmented qr-type-tabs" role="tablist" aria-label="QR content type">
            ${Object.keys(TYPES).map((k) => `<button type="button" role="tab" data-type="${k}">${TYPES[k].label}</button>`).join('')}
          </div>
          <div class="qr-fields"></div>
          <h3 class="ws-side-title" style="margin:var(--space-6) 0 var(--space-4)">Design</h3>
          <div class="qr-fields" data-design></div>
        </div>
        <div class="qr-preview-wrap">
          <div class="panel" style="padding:var(--space-5)">
            <div class="qr-stage"><canvas width="512" height="512" aria-label="QR code preview"></canvas></div>
            <div class="ws-error" role="alert"></div>
            <div class="btn-row" style="margin-bottom:var(--space-2)">
              <button type="button" class="btn btn-primary" data-png>${icon('download', 16)} PNG</button>
              <button type="button" class="btn btn-outline" data-svg>${icon('download', 16)} SVG</button>
            </div>
            <button type="button" class="btn btn-ghost btn-block" data-copy>${icon('copy', 16)} Copy image</button>
            <p class="qr-meta" data-meta></p>
          </div>
        </div>
      </div>`;
    const fieldsEl = root.querySelector('.qr-fields');
    const designEl = root.querySelector('[data-design]');
    const canvas = root.querySelector('canvas');
    const errEl = root.querySelector('.ws-error');
    const metaEl = root.querySelector('[data-meta]');
    const tabs = root.querySelectorAll('[data-type]');
    let current = null; // { qr, data }

    function paintTabs() { tabs.forEach((t) => { const on = t.dataset.type === vals.type; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); }); }
    function buildFields() { buildOptions(fieldsEl, TYPES[vals.type].fields, vals, () => update()); }
    tabs.forEach((t) => t.addEventListener('click', () => { vals.type = t.dataset.type; paintTabs(); buildFields(); update(); const first = fieldsEl.querySelector('input, textarea'); if (first) first.focus(); }));
    buildOptions(designEl, DESIGN, vals, () => {
      QF.store.set('qr', { fg: vals.fg, bg: vals.bg, style: vals.style, ecl: vals.ecl, margin: vals.margin, size: vals.size });
      update();
    });
    paintTabs();
    buildFields();

    let qrLib = null;
    const update = QF.debounce(async () => {
      try { qrLib = qrLib || (await libs.qrcode()); } catch (e) { errEl.innerHTML = icon('alert', 16) + `<span>${escapeHtml(e.message)}</span>`; return; }
      const data = TYPES[vals.type].build(vals);
      errEl.innerHTML = '';
      if (!data) {
        current = null;
        drawPlaceholder();
        metaEl.textContent = 'Fill in the details to generate your code.';
        setButtons(false);
        return;
      }
      try {
        const qr = qrLib(0, vals.ecl);
        qr.addData(data, 'Byte');
        qr.make();
        current = { qr, data };
        drawQR(canvas, qr, 512, vals);
        metaEl.textContent = `${qr.getModuleCount()} × ${qr.getModuleCount()} modules · ${new TextEncoder().encode(data).length} bytes`;
        setButtons(true);
      } catch (e) {
        current = null;
        drawPlaceholder();
        errEl.innerHTML = icon('alert', 16) + '<span>That\'s too much data for a QR code. Shorten the text or lower the error correction.</span>';
        setButtons(false);
      }
    }, 120);

    function setButtons(on) { root.querySelectorAll('[data-png],[data-svg],[data-copy]').forEach((b) => (b.disabled = !on)); }
    function drawPlaceholder() {
      const c = canvas.getContext('2d');
      canvas.width = canvas.height = 512;
      c.fillStyle = vals.bg;
      c.fillRect(0, 0, 512, 512);
      c.fillStyle = vals.fg;
      c.globalAlpha = 0.08;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x * 7 + y * 13) % 3 === 0) c.fillRect(64 + x * 24, 64 + y * 24, 20, 20);
      c.globalAlpha = 1;
    }

    root.querySelector('[data-png]').addEventListener('click', async () => {
      if (!current) return;
      const size = Number(vals.size);
      const c = document.createElement('canvas');
      drawQR(c, current.qr, size, vals);
      QF.download(await QF.canvasToBlob(c, 'image/png'), 'qr-code.png');
      QF.recordProcessed(1); QF.app && QF.app.markUsed('qr-generator');
    });
    root.querySelector('[data-svg]').addEventListener('click', () => {
      if (!current) return;
      QF.download(new Blob([qrSvg(current.qr, vals)], { type: 'image/svg+xml' }), 'qr-code.svg');
      QF.recordProcessed(1); QF.app && QF.app.markUsed('qr-generator');
    });
    root.querySelector('[data-copy]').addEventListener('click', async () => {
      if (!current) return;
      try {
        const c = document.createElement('canvas');
        drawQR(c, current.qr, Number(vals.size), vals);
        const blob = await QF.canvasToBlob(c, 'image/png');
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        toast('QR code copied to clipboard', 'success');
      } catch (e) { toast("Your browser doesn't allow copying images. Download it instead.", 'error'); }
    });

    drawPlaceholder();
    setButtons(false);
    update();
    return { destroy() {} };
  }

  function wifiEsc(s) { return String(s).replace(/([\\;,:"])/g, '\\$1'); }

  function isFinder(r, c, n) {
    return (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  }

  function drawQR(canvas, qr, size, v) {
    const n = qr.getModuleCount();
    const m = Number(v.margin);
    const cell = size / (n + m * 2);
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d');
    c.fillStyle = v.bg;
    c.fillRect(0, 0, size, size);
    c.fillStyle = v.fg;
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        if (!qr.isDark(r, col)) continue;
        const x = (col + m) * cell, y = (r + m) * cell;
        if (v.style === 'square' || isFinder(r, col, n)) {
          c.fillRect(Math.floor(x), Math.floor(y), Math.ceil(cell + 0.5), Math.ceil(cell + 0.5));
        } else if (v.style === 'dots') {
          c.beginPath(); c.arc(x + cell / 2, y + cell / 2, cell * 0.42, 0, Math.PI * 2); c.fill();
        } else {
          roundRect(c, x + cell * 0.06, y + cell * 0.06, cell * 0.88, cell * 0.88, cell * 0.3); c.fill();
        }
      }
    }
  }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function qrSvg(qr, v) {
    const n = qr.getModuleCount();
    const m = Number(v.margin);
    const total = n + m * 2;
    let shapes = '';
    for (let r = 0; r < n; r++) {
      for (let col = 0; col < n; col++) {
        if (!qr.isDark(r, col)) continue;
        const x = col + m, y = r + m;
        if (v.style === 'square' || isFinder(r, col, n)) shapes += `M${x} ${y}h1v1h-1z`;
        else if (v.style === 'dots') shapes += `M${x + 0.08} ${y + 0.5}a0.42 0.42 0 1 0 0.84 0a0.42 0.42 0 1 0 -0.84 0z`;
        else shapes += `M${x + 0.36} ${y + 0.06}h0.28a0.3 0.3 0 0 1 0.3 0.3v0.28a0.3 0.3 0 0 1 -0.3 0.3h-0.28a0.3 0.3 0 0 1 -0.3 -0.3v-0.28a0.3 0.3 0 0 1 0.3 -0.3z`;
      }
    }
    return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="1024" height="1024" shape-rendering="${v.style === 'square' ? 'crispEdges' : 'geometricPrecision'}"><rect width="100%" height="100%" fill="${v.bg}"/><path fill="${v.fg}" d="${shapes}"/></svg>`;
  }

  /* ============================================================
     REGISTRY
     ============================================================ */
  QF.categories = {
    pdf: { name: 'PDF tools', short: 'PDF', icon: 'file', desc: 'Merge, split, compress and edit PDFs.' },
    image: { name: 'Image tools', short: 'Images', icon: 'image', desc: 'Convert, resize and shrink images.' },
    util: { name: 'Utilities', short: 'Utilities', icon: 'grid', desc: 'QR codes and ZIP archives.' }
  };

  QF.tools = [
    { id: 'merge-pdf', name: 'Merge PDF', cat: 'pdf', icon: 'merge', popular: true, accept: ['pdf'], multi: true,
      desc: 'Combine multiple PDFs into one tidy document.', keywords: 'combine join append bind',
      steps: ['Add two or more PDF files.', 'Drag them into the order you want.', 'Click Merge and download your combined PDF.'], mount: mergePdf },
    { id: 'split-pdf', name: 'Split PDF', cat: 'pdf', icon: 'split', popular: true, accept: ['pdf'],
      desc: 'Extract pages or split a PDF into separate files.', keywords: 'extract separate pages cut divide',
      steps: ['Add a PDF.', 'Pick pages visually, type ranges, or split every N pages.', 'Download one PDF or a ZIP of several.'], mount: splitPdf },
    { id: 'compress-pdf', name: 'Compress PDF', cat: 'pdf', icon: 'compress', popular: true, accept: ['pdf'], multi: true,
      desc: 'Reduce PDF file size for email and uploads.', keywords: 'shrink reduce smaller optimize size',
      steps: ['Add one or more PDFs.', 'Choose a compression level.', 'Compare the before and after sizes, then download.'], mount: compressPdf },
    { id: 'organize-pdf', name: 'Organize PDF', cat: 'pdf', icon: 'layers', isNew: true, accept: ['pdf'],
      desc: 'Reorder, delete, duplicate and rotate pages.', keywords: 'reorder rearrange delete remove pages sort move duplicate',
      steps: ['Add a PDF to see every page.', 'Drag pages around, or delete, duplicate and rotate them.', 'Save your new PDF.'], mount: organizePdf },
    { id: 'rotate-pdf', name: 'Rotate PDF', cat: 'pdf', icon: 'rotate', accept: ['pdf'],
      desc: 'Turn pages the right way up, one or all at once.', keywords: 'turn orientation flip landscape portrait',
      steps: ['Add a PDF.', 'Click pages to rotate them, or rotate all at once.', 'Apply and download.'], mount: rotatePdf },
    { id: 'watermark-pdf', name: 'Watermark PDF', cat: 'pdf', icon: 'droplet', isNew: true, accept: ['pdf'], multi: true,
      desc: 'Stamp text like CONFIDENTIAL or DRAFT across pages.', keywords: 'stamp draft confidential text overlay brand',
      steps: ['Add one or more PDFs.', 'Type your text and adjust style with the live preview.', 'Download your watermarked PDFs.'], mount: watermarkPdf },
    { id: 'page-numbers', name: 'Add Page Numbers', cat: 'pdf', icon: 'hash', isNew: true, accept: ['pdf'], multi: true,
      desc: 'Number pages with your choice of style and position.', keywords: 'pagination number footer header bates',
      steps: ['Add one or more PDFs.', 'Pick a position and format, with a live preview.', 'Download the numbered PDFs.'], mount: pageNumbers },
    { id: 'images-to-pdf', name: 'Images to PDF', cat: 'pdf', icon: 'fileImage', popular: true, accept: IMG_ACCEPT, multi: true,
      desc: 'Turn photos and scans into a polished PDF.', keywords: 'jpg to pdf png to pdf convert photo scan picture',
      steps: ['Add images, or paste them from your clipboard.', 'Put them in order and choose a page size.', 'Create and download your PDF.'], mount: imagesToPdf },
    { id: 'pdf-to-images', name: 'PDF to Images', cat: 'pdf', icon: 'images', popular: true, accept: ['pdf'],
      desc: 'Export PDF pages as PNG, JPG or WebP.', keywords: 'pdf to jpg pdf to png export render convert picture',
      steps: ['Add a PDF.', 'Choose pages, format and resolution.', 'Download images one by one or as a ZIP.'], mount: pdfToImages },
    { id: 'convert-image', name: 'Convert Image', cat: 'image', icon: 'convert', popular: true, accept: IMG_ACCEPT, multi: true,
      desc: 'Switch between JPG, PNG and WebP in bulk.', keywords: 'png to jpg jpg to png webp to jpg heic format change',
      steps: ['Add images in any common format.', 'Choose JPG, PNG or WebP.', 'Download the converted images.'], mount: convertImage },
    { id: 'resize-image', name: 'Resize Image', cat: 'image', icon: 'resize', accept: IMG_ACCEPT, multi: true,
      desc: 'Change dimensions by percent, exact size or max side.', keywords: 'scale dimensions smaller bigger width height pixels',
      steps: ['Add images.', 'Choose how to resize: by percent, exact size or max side.', 'Download the resized images.'], mount: resizeImage },
    { id: 'compress-image', name: 'Compress Image', cat: 'image', icon: 'zap', isNew: true, accept: IMG_ACCEPT, multi: true,
      desc: 'Shrink image files without visible quality loss.', keywords: 'optimize reduce size smaller kb tinypng',
      steps: ['Add images.', 'Pick a quality level and an optional size limit.', 'See how much you saved and download.'], mount: compressImage },
    { id: 'qr-generator', name: 'QR Generator', cat: 'util', icon: 'qr', popular: true,
      desc: 'Create QR codes for links, Wi-Fi, contacts and more.', keywords: 'qr code barcode wifi vcard link generate',
      steps: ['Choose what the code should contain.', 'Fill in the details and style it.', 'Download as PNG or SVG, or copy it.'], mount: qrGenerator },
    { id: 'create-zip', name: 'Create ZIP', cat: 'util', icon: 'archive', popular: true, accept: ['*'], multi: true,
      desc: 'Bundle files and folders into a ZIP archive.', keywords: 'zip compress archive bundle folder pack',
      steps: ['Add files, or a whole folder.', 'Name the archive and choose a compression level.', 'Download your ZIP.'], mount: createZip },
    { id: 'extract-archive', name: 'Extract Archive', cat: 'util', icon: 'unarchive', popular: true, accept: ZIP_ACCEPT,
      desc: 'Browse, preview and extract files from a ZIP.', keywords: 'unzip open extract archive manager view',
      steps: ['Add a ZIP archive.', 'Browse, filter and preview what is inside.', 'Extract the files you need.'], mount: extractArchive }
  ];

  QF.toolById = (id) => QF.tools.find((t) => t.id === id);

  // Suggest tools for a set of dropped files (used by the home page)
  QF.suggestTools = function (files) {
    const exts = files.map((f) => QF.ext(f.name));
    const allPdf = exts.every((e) => e === 'pdf');
    const allImg = files.every((f) => IMG_ACCEPT.includes(QF.ext(f.name)) || /^image\//.test(f.type));
    const allZip = exts.every((e) => ZIP_ACCEPT.includes(e));
    const many = files.length > 1;
    let ids;
    if (allPdf) ids = many ? ['merge-pdf', 'compress-pdf', 'watermark-pdf', 'page-numbers', 'create-zip'] : ['compress-pdf', 'split-pdf', 'organize-pdf', 'pdf-to-images', 'rotate-pdf', 'watermark-pdf', 'page-numbers'];
    else if (allImg) ids = ['images-to-pdf', 'compress-image', 'convert-image', 'resize-image', 'create-zip'];
    else if (allZip && !many) ids = ['extract-archive', 'create-zip'];
    else ids = ['create-zip'];
    return ids.map(QF.toolById);
  };
})();
