const express = require('express');
const router = express.Router();
const authService = require('../services/auth.service');
const { authenticate } = require('../middlewares/auth.middleware');
const { authLimiter, customerAuthLimiter } = require('../middlewares/rateLimit.middleware');
const { sendError } = require('../config/validation');
const activityService = require('../services/activity.service');
const rateLimit = require('express-rate-limit');

// "Does an account exist?" checks from the booking page
const accountCheckLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Please try again in a few minutes.' }
});

const { getEffectivePermissions } = require('../middlewares/rbac.middleware');
const mailService = require('../services/mail.service');
const otpService = require('../services/otp.service');

// Email codes: asking for a code (sending email) and typing the code
const codeSendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many codes were requested. Please try again in a few minutes.' }
});
const codeCheckLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many wrong codes. Please try again in a few minutes.' }
});

const STRONG_PASSWORD = pw => String(pw || '').length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);
const WEAK_PASSWORD_MSG = 'Password must be at least 8 characters with an upper-case letter, a lower-case letter and a number.';

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
}

/** Only administrators change their own staff password; other staff ask an administrator. */
function canChangeOwnPassword(user) {
  const slug = user && user.role && user.role.slug;
  return slug === 'customer' || slug === 'admin';
}

// Unified / Admin Login
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const result = await authService.loginAdmin({ email, password, req });

    // Set secure HTTP-only session cookie
    res.cookie('spouzy_session', result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
    });

    res.json({
      success: true,
      message: 'Login successful',
      token: result.token,
      user: result.user
    });
  } catch (err) {
    res.status(401).json({ success: false, message: err.message });
  }
});

// Customer accounts (website). A readable `spouzy_customer` flag cookie tells the website
// to show "My Account"; the session itself stays in the HTTP-only cookie.
const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
function setCustomerCookies(res, token) {
  res.cookie('spouzy_session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE
  });
  res.cookie('spouzy_customer', '1', {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: SESSION_MAX_AGE
  });
}

// Customer Registration. When the mail driver is on, the account is created only after the
// 6-digit code from the email is entered (POST /customer/register/verify); otherwise straight away.
router.post('/customer/register', customerAuthLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const input = {
      name: b.name, firstName: b.firstName, lastName: b.lastName,
      email: b.email, phone: b.phone, password: b.password, consent: b.consent,
      category: b.category !== undefined ? b.category : b.special_category
    };
    if (await mailService.otpRequired('signup')) {
      const data = await authService.validateCustomerSignup(input);
      const { hashPassword } = require('../config/security');
      const challenge = await otpService.start({
        purpose: 'signup',
        email: data.email,
        name: data.fullName,
        ip: clientIp(req),
        payload: {
          fullName: data.fullName,
          email: data.email,
          phone: data.phone,
          passwordHash: await hashPassword(data.password),
          source: b.source ? String(b.source).slice(0, 60) : ''
        }
      });
      return res.status(202).json({
        success: true,
        otp_required: true,
        message: `We have sent a 6-digit code to ${challenge.masked_email}. Enter it to create your account.`,
        data: challenge
      });
    }
    await authService.registerCustomer(input);
    const result = await authService.loginCustomer({ email: b.email, password: b.password, req });
    setCustomerCookies(res, result.token);
    await activityService.record(result.user.id, 'signup', { req, label: b.source ? String(b.source) : 'Sign-up form' });
    await require('../services/tracking.service').recordSource('customer', result.user.id, req);
    res.status(201).json({
      success: true,
      message: 'Your account has been created.',
      user: result.user
    });
  } catch (err) {
    sendError(res, err);
  }
});

// Sign-up step 2: the code from the email creates the account and logs the customer in
router.post('/customer/register/verify', codeCheckLimiter, async (req, res) => {
  let checked = null;
  try {
    const b = req.body || {};
    checked = await otpService.verify(b.challenge_id, b.code, ['signup']);
    const p = checked.payload;
    let created;
    try {
      created = await authService.createCustomer({ fullName: p.fullName, email: p.email, phone: p.phone, passwordHash: p.passwordHash });
    } catch (e) {
      if (e.status !== 409) await otpService.release(checked.row); // not the customer's fault: the code can be used again
      throw e;
    }
    const user = await require('../models').User.findByPk(created.id, { include: [{ model: require('../models').Role, as: 'role' }] });
    const result = await authService.startCustomerSession(user, { req });
    setCustomerCookies(res, result.token);
    await activityService.record(user.id, 'signup', { req, label: (p.source || 'Sign-up form') + ' · email verified' });
    await require('../services/tracking.service').recordSource('customer', user.id, req);
    res.status(201).json({ success: true, message: 'Your email is verified and your account has been created.', user: result.user });
  } catch (err) {
    if (!err.status) console.error('[auth] sign-up verification failed:', err.message);
    sendError(res, err.status ? err : Object.assign(new Error('Could not create the account right now. Please try again.'), { status: 500 }));
  }
});

