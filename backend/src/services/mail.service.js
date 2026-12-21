/**
 * Mail driver: sends the website's emails (verification codes, password codes, staff login details).
 *
 * Drivers
 *   smtp  any email account that allows SMTP: cPanel / your own domain (name@spouzy.com), Gmail and
 *         Google Workspace, Outlook / Microsoft 365, Zoho, Hostinger, or any other SMTP server.
 *   log   testing only: nothing is sent, the email (and its code) is written to the server log.
 *
 * Where the settings come from
 *   1. Admin panel → Settings → Mail Driver (saved in the database, password encrypted), or
 *   2. if nothing was saved there yet: the MAIL_* lines in backend/.env.
 *
 * When the driver is off, the website works exactly as before (no email codes are asked).
 */
const { MailConfig, sequelize } = require('../models');
const { encryptSecret, decryptSecret } = require('../config/security');
const config = require('../config/environment');
const smtp = require('./mail/smtp-client');

const PRESETS = {
  cpanel: {
    label: 'cPanel / your domain email (for example name@spouzy.com)',
    host: '', hostHint: 'mail.spouzy.com', port: 465, security: 'ssl',
    note: 'In cPanel open Email Accounts → Connect Devices for the exact "Outgoing Server" and port. The username is the full email address and the password is that mailbox\'s password.'
  },
  gmail: {
    label: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com', port: 465, security: 'ssl',
    note: 'Turn on 2-Step Verification for the Google account, then create an App password (Google Account → Security → App passwords) and paste that 16-letter password here. The "From" email must be this Gmail address or an alias added in Gmail.'
  },
  outlook: {
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com', port: 587, security: 'starttls',
    note: 'Microsoft is switching off password login for SMTP for Microsoft 365 from the end of December 2026 (your Microsoft 365 admin can switch "Authenticated SMTP" back on for this mailbox). A cPanel domain email or Gmail is simpler.'
  },
  zoho: {
    label: 'Zoho Mail',
    host: 'smtp.zoho.in', port: 465, security: 'ssl',
    note: 'Use smtp.zoho.in for India accounts or smtp.zoho.com for others. If 2-factor login is on, create an Application-specific password in Zoho.'
  },
  hostinger: {
    label: 'Hostinger email',
    host: 'smtp.hostinger.com', port: 465, security: 'ssl',
    note: 'Username is the full email address; password is the mailbox password.'
  },
  custom: {
    label: 'Other SMTP server',
    host: '', port: 587, security: 'starttls',
    note: 'Use the SMTP details from your email provider.'
  }
};
const SECURITY = ['ssl', 'starttls', 'none'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const HOST_RE = /^[a-z0-9.-]+$/i;

function fail(message, status = 400, errors) {
  const e = new Error(message);
  e.status = status;
  if (errors) e.errors = errors;
  return e;
}

function bool(v, dflt) {
  if (v === undefined || v === null || v === '') return dflt;
  return v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true' || String(v).toLowerCase() === 'on' || String(v).toLowerCase() === 'yes';
}

function normSecurity(v, port) {
  const s = String(v || '').toLowerCase();
  if (s === 'ssl' || s === 'tls' || s === 'smtps') return 'ssl';
  if (s === 'starttls') return 'starttls';
  if (s === 'none' || s === 'plain' || s === 'false') return 'none';
  return parseInt(port, 10) === 465 ? 'ssl' : (parseInt(port, 10) === 25 ? 'none' : 'starttls');
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
let tableReady = null;
function ensureTable() {
  // CREATE TABLE IF NOT EXISTS (and add columns of newer versions), so the driver also works
  // before "npm run db:migrate" was run
  if (!tableReady) {
    tableReady = (async () => {
      await MailConfig.sync();
      const qi = sequelize.getQueryInterface();
      const cols = await qi.describeTable('mail_configs');
      if (!cols.otp_login) {
        await qi.addColumn('mail_configs', 'otp_login', { type: require('sequelize').DataTypes.BOOLEAN, allowNull: false, defaultValue: true });
      }
    })().catch(err => { tableReady = null; throw err; });
  }
  return tableReady;
}

function fromEnv() {
  // the automated tests never use the real mail account from .env
  if (config.isTest) return null;
  const driver = String(process.env.MAIL_DRIVER || process.env.MAIL_MAILER || '').trim().toLowerCase();
  if (!driver || driver === 'off' || driver === 'none') return null;
  const port = parseInt(process.env.MAIL_PORT, 10) || 465;
  return {
    source: 'env',
    driver: driver === 'log' ? 'log' : 'smtp',
    provider: 'custom',
    host: String(process.env.MAIL_HOST || '').trim(),
    port,
    security: normSecurity(process.env.MAIL_SECURITY || process.env.MAIL_ENCRYPTION, port),
    username: String(process.env.MAIL_USERNAME || '').trim(),
    password: process.env.MAIL_PASSWORD || '',
    from_email: String(process.env.MAIL_FROM_ADDRESS || process.env.MAIL_USERNAME || '').trim(),
    from_name: String(process.env.MAIL_FROM_NAME || 'SPOUZY').trim(),
    reply_to: String(process.env.MAIL_REPLY_TO || '').trim(),
    allow_self_signed: bool(process.env.MAIL_ALLOW_SELF_SIGNED, false),
    is_active: true,
    otp_signup: bool(process.env.MAIL_OTP_SIGNUP, true),
    otp_password: bool(process.env.MAIL_OTP_PASSWORD, true),
    otp_login: bool(process.env.MAIL_OTP_LOGIN, true)
  };
}

function fromRow(row) {
  let password = '';
  try { password = decryptSecret(row.encrypted_password) || ''; } catch (e) { password = ''; }
  return {
    source: 'admin',
    id: row.id,
    driver: row.driver,
    provider: row.provider || 'custom',
    host: row.host || '',
    port: row.port || 465,
    security: row.security || 'ssl',
    username: row.username || '',
    password,
    from_email: row.from_email || '',
    from_name: row.from_name || 'SPOUZY',
    reply_to: row.reply_to || '',
    allow_self_signed: !!row.allow_self_signed,
    is_active: !!row.is_active,
    otp_signup: row.otp_signup !== false,
    otp_password: row.otp_password !== false,
    otp_login: row.otp_login !== false,
    last_test_at: row.last_test_at,
    last_test_ok: row.last_test_ok,
    last_test_message: row.last_test_message,
    version: row.version,
    updated_at: row.updatedAt
  };
}

/** Is this configuration complete enough to send? Returns '' or the reason it is not. */
function missingReason(c) {
  if (!c || !c.is_active) return 'The mail driver is switched off.';
  if (c.driver === 'log') return '';
  if (!c.host) return 'The SMTP host is missing.';
  if (!c.port) return 'The SMTP port is missing.';
  if (!c.username || !c.password) return 'The SMTP username or password is missing.';
  if (!EMAIL_RE.test(c.from_email || '')) return 'The "From" email address is missing.';
  return '';
}

let cache = { at: 0, value: undefined };
const CACHE_MS = 15000;

async function current() {
  if (cache.value !== undefined && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value = null;
  try {
    await ensureTable();
    const row = await MailConfig.findOne({ order: [['id', 'DESC']] });
    value = row ? fromRow(row) : fromEnv();
  } catch (err) {
    console.error('[mail] could not read the mail settings:', err.message);
    value = fromEnv();
  }
  cache = { at: Date.now(), value };
  return value;
}

function clearCache() {
  cache = { at: 0, value: undefined };
}

/** Can the website send email right now? */
async function isEnabled() {
  const c = await current();
  return !missingReason(c);
}

/** Is this email-code step switched on? kind: 'signup' | 'password' | 'login' */
async function otpRequired(kind) {
  const c = await current();
  if (missingReason(c)) return false;
  if (kind === 'login') return c.otp_login !== false;
  return kind === 'signup' ? c.otp_signup !== false : c.otp_password !== false;
}

/** For the website: which email-code features are on (no details of the mail account) */
async function publicStatus() {
  const c = await current();
  const on = !missingReason(c);
  return {
    email_codes: on,
    signup_code: on && c.otp_signup !== false,
    password_code: on && c.otp_password !== false,
    reset_by_email: on && c.otp_password !== false,
    login_code: on && c.otp_login !== false
  };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
const outbox = []; // last emails of the "log" driver (handy for local testing and the automated tests)

function smtpOptions(c) {
  return {
    host: c.host,
    port: parseInt(c.port, 10),
    security: c.security,
    user: c.username,
    pass: c.password,
    rejectUnauthorized: !c.allow_self_signed,
    clientName: (String(c.from_email).split('@')[1] || '').replace(/[^a-z0-9.-]/gi, '') || undefined
  };
}

async function deliver(c, message) {
  const msg = {
    from: c.from_email || c.username,
    fromName: c.from_name || 'SPOUZY',
    replyTo: c.reply_to || undefined,
    ...message
  };
  if (c.driver === 'log') {
    outbox.push({ ...msg, at: new Date() });
    if (outbox.length > 25) outbox.shift();
    console.log(`[mail:log] To: ${msg.to} | Subject: ${msg.subject}\n${msg.text}\n[mail:log] (log driver: nothing was really sent)`);
    return { accepted: true, logged: true };
  }
  try {
    return await smtp.sendMail(smtpOptions(c), msg);
  } catch (err) {
    const e = fail(err.friendly || err.message || 'The email could not be sent.', 502);
    e.mailError = true;
    e.code = err.code;
    throw e;
  }
}

/**
 * Send an email with the active driver. Throws when the driver is off or the server refuses.
 * message: { to, subject, text, html }
 */
async function send(message) {
  const c = await current();
  const why = missingReason(c);
  if (why) {
    const e = fail('Email is not set up yet. ' + why, 503);
    e.mailError = true;
    throw e;
  }
  if (!EMAIL_RE.test(String(message.to || ''))) throw fail('The recipient email address is not valid.');
  return deliver(c, message);
}

// ---------------------------------------------------------------------------
// Email templates (simple, mobile friendly, inline styles only)
// ---------------------------------------------------------------------------
function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function siteUrl() {
  return String(config.urls.publicUrl || '').replace(/\/+$/, '');
}

function layout({ preheader, title, bodyHtml }) {
  const url = siteUrl();
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#FFF7F0;font-family:Arial,Helvetica,sans-serif;color:#3A1520;">
<span style="display:none!important;visibility:hidden;opacity:0;height:0;width:0;overflow:hidden;">${esc(preheader || '')}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FFF7F0;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#FFFFFF;border-radius:18px;border:1px solid #F1E2D8;">
<tr><td style="padding:26px 28px 8px;text-align:center;font-family:Georgia,'Times New Roman',serif;font-size:26px;letter-spacing:3px;color:#481E28;font-weight:bold;">SPOUZY</td></tr>
<tr><td style="padding:8px 28px 26px;font-size:15px;line-height:1.6;color:#3A1520;">${bodyHtml}</td></tr>
</table>
<p style="max-width:520px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#8A7177;text-align:center;">This email was sent by SPOUZY${url ? ` · <a href="${esc(url)}" style="color:#8A402F;">${esc(url.replace(/^https?:\/\//, ''))}</a>` : ''}</p>
</td></tr></table></body></html>`;
}

const CODE_TEXT = {
  signup: {
    subject: code => `${code} is your SPOUZY verification code`,
    intro: 'Use this code to verify your email address and finish creating your SPOUZY account:'
  },
  password_change: {
    subject: code => `${code} is your SPOUZY code to change your password`,
    intro: 'Use this code to confirm the change of your SPOUZY account password:'
  },
  password_reset: {
    subject: code => `${code} is your SPOUZY password reset code`,
    intro: 'Use this code to set a new password for your SPOUZY account:'
  },
  login: {
    subject: code => `${code} is your SPOUZY login code`,
    intro: 'Use this code to log in to your SPOUZY account:'
  },
  team_signup: {
    subject: code => `${code} is your SPOUZY Secure Chat team code`,
    intro: 'Use this code to confirm your company email for SPOUZY Secure Chat (team). After that, an administrator approves your access:'
  }
};

function codeEmail({ purpose, name, code, minutes }) {
  const t = CODE_TEXT[purpose] || CODE_TEXT.signup;
  const hello = name ? `Hello ${String(name).split(' ')[0]},` : 'Hello,';
  const html = layout({
    preheader: `${code} · valid for ${minutes} minutes`,
    title: t.subject(code),
    bodyHtml: `<p style="margin:0 0 12px;">${esc(hello)}</p><p style="margin:0 0 18px;">${esc(t.intro)}</p>
<div style="text-align:center;margin:0 0 18px;"><span style="display:inline-block;padding:14px 26px;border-radius:14px;background:#FCEFE6;border:1px solid #EBC9B8;font-family:'Courier New',monospace;font-size:32px;font-weight:bold;letter-spacing:8px;color:#481E28;">${esc(code)}</span></div>
<p style="margin:0 0 10px;">The code is valid for ${minutes} minutes. Never share it with anyone: the SPOUZY team will never ask you for this code.</p>
<p style="margin:0;color:#7A666A;font-size:13px;">If you did not ask for this code, you can ignore this email. Your account stays safe.</p>`
  });
  const text = `${hello}\n\n${t.intro}\n\n    ${code}\n\nThe code is valid for ${minutes} minutes. Never share it with anyone: the SPOUZY team will never ask you for this code.\n\nIf you did not ask for this code, you can ignore this email.\n\nSPOUZY${siteUrl() ? ' · ' + siteUrl() : ''}`;
  return { subject: t.subject(code), text, html };
}

function staffLoginEmail({ name, email, password, adminUrl, isNew }) {
  const hello = name ? `Hello ${String(name).split(' ')[0]},` : 'Hello,';
  const intro = isNew ? 'An account has been created for you on the SPOUZY management console.' : 'Your SPOUZY management console password has been changed by the administrator.';
  const html = layout({
    preheader: 'Your SPOUZY admin login details',
    title: 'Your SPOUZY admin login details',
    bodyHtml: `<p style="margin:0 0 12px;">${esc(hello)}</p><p style="margin:0 0 16px;">${esc(intro)}</p>
<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%;background:#FCEFE6;border-radius:12px;margin:0 0 16px;"><tr><td style="padding:14px 18px;font-size:15px;line-height:1.8;">
<strong>Login page:</strong> <a href="${esc(adminUrl)}" style="color:#8A402F;">${esc(adminUrl)}</a><br><strong>Email:</strong> ${esc(email)}<br><strong>Password:</strong> <span style="font-family:'Courier New',monospace;">${esc(password)}</span></td></tr></table>
<p style="margin:0 0 10px;">Only the administrator can change this password. Please keep it private and delete this email after you have saved the password safely.</p>`
  });
  const text = `${hello}\n\n${intro}\n\nLogin page: ${adminUrl}\nEmail: ${email}\nPassword: ${password}\n\nOnly the administrator can change this password. Please keep it private and delete this email after you have saved the password safely.\n\nSPOUZY`;
  return { subject: 'Your SPOUZY admin login details', text, html };
}

/** A short notice email: a title, a few lines of text and one button (used by SPOUZY Secure Chat) */
function noticeEmail({ title, lines = [], buttonLabel, buttonUrl }) {
  const html = layout({
    preheader: lines[0] || title,
    title,
    bodyHtml: lines.map(l => `<p style="margin:0 0 12px;">${esc(l)}</p>`).join('') +
      (buttonUrl ? `<p style="margin:18px 0 6px;text-align:center;"><a href="${esc(buttonUrl)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#481E28;color:#FFFFFF;text-decoration:none;font-weight:bold;">${esc(buttonLabel || 'Open')}</a></p>` : '')
  });
  const text = `${lines.join('\n\n')}${buttonUrl ? `\n\n${buttonLabel || 'Open'}: ${buttonUrl}` : ''}\n\nSPOUZY`;
  return { subject: title, text, html };
}

function testEmail({ c }) {
  const html = layout({
    preheader: 'Your mail driver works',
    title: 'SPOUZY test email',
    bodyHtml: `<p style="margin:0 0 12px;">Good news: the SPOUZY mail driver works.</p>
<p style="margin:0 0 12px;">Customers will now receive their verification codes from <strong>${esc(c.from_email || c.username)}</strong>.</p>
<p style="margin:0;color:#7A666A;font-size:13px;">Sent with ${esc(c.driver === 'log' ? 'the log driver' : `${c.host}:${c.port} (${c.security === 'ssl' ? 'SSL/TLS' : c.security === 'starttls' ? 'STARTTLS' : 'no encryption'})`)} at ${esc(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }))} IST.</p>`
  });
  return { subject: 'SPOUZY test email: your mail driver works', text: `Good news: the SPOUZY mail driver works.\nCustomers will now receive their verification codes from ${c.from_email || c.username}.`, html };
}

// ---------------------------------------------------------------------------
// Admin screen
// ---------------------------------------------------------------------------
function present(c) {
  const why = missingReason(c);
  const base = {
    presets: PRESETS,
    enabled: !why,
    status_message: !c
      ? 'Email is OFF. Sign-up and password changes work without email codes, like before.'
      : why
        ? `Email is OFF: ${why} Sign-up and password changes work without email codes.`
        : c.driver === 'log'
          ? 'TEST MODE (log driver): nothing is really sent; codes appear in the server log. Do not use this on the live website.'
          : `Email is ON. Codes are sent from ${c.from_email}.`,
    using_env: !!(c && c.source === 'env')
  };
  if (!c) {
    return { ...base, driver: 'smtp', provider: 'cpanel', host: '', port: 465, security: 'ssl', username: '', has_password: false, masked_password: '', from_email: '', from_name: 'SPOUZY', reply_to: '', allow_self_signed: false, is_active: false, otp_signup: true, otp_password: true, otp_login: true };
  }
  return {
    ...base,
    id: c.id || null,
    driver: c.driver,
    provider: c.provider,
    host: c.host,
    port: c.port,
    security: c.security,
    username: c.username,
    has_password: !!c.password,
    masked_password: c.password ? '••••••••' : '',
    from_email: c.from_email,
    from_name: c.from_name,
    reply_to: c.reply_to,
    allow_self_signed: c.allow_self_signed,
    is_active: c.is_active,
    otp_signup: c.otp_signup !== false,
    otp_password: c.otp_password !== false,
    otp_login: c.otp_login !== false,
    last_test_at: c.last_test_at || null,
    last_test_ok: c.last_test_ok === undefined ? null : c.last_test_ok,
    last_test_message: c.last_test_message || '',
    version: c.version || null,
    updated_at: c.updated_at || null
  };
}

async function getForAdmin() {
  return present(await current());
}

/** Check and clean the form. With partial=true a missing password may come from the saved settings. */
function cleanInput(b, saved) {
  const errors = {};
  const driver = b.driver === 'log' ? 'log' : 'smtp';
  const provider = PRESETS[b.provider] ? b.provider : 'custom';
  const active = bool(b.is_active, false);
  const port = parseInt(b.port, 10);
  const out = {
    driver,
    provider,
    host: String(b.host || '').trim().toLowerCase(),
    port: Number.isInteger(port) ? port : null,
    security: SECURITY.includes(b.security) ? b.security : normSecurity(b.security, port),
    username: String(b.username || '').trim(),
    password: b.password ? String(b.password) : (saved ? saved.password : ''),
    from_email: String(b.from_email || '').trim().toLowerCase(),
    from_name: String(b.from_name || 'SPOUZY').replace(/[\r\n"<>]+/g, ' ').trim().slice(0, 100) || 'SPOUZY',
    reply_to: String(b.reply_to || '').trim().toLowerCase(),
    allow_self_signed: bool(b.allow_self_signed, false),
    is_active: active,
    otp_signup: bool(b.otp_signup, true),
    otp_password: bool(b.otp_password, true),
    otp_login: bool(b.otp_login, true)
  };
  if (!out.from_email && EMAIL_RE.test(out.username)) out.from_email = out.username.toLowerCase();
  if (driver === 'smtp' && (active || b.__testing)) {
    if (!out.host) errors.host = 'Enter the SMTP host (for example mail.spouzy.com or smtp.gmail.com).';
    else if (!HOST_RE.test(out.host) || out.host.length > 191) errors.host = 'Enter only the server name, for example mail.spouzy.com (no https://, no spaces).';
    if (!out.port || out.port < 1 || out.port > 65535) errors.port = 'Enter the port (465 for SSL/TLS, 587 for STARTTLS).';
    if (!out.username) errors.username = 'Enter the username (usually the full email address).';
    if (!out.password) errors.password = 'Enter the password of this email account (Gmail: an App password).';
    if (!EMAIL_RE.test(out.from_email)) errors.from_email = 'Enter the email address the codes are sent from.';
  } else {
    if (out.from_email && !EMAIL_RE.test(out.from_email)) errors.from_email = 'This email address is not valid.';
    if (out.host && !HOST_RE.test(out.host)) errors.host = 'Enter only the server name, for example mail.spouzy.com.';
  }
  if (out.reply_to && !EMAIL_RE.test(out.reply_to)) errors.reply_to = 'This email address is not valid.';
  if (Object.keys(errors).length) throw fail(Object.values(errors)[0], 400, errors);
  return out;
}

async function saveFromAdmin(body = {}, userId = null) {
  await ensureTable();
  const existing = await MailConfig.findOne({ order: [['id', 'DESC']] });
  const saved = existing ? fromRow(existing) : fromEnv();
  const out = cleanInput(body, saved);
  const row = {
    driver: out.driver,
    provider: out.provider,
    host: out.host || null,
    port: out.port || null,
    security: out.security,
    username: out.username || null,
    encrypted_password: out.password ? encryptSecret(out.password) : null,
    from_email: out.from_email || null,
    from_name: out.from_name,
    reply_to: out.reply_to || null,
    allow_self_signed: out.allow_self_signed,
    is_active: out.is_active,
    otp_signup: out.otp_signup,
    otp_password: out.otp_password,
    otp_login: out.otp_login,
    updated_by: userId
  };
  if (existing) {
    // a changed server or account makes the last test result meaningless
    const changed = ['driver', 'host', 'port', 'security', 'username', 'from_email'].some(k => String(existing[k] || '') !== String(row[k] || '')) || !!body.password;
    if (changed) Object.assign(row, { last_test_at: null, last_test_ok: null, last_test_message: null });
    await existing.update({ ...row, version: (existing.version || 0) + 1 });
  } else {
    await MailConfig.create({ ...row, version: 1 });
  }
  clearCache();
  return getForAdmin();
}

/**
 * Send a test email with the settings in the form (not saved yet) or the saved ones.
 * Records the result on the saved settings when they were used.
 */
async function sendTest(body = {}, to) {
  await ensureTable();
  const existing = await MailConfig.findOne({ order: [['id', 'DESC']] });
  const saved = existing ? fromRow(existing) : fromEnv();
  const useForm = body && (body.host || body.driver);
  const c = useForm ? { ...cleanInput({ ...body, __testing: true }, saved), is_active: true } : saved;
  const recipient = String(to || '').trim();
  if (!EMAIL_RE.test(recipient)) throw fail('Enter the email address that should receive the test email.', 400, { test_to: 'Enter a valid email address.' });
  if (!c) throw fail('Fill in the mail settings first.');
  const why = missingReason({ ...c, is_active: true });
  if (why) throw fail(why);
  let ok = false;
  let message = '';
  try {
    const t = testEmail({ c });
    await deliver(c, { to: recipient, ...t });
    ok = true;
    message = c.driver === 'log' ? `Test email written to the server log (log driver) for ${recipient}.` : `Test email sent to ${recipient}. Check the inbox (and the spam folder).`;
  } catch (err) {
    message = err.message;
  }
  // remember the result when the saved account was tested
  const same = existing && ['host', 'username', 'from_email'].every(k => String(existing[k] || '').toLowerCase() === String(c[k] || '').toLowerCase()) && parseInt(existing.port, 10) === parseInt(c.port, 10);
  if (existing && (!useForm || same)) {
    await existing.update({ last_test_at: new Date(), last_test_ok: ok, last_test_message: message.slice(0, 500) });
    clearCache();
  }
  if (!ok) throw fail(message, 502);
  return { ok, message };
}

module.exports = {
  PRESETS,
  current,
  clearCache,
  isEnabled,
  otpRequired,
  publicStatus,
  send,
  codeEmail,
  staffLoginEmail,
  noticeEmail,
  siteUrl,
  getForAdmin,
  saveFromAdmin,
  sendTest,
  ensureTable,
  _outbox: outbox
};
