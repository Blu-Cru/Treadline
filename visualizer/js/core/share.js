// Share links: the path file in the URL hash. '#p=' is plain base64url JSON; '#z=' is
// deflate-raw + base64url where CompressionStream exists. No DOM (compression is feature-detected).

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function utf8Encode(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) c = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}
export function utf8Decode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let c;
    if (b < 0x80) c = b;
    else if (b < 0xe0) c = ((b & 31) << 6) | (bytes[i++] & 63);
    else if (b < 0xf0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    if (c >= 0x10000) { c -= 0x10000; s += String.fromCharCode(0xd800 + (c >> 10), 0xdc00 + (c & 1023)); }
    else s += String.fromCharCode(c);
  }
  return s;
}
export function b64urlEncode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    s += B64[a >> 2] + B64[((a & 3) << 4) | ((b || 0) >> 4)];
    if (i + 1 < bytes.length) s += B64[((b & 15) << 2) | ((c || 0) >> 6)];
    if (i + 2 < bytes.length) s += B64[c & 63];
  }
  return s;
}
export function b64urlDecode(str) {
  const clean = str.replace(/[^A-Za-z0-9\-_]/g, '');
  const out = [];
  let buf = 0, bits = 0;
  for (let i = 0; i < clean.length; i++) {
    buf = (buf << 6) | B64.indexOf(clean[i]); bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return Uint8Array.from(out);
}

/** Strip what a share link does not need (editor data stays so the path remains editable). */
export function encodePlain(pathFile) {
  return 'p=' + b64urlEncode(utf8Encode(JSON.stringify(pathFile)));
}
export function decodePlain(payload) {
  return JSON.parse(utf8Decode(b64urlDecode(payload)));
}

async function pipe(bytes, stream) {
  const w = stream.writable.getWriter();
  w.write(bytes); w.close();
  const chunks = [];
  const r = stream.readable.getReader();
  let total = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); total += value.length; }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Returns the hash fragment (without '#'). Compressed when the browser can, plain otherwise. */
export async function encodeShare(pathFile) {
  if (typeof CompressionStream === 'function') {
    try {
      const z = await pipe(utf8Encode(JSON.stringify(pathFile)), new CompressionStream('deflate-raw'));
      return 'z=' + b64urlEncode(z);
    } catch (e) { /* fall through to plain */ }
  }
  return encodePlain(pathFile);
}

/** hash: with or without leading '#'. Returns the path file object, or null if the hash is not a share link. */
export async function decodeShare(hash) {
  const h = String(hash || '').replace(/^#/, '');
  if (h.startsWith('p=')) return decodePlain(h.slice(2));
  if (h.startsWith('z=')) {
    if (typeof DecompressionStream !== 'function') throw new Error('This browser cannot open compressed share links.');
    const raw = await pipe(b64urlDecode(h.slice(2)), new DecompressionStream('deflate-raw'));
    return JSON.parse(utf8Decode(raw));
  }
  return null;
}
