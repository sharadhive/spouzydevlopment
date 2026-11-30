/**
 * Tracking & Ads driver
 *   - Settings for Google Analytics 4, Google Ads (conversion labels), Meta Pixel, Microsoft Clarity
 *     and Google Tag Manager, changed by the administrator at any time (Settings & Drivers).
 *   - The public website reads only the switched-on IDs from GET /api/content/tracking.
 *   - Where customers come from: the website keeps the ad campaign / referrer of a visit in a
 *     first-party cookie (sp_src). When a booking, enquiry, account or order is created, the backend
 *     saves that source in our own database (lead_sources). Nothing personal is sent to Google or Meta.
 */
const { Op } = require('sequelize');
const { sequelize, TrackingConfig, LeadSource } = require('../models');

const LABEL_KEYS = ['booking', 'payment', 'lead', 'signup', 'whatsapp', 'call'];
const DEFAULT_SKIP_PAGES = ['account.htm', 'register.htm', 'create-account.htm', 'cart.htm', 'invoice.htm', 'book-appoinment.htm'];
const ENTITY_TYPES = ['appointment', 'enquiry', 'customer', 'order'];
const CACHE_MS = 30 * 1000;

// What each ID looks like, and how to find it inside a pasted snippet or link
const ID_RULES = {
  ga4_id: { re: /\bG-[A-Z0-9]{4,15}\b/i, label: 'Google Analytics Measurement ID', example: 'G-AB12CD34EF', upper: true },
  gads_id: { re: /\bAW-\d{6,15}\b/i, label: 'Google Ads Conversion ID', example: 'AW-123456789', upper: true },
  meta_pixel_id: { re: /\b\d{8,20}\b/, label: 'Meta Pixel ID', example: '123456789012345' },
  clarity_id: { re: /\b[a-z0-9]{6,20}\b/i, label: 'Clarity Project ID', example: 'abc1def2gh', lower: true },
  gtm_id: { re: /\bGTM-[A-Z0-9]{4,12}\b/i, label: 'Google Tag Manager Container ID', example: 'GTM-AB12CD3', upper: true }
};
const LABEL_RE = /^[A-Za-z0-9_-]{4,40}$/;

let tableReady = null;
let cache = { at: 0, value: null };

function ensureTables() {
  // CREATE TABLE IF NOT EXISTS, so the driver also works before "npm run db:migrate" was run
  if (!tableReady) {
    tableReady = (async () => {
      await TrackingConfig.sync();
      await LeadSource.sync();
    })().catch(err => { tableReady = null; throw err; });
  }
  return tableReady;
}

function clearCache() { cache = { at: 0, value: null }; }

function httpError(message, status = 400, errors) {
  const e = new Error(message);
  e.status = status;
  if (errors) e.errors = errors;
  return e;
}

function parseJson(text, fallback) {
  if (!text) return fallback;
  try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : fallback; } catch (e) { return fallback; }
}

