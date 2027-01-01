/**
 * Canvas ticket renderer.
 *
 * Everything is drawn in a fixed logical space (W x H) and the context is
 * pre-scaled, so the same code produces the on-screen preview and the
 * high-res export. Preview === export, always.
 */

/**
 * Tickets are drawn in a logical space that varies by template: landscape
 * stubs are 1200x480, the poster template is portrait. W/H are set by
 * renderTicket before drawing, so every helper below reads the live size.
 */
const LANDSCAPE = { w: 1200, h: 480 };
export const SIZES = {
  stub: LANDSCAPE,
  neon: LANDSCAPE,
  boarding: LANDSCAPE,
  admitone: LANDSCAPE,
  poster: { w: 820, h: 1340 },
};
export const sizeOf = (templateId) => SIZES[templateId] || LANDSCAPE;

let W = LANDSCAPE.w;
let H = LANDSCAPE.h;

/* ──────────────────────────────── themes ──────────────────────────────── */

export const THEMES = [
  { id: 'rose',   name: 'Rose Noir',   bg:'#14080f', bg2:'#2b0f1d', ink:'#fff4f7', dim:'#c98ea3', accent:'#ff3d6e', accent2:'#ffd166', paper:'#fff1f5' },
  { id: 'cyan',   name: 'Cyber Cyan',  bg:'#04151c', bg2:'#07303d', ink:'#eafdff', dim:'#7fc4d4', accent:'#00e5ff', accent2:'#b4ff3d', paper:'#edfdff' },
  { id: 'violet', name: 'Ultraviolet', bg:'#120a24', bg2:'#281049', ink:'#f4efff', dim:'#a394c9', accent:'#a855f7', accent2:'#22d3ee', paper:'#f6f2ff' },
  { id: 'amber',  name: 'Golden Hour', bg:'#1a1004', bg2:'#3a2307', ink:'#fff8ec', dim:'#cfa772', accent:'#ffb020', accent2:'#ff5e3a', paper:'#fff6e8' },
  { id: 'mint',  name: 'Mint Chip',    bg:'#04180f', bg2:'#08341f', ink:'#ecfff5', dim:'#7dc7a3', accent:'#2fe08a', accent2:'#ffe14d', paper:'#edfff6' },
  { id: 'mono',  name: 'Newsprint',    bg:'#111111', bg2:'#242424', ink:'#fafafa', dim:'#9c9c9c', accent:'#f5f5f5', accent2:'#ff4d4d', paper:'#f7f5f0' },
  { id: 'blood', name: 'Grindhouse',   bg:'#1b0404', bg2:'#3d0808', ink:'#fff0ee', dim:'#c08a84', accent:'#ff2400', accent2:'#ffc300', paper:'#fff2ef' },
  { id: 'ice',   name: 'Arctic',       bg:'#060d18', bg2:'#112236', ink:'#f0f7ff', dim:'#8aa4c2', accent:'#5b9dff', accent2:'#e0f2ff', paper:'#f2f8ff' },
];

export const TEMPLATES = [
  { id: 'stub',     name: 'Classic Stub' },
  { id: 'neon',     name: 'Neon Nights' },
  { id: 'boarding', name: 'Boarding Pass' },
  { id: 'admitone', name: 'Admit One' },
  { id: 'poster',   name: 'Poster' },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

/* ─────────────────────────────── font loading ─────────────────────────── */

const FONT_SPECS = [
  '400 16px "Bebas Neue"', '400 64px "Bebas Neue"',
  '700 16px "Playfair Display"', '400 16px "Playfair Display"',
  'italic 400 16px "Playfair Display"',
  '400 16px "Space Mono"', '700 16px "Space Mono"',
  '300 16px Outfit', '400 16px Outfit', '600 16px Outfit', '800 16px Outfit',
];

let fontsReady = null;
export function ensureFonts() {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    if (!document.fonts) return;
    await Promise.allSettled(FONT_SPECS.map((s) => document.fonts.load(s, 'ABCabc123')));
    await document.fonts.ready;
  })();
  return fontsReady;
}

const display = (size, weight = 400) => `${weight} ${size}px "Bebas Neue", Impact, "Haettenschweiler", sans-serif`;
const mono = (size, weight = 400) => `${weight} ${size}px "Space Mono", "Courier New", monospace`;
const sans = (size, weight = 400) => `${weight} ${size}px Outfit, "Segoe UI", system-ui, sans-serif`;
const serif = (size, weight = 700) => `${weight} ${size}px "Playfair Display", Georgia, "Times New Roman", serif`;
const serifItalic = (size) => `italic 400 ${size}px "Playfair Display", Georgia, serif`;

/* ──────────────────────────────── helpers ─────────────────────────────── */

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Draw an image covering the rect (object-fit: cover), clipped. */
function drawCover(ctx, image, x, y, w, h, radius = 0) {
  if (!image) return false;
  ctx.save();
  if (radius) roundRect(ctx, x, y, w, h, radius);
  else { ctx.beginPath(); ctx.rect(x, y, w, h); }
  ctx.clip();
  const iw = image.naturalWidth || image.width;
  const ih = image.naturalHeight || image.height;
  if (!iw || !ih) { ctx.restore(); return false; }
  const s = Math.max(w / iw, h / ih);
  const dw = iw * s, dh = ih * s;
  ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
  return true;
}

