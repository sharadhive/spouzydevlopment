/**
 * SPOUZY Secure Chat photos and videos.
 *  - Only real JPEG / PNG / WebP photos and MP4 / MOV / WebM videos are accepted (checked from the
 *    file's own bytes, not from its name), at most 5 MB.
 *  - Hidden details inside photos (GPS location, camera, date, comments) are removed before saving.
 *  - Files are saved encrypted in backend/storage/secure-chat (outside public_html, no public link)
 *    and removed from the server as soon as they are delivered, viewed out, or after the set days.
 */
const fs = require('fs');
const path = require('path');
const config = require('../../config/environment');

const MAX_BYTES = 5 * 1024 * 1024;

function dir() {
  const d = path.join(config.storage.baseDir, 'secure-chat');
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
}

function fileFor(uuid) {
  if (!/^[0-9a-f-]{36}$/.test(String(uuid))) throw new Error('Bad file id');
  return path.join(dir(), uuid + '.bin');
}

function fail(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** What the file really is, from its first bytes */
function detect(buf) {
  if (!buf || buf.length < 16) return null;
  if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return { kind: 'image', mime: 'image/png', ext: 'png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (/^(heic|heix|hevc|heim|heis|mif1|msf1|avif)$/.test(brand)) return null; // HEIC/AVIF photos: the app converts them first
    return brand === 'qt  ' ? { kind: 'video', mime: 'video/quicktime', ext: 'mov' } : { kind: 'video', mime: 'video/mp4', ext: 'mp4' };
  }
  if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) return { kind: 'video', mime: 'video/webm', ext: 'webm' };
  return null;
}

// JPEG: drop APP1–APP15 (EXIF with GPS, XMP, maker notes…) and comments; keep the picture itself
function cleanJpeg(buf) {
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) throw fail('This photo could not be read. Please try another photo.');
    let m = buf[i + 1];
    if (m === 0xFF) { i += 1; continue; } // fill byte
    if (m === 0xDA || m === 0xD9) { out.push(buf.subarray(i)); break; } // image data starts: keep the rest
    if ((m >= 0xD0 && m <= 0xD7) || m === 0x01) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > buf.length) throw fail('This photo could not be read. Please try another photo.');
    const len = buf.readUInt16BE(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > buf.length) throw fail('This photo could not be read. Please try another photo.');
    const drop = (m >= 0xE1 && m <= 0xEF) || m === 0xFE;
    if (!drop) out.push(buf.subarray(i, end));
    i = end;
  }
  return Buffer.concat(out);
}

// PNG: drop text, EXIF and time chunks
function cleanPng(buf) {
  const out = [buf.subarray(0, 8)];
  let i = 8;
  const DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i);
    const type = buf.toString('ascii', i + 4, i + 8);
    const end = i + 12 + len;
    if (end > buf.length) throw fail('This photo could not be read. Please try another photo.');
    if (!DROP.has(type)) out.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') break;
  }
  return Buffer.concat(out);
}

// WebP: drop EXIF and XMP chunks and clear their flags
function cleanWebp(buf) {
  const chunks = [];
  let i = 12;
  while (i + 8 <= buf.length) {
    const id = buf.toString('ascii', i, i + 4);
    const size = buf.readUInt32LE(i + 4);
    const end = i + 8 + size + (size % 2);
    if (i + 8 + size > buf.length) throw fail('This photo could not be read. Please try another photo.');
    if (id !== 'EXIF' && id !== 'XMP ') {
      const chunk = Buffer.from(buf.subarray(i, Math.min(end, buf.length)));
      if (id === 'VP8X' && size >= 1) chunk[8] = chunk[8] & ~0x0C;
      chunks.push(chunk);
    }
    i = end;
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(body.length + 4, 4);
  head.write('WEBP', 8, 'ascii');
  return Buffer.concat([head, body]);
}

/**
 * Check a received file and remove hidden details. Returns { buffer, kind, mime }.
 */
function prepare(buffer) {
  if (!buffer || !buffer.length) throw fail('Please choose a photo or a video.');
  if (buffer.length > MAX_BYTES) throw fail('The file is larger than 5 MB. Please choose a smaller photo or a shorter video.', 413);
  const type = detect(buffer);
  if (!type) throw fail('Only photos (JPG, PNG, WebP) and videos (MP4, MOV, WebM) can be shared.', 415);
  let clean = buffer;
  if (type.mime === 'image/jpeg') clean = cleanJpeg(buffer);
  else if (type.mime === 'image/png') clean = cleanPng(buffer);
  else if (type.mime === 'image/webp') clean = cleanWebp(buffer);
  return { buffer: clean, kind: type.kind, mime: type.mime };
}

function write(uuid, data) {
  fs.writeFileSync(fileFor(uuid), data, { mode: 0o600 });
}

function read(uuid) {
  const f = fileFor(uuid);
  return fs.existsSync(f) ? fs.readFileSync(f) : null;
}

/** Overwrite, then remove (a removed file cannot be read back from the disk blocks easily) */
function remove(uuid) {
  try {
    const f = fileFor(uuid);
    if (!fs.existsSync(f)) return;
    const size = fs.statSync(f).size;
    try { fs.writeFileSync(f, Buffer.alloc(Math.min(size, MAX_BYTES * 2))); } catch (e) { /* ignore */ }
    fs.unlinkSync(f);
  } catch (e) {
    console.error('[secure-chat] could not remove a file:', e.message);
  }
}

module.exports = { MAX_BYTES, prepare, detect, write, read, remove, dir, _cleanJpeg: cleanJpeg, _cleanPng: cleanPng, _cleanWebp: cleanWebp };
