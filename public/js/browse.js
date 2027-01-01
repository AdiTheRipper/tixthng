/** Step 1: discover / search / multi-select movies. */
import { api, img } from './api.js';
import { store } from './store.js';

const $ = (s) => document.querySelector(s);

const els = {
  grid: $('#grid'),
  q: $('#q'),
  year: $('#f-year'),
  kind: $('#f-kind'),
  lang: $('#f-lang'),
  sort: $('#f-sort'),
  more: $('#btn-more'),
  count: $('#result-count'),
  hint: $('#browse-hint'),
  manual: $('#btn-manual'),
  dlg: $('#manual-dlg'),
};

const state = { page: 1, totalPages: 1, total: 0, items: [], mode: 'discover', loading: false };

/* ------------------------------------------------------------------ init */

export function initBrowse(onError) {
  const thisYear = new Date().getFullYear();
  for (let y = thisYear + 1; y >= 2015; y--) {
    const o = document.createElement('option');
    o.value = o.textContent = y;
    els.year.append(o);
  }
  els.year.value = '2026';

  let debounce;
  els.q.addEventListener('input', () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => reload(onError), 350);
  });
  for (const sel of [els.year, els.kind, els.lang, els.sort]) {
    sel.addEventListener('change', () => reload(onError));
  }
  els.more.addEventListener('click', () => fetchPage(state.page + 1, onError));

  els.manual.addEventListener('click', () => openManual());
  els.dlg.addEventListener('close', () => { if (els.dlg.returnValue === 'ok') addManual(); });

  store.addEventListener('change', paintSelection);
  reload(onError);
}

/* --------------------------------------------------------------- fetching */

function reload(onError) {
  state.items = [];
  state.page = 1;
  els.grid.innerHTML = skeletons(12);
  fetchPage(1, onError, true);
}

async function fetchPage(page, onError, replace = false) {
  if (state.loading) return;
  state.loading = true;
  els.more.disabled = true;

  const query = els.q.value.trim();
  state.mode = query ? 'search' : 'discover';

  try {
    const data = state.mode === 'search'
      ? await api.search({ q: query, page })
      : await api.discover({
          year: els.year.value,
          kind: els.kind.value,
          lang: els.lang.value,
          sort: els.sort.value,
          page,
        });

    let results = (data.results || []).filter((m) => m.title);

    // the TMDB search endpoint has no language facet - apply it here
    if (state.mode === 'search' && els.lang.value) {
      results = results.filter((m) => m.original_language === els.lang.value);
    }

    if (replace) state.items = results;
    else {
      const seen = new Set(state.items.map((m) => m.id));
      state.items.push(...results.filter((m) => !seen.has(m.id)));
    }

    state.page = data.page || page;
    state.totalPages = data.total_pages || 1;
    state.total = data.total_results || state.items.length;

    paintGrid();
    updateHint();
    onError(null);
  } catch (err) {
    els.grid.innerHTML = '';
    onError(err);
  } finally {
    state.loading = false;
    els.more.disabled = false;
  }
}

/* --------------------------------------------------------------- painting */

const skeletons = (n) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function cardHtml(m) {
  const year = (m.release_date || '').slice(0, 4);
  const selected = store.has(`t_${m.id}`);
  const thumb = m.poster_path
    ? `<img class="thumb" loading="lazy" src="${img(m.poster_path, 'w185')}" alt="">`
    : `<div class="noart">no poster</div>`;
  const badge = els.kind.value === 'theatre' ? 'Theatre'
    : els.kind.value === 'ott' ? 'OTT'
    : (m.original_language || '').toUpperCase();

  return `
    <article class="card${selected ? ' sel' : ''}" data-id="${m.id}" tabindex="0" role="button"
             aria-pressed="${selected}" aria-label="${esc(m.title)}">
      ${thumb}
      ${badge ? `<span class="badge">${esc(badge)}</span>` : ''}
      <span class="tick">✓</span>
      <div class="meta">
        <div class="ct">${esc(m.title)}</div>
        <div class="cs">
          ${year ? `<span>${year}</span>` : ''}
          ${m.vote_average ? `<span>★ ${m.vote_average.toFixed(1)}</span>` : ''}
        </div>
      </div>
    </article>`;
}

