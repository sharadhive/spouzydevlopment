/**
 * Email codes, mail driver and staff passwords: end-to-end checks through the real API.
 *   - built-in SMTP client against a local fake SMTP server (SSL, STARTTLS, wrong password)
 *   - mail driver settings (admin), test email, password never sent back to the browser
 *   - sign-up with an email code, resend wait, wrong / used codes
 *   - customer password change with a code, forgotten password reset with a code
 *   - staff cannot change their own password; administrator sets it (optional login email)
 * Uses the TEST database (spouzy_test, prepared by `npm test`). Run: node tests/test-email-codes.js
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_NAME_TEST || 'spouzy_test';
// the .env mail settings must not be used by the tests
['MAIL_DRIVER', 'MAIL_MAILER', 'MAIL_HOST', 'MAIL_USERNAME', 'MAIL_PASSWORD'].forEach(k => { delete process.env[k]; });

const http = require('http');
const assert = require('assert');
const { createFakeSmtpServer } = require('./helpers/fake-smtp-server');
const smtp = require('../src/services/mail/smtp-client');

const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { results.push([name, true]); console.log('PASS', name); },
    err => { results.push([name, false]); console.log('FAIL', name, '-', err.message); }
  );
}

async function main() {
  if (global.__spouzyTestReady) await global.__spouzyTestReady;
  const app = require('../src/app');
  const models = require('../src/models');
  const mailService = require('../src/services/mail.service');
  const { hashPassword } = require('../src/config/security');
  const outbox = mailService._outbox;

  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  // tiny HTTP client with a cookie jar per "browser"
  function browser() {
    const jar = {};
    const b = {
      jar,
      async req(method, path, body, headers = {}) {
        const data = body ? JSON.stringify(body) : null;
        const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
        const h = { Accept: 'application/json', ...headers };
        if (cookie) h.Cookie = cookie;
        if (data) { h['Content-Type'] = 'application/json'; h['Content-Length'] = Buffer.byteLength(data); }
        if (method !== 'GET' && jar.spouzy_csrf && !h['X-CSRF-Token']) h['X-CSRF-Token'] = decodeURIComponent(jar.spouzy_csrf);
        return new Promise((resolve, reject) => {
          const r = http.request({ host: '127.0.0.1', port, path, method, headers: h }, res => {
            let buf = '';
            (res.headers['set-cookie'] || []).forEach(c => {
              const [kv] = c.split(';');
              const i = kv.indexOf('=');
              const k = kv.slice(0, i).trim();
              const v = kv.slice(i + 1).trim();
              if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || v === '') delete jar[k]; else jar[k] = v;
            });
            res.on('data', c => { buf += c; });
            res.on('end', () => { let j; try { j = JSON.parse(buf); } catch (e) { j = buf; } resolve({ status: res.statusCode, body: j }); });
          });
          r.on('error', reject);
          if (data) r.write(data);
          r.end();
        });
      },
      async csrf() { await b.req('GET', '/api/health'); }
    };
    return b;
  }
  const lastCode = () => { const m = outbox[outbox.length - 1]; const x = m && /\b(\d{6})\b/.exec(m.subject); return x ? x[1] : null; };
  const stamp = Date.now().toString(36);
  const email = n => `otp-${n}-${stamp}@example.com`;
  const phone = n => `+91 9${String(Date.now() + n).slice(-9)}`;
  const createdEmails = [];

  // --- an administrator and a staff member for the checks
  const adminRole = await models.Role.findOne({ where: { slug: 'admin' } });
  const opsRole = await models.Role.findOne({ where: { slug: 'operations_staff' } });
  const adminEmail = email('admin');
  await models.User.create({ email: adminEmail, password_hash: await hashPassword('Admin-Pass-1'), first_name: 'Test', last_name: 'Admin', role_id: adminRole.id, is_active: true });
  createdEmails.push(adminEmail);
  const staffEmail = email('staff');
  await models.User.create({ email: staffEmail, password_hash: await hashPassword('Staff-Pass-1'), first_name: 'Test', last_name: 'Staff', role_id: opsRole.id, is_active: true, must_change_password: true });
  createdEmails.push(staffEmail);

  const adminLogin = await browser().req('POST', '/api/auth/login', { email: adminEmail, password: 'Admin-Pass-1' });
  const AUTH = { Authorization: `Bearer ${adminLogin.body.token}` };
  const admin = browser();
  const saveMail = body => admin.req('PUT', '/api/admin/mail-config', body, AUTH);

  try {
    await check('SMTP client: STARTTLS + login + send', async () => {
      const srv = createFakeSmtpServer({ mode: 'starttls' });
      const p = await srv.start();
      await smtp.sendMail({ host: '127.0.0.1', port: p, security: 'starttls', user: 'mailer@example.test', pass: 'S3cret-pass', rejectUnauthorized: false },
        { from: 'mailer@example.test', fromName: 'SPOUZY', to: 'a@example.com', subject: 'Code 123456 ✓', text: 'Hello', html: '<p>Hello</p>' });
      await srv.stop();
      assert.strictEqual(srv.messages.length, 1);
      assert.ok(srv.messages[0].secure && srv.messages[0].authed);
      assert.ok(/Subject: =\?UTF-8\?B\?/.test(srv.messages[0].raw), 'non-ASCII subject is encoded');
    });
    await check('SMTP client: SSL (465 style) with AUTH LOGIN only', async () => {
      const srv = createFakeSmtpServer({ mode: 'ssl', authMethods: ['LOGIN'] });
      const p = await srv.start();
      await smtp.sendMail({ host: '127.0.0.1', port: p, security: 'ssl', user: 'mailer@example.test', pass: 'S3cret-pass', rejectUnauthorized: false },
        { from: 'mailer@example.test', to: 'a@example.com', subject: 'Hi', text: 'Hello' });
      await srv.stop();
      assert.strictEqual(srv.messages.length, 1);
    });
    await check('SMTP client: wrong password gives a clear message', async () => {
      const srv = createFakeSmtpServer({ mode: 'ssl' });
      const p = await srv.start();
      await assert.rejects(smtp.verify({ host: '127.0.0.1', port: p, security: 'ssl', user: 'mailer@example.test', pass: 'nope', rejectUnauthorized: false }),
        e => e.code === 'EAUTH' && /App password/.test(e.friendly));
      await srv.stop();
    });
    await check('SMTP client: certificate check is on unless "allow self-signed" is ticked', async () => {
      const srv = createFakeSmtpServer({ mode: 'ssl' });
      const p = await srv.start();
      await assert.rejects(smtp.verify({ host: '127.0.0.1', port: p, security: 'ssl', user: 'mailer@example.test', pass: 'S3cret-pass' }), e => /certificate/.test(e.friendly));
      await srv.stop();
    });

    await check('Mail off: website reports no email codes; sign-up works without a code (as before)', async () => {
      await models.MailConfig.sync();
      await models.MailConfig.destroy({ where: {} });
      mailService.clearCache();
      const st = await browser().req('GET', '/api/auth/customer/email-codes');
      assert.deepStrictEqual(st.body.data, { email_codes: false, signup_code: false, password_code: false, reset_by_email: false, login_code: false });
      const b = browser();
      const r = await b.req('POST', '/api/auth/customer/register', { name: 'Plain Signup', email: email('plain'), phone: phone(1), password: 'Plain-Pass-1', consent: true });
      createdEmails.push(email('plain'));
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      assert.ok(b.jar.spouzy_session);
    });

    await check('Admin: only administrators (settings:mail) can open the mail driver', async () => {
      const staff = await browser().req('POST', '/api/auth/login', { email: staffEmail, password: 'Staff-Pass-1' });
      const r = await browser().req('GET', '/api/admin/mail-config', null, { Authorization: `Bearer ${staff.body.token}` });
      assert.strictEqual(r.status, 403);
    });

    await check('Admin: SMTP driver saved, password never sent back, test email through the SMTP server', async () => {
      const srv = createFakeSmtpServer({ mode: 'starttls' });
      const p = await srv.start();
      const bad = await saveMail({ driver: 'smtp', provider: 'custom', host: 'https://mail.example.test', port: p, security: 'starttls', username: 'mailer@example.test', password: 'x', from_email: 'mailer@example.test', is_active: true });
      assert.strictEqual(bad.status, 400);
      assert.ok(bad.body.errors && bad.body.errors.host);
      const r = await saveMail({ driver: 'smtp', provider: 'custom', host: 'localhost', port: p, security: 'starttls', username: 'mailer@example.test', password: 'S3cret-pass', from_email: 'mailer@example.test', from_name: 'SPOUZY', allow_self_signed: true, is_active: true });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.ok(!JSON.stringify(r.body).includes('S3cret-pass'), 'password not in the response');
      assert.strictEqual(r.body.data.has_password, true);
      const row = await models.MailConfig.findOne();
      assert.ok(row.encrypted_password && !row.encrypted_password.includes('S3cret-pass'), 'password stored encrypted');
      const t = await admin.req('POST', '/api/admin/mail-config/test', { to: 'owner@example.com' }, AUTH);
      assert.strictEqual(t.status, 200, JSON.stringify(t.body));
      assert.strictEqual(srv.messages.length, 1);
      assert.deepStrictEqual(srv.messages[0].to, ['owner@example.com']);
      assert.strictEqual(t.body.data.last_test_ok, true);
      // saving again without a password keeps the saved one
      const again = await saveMail({ driver: 'smtp', provider: 'custom', host: 'localhost', port: p, security: 'starttls', username: 'mailer@example.test', from_email: 'mailer@example.test', allow_self_signed: true, is_active: true });
      assert.strictEqual(again.status, 200);
      assert.strictEqual(again.body.data.has_password, true);
      // wrong password -> clear error for the admin
      const t2 = await admin.req('POST', '/api/admin/mail-config/test', { to: 'owner@example.com', settings: { driver: 'smtp', host: 'localhost', port: p, security: 'starttls', username: 'mailer@example.test', password: 'wrong', from_email: 'mailer@example.test', allow_self_signed: true } }, AUTH);
      assert.strictEqual(t2.status, 400);
      assert.ok(/Login failed/.test(t2.body.message), t2.body.message);
      await srv.stop();
    });

    // the rest uses the log driver (codes are read from the test outbox)
    await saveMail({ driver: 'log', is_active: true, otp_signup: true, otp_password: true });

    let challenge;
    const signupEmail = email('new');
    const signupPhone = phone(2);
    const signup = browser();
    await check('Sign-up with email code: the account is created only after the code', async () => {
      const st = await browser().req('GET', '/api/auth/customer/email-codes');
      assert.strictEqual(st.body.data.signup_code, true);
      const r = await signup.req('POST', '/api/auth/customer/register', { name: 'Code Person', email: signupEmail, phone: signupPhone, password: 'Code-Pass-1', consent: true, source: 'Test' });
      createdEmails.push(signupEmail);
      assert.strictEqual(r.status, 202, JSON.stringify(r.body));
      assert.strictEqual(r.body.otp_required, true);
      challenge = r.body.data.challenge_id;
      assert.ok(/•/.test(r.body.data.masked_email));
      assert.ok(!signup.jar.spouzy_session, 'not logged in yet');
      assert.strictEqual(await models.User.count({ where: { email: signupEmail } }), 0);
      assert.strictEqual(outbox[outbox.length - 1].to, signupEmail);
      assert.ok(lastCode());
    });
    await check('Sign-up: resend must wait; wrong code counts down', async () => {
      const rs = await signup.req('POST', '/api/auth/customer/code/resend', { challenge_id: challenge });
      assert.strictEqual(rs.status, 429);
      const wrong = await signup.req('POST', '/api/auth/customer/register/verify', { challenge_id: challenge, code: lastCode() === '000000' ? '111111' : '000000' });
      assert.strictEqual(wrong.status, 400);
      assert.ok(/4 tries left/.test(wrong.body.message), wrong.body.message);
    });
    await check('Sign-up: after the wait a new code is sent and the old one stops working; expired codes are refused', async () => {
      const oldCode = lastCode();
      await models.EmailOtp.update({ last_sent_at: new Date(Date.now() - 60 * 1000) }, { where: { uuid: challenge } });
      const rs = await signup.req('POST', '/api/auth/customer/code/resend', { challenge_id: challenge });
      assert.strictEqual(rs.status, 200, JSON.stringify(rs.body));
      const newCode = lastCode();
      if (newCode !== oldCode) {
        const old = await signup.req('POST', '/api/auth/customer/register/verify', { challenge_id: challenge, code: oldCode });
        assert.strictEqual(old.status, 400);
      }
      const row = await models.EmailOtp.findOne({ where: { uuid: challenge } });
      const keep = row.expires_at;
      await row.update({ expires_at: new Date(Date.now() - 1000) });
      const exp = await signup.req('POST', '/api/auth/customer/register/verify', { challenge_id: challenge, code: newCode });
      assert.strictEqual(exp.status, 410);
      await row.update({ expires_at: keep, attempts: 0 });
    });
    await check('Sign-up: right code creates the account and logs in; the code works once', async () => {
      const code = lastCode();
      const ok = await signup.req('POST', '/api/auth/customer/register/verify', { challenge_id: challenge, code });
      assert.strictEqual(ok.status, 201, JSON.stringify(ok.body));
      assert.ok(signup.jar.spouzy_session);
      const me = await signup.req('GET', '/api/auth/me');
      assert.strictEqual(me.body.user.email, signupEmail);
      assert.strictEqual(me.body.user.can_change_password, true);
      const again = await browser().req('POST', '/api/auth/customer/register/verify', { challenge_id: challenge, code });
      assert.strictEqual(again.status, 410);
      const login = await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Code-Pass-1' });
      assert.strictEqual(login.status, 200);
    });
    await check('Sign-up: an email already registered is refused before any code is sent', async () => {
      const before = outbox.length;
      const r = await browser().req('POST', '/api/auth/customer/register', { name: 'Dup', email: signupEmail, phone: phone(3), password: 'Code-Pass-1', consent: true });
      assert.strictEqual(r.status, 409);
      assert.strictEqual(outbox.length, before);
    });

    await check('Customer password change needs the email code', async () => {
      await signup.csrf();
      const s1 = await signup.req('POST', '/api/auth/change-password', { currentPassword: 'Code-Pass-1', newPassword: 'Newer-Pass-2' });
      assert.strictEqual(s1.status, 202, JSON.stringify(s1.body));
      assert.strictEqual(outbox[outbox.length - 1].to, signupEmail);
      assert.ok(/change your password/.test(outbox[outbox.length - 1].subject));
      // not changed yet
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Code-Pass-1' })).status, 200);
      const s2 = await signup.req('POST', '/api/auth/change-password', { challenge_id: s1.body.data.challenge_id, code: lastCode() });
      assert.strictEqual(s2.status, 200, JSON.stringify(s2.body));
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Newer-Pass-2' })).status, 200);
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Code-Pass-1' })).status, 401);
    });

    await check('Forgotten password: code by email, new password, logged in, old sessions ended', async () => {
      const other = browser();
      assert.strictEqual((await other.req('POST', '/api/auth/customer/password/forgot', { identifier: email('nobody') })).status, 404);
      assert.strictEqual((await other.req('POST', '/api/auth/customer/password/forgot', { identifier: staffEmail })).status, 404, 'staff cannot reset by email');
      const f = await other.req('POST', '/api/auth/customer/password/forgot', { identifier: signupEmail });
      assert.strictEqual(f.status, 200, JSON.stringify(f.body));
      const weak = await other.req('POST', '/api/auth/customer/password/reset', { challenge_id: f.body.data.challenge_id, code: lastCode(), newPassword: 'weak' });
      assert.strictEqual(weak.status, 400);
      const r = await other.req('POST', '/api/auth/customer/password/reset', { challenge_id: f.body.data.challenge_id, code: lastCode(), newPassword: 'Reset-Pass-3' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.ok(other.jar.spouzy_session);
      assert.strictEqual((await signup.req('GET', '/api/auth/me')).status, 401, 'the other browser was logged out');
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Reset-Pass-3' })).status, 200);
    });

    await check('Forgot password: the code alone logs in and keeps the password (new password optional)', async () => {
      const b = browser();
      const f = await b.req('POST', '/api/auth/customer/password/forgot', { identifier: signupEmail });
      assert.strictEqual(f.status, 200, JSON.stringify(f.body));
      const r = await b.req('POST', '/api/auth/customer/password/reset', { challenge_id: f.body.data.challenge_id, code: lastCode() });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      assert.strictEqual(r.body.password_changed, false);
      assert.ok(b.jar.spouzy_session);
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Reset-Pass-3' })).status, 200, 'old password still works');
    });

    await check('Customer can change the password without the current one; the email code confirms it', async () => {
      const b = browser();
      const f = await b.req('POST', '/api/auth/customer/login/code', { identifier: signupEmail });
      await b.req('POST', '/api/auth/customer/login/code/verify', { challenge_id: f.body.data.challenge_id, code: lastCode() });
      await b.csrf();
      const s1 = await b.req('POST', '/api/auth/change-password', { currentPassword: '', newPassword: 'Fresh-Pass-4' });
      assert.strictEqual(s1.status, 202, JSON.stringify(s1.body));
      const s2 = await b.req('POST', '/api/auth/change-password', { challenge_id: s1.body.data.challenge_id, code: lastCode() });
      assert.strictEqual(s2.status, 200, JSON.stringify(s2.body));
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login', { identifier: signupEmail, password: 'Fresh-Pass-4' })).status, 200);
      // put the earlier password back for the checks below
      await models.User.update({ password_hash: await hashPassword('Reset-Pass-3') }, { where: { email: signupEmail } });
    });

    await check('Log in with an email code (by email or mobile); staff and unknown accounts get no code', async () => {
      await models.EmailOtp.destroy({ where: { email: signupEmail } }); // reset the hourly code limit used up above
      const st = await browser().req('GET', '/api/auth/customer/email-codes');
      assert.strictEqual(st.body.data.login_code, true);
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login/code', { identifier: email('nobody') })).status, 404);
      assert.strictEqual((await browser().req('POST', '/api/auth/customer/login/code', { identifier: staffEmail })).status, 404);
      const b = browser();
      const s1 = await b.req('POST', '/api/auth/customer/login/code', { identifier: signupEmail });
      assert.strictEqual(s1.status, 200, JSON.stringify(s1.body));
      assert.ok(/login code/.test(outbox[outbox.length - 1].subject));
      const wrong = await b.req('POST', '/api/auth/customer/login/code/verify', { challenge_id: s1.body.data.challenge_id, code: lastCode() === '000000' ? '111111' : '000000' });
      assert.strictEqual(wrong.status, 400);
      assert.ok(!b.jar.spouzy_session);
      const ok = await b.req('POST', '/api/auth/customer/login/code/verify', { challenge_id: s1.body.data.challenge_id, code: lastCode(), source: 'Test' });
      assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
      assert.ok(b.jar.spouzy_session);
      assert.strictEqual((await b.req('GET', '/api/auth/me')).body.user.email, signupEmail);
      // by mobile number: the code still goes to the account email
      const byPhone = await browser().req('POST', '/api/auth/customer/login/code', { identifier: signupPhone });
      assert.strictEqual(byPhone.status, 200, JSON.stringify(byPhone.body));
      assert.strictEqual(outbox[outbox.length - 1].to, signupEmail);
      // a sign-up code cannot be used to log in
      const other = await browser().req('POST', '/api/auth/customer/login/code/verify', { challenge_id: challenge, code: '123456' });
      assert.ok([400, 410].includes(other.status));
    });

    await check('Login with code can be switched off in the mail driver', async () => {
      await saveMail({ driver: 'log', is_active: true, otp_signup: true, otp_password: true, otp_login: false });
      const st = await browser().req('GET', '/api/auth/customer/email-codes');
      assert.strictEqual(st.body.data.login_code, false);
      const r = await browser().req('POST', '/api/auth/customer/login/code', { identifier: signupEmail });
      assert.strictEqual(r.status, 503);
      await saveMail({ driver: 'log', is_active: true, otp_signup: true, otp_password: true, otp_login: true });
    });

    await check('Staff cannot change their own password; /me says so and hides the old reminder', async () => {
      const s = await browser().req('POST', '/api/auth/login', { email: staffEmail, password: 'Staff-Pass-1' });
      const H = { Authorization: `Bearer ${s.body.token}` };
      const me = await browser().req('GET', '/api/auth/me', null, H);
      assert.strictEqual(me.body.user.can_change_password, false);
      assert.strictEqual(me.body.user.must_change_password, false);
      const r = await browser().req('POST', '/api/auth/change-password', { currentPassword: 'Staff-Pass-1', newPassword: 'Mine-Pass-9' }, H);
      assert.strictEqual(r.status, 403);
    });

    await check('Administrator creates staff with login details by email; staff keep the admin password', async () => {
      const newStaff = email('ops');
      createdEmails.push(newStaff);
      const before = outbox.length;
      const r = await admin.req('POST', '/api/admin/users', { name: 'Ops Person', email: newStaff, phone: '+91 90000 00001', password: 'Given-Pass-7', role_id: opsRole.id, send_login_email: true }, AUTH);
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      assert.strictEqual(r.body.login_email.sent, true);
      assert.strictEqual(outbox.length, before + 1);
      assert.ok(/Given-Pass-7/.test(outbox[outbox.length - 1].text));
      const u = await models.User.findOne({ where: { email: newStaff } });
      assert.strictEqual(!!u.must_change_password, false);
      const login = await browser().req('POST', '/api/auth/login', { email: newStaff, password: 'Given-Pass-7' });
      assert.strictEqual(login.status, 200);
      // the administrator changes email and password
      const changed = email('ops2');
      createdEmails.push(changed);
      const e = await admin.req('PUT', `/api/admin/users/${u.id}`, { email: changed, password: 'Second-Pass-8', send_login_email: false }, AUTH);
      assert.strictEqual(e.status, 200, JSON.stringify(e.body));
      assert.strictEqual((await browser().req('POST', '/api/auth/login', { email: changed, password: 'Second-Pass-8' })).status, 200);
      const dupe = await admin.req('PUT', `/api/admin/users/${u.id}`, { email: adminEmail }, AUTH);
      assert.strictEqual(dupe.status, 400);
    });

    await check('Turning sign-up codes off in the mail driver goes back to direct sign-up', async () => {
      await saveMail({ driver: 'log', is_active: true, otp_signup: false, otp_password: true });
      const r = await browser().req('POST', '/api/auth/customer/register', { name: 'Direct Two', email: email('direct2'), phone: phone(4), password: 'Plain-Pass-1', consent: true });
      createdEmails.push(email('direct2'));
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
    });
  } finally {
    // clean up the test records
    try {
      const users = await models.User.findAll({ where: { email: createdEmails } });
      const ids = users.map(u => u.id);
      if (ids.length) {
        await models.Session.destroy({ where: { user_id: ids } });
        await models.CustomerActivity.destroy({ where: { user_id: ids } }).catch(() => {});
        await models.AuditLog.destroy({ where: { user_id: ids } }).catch(() => {});
        await models.User.destroy({ where: { id: ids } });
      }
      await models.EmailOtp.destroy({ where: { email: createdEmails } }).catch(() => {});
      await models.MailConfig.destroy({ where: {} }).catch(() => {});
    } catch (e) { console.log('cleanup:', e.message); }
    server.close();
  }

  const failed = results.filter(r => !r[1]).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
