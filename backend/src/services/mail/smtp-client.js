/**
 * Small built-in SMTP client (no extra npm package needed, so nothing new to install on cPanel).
 *
 * Works with any normal mail server: cPanel / your own domain (mail.yourdomain.com), Gmail and
 * Google Workspace, Outlook / Microsoft 365, Zoho, Hostinger, and any other SMTP server.
 *
 *   security 'ssl'      -> encrypted from the start (usually port 465)
 *   security 'starttls' -> connects, then switches to encryption (usually port 587)
 *   security 'none'     -> no encryption (only for a mail server on the same machine, port 25)
 *
 * Login: AUTH PLAIN or AUTH LOGIN (whichever the server offers).
 */
const net = require('net');
const tls = require('tls');
const os = require('os');
const crypto = require('crypto');

const CONNECT_TIMEOUT = 15000;
const COMMAND_TIMEOUT = 30000;

// Many networks block one of the two standard mail ports. If the chosen one does not answer at all, the
// other one of the same server is tried. Both are encrypted, and the certificate check stays the same.
const OTHER_PORT = {
  '465/ssl': { port: 587, security: 'starttls' },
  '587/starttls': { port: 465, security: 'ssl' }
};
const NO_ANSWER = ['ETIMEDOUT', 'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EACCES'];
const FIRST_TRY_TIMEOUT = 8000;
const REMEMBER_MS = 10 * 60 * 1000;
const working = new Map(); // "host|port" -> the port that answered last, so the next email does not wait

class SmtpError extends Error {
  constructor(message, { code, response, stage } = {}) {
    super(message);
    this.name = 'SmtpError';
    this.code = code || 'ESMTP';
    this.response = response || '';
    this.stage = stage || '';
  }
}

/** Remove line breaks so a value can never add extra mail headers */
function oneLine(v) {
  return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim();
}

/** RFC 2047 encoding for header text that is not plain ASCII (names, subjects) */
function encodeHeaderText(text) {
  const s = oneLine(text);
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  // split into chunks so each encoded word stays short
  const out = [];
  let chunk = '';
  for (const ch of s) {
    if (Buffer.byteLength(chunk + ch, 'utf8') > 42) { out.push(chunk); chunk = ''; }
    chunk += ch;
  }
  if (chunk) out.push(chunk);
  return out.map(c => `=?UTF-8?B?${Buffer.from(c, 'utf8').toString('base64')}?=`).join(' ');
}

function formatAddress(email, name) {
  const addr = oneLine(email);
  if (!name) return `<${addr}>`;
  const n = oneLine(name);
  const display = /^[\x20-\x7e]*$/.test(n) ? `"${n.replace(/(["\\])/g, '\\$1')}"` : encodeHeaderText(n);
  return `${display} <${addr}>`;
}

