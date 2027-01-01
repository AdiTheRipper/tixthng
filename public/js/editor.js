/** Step 3: ticket fields, live preview, PNG + ZIP export. */
import { store } from './store.js';
import { THEMES, TEMPLATES, renderTicket, ensureFonts, sizeOf } from './templates.js';
import { artImage } from './images.js';
import { makeZip, safeName, downloadBlob } from './zip.js';
import { api } from './api.js';

const $ = (s) => document.querySelector(s);

const els = {
  pick: $('#ticket-pick'),
  form: $('#ticket-form'),
  shell: $('#preview-shell'),
  chips: $('#tpl-chips'),
  swatches: $('#theme-swatches'),
  empty: $('#tickets-empty'),
  editor: document.querySelector('#panel-tickets .editor'),
  scale: $('#t-scale'),
  png: $('#btn-png'),
  zip: $('#btn-zip'),
  applyAll: $('#btn-apply-all'),
  status: $('#export-status'),
};

const canvas = document.createElement('canvas');
canvas.setAttribute('role', 'img');
canvas.setAttribute('aria-label', 'Ticket preview');
els.shell.append(canvas);

let renderToken = 0;

/* ------------------------------------------------------------------ init */

export function initEditor() {
  els.chips.innerHTML = TEMPLATES
    .map((t) => `<button class="chip" data-tpl="${t.id}">${t.name}</button>`).join('');

  els.swatches.innerHTML = THEMES.map((t) => `
    <button class="sw" data-theme="${t.id}" title="${t.name}" aria-label="${t.name}"
      style="background:linear-gradient(135deg, ${t.bg2} 0 45%, ${t.accent} 45% 78%, ${t.accent2} 78% 100%)"></button>`).join('');

  els.chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tpl]');
    if (b) patch({ template: b.dataset.tpl });
  });
  els.swatches.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme]');
    if (b) patch({ theme: b.dataset.theme });
  });

  els.form.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    const el = e.target;
    const value = el.type === 'checkbox' ? el.checked
      : el.type === 'range' ? Number(el.value)
      : el.value;
    patch({ [k]: value });
  });

  els.scale.addEventListener('change', updateScaleLabels);

  els.pick.addEventListener('change', () => { store.setCurrent(els.pick.value); renderEditor(); });
  els.applyAll.addEventListener('click', () => {
    if (!store.current) return;
    store.applyLookToAll(store.current);
    flash(`Template and colours applied to all ${store.count} tickets.`, 'ok');
  });

  els.png.addEventListener('click', exportOne);
  els.zip.addEventListener('click', exportAll);
}

function patch(p) {
  if (!store.current) return;
  store.patchTicket(store.current, p);
  syncControls();
  if ('title' in p) relabelPicker();
  if ('template' in p) updateScaleLabels();
  if ('overlay' in p) showOverlayValue();
  void draw();
}

/** Export menu shows the real pixel size, which varies by template. */
function updateScaleLabels() {
  const e = store.get(store.current);
  if (!e) return;
  const { w, h } = sizeOf(e.ticket.template);
  for (const opt of els.scale.options) {
    const n = Number(opt.value);
    opt.textContent = `${n}× — ${w * n} × ${h * n}`;
  }
}

function showOverlayValue() {
  const e = store.get(store.current);
  const out = document.querySelector('#overlay-val');
  if (e && out) out.textContent = Number(e.ticket.overlay ?? 0.2).toFixed(2);
}

/** Update the dropdown's text without rebuilding it (rebuilding steals focus). */
function relabelPicker() {
  const opt = els.pick.querySelector(`option[value="${CSS.escape(store.current)}"]`);
  const e = store.get(store.current);
  if (opt && e) opt.textContent = `${[...els.pick.options].indexOf(opt) + 1}. ${e.ticket.title}`;
}

/* ------------------------------------------------------------- rendering */

export function renderEditor() {
  const n = store.count;
  els.empty.classList.toggle('show', n === 0);
  els.editor.style.display = n === 0 ? 'none' : '';
  if (!n) return;

  if (!store.current || !store.has(store.current)) store.current = store.entries[0].key;

  els.pick.innerHTML = store.entries.map((e, i) =>
    `<option value="${e.key}"${e.key === store.current ? ' selected' : ''}>${i + 1}. ${
      String(e.title).replace(/[<>&]/g, '')}</option>`).join('');

  syncFields();
  syncControls();
  updateScaleLabels();
  showOverlayValue();
  void draw();
  void enrichFromTmdb();
}

/** Push the current entry's stored values into the form inputs. */
function syncFields() {
  const e = store.get(store.current);
  if (!e) return;
  for (const input of els.form.querySelectorAll('[data-k]')) {
    const v = e.ticket[input.dataset.k];
    if (input.type === 'checkbox') input.checked = Boolean(v);
    else input.value = v ?? '';
  }
}

