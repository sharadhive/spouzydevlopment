/**
 * One-time email codes (6 digits) for:
 *   signup           the account is created only after the code from the email is entered
 *   password_change  a logged-in customer changes the password
 *   password_reset   "Forgot password": set a new password with a code sent to the account email
 *   login            log in with a code sent to the account email instead of the password
 *   team_signup      a SPOUZY team member asks for Secure Chat team access with the company email
 *
 * Safety: only an HMAC of the code is stored, a code works once, for 10 minutes, with at most
 * 5 wrong tries; resending waits 45 seconds; at most 8 codes per email address per hour.
 */
const crypto = require('crypto');
const { Op } = require('sequelize');
const { v4: uuidv4 } = require('uuid');
const { EmailOtp } = require('../models');
const { encryptSecret, decryptSecret } = require('../config/security');
const config = require('../config/environment');
const mailService = require('./mail.service');

const PURPOSES = ['signup', 'password_change', 'password_reset', 'login', 'team_signup'];
const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_SECONDS = 45;
const MAX_SENDS = 5;
const MAX_PER_EMAIL_HOUR = 8;

function fail(message, status = 400, errors, publicCode) {
  const e = new Error(message);
  e.status = status;
  if (errors) e.errors = errors;
  if (publicCode) e.publicCode = publicCode;
  return e;
}

function maskEmail(email) {
  const [name, domain] = String(email || '').split('@');
  if (!domain) return '';
  const shown = name.length <= 2 ? name.slice(0, 1) : name.slice(0, 2);
  return `${shown}${'•'.repeat(Math.max(2, Math.min(6, name.length - shown.length)))}@${domain}`;
}

function hashCode(uuid, code) {
  return crypto.createHmac('sha256', String(config.security.sessionSecret)).update(`${uuid}:${String(code)}`).digest('hex');
}

function newCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

let tableReady = null;
function ensureTable() {
  if (!tableReady) tableReady = EmailOtp.sync().catch(err => { tableReady = null; throw err; });
  return tableReady;
}

function secondsLeft(date, from = Date.now()) {
  return Math.max(0, Math.ceil((new Date(date).getTime() - from) / 1000));
}

function challengeInfo(row) {
  const resendAt = new Date(row.last_sent_at).getTime() + RESEND_SECONDS * 1000;
  return {
    challenge_id: row.uuid,
    masked_email: maskEmail(row.email),
    expires_in: secondsLeft(row.expires_at),
    resend_in: row.sends >= MAX_SENDS ? null : secondsLeft(resendAt),
    code_length: 6
  };
}

async function sendCode(row, code, name) {
  const mail = mailService.codeEmail({ purpose: row.purpose, name, code, minutes: CODE_MINUTES });
  try {
    await mailService.send({ to: row.email, ...mail });
  } catch (err) {
    console.error(`[otp] could not send the ${row.purpose} code to ${maskEmail(row.email)}:`, err.message);
    throw fail('We could not send the code to your email right now. Please try again in a few minutes, or call us on +91 85919 45055.', 503, null, 'MAIL_FAILED');
  }
}

async function sentInLastHour(email) {
  const since = new Date(Date.now() - 3600 * 1000);
  const rows = await EmailOtp.findAll({ where: { email, last_sent_at: { [Op.gte]: since } }, attributes: ['sends'] });
  return rows.reduce((n, r) => n + (r.sends || 1), 0);
}

/**
 * Create a code and email it.
 * @returns {{challenge_id, masked_email, expires_in, resend_in, code_length}}
 */
async function start({ purpose, email, userId = null, name = '', payload = null, ip = null }) {
  if (!PURPOSES.includes(purpose)) throw fail('Unknown code type.', 500);
  await ensureTable();
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (await sentInLastHour(cleanEmail) >= MAX_PER_EMAIL_HOUR) {
    throw fail('Too many codes were sent to this email in the last hour. Please wait a while and try again.', 429, null, 'TOO_MANY_CODES');
  }
  // older open codes for the same email and step stop working
  await EmailOtp.update({ used_at: new Date() }, { where: { email: cleanEmail, purpose, used_at: null } });
  const code = newCode();
  const uuid = uuidv4();
  const row = await EmailOtp.create({
    uuid,
    purpose,
    email: cleanEmail,
    user_id: userId,
    code_hash: hashCode(uuid, code),
    payload: payload ? encryptSecret(JSON.stringify({ ...payload, _name: name })) : (name ? encryptSecret(JSON.stringify({ _name: name })) : null),
    attempts: 0,
    sends: 1,
    last_sent_at: new Date(),
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
    ip_address: ip ? String(ip).slice(0, 45) : null
  });
  try {
    await sendCode(row, code, name);
  } catch (err) {
    await row.destroy().catch(() => {});
    throw err;
  }
  return challengeInfo(row);
}

