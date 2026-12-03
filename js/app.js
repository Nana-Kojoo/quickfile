/* ============================================================
   QuickFile — app shell: routing, pages, palette, theme
   ============================================================ */
(function () {
  'use strict';
  const QF = window.QF;
  const { icon, escapeHtml, store, toast } = QF;

  const CONFIG = window.QF_CONFIG || {};
  const DEV = CONFIG.developer || { name: 'the developer', url: '' };
  const DONATE = CONFIG.donate || { links: [] };
  const SUPPORT_EMAIL = CONFIG.supportEmail || '';
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '');

  function devLink(cls) {
    const url = safeUrl(DEV.url);
    const name = escapeHtml(DEV.name || 'the developer');
    return url ? `<a class="${cls || ''}" href="${escapeHtml(url)}" target="_blank" rel="noopener">${name}</a>` : `<strong class="${cls || ''}">${name}</strong>`;
  }

  const viewHome = document.getElementById('view-home');
  const viewPage = document.getElementById('view-page');
  let currentTool = null; // mounted tool instance { addFiles, destroy, paste }
  let heroZone = null;

  /* ---------- Favorites & recents ---------- */
  const favs = () => store.get('favs', []);
  const isFav = (id) => favs().includes(id);
  function toggleFav(id) {
    const list = favs();
    const i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.unshift(id);
    store.set('favs', list);
    const t = QF.toolById(id);
    toast(i >= 0 ? `Removed ${t.name} from favorites` : `Added ${t.name} to favorites`, 'success');
    document.querySelectorAll(`[data-fav="${id}"]`).forEach(paintFav);
  }
  function paintFav(btn) {
    const on = isFav(btn.dataset.fav);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', (on ? 'Remove from' : 'Add to') + ' favorites');
  }
  function markUsed(id) {
    const list = store.get('recent', []).filter((x) => x !== id);
    list.unshift(id);
    store.set('recent', list.slice(0, 6));
  }
  QF.app = { markUsed };

  /* ---------- Templates ---------- */
  function toolCard(t) {
    return `<div class="tool-card cat-${t.cat}">
      <a class="tool-card-link" href="#/tools/${t.id}" aria-label="${escapeHtml(t.name)}: ${escapeHtml(t.desc)}"></a>
      <div class="tool-icon">${icon(t.icon, 20)}</div>
      <div class="tool-content">
        <h3>${escapeHtml(t.name)}${t.isNew ? '<span class="tag-new">New</span>' : ''}</h3>
        <p>${escapeHtml(t.desc)}</p>
      </div>
      <button type="button" class="icon-btn fav-btn" data-fav="${t.id}">${icon('star', 16)}</button>
    </div>`;
  }

  function observeReveal(root) {
    const els = root.querySelectorAll('.reveal:not(.visible)');
    if (!('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('visible')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('visible'); io.unobserve(en.target); } });
    }, { threshold: 0.06, rootMargin: '0px 0px -40px 0px' });
    els.forEach((el) => io.observe(el));
  }

  /* ---------- Home ---------- */
  function initHome() {
    document.querySelectorAll('[data-tool-count]').forEach((el) => (el.textContent = QF.tools.length));

    const popular = QF.tools.filter((t) => t.popular).slice(0, 8);
    document.getElementById('popularGrid').innerHTML = popular.map(toolCard).join('');

    document.getElementById('toolkitCats').innerHTML = Object.keys(QF.categories).map((k) => {
      const c = QF.categories[k];
      const list = QF.tools.filter((t) => t.cat === k);
      return `<div class="toolkit-cat cat-${k}">
        <div class="toolkit-cat-head"><span class="tool-icon-sm">${icon(c.icon, 16)}</span><h3>${c.name}</h3><span>${QF.pluralize(list.length, 'tool')}</span></div>
        <div class="toolkit-list">${list.map((t) => `<a class="toolkit-item" href="#/tools/${t.id}">${icon(t.icon, 16)}${escapeHtml(t.name)}<span class="arrow">${icon('arrowRight', 14)}</span></a>`).join('')}</div>
      </div>`;
    }).join('');

    // Smart hero dropzone
    const host = document.getElementById('heroDrop');
    heroZone = QF.ui.createDropzone({
      accept: ['*'], multiple: true,
      title: 'Drop files here, or browse',
      hint: "We'll suggest the right tool",
      onFiles: showSuggestions
    });
    const meta = document.createElement('div');
    meta.className = 'upload-meta';
    meta.innerHTML = '<span>PDF</span><span class="dot"></span><span>JPG · PNG · WebP</span><span class="dot"></span><span>ZIP</span><span class="dot"></span><span>Stays on your device</span>';
    heroZone.appendChild(meta);
    host.appendChild(heroZone);

    document.querySelectorAll('[data-fav]').forEach(paintFav);
    observeReveal(viewHome);
  }

  function showSuggestions(files) {
    const host = document.getElementById('heroDrop');
    const tools = QF.suggestTools(files);
    const total = files.reduce((s, f) => s + f.size, 0);
    const panel = document.createElement('div');
    panel.className = 'suggest-panel';
    panel.innerHTML = `
      <div class="suggest-head">
        ${files.length === 1 ? QF.ui.fileBadge(files[0].name) : `<div class="file-badge">${files.length}</div>`}
        <div class="suggest-head-text">
          <strong>${files.length === 1 ? escapeHtml(files[0].name) : `${files.length} files selected`}</strong>
          <span>${QF.formatBytes(total)}</span>
        </div>
        <button type="button" class="icon-btn" data-cancel aria-label="Choose different files">${icon('x', 18)}</button>
      </div>
      <div class="suggest-title">What would you like to do?</div>
      <div class="suggest-list">
        ${tools.map((t, i) => `<button type="button" class="suggest-item cat-${t.cat} ${i === 0 ? 'best' : ''}" data-go="${t.id}">
          <span class="tool-icon-sm">${icon(t.icon, 15)}</span>${escapeHtml(t.name)}${i === 0 ? `<span style="margin-left:auto;display:flex">${icon('arrowRight', 16)}</span>` : ''}
        </button>`).join('')}
      </div>`;
    heroZone.hidden = true;
    host.querySelector('.suggest-panel') && host.querySelector('.suggest-panel').remove();
    host.appendChild(panel);
    panel.querySelector('.best').focus();
    panel.addEventListener('click', (e) => {
      if (e.target.closest('[data-cancel]')) { panel.remove(); heroZone.hidden = false; heroZone.focus(); return; }
      const go = e.target.closest('[data-go]');
      if (go) {
        QF.pending = files;
        location.hash = '#/tools/' + go.dataset.go;
        setTimeout(() => { panel.remove(); heroZone.hidden = false; }, 50);
      }
    });
  }

  /* ---------- Tools directory ---------- */
  function renderToolsPage(params) {
    const filter = { q: params.q || '', cat: params.cat || 'all' };
    viewPage.innerHTML = `
      <section class="page-hero">
        <div class="container">
          <nav class="breadcrumb" aria-label="Breadcrumb"><a href="#/">Home</a>${icon('chevronRight', 14)}<span>Tools</span></nav>
          <h1 tabindex="-1">All tools</h1>
          <p>${QF.tools.length} fast, private tools for PDFs, images and archives. Everything runs right here in your browser.</p>
        </div>
      </section>
      <section class="section" style="padding-top:var(--space-8)">
        <div class="container">
          <div class="tools-toolbar">
            <div class="search-field">
              ${icon('search', 18)}
              <input type="search" id="toolSearch" placeholder="Search tools, e.g. &quot;jpg to pdf&quot;" value="${escapeHtml(filter.q)}" aria-label="Search tools" autocomplete="off">
            </div>
            <div class="chips" role="group" aria-label="Filter by category" id="catChips"></div>
          </div>
          <div id="toolsResults"></div>
        </div>
      </section>`;
    const input = document.getElementById('toolSearch');
    const chips = document.getElementById('catChips');
    const results = document.getElementById('toolsResults');

    function paintChips() {
      const counts = { all: QF.tools.length, fav: favs().length };
      Object.keys(QF.categories).forEach((k) => (counts[k] = QF.tools.filter((t) => t.cat === k).length));
      const list = [['all', 'All']].concat(Object.keys(QF.categories).map((k) => [k, QF.categories[k].short]), [['fav', 'Favorites']]);
      chips.innerHTML = list.map(([k, label]) => `<button type="button" class="chip ${filter.cat === k ? 'active' : ''}" data-cat="${k}" aria-pressed="${filter.cat === k}">${k === 'fav' ? icon('star', 13) : ''}${label} <span class="count">${counts[k]}</span></button>`).join('');
    }

    function paint() {
      const q = filter.q.trim().toLowerCase();
      let list = QF.tools.filter((t) => filter.cat === 'all' || (filter.cat === 'fav' ? isFav(t.id) : t.cat === filter.cat));
      if (q) list = list.map((t) => ({ t, s: scoreTool(t, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.t);
      let html = '';
      if (!q && filter.cat === 'all') {
        const recent = store.get('recent', []).map(QF.toolById).filter(Boolean);
        const fl = favs().map(QF.toolById).filter(Boolean);
        if (fl.length) html += `<h2 class="tools-section-title">${icon('star', 14)} Favorites</h2><div class="tools-grid">${fl.map(toolCard).join('')}</div>`;
        if (recent.length) html += `<h2 class="tools-section-title">${icon('clock', 14)} Recently used</h2><div class="tools-grid">${recent.slice(0, 4).map(toolCard).join('')}</div>`;
        Object.keys(QF.categories).forEach((k) => {
          html += `<h2 class="tools-section-title">${QF.categories[k].name}</h2><div class="tools-grid">${QF.tools.filter((t) => t.cat === k).map(toolCard).join('')}</div>`;
        });
      } else if (list.length) {
        html = `<div class="tools-grid">${list.map(toolCard).join('')}</div>`;
      } else {
        html = `<div class="empty-state">${icon(filter.cat === 'fav' && !q ? 'star' : 'search', 40)}
          <h3>${filter.cat === 'fav' && !q ? 'No favorites yet' : 'No tools found'}</h3>
          <p>${filter.cat === 'fav' && !q ? 'Tap the star on any tool to pin it here.' : 'Try a different search, like "merge" or "png".'}</p></div>`;
      }
      results.innerHTML = html;
      results.querySelectorAll('[data-fav]').forEach(paintFav);
      paintChips();
    }

    input.addEventListener('input', QF.debounce(() => {
      filter.q = input.value;
      history.replaceState(null, '', '#/tools' + (filter.q ? '?q=' + encodeURIComponent(filter.q) : ''));
      paint();
    }, 80));
    chips.addEventListener('click', (e) => { const c = e.target.closest('[data-cat]'); if (c) { filter.cat = c.dataset.cat; paint(); } });
    results.addEventListener('click', (e) => {
      if (e.target.closest('[data-fav]') && filter.cat === 'fav') setTimeout(paint, 0);
    });
    paint();
    return 'All tools';
  }

  function scoreTool(t, q) {
    const name = t.name.toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    let s = 0;
    if (name === q) s += 100;
    if (name.startsWith(q)) s += 50;
    if (name.includes(q)) s += 30;
    const hay = `${name} ${t.keywords} ${t.desc.toLowerCase()} ${QF.categories[t.cat].name.toLowerCase()}`;
    if (words.every((w) => hay.includes(w))) s += 10 + words.length;
    else return name.includes(q) ? s : 0;
    return s;
  }

  /* ---------- Tool page ---------- */
  function renderToolPage(id) {
    const t = QF.toolById(id);
    if (!t) return renderNotFound();
    const related = QF.tools.filter((x) => x.cat === t.cat && x.id !== t.id).slice(0, 6);
    viewPage.innerHTML = `
      <section class="tool-hero cat-${t.cat}">
        <div class="container">
          <nav class="breadcrumb" aria-label="Breadcrumb"><a href="#/">Home</a>${icon('chevronRight', 14)}<a href="#/tools">Tools</a>${icon('chevronRight', 14)}<a href="#/tools?cat=${t.cat}">${QF.categories[t.cat].short}</a>${icon('chevronRight', 14)}<span>${escapeHtml(t.name)}</span></nav>
          <div class="tool-hero-row">
            <div class="tool-icon">${icon(t.icon, 26)}</div>
            <div style="flex:1;min-width:0">
              <h1 tabindex="-1">${escapeHtml(t.name)}</h1>
              <p>${escapeHtml(t.desc)}</p>
              <div class="badges">
                <span class="badge green">${icon('lock', 12)} Runs in your browser</span>
                <span class="badge">${icon('user', 12)} No sign-up</span>
                ${t.multi ? `<span class="badge">${icon('layers', 12)} Batch processing</span>` : ''}
              </div>
            </div>
            <div class="tool-hero-actions">
              <button type="button" class="icon-btn fav-btn fav-static" data-fav="${t.id}">${icon('star', 20)}</button>
            </div>
          </div>
        </div>
      </section>
      <div class="container">
        <div id="toolRoot"></div>
        <div class="tool-extra">
          <div class="panel" style="padding:var(--space-5)">
            <div class="panel-head"><h3>How to use ${escapeHtml(t.name)}</h3></div>
            <ol class="howto">${t.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ol>
          </div>
          <div class="panel" style="padding:var(--space-5)">
            <div class="panel-head"><h3>Related tools</h3><span class="spacer"></span><a class="link-arrow" style="padding:0" href="#/tools">All tools ${icon('arrowRight', 14)}</a></div>
            <div class="related-list">${related.map((r) => `<a href="#/tools/${r.id}" class="cat-${r.cat}"><span class="tool-icon-sm">${icon(r.icon, 15)}</span>${escapeHtml(r.name)}</a>`).join('')}</div>
          </div>
        </div>
      </div>`;
    viewPage.querySelectorAll('[data-fav]').forEach(paintFav);
    const files = QF.pending;
    QF.pending = null;
    try {
      currentTool = t.mount(document.getElementById('toolRoot'), { tool: t, files: files || [] });
    } catch (e) {
      console.error(e);
      document.getElementById('toolRoot').innerHTML = `<div class="ws-error">${icon('alert', 16)}<span>This tool failed to start: ${escapeHtml(e.message)}</span></div>`;
    }
    return t.name;
  }

  /* ---------- Content pages ---------- */
  function pageShell(title, lead, body, crumb) {
    viewPage.innerHTML = `
      <section class="page-hero">
        <div class="container">
          <nav class="breadcrumb" aria-label="Breadcrumb"><a href="#/">Home</a>${icon('chevronRight', 14)}<span>${escapeHtml(crumb || title)}</span></nav>
          <h1 tabindex="-1">${escapeHtml(title)}</h1>
          ${lead ? `<p>${lead}</p>` : ''}
        </div>
      </section>
      <div class="container"><div class="prose">${body}</div></div>`;
    return title;
  }

  const PAGES = {
    privacy: () => pageShell('Privacy', 'The short version: your files never leave your device.', `
      <div class="callout"><p><strong>QuickFile processes every file locally in your browser.</strong> Files are never uploaded to a server, so we can't see, store or share them.</p></div>
      <h2>How processing works</h2>
      <p>When you add a file to a tool, your browser reads it into memory on your own device. All the work (merging, compressing, converting, zipping) happens right there in JavaScript. When you close or leave the tab, it's gone.</p>
      <p>The first time you use certain tools, your browser downloads open-source processing libraries (pdf-lib, PDF.js, JSZip and qrcode-generator) from public CDNs. Only the library code is downloaded. Your files are never sent anywhere.</p>
      <h2>What we store</h2>
      <p>A few preferences are saved in your browser's local storage so the site remembers you:</p>
      <ul>
        <li>Your theme (light or dark)</li>
        <li>Favorite and recently used tools</li>
        <li>QR code style settings</li>
        <li>A count of files processed on this device</li>
      </ul>
      <p>This data never leaves your browser. You can clear it at any time:</p>
      <p><button type="button" class="btn btn-outline" data-clear-data>${icon('trash', 16)} Clear my QuickFile data</button></p>
      <h2>Accounts and tracking</h2>
      <p>There are no accounts, no sign-ups and no advertising trackers. Your documents are never used to train anything.</p>`),
    terms: () => pageShell('Terms of use', 'Plain-language terms for using QuickFile.', `
      <h2>Using QuickFile</h2>
      <p>QuickFile is provided free of charge, as is. You're welcome to use the tools for personal and commercial work.</p>
      <h2>Your content</h2>
      <p>You keep all rights to your files. Because processing happens on your device, you are responsible for the files you work with and for keeping backups of anything important.</p>
      <h2>No warranty</h2>
      <p>We work hard to make the tools reliable, but we can't guarantee results for every file. Always check important output before you rely on it. QuickFile isn't liable for data loss or damage resulting from use of the tools.</p>
      <h2>Fair use</h2>
      <p>Please don't use QuickFile to process content you don't have the right to use, or to bypass protections on documents you don't own.</p>`),
    about: () => pageShell('About QuickFile', 'Simple tools. Thoughtfully made.', `
      <p>QuickFile started with a simple frustration: everyday file tasks like merging two PDFs or shrinking a photo shouldn't need an account, a subscription, or uploading private documents to a stranger's server.</p>
      <h2>What we believe</h2>
      <ul>
        <li><strong>Private by design.</strong> Your files stay on your device. Always.</li>
        <li><strong>Fast and focused.</strong> Each tool does one job well, without clutter.</li>
        <li><strong>Free and open.</strong> No sign-ups, no watermarks on your output, no paywalls.</li>
      </ul>
      <h2>What's inside</h2>
      <p>QuickFile has ${QF.tools.length} tools across PDFs, images and archives, built on excellent open-source libraries: <a href="https://pdf-lib.js.org" target="_blank" rel="noopener">pdf-lib</a>, <a href="https://mozilla.github.io/pdf.js/" target="_blank" rel="noopener">PDF.js</a>, <a href="https://stuk.github.io/jszip/" target="_blank" rel="noopener">JSZip</a> and <a href="https://github.com/kazuhikoarase/qrcode-generator" target="_blank" rel="noopener">qrcode-generator</a>.</p>
      <h2>Who makes it</h2>
      ${creditCard()}
      <p><a class="btn btn-primary" href="#/tools" style="text-decoration:none;color:var(--color-on-accent)">Explore the tools ${icon('arrowRight', 16)}</a></p>`),
    help: () => pageShell('Help & support', 'Answers to common questions, shortcuts and troubleshooting.', `
      <h2>Keyboard shortcuts</h2>
      <table class="shortcut-table">
        <tr><td>Search tools from anywhere</td><td><kbd>Ctrl</kbd> + <kbd>K</kbd> or <kbd>/</kbd></td></tr>
        <tr><td>Move through search results</td><td><kbd>↑</kbd> <kbd>↓</kbd> then <kbd>Enter</kbd></td></tr>
        <tr><td>Paste images into an image tool</td><td><kbd>Ctrl</kbd> + <kbd>V</kbd></td></tr>
        <tr><td>Select a range of PDF pages</td><td><kbd>Shift</kbd> + click</td></tr>
        <tr><td>Close dialogs and menus</td><td><kbd>Esc</kbd></td></tr>
      </table>
      <h2>Tips</h2>
      <ul>
        <li>You can drop files <strong>anywhere on a tool page</strong>, not just on the drop area.</li>
        <li>Star your favorite tools to pin them at the top of the tools page.</li>
        <li>Drop files on the home page and QuickFile will suggest the right tool.</li>
      </ul>
      <h2>Troubleshooting</h2>
      <p><strong>"A required component could not be loaded."</strong> Some tools download a processing library the first time you use them. Check your internet connection or ad blocker, then try again. After that, it's cached.</p>
      <p><strong>"This PDF is password-protected."</strong> Encrypted PDFs need to be unlocked in a PDF reader first.</p>
      <p><strong>Large files are slow.</strong> Everything runs on your device, so very large files depend on your computer's memory. For huge PDFs, try splitting them first.</p>
      <p><strong>Compressed PDF is not smaller.</strong> Text-based PDFs are often already efficient. Try the Balanced or Strong level, which work best on scanned documents.</p>
      <h2 id="contact">Contact</h2>
      ${SUPPORT_EMAIL
        ? `<p>Questions, bugs or ideas? Email <a href="mailto:${escapeHtml(SUPPORT_EMAIL)}">${escapeHtml(SUPPORT_EMAIL)}</a>. Including your browser details helps us fix problems faster.</p>`
        : `<p>Found a bug or have an idea for a new tool? We'd love to hear it. Including your browser details helps us fix problems faster.</p>`}
      <p><button type="button" class="btn btn-outline" data-copy-diag>${icon('copy', 16)} Copy browser details</button></p>`, 'Help')
  };

  function creditCard() {
    const initials = String(DEV.name || 'Q').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    return `<div class="credit-card">
      <div class="credit-avatar" aria-hidden="true">${escapeHtml(initials)}</div>
      <div>
        <div class="credit-name">Built by ${devLink()}</div>
        ${DEV.tagline ? `<p>${escapeHtml(DEV.tagline)}</p>` : ''}
        <a class="link-arrow" style="padding:0;text-decoration:none" href="#/donate">${icon('heart', 14)} Support the developer</a>
      </div>
    </div>`;
  }

  function renderDonatePage() {
    const links = (DONATE.links || []).filter((l) => l && l.label);
    const cur = escapeHtml(DONATE.currency || '$');
    const amounts = (DONATE.amounts || []).filter((n) => n > 0);
    const needsAmount = links.some((l) => /\{amount\}/.test(l.url || ''));
    const title = pageShell(DONATE.title || 'Support QuickFile', escapeHtml(DONATE.message || ''), `
      <div class="donate-card">
        <div class="donate-heart">${icon('heart', 28)}</div>
        ${needsAmount ? `
          <div class="field-label" style="justify-content:center;margin-bottom:var(--space-3)">Choose an amount</div>
          <div class="donate-amounts" role="radiogroup" aria-label="Donation amount">
            ${amounts.map((a, i) => `<button type="button" class="donate-amount ${i === 1 || amounts.length === 1 ? 'active' : ''}" data-amount="${a}" role="radio">${cur}${a}</button>`).join('')}
            <label class="donate-custom"><span>${cur}</span><input type="number" min="1" max="10000" step="1" inputmode="decimal" placeholder="Other" aria-label="Custom amount" data-custom-amount></label>
          </div>` : ''}
        <div class="donate-links">
          ${links.length ? links.map((l, i) => {
            const ok = safeUrl((l.url || '').replace('{amount}', '1'));
            return ok
              ? `<a class="btn ${i === 0 ? 'btn-primary' : 'btn-outline'} btn-lg" href="${escapeHtml(l.url)}" data-donate-link="${i}" target="_blank" rel="noopener">${icon('heart', 16)} ${escapeHtml(l.label)}${l.note ? `<small>${escapeHtml(l.note)}</small>` : ''}</a>`
              : `<span class="btn btn-outline btn-lg" aria-disabled="true" style="opacity:.6;cursor:default">${icon('clock', 16)} ${escapeHtml(l.label)} <small>coming soon</small></span>`;
          }).join('') : '<p class="field-hint">Donation options are coming soon.</p>'}
        </div>
        <p class="donate-fine">${icon('lock', 12)} Payments are handled by the payment provider. QuickFile never sees your card details.</p>
      </div>

      <h2>Other ways to help</h2>
      <div class="help-grid">
        <button type="button" class="help-tile" data-share>${icon('external', 18)}<strong>Share QuickFile</strong><span>Tell a friend or colleague who wrestles with PDFs.</span></button>
        <a class="help-tile" href="#/help">${icon('help', 18)}<strong>Report a bug</strong><span>Found something broken? Let us know.</span></a>
        <a class="help-tile" href="#/tools">${icon('star', 18)}<strong>Use it often</strong><span>Star your favorite tools and come back anytime.</span></a>
      </div>

      <h2>Thank you</h2>
      ${creditCard()}`, 'Support');

    // Wire up amount selection
    const page = viewPage;
    let amount = amounts.length ? amounts[Math.min(1, amounts.length - 1)] : 5;
    const custom = page.querySelector('[data-custom-amount]');
    function applyAmount() {
      page.querySelectorAll('[data-donate-link]').forEach((a) => {
        const l = links[Number(a.dataset.donateLink)];
        if (/\{amount\}/.test(l.url)) a.href = l.url.replace('{amount}', encodeURIComponent(String(amount)));
      });
    }
    page.querySelectorAll('[data-amount]').forEach((b) => b.addEventListener('click', () => {
      amount = Number(b.dataset.amount);
      if (custom) custom.value = '';
      page.querySelectorAll('[data-amount]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-checked', String(x === b)); });
      applyAmount();
    }));
    if (custom) custom.addEventListener('input', () => {
      const v = Math.round(Number(custom.value) * 100) / 100;
      if (v >= 1 && v <= 10000) {
        amount = v;
        page.querySelectorAll('[data-amount]').forEach((x) => { x.classList.remove('active'); x.setAttribute('aria-checked', 'false'); });
        applyAmount();
      }
    });
    applyAmount();
    page.querySelectorAll('[data-donate-link]').forEach((a) => a.addEventListener('click', () => {
      store.set('donateClicked', Date.now());
      setTimeout(() => toast('Thank you for supporting QuickFile! ♥', 'success'), 400);
    }));
    const share = page.querySelector('[data-share]');
    share.addEventListener('click', async () => {
      const url = location.href.split('#')[0];
      const data = { title: 'QuickFile', text: 'Free, private file tools that run in your browser.', url };
      try {
        if (navigator.share) await navigator.share(data);
        else { await navigator.clipboard.writeText(url); toast('Link copied. Thanks for sharing!', 'success'); }
      } catch (e) { /* user cancelled */ }
    });
    return title;
  }

  function renderNotFound() {
    viewPage.innerHTML = `<div class="container"><div class="not-found">
      <div class="big">404</div>
      <h1 tabindex="-1" style="font-size:var(--text-2xl);margin-bottom:var(--space-2)">This page doesn't exist</h1>
      <p style="color:var(--color-text-secondary);margin-bottom:var(--space-6)">It may have moved. Try searching for the tool you need.</p>
      <div class="btn-row" style="justify-content:center;max-width:360px;margin:0 auto">
        <a class="btn btn-primary" href="#/tools">Browse tools</a>
        <button type="button" class="btn btn-outline" data-open-palette>${icon('search', 16)} Search</button>
      </div></div></div>`;
    return 'Page not found';
  }

  /* ---------- Router ---------- */
  function parseHash() {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, query] = raw.split('?');
    const params = {};
    if (query) query.split('&').forEach((kv) => { const [k, v] = kv.split('='); params[decodeURIComponent(k)] = decodeURIComponent((v || '').replace(/\+/g, ' ')); });
    return { parts: path.split('/').filter(Boolean), params };
  }

  let lastRoute = null;
  function route() {
    // Plain in-page anchors (#popular) are handled by the click handler.
    if (location.hash && !location.hash.startsWith('#/')) {
      const target = document.getElementById(location.hash.slice(1));
      if (target && viewHome.contains(target)) { showHome(); requestAnimationFrame(() => target.scrollIntoView()); }
      return;
    }
    const { parts, params } = parseHash();
    const key = location.hash;
    if (key === lastRoute) {
      // Same tool re-requested with new files (e.g. from the home page): add them.
      if (QF.pending && currentTool) { currentTool.addFiles(QF.pending); QF.pending = null; }
      return;
    }
    lastRoute = key;

    if (currentTool) { try { currentTool.destroy(); } catch (e) { /* ignore */ } currentTool = null; }
    closeMobileMenu();

    let title;
    if (!parts.length) {
      showHome();
      title = null;
    } else {
      viewHome.hidden = true;
      viewPage.hidden = false;
      if (parts[0] === 'tools' && parts[1]) title = renderToolPage(parts[1]);
      else if (parts[0] === 'tools') title = renderToolsPage(params);
      else if (parts[0] === 'contact') { title = PAGES.help(); setTimeout(() => { const c = document.getElementById('contact'); c && c.scrollIntoView(); }, 30); }
      else if (parts[0] === 'donate' || parts[0] === 'support') title = renderDonatePage();
      else if (PAGES[parts[0]]) title = PAGES[parts[0]]();
      else title = renderNotFound();
      window.scrollTo(0, 0);
      const h1 = viewPage.querySelector('h1');
      if (h1) h1.focus({ preventScroll: true });
    }
    document.title = title ? `${title} — QuickFile` : 'QuickFile — Simple tools. Thoughtfully made.';
    paintNav(parts[0] || '');
  }

  function showHome() {
    if (!viewHome.hidden && viewPage.hidden) return;
    viewPage.hidden = true;
    viewPage.innerHTML = '';
    viewHome.hidden = false;
    lastRoute = '';
    window.scrollTo(0, 0);
    document.querySelectorAll('#view-home [data-fav]').forEach(paintFav);
  }

  function paintNav(section) {
    document.querySelectorAll('.nav-desktop > a[href^="#/"]').forEach((a) => {
      const s = a.getAttribute('href').replace('#/', '').split('/')[0];
      a.classList.toggle('active', s === section && !!s);
      if (s === section && s) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  // Delegated clicks for in-page anchors, favorites, FAQ and misc actions
  document.addEventListener('click', (e) => {
    const fav = e.target.closest('[data-fav]');
    if (fav) { e.preventDefault(); e.stopPropagation(); toggleFav(fav.dataset.fav); return; }

    const faq = e.target.closest('.faq-question');
    if (faq) {
      const item = faq.closest('.faq-item');
      const list = item.parentElement;
      const open = item.classList.contains('open');
      list.querySelectorAll('.faq-item').forEach((i) => { i.classList.remove('open'); i.querySelector('.faq-question').setAttribute('aria-expanded', 'false'); });
      if (!open) { item.classList.add('open'); faq.setAttribute('aria-expanded', 'true'); }
      return;
    }

    if (e.target.closest('[data-open-palette]')) { openPalette(); return; }
    if (e.target.closest('[data-theme-toggle]')) { toggleTheme(); return; }

    if (e.target.closest('[data-clear-data]')) {
      ['favs', 'recent', 'qr', 'processed', 'theme'].forEach((k) => { try { localStorage.removeItem('qf:' + k); } catch (err) { /* ignore */ } });
      applyTheme(systemTheme());
      updateStats();
      toast('Your QuickFile data was cleared', 'success');
      return;
    }
    if (e.target.closest('[data-copy-diag]')) {
      const info = `QuickFile diagnostics\nURL: ${location.href}\nBrowser: ${navigator.userAgent}\nScreen: ${screen.width}x${screen.height} @${window.devicePixelRatio}x\nLanguage: ${navigator.language}`;
      (navigator.clipboard ? navigator.clipboard.writeText(info) : Promise.reject()).then(
        () => toast('Browser details copied', 'success'),
        () => toast("Couldn't access the clipboard", 'error')
      );
      return;
    }

    const a = e.target.closest('a[href^="#"]');
    if (a && !a.getAttribute('href').startsWith('#/') && a.getAttribute('href') !== '#') {
      const id = a.getAttribute('href').slice(1);
      const target = document.getElementById(id);
      if (!target) return;
      e.preventDefault();
      closeMobileMenu();
      if (viewHome.contains(target) && viewHome.hidden) {
        history.pushState(null, '', '#/');
        route();
        requestAnimationFrame(() => target.scrollIntoView({ behavior: 'smooth' }));
      } else {
        target.scrollIntoView({ behavior: 'smooth' });
        if (target.tabIndex < 0 && !/^(A|BUTTON|INPUT)$/.test(target.tagName)) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
      }
    }
  });

  /* ---------- Theme ---------- */
  const systemTheme = () => (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#0b0f15' : '#ffffff');
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'));
  }
  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    store.set('theme', next);
    applyTheme(next);
  }
  applyTheme(store.get('theme', null) || systemTheme());
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { if (!store.get('theme', null)) applyTheme(systemTheme()); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }

  /* ---------- Command palette ---------- */
  let palette = null;
  function openPalette() {
    if (palette) return;
    const items = QF.tools.map((t) => ({ kind: 'tool', t, label: t.name, sub: t.desc, href: '#/tools/' + t.id, icon: t.icon, cls: 'cat-' + t.cat }))
      .concat([
        { kind: 'page', label: 'All tools', sub: 'Browse every tool', href: '#/tools', icon: 'grid' },
        { kind: 'page', label: 'Home', sub: 'Back to the start', href: '#/', icon: 'sparkle' },
        { kind: 'page', label: 'Privacy', sub: 'How your files stay private', href: '#/privacy', icon: 'shield' },
        { kind: 'page', label: 'Help & shortcuts', sub: 'FAQ, tips and troubleshooting', href: '#/help', icon: 'help' },
        { kind: 'page', label: 'Support the developer', sub: 'Donate to keep QuickFile free', href: '#/donate', icon: 'heart' },
        { kind: 'action', label: 'Toggle dark mode', sub: 'Switch between light and dark', run: toggleTheme, icon: 'moon' }
      ]);
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop palette';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="Search tools">
        <div class="palette-input-wrap">${icon('search', 20)}<input class="palette-input" type="text" placeholder="Search tools and pages…" aria-label="Search" role="combobox" aria-expanded="true" aria-controls="paletteList" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></div>
        <div class="palette-list" id="paletteList" role="listbox"></div>
        <div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>`;
    document.body.appendChild(backdrop);
    const input = backdrop.querySelector('input');
    const list = backdrop.querySelector('.palette-list');
    let shown = [];
    let active = 0;
    const prevFocus = document.activeElement;

    function hl(text, q) {
      if (!q) return escapeHtml(text);
      const i = text.toLowerCase().indexOf(q);
      if (i < 0) return escapeHtml(text);
      return escapeHtml(text.slice(0, i)) + '<mark>' + escapeHtml(text.slice(i, i + q.length)) + '</mark>' + escapeHtml(text.slice(i + q.length));
    }
    function paint() {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        const recent = store.get('recent', []).map((id) => items.find((x) => x.t && x.t.id === id)).filter(Boolean);
        const rest = items.filter((x) => !recent.includes(x));
        shown = recent.concat(rest);
        list.innerHTML = (recent.length ? `<div class="palette-group">Recent</div>${recent.map((x, i) => row(x, i, q)).join('')}` : '') +
          `<div class="palette-group">${recent.length ? 'Everything else' : 'Tools'}</div>${rest.map((x, i) => row(x, i + recent.length, q)).join('')}`;
      } else {
        shown = items.map((x) => ({ x, s: x.t ? scoreTool(x.t, q) : (x.label.toLowerCase().includes(q) ? 20 : (x.sub.toLowerCase().includes(q) ? 5 : 0)) }))
          .filter((r) => r.s > 0).sort((a, b) => b.s - a.s).map((r) => r.x);
        list.innerHTML = shown.length ? shown.map((x, i) => row(x, i, q)).join('') : `<div class="palette-empty">No results for "${escapeHtml(input.value)}"</div>`;
      }
      active = Math.min(active, Math.max(0, shown.length - 1));
      paintActive();
    }
    function row(x, i, q) {
      return `<button type="button" class="palette-item ${x.cls || ''}" role="option" data-i="${i}" id="pal-${i}">
        <span class="tool-icon-sm">${icon(x.icon, 15)}</span>
        <span class="palette-item-text"><strong>${hl(x.label, q)}</strong><span>${escapeHtml(x.sub)}</span></span>
        <span class="palette-enter">${icon('arrowRight', 14)}</span></button>`;
    }
    function paintActive() {
      list.querySelectorAll('.palette-item').forEach((el) => {
        const on = Number(el.dataset.i) === active;
        el.classList.toggle('active', on);
        el.setAttribute('aria-selected', String(on));
        if (on) { el.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', el.id); }
      });
    }
    function choose(i) {
      const x = shown[i];
      if (!x) return;
      close();
      if (x.run) x.run(); else location.hash = x.href;
    }
    function close() {
      backdrop.remove();
      palette = null;
      if (prevFocus && prevFocus.focus && document.body.contains(prevFocus)) prevFocus.focus();
    }
    input.addEventListener('input', () => { active = 0; paint(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, shown.length); paintActive(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + shown.length) % Math.max(1, shown.length); paintActive(); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(active); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); }
    });
    list.addEventListener('mousemove', (e) => { const b = e.target.closest('[data-i]'); if (b && Number(b.dataset.i) !== active) { active = Number(b.dataset.i); paintActive(); } });
    list.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) choose(Number(b.dataset.i)); });
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    palette = { close };
    paint();
    input.focus();
  }

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette ? palette.close() : openPalette(); return; }
    if (e.key === '/' && !typing && !palette && !document.querySelector('.modal-backdrop')) { e.preventDefault(); openPalette(); return; }
    if (e.key === 'Escape' && mobileMenu && !mobileMenu.hidden) { closeMobileMenu(); mobileMenuBtn.focus(); }
  });

  /* ---------- Header: scroll shadow & mobile menu ---------- */
  const header = document.getElementById('header');
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { header.classList.toggle('scrolled', window.scrollY > 8); ticking = false; });
  }, { passive: true });

  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const mobileMenu = document.getElementById('mobileMenu');
  function setMobileMenu(open) {
    mobileMenu.hidden = !open;
    mobileMenuBtn.setAttribute('aria-expanded', String(open));
    mobileMenuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    mobileMenuBtn.innerHTML = icon(open ? 'x' : 'menu', 22);
  }
  function closeMobileMenu() { if (mobileMenu && !mobileMenu.hidden) setMobileMenu(false); }
  mobileMenuBtn.addEventListener('click', () => setMobileMenu(mobileMenu.hidden));
  mobileMenu.addEventListener('click', (e) => { if (e.target.closest('a')) closeMobileMenu(); });
  window.addEventListener('resize', QF.debounce(() => { if (window.innerWidth >= 768) closeMobileMenu(); }, 100));
  document.addEventListener('click', (e) => {
    if (!mobileMenu.hidden && !mobileMenu.contains(e.target) && !mobileMenuBtn.contains(e.target)) closeMobileMenu();
  });

  /* ---------- Drop anywhere & paste ---------- */
  const overlay = document.getElementById('dropOverlay');
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let dragDepth = 0;
  const dropTarget = () => (currentTool ? currentTool.addFiles : !viewHome.hidden && heroZone && !heroZone.hidden ? heroZone.handleFiles : null);
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    if (dropTarget() && currentTool) overlay.hidden = false;
  });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) overlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = dropTarget() ? 'copy' : 'none'; } });
  // Capture phase so the overlay always clears, even when a dropzone handles the drop.
  window.addEventListener('drop', () => { dragDepth = 0; overlay.hidden = true; }, true);
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    const fn = dropTarget();
    if (fn && e.dataTransfer.files.length) fn(Array.from(e.dataTransfer.files));
  });

  window.addEventListener('paste', (e) => {
    if (!currentTool || !currentTool.paste) return;
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
    if (!files.length) return;
    e.preventDefault();
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const renamed = files.map((f, i) => new File([f], `pasted-${stamp}${files.length > 1 ? '-' + (i + 1) : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type, lastModified: Date.now() }));
    currentTool.addFiles(renamed);
    toast(`Pasted ${QF.pluralize(renamed.length, 'image')}`, 'success');
  });

  /* ---------- Stats & footer ---------- */
  function updateStats() {
    const n = store.get('processed', 0);
    const el = document.getElementById('localStats');
    if (el) el.textContent = n ? `${n.toLocaleString()} ${n === 1 ? 'file' : 'files'} processed on this device` : 'Made for getting things done.';
  }
  document.addEventListener('qf:stats', updateStats);
  document.getElementById('copyrightYear').textContent = new Date().getFullYear();
  const creditEl = document.getElementById('devCredit');
  if (creditEl) creditEl.innerHTML = `Made with <span class="heart" aria-label="love">♥</span> by ${devLink()}`;

  /* ---------- Boot ---------- */
  initHome();
  updateStats();
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  route();
})();
