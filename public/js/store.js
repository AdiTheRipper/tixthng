/** Selection + per-ticket state, persisted to localStorage (minus big blobs). */
import { THEMES, TEMPLATES } from './templates.js';

const KEY = 'tixthng.v1';

const pad = (n) => String(n).padStart(2, '0');
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function randomRef() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const N = '0123456789';
  const pick = (s, n) => Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join('');
  return 'TIX' + pick(N, 4) + pick(A, 2);
}

function randomSeat() {
  const row = 'CDEFGHJK'[Math.floor(Math.random() * 8)];
  return `${row}-${Math.floor(Math.random() * 18) + 3}`;
}

/** One selected movie + the ticket built from it. */
export function makeEntry(movie) {
  const year = (movie.release_date || '').slice(0, 4) || movie.year || '';
  return {
    key: movie.manual ? `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}` : `t_${movie.id}`,
    tmdbId: movie.manual ? null : movie.id,
    manual: Boolean(movie.manual),
    title: movie.title || movie.name || 'Untitled',
    year,
    lang: movie.original_language || movie.lang || '',
    posterPath: movie.poster_path || null,
    backdropPath: movie.backdrop_path || null,
    overview: movie.overview || '',
    // artwork choice
    art: movie.uploadSrc
      ? { kind: 'upload', src: movie.uploadSrc, label: 'Upload' }
      : movie.poster_path
        ? { kind: 'tmdb', src: null, path: movie.poster_path, label: 'Poster' }
        : { kind: 'none', src: null },
    artTab: 'posters',
    images: null, // lazily filled { posters, backdrops }
    // ticket fields
    ticket: {
      title: movie.title || movie.name || 'Untitled',
      tagline: '',
      venue: '',
      date: todayISO(),
      time: '19:30',
      seat: randomSeat(),
      screen: 'AUDI 3',
      price: '',
      code: randomRef(),
      note: 'Admit one · No refunds, no exchanges',
      template: TEMPLATES[0].id,
      theme: THEMES[0].id,
      grain: true,
      overlay: 0.2,
    },
  };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

class Store extends EventTarget {
  constructor() {
    super();
    this.entries = load();
    this.current = this.entries[0]?.key || null;
  }

  /**
   * 'change'  - the set of tickets changed (add / remove / bulk restyle).
   *             Listeners may rebuild whole views.
   * 'update'  - one ticket's fields or artwork changed. Listeners must NOT
   *             rebuild form inputs, or they yank the caret while typing.
   */
  emit(type = 'change') {
    this.save();
    this.dispatchEvent(new Event(type));
  }

  save() {
    try {
      // uploads are data URLs and can be megabytes - keep them out of storage
      const slim = this.entries.map((e) => ({
        ...e,
        images: null,
        art: e.art?.kind === 'upload' ? { kind: 'none', src: null } : e.art,
      }));
      localStorage.setItem(KEY, JSON.stringify(slim));
    } catch { /* quota - not fatal */ }
  }

  has(key) { return this.entries.some((e) => e.key === key); }
  get(key) { return this.entries.find((e) => e.key === key); }
  get count() { return this.entries.length; }

  add(movie) {
    const e = makeEntry(movie);
    if (this.has(e.key)) return this.get(e.key);
    this.entries.push(e);
    if (!this.current) this.current = e.key;
    this.emit();
    return e;
  }

  remove(key) {
    this.entries = this.entries.filter((e) => e.key !== key);
    if (this.current === key) this.current = this.entries[0]?.key || null;
    this.emit();
  }

  toggle(movie) {
    const key = movie.manual ? null : `t_${movie.id}`;
    if (key && this.has(key)) { this.remove(key); return false; }
    this.add(movie);
    return true;
  }

  patchTicket(key, patch) {
    const e = this.get(key);
    if (!e) return;
    Object.assign(e.ticket, patch);
    this.emit('update');
  }

  setArt(key, art) {
    const e = this.get(key);
    if (!e) return;
    e.art = art;
    this.emit('update');
  }

  /** Copy template/theme/grain from one ticket onto every ticket. */
  applyLookToAll(key) {
    const src = this.get(key);
    if (!src) return;
    const { template, theme, grain } = src.ticket;
    for (const e of this.entries) Object.assign(e.ticket, { template, theme, grain });
    this.emit();
  }

  /** Silent on purpose - the caller re-renders, so no event storm. */
  setCurrent(key) {
    this.current = key;
  }
}

export const store = new Store();
