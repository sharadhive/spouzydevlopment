/**
 * SPOUZY Secure Chat team access.
 *  - A team member signs up in the team app with a company email (for example name@spouzy.com) and a
 *    password. When email codes are on, the email is confirmed with a 6-digit code first. If the code
 *    cannot be sent or does not arrive, the request goes to the administrator without it.
 *  - The account waits for an administrator (Admin → Secure Chat → Team access). Only after approval can
 *    the member log in to the team app. Administrators can also disable or remove access.
 */
const { Op } = require('sequelize');
const models = require('../../models');
const { hashPassword, comparePassword } = require('../../config/security');
const { hasPermission } = require('../../middlewares/rbac.middleware');
const chat = require('./chat');

const { User, Role, Session, SecureChatTeamMember: Member } = models;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STRONG = pw => String(pw || '').length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);

function fail(message, status = 400, errors) {
  const e = new Error(message);
  e.status = status;
  if (errors) e.errors = errors;
  return e;
}

async function allowedDomains() {
  const s = await chat.settings(true);
  return String(s.team_domains || 'spouzy.com').toLowerCase().split(/[\s,;]+/).map(d => d.replace(/^@/, '')).filter(Boolean);
}

async function validate(body = {}) {
  const first_name = String(body.first_name || '').trim().slice(0, 100);
  const last_name = String(body.last_name || '').trim().slice(0, 100);
  const email = String(body.email || '').trim().toLowerCase();
  const phoneDigits = String(body.phone || '').replace(/[^\d+]/g, '');
  const password = String(body.password || '');
  const errors = {};
  if (!first_name) errors.first_name = 'Please enter your first name.';
  if (!last_name) errors.last_name = 'Please enter your last name.';
  const domains = await allowedDomains();
  if (!EMAIL_RE.test(email)) errors.email = 'Please enter a valid email address.';
  else if (!domains.includes(email.split('@')[1])) errors.email = `Please use your SPOUZY work email (ending @${domains[0]}).`;
  if (phoneDigits && phoneDigits.replace(/\D/g, '').length < 10) errors.phone = 'Please enter a valid mobile number.';
  if (!STRONG(password)) errors.password = 'At least 8 characters, with an upper-case letter, a lower-case letter and a number.';
  if (Object.keys(errors).length) throw fail(Object.values(errors)[0], 400, errors);

  const existing = await User.findOne({ where: { email }, include: [{ model: Role, as: 'role' }] });
  if (existing) {
    const member = await Member.findOne({ where: { user_id: existing.id } });
    if (member) throw fail(statusMessage(member.status), 409);
    if (existing.role && existing.role.slug === 'customer') throw fail('This email belongs to a client account. Please use your SPOUZY work email.', 409);
    throw fail('You already have a SPOUZY staff account. Please log in with it.', 409);
  }
  return { first_name, last_name, email, phone: phoneDigits || null, password };
}

function statusMessage(status) {
  return {
    pending: 'Your request is waiting for approval by a SPOUZY administrator. You can log in as soon as it is approved.',
    rejected: 'Your request for team access was not approved. Please contact the SPOUZY administrator.',
    disabled: 'Your team access has been switched off. Please contact the SPOUZY administrator.',
    approved: 'You already have team access. Please log in.'
  }[status] || 'Please contact the SPOUZY administrator.';
}

async function createMember({ first_name, last_name, email, phone, password_hash, unconfirmed = false }) {
  const role = await Role.findOne({ where: { slug: 'chat_counsellor' } });
  if (!role) throw fail('Secure Chat is not set up yet. Please ask the administrator to run the database update (npm run db:migrate).', 503);
  if (await User.findOne({ where: { email } })) throw fail('An account with this email already exists. Please log in.', 409);
  const user = await User.create({ email, password_hash, first_name, last_name, phone, role_id: role.id, is_active: false, must_change_password: false });
  await Member.create({ user_id: user.id, status: 'pending' });
  await require('../notification.service').notify('securechat_team_request', {
    title: `Secure Chat team access request: ${first_name} ${last_name}`.trim(),
    message: `${email} asked for access to the SPOUZY Secure Chat team app. Approve or reject it in Secure Chat → Team access.${unconfirmed ? ' The email was NOT confirmed with a code: please check with this person before you approve.' : ''}`,
    link: '/secure-chat',
    entityType: 'SecureChatTeamMember',
    entityId: user.id
  });
  return { pending: true, unconfirmed, message: statusMessage('pending') };
}

let mailFailedAt = 0;
const MAIL_RETRY_MS = 10 * 60 * 1000; // after a failed email, new requests do not wait for the mail server again

/**
 * Step 1 of sign-up. With email codes on, a code is emailed and the account is created in step 2.
 * If the email cannot be sent, the request goes straight to the administrator.
 */
async function register(body, ip) {
  const v = await validate(body);
  const password_hash = await hashPassword(v.password);
  const mailService = require('../mail.service');
  if (!await mailService.isEnabled()) return createMember({ ...v, password_hash });
  if (Date.now() - mailFailedAt < MAIL_RETRY_MS) return createMember({ ...v, password_hash, unconfirmed: true });
  try {
    const challenge = await require('../otp.service').start({
      purpose: 'team_signup', email: v.email, name: v.first_name, ip,
      payload: { first_name: v.first_name, last_name: v.last_name, phone: v.phone, password_hash }
    });
    return { otp_required: true, challenge };
  } catch (err) {
    if (err.publicCode !== 'MAIL_FAILED') throw err;
    mailFailedAt = Date.now();
    return createMember({ ...v, password_hash, unconfirmed: true });
  }
}