function syncControls() {
  const e = store.get(store.current);
  if (!e) return;
  for (const b of els.chips.querySelectorAll('[data-tpl]')) {
    b.classList.toggle('on', b.dataset.tpl === e.ticket.template);
  }
  for (const b of els.swatches.querySelectorAll('[data-theme]')) {
    b.classList.toggle('on', b.dataset.theme === e.ticket.theme);
  }
}

async function draw() {
  const e = store.get(store.current);
  if (!e) return;
  const token = ++renderToken;
  await ensureFonts();
  const image = await artImage(e, 'preview');
  if (token !== renderToken) return; // a newer render superseded this one
  renderTicket(canvas, e.ticket, image, 1);
}

/**
 * Fill in what TMDB already knows: the film's real tagline, and a streaming
 * platform for the region as a venue hint. Only ever fills blanks, so it
 * cannot clobber something the user typed.
 */
async function enrichFromTmdb() {
  const e = store.get(store.current);
  if (!e || !e.tmdbId || e._enriched) return;
  e._enriched = true;

  try {
    const detail = await api.movie(e.tmdbId);
    if (detail?.tagline && !e.ticket.tagline) {
      store.patchTicket(e.key, { tagline: detail.tagline });
      if (store.current === e.key) {
        const input = els.form.querySelector('[data-k="tagline"]');
        if (input) input.value = detail.tagline;
        void draw();
      }
    }
  } catch { /* optional */ }

  try {
    const { providers } = await api.providers(e.tmdbId, 'IN');
    if (providers?.length && store.current === e.key && !e.ticket.venue) {
      const input = els.form.querySelector('[data-k="venue"]');
      if (input) input.placeholder = `e.g. ${providers[0]}`;
    }
  } catch { /* optional */ }
}

/* --------------------------------------------------------------- exports */

function flash(msg, kind = '') {
  els.status.textContent = msg;
  els.status.className = 'export-status ' + kind;
}

const fileNameFor = (e, ext) =>
  `${safeName(`${e.ticket.title}${e.year ? ` ${e.year}` : ''}`, 'ticket')}-ticket.${ext}`;

/** Render one entry at export scale and hand back PNG bytes. */
async function renderToPng(entry, scale) {
  const c = document.createElement('canvas');
  const image = await artImage(entry, 'export');
  renderTicket(c, entry.ticket, image, scale);
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
  if (!blob) throw new Error('Canvas export failed.');
  return blob;
}

async function exportOne() {
  const e = store.get(store.current);
  if (!e) return;
  const scale = Number(els.scale.value) || 3;
  els.png.disabled = true;
  flash('Rendering…');
  try {
    await ensureFonts();
    const blob = await renderToPng(e, scale);
    const { w, h } = sizeOf(e.ticket.template);
    downloadBlob(blob, fileNameFor(e, 'png'));
    flash(`Saved ${fileNameFor(e, 'png')} — ${w * scale} × ${h * scale}, ${fmtSize(blob.size)}.`, 'ok');
  } catch (err) {
    flash(`Export failed: ${err.message}`, 'err');
  } finally {
    els.png.disabled = false;
  }
}

async function exportAll() {
  if (!store.count) return;
  const scale = Number(els.scale.value) || 3;
  els.zip.disabled = true;
  try {
    await ensureFonts();
    const files = [];
    const used = new Set();
    let i = 0;

    for (const e of store.entries) {
      i++;
      flash(`Rendering ${i} of ${store.count} — ${e.ticket.title}…`);
      const blob = await renderToPng(e, scale);

      // keep names unique even if two tickets share a title
      let name = `${String(i).padStart(2, '0')}-${fileNameFor(e, 'png')}`;
      while (used.has(name)) name = `${String(i).padStart(2, '0')}-${Math.random().toString(36).slice(2, 5)}-${fileNameFor(e, 'png')}`;
      used.add(name);

      files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) });
    }

    files.push({ name: 'README.txt', data: new TextEncoder().encode(readmeText(scale)) });

    flash('Packing ZIP…');
    const zip = makeZip(files);
    downloadBlob(zip, `tixthng-tickets-${new Date().toISOString().slice(0, 10)}.zip`);
    flash(`Saved ${store.count} ticket${store.count > 1 ? 's' : ''} — ${fmtSize(zip.size)}.`, 'ok');
  } catch (err) {
    flash(`ZIP failed: ${err.message}`, 'err');
  } finally {
    els.zip.disabled = false;
  }
}

function readmeText(scale) {
  return [
    'tixthng — generated movie tickets',
    '',
    `Generated: ${new Date().toString()}`,
    `Export scale: ${scale}x (exact pixel size depends on each ticket's template)`,
    `Tickets: ${store.count}`,
    '',
    'Movie metadata and artwork courtesy of The Movie Database (TMDB).',
    'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    'https://www.themoviedb.org/',
    '',
    'These are novelty tickets for personal use. They are not valid for admission.',
    '',
  ].join('\n');
}

function fmtSize(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
