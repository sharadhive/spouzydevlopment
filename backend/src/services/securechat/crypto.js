/**
 * SPOUZY Secure Chat encryption (AES-256-GCM, Node's built-in crypto, no outside service).
 *  - The chat key is derived from ENCRYPTION_KEY (backend/.env) with HKDF, so it is separate from the
 *    key that protects payment and mail passwords. Never change ENCRYPTION_KEY after going live.
 *  - Every message is encrypted with a fresh random nonce and is bound to its chat ("additional data"),
 *    so an encrypted message copied into another chat cannot be read.
 *  - Every photo or video gets its own random key; that key is stored encrypted with the chat key.
 */
const crypto = require('crypto');
const config = require('../../config/environment');

const ALG = 'aes-256-gcm';
let chatKey = null;

function key() {
  if (!chatKey) {
    const raw = String(config.security.encryptionKey || '');
    const ikm = /^[0-9a-fA-F]{64}$/.test(raw.slice(0, 64)) ? Buffer.from(raw.slice(0, 64), 'hex') : Buffer.from(raw, 'utf8');
    chatKey = Buffer.from(crypto.hkdfSync('sha256', ikm, Buffer.from('spouzy-secure-chat'), Buffer.from('message-key-v1'), 32));
  }
  return chatKey;
}

/** Encrypt any JSON value. `context` (for example "t:12") must be the same when decrypting. */
function seal(value, context) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key(), iv);
  cipher.setAAD(Buffer.from(String(context || '')));
  const data = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(value), 'utf8')), cipher.final()]);
  return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

/** Decrypt a value made by seal(). Returns `fallback` when the text is missing or was changed. */
function open(text, context, fallback = null) {
  if (!text || typeof text !== 'string' || !text.startsWith('v1.')) return fallback;
  try {
    const buf = Buffer.from(text.slice(3), 'base64');
    const decipher = crypto.createDecipheriv(ALG, key(), buf.subarray(0, 12));
    decipher.setAAD(Buffer.from(String(context || '')));
    decipher.setAuthTag(buf.subarray(12, 28));
    const plain = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
    return JSON.parse(plain.toString('utf8'));
  } catch (e) {
    console.error('[secure-chat] could not decrypt a record (wrong key or changed data):', e.message);
    return fallback;
  }
}

/** Encrypt a file with its own random key. Returns what has to be saved. */
function sealFile(buffer, uuid) {
  const fileKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, fileKey, iv);
  cipher.setAAD(Buffer.from('media:' + uuid));
  const data = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return {
    data,
    iv: iv.toString('hex'),
    tag: cipher.getAuthTag().toString('hex'),
    key_enc: seal({ k: fileKey.toString('base64') }, 'mediakey:' + uuid)
  };
}

function openFile(data, row) {
  const k = open(row.key_enc, 'mediakey:' + row.uuid);
  if (!k || !k.k) throw new Error('File key missing');
  const decipher = crypto.createDecipheriv(ALG, Buffer.from(k.k, 'base64'), Buffer.from(row.iv, 'hex'));
  decipher.setAAD(Buffer.from('media:' + row.uuid));
  decipher.setAuthTag(Buffer.from(row.tag, 'hex'));
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

module.exports = { seal, open, sealFile, openFile };
