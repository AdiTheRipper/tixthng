/**
 * Connectivity check:  npm run doctor
 * Tells you whether the key is loaded and whether this network can reach TMDB.
 * Never prints the key itself.
 */
const V4 = (process.env.TMDB_V4_TOKEN || '').trim();
const V3 = (process.env.TMDB_API_KEY || '').trim();

const ok = (s) => `  \x1b[32mOK\x1b[0m    ${s}`;
const bad = (s) => `  \x1b[31mFAIL\x1b[0m  ${s}`;
const warn = (s) => `  \x1b[33mWARN\x1b[0m  ${s}`;

console.log('\n  tixthng doctor\n  ' + '-'.repeat(52) + '\n');

/* 1. credentials */
if (V4) console.log(ok(`TMDB_V4_TOKEN loaded (${V4.length} chars)`));
else if (V3) console.log(ok(`TMDB_API_KEY loaded (${V3.length} chars)`));
else console.log(bad('No TMDB credential found in .env'));

if (V4 && !V4.startsWith('ey')) console.log(warn('V4 token does not look like a JWT - is it the v3 key by mistake?'));
if (V3 && V3.length !== 32) console.log(warn(`V3 key is ${V3.length} chars; TMDB v3 keys are normally 32`));

/* 2. reachability */
async function probe(url, headers = {}) {
  const started = Date.now();
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    const text = await r.text();
    const server = r.headers.get('server') || '';
    const ctype = r.headers.get('content-type') || '';
    const isHtml = ctype.includes('text/html') || /<(!doctype|html|head|body)\b/i.test(text.slice(0, 600));
    return { status: r.status, ms: Date.now() - started, server, isHtml, text };
  } catch (e) {
    return { err: e.cause?.code || e.cause?.message || e.message, ms: Date.now() - started };
  }
}

const label = (r) => `${r.status}${r.server ? ` via ${r.server}` : ''} in ${r.ms}ms`;

(async () => {
  console.log('');

  const img = await probe('https://image.tmdb.org/t/p/w92/wwemzKWzjKYJFfCeiB57q3r4Bcm.png');
  if (img.status === 200) console.log(ok(`image.tmdb.org reachable (${label(img)}) - posters will work`));
  else console.log(bad(`image.tmdb.org: ${img.err || label(img)}`));

  const headers = V4
    ? { accept: 'application/json', authorization: `Bearer ${V4}` }
    : { accept: 'application/json' };
  const api = await probe(
    'https://api.themoviedb.org/3/configuration' + (!V4 && V3 ? `?api_key=${encodeURIComponent(V3)}` : ''),
    headers,
  );

  if (api.status === 200) {
    console.log(ok(`api.themoviedb.org reachable and key accepted (${label(api)})`));
    console.log('\n  All good - run  npm start\n');
    return;
  }

  if (api.isHtml || api.status === 403 || api.err === 'ECONNRESET' || api.err === 'ETIMEDOUT') {
    const who = api.server || 'a proxy or filter';
    console.log(bad(`api.themoviedb.org is BLOCKED on this network (${api.err || label(api)})`));
    console.log(`\n  A filter (${who}) is intercepting requests to api.themoviedb.org.`);
    console.log('  The image CDN is allowed, so only movie *browsing* is affected.\n');
    console.log('  Options:');
    console.log('    1. Ask IT to allowlist  api.themoviedb.org  (and image.tmdb.org).');
    console.log('    2. Run this on a network without the filter.');
    console.log('    3. Use the app as-is: "+ Add manually" and your own images still work.\n');
    return;
  }

  if (api.status === 401) {
    console.log(bad('api.themoviedb.org reachable but the key was REJECTED (401).'));
    console.log('\n  Check you used the v4 "API Read Access Token" for TMDB_V4_TOKEN,');
    console.log('  or the 32-char v3 key for TMDB_API_KEY - they are not interchangeable.\n');
    return;
  }

  if (String(api.err || '').includes('CERT')) {
    console.log(bad(`TLS certificate not trusted: ${api.err}`));
    console.log('\n  A proxy is re-signing HTTPS. npm start passes --use-system-ca already.');
    console.log('  If it still fails, export your company root CA and set:');
    console.log('    NODE_EXTRA_CA_CERTS=C:\\path\\to\\corp-root.pem\n');
    return;
  }

  console.log(bad(`api.themoviedb.org: ${api.err || label(api)}`));
  console.log('');
})();