// Any step: send a new code for the same request (after the waiting time)
router.post('/customer/code/resend', codeSendLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const challenge = await otpService.resend(b.challenge_id, ['signup', 'password_reset', 'password_change', 'login']);
    res.json({ success: true, message: `A new code has been sent to ${challenge.masked_email}.`, data: challenge });
  } catch (err) {
    sendError(res, err);
  }
});

// Which email-code steps are switched on (the website uses this to show the right forms)
router.get('/customer/email-codes', async (req, res) => {
  try {
    res.json({ success: true, data: await mailService.publicStatus() });
  } catch (err) {
    res.json({ success: true, data: { email_codes: false, signup_code: false, password_code: false, reset_by_email: false, login_code: false } });
  }
});

// Log in with an email code instead of the password, step 1: email a code to the account email
router.post('/customer/login/code', codeSendLimiter, async (req, res) => {
  try {
    if (!(await mailService.otpRequired('login'))) {
      return res.status(503).json({ success: false, code: 'EMAIL_OFF', message: 'Login with an email code is not available right now. Please log in with your password.' });
    }
    const identifier = String((req.body || {}).identifier || (req.body || {}).email || '').trim();
    if (!identifier) return res.status(400).json({ success: false, message: 'Enter the email or mobile number of your account.', errors: { identifier: 'Required' } });
    const user = await authService.findCustomer(identifier);
    if (!user || !user.role || user.role.slug !== 'customer' || !user.is_active) {
      return res.status(404).json({ success: false, message: 'We could not find a customer account with this email or mobile number.', errors: { identifier: 'Not found' } });
    }
    const challenge = await otpService.start({ purpose: 'login', email: user.email, userId: user.id, name: user.first_name, ip: clientIp(req) });
    res.json({ success: true, message: `We have sent a 6-digit login code to ${challenge.masked_email}.`, data: challenge });
  } catch (err) {
    sendError(res, err);
  }
});

// Log in with an email code, step 2: the code logs the customer in
router.post('/customer/login/code/verify', codeCheckLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const models = require('../models');
    const { row } = await otpService.verify(b.challenge_id, b.code, ['login']);
    const user = await models.User.findByPk(row.user_id, { include: [{ model: models.Role, as: 'role' }] });
    if (!user || !user.role || user.role.slug !== 'customer' || !user.is_active) {
      return res.status(404).json({ success: false, message: 'This account is not available. Please contact us.' });
    }
    const result = await authService.startCustomerSession(user, { req });
    setCustomerCookies(res, result.token);
    await activityService.record(user.id, 'login', { req, label: (b.source ? String(b.source).slice(0, 60) + ' · ' : '') + 'email code' });
    res.json({ success: true, message: 'Login successful', user: result.user });
  } catch (err) {
    if (!err.status) console.error('[auth] login with code failed:', err.message);
    sendError(res, err.status ? err : Object.assign(new Error('Could not log in right now. Please try again.'), { status: 500 }));
  }
});

// Forgotten password, step 1: email a code to the customer's account email
router.post('/customer/password/forgot', codeSendLimiter, async (req, res) => {
  try {
    if (!(await mailService.otpRequired('password'))) {
      return res.status(503).json({ success: false, code: 'EMAIL_OFF', message: 'Password reset by email is not available right now. Please ask our team on WhatsApp.' });
    }
    const identifier = String((req.body || {}).identifier || (req.body || {}).email || '').trim();
    if (!identifier) return res.status(400).json({ success: false, message: 'Enter the email or mobile number of your account.', errors: { identifier: 'Required' } });
    const user = await authService.findCustomer(identifier);
    if (!user || !user.role || user.role.slug !== 'customer' || !user.is_active) {
      return res.status(404).json({ success: false, message: 'We could not find a customer account with this email or mobile number.', errors: { identifier: 'Not found' } });
    }
    const challenge = await otpService.start({ purpose: 'password_reset', email: user.email, userId: user.id, name: user.first_name, ip: clientIp(req) });
    await activityService.record(user.id, 'password_reset_requested', { req });
    res.json({ success: true, message: `We have sent a 6-digit code to ${challenge.masked_email}.`, data: challenge });
  } catch (err) {
    sendError(res, err);
  }
});

