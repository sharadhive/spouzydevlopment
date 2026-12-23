/**
 * SPOUZY Secure Chat: end-to-end checks through the real API.
 *   - care assistant: greeting, questions one by one, notes for the counsellor, plan suggestions
 *   - privacy: messages encrypted in the database, a client never sees another client's chat or files
 *   - team sign-up with a company email, waiting for admin approval, login only after approval
 *   - inbox, search (name and message text), filters, ticks, typing, live updates (long polling)
 *   - photos: hidden details removed, encrypted on disk, removed after saving / after the last view
 *   - safety words mark the chat urgent and show help numbers; block / unblock; delete one / all
 *   - phone notifications: encrypted Web Push message that only the device can read
 * Uses the TEST database (spouzy_test). Run: node tests/test-secure-chat.js
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_NAME_TEST || 'spouzy_test';
['MAIL_DRIVER', 'MAIL_MAILER', 'MAIL_HOST', 'MAIL_USERNAME', 'MAIL_PASSWORD'].forEach(k => { delete process.env[k]; });

const http = require('http');
const fs = require('fs');
const crypto = require('crypto');
const assert = require('assert');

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
  const { hashPassword } = require('../src/config/security');
  const push = require('../src/services/securechat/push');
  const store = require('../src/services/securechat/media');
  const chat = require('../src/services/securechat/chat');
  if (!global.__spouzyTestReady) {
    for (const name of ['SecureChatThread', 'SecureChatMessage', 'SecureChatMedia', 'SecureChatBlock', 'SecureChatTeamMember', 'SecureChatPushSubscription', 'SecureChatSettings']) await models[name].sync();
    const { ROLE_DEFINITIONS } = require('../src/config/permissions');
    for (const r of ROLE_DEFINITIONS) await models.Role.findOrCreate({ where: { slug: r.slug }, defaults: r });
  }
  await models.SecureChatSettings.destroy({ where: {} });
  await models.SecureChatSettings.create({ alert_minutes: 0 });

  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  function browser() {
    const jar = {};
    return {
      jar,
      async req(method, path, body, headers = {}) {
        let data = null;
        const h = { Accept: 'application/json', ...headers };
        if (body && body.__multipart) { data = body.buffer; h['Content-Type'] = body.type; }
        else if (body) { data = Buffer.from(JSON.stringify(body)); h['Content-Type'] = 'application/json'; }
        if (data) h['Content-Length'] = data.length;
        const cookie = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
        if (cookie) h.Cookie = cookie;
        if (method !== 'GET' && jar.spouzy_csrf && !h['X-CSRF-Token'] && !h.noCsrf) h['X-CSRF-Token'] = decodeURIComponent(jar.spouzy_csrf);
        delete h.noCsrf;
        return new Promise((resolve, reject) => {
          const r = http.request({ host: '127.0.0.1', port, path, method, headers: h }, res => {
            const chunks = [];
            (res.headers['set-cookie'] || []).forEach(c => {
              const [kv] = c.split(';');
              const i = kv.indexOf('=');
              const k = kv.slice(0, i).trim();
              const v = kv.slice(i + 1).trim();
              if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || v === '') delete jar[k]; else jar[k] = v;
            });
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
              const buf = Buffer.concat(chunks);
              let json = null;
              if (/json/.test(res.headers['content-type'] || '')) { try { json = JSON.parse(buf.toString('utf8')); } catch (e) { json = null; } }
              resolve({ status: res.statusCode, body: json, raw: buf, headers: res.headers });
            });
          });
          r.on('error', reject);
          if (data) r.write(data);
          r.end();
        });
      }
    };
  }
  function multipart(fields, file) {
    const boundary = '----spouzy' + crypto.randomBytes(8).toString('hex');
    const parts = [];
    Object.entries(fields).forEach(([k, v]) => parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)));
    if (file) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`));
      parts.push(file.data);
      parts.push(Buffer.from('\r\n'));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`));
    return { __multipart: true, buffer: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
  }
  function fakeJpeg(secret) {
    const app0 = Buffer.concat([Buffer.from([0xFF, 0xE0, 0x00, 0x10]), Buffer.from('JFIF\0'), Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0])]);
    const exifPayload = Buffer.from('Exif\0\0' + secret);
    const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1]), Buffer.from([0, exifPayload.length + 2]), exifPayload]);
    const dqt = Buffer.concat([Buffer.from([0xFF, 0xDB, 0x00, 0x43, 0x00]), Buffer.alloc(64, 1)]);
    const sos = Buffer.concat([Buffer.from([0xFF, 0xDA, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3F, 0x00]), Buffer.from('PIXELDATA-1234567890'), Buffer.from([0xFF, 0xD9])]);
    return Buffer.concat([Buffer.from([0xFF, 0xD8]), app0, app1, dqt, sos]);
  }

  const stamp = Date.now().toString(36);
  const customerRole = await models.Role.findOne({ where: { slug: 'customer' } });
  const adminRole = await models.Role.findOne({ where: { slug: 'admin' } });
  const mkCustomer = async (first, last, phone) => models.User.create({ email: `${first.toLowerCase()}.${stamp}@example.com`, password_hash: await hashPassword('Client-Pass-1'), first_name: first, last_name: last, phone, role_id: customerRole.id, is_active: true });
  const ananya = await mkCustomer('Ananya', 'Rao', '9876500011');
  const vikram = await mkCustomer('Vikram', 'Shah', '9876500022');
  const adminEmail = `admin.${stamp}@spouzy-test.com`;
  await models.User.create({ email: adminEmail, password_hash: await hashPassword('Admin-Pass-1'), first_name: 'Test', last_name: 'Admin', role_id: adminRole.id, is_active: true });

  const A = browser();
  const B = browser();
  const T = browser();
  const ADM = browser();
  await A.req('GET', '/api/health');
  await B.req('GET', '/api/health');
  await T.req('GET', '/api/health');
  await ADM.req('GET', '/api/health');
  assert.strictEqual((await A.req('POST', '/api/auth/customer/login', { identifier: ananya.email, password: 'Client-Pass-1' })).status, 200);
  assert.strictEqual((await B.req('POST', '/api/auth/customer/login', { identifier: vikram.email, password: 'Client-Pass-1' })).status, 200);
  assert.strictEqual((await ADM.req('POST', '/api/auth/login', { email: adminEmail, password: 'Admin-Pass-1' })).status, 200);

  let threadId = 0;
  let lastId = 0;
  const lastOptions = () => A.req('GET', `/api/secure-chat/me/threads/${threadId}/messages`).then(r => {
    const withOpts = r.body.data.messages.filter(m => m.options);
    return withOpts[withOpts.length - 1].options;
  });
  const choose = async (label) => {
    const opts = await lastOptions();
    const o = opts.find(x => x.label === label) || opts.find(x => x.label.startsWith(label));
    assert.ok(o, 'option not found: ' + label + ' in ' + opts.map(x => x.label).join(' | '));
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: o.label, option_id: o.id });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    return r.body.data;
  };

  await check('public config: chat on, notification key, opening hours', async () => {
    const r = await A.req('GET', '/api/secure-chat/config');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.data.enabled, true);
    assert.ok(/^B[A-Za-z0-9_-]{80,}$/.test(r.body.data.push_key), 'VAPID public key');
    assert.ok(r.body.data.hours_text.length > 5);
  });

  await check('a request without the CSRF token is refused', async () => {
    const r = await A.req('POST', '/api/secure-chat/me/threads', {}, { noCsrf: true });
    assert.strictEqual(r.status, 403);
  });

  await check('a visitor who is not logged in gets 401, staff cannot use the client app', async () => {
    assert.strictEqual((await browser().req('GET', '/api/secure-chat/me')).status, 401);
    assert.strictEqual((await ADM.req('GET', '/api/secure-chat/me')).status, 403);
  });

  await check('new chat: gentle greeting, privacy note, knows the account (pending payment)', async () => {
    await models.PackageOrder.create({ order_no: 'SPZ-T-' + stamp, user_id: ananya.id, status: 'pending_payment', payment_status: 'pending', total_minor: 549900, items: [{ name: 'Couple Care Plan', price_minor: 549900, quantity: 1 }] });
    const r = await A.req('POST', '/api/secure-chat/me/threads', {});
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    threadId = r.body.data.thread.id;
    const msgs = r.body.data.messages;
    assert.ok(/Namaste Ananya/.test(msgs[0].text));
    assert.ok(/private/i.test(msgs[1].text) && /encrypted/i.test(msgs[1].text) && /counsellors/i.test(msgs[1].text));
    const last = msgs[msgs.length - 1];
    assert.ok(/payment is still pending/i.test(last.text), 'mentions the pending payment');
    assert.deepStrictEqual(last.options.map(o => o.id), ['go', 'book', 'support', 'human', 'ask']);
    assert.ok(!/team app|team-chat/i.test(JSON.stringify(msgs)), 'nothing about the team app');
  });

  await check('help desk: answers about payment from the client account', async () => {
    let d = await choose('Help with my booking, payment or bill');
    assert.ok(d.messages.some(m => m.options && m.options.some(o => o.id === 'sup:pay')));
    d = await choose('Payment or payment pending');
    const ans = d.messages.find(m => m.from === 'bot');
    assert.ok(/Couple Care Plan/.test(ans.text) && /waiting for payment/i.test(ans.text), ans.text);
    assert.ok(ans.options.some(o => o.id === 'helped'));
    const typed = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'is my payment still pending?' });
    assert.ok(typed.body.data.messages.some(m => m.from === 'bot' && /Couple Care Plan/.test(m.text || '')), 'typed question understood');
    d = await choose('Yes, that helps');
    assert.ok(d.messages.some(m => /glad I could help/i.test(m.text || '')));
  });

  await check('assistant asks one question at a time, kindly, and notes the answers', async () => {
    let d = await choose('I would like guidance');
    assert.ok(d.messages.some(m => m.options && m.options.some(o => o.id === 'svc:pre')));
    d = await choose('Marriage counselling');
    assert.ok(d.messages.some(m => /few short questions/.test(m.text || '')));
    assert.ok(d.messages.some(m => /How long have you been married/.test(m.text || '')));
    d = await choose('5 to 10 years');
    assert.ok(d.messages.some(m => /Every stage of a marriage/.test(m.text || '')), 'kind acknowledgement');
    assert.ok(d.messages.some(m => /weighing on you/.test(m.text || '')));
    d = await choose('Write it in my own words');
    const own = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'We keep arguing about my in-laws visiting every weekend' });
    assert.ok(own.body.data.messages.some(m => /own, or together/.test(m.text || '')), 'attend question');
    d = await choose('Together with my partner');
    d = await choose('Mumbai clinic (Mulund)');
    assert.ok(d.messages.some(m => /Mulund West/.test(m.text || '')));
    d = await choose('Hindi');
    d = await choose('This week');
    const summary = d.messages.find(m => m.kind === 'summary');
    assert.ok(summary, 'summary shown');
    const lines = Object.fromEntries(summary.lines.map(([k, v]) => [k, v]));
    assert.strictEqual(lines['Support with'], 'Marriage counselling');
    assert.strictEqual(lines['Main concern'], 'We keep arguing about my in-laws visiting every weekend');
    assert.strictEqual(lines.Meeting, 'Mumbai clinic (Mulund)');
    const after = d.messages.find(m => m.kind === 'plans' || (m.options && m.options.some(o => o.id === 'book')));
    assert.ok(after, 'plans or booking suggestion');
    if (after.plans) assert.ok(after.plans.some(p => p.recommended), 'one plan is suggested');
    assert.ok(!/guarantee|100%|hurry|only today/i.test(JSON.stringify(d.messages)), 'no pressure words');
  });

  await check('a free question is answered from the website content', async () => {
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'where is your pune clinic' });
    const bot = r.body.data.messages.filter(m => m.from === 'bot');
    assert.ok(bot.length && /Pune|Koregaon/i.test(bot[0].text), bot[0] && bot[0].text);
  });

  await check('messages and notes are encrypted in the database', async () => {
    const rows = await models.SecureChatMessage.findAll({ where: { thread_id: threadId } });
    assert.ok(rows.length > 5);
    rows.forEach(r => assert.ok(r.body_enc.startsWith('v1.') && !/in-laws|Ananya|Pune/i.test(r.body_enc)));
    const t = await models.SecureChatThread.findByPk(threadId);
    assert.ok(t.state_enc.startsWith('v1.') && !/in-laws/.test(t.state_enc));
    assert.strictEqual(t.service_slug, 'post');
  });

  await check('another client cannot open this chat', async () => {
    assert.strictEqual((await B.req('GET', `/api/secure-chat/me/threads/${threadId}/messages`)).status, 404);
    assert.strictEqual((await B.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'hi' })).status, 404);
    const home = await B.req('GET', '/api/secure-chat/me');
    assert.strictEqual(home.body.data.threads.length, 0);
  });


  // ---------------------------------------------------------------------------
  // Booking in the chat, own details, first-time clients, waiting messages
  // ---------------------------------------------------------------------------
  const svcFixture = await models.Service.create({ name: 'Chat Test Counselling ' + stamp, slug: 'chat-test-' + stamp, duration_options: [30, 60], price_30_minor: 150000, price_60_minor: 250000, modes: ['in-person', 'video', 'phone'], is_active: true, sort_order: 999 });
  if (!(await models.Practitioner.count({ where: { is_active: true } }))) await models.Practitioner.create({ name: 'Dr Test Counsellor', title: 'Counsellor', role_type: 'counsellor', is_active: true });
  const lastOptsOf = async (C, tid) => {
    const r = await C.req('GET', `/api/secure-chat/me/threads/${tid}/messages`);
    const withOpts = r.body.data.messages.filter(m => m.options);
    return withOpts[withOpts.length - 1].options;
  };
  const pickOn = async (C, tid, test) => {
    const opts = await lastOptsOf(C, tid);
    const o = typeof test === 'function' ? opts.find(test) : (opts.find(x => x.label === test) || opts.find(x => x.label.startsWith(test)));
    assert.ok(o, 'option not found: ' + test + ' in ' + opts.map(x => x.label).join(' | '));
    const r = await C.req('POST', `/api/secure-chat/me/threads/${tid}/messages`, { text: o.label, option_id: o.id });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    return r.body.data;
  };
  const sayOn = async (C, tid, text, option) => {
    const r = await C.req('POST', `/api/secure-chat/me/threads/${tid}/messages`, option ? { text, option_id: option } : { text });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    return r.body.data;
  };
  const botText = d => d.messages.filter(m => m.from === 'bot').map(m => (m.text || '') + ' ' + (m.lines || []).map(l => l.join(': ')).join(' ')).join('\n');

  let bThread = 0;
  await check('booking in the chat: service, paid or free, mode, real free dates and times, review, confirm', async () => {
    const r = await B.req('POST', '/api/secure-chat/me/threads', {});
    bThread = r.body.data.thread.id;
    let d = await pickOn(B, bThread, 'Book an appointment');
    if (/Which service/i.test(botText(d))) d = await pickOn(B, bThread, svcFixture.name); // asked only when there is more than one service
    assert.ok(/free first consultation, or a paid session/i.test(botText(d)));
    const typeOpts = d.messages.find(m => m.options).options;
    assert.ok(typeOpts.some(o => o.id === 'b_type:free' && /Dates from/.test(o.hint)), 'free consultation shows its first date');
    assert.ok(typeOpts.some(o => o.id === 'b_type:p30' && /₹1,500/.test(o.label)) && typeOpts.some(o => o.id === 'b_type:p60' && /₹2,500/.test(o.label)), 'durations with prices');
    d = await pickOn(B, bThread, 'Paid session, 30 min');
    assert.ok(/How would you like to meet/.test(botText(d)));
    d = await sayOn(B, bThread, 'online please'); // typed answer matches a button
    assert.ok(/next days with open times/i.test(botText(d)), botText(d));
    const dates = d.messages.find(m => m.options).options.filter(o => /^b_date:/.test(o.id));
    assert.ok(dates.length >= 1 && dates.every(o => /free/.test(o.hint)), 'dates with free times');
    d = await pickOn(B, bThread, o => /^b_date:/.test(o.id));
    const times = d.messages.find(m => m.options).options.filter(o => /^b_time:/.test(o.id));
    assert.ok(times.length >= 1 && /(AM|PM)$/.test(times[0].label), 'times shown in 12-hour format');
    d = await pickOn(B, bThread, o => /^b_time:/.test(o.id));
    const review = d.messages.find(m => m.kind === 'summary');
    assert.ok(review && review.options.some(o => o.id === 'b_confirm'), 'review card with confirm button');
    const lines = Object.fromEntries(review.lines);
    assert.strictEqual(lines.Service, svcFixture.name);
    assert.strictEqual(lines.Duration, '30 minutes');
    assert.strictEqual(lines.Fee, '₹1,500');
    assert.strictEqual(lines.Mobile, '9876500022');
    assert.ok(/Terms of Use/.test(botText(d)), 'consent shown before confirming');
    d = await pickOn(B, bThread, 'Add a note for my counsellor');
    d = await sayOn(B, bThread, 'Please speak slowly, I am a little nervous');
    assert.strictEqual(Object.fromEntries(d.messages.find(m => m.kind === 'summary').lines)['Note for your counsellor'], 'Please speak slowly, I am a little nervous');
    d = await sayOn(B, bThread, 'yes');
    const done = d.messages.find(m => m.kind === 'summary' && m.lines.some(l => l[0] === 'Reference'));
    assert.ok(done, 'booking confirmed: ' + botText(d));
    const ref = Object.fromEntries(done.lines).Reference;
    const appt = await models.Appointment.findOne({ where: { reference_no: ref } });
    assert.ok(appt && appt.user_id === vikram.id && appt.duration_minutes === 30 && appt.booking_type === 'paid');
    assert.ok(/\[Booked in SPOUZY Secure Chat\] Please speak slowly/.test(appt.client_notes || ''), 'note kept for the counsellor');
    const after = botText(d);
    assert.ok(/held for 15 minutes|team will contact you/.test(after), 'payment next step: ' + after);
    const payLink = d.messages.flatMap(m => m.links || []).find(l => /^book-appointment\?pay=/.test(l.url));
    if (appt.status === 'hold') assert.ok(payLink && payLink.url.endsWith(encodeURIComponent(ref)), 'pay link for a held session');
    assert.ok(!/guarantee|100%|hurry|only \d+ left/i.test(JSON.stringify(d.messages)), 'no pressure words');
    const mine = await B.req('GET', '/api/customer/appointments');
    const row = mine.body.data.find(a => a.reference_no === ref);
    assert.ok(row && 'hold_expires_at' in row, 'my appointments include the hold time');
  });

  await check('one consultation at a time: a second booking is kindly declined', async () => {
    const d = await sayOn(B, bThread, 'I want to book another appointment');
    assert.ok(/one consultation at a time/i.test(botText(d)), botText(d));
  });
  const nehaPhone = '6' + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
  const neha = await mkCustomer('Neha', 'Patil', '+91 ' + nehaPhone.slice(0, 5) + ' ' + nehaPhone.slice(5));
  const N = browser();
  await N.req('GET', '/api/health');
  assert.strictEqual((await N.req('POST', '/api/auth/customer/login', { identifier: neha.email, password: 'Client-Pass-1' })).status, 200);
  const nThread = (await N.req('POST', '/api/secure-chat/me/threads', {})).body.data.thread.id;
  await check('prices in the chat follow the admin at once: service price and package price', async () => {
    const svc = await models.Service.findOne({ where: { slug: 'couples-therapy' } });
    const pkgs = (await ADM.req('GET', '/api/admin/packages')).body.data;
    const list = Array.isArray(pkgs) ? pkgs : pkgs.packages;
    const pkg = list.find(p => /single session/i.test(p.name));
    const old = svc ? svc.price_60_minor : 0;
    assert.ok(svc && pkg, 'the marriage service and the single session package exist');
    const was = botText(await sayOn(N, nThread, 'marriage counselling fees'));
    assert.ok(/₹/.test(was) && !/₹7,777|₹1,234\b/.test(was), 'a price question shows the present prices: ' + was);
    try {
      const r = await ADM.req('PUT', `/api/admin/services/${svc.id}`, { price_60_minor: 777700 });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      let d = await sayOn(N, nThread, 'marriage counselling fees');
      assert.ok(/₹7,777 for a 60-minute session/.test(botText(d)), 'new service price: ' + botText(d));
      d = await sayOn(N, nThread, 'fees kitni hai');
      assert.ok(/₹7,777/.test(botText(d)), botText(d));
      await models.Package.update({ price_minor: 123400 }, { where: { id: pkg.id } }); // changed by another copy of the app
      await new Promise(ok => setTimeout(ok, 5200));
      d = await sayOn(N, nThread, 'marriage counselling fees');
      assert.ok(/₹1,234\b/.test(botText(d)), 'new package price: ' + botText(d));
    } finally {
      await models.Service.update({ price_60_minor: old }, { where: { id: svc.id } });
      await models.Package.update({ price_minor: pkg.price_minor }, { where: { id: pkg.id } });
      require('../src/services/chat.service').invalidate();
    }
  });

  await check('a client who wants a demo or cannot pay gets the free session, and can book it in the chat', async () => {
    for (const text of ['I want a demo', 'demo chahiye', 'I don’t want to pay anything', 'paise nahi hai', 'I can’t afford it', 'bahut mehnga hai', 'free me baat kar sakte ho kya']) {
      const d = await sayOn(N, nThread, text);
      assert.ok(/do not have to pay|without paying anything/.test(botText(d)) && /30 minutes/.test(botText(d)) && /Dates are open from \d/.test(botText(d)), text + ' => ' + botText(d));
      assert.ok(d.messages.some(m => (m.options || []).some(o => o.id === 'bookfree')), text + ': button to book the free session');
    }
    for (const text of ['my husband does not give me money', 'we fight because he does not pay for the house']) {
      assert.ok(!/without paying|do not have to pay/.test(botText(await sayOn(N, nThread, text))), text + ' is a worry, not a price talk');
    }
    await sayOn(N, nThread, 'I want a demo');
    let d = await pickOn(N, nThread, 'Book my free session');
    if (/Which service/i.test(botText(d))) d = await pickOn(N, nThread, svcFixture.name);
    assert.ok(/nothing to pay/.test(botText(d)) && !/paid session\?/.test(botText(d)), 'no question about paid sessions: ' + botText(d));
    d = await pickOn(N, nThread, o => o.id === 'b_mode:video');
    d = await pickOn(N, nThread, o => /^b_date:/.test(o.id));
    d = await pickOn(N, nThread, o => /^b_time:/.test(o.id));
    assert.strictEqual(Object.fromEntries(d.messages.find(m => m.kind === 'summary').lines).Fee, 'Free');
    // back to a paid one, then "I cannot pay": the free session again
    await sayOn(N, nThread, 'Not now', 'b_cancel');
    await sayOn(N, nThread, 'Book an appointment', 'book');
    if ((await lastOptsOf(N, nThread)).some(o => /^b_svc:/.test(o.id))) await pickOn(N, nThread, svcFixture.name);
    await pickOn(N, nThread, 'Paid session, 60 min');
    d = await sayOn(N, nThread, 'sorry I cannot pay');
    assert.ok(/changed it to the free session/.test(botText(d)), botText(d));
    await pickOn(N, nThread, o => o.id === 'b_mode:video');
    await pickOn(N, nThread, o => /^b_date:/.test(o.id));
    await pickOn(N, nThread, o => /^b_time:/.test(o.id));
    d = await pickOn(N, nThread, 'Confirm booking');
    assert.ok(/nothing to pay/.test(botText(d)), botText(d));
    const appt = await models.Appointment.findOne({ where: { user_id: neha.id } });
    assert.ok(appt && appt.booking_type === 'free' && appt.duration_minutes === 30 && !appt.amount_minor_units, 'free booking saved');
    d = await sayOn(N, nThread, 'I want a demo');
    assert.ok(/already have a session booked/.test(botText(d)), botText(d));
  });
  await svcFixture.update({ is_active: false });

  const meera = await mkCustomer('Meera', 'Iyer', null);
  const mDigits = '7' + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
  const mPhone = '+91 ' + mDigits.slice(0, 5) + ' ' + mDigits.slice(5);
  const M = browser();
  await M.req('GET', '/api/health');
  assert.strictEqual((await M.req('POST', '/api/auth/customer/login', { identifier: meera.email, password: 'Client-Pass-1' })).status, 200);
  let mThread = 0;
  await check('first-time client: asked in their own words; missing mobile is mentioned gently', async () => {
    const r = await M.req('POST', '/api/secure-chat/me/threads', {});
    mThread = r.body.data.thread.id;
    const last = r.body.data.messages[r.body.data.messages.length - 1];
    assert.ok(/in your own words/.test(last.text) && /mobile number is missing/.test(last.text), last.text);
    assert.ok(last.options.some(o => o.id === 'addphone') && last.options.some(o => o.id === 'book'));
  });

  await check('their own words are understood kindly, with a fitting service and next steps', async () => {
    const d = await sayOn(M, mThread, 'We fight a lot these days and my in-laws interfere, I feel so alone');
    const t = botText(d);
    assert.ok(/It sounds like you have been arguing a lot/.test(t) && /not alone/.test(t), t);
    assert.ok(/marriage counselling/i.test(t), t);
    const opts = d.messages.find(m => m.options).options.map(o => o.id);
    assert.ok(d.messages.some(m => /few short questions/.test(m.text || '')) && opts.includes('skip'), 'details are asked straight away');
    const th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.service_slug, 'post');
  });

  await check('mobile number added in the chat (a number used by another account is refused)', async () => {
    let d = await sayOn(M, mThread, 'Add my mobile number', 'addphone');
    assert.ok(/10-digit mobile number/.test(botText(d)));
    d = await sayOn(M, mThread, '98765 00011');
    assert.ok(/already linked to another SPOUZY account/.test(botText(d)), botText(d));
    d = await sayOn(M, mThread, mDigits.slice(0, 5) + ' ' + mDigits.slice(5));
    assert.ok(/saved your mobile number/.test(botText(d)), botText(d));
    assert.strictEqual((await models.User.findByPk(meera.id)).phone, mPhone);
  });

  await check('my details and my cart: only from the client\'s own account', async () => {
    let d = await sayOn(M, mThread, 'show my details');
    let t = botText(d);
    assert.ok(t.includes(meera.email) && t.includes(mPhone), t);
    assert.ok(!t.includes(ananya.email) && !t.includes(vikram.email));
    const pkg = await models.Package.create({ name: 'Chat Test Plan ' + stamp, slug: 'chat-test-plan-' + stamp, price_minor: 349900, sessions_included: 3, session_minutes: 60, features: [], service_slugs: [] });
    await models.CartItem.create({ user_id: meera.id, package_id: pkg.id, quantity: 1 });
    d = await sayOn(M, mThread, 'what is in my cart?');
    t = botText(d);
    assert.ok(t.includes('Chat Test Plan ' + stamp) && /₹3,499/.test(t), t);
    await models.CartItem.destroy({ where: { package_id: pkg.id } });
    await pkg.destroy(); // keep the test database as it was (other tests count packages)
  });

  // a fixed Monday 11 AM (India time) for the waiting messages
  const ist = new Date(Date.now() + 330 * 60000);
  const toMonday = (8 - ist.getUTCDay()) % 7 || 7;
  const mondayYmd = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + toMonday)).toISOString().slice(0, 10);
  const monday = new Date(mondayYmd + 'T11:00:00+05:30');
  const later = s => new Date(monday.getTime() + s * 1000);
  const waitMsgs = async () => (await models.SecureChatMessage.findAll({ where: { thread_id: mThread, sender_type: 'bot' }, order: [['id', 'ASC']] }))
    .map(r => require('../src/services/securechat/crypto').open(r.body_enc, 't:' + mThread, {})).filter(b => b && b.wait);

  await check('opening hours are read from the admin text', async () => {
    const h = chat.openingHours('Monday to Saturday, 9 AM to 8 PM (IST)');
    assert.deepStrictEqual(h, { days: [1, 2, 3, 4, 5, 6], from: 540, to: 1200 });
    assert.strictEqual(chat.isOpenNow('Monday to Saturday, 9 AM to 8 PM (IST)', monday), true);
    assert.strictEqual(chat.isOpenNow('Monday to Saturday, 9 AM to 8 PM (IST)', new Date(mondayYmd + 'T21:30:00+05:30')), false);
    assert.strictEqual(chat.isOpenNow('Monday to Saturday, 9 AM to 8 PM (IST)', new Date(new Date(monday.getTime() - 86400000).toISOString().slice(0, 10) + 'T11:00:00+05:30')), false, 'Sunday');
  });

  await check('waiting for a counsellor: kind, honest messages at 15 s, 2 min, 5 min (with choices) and 15 min', async () => {
    await models.SecureChatThread.update({ status: 'closed', waiting_since: null }, { where: { status: ['waiting', 'active'], id: { [require('sequelize').Op.ne]: mThread } } });
    await sayOn(M, mThread, 'Talk to a counsellor', 'human');
    let th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'waiting');
    await th.update({ waiting_since: later(-20) });
    assert.strictEqual(await chat.waitingTick(later(-10)), 0, 'nothing before 15 seconds');
    await chat.waitingTick(later(0));
    let w = await waitMsgs();
    assert.strictEqual(w.length, 1);
    assert.ok(/Thank you for waiting, Meera/.test(w[0].text) && /next in line/.test(w[0].text), w[0].text);
    await chat.waitingTick(later(5));
    assert.strictEqual((await waitMsgs()).length, 1, 'not repeated');
    await chat.waitingTick(later(130));
    w = await waitMsgs();
    assert.strictEqual(w.length, 2);
    assert.ok(/patience/.test(w[1].text));
    await chat.waitingTick(later(310));
    w = await waitMsgs();
    assert.deepStrictEqual(w[2].options.map(o => o.id), ['wait', 'callback', 'book']);
    assert.ok(!/\b\d+ (min|minutes|mins)\b/.test(w.map(x => x.text).join(' ')), 'no countdown promises');
    let d = await pickOn(M, mThread, 'I will keep waiting');
    assert.ok(/in the queue/.test(botText(d)));
    d = await pickOn(M, mThread, 'Please call me back');
    assert.ok(botText(d).includes(mPhone));
    d = await pickOn(M, mThread, 'Evening');
    assert.ok(/call you in the evening/.test(botText(d)));
    const enq = await models.Enquiry.findOne({ where: { phone: mPhone }, order: [['id', 'DESC']] });
    assert.ok(enq && /Evening/.test(enq.message) && enq.source === 'floating_widget', 'call-back request saved');
    th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'waiting', 'still waiting for the counsellor');
    d = await sayOn(M, mThread, 'hello, is anyone there?');
    assert.ok(d.messages.some(m => m.from === 'bot'), 'until a counsellor joins, the assistant answers typed messages too');
    d = await sayOn(M, mThread, 'Talk to a counsellor', 'human');
    assert.ok(/already in the queue/.test(botText(d)) && /next in line/.test(botText(d)), botText(d));
    th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'waiting');
    const lastBefore = { sender: th.last_sender, at: new Date(th.last_message_at).getTime() };
    await chat.waitingTick(later(910));
    w = await waitMsgs();
    assert.strictEqual(w.length, 4);
    assert.ok(/close this window/.test(w[3].text));
    th = await models.SecureChatThread.findByPk(mThread);
    assert.deepStrictEqual({ sender: th.last_sender, at: new Date(th.last_message_at).getTime() }, lastBefore, 'the waiting note does not move the chat in the team inbox');
  });

  await check('outside opening hours: one gentle "we are away" message', async () => {
    const night = new Date(mondayYmd + 'T22:00:00+05:30');
    await models.SecureChatThread.update({ waiting_since: new Date(night.getTime() - 30000) }, { where: { id: mThread } });
    const before = (await waitMsgs()).length;
    await chat.waitingTick(night);
    await chat.waitingTick(new Date(night.getTime() + 600000));
    const w = await waitMsgs();
    assert.strictEqual(w.length, before + 1);
    assert.ok(/away right now/.test(w[w.length - 1].text) && /Monday to Saturday/.test(w[w.length - 1].text));
  });

  await check('a waiting note waits while the client is talking with the assistant', async () => {
    const now = new Date();
    await models.SecureChatThread.update({ status: 'waiting', waiting_since: new Date(now.getTime() - 20000) }, { where: { id: mThread } });
    const before = (await waitMsgs()).length;
    const d = await sayOn(M, mThread, 'where is your pune clinic');
    assert.ok(d.messages.some(m => m.from === 'bot' && /Pune|Koregaon/.test(m.text || '')), 'assistant answers while waiting');
    await chat.waitingTick(new Date());
    assert.strictEqual((await waitMsgs()).length, before, 'no note in the middle of a conversation');
    await chat.waitingTick(new Date(Date.now() + 50000));
    assert.strictEqual((await waitMsgs()).length, before + 1, 'the note comes after a quiet moment');
    await models.SecureChatThread.update({ status: 'closed', waiting_since: null }, { where: { id: mThread } });
  });

  await check('"Talk to a counsellor" hands the chat to the team', async () => {
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/counsellor`, {});
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.data.thread.status, 'waiting');
    assert.ok(r.body.data.messages.some(m => /counsellor will join/.test(m.text || '')));
  });

  const teamEmail = `priya.${stamp}@spouzy.com`;
  let memberId = 0;
  await check('team sign-up only with a company email, then waits for approval', async () => {
    const bad = await T.req('POST', '/api/secure-chat/team/register', { first_name: 'Priya', last_name: 'Nair', email: `priya.${stamp}@gmail.com`, password: 'Team-Pass-1' });
    assert.strictEqual(bad.status, 400);
    assert.ok(/spouzy\.com/.test(bad.body.message));
    const weak = await T.req('POST', '/api/secure-chat/team/register', { first_name: 'Priya', last_name: 'Nair', email: teamEmail, password: 'weak' });
    assert.strictEqual(weak.status, 400);
    const ok = await T.req('POST', '/api/secure-chat/team/register', { first_name: 'Priya', last_name: 'Nair', email: teamEmail, phone: '9820012345', password: 'Team-Pass-1' });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    assert.strictEqual(ok.body.data.pending, true);
    const login = await T.req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Team-Pass-1' });
    assert.strictEqual(login.status, 403);
    assert.ok(/waiting for approval/.test(login.body.message));
    const guess = await T.req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Wrong-Pass-9' });
    assert.strictEqual(guess.status, 401, 'a wrong password does not reveal the request');
    const n = await models.Notification.findOne({ where: { type: 'securechat_team_request' }, order: [['id', 'DESC']] });
    assert.ok(n && /Priya/.test(n.title));
  });

  await check('administrator approves; the member can log in; customers cannot log in to the team app', async () => {
    const list = await ADM.req('GET', '/api/secure-chat/admin/team');
    const m = list.body.data.find(x => x.email === teamEmail);
    assert.ok(m && m.status === 'pending');
    memberId = m.id;
    assert.strictEqual((await T.req('POST', `/api/secure-chat/admin/team/${memberId}/approve`, {})).status, 401);
    assert.strictEqual((await ADM.req('POST', `/api/secure-chat/admin/team/${memberId}/approve`, {})).status, 200);
    const wrong = await T.req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Wrong-Pass-1' });
    assert.strictEqual(wrong.status, 401);
    const ok = await T.req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Team-Pass-1' });
    assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
    const cust = await browser().req('POST', '/api/secure-chat/team/login', { email: ananya.email, password: 'Client-Pass-1' }, { noCsrf: true });
    assert.ok([401, 403].includes(cust.status));
    const me = await T.req('GET', '/api/secure-chat/team/me');
    assert.strictEqual(me.body.data.can_manage, false);
    assert.ok([401, 403].includes((await T.req('GET', '/api/secure-chat/admin/team')).status), 'team login gives no admin access');
  });


  await check('counsellor takes the chat: the client is told, the assistant goes quiet', async () => {
    let d = await sayOn(M, mThread, 'Talk to a counsellor', 'human');
    let th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'waiting');
    const take = await T.req('PATCH', `/api/secure-chat/team/threads/${mThread}`, { assign: 'me' });
    assert.strictEqual(take.status, 200, JSON.stringify(take.body));
    th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'active');
    assert.strictEqual(th.waiting_since, null);
    const msgs = (await M.req('GET', `/api/secure-chat/me/threads/${mThread}/messages`)).body.data.messages;
    assert.ok(msgs.some(m => m.kind === 'system' && /Priya \(SPOUZY counsellor\) has joined the chat/.test(m.text)), 'joined note');
    d = await sayOn(M, mThread, 'Hello, I wanted to ask about my in-laws');
    assert.ok(!d.messages.some(m => m.from === 'bot'), 'typed message goes to the counsellor only');
    d = await sayOn(M, mThread, 'Book an appointment', 'book');
    assert.ok(!d.messages.some(m => m.from === 'bot'), 'old assistant buttons do nothing while the counsellor chats');
    const sent = await T.req('POST', `/api/secure-chat/team/threads/${mThread}/messages`, { text: 'Hello Meera, I am here with you.' });
    assert.strictEqual(sent.status, 200);
    await chat.waitingTick(new Date(Date.now() + 5 * 60000));
    const after = (await M.req('GET', `/api/secure-chat/me/threads/${mThread}/messages`)).body.data.messages;
    assert.strictEqual(after[after.length - 1].text, 'Hello Meera, I am here with you.', 'no assistant notes in a counsellor chat');
  });

  await check('counsellor ends the chat: closes at once, then the assistant looks after the client', async () => {
    const r = await T.req('PATCH', `/api/secure-chat/team/threads/${mThread}`, { status: 'closed' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    let th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'closed');
    let view = (await M.req('GET', `/api/secure-chat/me/threads/${mThread}/messages`)).body.data;
    const n = view.messages.length;
    assert.ok(view.messages[n - 2].kind === 'system' && /Priya ended the chat/.test(view.messages[n - 2].text));
    const bye = view.messages[n - 1];
    assert.ok(bye.from === 'bot' && /How else may I help you/.test(bye.text) && bye.options.some(o => o.id === 'human'), bye.text);
    // the client writes again: the assistant answers, no counsellor needed
    const d = await sayOn(M, mThread, 'what is in my cart?');
    assert.ok(d.messages.some(m => m.from === 'bot' && /cart is empty/i.test(m.text || '')), 'assistant answers after the end');
    assert.strictEqual(d.thread.status, 'bot');
    // a waiting request closed by the team ends at once
    await sayOn(M, mThread, 'Talk to a counsellor', 'human');
    assert.strictEqual((await T.req('PATCH', `/api/secure-chat/team/threads/${mThread}`, { status: 'closed' })).status, 200);
    th = await models.SecureChatThread.findByPk(mThread);
    assert.strictEqual(th.status, 'closed');
    const last = (await M.req('GET', `/api/secure-chat/me/threads/${mThread}/messages`)).body.data.messages.pop();
    assert.ok(last.from === 'bot' && /I am right here to help you/.test(last.text));
  });

  await check('team inbox: name, number, waiting status, unread count; search by name, number and message text', async () => {
    const r = await T.req('GET', '/api/secure-chat/team/threads?status=waiting');
    const t = r.body.data.threads.find(x => x.id === threadId);
    assert.ok(t, 'thread in inbox');
    assert.strictEqual(t.customer.name, 'Ananya Rao');
    assert.strictEqual(t.customer.phone, '9876500011');
    assert.ok(t.unread >= 1);
    assert.strictEqual(t.service_label, 'Marriage counselling');
    for (const q of ['Ananya', '500011', 'in-laws visiting']) {
      const s = await T.req('GET', '/api/secure-chat/team/threads?q=' + encodeURIComponent(q));
      assert.ok(s.body.data.threads.some(x => x.id === threadId), 'search ' + q);
    }
    const none = await T.req('GET', '/api/secure-chat/team/threads?q=zzzz-nothing');
    assert.strictEqual(none.body.data.threads.length, 0);
    const dbt = await models.SecureChatThread.findByPk(threadId);
    assert.ok(dbt.team_delivered_id >= dbt.last_user_message_id, 'delivered tick');
  });

  await check('team opens the chat: notes for the counsellor, read tick for the client', async () => {
    const r = await T.req('GET', `/api/secure-chat/team/threads/${threadId}/messages?read=1`);
    assert.strictEqual(r.status, 200);
    const intake = Object.fromEntries(r.body.data.intake.map(i => [i.label, i.value]));
    assert.strictEqual(intake.Language, 'Hindi');
    assert.strictEqual(r.body.data.customer.phone, '9876500011');
    assert.strictEqual(r.body.data.account.pending_payments, 1, 'pending payment shown to the team');
    assert.strictEqual(r.body.data.account.paid_client, false);
    const t = await models.SecureChatThread.findByPk(threadId);
    assert.strictEqual(t.team_read_id, t.last_user_message_id);
    const log = await models.AuditLog.findOne({ where: { action: 'SECURECHAT_VIEW', entity_id: String(threadId) } });
    assert.ok(log, 'viewing is recorded in the activity log');
  });

  await check('live update: the client app is woken up when the counsellor replies; typing is shown', async () => {
    const home = await A.req('GET', '/api/secure-chat/me');
    const first = await A.req('GET', `/api/secure-chat/me/updates?thread=${threadId}`);
    const v = first.body.data.v;
    const started = Date.now();
    const waiting = A.req('GET', `/api/secure-chat/me/updates?thread=${threadId}&v=${encodeURIComponent(v)}&tv=`);
    await new Promise(r => setTimeout(r, 300));
    await T.req('POST', `/api/secure-chat/team/threads/${threadId}/typing`, {});
    const typed = await waiting;
    assert.ok(typed.body.data.typing && typed.body.data.typing.who === 'team', 'typing seen');
    const waiting2 = A.req('GET', `/api/secure-chat/me/updates?thread=${threadId}&v=${encodeURIComponent(v)}&tv=${encodeURIComponent(typed.body.data.tv)}`);
    await new Promise(r => setTimeout(r, 300));
    const sent = await T.req('POST', `/api/secure-chat/team/threads/${threadId}/messages`, { text: 'Hello Ananya, I am Priya from SPOUZY. I have read your notes.' });
    assert.strictEqual(sent.status, 200);
    const woke = await waiting2;
    assert.strictEqual(woke.body.data.changed, true);
    assert.ok(Date.now() - started < 5000, 'woken quickly');
    const msgs = await A.req('GET', `/api/secure-chat/me/threads/${threadId}/messages?read=1`);
    const last = msgs.body.data.messages[msgs.body.data.messages.length - 1];
    assert.strictEqual(last.from, 'staff');
    assert.strictEqual(last.by, 'Priya');
    assert.strictEqual(msgs.body.data.thread.status, 'active');
    const t = await models.SecureChatThread.findByPk(threadId);
    assert.ok(t.user_read_id >= last.id, 'read by client');
    assert.ok(home.body.data.threads.length === 1);
  });

  let photoUuid = '';
  await check('photo: hidden details removed, stored encrypted on disk, not in the database', async () => {
    const jpg = fakeJpeg('GPS-LAT-19.17-SECRET');
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/media`, multipart({ caption: 'Our schedule' }, { name: 'photo.jpg', type: 'image/jpeg', data: jpg }));
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    const m = r.body.data.messages[0];
    assert.strictEqual(m.kind, 'media');
    assert.strictEqual(m.media.kind, 'image');
    photoUuid = m.media.uuid;
    const onDisk = store.read(photoUuid);
    assert.ok(onDisk && onDisk[0] !== 0xFF && !onDisk.includes(Buffer.from('PIXELDATA')), 'encrypted on disk');
    const row = await models.SecureChatMedia.findOne({ where: { uuid: photoUuid } });
    assert.ok(!('data' in row.toJSON()));
    const bad = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/media`, multipart({}, { name: 'x.exe', type: 'image/jpeg', data: Buffer.from('MZ' + 'x'.repeat(100)) }));
    assert.strictEqual(bad.status, 415);
    const big = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/media`, multipart({}, { name: 'big.jpg', type: 'image/jpeg', data: Buffer.concat([fakeJpeg('x'), Buffer.alloc(5 * 1024 * 1024 + 10)]) }));
    assert.strictEqual(big.status, 413);
  });

  await check('another client cannot open the photo; the counsellor can, and saving it removes it from the server', async () => {
    assert.strictEqual((await B.req('GET', `/api/secure-chat/me/media/${photoUuid}`)).status, 404);
    const r = await T.req('GET', `/api/secure-chat/team/media/${photoUuid}`);
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.headers['content-type'], 'image/jpeg');
    assert.ok(/no-store/.test(r.headers['cache-control']));
    assert.ok(r.raw.includes(Buffer.from('PIXELDATA')) && !r.raw.includes(Buffer.from('GPS-LAT')), 'picture kept, location removed');
    const ack = await T.req('POST', `/api/secure-chat/team/media/${photoUuid}/ack`, {});
    assert.strictEqual(ack.body.data.removed, true);
    assert.strictEqual(store.read(photoUuid), null);
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${photoUuid}`)).status, 410);
    const msgs = await T.req('GET', `/api/secure-chat/team/threads/${threadId}/messages`);
    const m = msgs.body.data.messages.find(x => x.media && x.media.uuid === photoUuid);
    assert.strictEqual(m.media.status, 'delivered');
    assert.strictEqual(m.media.saved_by, 'Priya Nair');
  });

  await check('view-once photo: one view for the counsellor, then it disappears; the sender cannot reopen it', async () => {
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/media`, multipart({ view_limit: '1' }, { name: 'p.jpg', type: 'image/jpeg', data: fakeJpeg('x') }));
    const uuid = r.body.data.messages[0].media.uuid;
    assert.strictEqual(r.body.data.messages[0].media.view_limit, 1);
    assert.strictEqual((await A.req('GET', `/api/secure-chat/me/media/${uuid}?view=1`)).status, 403);
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${uuid}`)).status, 400);
    const v = await T.req('GET', `/api/secure-chat/team/media/${uuid}?view=1`);
    assert.strictEqual(v.status, 200);
    assert.strictEqual(v.headers['x-media-final'], '1');
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${uuid}?view=1`)).status, 410);
    assert.strictEqual(store.read(uuid), null);
    const two = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/media`, multipart({ view_limit: '2' }, { name: 'p.jpg', type: 'image/jpeg', data: fakeJpeg('x') }));
    const u2 = two.body.data.messages[0].media.uuid;
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${u2}?view=1`)).headers['x-views-left'], '1');
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${u2}?view=1`)).headers['x-media-final'], '1');
    assert.strictEqual((await T.req('GET', `/api/secure-chat/team/media/${u2}?view=1`)).status, 410);
  });

  await check('files never saved are removed after the set days', async () => {
    const r = await T.req('POST', `/api/secure-chat/team/threads/${threadId}/media`, multipart({}, { name: 'p.jpg', type: 'image/jpeg', data: fakeJpeg('x') }));
    const uuid = r.body.data.messages[0].media.uuid;
    await models.SecureChatMedia.update({ expires_at: new Date(Date.now() - 1000) }, { where: { uuid } });
    await chat.cleanupMedia();
    assert.strictEqual(store.read(uuid), null);
    assert.strictEqual((await models.SecureChatMedia.findOne({ where: { uuid } })).status, 'expired');
  });

  await check('safety words: help numbers shown at once, chat marked urgent', async () => {
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'sometimes I feel I want to die' });
    assert.ok(r.body.data.messages.some(m => /112/.test(m.text || '') && /14416/.test(m.text || '')));
    const t = await models.SecureChatThread.findByPk(threadId);
    assert.strictEqual(t.urgent, true);
    const inbox = await T.req('GET', '/api/secure-chat/team/threads?urgent=1');
    assert.ok(inbox.body.data.threads.some(x => x.id === threadId));
  });

  await check('client profile for the team: account, bookings, orders, paid or not, chats', async () => {
    await models.PackageOrder.update({ status: 'paid', payment_status: 'paid' }, { where: { user_id: ananya.id } });
    const inbox = await T.req('GET', '/api/secure-chat/team/threads');
    assert.ok(inbox.body.data.threads.some(x => x.id === threadId && x.paid_client), 'Paid badge in the inbox');
    const r = await T.req('GET', `/api/secure-chat/team/users/${ananya.id}`);
    assert.strictEqual(r.body.data.account.paid_total_inr, 5499);
    assert.strictEqual(r.body.data.orders[0].payment, 'paid');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.data.email, ananya.email);
    assert.ok(Array.isArray(r.body.data.appointments) && Array.isArray(r.body.data.orders));
    assert.strictEqual(r.body.data.chats.length, 1);
  });

  await check('block: the client cannot write; unblock: they can again', async () => {
    assert.strictEqual((await T.req('POST', `/api/secure-chat/team/users/${ananya.id}/block`, { reason: 'test' })).status, 200);
    const r = await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'hello?' });
    assert.strictEqual(r.status, 403);
    assert.strictEqual((await A.req('GET', '/api/secure-chat/me')).body.data.blocked, true);
    const filtered = await T.req('GET', '/api/secure-chat/team/threads?blocked=1');
    assert.ok(filtered.body.data.threads.some(x => x.id === threadId && x.blocked));
    assert.strictEqual((await T.req('DELETE', `/api/secure-chat/team/users/${ananya.id}/block`)).status, 200);
    assert.strictEqual((await A.req('POST', `/api/secure-chat/me/threads/${threadId}/messages`, { text: 'Thank you' })).status, 200);
  });

  await check('phone notification: encrypted Web Push with only "New message", readable by the device alone', async () => {
    const device = crypto.createECDH('prime256v1');
    device.generateKeys();
    const authSecret = crypto.randomBytes(16);
    const b64u = b => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const evil = { endpoint: 'https://169.254.169.254/latest', keys: { p256dh: b64u(device.getPublicKey()), auth: b64u(authSecret) } };
    assert.strictEqual((await A.req('POST', '/api/secure-chat/me/push', { subscription: evil })).status, 400, 'only real push services');
    const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: { p256dh: b64u(device.getPublicKey()), auth: b64u(authSecret) } };
    assert.strictEqual((await A.req('POST', '/api/secure-chat/me/push', { subscription: sub })).status, 200);
    const sentTo = [];
    push._setTransport(async (endpoint, headers, body) => { sentTo.push({ endpoint, headers, body }); return { status: 201 }; });
    await T.req('POST', `/api/secure-chat/team/threads/${threadId}/messages`, { text: 'Private reply text' });
    await new Promise(r => setTimeout(r, 400));
    push._setTransport(null);
    assert.strictEqual(sentTo.length, 1);
    const { headers, body } = sentTo[0];
    assert.strictEqual(headers['Content-Encoding'], 'aes128gcm');
    assert.ok(/^vapid t=.+, k=B/.test(headers.Authorization));
    // decrypt like the browser does (RFC 8291)
    const salt = body.subarray(0, 16);
    const idlen = body[20];
    const asPublic = body.subarray(21, 21 + idlen);
    const ct = body.subarray(21 + idlen);
    const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
    const shared = device.computeSecret(asPublic);
    const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), device.getPublicKey(), asPublic, Buffer.from([1])]));
    const prk = hmac(salt, ikm);
    const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
    const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(ct.subarray(ct.length - 16));
    const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
    const json = JSON.parse(plain.subarray(0, plain.length - 1).toString());
    assert.strictEqual(json.body, 'New message from your SPOUZY counsellor');
    assert.ok(!/Private reply|Ananya/.test(plain.toString()), 'no chat text or names in notifications');
  });

  await check('silent counsellor, unknown question, problem told in own words', async () => {
    const C = browser();
    const u = await mkCustomer('Ritu', 'Shah', '9876500077');
    assert.strictEqual((await C.req('POST', '/api/auth/customer/login', { identifier: u.email, password: 'Client-Pass-1' })).status, 200);
    const made = (await C.req('POST', '/api/secure-chat/me/threads', {})).body.data;
    const id = made.thread.id;
    const write = async text => (await C.req('POST', `/api/secure-chat/me/threads/${id}/messages`, { text })).body.data;
    for (const first of ['I want to talk to a counsellor', 'I need a counsellor', 'counsellor se baat karni hai']) {
      const bot = require('../src/services/securechat/bot');
      const out = await bot.handle({ step: 'open_q', a: {} }, u, { text: first }, '');
      assert.ok(out.handoff, 'first message asks for a person: ' + first);
    }
    let d = await write('ok');
    assert.strictEqual(d.thread.status, 'bot', 'a short reply is not handed over');
    d = await write('my in-laws interfere and I do not know what to do');
    assert.ok(d.messages.some(m => /few short questions/.test(m.text || '')), 'details are collected');
    d = await write('I want to talk to a counsellor please');
    assert.strictEqual(d.thread.status, 'waiting', 'asking for a person hands over');
    assert.strictEqual((await T.req('PATCH', `/api/secure-chat/team/threads/${id}`, { assign: 'me' })).status, 200);
    d = await write('are you there');
    assert.ok(!d.messages.some(m => m.from === 'bot'), 'quiet while the counsellor is there');
    await chat.waitingTick(new Date(Date.now() + 11 * 60000));
    let view = (await C.req('GET', `/api/secure-chat/me/threads/${id}/messages`)).body.data;
    assert.ok(view.messages.some(m => m.from === 'bot' && /has not been able to reply yet/.test(m.text || '')), 'assistant steps in');
    assert.strictEqual(view.thread.status, 'active', 'still with the counsellor');
    d = await write('what is my current plan');
    assert.ok(d.messages.some(m => m.from === 'bot' && /do not have a paid plan/.test(m.text || '')), 'own plan');
    await T.req('POST', `/api/secure-chat/team/threads/${id}/messages`, { text: 'Sorry, I am here now.' });
    d = await write('thank you');
    assert.ok(!d.messages.some(m => m.from === 'bot'), 'quiet again once the counsellor replies');
    await T.req('PATCH', `/api/secure-chat/team/threads/${id}`, { status: 'closed' });
    d = await write('can you help me with a visa application');
    assert.strictEqual(d.thread.status, 'waiting', 'unknown question goes to a counsellor');
    // client and team signed in in one browser: neither login replaces the other
    const both = browser();
    await both.req('POST', '/api/auth/customer/login', { identifier: u.email, password: 'Client-Pass-1' });
    assert.strictEqual((await both.req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Team-Pass-1' })).status, 200);
    assert.strictEqual((await both.req('GET', '/api/secure-chat/me')).status, 200, 'client still logged in');
    assert.strictEqual((await both.req('POST', '/api/secure-chat/team/logout', {})).status, 200);
    assert.strictEqual((await both.req('GET', '/api/secure-chat/me')).status, 200, 'client still logged in after team logout');
  });

  await check('team login: own login beside the admin panel, renewed while in use, log out stays logged out', async () => {
    const both = browser();
    assert.strictEqual((await both.req('POST', '/api/auth/login', { email: adminEmail, password: 'Admin-Pass-1' })).status, 200);
    assert.strictEqual((await both.req('GET', '/api/secure-chat/team/me')).status, 200, 'admin opens the team app');
    assert.strictEqual((await both.req('POST', '/api/auth/customer/login', { identifier: ananya.email, password: 'Client-Pass-1' })).status, 200);
    assert.strictEqual((await both.req('GET', '/api/secure-chat/team/me')).status, 200, 'team app stays logged in after a client login');
    assert.strictEqual((await both.req('GET', '/api/secure-chat/me')).status, 200, 'client is logged in too');
    const admin = await models.User.findOne({ where: { email: adminEmail } });
    const row = await models.Session.findOne({ where: { user_id: admin.id }, order: [['created_at', 'DESC']] });
    await models.Session.update({ expires_at: new Date(Date.now() + 3600 * 1000) }, { where: { user_id: admin.id } });
    await both.req('GET', '/api/secure-chat/team/me');
    const best = Math.max(...(await models.Session.findAll({ where: { user_id: admin.id } })).map(x => new Date(x.expires_at).getTime()));
    assert.ok(row && best > Date.now() + 6 * 24 * 3600 * 1000, 'login renewed while in use');
    assert.strictEqual((await both.req('POST', '/api/auth/login', { email: adminEmail, password: 'Admin-Pass-1' })).status, 200);
    assert.strictEqual((await both.req('POST', '/api/secure-chat/team/logout', {})).status, 200);
    assert.strictEqual((await both.req('GET', '/api/secure-chat/team/me')).status, 401, 'stays logged out of the team app');
    assert.strictEqual((await both.req('GET', '/api/secure-chat/admin/team')).status, 200, 'admin panel login untouched');
    await models.Session.update({ expires_at: new Date(Date.now() + 7 * 24 * 3600 * 1000) }, { where: { user_id: admin.id } });
  });

  await check('team request without an email code goes to the administrator', async () => {
    const mail = require('../src/services/mail.service');
    const otp = require('../src/services/otp.service');
    const team = require('../src/services/securechat/team');
    const keep = { isEnabled: mail.isEnabled, send: mail.send };
    const person = n => ({ first_name: 'Isha', last_name: 'Rao', email: `isha${n}.${stamp}@spouzy.com`, phone: '9820054321', password: 'Team-Pass-1' });
    const note = async () => (await models.Notification.findOne({ where: { type: 'securechat_team_request' }, order: [['id', 'DESC']] })).message;
    let sent = 0;
    try {
      mail.isEnabled = async () => true;
      mail.send = async () => { sent++; return { accepted: true }; };
      const step = await team.register(person(1));
      assert.ok(step.otp_required, 'a working mailbox still gets a code');
      const done = await team.requestWithoutCode({ challenge_id: step.challenge.challenge_id });
      assert.strictEqual(done.pending, true);
      assert.ok(/NOT confirmed/.test(await note()), 'the administrator is told');
      await assert.rejects(() => team.requestWithoutCode({ challenge_id: step.challenge.challenge_id }));
      const client = await otp.start({ purpose: 'login', email: ananya.email });
      await assert.rejects(() => team.requestWithoutCode({ challenge_id: client.challenge_id }), 'only for team requests');
      mail.send = async () => { sent++; throw new Error('no answer'); };
      assert.strictEqual((await team.register(person(2))).pending, true, 'mail server down');
      const before = sent;
      assert.strictEqual((await team.register(person(3))).pending, true);
      assert.strictEqual(sent, before, 'the next request does not wait for the mail server');
    } finally { Object.assign(mail, keep); }
    const N = browser();
    const login = () => N.req('POST', '/api/secure-chat/team/login', { email: person(2).email, password: 'Team-Pass-1' });
    assert.strictEqual((await login()).status, 403, 'no login before approval');
    const id = (await ADM.req('GET', '/api/secure-chat/admin/team')).body.data.find(x => x.email === person(2).email).id;
    const act = a => ADM.req('POST', `/api/secure-chat/admin/team/${id}/${a}`, {});
    assert.strictEqual((await act('approve')).status, 200);
    assert.strictEqual((await login()).status, 200, 'own login after approval');
    assert.strictEqual((await act('disable')).status, 200);
    assert.strictEqual((await N.req('GET', '/api/secure-chat/team/me')).status, 401, 'logged out at once');
    assert.strictEqual((await login()).status, 403, 'cannot log in again');
    assert.strictEqual((await act('remove')).status, 200);
    assert.ok(!(await ADM.req('GET', '/api/secure-chat/admin/team')).body.data.some(x => x.id === id), 'removed');
  });

  await check('client, admin panel and team app: three logins in one browser, none ends another', async () => {
    const one = browser();
    const page = { Referer: 'http://localhost/admin/' };
    const clientIn = async why => assert.strictEqual((await one.req('GET', '/api/secure-chat/me')).status, 200, 'client logged in: ' + why);
    assert.strictEqual((await one.req('POST', '/api/auth/customer/login', { identifier: ananya.email, password: 'Client-Pass-1' })).status, 200);
    assert.strictEqual((await one.req('GET', '/api/auth/me', null, page)).status, 401, 'the admin panel never opens with a client login');
    await one.req('POST', '/api/auth/logout', {}, page);
    await clientIn('after "Log out" in an empty admin panel');
    // (the login page allows only a few tries, so this test puts the admin login in place itself)
    const boss = await models.User.findOne({ where: { email: adminEmail } });
    const adminLogin = async () => {
      const row = await models.Session.create({ id: require('crypto').randomUUID(), user_id: boss.id, expires_at: new Date(Date.now() + 24 * 3600 * 1000) });
      one.jar.spouzy_admin = row.id;
    };
    await adminLogin();
    await clientIn('after an admin login');
    assert.strictEqual((await one.req('GET', '/api/auth/me', null, page)).body.user.email, adminEmail);
    assert.strictEqual((await one.req('GET', '/api/auth/me')).body.user.email, ananya.email);
    assert.strictEqual((await one.req('GET', '/api/secure-chat/team/me')).status, 200, 'the admin opens the team app');
    assert.strictEqual((await one.req('POST', '/api/auth/logout', {}, page)).status, 200);
    assert.strictEqual((await one.req('GET', '/api/secure-chat/admin/team')).status, 403, 'admin logged out');
    await clientIn('after the admin logs out');
    assert.strictEqual((await one.req('GET', '/api/secure-chat/team/me')).status, 200, 'team app keeps its own login');
    // in use: counted again from every visit, but never by the open chat request
    const user = await models.User.findOne({ where: { email: ananya.email } });
    const soon = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    await models.Session.update({ expires_at: soon }, { where: { user_id: user.id } });
    const poll = await one.req('GET', '/api/secure-chat/me/updates?v=&tv=');
    assert.ok(!(poll.headers && [].concat(poll.headers['set-cookie'] || []).some(c => /spouzy_(session|customer)=/.test(c))), 'no login cookie on chat updates');
    await clientIn('renewed');
    const best = Math.max(...(await models.Session.findAll({ where: { user_id: user.id } })).map(x => new Date(x.expires_at).getTime()));
    assert.ok(best > Date.now() + 28 * 24 * 3600 * 1000, 'login renewed while in use');
    await adminLogin();
    assert.strictEqual((await one.req('POST', '/api/auth/logout', {})).status, 200, 'client logs out on the website');
    assert.strictEqual((await one.req('GET', '/api/secure-chat/me')).status, 403, 'client logged out');
    assert.strictEqual((await one.req('GET', '/api/auth/me', null, page)).status, 200, 'admin panel still logged in');
  });

  await check('a new chat keeps the old one as history', async () => {
    const r = await A.req('POST', '/api/secure-chat/me/threads', {});
    assert.strictEqual(r.status, 200);
    const home = await A.req('GET', '/api/secure-chat/me');
    assert.strictEqual(home.body.data.threads.length, 2);
  });

  await check('delete one chat, then delete all matching chats (with DELETE confirmation)', async () => {
    const del = await T.req('DELETE', `/api/secure-chat/team/threads/${threadId}`);
    assert.strictEqual(del.status, 200);
    assert.strictEqual(await models.SecureChatThread.count({ where: { id: threadId } }), 0);
    assert.strictEqual(await models.SecureChatMessage.count({ where: { thread_id: threadId } }), 0);
    await B.req('POST', '/api/secure-chat/me/threads', {});
    const noConfirm = await T.req('POST', '/api/secure-chat/team/threads/delete', { all: true, filters: {} });
    assert.strictEqual(noConfirm.status, 400);
    const all = await T.req('POST', '/api/secure-chat/team/threads/delete', { all: true, confirm: 'DELETE', filters: {} });
    assert.strictEqual(all.status, 200);
    assert.ok(all.body.data.deleted >= 2);
    assert.strictEqual(await models.SecureChatThread.count(), 0);
    const log = await models.AuditLog.findOne({ where: { action: 'SECURECHAT_DELETE' }, order: [['id', 'DESC']] });
    assert.ok(log);
  });

  await check('administrator disables access: the member is logged out', async () => {
    assert.strictEqual((await ADM.req('POST', `/api/secure-chat/admin/team/${memberId}/disable`, {})).status, 200);
    assert.strictEqual((await T.req('GET', '/api/secure-chat/team/threads')).status, 401);
    const login = await browser().req('POST', '/api/secure-chat/team/login', { email: teamEmail, password: 'Team-Pass-1' }, { noCsrf: true });
    assert.ok([403].includes(login.status));
  });

  await check('admin settings: domains, alert minutes, opening hours; chat can be paused', async () => {
    const r = await ADM.req('PUT', '/api/secure-chat/admin/settings', { team_domains: 'spouzy.com, spouzy.in', alert_minutes: 15, hours_text: 'Mon–Sat 10 AM to 7 PM', enabled: false });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    assert.strictEqual(r.body.data.team_domains, 'spouzy.com, spouzy.in');
    const paused = await A.req('POST', '/api/secure-chat/me/threads', {});
    assert.strictEqual(paused.status, 503);
    await ADM.req('PUT', '/api/secure-chat/admin/settings', { enabled: true });
  });

  server.close();
  const failed = results.filter(r => !r[1]);
  console.log(`\n${results.length - failed.length}/${results.length} Secure Chat checks passed`);
  // clean up test users
  await models.User.destroy({ where: { email: [ananya.email, vikram.email, adminEmail, teamEmail] } }).catch(() => {});
  process.exit(failed.length ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