function base64Lines(text) {
  return Buffer.from(String(text || ''), 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
}

/** Build the full message (headers + text and HTML parts) */
function buildMessage({ from, fromName, to, replyTo, subject, text, html, headers = {} }) {
  const domain = String(from).split('@')[1] || 'localhost';
  const boundary = '----=_SPOUZY_' + crypto.randomBytes(12).toString('hex');
  const lines = [
    `From: ${formatAddress(from, fromName)}`,
    `To: ${(Array.isArray(to) ? to : [to]).map(t => formatAddress(t)).join(', ')}`
  ];
  if (replyTo) lines.push(`Reply-To: ${formatAddress(replyTo)}`);
  lines.push(
    `Subject: ${encodeHeaderText(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${Date.now().toString(36)}.${crypto.randomBytes(8).toString('hex')}@${oneLine(domain)}>`,
    'MIME-Version: 1.0'
  );
  Object.entries(headers).forEach(([k, v]) => {
    if (/^[A-Za-z0-9-]+$/.test(k)) lines.push(`${k}: ${oneLine(v)}`);
  });
  if (html) {
    lines.push(`Content-Type: multipart/alternative; boundary="${boundary}"`, '', 'This is a multi-part message in MIME format.', '');
    lines.push(`--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64Lines(text || ''));
    lines.push(`--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64Lines(html));
    lines.push(`--${boundary}--`, '');
  } else {
    lines.push('Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', base64Lines(text || ''));
  }
  return lines.join('\r\n');
}

/** One SMTP conversation */
class SmtpConnection {
  constructor(opts) {
    this.opts = opts;
    this.socket = null;
    this.buffer = '';
    this.waiter = null;
    this.lines = [];
    this.replies = [];
    this.capabilities = {};
    this.closed = false;
    this.lastError = null;
  }

  _attach(socket) {
    this.socket = socket;
    socket.on('data', chunk => this._onData(chunk.toString('utf8')));
    socket.on('error', err => this._fail(err));
    socket.on('close', () => {
      this.closed = true;
      this._fail(new SmtpError('The mail server closed the connection.', { code: 'ECONNECTION' }));
    });
  }

  _onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      this.lines.push(line);
      // the last line of a reply is "250 text" (a dash after the code means more lines follow)
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: parseInt(line.slice(0, 3), 10), lines: this.lines.map(l => l.slice(4)), text: this.lines.join('\n') };
        this.lines = [];
        const w = this.waiter;
        this.waiter = null;
        if (w) { clearTimeout(w.timer); w.resolve(reply); } else this.replies.push(reply);
      }
    }
  }

  _fail(err) {
    this.lastError = this.lastError || err;
    const w = this.waiter;
    this.waiter = null;
    if (w) { clearTimeout(w.timer); w.reject(err); }
  }

  _read(stage, ms = COMMAND_TIMEOUT) {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(this.lastError || new SmtpError('The connection is closed.', { code: 'ECONNECTION', stage }));
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new SmtpError(`The mail server did not answer in time (${stage}).`, { code: 'ETIMEDOUT', stage }));
        this.destroy();
      }, ms);
      this.waiter = { resolve, reject, timer };
    });
  }

  async command(line, expect, stage, { secret = false } = {}) {
    if (this.opts.debug) this.opts.debug('C: ' + (secret ? '********' : line));
    const p = this._read(stage);
    this.socket.write(line + '\r\n');
    const reply = await p;
    if (this.opts.debug) this.opts.debug('S: ' + reply.text);
    const ok = Array.isArray(expect) ? expect.includes(reply.code) : reply.code === expect;
    if (!ok) {
      throw new SmtpError(`${stage} failed: ${reply.text}`, { code: reply.code === 535 || reply.code === 534 ? 'EAUTH' : 'EPROTOCOL', response: reply.text, stage });
    }
    return reply;
  }

  connect() {
    const { host, port, security, rejectUnauthorized } = this.opts;
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err); else resolve();
      };
      const timer = setTimeout(() => {
        done(new SmtpError(`Could not connect to ${host}:${port} (no answer). Check the host and port, or the hosting may block outgoing mail on this port.`, { code: 'ETIMEDOUT', stage: 'connect' }));
        if (this.socket) this.socket.destroy();
      }, this.opts.connectTimeout || CONNECT_TIMEOUT);
      const onError = (err) => done(err);
      let socket;
      if (security === 'ssl') {
        socket = tls.connect({ host, port, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: rejectUnauthorized !== false }, () => {
          socket.removeListener('error', onError);
          this._attach(socket);
          done();
        });
      } else {
        socket = net.connect({ host, port }, () => {
          socket.removeListener('error', onError);
          this._attach(socket);
          done();
        });
      }
      this.socket = socket;
      socket.once('error', onError);
    });
  }

  async upgradeToTls() {
    const { host, rejectUnauthorized } = this.opts;
    const plain = this.socket;
    plain.removeAllListeners('data');
    plain.removeAllListeners('error');
    plain.removeAllListeners('close');
    await new Promise((resolve, reject) => {
      const secure = tls.connect({ socket: plain, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: rejectUnauthorized !== false }, () => {
        secure.removeListener('error', reject);
        this.buffer = '';
        this.replies = [];
        this._attach(secure);
        resolve();
      });
      secure.once('error', reject);
    });
  }

  _parseCapabilities(reply) {
    const caps = {};
    reply.lines.slice(1).forEach(l => {
      const [k, ...rest] = l.trim().split(/\s+/);
      if (k) caps[k.toUpperCase()] = rest.map(r => r.toUpperCase());
    });
    // some servers write "AUTH=LOGIN PLAIN"
    reply.lines.forEach(l => {
      const m = /^AUTH[= ](.*)$/i.exec(l.trim());
      if (m) caps.AUTH = Array.from(new Set([...(caps.AUTH || []), ...m[1].toUpperCase().split(/\s+/)]));
    });
    this.capabilities = caps;
  }

  async hello() {
    const name = this.opts.clientName || os.hostname() || 'localhost';
    try {
      const reply = await this.command(`EHLO ${name}`, 250, 'EHLO');
      this._parseCapabilities(reply);
    } catch (e) {
      if (e.code === 'EPROTOCOL') {
        await this.command(`HELO ${name}`, 250, 'HELO');
        this.capabilities = {};
      } else {
        throw e;
      }
    }
  }

  async login() {
    const { user, pass } = this.opts;
    if (!user) return;
    const methods = this.capabilities.AUTH || [];
    if (!methods.length) {
      throw new SmtpError('The mail server does not offer a login on this connection. Try Security "SSL/TLS (465)" or "STARTTLS (587)".', { code: 'EAUTH', stage: 'AUTH' });
    }
    try {
      if (methods.includes('PLAIN')) {
        const token = Buffer.from(`\u0000${user}\u0000${pass || ''}`, 'utf8').toString('base64');
        await this.command(`AUTH PLAIN ${token}`, 235, 'Login', { secret: true });
      } else if (methods.includes('LOGIN')) {
        await this.command('AUTH LOGIN', 334, 'Login');
        await this.command(Buffer.from(user, 'utf8').toString('base64'), 334, 'Login', { secret: true });
        await this.command(Buffer.from(pass || '', 'utf8').toString('base64'), 235, 'Login', { secret: true });
      } else {
        throw new SmtpError(`The mail server only offers login methods we do not support (${methods.join(', ')}).`, { code: 'EAUTH', stage: 'AUTH' });
      }
    } catch (e) {
      if (e.code === 'EPROTOCOL' && /^5/.test(String(e.response))) e.code = 'EAUTH';
      throw e;
    }
  }

  async open() {
    await this.connect();
    this.connected = true;
    const greeting = await this._read('greeting', CONNECT_TIMEOUT);
    if (this.opts.debug) this.opts.debug('S: ' + greeting.text);
    if (greeting.code !== 220) throw new SmtpError(`The mail server refused the connection: ${greeting.text}`, { code: 'EPROTOCOL', response: greeting.text, stage: 'greeting' });
    await this.hello();
    if (this.opts.security === 'starttls') {
      if (!this.capabilities.STARTTLS) {
        throw new SmtpError('The mail server does not offer STARTTLS on this port. Try Security "SSL/TLS" with port 465.', { code: 'ETLS', stage: 'STARTTLS' });
      }
      await this.command('STARTTLS', 220, 'STARTTLS');
      await this.upgradeToTls();
      await this.hello();
    }
    await this.login();
  }

  async send({ from, to, data }) {
    await this.command(`MAIL FROM:<${oneLine(from)}>`, 250, 'Sender (MAIL FROM)');
    for (const rcpt of (Array.isArray(to) ? to : [to])) {
      await this.command(`RCPT TO:<${oneLine(rcpt)}>`, [250, 251], 'Recipient (RCPT TO)');
    }
    await this.command('DATA', 354, 'DATA');
    // a line that starts with "." gets an extra "." (dot-stuffing); the message ends with "<CRLF>.<CRLF>"
    const body = data.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    const reply = await this.command(body + (body.endsWith('\r\n') ? '' : '\r\n') + '.', 250, 'Message (DATA)');
    return reply.text;
  }

  async quit() {
    try { await this.command('QUIT', [221, 250], 'QUIT'); } catch (e) { /* ignore */ }
    this.destroy();
  }

  destroy() {
    if (this.socket && !this.socket.destroyed) this.socket.destroy();
  }
}

