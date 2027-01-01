/** Wiring: step navigation, header state, startup checks. */
import { api } from './api.js';
import { store } from './store.js';
import { initBrowse } from './browse.js';
import { renderArt } from './art.js';
import { initEditor, renderEditor } from './editor.js';

const $ = (s) => document.querySelector(s);
const banner = $('#banner');
const cart = $('#cart');

/* ------------------------------------------------------------ navigation */

let step = 'browse';

function go(next) {
  step = next;
  for (const b of document.querySelectorAll('.step')) {
    b.classList.toggle('is-active', b.dataset.step === next);
  }
  for (const p of document.querySelectorAll('.panel')) {
    p.classList.toggle('is-active', p.id === `panel-${next}`);
  }
  if (next === 'art') renderArt();
  if (next === 'tickets') renderEditor();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.querySelector('#steps').addEventListener('click', (e) => {
  const b = e.target.closest('.step');
  if (b) go(b.dataset.step);
});

/* ---------------------------------------------------------------- header */

function paintHeader() {
  const n = store.count;
  cart.textContent = n === 1 ? '1 selected' : `${n} selected`;
  cart.classList.toggle('hot', n > 0);
  if (step === 'art') renderArt();
  if (step === 'tickets') renderEditor();
}
// Only structural changes (add / remove) rebuild views. Field edits fire
// 'update' instead, which the editor handles itself - rebuilding the form
// mid-keystroke would yank the caret to the end of the input.
store.addEventListener('change', paintHeader);

/* --------------------------------------------------------------- banners */

function showBanner(html) {
  banner.innerHTML = html;
  banner.hidden = false;
}

function handleError(err) {
  if (!err) { if (banner.dataset.sticky !== '1') banner.hidden = true; return; }
  banner.dataset.sticky = '1';

  if (err.code === 'no_api_key') return showKeyBanner();

  if (err.code === 'network_blocked') {
    return showBanner(`
      <b>This network is blocking api.themoviedb.org.</b><br>
      A proxy or web filter is intercepting the request, so movie browsing and
      search can't work here. Poster images are <em>not</em> blocked.<br><br>
      Run <code>npm run doctor</code> in the project folder for details. Either ask
      IT to allowlist <code>api.themoviedb.org</code>, or run this on another network.<br><br>
      <b>You can still use the app:</b> <code>+ Add manually</code> lets you add any
      movie with your own image, and the full ticket editor and export work normally.`);
  }

  if (err.code === 'bad_key') {
    const tried = err.detail?.triedV3Fallback;
    return showBanner(`
      <b>TMDB rejected the key.</b> <code>${String(err.message || '')}</code><br><br>
      ${tried
        ? 'Both the v4 token and the v3 key were tried and both were refused, so the credentials themselves are the problem — regenerate them at '
        : 'Check that <code>TMDB_V4_TOKEN</code> holds the v4 <em>API Read Access Token</em> and <code>TMDB_API_KEY</code> the 32-character v3 key — they are not interchangeable. Setting both lets the server fall back automatically. Otherwise regenerate them at '}
      <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org/settings/api</a>,
      then update the environment and restart.`);
  }

  if (err.code === 'tls_untrusted') {
    return showBanner(`<b>TLS certificate not trusted.</b> ${String(err.message || err)}`);
  }

  showBanner(`<b>Couldn't reach TMDB.</b> ${String(err.message || err)}`);
}

function showKeyBanner() {
  banner.dataset.sticky = '1';
  showBanner(`
    <b>No TMDB credential yet.</b><br>
    1. Get a free key at <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">themoviedb.org/settings/api</a><br>
    2. Put it in <code>.env</code> as <code>TMDB_V4_TOKEN=…</code> (or <code>TMDB_API_KEY=…</code>)<br>
    3. Restart the server: <code>npm start</code><br>
    You can still add movies manually and build tickets in the meantime.`);
}

/* ----------------------------------------------------------------- start */

(async function start() {
  initEditor();
  paintHeader();

  try {
    const h = await api.health();
    if (!h.hasKey) showKeyBanner();
  } catch {
    showBanner('<b>Server not responding.</b> Is <code>npm start</code> still running?');
  }

  initBrowse(handleError);
})();