// Forgotten password, step 2: the code logs the customer in. A new password is optional:
// given -> saved (and other devices logged out); left empty -> the password stays as it was.
router.post('/customer/password/reset', codeCheckLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const newPassword = b.newPassword === undefined || b.newPassword === null ? '' : String(b.newPassword);
    if (newPassword && !STRONG_PASSWORD(newPassword)) {
      return res.status(400).json({ success: false, message: WEAK_PASSWORD_MSG, errors: { newPassword: WEAK_PASSWORD_MSG } });
    }
    const models = require('../models');
    const { hashPassword } = require('../config/security');
    const { row } = await otpService.verify(b.challenge_id, b.code, ['password_reset']);
    const user = await models.User.findByPk(row.user_id, { include: [{ model: models.Role, as: 'role' }] });
    if (!user || !user.role || user.role.slug !== 'customer' || !user.is_active) {
      return res.status(404).json({ success: false, message: 'This account is not available. Please contact us.' });
    }
    if (newPassword) {
      await user.update({ password_hash: await hashPassword(newPassword), must_change_password: false });
      await models.Session.destroy({ where: { user_id: user.id } }); // log out everywhere
    }
    const result = await authService.startCustomerSession(user, { req });
    setCustomerCookies(res, result.token);
    if (newPassword) await activityService.record(user.id, 'password_reset', { req });
    else await activityService.record(user.id, 'login', { req, label: 'Forgot password · email code' });
    res.json({
      success: true,
      password_changed: !!newPassword,
      message: newPassword ? 'Your new password is saved and you are logged in.' : 'You are logged in. Your password was not changed.',
      user: result.user
    });
  } catch (err) {
    if (!err.status) console.error('[auth] password reset failed:', err.message);
    sendError(res, err.status ? err : Object.assign(new Error('Could not reset the password right now. Please try again.'), { status: 500 }));
  }
});

// Customer Login
router.post('/customer/login', customerAuthLimiter, async (req, res) => {
  try {
    const b = req.body || {};
    const identifier = String(b.identifier || b.email || '').trim();
    if (!identifier || !b.password) {
      return res.status(400).json({ success: false, message: 'Please enter your email or mobile number and your password.' });
    }
    try {
      const result = await authService.loginCustomer({ email: identifier, password: b.password, req });
      setCustomerCookies(res, result.token);
      await activityService.record(result.user.id, 'login', { req, label: b.source ? String(b.source) : 'Login form' });
      return res.json({
        success: true,
        message: 'Login successful',
        user: result.user
      });
    } catch (e) {
      const known = await authService.findCustomer(identifier);
      if (known && known.role && known.role.slug === 'customer') {
        await activityService.record(known.id, 'login_failed', { req });
      }
      return res.status(401).json({ success: false, message: 'Incorrect email/mobile or password.' });
    }
  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not log in right now. Please try again.' });
  }
});

// Booking page: is there already an account for this email / mobile?
router.post('/customer/check', accountCheckLimiter, async (req, res) => {
  try {
    const { email, phone } = req.body || {};
    if (!email && !phone) {
      return res.status(400).json({ success: false, message: 'Enter your email or mobile number.' });
    }
    const result = await authService.checkCustomerAccount({ email, phone });
    res.json({ success: true, data: result });
  } catch (err) {
    sendError(res, err);
  }
});

