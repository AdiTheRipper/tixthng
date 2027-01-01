/** Step 2: pick artwork per movie - TMDB posters, backdrops, or an upload. */
import { api, img } from './api.js';
import { store } from './store.js';

const listEl = document.querySelector('#art-list');
const emptyEl = document.querySelector('#art-empty');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderArt() {
  const entries = store.entries;
  emptyEl.classList.toggle('show', entries.length === 0);
  listEl.innerHTML = entries.map(rowHtml).join('');
  for (const e of entries) if (e.tmdbId && !e.images) void fetchImages(e);
}

function rowHtml(e) {
  const thumb = e.posterPath
    ? `<img src="${img(e.posterPath, 'w92')}" alt="">`
    : e.art?.kind === 'upload' && e.art.src
      ? `<img src="${e.art.src}" alt="">`
      : `<img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E" alt="">`;

  const tabs = e.tmdbId
    ? `<div class="art-tabs">
         <button class="art-tab${e.artTab === 'posters' ? ' on' : ''}" data-tab="posters">Posters</button>
         <button class="art-tab${e.artTab === 'backdrops' ? ' on' : ''}" data-tab="backdrops">Backdrops</button>
       </div>`
    : '';

  return `
    <section class="art-row" data-key="${e.key}">
      <div class="art-head">
        ${thumb}
        <div>
          <div class="t">${esc(e.title)}</div>
          <div class="s">${esc(e.year || '')}${e.lang ? ` · ${esc(e.lang.toUpperCase())}` : ''}${e.manual ? ' · added manually' : ''}</div>
        </div>
        <div class="spacer"></div>
        ${tabs}
        <button class="btn ghost" data-act="remove">Remove</button>
      </div>
      <div class="art-strip" data-strip>${stripHtml(e)}</div>
    </section>`;
}

function stripHtml(e) {
  const upload = `
    <button class="upload-box" data-act="upload">⬆<br>Upload<br>your own</button>
    <input type="file" accept="image/*" hidden data-file>`;

  if (e.art?.kind === 'upload' && e.art.src) {
    const own = `<button class="art-opt on" data-pick="upload">
        <img src="${e.art.src}" alt=""><span class="lbl">Your upload</span></button>`;
    return own + upload + (e.images ? tmdbOpts(e) : loadingOpts(e));
  }
  if (!e.tmdbId) return upload;
  return (e.images ? tmdbOpts(e) : loadingOpts(e)) + upload;
}

const loadingOpts = (e) => e.tmdbId
  ? Array.from({ length: 5 }, () => '<div class="skel" style="height:104px;width:70px;flex:0 0 auto"></div>').join('')
  : '';

function tmdbOpts(e) {
  const list = e.images?.[e.artTab] || [];
  if (!list.length) return `<span class="muted" style="align-self:center">No ${e.artTab} on TMDB.</span>`;
  const size = e.artTab === 'posters' ? 'w185' : 'w300';
  return list.map((i) => {
    const on = e.art?.kind === 'tmdb' && e.art.path === i.file_path;
    return `<button class="art-opt${on ? ' on' : ''}" data-pick="${esc(i.file_path)}" title="${i.width}×${i.height}">
      <img loading="lazy" src="${img(i.file_path, size)}" alt="">
      <span class="lbl">${i.width}×${i.height}</span>
    </button>`;
  }).join('');
}

async function fetchImages(entry) {
  try {
    const data = await api.images(entry.tmdbId);
    entry.images = { posters: data.posters, backdrops: data.backdrops };
    // fall back to a backdrop if the movie has no posters at all
    if (!entry.art?.path && !entry.images.posters.length && entry.images.backdrops.length) {
      entry.artTab = 'backdrops';
      entry.art = { kind: 'tmdb', path: entry.images.backdrops[0].file_path, label: 'Backdrop' };
    }
  } catch {
    entry.images = { posters: [], backdrops: [] };
  }
  repaintRow(entry.key);
}

function repaintRow(key) {
  const row = listEl.querySelector(`.art-row[data-key="${key}"]`);
  const e = store.get(key);
  if (!row || !e) return;
  row.querySelector('[data-strip]').innerHTML = stripHtml(e);
  for (const t of row.querySelectorAll('.art-tab')) {
    t.classList.toggle('on', t.dataset.tab === e.artTab);
  }
}

listEl.addEventListener('click', (ev) => {
  const row = ev.target.closest('.art-row');
  if (!row) return;
  const key = row.dataset.key;
  const e = store.get(key);
  if (!e) return;

  const tab = ev.target.closest('.art-tab');
  if (tab) { e.artTab = tab.dataset.tab; repaintRow(key); return; }

  if (ev.target.closest('[data-act="remove"]')) { store.remove(key); renderArt(); return; }

  if (ev.target.closest('[data-act="upload"]')) { row.querySelector('[data-file]').click(); return; }

  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    const val = pick.dataset.pick;
    if (val === 'upload') return; // already the active upload
    store.setArt(key, { kind: 'tmdb', path: val, label: e.artTab === 'posters' ? 'Poster' : 'Backdrop' });
    repaintRow(key);
  }
});

listEl.addEventListener('change', (ev) => {
  const input = ev.target.closest('[data-file]');
  if (!input?.files?.length) return;
  const row = ev.target.closest('.art-row');
  const key = row.dataset.key;
  const reader = new FileReader();
  reader.onload = () => { store.setArt(key, { kind: 'upload', src: reader.result, label: 'Upload' }); repaintRow(key); };
  reader.readAsDataURL(input.files[0]);
});
