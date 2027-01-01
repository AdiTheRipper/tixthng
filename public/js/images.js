/** Image loading + cache. Everything resolves to a same-origin URL or data URL. */
import { img } from './api.js';

const cache = new Map();

export function loadImage(src) {
  if (!src) return Promise.resolve(null);
  if (cache.has(src)) return cache.get(src);
  const p = new Promise((resolve) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => resolve(null);
    im.src = src;
  });
  cache.set(src, p);
  return p;
}

/**
 * URL for an entry's chosen artwork.
 * Preview uses a small size; export pulls the original for real resolution.
 */
export function artUrl(entry, purpose = 'preview') {
  const a = entry?.art;
  if (!a) return '';
  if (a.kind === 'upload') return a.src || '';
  if (a.kind === 'tmdb' && a.path) return img(a.path, purpose === 'export' ? 'original' : 'w780');
  return '';
}

export const artImage = (entry, purpose) => loadImage(artUrl(entry, purpose));