// Get Current Profile
router.get('/me', authenticate, async (req, res) => {
  const u = req.user;
  const roleSlug = u.role?.slug || (typeof u.role === 'string' ? u.role : '');
  const roleName = u.role?.name || (roleSlug ? roleSlug.charAt(0).toUpperCase() + roleSlug.slice(1) : 'User');
  const permissions = getEffectivePermissions(u);

  res.json({
    success: true,
    user: {
      id: u.id,
      email: u.email,
      name: `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.email,
      first_name: u.first_name,
      last_name: u.last_name,
      phone: u.phone,
      must_change_password: !!u.must_change_password && canChangeOwnPassword(u),
      can_change_password: canChangeOwnPassword(u),
      role: {
        id: u.role?.id || null,
        slug: roleSlug,
        name: roleName,
        permissions
      },
      role_slug: roleSlug,
      role_name: roleName,
      permissions,
      effective_permissions: permissions
    }
  });
});

// Change own password.
// - Customers: when the mail driver is on, a code is emailed first and the change is saved only
//   after the code is entered (second call with challenge_id + code).
// - Administrators: current password + new password, as before.
// - Other staff: not allowed; an administrator sets staff passwords (Staff Accounts page).
router.post('/change-password', authLimiter, authenticate, async (req, res) => {
  try {
    const b = req.body || {};
    const models = require('../models');
    const { hashPassword, comparePassword } = require('../config/security');
    const { Op } = require('sequelize');
    const isCustomer = req.user.role && req.user.role.slug === 'customer';
    if (!canChangeOwnPassword(req.user)) {
      return res.status(403).json({ success: false, code: 'ADMIN_SETS_PASSWORD', message: 'Staff passwords are set by the administrator. Please ask your administrator to change your password.' });
    }
    const user = await models.User.findByPk(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

    const finish = async (passwordHash) => {
      await user.update({ password_hash: passwordHash, must_change_password: false });
      await models.Session.destroy({ where: { user_id: user.id, id: { [Op.ne]: req.sessionId } } }); // end all other sessions
      if (isCustomer) await activityService.record(user.id, 'password_changed', { req });
      res.json({ success: true, message: 'Password changed successfully.' });
    };

    // Step 2 (customers with email codes): the code confirms the change prepared in step 1
    if (b.challenge_id) {
      const { row, payload } = await otpService.verify(b.challenge_id, b.code, ['password_change']);
      if (row.user_id !== user.id || !payload.passwordHash) {
        return res.status(400).json({ success: false, message: 'This code belongs to another request. Please start again.' });
      }
      return finish(payload.passwordHash);
    }

    const { currentPassword, newPassword } = b;
    if (!STRONG_PASSWORD(newPassword)) {
      return res.status(400).json({ success: false, message: 'New password must be at least 8 characters with upper-case, lower-case and a number.', errors: { newPassword: 'Too weak' } });
    }
    // Customers with email codes switched on may leave the current password empty (for example after
    // logging in with a code): the code sent to their email confirms the change instead.
    const codeConfirms = isCustomer && await mailService.otpRequired('password');
    if (currentPassword || !codeConfirms) {
      const ok = await comparePassword(String(currentPassword || ''), user.password_hash);
      if (!ok) {
        return res.status(400).json({ success: false, message: codeConfirms ? 'Current password is incorrect. Leave it empty to confirm with an email code instead.' : 'Current password is incorrect.', errors: { currentPassword: 'Incorrect' } });
      }
    }
    if (await comparePassword(String(newPassword), user.password_hash)) {
      return res.status(400).json({ success: false, message: 'New password must be different from the current one.', errors: { newPassword: 'Same as current' } });
    }
    const newHash = await hashPassword(String(newPassword));
    if (isCustomer && await mailService.otpRequired('password')) {
      const challenge = await otpService.start({
        purpose: 'password_change', email: user.email, userId: user.id, name: user.first_name, ip: clientIp(req),
        payload: { passwordHash: newHash }
      });
      return res.status(202).json({
        success: true,
        otp_required: true,
        message: `To confirm, enter the 6-digit code we sent to ${challenge.masked_email}.`,
        data: challenge
      });
    }
    return finish(newHash);
  } catch (err) {
    if (err.status) return sendError(res, err);
    console.error('[auth] change password failed:', err.message);
    res.status(500).json({ success: false, message: 'Could not change the password.' });
  }
});

// Logout
router.post('/logout', authenticate, async (req, res, next) => {
  try {
    const token = req.token || req.sessionId || req.session?.id;
    if (req.user && req.user.role && req.user.role.slug === 'customer') {
      await activityService.record(req.user.id, 'logout', { req });
    }
    await authService.logout(token);
    res.clearCookie('spouzy_session', { path: '/' });
    res.clearCookie('spouzy_customer', { path: '/' });
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