/**
 * cPanel-style server (mail.spouzy.com) with a username from another domain (name@gmail.com)?
 * Such a login can never work: the mailbox must belong to the server's domain.
 */
function domainMismatch(host, user) {
  const h = String(host || '').toLowerCase();
  const userDomain = (String(user || '').toLowerCase().split('@')[1] || '').trim();
  if (!/^mail\./.test(h) || !userDomain) return null;
  const hostDomain = h.replace(/^mail\./, '');
  if (hostDomain === userDomain || hostDomain.endsWith('.' + userDomain) || userDomain.endsWith('.' + hostDomain)) return null;
  return { hostDomain, userDomain };
}

/** Turn technical errors into a sentence the admin can act on */
function friendlyError(err, opts = {}) {
  const host = opts.host ? `${opts.host}:${opts.port}` : 'the mail server';
  const code = err && err.code;
  const raw = (err && (err.response || err.message)) || '';
  if (code === 'EAUTH') {
    const mismatch = domainMismatch(opts.host, opts.user);
    if (mismatch) {
      return `Login failed: ${opts.user} is not a mailbox on ${opts.host}. For ${opts.host} use your @${mismatch.hostDomain} email (for example name@${mismatch.hostDomain}) and that mailbox's cPanel password${/^(gmail|googlemail)\.com$/.test(mismatch.userDomain) ? ', or choose the "Gmail" provider and use a Gmail App password' : ''}. (${raw})`;
    }
    return `Login failed: the username or password was not accepted by ${host}. Use the full email address as the username. Gmail / Google Workspace and Outlook need an "App password", not your normal password. (${raw})`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `The mail server name "${opts.host}" could not be found. Check the SMTP host (for cPanel it is usually mail.yourdomain.com).`;
  if (code === 'ECONNREFUSED') return `${host} refused the connection. Check the port (465 for SSL/TLS, 587 for STARTTLS).`;
  if (code === 'ETIMEDOUT' && err.stage === 'greeting') return `Connected to ${host}, but the server did not start talking. The Security setting probably does not match the port: use SSL/TLS with port 465, or STARTTLS with port 587.`;
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET') return `${raw || 'No answer from ' + host + '.'} If this server is on cPanel hosting, outgoing mail to other providers on this port may be blocked by the host; try port 587 or ask the hosting support to allow SMTP.`;
  if (/self.signed|certificate|altnames|CERT_|unable to verify/i.test(raw) || /^(DEPTH_ZERO|SELF_SIGNED|UNABLE_TO|CERT_|ERR_TLS)/.test(String(code || ''))) {
    return `The mail server's security certificate did not match "${opts.host}". Use the exact host name from your email provider (for cPanel: mail.yourdomain.com or the server host name), or tick "Allow self-signed certificate". (${raw})`;
  }
  if (/wrong version number|EPROTO/i.test(raw + String(code || ''))) return `Security setting does not match the port: use SSL/TLS with port 465, or STARTTLS with port 587.`;
  if (String(err && err.stage).startsWith('Sender')) return `The mail server did not accept the "From" address. Gmail and most providers only allow sending from the email you log in with (or an alias you added). (${raw})`;
  if (String(err && err.stage).startsWith('Recipient')) return `The mail server did not accept the recipient address. (${raw})`;
  return raw || 'The email could not be sent.';
}

/** Connect and log in. Nothing is sent before this has worked, so an email can never go out twice. */
async function openConnection(opts) {
  const other = OTHER_PORT[`${opts.port}/${opts.security}`];
  const key = `${opts.host}|${opts.port}`;
  const known = working.get(key);
  const second = other && { ...opts, ...other };
  let tries = second ? [opts, second] : [opts];
  if (second && known && known.port === second.port && Date.now() - known.at < REMEMBER_MS) tries = [second, opts];
  let firstError = null;
  for (let i = 0; i < tries.length; i++) {
    const o = i < tries.length - 1 ? { ...tries[i], connectTimeout: FIRST_TRY_TIMEOUT } : tries[i];
    const conn = new SmtpConnection(o);
    try {
      await conn.open();
      working.set(key, { port: o.port, at: Date.now() });
      if (o.port !== opts.port) console.warn(`[mail] ${opts.host}:${opts.port} does not answer, using port ${o.port} instead`);
      return conn;
    } catch (err) {
      conn.destroy();
      const noAnswer = !conn.connected && NO_ANSWER.includes(err.code);
      if (!noAnswer || (tries.length === 1)) {
        err.friendly = friendlyError(err, o);
        throw err;
      }
      if (!firstError) firstError = err;
    }
  }
  working.delete(key);
  firstError.friendly = `${opts.host} does not answer on port 465 or on port 587. This computer's or server's network is blocking outgoing email, or the mail server is down. Try another internet connection (for example a mobile hotspot, VPN off), or ask the hosting support.`;
  throw firstError;
}

/**
 * Send one message.
 * opts: { host, port, security, user, pass, rejectUnauthorized, clientName, debug }
 * message: { from, fromName, to, replyTo, subject, text, html }
 */
async function sendMail(opts, message) {
  const conn = await openConnection(opts);
  try {
    const data = buildMessage(message);
    const response = await conn.send({ from: message.from, to: message.to, data });
    await conn.quit();
    const m = /queued as\s+(\S+)/i.exec(response) || /\bid=(\S+)/i.exec(response);
    return { accepted: true, response, messageId: m ? m[1] : null };
  } catch (err) {
    conn.destroy();
    err.friendly = friendlyError(err, opts);
    throw err;
  }
}

/** Connect and log in only (nothing is sent) */
async function verify(opts) {
  const conn = await openConnection(opts);
  try {
    await conn.quit();
    return true;
  } catch (err) {
    conn.destroy();
    err.friendly = friendlyError(err, opts);
    throw err;
  }
}

module.exports = { sendMail, verify, buildMessage, friendlyError, domainMismatch, SmtpError, _internal: { encodeHeaderText, formatAddress } };
