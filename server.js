/**
 * tixthng - local movie ticket generator
 *
 * The TMDB credential lives here, server-side only. The browser never sees it.
 * Images are proxied through /img so they arrive same-origin and the export
 * canvas stays untainted (the CORS fix for PNG export).
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 5174;
const DEFAULT_REGION = process.env.TMDB_REGION || 'IN';

const V4 = (process.env.TMDB_V4_TOKEN || '').trim();
const V3 = (process.env.TMDB_API_KEY || '').trim();
const HAS_KEY = Boolean(V4 || V3);

const TMDB_API = 'https://api.themoviedb.org/3';
const TMDB_IMG = 'https://image.tmdb.org/t/p';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/* ------------------------------------------------------------------ utils */

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function sendText(res, status, text) {
  res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  res.end(text);
}

/** Build an authenticated TMDB URL + headers for whichever credential we have. */
function tmdbRequest(endpoint, params = {}, forceV3 = false) {
  const url = new URL(TMDB_API + endpoint);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const headers = { accept: 'application/json' };
  if (V4 && !forceV3) headers.authorization = `Bearer ${V4}`;
  else if (V3) url.searchParams.set('api_key', V3);
  return { url, headers };
}

/**
 * Short one-way hash of a credential. Safe to expose: it cannot be reversed,
 * and it lets you confirm the deployed host holds the same value as .env
 * without either side ever showing the secret.
 */
const fingerprint = (s) =>
  s ? crypto.createHash('sha256').update(s).digest('hex').slice(0, 10) : null;

/** Which credential actually worked, once we know. */
let workingAuth = null;

/** Recognise a corporate filter / proxy sitting in front of TMDB. */
function blockedError(detail) {
  const err = new Error(
    'api.themoviedb.org is being blocked on this network (corporate proxy or filter). ' +
    'Ask IT to allowlist api.themoviedb.org, or run this on a different network.'
  );
  err.status = 502;
  err.code = 'network_blocked';
  err.body = { detail };
  return err;
}

