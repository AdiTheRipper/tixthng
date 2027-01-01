# tixthng

A local movie-ticket generator. Browse 2026 releases from TMDB (theatres and
OTT, region IN), pick artwork, style a ticket, and export high-res PNGs.

![three templates](docs/templates.png)

## Setup

You need **Node 22.9+** (no `npm install` — there are zero dependencies).

1. Get a free TMDB credential at
   [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api).
2. Put it in `.env`:

   ```ini
   # either one works; the v4 token is preferred
   TMDB_V4_TOKEN=eyJhbGciOi...
   # TMDB_API_KEY=abc123...
   ```

3. Start it:

   ```bash
   npm start
   ```

4. Open <http://localhost:5174>.

`.env` is gitignored. Copy `.env.example` if you need a fresh template.
Without a credential the app still runs — you can add movies manually and
build tickets, you just can't browse TMDB.

## How it works

**1 · Movies** — 2026 releases for region IN, filterable by theatre vs OTT,
language and sort order, with search across all of TMDB. Click posters to
multi-select. Anything TMDB doesn't have, add with **+ Add manually**
(optionally with your own poster).

**2 · Artwork** — per movie, choose any TMDB poster or backdrop, or upload
your own image.

**3 · Tickets** — set title, tagline, cinema/OTT platform, date, time, seat,
screen, price, booking ref and footer note. For TMDB titles the real tagline
is filled in automatically (it never overwrites anything you typed).

Five templates × eight colour themes, with live preview:

| Template | Shape | Look |
|---|---|---|
| Classic Stub | 1200 × 480 | Poster panel, tear-off stub, barcode |
| Neon Nights | 1200 × 480 | Synthwave grid, glowing display type |
| Boarding Pass | 1200 × 480 | Paper stock, mono type, QR rail |
| Admit One | 1200 × 480 | Serif titling, poster strip, vertical barcode |
| Poster | 820 × 1340 | **Portrait** — full-bleed art over a paper stub |

The **artwork overlay** slider controls how strongly the art is washed —
it darkens the poster behind the title on *Poster*, and sets the faint
background texture on *Admit One*. **Apply look to all** copies the template,
colours and overlay across every ticket.

**Export** — one PNG, or **Download all** as a ZIP. Quality is 2×/3×/4× of the
template's logical size, so a 3× *Classic Stub* is 3600 × 1440 and a 3×
*Poster* is 2460 × 4020. The export menu shows the exact pixels.

## Deploying

The app needs a running Node process, because `server.js` holds the TMDB key
and proxies images. **GitHub Pages can't host it** — Pages serves static files
only. Push the repo to GitHub, then deploy from it.

### Render (recommended)

A [`render.yaml`](render.yaml) blueprint is included.

1. Push this repo to GitHub.
2. On [render.com](https://render.com): **New → Blueprint**, pick the repo.
3. Render reads `render.yaml` and prompts for `TMDB_V4_TOKEN` — paste it
   there. It's stored encrypted; `sync: false` keeps it out of git.
4. Deploy. Render injects `PORT`; the server already honours it.

The free plan sleeps after ~15 minutes idle, so the first hit wakes it
(~50 s). Any paid instance stays warm.

### Why not Vercel or Netlify?

Both run serverless functions, which cap a response at around 4.5 MB. The
`/img` proxy streams TMDB `original`-size artwork, and large backdrops can
exceed that — high-res export would break while everything else looked fine.
A persistent process has no such limit. Fly.io or Railway work equally well
if you prefer them; the start command is the same.

### Before you deploy publicly

Whoever opens the URL uses **your** TMDB key. TMDB's limits are generous and
`/img` only ever proxies `image.tmdb.org`, so the blast radius is small — but
if you'd rather not leave it open, keep the deploy private or put a password
in front of it.

## Troubleshooting

Run the built-in check first — it never prints your key:

```bash
npm run doctor
```

**`npm start` exits immediately / `EADDRINUSE`**
Another copy is already on the port. Either use it, or stop it:

```bash
# Windows
powershell -Command "Get-NetTCPConnection -LocalPort 5174 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }"
```

Or set a different `PORT` in `.env`.

**"This network is blocking api.themoviedb.org"**
A corporate web filter (Zscaler, Netskope, Blue Coat and friends) is
intercepting the API domain. `npm run doctor` names the filter. Ask IT to
allowlist `api.themoviedb.org`, or run the app on another network. Note that
`image.tmdb.org` is usually *not* blocked, so only browsing and search are
affected — **+ Add manually**, the editor and export all keep working.

**`UNABLE_TO_GET_ISSUER_CERT_LOCALLY` / TLS errors**
A proxy is re-signing HTTPS with a private root CA that Node doesn't ship.
`npm start` already passes `--use-system-ca` so Node uses the Windows trust
store. If it still fails, point Node at the CA file directly:

```bash
set NODE_EXTRA_CA_CERTS=C:\path\to\corp-root.pem
```

**TMDB rejected the key (401)**
`TMDB_V4_TOKEN` wants the v4 *API Read Access Token* (a long `eyJ…` JWT);
`TMDB_API_KEY` wants the 32-character v3 key. They are not interchangeable.
Restart the server after editing `.env`.

## Design notes

Two decisions are worth knowing about if you extend this.

**The TMDB key stays server-side.** `server.js` holds it and exposes a thin
proxy at `/api/*`. The browser never receives it.

**Images are proxied, and that's the CORS fix.** `/img?path=…&size=…` streams
TMDB images through our own origin. A cross-origin image silently *taints* a
canvas, and `toBlob()` on a tainted canvas throws — so posters would break
export. Serving them same-origin keeps the canvas clean.

**The preview and the export are the same code.** Tickets are drawn on a
canvas in a logical space set by the template (landscape stubs are
1200 × 480; *Poster* is portrait at 820 × 1340) with a pre-scaled context.
The preview renders at 1× and the export at 3×. What you see is exactly what
you get, with no HTML-to-image conversion step to disagree with the screen.

**Light templates pick a readable accent.** Some themes use a near-white
accent, which would disappear on the paper-stock templates. `paperAccent()`
measures relative luminance and substitutes or darkens, so the price never
turns invisible on white.

`public/js/zip.js` is a ~70-line store-only ZIP writer. PNGs are already
DEFLATE-compressed internally, so skipping compression costs nothing and
saves a dependency.

## Layout

```
server.js            TMDB proxy + image proxy + static files
render.yaml          deploy blueprint for Render
scripts/doctor.js    connectivity + credential check (npm run doctor)
public/
  index.html
  css/app.css
  js/
    app.js           step navigation, startup
    browse.js        step 1 - discover, search, multi-select
    art.js           step 2 - poster / backdrop / upload picker
    editor.js        step 3 - fields, live preview, export
    templates.js     canvas renderer, 5 templates, 8 themes
    store.js         selection + ticket state
    api.js           client for our own server
    images.js        image loading + cache
    zip.js           minimal ZIP writer
```

## Attribution

This product uses the TMDB API but is **not endorsed or certified by TMDB**.
Movie metadata and artwork are courtesy of
[The Movie Database](https://www.themoviedb.org/). The attribution and logo
are shown in the app footer and included in every exported ZIP.

Generated tickets are novelty items for personal use. They are not valid for
admission to anything.
