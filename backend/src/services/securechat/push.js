/**
 * Phone / computer notifications for SPOUZY Secure Chat (standard Web Push, written with Node's own
 * crypto: no outside library and no account with any company).
 *  - VAPID (RFC 8292): the server signs every notification with its own key pair, created on first use
 *    and kept in secure_chat_settings (private key encrypted with ENCRYPTION_KEY).
 *  - Message encryption (RFC 8291, "aes128gcm"): only the receiving browser can read the notification.
 *  - The notification never contains chat text or names: only "New message".
 */
const crypto = require('crypto');
const https = require('https');
const { URL } = require('url');
const { encryptSecret, decryptSecret } = require('../../config/security');
const config = require('../../config/environment');

const b64u = buf => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = s => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');

let models = null;
function m() { if (!models) models = require('../../models'); return models; }

let keyCache = null;

/** The server's notification key pair (created once) */
async function keys() {
  if (keyCache) return keyCache;
  const { SecureChatSettings } = m();
  let row = await SecureChatSettings.findOne({ order: [['id', 'ASC']] });
  if (!row) row = await SecureChatSettings.create({});
  if (!row.vapid_public || !row.vapid_private_enc || !decryptSecret(row.vapid_private_enc)) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = publicKey.export({ format: 'jwk' });
    const raw = Buffer.concat([Buffer.from([4]), fromB64u(jwk.x), fromB64u(jwk.y)]);
    await row.update({
      vapid_public: b64u(raw),
      vapid_private_enc: encryptSecret(privateKey.export({ format: 'pem', type: 'pkcs8' }))
    });
  }
  keyCache = {
    publicKey: row.vapid_public,
    privateKey: crypto.createPrivateKey(decryptSecret(row.vapid_private_enc))
  };
  return keyCache;
}

async function publicKey() {
  return (await keys()).publicKey;
}

function vapidHeader(endpoint, k, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const payload = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const sig = crypto.sign('sha256', Buffer.from(header + '.' + payload), { key: k.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${payload}.${b64u(sig)}, k=${k.publicKey}`;
}

const hmac = (keyBuf, data) => crypto.createHmac('sha256', keyBuf).update(data).digest();

/** RFC 8291 message encryption ("aes128gcm" content coding, one record) */
function encrypt(payloadBuf, p256dhB64u, authB64u, { salt, ecdh } = {}) {
  const uaPublic = fromB64u(p256dhB64u);
  const authSecret = fromB64u(authB64u);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('Bad subscription keys');
  const local = ecdh || crypto.createECDH('prime256v1');
  if (!ecdh) local.generateKeys();
  const asPublic = local.getPublicKey();
  const shared = local.computeSecret(uaPublic);
  const saltBuf = salt || crypto.randomBytes(16);

  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));
  const prk = hmac(saltBuf, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payloadBuf, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096, 0);
  return Buffer.concat([saltBuf, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

// Only the browsers' own push services are contacted (no other address can be stored)
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/, /^web\.push\.apple\.com$/, /(^|\.)push\.apple\.com$/];
function allowedEndpoint(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(re => re.test(u.hostname.toLowerCase()));
  } catch (e) { return false; }
}

function post(endpoint, headers, body) {
  return new Promise(resolve => {
    let u;
    try { u = new URL(endpoint); } catch (e) { return resolve({ status: 0 }); }
    if (u.protocol !== 'https:' || !allowedEndpoint(endpoint)) return resolve({ status: 0 });
    const req = https.request({ method: 'POST', hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, headers: { ...headers, 'Content-Length': body.length }, timeout: 10000 }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode }));
    });
    req.on('timeout', () => { req.destroy(); resolve({ status: 0 }); });
    req.on('error', () => resolve({ status: 0 }));
    req.end(body);
  });
}

// For tests: replace the network call
let transport = post;
function _setTransport(fn) { transport = fn || post; }

/**
 * Send a small notification to every device of the given users (app: 'user' or 'team').
 * Never throws. Devices whose subscription has ended are removed.
 */
async function notify(userIds, app, message) {
  try {
    const { SecureChatPushSubscription, SecureChatSettings } = m();
    const ids = Array.from(new Set((userIds || []).filter(Boolean)));
    if (!ids.length) return 0;
    const subs = await SecureChatPushSubscription.findAll({ where: { user_id: ids, app } });
    if (!subs.length) return 0;
    const k = await keys();
    const s = await SecureChatSettings.findOne({ order: [['id', 'ASC']] });
    const subject = 'mailto:' + ((s && s.alert_email) || config.spouzy.email || 'care@spouzy.com');
    const payload = Buffer.from(JSON.stringify({
      title: message.title || 'SPOUZY Secure Chat',
      body: message.body || 'New message',
      url: message.url || (app === 'team' ? '/team-chat' : '/secure-chat'),
      tag: message.tag || 'spouzy-chat'
    }));
    let sent = 0;
    await Promise.all(subs.map(async sub => {
      try {
        const body = encrypt(payload, sub.p256dh, sub.auth);
        const r = await transport(sub.endpoint, {
          'Content-Type': 'application/octet-stream',
          'Content-Encoding': 'aes128gcm',
          TTL: '86400',
          Urgency: 'high',
          Authorization: vapidHeader(sub.endpoint, k, subject)
        }, body);
        if (r.status === 404 || r.status === 410) await sub.destroy();
        else if (r.status >= 200 && r.status < 300) { sent++; await sub.update({ last_ok_at: new Date() }); }
      } catch (e) { /* one device failing must not stop the others */ }
    }));
    return sent;
  } catch (e) {
    console.error('[secure-chat] notification failed:', e.message);
    return 0;
  }
}

/** Save a browser subscription (from PushManager.subscribe) */
async function subscribe(userId, app, sub) {
  const { SecureChatPushSubscription } = m();
  const endpoint = String(sub && sub.endpoint || '');
  const p256dh = String(sub && sub.keys && sub.keys.p256dh || '');
  const auth = String(sub && sub.keys && sub.keys.auth || '');
  let u;
  try { u = new URL(endpoint); } catch (e) { u = null; }
  if (!u || u.protocol !== 'https:' || !allowedEndpoint(endpoint) || endpoint.length > 1000 || fromB64u(p256dh).length !== 65 || fromB64u(auth).length < 16 || p256dh.length > 200 || auth.length > 64) {
    const e = new Error('This browser gave an invalid notification address.');
    e.status = 400;
    throw e;
  }
  const endpoint_hash = crypto.createHash('sha256').update(endpoint).digest('hex');
  const existing = await SecureChatPushSubscription.findOne({ where: { endpoint_hash } });
  if (existing) await existing.update({ user_id: userId, app, p256dh, auth });
  else await SecureChatPushSubscription.create({ user_id: userId, app, endpoint, endpoint_hash, p256dh, auth });
  return { subscribed: true };
}

async function unsubscribe(userId, endpoint) {
  const { SecureChatPushSubscription } = m();
  const endpoint_hash = crypto.createHash('sha256').update(String(endpoint || '')).digest('hex');
  await SecureChatPushSubscription.destroy({ where: { endpoint_hash, user_id: userId } });
  return { subscribed: false };
}

function _reset() { keyCache = null; }

module.exports = { allowedEndpoint, publicKey, notify, subscribe, unsubscribe, encrypt, vapidHeader, keys, _setTransport, _reset, _b64u: b64u, _fromB64u: fromB64u };
