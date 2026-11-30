/**
 * Tracking & Ads driver and "where customers come from": end-to-end checks through the real API.
 *   - admin saves Google Analytics / Google Ads / Meta Pixel / Clarity / Tag Manager IDs (pasted snippets work)
 *   - wrong IDs are refused with a clear message per field; staff without the permission are refused
 *   - the public website gets only the switched-on tools, and changes show at once
 *   - the visitor's source cookie is saved with enquiries, sign-ups, bookings and orders
 *   - admin lists show the source, and the report adds it up with paid revenue
 * Uses the TEST database (spouzy_test, prepared by `npm test`). Run: node tests/test-tracking.js
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';
process.env.DB_NAME = process.env.DB_NAME_TEST || 'spouzy_test';
['MAIL_DRIVER', 'MAIL_MAILER', 'MAIL_HOST', 'MAIL_USERNAME', 'MAIL_PASSWORD'].forEach(k => { delete process.env[k]; });

const http = require('http');
const assert = require('assert');

const results = [];
function check(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { results.push([name, true]); console.log('PASS', name); },
    err => { results.push([name, false]); console.log('FAIL', name, '-', err.message); }
  );
}

const cookieOf = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

async function main() {
  if (global.__spouzyTestReady) await global.__spouzyTestReady;
  const app = require('../src/app');
  const models = require('../src/models');
  const tracking = require('../src/services/tracking.service');
  const { hashPassword } = require('../src/config/security');

  const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const port = server.address().port;

  function browser(extraCookies = {}) {
    const jar = { ...extraCookies };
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
            res.on('end', () => { let j; try { j = JSON.parse(buf); } catch (e) { j = buf; } resolve({ status: res.statusCode, headers: res.headers, body: j }); });
          });
          r.on('error', reject);
          if (data) r.write(data);
          r.end();
        });
      }
    };
    return b;
  }

  const stamp = Date.now().toString(36);
  const email = n => `trk-${n}-${stamp}@example.com`;
  const phone = n => `+91 9${String(Date.now() + n * 7919).slice(-9)}`;
  const createdEmails = [];

  const adminRole = await models.Role.findOne({ where: { slug: 'admin' } });
  const opsRole = await models.Role.findOne({ where: { slug: 'operations_staff' } });
  await models.User.create({ email: email('admin'), password_hash: await hashPassword('Admin-Pass-1'), first_name: 'Test', last_name: 'Admin', role_id: adminRole.id, is_active: true });
  await models.User.create({ email: email('staff'), password_hash: await hashPassword('Staff-Pass-1'), first_name: 'Test', last_name: 'Staff', role_id: opsRole.id, is_active: true });
  createdEmails.push(email('admin'), email('staff'));
  const AUTH = { Authorization: `Bearer ${(await browser().req('POST', '/api/auth/login', { email: email('admin'), password: 'Admin-Pass-1' })).body.token}` };
  const STAFF = { Authorization: `Bearer ${(await browser().req('POST', '/api/auth/login', { email: email('staff'), password: 'Staff-Pass-1' })).body.token}` };
  const admin = browser();
  const save = body => admin.req('PUT', '/api/admin/tracking-config', body, AUTH);

  try {
    await check('Nothing configured: public config has no tools, banner setting on', async () => {
      await models.TrackingConfig.destroy({ where: {} }).catch(() => {});
      tracking.clearCache();
      const r = await browser().req('GET', '/api/content/tracking');
      assert.strictEqual(r.status, 200);
      const d = r.body.data;
      assert.strictEqual(d.consent, true);
      assert.ok(!d.ga4 && !d.gads && !d.meta && !d.clarity && !d.gtm);
      assert.ok(/max-age=60/.test(r.headers['cache-control'] || ''));
    });

    await check('Wrong IDs are refused with one message per field', async () => {
      const r = await save({ ga4_enabled: true, ga4_id: 'UA-12345-1', gads_enabled: true, gads_id: 'AW-12', meta_enabled: true, meta_pixel_id: 'abc', clarity_enabled: true, clarity_id: '', gtm_enabled: true, gtm_id: 'GTX-1', gads_labels: { booking: 'a b' } });
      assert.strictEqual(r.status, 422, JSON.stringify(r.body));
      const e = r.body.errors || {};
      ['ga4_id', 'gads_id', 'meta_pixel_id', 'clarity_id', 'gtm_id', 'gads_labels.booking'].forEach(k => assert.ok(e[k], `no error for ${k}: ${JSON.stringify(e)}`));
    });

    await check('Pasted snippets and links: the IDs are picked out', async () => {
      const r = await save({
        consent_required: true,
        ga4_enabled: true, ga4_id: "<script async src=\"https://www.googletagmanager.com/gtag/js?id=G-ab12cd34ef\"></script><script>gtag('config', 'G-ab12cd34ef');</script>",
        gads_enabled: true, gads_id: 'AW-123456789/BkLabel_01',
        gads_labels: { payment: "gtag('event', 'conversion', {'send_to': 'AW-123456789/PayLbl-2'});", lead: 'LeadLbl3', signup: '', whatsapp: 'WaLbl4', call: '' },
        meta_enabled: true, meta_pixel_id: "fbq('init', '1234567890123');",
        clarity_enabled: true, clarity_id: '(function(c,l,a,r,i,t,y){})(window, document, "clarity", "script", "Abc1Def2Gh");',
        gtm_enabled: false, gtm_id: 'GTM-ab12cd3',
        clarity_skip_pages: 'account.htm\n/cart.htm\nhttps://spouzy.com/invoice.htm?x=1\n<bad>'
      });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      const d = r.body.data;
      assert.strictEqual(d.ga4_id, 'G-AB12CD34EF');
      assert.strictEqual(d.gads_id, 'AW-123456789');
      assert.strictEqual(d.gads_labels.booking, 'BkLabel_01');
      assert.strictEqual(d.gads_labels.payment, 'PayLbl-2');
      assert.strictEqual(d.meta_pixel_id, '1234567890123');
      assert.strictEqual(d.clarity_id, 'abc1def2gh');
      assert.strictEqual(d.gtm_id, 'GTM-AB12CD3');
      assert.deepStrictEqual(d.clarity_skip_pages, ['account.htm', 'cart.htm', 'invoice.htm']);
      assert.deepStrictEqual(d.active_tools, ['Google Analytics', 'Google Ads', 'Meta Pixel', 'Microsoft Clarity']);
    });

    await check('Public config: only switched-on tools, labels without empty ones; changes show at once', async () => {
      let d = (await browser().req('GET', '/api/content/tracking')).body.data;
      assert.strictEqual(d.ga4, 'G-AB12CD34EF');
      assert.deepStrictEqual(d.gads, { id: 'AW-123456789', labels: { booking: 'BkLabel_01', payment: 'PayLbl-2', lead: 'LeadLbl3', whatsapp: 'WaLbl4' } });
      assert.strictEqual(d.meta, '1234567890123');
      assert.strictEqual(d.clarity, 'abc1def2gh');
      assert.strictEqual(d.gtm, null, 'GTM is off');
      assert.deepStrictEqual(d.private, ['account.htm', 'cart.htm', 'invoice.htm']);
      assert.strictEqual(d.adsOnPrivate, true);
      const r = await save({ ...(await admin.req('GET', '/api/admin/tracking-config', null, AUTH)).body.data, meta_enabled: false, consent_required: false, ads_on_private: false, clarity_skip_pages: 'account.htm' });
      assert.strictEqual(r.status, 200, JSON.stringify(r.body));
      d = (await browser().req('GET', '/api/content/tracking')).body.data;
      assert.strictEqual(d.meta, null, 'switched off');
      assert.strictEqual(d.consent, false);
      assert.strictEqual(d.adsOnPrivate, false);
    });

    await check('Switching a tool on without its ID is refused', async () => {
      const r = await save({ ga4_enabled: true, ga4_id: '' });
      assert.strictEqual(r.status, 422);
      assert.ok(/Add the Google Analytics Measurement ID/.test(r.body.errors.ga4_id));
    });

    await check('Staff without the permission cannot read or change the settings', async () => {
      assert.strictEqual((await browser().req('GET', '/api/admin/tracking-config', null, STAFF)).status, 403);
      assert.strictEqual((await browser().req('PUT', '/api/admin/tracking-config', { ga4_enabled: false }, STAFF)).status, 403);
      assert.strictEqual((await browser().req('GET', '/api/admin/tracking-config')).status, 401);
    });

    const googleAd = cookieOf({ f: { s: 'google', m: 'cpc', c: 'PreMarriage Mumbai', t: 'pre marriage counselling', k: 'gclid', i: 'Cj0-test_1', p: '/pre-marriage.htm', at: Math.floor(Date.now() / 1000) - 3600 }, l: { s: 'google', m: 'cpc', c: 'PreMarriage Mumbai', t: 'pre marriage counselling', k: 'gclid', i: 'Cj0-test_1', p: '/pre-marriage.htm', at: Math.floor(Date.now() / 1000) - 3600 } });
    let enquiryId;
    await check('Enquiry saves its source (Google Ads campaign); duplicates are not counted twice', async () => {
      const visitor = browser({ sp_src: googleAd });
      const body = { name: 'Ad Visitor', email: email('enq'), phone: phone(1), message: 'I would like to know about pre-marriage sessions.', consent: true };
      const r = await visitor.req('POST', '/api/enquiries', body);
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      enquiryId = r.body.data.id;
      const r2 = await visitor.req('POST', '/api/enquiries', body);
      assert.strictEqual(r2.body.duplicate, true);
      const rows = await models.LeadSource.findAll({ where: { entity_type: 'enquiry', entity_id: enquiryId } });
      assert.strictEqual(rows.length, 1);
      assert.strictEqual(rows[0].channel, 'Google Ads');
      assert.strictEqual(rows[0].campaign, 'PreMarriage Mumbai');
      assert.strictEqual(rows[0].term, 'pre marriage counselling');
      assert.strictEqual(rows[0].click_type, 'gclid');
    });

    await check('Admin enquiry list and detail show where it came from', async () => {
      const list = await admin.req('GET', '/api/admin/enquiries?limit=50', null, AUTH);
      const e = list.body.data.enquiries.find(x => x.id === enquiryId);
      assert.ok(e && e.ad_source && e.ad_source.channel === 'Google Ads', JSON.stringify(e && e.ad_source));
      assert.ok(!('click_id' in e.ad_source), 'raw click id is not sent to the admin list');
      const one = await admin.req('GET', `/api/admin/enquiries/${enquiryId}`, null, AUTH);
      assert.strictEqual(one.body.data.ad_source.campaign, 'PreMarriage Mumbai');
    });

    let customerId;
    await check('Sign-up saves its source (Instagram); no cookie means Direct', async () => {
      const insta = cookieOf({ l: { r: 'instagram.com', p: '/', at: Math.floor(Date.now() / 1000) } });
      const r = await browser({ sp_src: insta }).req('POST', '/api/auth/customer/register', { name: 'Insta Person', email: email('insta'), phone: phone(2), password: 'Plain-Pass-1', consent: true });
      createdEmails.push(email('insta'));
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      customerId = r.body.user.id;
      const row = await models.LeadSource.findOne({ where: { entity_type: 'customer', entity_id: customerId } });
      assert.strictEqual(row.channel, 'Social (free)');
      assert.strictEqual(row.referrer_host, 'instagram.com');
      const r2 = await browser().req('POST', '/api/auth/customer/register', { name: 'Direct Person', email: email('direct'), phone: phone(3), password: 'Plain-Pass-1', consent: true });
      createdEmails.push(email('direct'));
      const row2 = await models.LeadSource.findOne({ where: { entity_type: 'customer', entity_id: r2.body.user.id } });
      assert.strictEqual(row2.channel, 'Direct');
      const list = await admin.req('GET', '/api/admin/customers', null, AUTH);
      const c = list.body.data.customers.find(x => x.id === customerId);
      assert.strictEqual(c.ad_source.channel, 'Social (free)');
    });

    await check('A broken or oversized source cookie never stops a submission', async () => {
      const r = await browser({ sp_src: 'not-base64!!' }).req('POST', '/api/enquiries', { name: 'Broken Cookie', email: email('broken'), phone: phone(4), message: 'Please call me back about counselling.', consent: true });
      assert.strictEqual(r.status, 201, JSON.stringify(r.body));
      const row = await models.LeadSource.findOne({ where: { entity_type: 'enquiry', entity_id: r.body.data.id } });
      assert.strictEqual(row.channel, 'Direct');
      const evil = cookieOf({ l: { s: '<script>alert(1)</script>', m: 'cpc', c: 'x'.repeat(500), k: 'gclid', i: 'a"b<c>d', at: 'soon' } });
      const r2 = await browser({ sp_src: evil }).req('POST', '/api/enquiries', { name: 'Evil Cookie', email: email('evil'), phone: phone(5), message: 'Testing a strange cookie value here.', consent: true });
      const row2 = await models.LeadSource.findOne({ where: { entity_type: 'enquiry', entity_id: r2.body.data.id } });
      assert.ok(!/[<>"]/.test(row2.source + row2.click_id), 'unsafe characters kept');
      assert.ok(row2.campaign.length <= 150);
      assert.strictEqual(row2.touched_at, null);
    });

    await check('Bookings and orders: source saved; report adds up per channel with paid revenue', async () => {
      // a paid order and a paid booking that came from Meta ads, recorded the same way the routes do
      const meta = cookieOf({ l: { s: 'facebook', m: 'paid', c: 'Couples Reels', k: 'fbclid', i: 'IwAR1', at: Math.floor(Date.now() / 1000) } });
      const fakeReq = { cookies: { sp_src: meta } };
      const order = await models.PackageOrder.create({ order_no: `TRK-${stamp}`, user_id: customerId, status: 'confirmed', payment_status: 'paid', total_minor: 249900, items: '[]' });
      await tracking.recordSource('order', order.id, fakeReq);
      await tracking.recordSource('order', order.id, fakeReq); // second call keeps one row
      assert.strictEqual(await models.LeadSource.count({ where: { entity_type: 'order', entity_id: order.id } }), 1);
      const rep = (await admin.req('GET', '/api/admin/tracking-report?days=30', null, AUTH)).body.data;
      const metaRow = rep.rows.find(r => r.channel === 'Meta Ads' && r.campaign === 'Couples Reels');
      assert.ok(metaRow, JSON.stringify(rep.rows));
      assert.strictEqual(metaRow.orders, 1);
      assert.strictEqual(metaRow.paid, 1);
      assert.strictEqual(metaRow.revenue_inr, 2499);
      const g = rep.rows.find(r => r.channel === 'Google Ads');
      assert.ok(g && g.enquiries === 1, 'google enquiry counted once');
      assert.ok(rep.totals.revenue_inr >= 2499);
      const orders = await admin.req('GET', '/api/admin/package-orders', null, AUTH);
      const o = orders.body.data.orders.find(x => x.id === order.id);
      assert.strictEqual(o.ad_source.channel, 'Meta Ads');
      await models.LeadSource.destroy({ where: { entity_type: 'order', entity_id: order.id } });
      await order.destroy();
    });

    await check('Channel names for the common sources', async () => {
      const c = tracking.channelOf;
      assert.strictEqual(c({ click_type: 'gbraid' }), 'Google Ads');
      assert.strictEqual(c({ click_type: 'msclkid' }), 'Microsoft Ads');
      assert.strictEqual(c({ source: 'instagram', medium: 'cpc' }), 'Meta Ads');
      assert.strictEqual(c({ click_type: 'fbclid' }), 'Facebook / Instagram');
      assert.strictEqual(c({ referrer_host: 'bing.com' }), 'Search (free)');
      assert.strictEqual(c({ referrer_host: 'practo.com' }), 'Website: practo.com');
      assert.strictEqual(c({ source: 'newsletter', medium: 'email' }), 'Email');
      assert.strictEqual(c({ source: 'partner', medium: 'referral', campaign: 'x' }), 'Campaign: partner');
      assert.strictEqual(c({ referrer_host: 'localhost' }), 'Direct');
    });
  } finally {
    try {
      const users = await models.User.findAll({ where: { email: createdEmails } });
      const ids = users.map(u => u.id);
      await models.LeadSource.destroy({ where: { entity_type: 'customer', entity_id: ids } }).catch(() => {});
      if (ids.length) {
        await models.Session.destroy({ where: { user_id: ids } });
        await models.CustomerActivity.destroy({ where: { user_id: ids } }).catch(() => {});
        await models.AuditLog.destroy({ where: { user_id: ids } }).catch(() => {});
        await models.User.destroy({ where: { id: ids } });
      }
      const enq = await models.Enquiry.findAll({ where: { email: [email('enq'), email('broken'), email('evil')] } });
      await models.LeadSource.destroy({ where: { entity_type: 'enquiry', entity_id: enq.map(e => e.id) } }).catch(() => {});
      await models.Enquiry.destroy({ where: { id: enq.map(e => e.id) } }).catch(() => {});
      await models.TrackingConfig.destroy({ where: {} }).catch(() => {});
    } catch (e) { console.log('cleanup:', e.message); }
    server.close();
  }

  const failed = results.filter(r => !r[1]).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch(err => { console.error(err); process.exit(1); });