/** One attempt against TMDB with a chosen credential. */
async function tmdbOnce(endpoint, params, forceV3) {
  const { url, headers } = tmdbRequest(endpoint, params, forceV3);

  let r;
  try {
    r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    const cause = e.cause?.code || e.cause?.message || e.message;
    if (['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(cause)) {
      throw blockedError(cause);
    }
    if (String(cause).includes('CERT') || String(cause).includes('SELF_SIGNED')) {
      const err = new Error(
        'TLS certificate not trusted. This usually means a corporate proxy re-signs HTTPS. ' +
        'npm start already passes --use-system-ca; if it still fails, set ' +
        'NODE_EXTRA_CA_CERTS to your company root certificate.'
      );
      err.status = 502;
      err.code = 'tls_untrusted';
      err.body = { detail: cause };
      throw err;
    }
    const err = new Error(`Network error reaching TMDB: ${cause}`);
    err.status = 502;
    err.code = 'network';
    throw err;
  }

  const text = await r.text();

  // A block page is HTML; TMDB only ever sends JSON. Filters often prefix the
  // page with a comment, so look anywhere in the head of the body, and trust
  // the content-type too.
  const ctype = r.headers.get('content-type') || '';
  if (ctype.includes('text/html') || /<(!doctype|html|head|body)\b/i.test(text.slice(0, 600))) {
    throw blockedError(`HTTP ${r.status} HTML page from ${r.headers.get('server') || 'an intermediary'}`);
  }

  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
  return { ok: r.ok, status: r.status, data };
}

/**
 * Call TMDB, preferring the v4 token. If v4 is rejected but a v3 key is also
 * configured, retry with it - the two are issued separately, so one can be
 * revoked or mistyped while the other still works.
 */
async function tmdb(endpoint, params) {
  let res = await tmdbOnce(endpoint, params, false);

  const rejected = res.status === 401 || res.data?.status_code === 7;
  if (rejected && V4 && V3) {
    const viaV3 = await tmdbOnce(endpoint, params, true);
    if (viaV3.ok) {
      if (workingAuth !== 'v3-key') {
        console.log('  note: the v4 token was rejected; using the v3 api key instead.');
      }
      workingAuth = 'v3-key';
      return viaV3.data;
    }
    res = viaV3; // both rejected - report the v3 outcome
  }

  if (!res.ok) {
    const err = new Error(res.data?.status_message || `TMDB returned ${res.status}`);
    err.status = res.status;
    err.code = (res.status === 401 || res.data?.status_code === 7) ? 'bad_key' : 'tmdb_error';
    err.body = { ...res.data, triedV3Fallback: Boolean(V4 && V3) };
    throw err;
  }

  workingAuth = workingAuth || (V4 ? 'v4-token' : 'v3-key');
  return res.data;
}

/* ------------------------------------------------------------- api routes */

/**
 * TMDB release types:
 *   1 Premiere | 2 Theatrical (limited) | 3 Theatrical | 4 Digital | 5 Physical | 6 TV
 * "theatre" -> 2|3, "ott" -> 4|6 (digital + streaming/TV premieres)
 */
const RELEASE_TYPES = {
  theatre: '2|3',
  ott: '4|6',
  all: '',
};

async function handleDiscover(q) {
  const year = q.get('year') || '2026';
  const region = q.get('region') || DEFAULT_REGION;
  const kind = q.get('kind') || 'all';
  const page = Math.min(Math.max(Number(q.get('page')) || 1, 1), 500);
  const lang = q.get('lang') || '';
  const sort = q.get('sort') || 'popularity.desc';

  const params = {
    region,
    sort_by: sort,
    page,
    include_adult: 'false',
    language: 'en-US',
    'release_date.gte': `${year}-01-01`,
    'release_date.lte': `${year}-12-31`,
    'vote_count.gte': sort.startsWith('vote_average') ? 20 : undefined,
  };

  const rt = RELEASE_TYPES[kind] ?? '';
  if (rt) params.with_release_type = rt;
  if (lang) params.with_original_language = lang;

  const data = await tmdb('/discover/movie', params);
  return { ...data, _kind: kind };
}

async function handleSearch(q) {
  const query = (q.get('q') || '').trim();
  if (!query) return { page: 1, results: [], total_pages: 0, total_results: 0 };
  return tmdb('/search/movie', {
    query,
    page: Math.min(Math.max(Number(q.get('page')) || 1, 1), 500),
    include_adult: 'false',
    language: 'en-US',
    region: q.get('region') || DEFAULT_REGION,
  });
}

/**
 * Posters + backdrops for one movie.
 * No include_image_language filter on purpose: TMDB then returns art in every
 * language, which matters for Tamil/Telugu/Malayalam/Kannada titles whose
 * posters are not tagged en or hi.
 */
async function handleImages(id) {
  const data = await tmdb(`/movie/${id}/images`);
  const trim = (arr = []) =>
    arr
      .slice()
      .sort((a, b) => (b.vote_average - a.vote_average) || (b.width - a.width))
      .slice(0, 24)
      .map((i) => ({
        file_path: i.file_path,
        width: i.width,
        height: i.height,
        aspect_ratio: i.aspect_ratio,
        iso_639_1: i.iso_639_1,
      }));
  return { id, posters: trim(data.posters), backdrops: trim(data.backdrops), logos: trim(data.logos) };
}

/** Where a movie is streaming in the region - used to suggest the OTT platform. */
async function handleProviders(id, region) {
  const data = await tmdb(`/movie/${id}/watch/providers`);
  const r = data?.results?.[region] || {};
  const names = new Set();
  for (const key of ['flatrate', 'rent', 'buy', 'ads', 'free']) {
    for (const p of r[key] || []) names.add(p.provider_name);
  }
  return { id, region, providers: [...names] };
}

/** Proxy a TMDB image so it is served same-origin (keeps the canvas clean). */
async function handleImageProxy(q, res) {
  const file = q.get('path') || '';
  const size = q.get('size') || 'w500';

  if (!/^\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|svg|webp)$/i.test(file)) {
    return sendText(res, 400, 'bad image path');
  }
  if (!/^(w\d{2,4}|h\d{2,4}|original)$/.test(size)) {
    return sendText(res, 400, 'bad image size');
  }

  const upstream = await fetch(`${TMDB_IMG}/${size}${file}`);
  if (!upstream.ok || !upstream.body) {
    return sendText(res, upstream.status || 502, 'image fetch failed');
  }

  res.writeHead(200, {
    'content-type': upstream.headers.get('content-type') || 'image/jpeg',
    'cache-control': 'public, max-age=86400',
    'access-control-allow-origin': '*',
  });
  const buf = Buffer.from(await upstream.arrayBuffer());
  res.end(buf);
}