/** Shrink text until it fits maxWidth (never below minSize). */
function fitText(ctx, text, maxWidth, startSize, fontFn, minSize = 10) {
  let size = startSize;
  while (size > minSize) {
    ctx.font = fontFn(size);
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  ctx.font = fontFn(size);
  return size;
}

/** Word-wrap into at most maxLines, ellipsising the last one. */
function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else line = test;
  }
  if (lines.length < maxLines && line) lines.push(line);
  if (lines.length === maxLines) {
    let last = lines[maxLines - 1];
    if (words.join(' ') !== lines.join(' ')) {
      while (last && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
      lines[maxLines - 1] = last.replace(/\s+$/, '') + '…';
    }
  }
  return lines;
}

/** Simple deterministic hash -> seeded PRNG, so barcodes are stable per code. */
function seeded(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function barcode(ctx, x, y, w, h, seedStr, color) {
  const rnd = seeded(seedStr || 'TIX');
  ctx.save();
  ctx.fillStyle = color;
  let cx = x;
  while (cx < x + w) {
    const bw = 1 + Math.floor(rnd() * 4);
    if (rnd() > 0.34) ctx.fillRect(cx, y, bw, h);
    cx += bw + 1 + Math.floor(rnd() * 3);
  }
  ctx.restore();
}

/** Fake-QR block - decorative, deterministic. */
function qrBlock(ctx, x, y, size, seedStr, fg, bg) {
  const n = 11, cell = size / n;
  const rnd = seeded('qr' + seedStr);
  ctx.save();
  ctx.fillStyle = bg;
  roundRect(ctx, x, y, size, size, 4); ctx.fill();
  ctx.fillStyle = fg;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      // leave the three finder corners clear - they are drawn as eyes below
      const inFinder = (r < 4 && c < 4) || (r < 4 && c > n - 5) || (r > n - 5 && c < 4);
      if (inFinder) continue;
      if (rnd() > 0.52) ctx.fillRect(x + c * cell, y + r * cell, cell * 0.92, cell * 0.92);
    }
  }
  // three finder eyes
  const eye = (ex, ey) => {
    ctx.fillStyle = fg;
    ctx.fillRect(ex, ey, cell * 3, cell * 3);
    ctx.fillStyle = bg;
    ctx.fillRect(ex + cell * 0.6, ey + cell * 0.6, cell * 1.8, cell * 1.8);
    ctx.fillStyle = fg;
    ctx.fillRect(ex + cell, ey + cell, cell, cell);
  };
  eye(x + cell * 0.4, y + cell * 0.4);
  eye(x + size - cell * 3.4, y + cell * 0.4);
  eye(x + cell * 0.4, y + size - cell * 3.4);
  ctx.restore();
}

/**
 * Perforation: a dashed tear line plus half-circle notches bitten out of the
 * edges. Each notch is filled with whatever colour sits behind it, so it reads
 * as a hole rather than a blob - templates pass their own band colours.
 */