/** The code did not arrive: send the request to the administrator without it */
async function requestWithoutCode(body) {
  const { row, payload } = await require('../otp.service').takeTeamRequest(body.challenge_id);
  return createMember({ first_name: payload.first_name, last_name: payload.last_name, email: row.email, phone: payload.phone, password_hash: payload.password_hash, unconfirmed: true });
}

async function verifyRegister(body) {
  const otp = require('../otp.service');
  const { row, payload } = await otp.verify(body.challenge_id, body.code, ['team_signup']);
  try {
    return await createMember({ first_name: payload.first_name, last_name: payload.last_name, email: row.email, phone: payload.phone, password_hash: payload.password_hash });
  } catch (e) {
    if (e.status !== 409) await otp.release(row);
    throw e;
  }
}

async function resendCode(body) {
  return require('../otp.service').resend(body.challenge_id, ['team_signup']);
}

/**
 * Tell a member why they cannot log in yet (waiting, rejected, switched off). Only after the right
 * password, so nobody can find out from the login page whether an email asked for team access.
 */
async function loginGate(email, password) {
  const user = await User.findOne({ where: { email: String(email || '').trim().toLowerCase() } });
  if (!user) return null;
  const member = await Member.findOne({ where: { user_id: user.id } });
  if (member && member.status !== 'approved' && await comparePassword(String(password || ''), user.password_hash)) {
    throw fail(statusMessage(member.status), 403);
  }
  return null;
}

function canUse(user) {
  return !!user && hasPermission(user, 'securechat:use');
}

async function list() {
  const rows = await Member.findAll({ include: [{ model: User, as: 'member', attributes: ['id', 'email', 'first_name', 'last_name', 'phone', 'is_active', 'last_login_at'] }], order: [['created_at', 'DESC']] });
  const deciders = new Map();
  const ids = rows.map(r => r.decided_by).filter(Boolean);
  if (ids.length) (await User.findAll({ where: { id: ids }, attributes: ['id', 'first_name', 'last_name'] })).forEach(u => deciders.set(u.id, `${u.first_name} ${u.last_name}`.trim()));
  return rows.filter(r => r.member).map(r => ({
    id: r.member.id,
    name: `${r.member.first_name} ${r.member.last_name}`.trim(),
    email: r.member.email,
    phone: r.member.phone || '',
    status: r.status,
    requested_at: r.created_at || r.createdAt,
    decided_at: r.decided_at,
    decided_by: r.decided_by ? deciders.get(r.decided_by) || null : null,
    last_login_at: r.member.last_login_at
  }));
}

async function decide(admin, userId, action, req) {
  const member = await Member.findOne({ where: { user_id: parseInt(userId, 10) || 0 } });
  if (!member) throw fail('Team member not found.', 404);
  const user = await User.findByPk(member.user_id);
  if (!user) throw fail('Team member not found.', 404);
  const now = new Date();
  if (action === 'approve' || action === 'enable') {
    await user.update({ is_active: true });
    await member.update({ status: 'approved', decided_by: admin.id, decided_at: now });
    const mailService = require('../mail.service');
    if (await mailService.isEnabled()) {
      const mail = mailService.noticeEmail({
        title: 'Your SPOUZY Secure Chat team access is approved',
        lines: [`Hello ${user.first_name},`, 'An administrator has approved your access to the SPOUZY Secure Chat team app. You can now log in with your work email and the password you chose.', 'Tip: install the app on your phone and computer, and switch on notifications so you know when a client writes.'],
        buttonLabel: 'Open the team app',
        buttonUrl: (mailService.siteUrl() || '') + '/team-chat'
      });
      mailService.send({ to: user.email, ...mail }).catch(e => console.error('[secure-chat] approval email failed:', e.message));
    }
  } else if (action === 'reject') {
    await user.update({ is_active: false });
    await member.update({ status: 'rejected', decided_by: admin.id, decided_at: now });
    await Session.destroy({ where: { user_id: user.id } });
  } else if (action === 'disable') {
    await user.update({ is_active: false });
    await member.update({ status: 'disabled', decided_by: admin.id, decided_at: now });
    await Session.destroy({ where: { user_id: user.id } });
  } else if (action === 'remove') {
    if (member.status === 'approved') throw fail('Disable the access first, then remove it.');
    await Session.destroy({ where: { user_id: user.id } });
    await models.SecureChatPushSubscription.destroy({ where: { user_id: user.id } });
    await member.destroy();
    const used = await models.SecureChatMessage.count({ where: { sender_type: 'staff', sender_id: user.id } });
    if (!used) await user.destroy().catch(() => user.update({ is_active: false }));
  } else {
    throw fail('Unknown action.');
  }
  await require('../audit.service').log({ userId: admin.id, action: 'SECURECHAT_TEAM_' + action.toUpperCase(), entityType: 'User', entityId: String(user.id), newValues: { email: user.email }, req });
  return { ok: true };
}

async function pendingCount() {
  return Member.count({ where: { status: 'pending' } });
}

module.exports = { register, requestWithoutCode, verifyRegister, resendCode, loginGate, canUse, list, decide, pendingCount, statusMessage };