function manualCardHtml(e) {
  const thumb = e.art?.src
    ? `<img class="thumb" src="${e.art.src}" alt="">`
    : `<div class="noart">no poster</div>`;
  return `
    <article class="card sel" data-key="${e.key}" tabindex="0" role="button" aria-pressed="true">
      ${thumb}
      <span class="badge manual">Manual</span>
      <span class="tick">✓</span>
      <div class="meta">
        <div class="ct">${esc(e.title)}</div>
        <div class="cs">${e.year ? `<span>${esc(e.year)}</span>` : ''}<span>added by you</span></div>
      </div>
    </article>`;
}

function paintGrid() {
  const manual = store.entries.filter((e) => e.manual).map(manualCardHtml).join('');
  const rows = state.items.map(cardHtml).join('');
  els.grid.innerHTML = manual + rows;

  if (!state.items.length && !manual) {
    els.grid.innerHTML = `<div class="empty show" style="grid-column:1/-1">
      No movies matched. Try a different filter, or add one manually.</div>`;
  }

  els.more.hidden = state.mode === 'search'
    ? state.page >= state.totalPages
    : state.page >= Math.min(state.totalPages, 500);
  els.count.textContent = state.total
    ? `${state.items.length} of ${state.total.toLocaleString()} shown`
    : '';
}

function paintSelection() {
  for (const card of els.grid.querySelectorAll('.card[data-id]')) {
    const on = store.has(`t_${card.dataset.id}`);
    card.classList.toggle('sel', on);
    card.setAttribute('aria-pressed', String(on));
  }
  // a manual entry removed elsewhere should disappear from the grid
  const keys = new Set(store.entries.filter((e) => e.manual).map((e) => e.key));
  for (const card of els.grid.querySelectorAll('.card[data-key]')) {
    if (!keys.has(card.dataset.key)) card.remove();
  }
}

function updateHint() {
  if (state.mode === 'search') {
    els.hint.innerHTML = `Searching all years and release types${
      els.lang.value ? `, filtered to <b>${esc(els.lang.options[els.lang.selectedIndex].text)}</b>` : ''
    }. Clear the search box to go back to browsing.`;
    return;
  }
  const kindText = { all: 'theatres and OTT', theatre: 'theatres', ott: 'OTT / digital' }[els.kind.value];
  els.hint.innerHTML = `Movies released in <b>${esc(els.year.value)}</b> in <b>${kindText}</b>, region <b>IN</b>. Click a poster to select it.`;
}

/* ------------------------------------------------------------ interaction */

function toggleCard(card) {
  if (card.dataset.key) { store.remove(card.dataset.key); return; }
  const m = state.items.find((x) => String(x.id) === card.dataset.id);
  if (m) store.toggle(m);
}

els.grid.addEventListener('click', (e) => {
  const card = e.target.closest('.card');
  if (card) toggleCard(card);
});
els.grid.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest('.card');
  if (card) { e.preventDefault(); toggleCard(card); }
});

/* ----------------------------------------------------------- manual entry */

function openManual() {
  for (const id of ['#m-title', '#m-year', '#m-lang']) $(id).value = '';
  $('#m-img').value = '';
  $('#m-year').value = els.year.value;
  els.dlg.showModal();
}

function addManual() {
  const title = $('#m-title').value.trim();
  if (!title) return;
  const file = $('#m-img').files?.[0];

  const commit = (uploadSrc) => {
    store.add({
      manual: true,
      title,
      year: $('#m-year').value.trim(),
      lang: $('#m-lang').value.trim(),
      uploadSrc,
    });
    paintGrid();
  };

  if (file) {
    const r = new FileReader();
    r.onload = () => commit(r.result);
    r.onerror = () => commit(null);
    r.readAsDataURL(file);
  } else commit(null);
}
