/**
 * Minimal ZIP writer - "store" method only, no compression.
 * PNGs are already DEFLATE-compressed internally, so stored entries cost
 * essentially nothing in size and save us a dependency.
 *
 * Produces a standard .zip (local headers + central directory + EOCD).
 */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS date/time as used in ZIP headers. */
function dosDateTime(d = new Date()) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (Math.floor(d.getSeconds() / 2));
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time: time & 0xffff, date: date & 0xffff };
}

class Writer {
  constructor(size) {
    this.buf = new Uint8Array(size);
    this.view = new DataView(this.buf.buffer);
    this.pos = 0;
  }
  u16(v) { this.view.setUint16(this.pos, v, true); this.pos += 2; }
  u32(v) { this.view.setUint32(this.pos, v >>> 0, true); this.pos += 4; }
  bytes(b) { this.buf.set(b, this.pos); this.pos += b.length; }
}

/**
 * @param {{name:string, data:Uint8Array}[]} files
 * @returns {Blob} a ready-to-download zip
 */
export function makeZip(files) {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime();

  const entries = files.map((f) => {
    const nameBytes = enc.encode(f.name);
    return { nameBytes, data: f.data, crc: crc32(f.data) };
  });

  const LOCAL = 30, CENTRAL = 46, EOCD = 22;
  const localSize = entries.reduce((s, e) => s + LOCAL + e.nameBytes.length + e.data.length, 0);
  const centralSize = entries.reduce((s, e) => s + CENTRAL + e.nameBytes.length, 0);

  const w = new Writer(localSize + centralSize + EOCD);
  const offsets = [];

  // local file headers + data
  for (const e of entries) {
    offsets.push(w.pos);
    w.u32(0x04034b50);          // local file header signature
    w.u16(20);                  // version needed
    w.u16(0x0800);              // flags: UTF-8 filename
    w.u16(0);                   // method: store
    w.u16(time); w.u16(date);
    w.u32(e.crc);
    w.u32(e.data.length);       // compressed size
    w.u32(e.data.length);       // uncompressed size
    w.u16(e.nameBytes.length);
    w.u16(0);                   // extra len
    w.bytes(e.nameBytes);
    w.bytes(e.data);
  }

  // central directory
  const centralStart = w.pos;
  entries.forEach((e, i) => {
    w.u32(0x02014b50);          // central directory header signature
    w.u16(0x031e);              // version made by (unix, 3.0)
    w.u16(20);                  // version needed
    w.u16(0x0800);              // flags: UTF-8
    w.u16(0);                   // method: store
    w.u16(time); w.u16(date);
    w.u32(e.crc);
    w.u32(e.data.length);
    w.u32(e.data.length);
    w.u16(e.nameBytes.length);
    w.u16(0); w.u16(0);         // extra, comment
    w.u16(0);                   // disk number
    w.u16(0);                   // internal attrs
    w.u32(0x81a40000);          // external attrs: -rw-r--r--
    w.u32(offsets[i]);
    w.bytes(e.nameBytes);
  });

  // end of central directory
  w.u32(0x06054b50);
  w.u16(0); w.u16(0);
  w.u16(entries.length);
  w.u16(entries.length);
  w.u32(w.pos - centralStart);
  w.u32(centralStart);
  w.u16(0);

  return new Blob([w.buf], { type: 'application/zip' });
}

/** Filesystem-safe file name. */
export function safeName(s, fallback = 'ticket') {
  const out = String(s)
    .normalize('NFKD')
    .replace(/[^\w\s.-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .slice(0, 70);
  return out || fallback;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