async function routeApi(pathname, q, res) {
  if (pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      hasKey: HAS_KEY,
      auth: V4 ? 'v4-token' : V3 ? 'v3-key' : 'none',
      workingAuth,
      region: DEFAULT_REGION,
      // one-way hashes: confirm which value a host holds, without revealing it
      credentials: {
        v4: V4 ? { length: V4.length, sha256: fingerprint(V4) } : null,
        v3: V3 ? { length: V3.length, sha256: fingerprint(V3) } : null,
      },
    });
  }

  if (!HAS_KEY) {
    return sendJson(res, 503, {
      error: 'no_api_key',
      message: 'No TMDB credential. Put TMDB_V4_TOKEN or TMDB_API_KEY in .env and restart.',
    });
  }

  if (pathname === '/api/discover') return sendJson(res, 200, await handleDiscover(q));
  if (pathname === '/api/search') return sendJson(res, 200, await handleSearch(q));
  if (pathname === '/api/languages') return sendJson(res, 200, await tmdb('/configuration/languages'));

  const imgMatch = pathname.match(/^\/api\/movie\/(\d+)\/images$/);
  if (imgMatch) return sendJson(res, 200, await handleImages(imgMatch[1]));

  const provMatch = pathname.match(/^\/api\/movie\/(\d+)\/providers$/);
  if (provMatch) return sendJson(res, 200, await handleProviders(provMatch[1], q.get('region') || DEFAULT_REGION));

  const movieMatch = pathname.match(/^\/api\/movie\/(\d+)$/);
  if (movieMatch) return sendJson(res, 200, await tmdb(`/movie/${movieMatch[1]}`, { language: 'en-US' }));

  return sendJson(res, 404, { error: 'not_found' });
}

/* ---------------------------------------------------------- static files */

async function serveStatic(pathname, res) {
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const full = path.join(PUBLIC_DIR, rel);

  // no escaping out of public/
  if (!full.startsWith(PUBLIC_DIR + path.sep) && full !== path.join(PUBLIC_DIR, 'index.html')) {
    return sendText(res, 403, 'forbidden');
  }

  try {
    const stat = await fsp.stat(full);
    if (stat.isDirectory()) return sendText(res, 404, 'not found');
    res.writeHead(200, {
      'content-type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    fs.createReadStream(full).pipe(res);
  } catch {
    sendText(res, 404, 'not found');
  }
}

/* -------------------------------------------------------------- listener */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname, searchParams } = url;

  try {
    if (pathname === '/img') return await handleImageProxy(searchParams, res);
    if (pathname.startsWith('/api/')) return await routeApi(pathname, searchParams, res);
    return await serveStatic(pathname, res);
  } catch (err) {
    console.error(`[${req.method}] ${pathname} ->`, err.message);
    sendJson(res, err.status || 500, {
      error: err.code || 'upstream',
      message: err.message,
      detail: err.body,
    });
  }
});

server.listen(PORT, () => {
  console.log(`\n  tixthng  ->  http://localhost:${PORT}\n`);
  if (!HAS_KEY) {
    console.log('  !  No TMDB credential found.');
    console.log('     Add TMDB_V4_TOKEN (or TMDB_API_KEY) to .env, then restart.');
    console.log('     Get one free at https://www.themoviedb.org/settings/api\n');
  } else {
    console.log(`  TMDB auth: ${V4 ? 'v4 read token' : 'v3 api key'}   region: ${DEFAULT_REGION}\n`);
  }
});