function perforate(ctx, x, opts = {}) {
  const {
    dashColor = '#888',
    topFill = null,
    bottomFill = null,
    yTop = 26,
    yBottom = H - 26,
  } = opts;

  ctx.save();
  ctx.strokeStyle = dashColor;
  ctx.globalAlpha = 0.5;
  ctx.setLineDash([9, 9]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, yTop);
  ctx.lineTo(x, yBottom);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  if (topFill) { ctx.fillStyle = topFill; ctx.beginPath(); ctx.arc(x, 0, 17, 0, Math.PI * 2); ctx.fill(); }
  if (bottomFill) { ctx.fillStyle = bottomFill; ctx.beginPath(); ctx.arc(x, H, 17, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

let grainPattern = null;
function applyGrain(ctx, alpha = 0.055) {
  if (!grainPattern) {
    const n = document.createElement('canvas');
    n.width = n.height = 160;
    const nc = n.getContext('2d');
    const img = nc.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 120 + Math.random() * 135;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    nc.putImageData(img, 0, 0);
    grainPattern = ctx.createPattern(n, 'repeat');
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = grainPattern;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

function vignette(ctx, strength = 0.5) {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, W * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.save(); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
}

function label(ctx, text, x, y, color, size = 11) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = sans(size, 700);
  ctx.letterSpacing = '0.14em';
  ctx.fillText(String(text).toUpperCase(), x, y);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

function value(ctx, text, x, y, color, size = 22, fontFn = sans, weight = 600) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = fontFn(size, weight);
  ctx.fillText(text || '—', x, y);
  ctx.restore();
}

/* ─────────────────────────── field formatting ─────────────────────────── */

const MONTHS = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const DAYS = ['SUN','MON','TUE','WED','THU','FRI','SAT'];

function parseDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

function fmtDate(iso) {
  const d = parseDate(iso);
  if (!d) return '—';
  return `${DAYS[d.getDay()]} ${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function fmtDateShort(iso) {
  const d = parseDate(iso);
  if (!d) return '—';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]}`;
}
function fmtTime(t) {
  if (!t) return '—';
  const [hh, mm] = t.split(':').map(Number);
  if (Number.isNaN(hh)) return t;
  const ap = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm || 0).padStart(2, '0')} ${ap}`;
}

/* ────────────────────────────── template 1 ────────────────────────────── */
/* Classic Stub - poster panel, body, tear-off stub with rotated type.      */

function drawStub(ctx, t, theme, image) {
  const POSTER_W = 336;
  const STUB_X = 944;

  // body
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, theme.bg2);
  g.addColorStop(1, theme.bg);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // poster panel
  const hasArt = drawCover(ctx, image, 0, 0, POSTER_W, H);
  if (!hasArt) {
    ctx.fillStyle = theme.bg2;
    ctx.fillRect(0, 0, POSTER_W, H);
    ctx.save();
    ctx.fillStyle = theme.dim; ctx.globalAlpha = 0.5;
    ctx.font = display(40); ctx.textAlign = 'center';
    ctx.fillText('NO ARTWORK', POSTER_W / 2, H / 2);
    ctx.restore();
  }
  // fade poster into the body
  const fade = ctx.createLinearGradient(POSTER_W - 90, 0, POSTER_W, 0);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, theme.bg2);
  ctx.fillStyle = fade;
  ctx.fillRect(POSTER_W - 90, 0, 90, H);

  // accent rule down the poster edge
  ctx.fillStyle = theme.accent;
  ctx.fillRect(POSTER_W - 4, 0, 4, H);

  const x = POSTER_W + 42;
  const bodyW = STUB_X - x - 44;

  label(ctx, 'Admit one · e-ticket', x, 52, theme.accent, 12);

  // title - measure at the big size, drop a step if it needs two lines
  ctx.textAlign = 'left';
  ctx.font = display(74);
  const tSize = wrapLines(ctx, t.title, bodyW, 2).length > 1 ? 58 : 74;
  ctx.font = display(tSize);
  ctx.fillStyle = theme.ink;
  let ty = 112;
  for (const ln of wrapLines(ctx, t.title, bodyW, 2)) { ctx.fillText(ln, x, ty); ty += tSize * 0.86; }

  // venue
  ctx.save();
  ctx.fillStyle = theme.dim;
  fitText(ctx, t.venue || 'Venue not set', bodyW, 22, (s) => sans(s, 400));
  ctx.fillText(t.venue || 'Venue not set', x, ty + 14);
  ctx.restore();

  // divider
  ctx.save();
  ctx.strokeStyle = theme.dim; ctx.globalAlpha = 0.28; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x, 258); ctx.lineTo(x + bodyW, 258); ctx.stroke();
  ctx.restore();

  // field row
  const cols = [
    ['Date', fmtDate(t.date)],
    ['Time', fmtTime(t.time)],
    ['Screen', t.screen || '—'],
  ];
  let cx = x;
  const colW = bodyW / 3;
  for (const [k, v] of cols) {
    label(ctx, k, cx, 292, theme.dim, 10.5);
    ctx.fillStyle = theme.ink;
    fitText(ctx, v, colW - 16, 23, (s) => sans(s, 600));
    ctx.fillText(v, cx, 326);
    cx += colW;
  }

  if (t.price) {
    ctx.save();
    ctx.textAlign = 'right';
    label(ctx, 'Price', x + bodyW, 292, theme.dim, 10.5);
    ctx.fillStyle = theme.accent2;
    ctx.font = sans(23, 700);
    ctx.fillText(t.price, x + bodyW, 326);
    ctx.restore();
  }

  // dotted rule, then the footer line
  ctx.save();
  ctx.strokeStyle = theme.dim; ctx.globalAlpha = 0.22;
  ctx.setLineDash([2, 6]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, 370); ctx.lineTo(x + bodyW, 370); ctx.stroke();
  ctx.restore();

  if (t.code) {
    label(ctx, 'Booking ref', x, 404, theme.dim, 10.5);
    ctx.save();
    ctx.fillStyle = theme.ink;
    ctx.font = mono(16, 700);
    ctx.fillText(t.code, x, 430);
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.dim; ctx.globalAlpha = 0.85;
  ctx.font = sans(13, 300);
  ctx.fillText(t.note || '', x + bodyW, 430);
  ctx.restore();

  perforate(ctx, STUB_X, { dashColor: theme.dim, topFill: theme.bg, bottomFill: theme.bg });

  // ── stub ──
  ctx.save();
  ctx.fillStyle = theme.accent;
  ctx.globalAlpha = 0.1;
  ctx.fillRect(STUB_X, 0, W - STUB_X, H);
  ctx.restore();

  const sMid = STUB_X + (W - STUB_X) / 2;

  ctx.save();
  ctx.textAlign = 'center';
  label(ctx, 'Seat', sMid, 62, theme.dim, 10.5);
  ctx.fillStyle = theme.accent;
  fitText(ctx, t.seat || '—', W - STUB_X - 36, 62, (s) => display(s));
  ctx.fillText(t.seat || '—', sMid, 124);

  ctx.fillStyle = theme.dim;
  ctx.font = mono(12);
  ctx.fillText(fmtDateShort(t.date), sMid, 160);
  ctx.fillText(fmtTime(t.time), sMid, 180);
  ctx.restore();

  barcode(ctx, STUB_X + 28, 208, W - STUB_X - 56, 92, t.code + t.seat, theme.ink);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = theme.dim;
  ctx.font = mono(11);
  ctx.letterSpacing = '0.08em';
  ctx.fillText(t.code || '', sMid, 322);
  ctx.restore();

  // rotated vertical word
  ctx.save();
  ctx.translate(sMid, 414);
  ctx.fillStyle = theme.ink;
  ctx.globalAlpha = 0.85;
  ctx.textAlign = 'center';
  ctx.font = display(30);
  ctx.letterSpacing = '0.22em';
  ctx.fillText('CINEMA', 0, 0);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

/* ────────────────────────────── template 2 ────────────────────────────── */
/* Neon Nights - backdrop bleed, perspective grid, glowing display type.    */

function drawNeon(ctx, t, theme, image) {
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // backdrop, darkened
  if (drawCover(ctx, image, 0, 0, W, H)) {
    ctx.save();
    ctx.fillStyle = theme.bg;
    ctx.globalAlpha = 0.6;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // sun-gradient wash from the bottom
  const wash = ctx.createLinearGradient(0, H, 0, H * 0.18);
  wash.addColorStop(0, theme.bg);
  wash.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  wash.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, W, H);

  // perspective grid
  ctx.save();
  ctx.strokeStyle = theme.accent;
  ctx.globalAlpha = 0.33;
  ctx.lineWidth = 1.4;
  const horizon = 318;
  for (let i = -9; i <= 9; i++) {
    ctx.beginPath();
    ctx.moveTo(W / 2 + i * 26, horizon);
    ctx.lineTo(W / 2 + i * 300, H + 40);
    ctx.stroke();
  }
  for (let i = 0, y = horizon; y < H + 30; i++) {
    y = horizon + Math.pow(i, 2.05) * 1.5;
    ctx.globalAlpha = 0.3 - i * 0.012;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
  }
  ctx.restore();

  // horizon glow
  ctx.save();
  const hg = ctx.createLinearGradient(0, horizon - 40, 0, horizon + 6);
  hg.addColorStop(0, 'rgba(0,0,0,0)');
  hg.addColorStop(1, theme.accent);
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = hg;
  ctx.fillRect(0, horizon - 40, W, 46);
  ctx.restore();

  // double neon frame
  ctx.save();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = theme.accent;
  ctx.shadowBlur = 16;
  roundRect(ctx, 20, 20, W - 40, H - 40, 12); ctx.stroke();
  ctx.globalAlpha = 0.55;
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1;
  roundRect(ctx, 30, 30, W - 60, H - 60, 8); ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'center';

  // kicker
  ctx.save();
  ctx.fillStyle = theme.accent2;
  ctx.font = sans(13, 800);
  ctx.letterSpacing = '0.4em';
  ctx.fillText('★  NOW  SHOWING  ★', W / 2, 78);
  ctx.letterSpacing = '0px';
  ctx.restore();

  // glowing title
  const titleMax = W - 180;
  ctx.font = display(96);
  let size = 96;
  let lines = wrapLines(ctx, t.title, titleMax, 2);
  if (lines.length > 1) { size = 66; ctx.font = display(size); lines = wrapLines(ctx, t.title, titleMax, 2); }
  else size = fitText(ctx, t.title, titleMax, 96, (s) => display(s), 40);

  let ty = lines.length > 1 ? 152 : 168;
  for (const ln of lines) {
    ctx.save();
    ctx.shadowColor = theme.accent;
    ctx.shadowBlur = 26;
    ctx.fillStyle = theme.ink;
    ctx.fillText(ln, W / 2, ty);
    ctx.shadowBlur = 12;
    ctx.fillText(ln, W / 2, ty);
    ctx.restore();
    ty += size * 0.88;
  }

  // venue
  ctx.save();
  ctx.fillStyle = theme.accent2;
  fitText(ctx, (t.venue || 'VENUE NOT SET').toUpperCase(), W - 260, 21, (s) => sans(s, 600));
  ctx.letterSpacing = '0.16em';
  ctx.fillText((t.venue || 'VENUE NOT SET').toUpperCase(), W / 2, ty + 16);
  ctx.letterSpacing = '0px';
  ctx.restore();

  // stat strip
  const items = [
    ['Date', fmtDateShort(t.date)],
    ['Time', fmtTime(t.time)],
    ['Seat', t.seat || '—'],
    ['Screen', t.screen || '—'],
  ];
  if (t.price) items.push(['Price', t.price]);

  const stripY = 338;
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.globalAlpha = 0.5;
  roundRect(ctx, 52, stripY, W - 104, 76, 10);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = theme.accent;
  ctx.globalAlpha = 0.45;
  roundRect(ctx, 52, stripY, W - 104, 76, 10);
  ctx.stroke();
  ctx.restore();

  const slot = (W - 104) / items.length;
  items.forEach(([k, v], i) => {
    const cx = 52 + slot * i + slot / 2;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = theme.dim;
    ctx.font = sans(10, 700);
    ctx.letterSpacing = '0.18em';
    ctx.fillText(k.toUpperCase(), cx, stripY + 26);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = theme.ink;
    fitText(ctx, v, slot - 20, 26, (s) => display(s), 13);
    ctx.fillText(v, cx, stripY + 58);
    ctx.restore();
    if (i < items.length - 1) {
      ctx.save();
      ctx.strokeStyle = theme.accent; ctx.globalAlpha = 0.3;
      ctx.beginPath();
      ctx.moveTo(52 + slot * (i + 1), stripY + 16);
      ctx.lineTo(52 + slot * (i + 1), stripY + 60);
      ctx.stroke();
      ctx.restore();
    }
  });

  // corner code + note
  // footer sits inside the inner neon frame, not on top of it
  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = theme.dim;
  ctx.font = mono(11);
  ctx.fillText(t.code || '', 60, 442);
  ctx.textAlign = 'right';
  ctx.fillText((t.note || '').slice(0, 46), W - 60, 442);
  ctx.restore();
}

/* ────────────────────────────── template 3 ────────────────────────────── */
/* Boarding Pass - paper stock, mono type, window art, barcode rail.        */

function drawBoarding(ctx, t, theme, image) {
  const paper = theme.paper;
  const inkD = '#14161c';
  const inkM = '#5b6170';

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  // header band
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, 92);
  ctx.fillStyle = theme.accent;
  ctx.fillRect(0, 92, W, 5);

  ctx.save();
  ctx.fillStyle = theme.ink;
  ctx.font = display(40);
  ctx.letterSpacing = '0.12em';
  ctx.fillText('BOARDING PASS', 40, 60);
  ctx.letterSpacing = '0px';
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillStyle = theme.accent2;
  ctx.font = mono(13, 700);
  ctx.fillText(`REF ${t.code || '—'}`, W - 40, 44);
  ctx.fillStyle = theme.dim;
  ctx.font = mono(11);
  ctx.fillText('CLASS: PREMIUM', W - 40, 68);
  ctx.restore();

  // art window
  const aw = 230, ah = 300, ax = 40, ay = 128;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.22)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#ddd';
  roundRect(ctx, ax, ay, aw, ah, 6);
  ctx.fill();
  ctx.restore();
  if (!drawCover(ctx, image, ax, ay, aw, ah, 6)) {
    ctx.save();
    ctx.fillStyle = '#c8c8c8';
    roundRect(ctx, ax, ay, aw, ah, 6); ctx.fill();
    ctx.fillStyle = '#8b8b8b';
    ctx.font = sans(13, 600); ctx.textAlign = 'center';
    ctx.fillText('NO ARTWORK', ax + aw / 2, ay + ah / 2);
    ctx.restore();
  }

  const x = ax + aw + 36;
  const right = 840;
  const bodyW = right - x;

  // passenger / title
  label(ctx, 'Feature presentation', x, 152, inkM, 10.5);
  ctx.save();
  ctx.fillStyle = inkD;
  ctx.textAlign = 'left';
  ctx.font = display(52);
  let lines = wrapLines(ctx, t.title.toUpperCase(), bodyW, 2);
  const s = lines.length > 1 ? 40 : 52;
  ctx.font = display(s);
  lines = wrapLines(ctx, t.title.toUpperCase(), bodyW, 2);
  let ty = 196;
  for (const ln of lines) { ctx.fillText(ln, x, ty); ty += s * 0.88; }
  ctx.restore();

  label(ctx, 'Screening at', x, ty + 22, inkM, 10.5);
  ctx.save();
  ctx.fillStyle = inkD;
  fitText(ctx, t.venue || 'Venue not set', bodyW, 20, (s2) => sans(s2, 600));
  ctx.fillText(t.venue || 'Venue not set', x, ty + 46);
  ctx.restore();

  // dotted rule
  ctx.save();
  ctx.strokeStyle = inkM; ctx.globalAlpha = 0.35;
  ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, 322); ctx.lineTo(right, 322); ctx.stroke();
  ctx.restore();

  // grid of fields
  const fields = [
    ['Date', fmtDate(t.date)],
    ['Time', fmtTime(t.time)],
    ['Seat', t.seat || '—'],
    ['Screen', t.screen || '—'],
  ];
  const cw = bodyW / 4;
  fields.forEach(([k, v], i) => {
    const fx = x + cw * i;
    label(ctx, k, fx, 352, inkM, 10);
    ctx.save();
    ctx.fillStyle = inkD;
    fitText(ctx, v, cw - 14, 21, (s2) => mono(s2, 700), 9);
    ctx.fillText(v, fx, 380);
    ctx.restore();
  });

  ctx.save();
  ctx.fillStyle = inkM;
  ctx.font = sans(12, 300);
  ctx.fillText(t.note || '', x, 418);
  ctx.restore();

  // tear-off rail
  // tear line starts below the header band; the top notch takes the band's
  // colour so it reads as part of the header instead of a white blob
  perforate(ctx, right + 26, {
    dashColor: inkM,
    topFill: theme.bg,
    bottomFill: paper,
    yTop: 112,
  });

  const railX = right + 26;
  ctx.save();
  ctx.fillStyle = theme.bg;
  ctx.globalAlpha = 0.045;
  ctx.fillRect(railX, 97, W - railX, H - 97);
  ctx.restore();

  const rMid = railX + (W - railX) / 2;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = inkM;
  ctx.font = sans(10, 700);
  ctx.letterSpacing = '0.2em';
  ctx.fillText('SEAT', rMid, 140);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = theme.accent;
  fitText(ctx, t.seat || '—', W - railX - 34, 58, (s2) => display(s2), 20);
  ctx.fillText(t.seat || '—', rMid, 194);
  ctx.restore();

  qrBlock(ctx, rMid - 54, 212, 108, t.code + t.title, inkD, paper);

  if (t.price) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = inkM;
    ctx.font = sans(10, 700);
    ctx.letterSpacing = '0.2em';
    ctx.fillText('PAID', rMid, 352);
    ctx.letterSpacing = '0px';
    ctx.fillStyle = inkD;
    fitText(ctx, t.price, W - railX - 34, 24, (s2) => mono(s2, 700), 11);
    ctx.fillText(t.price, rMid, 378);
    ctx.restore();
  }

  barcode(ctx, railX + 22, 398, W - railX - 44, 42, (t.code || '') + t.seat, inkD);

  // edge nibbles along the top/bottom for that printed-stock feel
  ctx.save();
  ctx.fillStyle = theme.bg;
  ctx.globalAlpha = 0.1;
  for (let i = 0; i < W; i += 24) ctx.fillRect(i, H - 3, 12, 3);
  ctx.restore();
}

/* ───────────────────────────── shared bits ───────────────────────────── */

/** Horizontal tear line, for templates that split top/bottom. */
function perforateH(ctx, y, { dashColor = '#888', leftFill = null, rightFill = null } = {}) {
  ctx.save();
  ctx.strokeStyle = dashColor;
  ctx.globalAlpha = 0.45;
  ctx.setLineDash([9, 9]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(26, y);
  ctx.lineTo(W - 26, y);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  if (leftFill) { ctx.fillStyle = leftFill; ctx.beginPath(); ctx.arc(0, y, 17, 0, Math.PI * 2); ctx.fill(); }
  if (rightFill) { ctx.fillStyle = rightFill; ctx.beginPath(); ctx.arc(W, y, 17, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

/** Relative luminance, 0 (black) to 1 (white). */
function luminance(hex) {
  const h = String(hex).replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const v = parseInt(n, 16);
  const r = ((v >> 16) & 255) / 255, g = ((v >> 8) & 255) / 255, b = (v & 255) / 255;
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function scale(hex, f) {
  const h = String(hex).replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const v = parseInt(n, 16);
  const ch = [(v >> 16) & 255, (v >> 8) & 255, v & 255]
    .map((c) => Math.max(0, Math.min(255, Math.round(c * f))));
  return '#' + ch.map((c) => c.toString(16).padStart(2, '0')).join('');
}

/**
 * An accent that is actually readable on a light stock. Some themes (Newsprint,
 * Arctic) use a near-white accent, which would otherwise render the price and
 * the "ADMIT ONE" line invisible on paper.
 */
function paperAccent(theme) {
  const candidates = [theme.accent, theme.accent2];
  for (const c of candidates) if (luminance(c) < 0.5) return c;
  let c = theme.accent;
  for (let i = 0; i < 8 && luminance(c) > 0.32; i++) c = scale(c, 0.7);
  return c;
}

/** "H-14" -> { row: 'H', seat: '14' }; anything else goes through whole. */
function splitSeat(seat) {
  const m = String(seat || '').trim().match(/^([A-Za-z]{1,2})\s*[-\s]?\s*(\d{1,3})$/);
  return m ? { row: m[1].toUpperCase(), seat: m[2] } : { row: '', seat: String(seat || '') };
}

/** Small decorative film-strip mark. */
function filmStrip(ctx, x, y, w, h, color, alpha = 0.1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, 4);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  const holeW = w * 0.1, holeH = h * 0.12;
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(x + w * 0.06, y + h * (0.12 + i * 0.22), holeW, holeH);
    ctx.fillRect(x + w - w * 0.06 - holeW, y + h * (0.12 + i * 0.22), holeW, holeH);
  }
  ctx.fillRect(x + w * 0.26, y + h * 0.16, w * 0.48, h * 0.28);
  ctx.fillRect(x + w * 0.26, y + h * 0.56, w * 0.48, h * 0.28);
  ctx.restore();
}

/** Label above value, as both new templates lay them out. */
function field(ctx, k, v, x, labelY, inkLabel, inkValue, maxW, valueSize = 22) {
  label(ctx, k, x, labelY, inkLabel, 10);
  ctx.save();
  ctx.fillStyle = inkValue;
  fitText(ctx, v || '—', maxW, valueSize, (sz) => sans(sz, 700), 10);
  ctx.fillText(v || '—', x, labelY + valueSize * 1.45);
  ctx.restore();
}

/* ────────────────────────────── template 4 ────────────────────────────── */
/* Admit One - printed paper stock, serif titling, poster strip + barcode.  */

function drawAdmitOne(ctx, t, theme, image) {
  const paper = theme.paper;
  const inkD = '#16181f';
  const inkM = '#7b8190';
  const POSTER_X = 944;
  const TEAR_X = 918;
  const accent = paperAccent(theme);
  const overlay = typeof t.overlay === 'number' ? t.overlay : 0.1;

  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  // the artwork again, very faint, as a background wash
  if (image && overlay > 0) {
    ctx.save();
    ctx.globalAlpha = Math.min(overlay, 0.6);
    drawCover(ctx, image, 0, 0, TEAR_X, H);
    ctx.restore();
  }

  // warm paper tint over it so text stays readable
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, TEAR_X, H);
  ctx.restore();

  const x = 56;
  const bodyW = TEAR_X - x - 60;

  ctx.save();
  ctx.fillStyle = accent;
  ctx.font = sans(11, 800);
  ctx.letterSpacing = '0.3em';
  ctx.fillText('ADMIT ONE', x, 56);
  ctx.letterSpacing = '0px';
  ctx.restore();

  filmStrip(ctx, TEAR_X - 96, 28, 54, 40, inkD, 0.12);

  // title
  ctx.save();
  ctx.fillStyle = inkD;
  ctx.font = serif(46);
  const tSize = wrapLines(ctx, t.title, bodyW, 2).length > 1 ? 38 : 46;
  ctx.font = serif(tSize);
  let ty = 126;
  for (const ln of wrapLines(ctx, t.title, bodyW, 2)) { ctx.fillText(ln, x, ty); ty += tSize * 1.12; }
  ctx.restore();

  if (t.tagline) {
    ctx.save();
    ctx.fillStyle = inkM;
    fitText(ctx, t.tagline, bodyW, 18, (sz) => serifItalic(sz), 11);
    ctx.fillText(t.tagline, x, ty + 6);
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = inkM; ctx.globalAlpha = 0.3;
  ctx.setLineDash([2, 6]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, 258); ctx.lineTo(x + bodyW, 258); ctx.stroke();
  ctx.restore();

  const { row, seat } = splitSeat(t.seat);
  const col = bodyW / 3;
  const r1 = [['Date', fmtDate(t.date)], ['Time', fmtTime(t.time)], ['Cinema', t.venue || '—']];
  const r2 = [['Row', row || '—'], ['Seat', seat || '—'], ['Price', t.price || '—']];

  r1.forEach(([k, v], i) => field(ctx, k, v, x + col * i, 296, inkM, inkD, col - 18, 21));
  r2.forEach(([k, v], i) => field(ctx, k, v, x + col * i, 380, inkM, i === 2 ? accent : inkD, col - 18, 21));

  if (t.note) {
    ctx.save();
    ctx.fillStyle = inkM; ctx.globalAlpha = 0.8;
    ctx.font = sans(11, 300);
    ctx.fillText(t.note, x, 452);
    ctx.restore();
  }

  // vertical barcode in the gutter
  ctx.save();
  ctx.translate(TEAR_X - 34, H / 2);
  ctx.rotate(-Math.PI / 2);
  barcode(ctx, -150, -13, 300, 26, (t.code || '') + t.seat, inkD);
  ctx.restore();

  perforate(ctx, TEAR_X, { dashColor: inkM, topFill: paper, bottomFill: paper });

  // poster strip
  if (!drawCover(ctx, image, POSTER_X, 0, W - POSTER_X, H)) {
    ctx.save();
    ctx.fillStyle = '#d2d2d2';
    ctx.fillRect(POSTER_X, 0, W - POSTER_X, H);
    ctx.fillStyle = '#8b8b8b';
    ctx.font = sans(12, 600);
    ctx.textAlign = 'center';
    ctx.fillText('NO ARTWORK', POSTER_X + (W - POSTER_X) / 2, H / 2);
    ctx.restore();
  }

  ctx.save();
  ctx.textAlign = 'center';
  const g = ctx.createLinearGradient(0, H - 90, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,.78)');
  ctx.fillStyle = g;
  ctx.fillRect(POSTER_X, H - 90, W - POSTER_X, 90);
  ctx.fillStyle = '#fff';
  ctx.font = mono(11, 700);
  ctx.fillText(t.code || '', POSTER_X + (W - POSTER_X) / 2, H - 26);
  ctx.restore();
}

/* ────────────────────────────── template 5 ────────────────────────────── */
/* Poster - portrait. Full-bleed art up top, tear line, paper stub below.   */

function drawPoster(ctx, t, theme, image) {
  const paper = theme.paper;
  const inkD = '#15171e';
  const inkM = '#848b9a';
  const ART_H = 860;
  const accent = paperAccent(theme);
  const overlay = typeof t.overlay === 'number' ? t.overlay : 0.2;

  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, ART_H);

  if (!drawCover(ctx, image, 0, 0, W, ART_H)) {
    ctx.save();
    ctx.fillStyle = theme.bg2;
    ctx.fillRect(0, 0, W, ART_H);
    ctx.fillStyle = theme.dim;
    ctx.globalAlpha = 0.6;
    ctx.font = display(44);
    ctx.textAlign = 'center';
    ctx.fillText('NO ARTWORK', W / 2, ART_H / 2);
    ctx.restore();
  }

  // user-controlled wash, then a stronger foot so the title always reads
  if (overlay > 0) {
    ctx.save();
    ctx.globalAlpha = overlay;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, ART_H);
    ctx.restore();
  }
  ctx.save();
  const scrim = ctx.createLinearGradient(0, ART_H - 420, 0, ART_H);
  scrim.addColorStop(0, 'rgba(0,0,0,0)');
  scrim.addColorStop(1, 'rgba(0,0,0,.82)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, ART_H - 420, W, 420);
  ctx.restore();

  const x = 52;
  const bodyW = W - x * 2;

  ctx.save();
  ctx.fillStyle = theme.accent;   // sits on artwork, so it keeps the raw accent
  ctx.font = sans(11, 800);
  ctx.letterSpacing = '0.3em';
  ctx.shadowColor = 'rgba(0,0,0,.75)';   // artwork can be any colour underneath
  ctx.shadowBlur = 8;
  ctx.fillText('ADMIT ONE', x, 64);
  ctx.letterSpacing = '0px';
  ctx.restore();

  // title, sitting on the art
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.font = serif(62);
  const tSize = wrapLines(ctx, t.title, bodyW, 2).length > 1 ? 50 : 62;
  ctx.font = serif(tSize);
  const lines = wrapLines(ctx, t.title, bodyW, 2);
  let ty = ART_H - 92 - (lines.length - 1) * tSize * 1.1;
  ctx.shadowColor = 'rgba(0,0,0,.55)';
  ctx.shadowBlur = 18;
  for (const ln of lines) { ctx.fillText(ln, x, ty); ty += tSize * 1.1; }
  ctx.restore();

  if (t.tagline) {
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,.88)';
    fitText(ctx, t.tagline, bodyW, 21, (sz) => serifItalic(sz), 12);
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 10;
    ctx.fillText(t.tagline, x, ART_H - 44);
    ctx.restore();
  }

  // stub
  ctx.fillStyle = paper;
  ctx.fillRect(0, ART_H, W, H - ART_H);
  perforateH(ctx, ART_H, { dashColor: inkM, leftFill: theme.bg, rightFill: theme.bg });

  const colL = x, colR = W / 2 + 14;
  const colW = W / 2 - x - 20;

  field(ctx, 'Date', fmtDate(t.date), colL, ART_H + 78, inkM, inkD, colW, 23);
  field(ctx, 'Time', fmtTime(t.time), colR, ART_H + 78, inkM, inkD, colW, 23);
  field(ctx, 'Cinema', t.venue || '—', colL, ART_H + 186, inkM, inkD, colW, 23);
  field(ctx, 'Seat', t.seat || '—', colR, ART_H + 186, inkM, inkD, colW, 23);
  field(ctx, 'Price', t.price || '—', colL, ART_H + 294, inkM, accent, colW, 23);
  if (t.screen) field(ctx, 'Screen', t.screen, colR, ART_H + 294, inkM, inkD, colW, 23);

  const divY = H - 132;
  ctx.save();
  ctx.strokeStyle = inkM; ctx.globalAlpha = 0.3;
  ctx.setLineDash([2, 6]); ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x, divY); ctx.lineTo(W - 190, divY); ctx.stroke();
  ctx.restore();

  label(ctx, 'Ticket ID', x, divY + 40, inkM, 10);
  ctx.save();
  ctx.fillStyle = inkD;
  ctx.font = mono(17, 700);
  ctx.fillText(t.code || '—', x, divY + 70);
  ctx.restore();

  qrBlock(ctx, W - 52 - 104, divY - 6, 104, (t.code || '') + t.title, inkD, paper);

  if (t.note) {
    ctx.save();
    ctx.fillStyle = inkM; ctx.globalAlpha = 0.75;
    ctx.font = sans(11, 300);
    ctx.fillText(t.note, x, H - 22);
    ctx.restore();
  }
}

/* ──────────────────────────────── render ──────────────────────────────── */

const DRAW = {
  stub: drawStub,
  neon: drawNeon,
  boarding: drawBoarding,
  admitone: drawAdmitOne,
  poster: drawPoster,
};

/**
 * Render one ticket onto a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {object} ticket      entry.ticket
 * @param {HTMLImageElement|null} image  already-loaded artwork
 * @param {number} scale       1 = preview, 3 = export
 */
export function renderTicket(canvas, ticket, image, scale = 1) {
  const size = sizeOf(ticket.template);
  W = size.w;
  H = size.h;
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const theme = themeById(ticket.theme);
  const draw = DRAW[ticket.template] || drawStub;
  draw(ctx, ticket, theme, image);

  // Light, paper-stock templates get grain only; a vignette mottles white card.
  const LIGHT_STOCK = new Set(['boarding', 'admitone', 'poster']);
  if (ticket.grain) {
    const light = LIGHT_STOCK.has(ticket.template);
    applyGrain(ctx, light ? 0.035 : 0.055);
    if (!light) vignette(ctx, 0.28);
  }

  ctx.restore();
  return canvas;
}