async function findOpen(challengeId, purposes) {
  await ensureTable();
  const id = String(challengeId || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail('This code request has expired. Please ask for a new code.', 410, { code: 'Please ask for a new code.' }, 'CODE_EXPIRED');
  const row = await EmailOtp.findOne({ where: { uuid: id } });
  if (!row || (purposes && !purposes.includes(row.purpose))) {
    throw fail('This code request has expired. Please ask for a new code.', 410, { code: 'Please ask for a new code.' }, 'CODE_EXPIRED');
  }
  if (row.used_at) throw fail('This code was already used or replaced by a newer one. Please ask for a new code.', 410, { code: 'Please ask for a new code.' }, 'CODE_EXPIRED');
  return row;
}

/** Send a new code for the same request (after the waiting time) */
async function resend(challengeId, purposes) {
  const row = await findOpen(challengeId, purposes);
  if (row.sends >= MAX_SENDS) throw fail('The code was sent too many times. Please start again.', 429, null, 'TOO_MANY_CODES');
  const wait = secondsLeft(new Date(row.last_sent_at).getTime() + RESEND_SECONDS * 1000);
  if (wait > 0) throw fail(`Please wait ${wait} seconds before asking for a new code.`, 429, null, 'RESEND_WAIT');
  if (await sentInLastHour(row.email) >= MAX_PER_EMAIL_HOUR) {
    throw fail('Too many codes were sent to this email in the last hour. Please wait a while and try again.', 429, null, 'TOO_MANY_CODES');
  }
  const code = newCode();
  const data = readPayload(row);
  await row.update({
    code_hash: hashCode(row.uuid, code),
    attempts: 0,
    sends: row.sends + 1,
    last_sent_at: new Date(),
    expires_at: new Date(Date.now() + CODE_MINUTES * 60 * 1000)
  });
  await sendCode(row, code, data._name || '');
  return challengeInfo(row);
}

function readPayload(row) {
  if (!row.payload) return {};
  try { return JSON.parse(decryptSecret(row.payload) || '{}'); } catch (e) { return {}; }
}

/**
 * Check a code. On success the code is used up (it cannot work twice) and the stored details are returned.
 * @returns {{ row, payload }}
 */
async function verify(challengeId, code, purposes) {
  const row = await findOpen(challengeId, purposes);
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw fail('This code has expired. Please ask for a new code.', 410, { code: 'The code has expired. Tap "Send a new code".' }, 'CODE_EXPIRED');
  }
  if (row.attempts >= MAX_ATTEMPTS) {
    throw fail('Too many wrong codes. Please ask for a new code.', 429, { code: 'Too many wrong tries. Please ask for a new code.' }, 'TOO_MANY_TRIES');
  }
  const clean = String(code || '').replace(/\D/g, '');
  if (clean.length !== 6) throw fail('Please enter the 6-digit code from the email.', 400, { code: 'Enter the 6-digit code.' }, 'CODE_INVALID');
  const expected = Buffer.from(row.code_hash, 'hex');
  const given = Buffer.from(hashCode(row.uuid, clean), 'hex');
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
    await row.increment('attempts');
    const left = MAX_ATTEMPTS - (row.attempts + 1);
    throw fail(left > 0 ? `That code is not correct. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Please ask for a new code.', left > 0 ? 400 : 429,
      { code: left > 0 ? 'That code is not correct.' : 'Too many wrong tries. Please ask for a new code.' }, left > 0 ? 'CODE_WRONG' : 'TOO_MANY_TRIES');
  }
  // use it up exactly once (two requests at the same moment cannot both pass)
  const [count] = await EmailOtp.update({ used_at: new Date() }, { where: { id: row.id, used_at: null } });
  if (!count) throw fail('This code was already used. Please ask for a new code.', 410, { code: 'Please ask for a new code.' }, 'CODE_EXPIRED');
  return { row, payload: readPayload(row) };
}

/**
 * Team access requests only: take the stored details without the code. An administrator decides on every
 * team request, so nobody gets in this way. Never use this for client accounts, logins or passwords.
 */
async function takeTeamRequest(challengeId) {
  const row = await findOpen(challengeId, ['team_signup']);
  const [count] = await EmailOtp.update({ used_at: new Date() }, { where: { id: row.id, used_at: null } });
  if (!count) throw fail('This request was already sent.', 409);
  return { row, payload: readPayload(row) };
}

/** Make a used code usable again (when the next step failed for a reason that is not the customer's) */
async function release(row) {
  try { await EmailOtp.update({ used_at: null }, { where: { id: row.id } }); } catch (e) { /* ignore */ }
}

/** Remove old rows (called now and then) */
async function cleanup() {
  try {
    await ensureTable();
    await EmailOtp.destroy({ where: { expires_at: { [Op.lt]: new Date(Date.now() - 24 * 3600 * 1000) } } });
  } catch (e) { /* ignore */ }
}

module.exports = { start, resend, verify, release, takeTeamRequest, cleanup, maskEmail, CODE_MINUTES, RESEND_SECONDS, _hashCode: hashCode };
