/**
 * Canvas ticket renderer.
 *
 * Everything is drawn in a fixed logical space (W x H) and the context is
 * pre-scaled, so the same code produces the on-screen preview and the
 * high-res export. Preview === export, always.
 */

export const W = 1200;
export const H = 480;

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
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

/* ─────────────────────────────── font loading ─────────────────────────── */

const FONT_SPECS = [
  '400 16px "Bebas Neue"', '400 64px "Bebas Neue"',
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

/* ──────────────────────────────── render ──────────────────────────────── */

const DRAW = { stub: drawStub, neon: drawNeon, boarding: drawBoarding };

/**
 * Render one ticket onto a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {object} ticket      entry.ticket
 * @param {HTMLImageElement|null} image  already-loaded artwork
 * @param {number} scale       1 = preview, 3 = export
 */
export function renderTicket(canvas, ticket, image, scale = 1) {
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

  if (ticket.grain) { applyGrain(ctx); vignette(ctx, 0.28); }

  ctx.restore();
  return canvas;
}