function skipList(text) {
  const list = String(text == null ? '' : text)
    .split(/[\n,]+/)
    .map(x => x.trim().toLowerCase().replace(/^https?:\/\/[^/]+/, '').replace(/^\/+/, '').replace(/[?#].*$/, ''))
    .filter(x => x && /^[a-z0-9._\-/]{1,80}$/.test(x));
  return [...new Set(list)].slice(0, 40);
}

function fromRow(row) {
  const labels = parseJson(row && row.gads_labels, {});
  const out = {
    consent_required: row ? row.consent_required !== false : true,
    ga4_enabled: !!(row && row.ga4_enabled), ga4_id: (row && row.ga4_id) || '',
    gads_enabled: !!(row && row.gads_enabled), gads_id: (row && row.gads_id) || '',
    gads_labels: {},
    meta_enabled: !!(row && row.meta_enabled), meta_pixel_id: (row && row.meta_pixel_id) || '',
    clarity_enabled: !!(row && row.clarity_enabled), clarity_id: (row && row.clarity_id) || '',
    clarity_skip_pages: row && row.clarity_skip_pages != null ? skipList(row.clarity_skip_pages) : DEFAULT_SKIP_PAGES.slice(),
    ads_on_private: row ? row.ads_on_private !== false : true,
    gtm_enabled: !!(row && row.gtm_enabled), gtm_id: (row && row.gtm_id) || '',
    version: (row && row.version) || 0,
    updated_at: row ? row.updatedAt : null
  };
  LABEL_KEYS.forEach(k => { out.gads_labels[k] = labels[k] || ''; });
  return out;
}

async function current() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value;
  let value;
  try {
    await ensureTables();
    const row = await TrackingConfig.findOne({ order: [['id', 'DESC']] });
    value = fromRow(row);
  } catch (err) {
    console.error('[tracking] could not read the tracking settings:', err.message);
    value = fromRow(null);
  }
  cache = { at: Date.now(), value };
  return value;
}

/** What the public website needs: only switched-on tools, only IDs. */
async function publicConfig() {
  const c = await current();
  const on = (flag, id) => flag && id;
  const labels = {};
  LABEL_KEYS.forEach(k => { if (c.gads_labels[k]) labels[k] = c.gads_labels[k]; });
  return {
    v: c.version,
    consent: c.consent_required,
    private: c.clarity_skip_pages,   // private pages: Clarity never records them
    adsOnPrivate: c.ads_on_private,  // false: ad tags stay off there and their conversions are sent on the next page
    ga4: on(c.ga4_enabled, c.ga4_id) ? c.ga4_id : null,
    gads: on(c.gads_enabled, c.gads_id) ? { id: c.gads_id, labels } : null,
    meta: on(c.meta_enabled, c.meta_pixel_id) ? c.meta_pixel_id : null,
    clarity: on(c.clarity_enabled, c.clarity_id) ? c.clarity_id : null,
    gtm: on(c.gtm_enabled, c.gtm_id) ? c.gtm_id : null
  };
}

function statusFor(c) {
  const tools = [];
  if (c.ga4_enabled && c.ga4_id) tools.push('Google Analytics');
  if (c.gads_enabled && c.gads_id) tools.push('Google Ads');
  if (c.meta_enabled && c.meta_pixel_id) tools.push('Meta Pixel');
  if (c.clarity_enabled && c.clarity_id) tools.push('Microsoft Clarity');
  if (c.gtm_enabled && c.gtm_id) tools.push('Google Tag Manager');
  return {
    active_tools: tools,
    status_message: tools.length
      ? `Live on the website: ${tools.join(', ')}.${c.consent_required ? ' Visitors are asked first (cookie banner); tools load only after they accept.' : ' The cookie banner is off: tools load for every visitor.'}`
      : 'No tracking tool is switched on. Add an ID, tick "On" and save.'
  };
}

async function getForAdmin() {
  const c = await current();
  return { ...c, ...statusFor(c), label_keys: LABEL_KEYS, default_skip_pages: DEFAULT_SKIP_PAGES };
}

/** Take an ID typed or pasted by the admin (a whole snippet or link also works). */
function cleanId(key, raw, errors) {
  const rule = ID_RULES[key];
  const text = String(raw == null ? '' : raw).trim();
  if (!text) return '';
  let id = text;
  if (!new RegExp('^' + rule.re.source.replace(/\\b/g, '') + '$', rule.re.flags).test(text)) {
    // a pasted snippet / URL: pick the ID out of it
    const m = key === 'clarity_id'
      ? (/clarity\.ms\/tag\/([a-z0-9]{6,20})/i.exec(text) || /["']([a-z0-9]{6,20})["']\s*\)\s*;?\s*<\/script>|,\s*["']([a-z0-9]{6,20})["']\s*\)/i.exec(text))
      : key === 'meta_pixel_id'
        ? (/fbq\(\s*['"]init['"]\s*,\s*['"](\d{8,20})['"]/.exec(text) || /[?&]id=(\d{8,20})/.exec(text))
        : rule.re.exec(text);
    id = m ? (m[1] || m[2] || m[0]) : '';
  }
  if (!id || !new RegExp('^' + rule.re.source.replace(/\\b/g, '') + '$', rule.re.flags).test(id)) {
    errors[key] = `This does not look like a ${rule.label}. It looks like ${rule.example}.`;
    return text;
  }
  if (rule.upper) id = id.toUpperCase();
  if (rule.lower) id = id.toLowerCase();
  return id;
}

function cleanLabel(key, raw, errors) {
  let text = String(raw == null ? '' : raw).trim();
  if (!text) return '';
  // "AW-123456789/AbC-dEfGhI" pasted from Google Ads: keep the part after the slash
  const m = /AW-\d{6,15}\/([A-Za-z0-9_-]{4,40})/i.exec(text) || /send_to['"]?\s*[:=]\s*['"]AW-\d+\/([A-Za-z0-9_-]{4,40})/i.exec(text);
  if (m) text = m[1];
  if (!LABEL_RE.test(text)) {
    errors[`gads_labels.${key}`] = 'A conversion label is 4 to 40 letters, numbers, - or _ (the part after the slash in AW-123456789/label).';
  }
  return text;
}

async function saveFromAdmin(body, userId) {
  await ensureTables();
  const b = body || {};
  const errors = {};
  const bool = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
  const values = {
    consent_required: b.consent_required === undefined ? true : bool(b.consent_required),
    ads_on_private: b.ads_on_private === undefined ? true : bool(b.ads_on_private),
    ga4_enabled: bool(b.ga4_enabled), ga4_id: cleanId('ga4_id', b.ga4_id, errors),
    gads_enabled: bool(b.gads_enabled), gads_id: '',
    meta_enabled: bool(b.meta_enabled), meta_pixel_id: cleanId('meta_pixel_id', b.meta_pixel_id, errors),
    clarity_enabled: bool(b.clarity_enabled), clarity_id: cleanId('clarity_id', b.clarity_id, errors),
    gtm_enabled: bool(b.gtm_enabled), gtm_id: cleanId('gtm_id', b.gtm_id, errors)
  };
  // Google Ads: "AW-123/label" in the ID box gives the ID (and the label, if the booking label is empty)
  let gadsRaw = String(b.gads_id == null ? '' : b.gads_id).trim();
  const inputLabels = (b.gads_labels && typeof b.gads_labels === 'object') ? { ...b.gads_labels } : {};
  const slash = /^(AW-\d{6,15})\/([A-Za-z0-9_-]{4,40})$/i.exec(gadsRaw);
  if (slash) { gadsRaw = slash[1]; if (!inputLabels.booking) inputLabels.booking = slash[2]; }
  values.gads_id = cleanId('gads_id', gadsRaw, errors);
  const labels = {};
  LABEL_KEYS.forEach(k => { labels[k] = cleanLabel(k, inputLabels[k], errors); });
  values.gads_labels = JSON.stringify(labels);
  values.clarity_skip_pages = skipList(b.clarity_skip_pages === undefined ? DEFAULT_SKIP_PAGES.join('\n') : (Array.isArray(b.clarity_skip_pages) ? b.clarity_skip_pages.join('\n') : b.clarity_skip_pages)).join('\n');

  const need = [['ga4_enabled', 'ga4_id'], ['gads_enabled', 'gads_id'], ['meta_enabled', 'meta_pixel_id'], ['clarity_enabled', 'clarity_id'], ['gtm_enabled', 'gtm_id']];
  need.forEach(([flag, key]) => {
    if (values[flag] && !values[key] && !errors[key]) errors[key] = `Add the ${ID_RULES[key].label} before switching this on.`;
  });
  if (Object.keys(errors).length) throw httpError('Please check the highlighted fields.', 422, errors);

  const row = await TrackingConfig.findOne({ order: [['id', 'DESC']] });
  if (row) await row.update({ ...values, version: (row.version || 1) + 1, updated_by: userId || null });
  else await TrackingConfig.create({ ...values, version: 1, updated_by: userId || null });
  clearCache();
  return getForAdmin();
}

// ---------------------------------------------------------------------------
// Where customers come from
// ---------------------------------------------------------------------------
const OWN_HOSTS = () => {
  const hosts = new Set(['localhost', '127.0.0.1']);
  try {
    const cfg = require('../config/environment');
    [cfg.urls && cfg.urls.publicUrl].concat((cfg.urls && cfg.urls.allowedOrigins) || []).forEach(u => {
      try { hosts.add(new URL(u).hostname.replace(/^www\./, '')); } catch (e) { /* ignore */ }
    });
  } catch (e) { /* ignore */ }
  return hosts;
};

function str(v, max) {
  if (v == null) return '';
  return String(v).replace(/[\u0000-\u001f\u007f<>"`]/g, '').trim().slice(0, max);
}

function cleanTouch(t) {
  if (!t || typeof t !== 'object') return null;
  const clickTypes = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'];
  const k = clickTypes.includes(String(t.k || '').toLowerCase()) ? String(t.k).toLowerCase() : '';
  const at = parseInt(t.at, 10);
  const touch = {
    source: str(t.s, 100).toLowerCase(),
    medium: str(t.m, 100).toLowerCase(),
    campaign: str(t.c, 150),
    term: str(t.t, 150),
    content: str(t.n, 150),
    click_type: k || null,
    click_id: k ? str(t.i, 255).replace(/[^A-Za-z0-9_\-.~]/g, '') || null : null,
    referrer_host: str(t.r, 150).toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '') || null,
    landing_page: str(t.p, 255) || null,
    touched_at: at > 1600000000 && at < 4102444800 ? new Date(at * 1000) : null
  };
  if (!touch.click_type) touch.click_id = null;
  return touch;
}

const SEARCH_HOSTS = /(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.com|duckduckgo\.com|yandex\.[a-z.]+|ecosia\.org|baidu\.com)$/;
const SOCIAL_HOSTS = /(^|\.)(facebook\.com|fb\.com|instagram\.com|t\.co|twitter\.com|x\.com|linkedin\.com|lnkd\.in|youtube\.com|youtu\.be|whatsapp\.com|wa\.me|pinterest\.[a-z.]+|reddit\.com|quora\.com|threads\.net)$/;
const PAID = /^(cpc|ppc|paid|paidsocial|paid_social|paid-social|cpm|display|ads?|sponsored|retargeting)$/;

/** A short, human channel name for the admin panel */
function channelOf(t) {
  if (!t) return 'Direct';
  const s = t.source || '';
  const m = t.medium || '';
  const k = t.click_type || '';
  if (['gclid', 'gbraid', 'wbraid'].includes(k) || (/google/.test(s) && PAID.test(m))) return 'Google Ads';
  if (k === 'msclkid' || (/(bing|microsoft)/.test(s) && PAID.test(m))) return 'Microsoft Ads';
  if (/^(facebook|fb|instagram|ig|meta|messenger)$/.test(s) && PAID.test(m)) return 'Meta Ads';
  if (k === 'fbclid') return PAID.test(m) ? 'Meta Ads' : 'Facebook / Instagram';
  if (/^e-?mail$|newsletter/.test(m)) return 'Email';
  if (s || m || t.campaign) return PAID.test(m) ? `Paid: ${s || 'other'}`.slice(0, 40) : `Campaign: ${s || m}`.slice(0, 40);
  const r = t.referrer_host || '';
  if (r) {
    if (OWN_HOSTS().has(r)) return 'Direct';
    if (SEARCH_HOSTS.test(r)) return 'Search (free)';
    if (SOCIAL_HOSTS.test(r)) return 'Social (free)';
    return `Website: ${r}`.slice(0, 40);
  }
  return 'Direct';
}

/** The visitor's source from the sp_src cookie (set by js/spouzy-tracking.js), or null */
function sourceFromRequest(req) {
  const raw = req && req.cookies && req.cookies.sp_src;
  if (!raw || typeof raw !== 'string' || raw.length > 3000) return null;
  try {
    const json = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    const last = cleanTouch(json && json.l);
    const first = cleanTouch(json && json.f) || last;
    if (!last && !first) return null;
    return { last: last || first, first };
  } catch (e) {
    return null;
  }
}

/** Save where this booking / enquiry / account / order came from. Never throws. */
async function recordSource(entityType, entityId, req) {
  try {
    if (!ENTITY_TYPES.includes(entityType) || !entityId) return null;
    const src = sourceFromRequest(req);
    await ensureTables();
    const last = src ? src.last : null;
    const first = src ? src.first : null;
    const existing = await LeadSource.findOne({ where: { entity_type: entityType, entity_id: entityId } });
    if (existing) return existing;
    return await LeadSource.create({
      entity_type: entityType,
      entity_id: entityId,
      channel: channelOf(last),
      source: last ? last.source || null : null,
      medium: last ? last.medium || null : null,
      campaign: last ? last.campaign || null : null,
      term: last ? last.term || null : null,
      content: last ? last.content || null : null,
      click_type: last ? last.click_type : null,
      click_id: last ? last.click_id : null,
      referrer_host: last ? last.referrer_host : null,
      landing_page: last ? last.landing_page : null,
      touched_at: last ? last.touched_at : null,
      first_channel: channelOf(first),
      first_campaign: first ? first.campaign || null : null,
      first_seen_at: first ? first.touched_at : null
    });
  } catch (err) {
    console.error('[tracking] could not save the visitor source:', err.message);
    return null;
  }
}

function present(row) {
  if (!row) return null;
  return {
    channel: row.channel,
    source: row.source,
    medium: row.medium,
    campaign: row.campaign,
    term: row.term,
    content: row.content,
    click_type: row.click_type,
    referrer_host: row.referrer_host,
    landing_page: row.landing_page,
    touched_at: row.touched_at,
    first_channel: row.first_channel,
    first_campaign: row.first_campaign,
    first_seen_at: row.first_seen_at
  };
}

/** Add `ad_source` to each item of an admin list (plain objects or Sequelize rows) */
async function attach(entityType, items) {
  const list = Array.isArray(items) ? items : [];
  const plain = list.map(i => (i && typeof i.toJSON === 'function' ? i.toJSON() : i));
  const ids = plain.map(i => i && i.id).filter(Boolean);
  if (!ids.length) return plain;
  let byId = {};
  try {
    await ensureTables();
    const rows = await LeadSource.findAll({ where: { entity_type: entityType, entity_id: ids } });
    rows.forEach(r => { byId[r.entity_id] = present(r); });
  } catch (err) {
    console.error('[tracking] could not read visitor sources:', err.message);
    byId = {};
  }
  return plain.map(i => (i ? { ...i, ad_source: byId[i.id] || null } : i));
}

async function attachOne(entityType, item) {
  if (!item) return item;
  const [one] = await attach(entityType, [item]);
  return one;
}

/** Bookings, enquiries, accounts and orders per channel / campaign for the last N days */
async function report(days) {
  await ensureTables();
  const d = Math.min(Math.max(parseInt(days, 10) || 30, 1), 365);
  const since = new Date(Date.now() - d * 86400000);
  const rows = await LeadSource.findAll({ where: { createdAt: { [Op.gte]: since } }, attributes: ['entity_type', 'entity_id', 'channel', 'campaign'] });
  const { PackageOrder, Appointment } = require('../models');
  const orderIds = rows.filter(r => r.entity_type === 'order').map(r => r.entity_id);
  const apptIds = rows.filter(r => r.entity_type === 'appointment').map(r => r.entity_id);
  const paidOrders = {};
  const paidAppts = {};
  if (orderIds.length) {
    (await PackageOrder.findAll({ where: { id: orderIds, payment_status: 'paid' }, attributes: ['id', 'total_minor'] }))
      .forEach(o => { paidOrders[o.id] = o.total_minor || 0; });
  }
  if (apptIds.length) {
    (await Appointment.findAll({ where: { id: apptIds, payment_status: 'paid' }, attributes: ['id', 'amount_minor_units'] }))
      .forEach(a => { paidAppts[a.id] = a.amount_minor_units || 0; });
  }
  const groups = {};
  rows.forEach(r => {
    const key = `${r.channel}|${r.campaign || ''}`;
    const g = groups[key] || (groups[key] = { channel: r.channel, campaign: r.campaign || '', appointments: 0, enquiries: 0, customers: 0, orders: 0, paid: 0, revenue_minor: 0 });
    if (r.entity_type === 'appointment') { g.appointments += 1; if (paidAppts[r.entity_id] !== undefined) { g.paid += 1; g.revenue_minor += paidAppts[r.entity_id]; } }
    if (r.entity_type === 'enquiry') g.enquiries += 1;
    if (r.entity_type === 'customer') g.customers += 1;
    if (r.entity_type === 'order') { g.orders += 1; if (paidOrders[r.entity_id] !== undefined) { g.paid += 1; g.revenue_minor += paidOrders[r.entity_id]; } }
  });
  const list = Object.values(groups)
    .map(g => ({ ...g, revenue_inr: Math.round(g.revenue_minor / 100) }))
    .sort((a, b) => (b.revenue_minor - a.revenue_minor) || ((b.appointments + b.orders + b.enquiries + b.customers) - (a.appointments + a.orders + a.enquiries + a.customers)));
  const totals = list.reduce((t, g) => {
    ['appointments', 'enquiries', 'customers', 'orders', 'paid', 'revenue_inr'].forEach(k => { t[k] += g[k]; });
    return t;
  }, { appointments: 0, enquiries: 0, customers: 0, orders: 0, paid: 0, revenue_inr: 0 });
  return { days: d, since, rows: list, totals };
}

module.exports = {
  LABEL_KEYS,
  DEFAULT_SKIP_PAGES,
  ensureTables,
  clearCache,
  current,
  publicConfig,
  getForAdmin,
  saveFromAdmin,
  sourceFromRequest,
  channelOf,
  recordSource,
  attach,
  attachOne,
  report,
  _sequelize: sequelize
};
