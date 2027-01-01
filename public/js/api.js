/** Thin client for our own server. The TMDB key never reaches this file. */

const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) p.set(k, v);
  return p.toString();
};

async function get(path) {
  const r = await fetch(path);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.message || `Request failed (${r.status})`);
    e.code = data.error;
    e.status = r.status;
    throw e;
  }
  return data;
}

export const api = {
  health: () => get('/api/health'),
  discover: (o) => get('/api/discover?' + qs(o)),
  search: (o) => get('/api/search?' + qs(o)),
  movie: (id) => get(`/api/movie/${id}`),
  images: (id) => get(`/api/movie/${id}/images`),
  providers: (id, region = 'IN') => get(`/api/movie/${id}/providers?region=${region}`),
};

/** Same-origin image URL -> canvas stays untainted, PNG export works. */
export function img(filePath, size = 'w500') {
  if (!filePath) return '';
  return `/img?path=${encodeURIComponent(filePath)}&size=${size}`;
}
