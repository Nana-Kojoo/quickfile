/* ============================================================
   QuickFile — core utilities
   Everything runs in the browser. Heavy libraries are loaded on
   demand from a CDN the first time a tool needs them.
   ============================================================ */
(function () {
  'use strict';
  const QF = (window.QF = window.QF || {});

  /* ---------- Library loading ---------- */
  const CDN = {
    pdfLib: 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
    pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    pdfjsWorker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    jszip: 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    qrcode: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js'
  };

  const scriptCache = {};
  function loadScript(src) {
    if (!scriptCache[src]) {
      scriptCache[src] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = resolve;
        s.onerror = () => {
          delete scriptCache[src];
          s.remove();
          reject(new Error('A required component could not be loaded. Check your internet connection and try again.'));
        };
        document.head.appendChild(s);
      });
    }
    return scriptCache[src];
  }

  const libs = {
    async pdfLib() { await loadScript(CDN.pdfLib); return window.PDFLib; },
    async pdfjs() {
      await loadScript(CDN.pdfjs);
      const p = window.pdfjsLib;
      if (!p.GlobalWorkerOptions.workerSrc) p.GlobalWorkerOptions.workerSrc = CDN.pdfjsWorker;
      return p;
    },
    async jszip() { await loadScript(CDN.jszip); return window.JSZip; },
    async qrcode() {
      await loadScript(CDN.qrcode);
      const q = window.qrcode;
      // Encode as UTF-8 so non-Latin text, emoji, etc. scan correctly.
      q.stringToBytes = (s) => Array.from(new TextEncoder().encode(s));
      return q;
    }
  };

  /* ---------- General helpers ---------- */
  function formatBytes(bytes) {
    if (!isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    const units = ['KB', 'MB', 'GB'];
    let i = -1;
    do { bytes /= 1024; i++; } while (bytes >= 1024 && i < units.length - 1);
    return bytes.toFixed(bytes < 10 ? 2 : bytes < 100 ? 1 : 0) + ' ' + units[i];
  }

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC[c]); }

  function ext(name) {
    const i = String(name).lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  }
  function baseName(name) {
    const clean = String(name).split(/[\\/]/).pop();
    const i = clean.lastIndexOf('.');
    return i > 0 ? clean.slice(0, i) : clean;
  }
  function safeName(name) {
    return String(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').trim() || 'file';
  }
  function withExt(name, e) {
    const n = safeName(name);
    return n.toLowerCase().endsWith('.' + e) ? n : n + '.' + e;
  }

  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));
  const uid = () => Math.random().toString(36).slice(2, 10);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  function debounce(fn, ms) {
    let t;
    return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
  }
  function pluralize(n, word, plural) { return n + ' ' + (n === 1 ? word : plural || word + 's'); }

  /* ---------- Storage ---------- */
  const store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('qf:' + key);
        return v == null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('qf:' + key, JSON.stringify(value)); } catch (e) { /* storage full or blocked */ }
    }
  };

  /* ---------- Page ranges ---------- */
  // "1-3, 5, 8-" -> [{start:1,end:3},{start:5,end:5},{start:8,end:max}]
  function parseRanges(input, max) {
    const normalized = String(input || '').replace(/\s*-\s*/g, '-').trim();
    const parts = normalized.split(/[,;\s]+/).filter(Boolean);
    if (!parts.length) throw new Error('Enter at least one page or range, for example 1-3, 5.');
    return parts.map((p) => {
      let start, end;
      if (/^\d+$/.test(p)) {
        start = end = parseInt(p, 10);
      } else {
        const m = p.match(/^(\d*)-(\d*)$/);
        if (!m || (!m[1] && !m[2])) throw new Error(`"${p}" isn't a valid page range.`);
        start = m[1] ? parseInt(m[1], 10) : 1;
        end = m[2] ? parseInt(m[2], 10) : max;
      }
      if (start < 1 || end < 1) throw new Error('Page numbers start at 1.');
      if (start > max || end > max) throw new Error(`Page ${Math.max(start, end)} doesn't exist. This PDF has ${pluralize(max, 'page')}.`);
      if (start > end) throw new Error(`"${p}" is backwards. Use ${end}-${start} instead.`);
      return { start, end };
    });
  }

  /* ---------- Images ---------- */
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve({ img, url, width: img.naturalWidth, height: img.naturalHeight, revoke: () => URL.revokeObjectURL(url) });
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`"${file.name}" couldn't be read as an image.`)); };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be encoded. It may be too large.'))), type, quality);
    });
  }

  // Browsers cap canvas size (Safari ~16.7M pixels). Scale down to stay safe.
  const MAX_CANVAS_PIXELS = 16000000;
  const MAX_CANVAS_SIDE = 8192;
  function fitCanvas(w, h) {
    let scale = 1;
    if (w * h > MAX_CANVAS_PIXELS) scale = Math.sqrt(MAX_CANVAS_PIXELS / (w * h));
    if (w * scale > MAX_CANVAS_SIDE) scale = MAX_CANVAS_SIDE / w;
    if (h * scale > MAX_CANVAS_SIDE) scale = Math.min(scale, MAX_CANVAS_SIDE / h);
    return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
  }

  const encodeSupport = {};
  async function canEncode(type) {
    if (type in encodeSupport) return encodeSupport[type];
    const c = document.createElement('canvas');
    c.width = c.height = 2;
    try {
      const b = await canvasToBlob(c, type, 0.8);
      encodeSupport[type] = b.type === type;
    } catch (e) { encodeSupport[type] = false; }
    return encodeSupport[type];
  }

  const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  function mimeForExt(e) {
    return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[e] || 'image/png';
  }

  /**
   * Re-encode an image file.
   * opts: { type, quality, width, height, background }
   */
  async function processImage(file, opts) {
    const loaded = await loadImage(file);
    try {
      let w = opts.width || loaded.width;
      let h = opts.height || loaded.height;
      const fit = fitCanvas(w, h);
      w = fit.width; h = fit.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      let type = opts.type;
      if (type !== 'image/png' && !(await canEncode(type))) type = 'image/png';
      if (type === 'image/jpeg') {
        ctx.fillStyle = opts.background || '#ffffff';
        ctx.fillRect(0, 0, w, h);
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(loaded.img, 0, 0, w, h);
      const blob = await canvasToBlob(canvas, type, type === 'image/png' ? undefined : opts.quality);
      return { blob, width: w, height: h, type, ext: MIME_EXT[type] || 'png', fallback: type !== opts.type };
    } finally {
      loaded.revoke();
    }
  }

  /* ---------- PDF ---------- */
  async function openPdfJs(data) {
    const pdfjs = await libs.pdfjs();
    try {
      // pdf.js transfers the buffer it is given, so always hand it a copy.
      return await pdfjs.getDocument({ data: new Uint8Array(data).slice(), isEvalSupported: false }).promise;
    } catch (e) {
      if (e && e.name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password, then try again.');
      throw new Error("This file couldn't be opened as a PDF. It may be damaged.");
    }
  }

  async function renderPdfPage(page, scale) {
    const viewport = page.getViewport({ scale });
    const size = fitCanvas(viewport.width, viewport.height);
    const vp = size.scale < 1 ? page.getViewport({ scale: scale * size.scale }) : viewport;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return canvas;
  }

  async function loadPdfDoc(bytes, name) {
    const { PDFDocument } = await libs.pdfLib();
    const label = name ? `"${name}"` : 'This PDF';
    try {
      return await PDFDocument.load(bytes, { updateMetadata: false });
    } catch (e) {
      console.warn('[QuickFile] PDF load failed:', e);
      if (/encrypt/i.test(e && e.message)) throw new Error(`${label} is password-protected. Remove the password, then try again.`);
      throw new Error(`${label} couldn't be read. It may be damaged or not a real PDF.`);
    }
  }

  const pdfBlob = (bytes) => new Blob([bytes], { type: 'application/pdf' });
  const normDeg = (d) => ((Math.round(d / 90) * 90) % 360 + 360) % 360;

  function hexToRgb01(hex) {
    const m = String(hex).replace('#', '').match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    if (!m) return [0, 0, 0];
    return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255];
  }

  /* ---------- Icons ---------- */
  const ICONS = {
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>',
    merge: '<path d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>',
    split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><line x1="20" y1="4" x2="8.12" y2="15.88"/><line x1="14.47" y1="14.48" x2="20" y2="20"/><line x1="8.12" y1="8.12" x2="12" y2="12"/>',
    compress: '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
    rotate: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    rotateLeft: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    droplet: '<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/>',
    hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
    images: '<rect x="7" y="7" width="14" height="14" rx="2"/><path d="M3 17V5a2 2 0 0 1 2-2h12"/><polyline points="21 17 17 13 9 21"/>',
    fileImage: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><circle cx="10" cy="12.5" r="1.5"/><polyline points="20 18 15 13 7 21"/>',
    convert: '<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>',
    resize: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>',
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3z"/><path d="M20 14v.01M20 20h-3v-3M14 20v.01"/>',
    archive: '<polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/>',
    unarchive: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="10" x2="12" y2="17"/><polyline points="9 14 12 17 15 14"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    up: '<polyline points="18 15 12 9 6 15"/>',
    down: '<polyline points="6 9 12 15 18 9"/>',
    left: '<polyline points="15 18 9 12 15 6"/>',
    right: '<polyline points="9 18 15 12 9 6"/>',
    arrowRight: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
    grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    unlock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    shieldCheck: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/>',
    monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/>',
    cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>',
    info: '<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>',
    checkCircle: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
    refresh: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
    duplicate: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/><line x1="14.5" y1="11.5" x2="14.5" y2="17.5"/><line x1="11.5" y1="14.5" x2="17.5" y2="14.5"/>',
    sparkle: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78z"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    help: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
    command: '<path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z"/>',
    menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
    chevronRight: '<polyline points="9 18 15 12 9 6"/>'
  };

  function icon(name, size, extraClass) {
    const s = size || 20;
    return `<svg class="${extraClass || ''}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.file}</svg>`;
  }

  /* ---------- Toasts ---------- */
  function toast(message, type) {
    const kind = type || 'info';
    const host = document.getElementById('toasts');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    const ic = kind === 'success' ? 'checkCircle' : kind === 'error' ? 'alert' : 'info';
    el.innerHTML = icon(ic, 16) + '<span>' + escapeHtml(message) + '</span>';
    host.appendChild(el);
    while (host.children.length > 4) host.firstChild.remove();
    const remove = () => {
      el.classList.add('leaving');
      setTimeout(() => el.remove(), 250);
    };
    const timer = setTimeout(remove, kind === 'error' ? 6000 : 3500);
    el.addEventListener('click', () => { clearTimeout(timer); remove(); });
  }

  /* ---------- Stats ---------- */
  function recordProcessed(count) {
    store.set('processed', store.get('processed', 0) + (count || 1));
    document.dispatchEvent(new CustomEvent('qf:stats'));
  }

  Object.assign(QF, {
    CDN, libs, loadScript,
    formatBytes, escapeHtml, ext, baseName, safeName, withExt, download,
    tick, uid, clamp, debounce, pluralize,
    store, parseRanges,
    loadImage, canvasToBlob, fitCanvas, canEncode, processImage, mimeForExt, MIME_EXT,
    openPdfJs, renderPdfPage, loadPdfDoc, pdfBlob, normDeg, hexToRgb01,
    ICONS, icon, toast, recordProcessed,
    MAX_FILE_SIZE: 250 * 1024 * 1024
  });
})();
