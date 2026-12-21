/**
 * Webinars & Trainings service:
 * - Strict server-side validation for event type (webinar | training), delivery mode (online | offline),
 *   schedule & IANA timezone, pricing, XSS-sanitised rich descriptions, and media paths.
 * - Privacy protection: private meeting_url is stripped from public APIs and SEO JSON-LD unless
 *   meeting_visibility === 'public'.
 * - Popup eligibility: global setting + published + visible + popup_enabled + future start_at + promo window.
 */
const sanitizeHtml = require('sanitize-html');
const { Op } = require('sequelize');
const { TrainingEvent, SiteSetting } = require('../models');
const { str: rawStr, isTrue, createValidator } = require('../config/validation');
const { resolveImage, imageProblem } = require('../config/media-paths');

function str(v, max = null) {
  const s = rawStr(v);
  return max ? s.slice(0, max) : s;
}

const EVENT_TYPES = ['webinar', 'training'];
const DELIVERY_MODES = ['online', 'offline'];
const EVENT_STATUSES = ['draft', 'published', 'cancelled', 'archived'];
const MEETING_VISIBILITIES = ['after_registration', 'public'];

const SAFE_DESC_HTML = {
  allowedTags: ['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 'h3', 'h4', 'blockquote', 'a'],
  allowedAttributes: { a: ['href', 'target', 'rel'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  transformTags: {
    a: (tag, attribs) => {
      const href = String(attribs.href || '').trim();
      const external = /^https?:\/\//i.test(href);
      return {
        tagName: 'a',
        attribs: external ? { href, target: '_blank', rel: 'noopener noreferrer' } : { href }
      };
    }
  }
};

function escHtml(v) {
  return String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function sanitizeDescriptionHtml(raw) {
  const text = str(raw, 20000);
  if (!text) return '';
  if (/<\/?(p|br|ul|ol|li|strong|b|em|i|u|h3|h4|blockquote|a)\b[^>]*>/i.test(text)) {
    return sanitizeHtml(text, SAFE_DESC_HTML).trim();
  }
  const paragraphs = text.split(/\r?\n\s*\r?\n/).map(p => p.trim()).filter(Boolean);
  const html = paragraphs.map(p => `<p>${escHtml(p).replace(/\r?\n/g, '<br>')}</p>`).join('');
  return sanitizeHtml(html, SAFE_DESC_HTML).trim();
}

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch (e) {
    return false;
  }
}

function validateUrl(raw, { allowSitePath = false } = {}) {
  const s = str(raw, 500);
  if (!s) return null;
  if (/^(javascript|data|vbscript):/i.test(s)) return false;
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s;
  if (allowSitePath) {
    if (/^(mailto:|tel:)[^\s]+$/i.test(s)) return s;
    if (/^\/?[a-z0-9][a-z0-9_\-/]*(\.html?)?(#[\w-]*)?(\?[\w=&%-]*)?$/i.test(s)) return s;
  }
  return false;
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 140) || 'event';
}

async function ensureUniqueSlug(base, excludeId = null) {
  const clean = slugify(base);
  let candidate = clean;
  let counter = 2;
  while (true) {
    const where = { slug: candidate };
    if (excludeId) where.id = { [Op.ne]: Number(excludeId) };
    const existing = await TrainingEvent.findOne({ where, attributes: ['id'] });
    if (!existing) return candidate;
    const suffix = `-${counter++}`;
    candidate = `${clean.slice(0, 175 - suffix.length)}${suffix}`;
  }
}

function parseDateInput(val) {
  if (!val && val !== 0) return null;
  const d = val instanceof Date ? val : new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

function normalizePublicImagePath(val) {
  const s = str(val, 255);
  if (!s) return null;
  const r = resolveImage(s);
  if (r.kind === 'invalid' || r.kind === 'empty') return null;
  if (r.kind === 'external') return s;
  const clean = s.replace(/\\/g, '/').replace(/^\.\//, '');
  if (/^\/?media\/public\//.test(clean)) {
    return '/' + clean.replace(/^\/+/, '');
  }
  return clean.replace(/^\/+/, '');
}

function toPublicJson(row) {
  const d = row && typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
  const now = Date.now();
  const startMs = d.start_at ? new Date(d.start_at).getTime() : 0;
  const endMs = d.end_at ? new Date(d.end_at).getTime() : 0;
  const isOnline = d.delivery_mode === 'online';
  const showMeetingUrl = isOnline && d.meeting_visibility === 'public' && Boolean(d.meeting_url);

  return {
    id: d.id,
    title: d.title,
    slug: d.slug,
    subtitle: d.subtitle || null,
    event_type: d.event_type,
    delivery_mode: d.delivery_mode,
    short_description: d.short_description,
    description_html: d.description_html || '',
    banner_image_path: normalizePublicImagePath(d.banner_image_path),
    banner_image_alt: d.banner_image_alt || d.title,
    start_at: d.start_at,
    end_at: d.end_at,
    timezone: d.timezone || 'Asia/Kolkata',
    is_free: Boolean(d.is_free),
    price_minor: d.is_free ? 0 : Number(d.price_minor || 0),
    currency: d.currency || 'INR',
    speaker_name: d.speaker_name || null,
    speaker_role: d.speaker_role || null,
    registration_url: d.registration_url || null,
    cta_label: d.cta_label || null,
    online_platform: isOnline ? (d.online_platform || null) : null,
    meeting_visibility: isOnline ? (d.meeting_visibility || 'after_registration') : 'after_registration',
    has_meeting_link: isOnline ? Boolean(d.meeting_url) : false,
    meeting_url: showMeetingUrl ? d.meeting_url : null,
    joining_instructions: isOnline ? (d.joining_instructions || null) : null,
    venue_name: !isOnline ? (d.venue_name || null) : null,
    venue_address: !isOnline ? (d.venue_address || null) : null,
    venue_city: !isOnline ? (d.venue_city || null) : null,
    venue_state: !isOnline ? (d.venue_state || null) : null,
    venue_map_url: !isOnline ? (d.venue_map_url || null) : null,
    venue_notes: !isOnline ? (d.venue_notes || null) : null,
    capacity: d.capacity ?? null,
    seats_label: d.seats_label || null,
    target_audience: d.target_audience || null,
    status: d.status,
    is_featured: Boolean(d.is_featured),
    popup_enabled: Boolean(d.popup_enabled),
    popup_priority: Number(d.popup_priority || 0),
    published_at: d.published_at || null,
    is_upcoming: endMs >= now,
    has_started: startMs > 0 && startMs <= now,
    is_past: endMs > 0 && endMs < now
  };
}

function toAdminJson(row) {
  const d = row && typeof row.toJSON === 'function' ? row.toJSON() : { ...row };
  const now = Date.now();
  const endMs = d.end_at ? new Date(d.end_at).getTime() : 0;
  const norm = normalizePublicImagePath(d.banner_image_path);
  return {
    ...d,
    banner_image_url: norm ? (norm.startsWith('http') || norm.startsWith('/') ? norm : '/' + norm) : null,
    is_upcoming: endMs >= now,
    is_past: endMs > 0 && endMs < now
  };
}

async function isGlobalPopupEnabled() {
  const row = await SiteSetting.findOne({ where: { setting_key: 'events_popup_enabled' } });
  if (!row) return true;
  return String(row.setting_value).trim().toLowerCase() !== 'false';
}

async function listPublic({ type, mode } = {}) {
  const where = {
    status: 'published',
    is_hidden: false
  };
  if (type && EVENT_TYPES.includes(type)) where.event_type = type;
  if (mode && DELIVERY_MODES.includes(mode)) where.delivery_mode = mode;

  const rows = await TrainingEvent.findAll({
    where,
    order: [['is_featured', 'DESC'], ['start_at', 'ASC'], ['id', 'ASC']]
  });

  const now = Date.now();
  const upcoming = [];
  const past = [];
  for (const row of rows) {
    const pub = toPublicJson(row);
    const endMs = new Date(row.end_at).getTime();
    if (endMs >= now) {
      upcoming.push(pub);
    } else {
      past.push(pub);
    }
  }
  past.sort((a, b) => new Date(b.start_at) - new Date(a.start_at));

  return { upcoming, past };
}

async function listPopupEvents() {
  const globalEnabled = await isGlobalPopupEnabled();
  if (!globalEnabled) {
    return { popup_enabled: false, events: [] };
  }

  const now = new Date();
  const rows = await TrainingEvent.findAll({
    where: {
      status: 'published',
      is_hidden: false,
      popup_enabled: true,
      start_at: { [Op.gt]: now },
      [Op.and]: [
        { [Op.or]: [{ popup_start_at: null }, { popup_start_at: { [Op.lte]: now } }] },
        { [Op.or]: [{ popup_end_at: null }, { popup_end_at: { [Op.gte]: now } }] }
      ]
    },
    order: [['popup_priority', 'DESC'], ['start_at', 'ASC'], ['id', 'ASC']]
  });

  return {
    popup_enabled: true,
    events: rows.map(toPublicJson)
  };
}

async function getPublicBySlug(slug) {
  const clean = str(slug, 180);
  if (!clean) return null;
  const row = await TrainingEvent.findOne({
    where: {
      slug: clean,
      status: 'published',
      is_hidden: false
    }
  });
  return row ? toPublicJson(row) : null;
}

async function listAdmin(filters = {}) {
  const where = {};
  if (filters.type && EVENT_TYPES.includes(filters.type)) where.event_type = filters.type;
  if (filters.mode && DELIVERY_MODES.includes(filters.mode)) where.delivery_mode = filters.mode;
  if (filters.status && EVENT_STATUSES.includes(filters.status)) {
    where.status = filters.status;
  } else if (filters.include_archived !== 'true' && filters.include_archived !== true) {
    where.status = { [Op.ne]: 'archived' };
  }
  if (filters.hidden === 'true') where.is_hidden = true;
  if (filters.hidden === 'false') where.is_hidden = false;

  const now = new Date();
  if (filters.timeframe === 'upcoming') where.end_at = { [Op.gte]: now };
  if (filters.timeframe === 'past') where.end_at = { [Op.lt]: now };

  const search = str(filters.search, 120);
  if (search) {
    const like = `%${search}%`;
    where[Op.or] = [
      { title: { [Op.like]: like } },
      { subtitle: { [Op.like]: like } },
      { short_description: { [Op.like]: like } },
      { speaker_name: { [Op.like]: like } },
      { venue_city: { [Op.like]: like } },
      { venue_name: { [Op.like]: like } },
      { online_platform: { [Op.like]: like } }
    ];
  }

  const rows = await TrainingEvent.findAll({
    where,
    order: [['start_at', 'ASC'], ['id', 'DESC']]
  });
  return rows.map(toAdminJson);
}

async function getAdminById(id) {
  const row = await TrainingEvent.findByPk(id);
  if (!row) return null;
  return toAdminJson(row);
}

async function save(body = {}, existingId = null, { userId = null, canPublish = false } = {}) {
  let current = null;
  if (existingId) {
    current = await TrainingEvent.findByPk(existingId);
    if (!current) {
      const err = new Error('Event not found.');
      err.status = 404;
      throw err;
    }
  }

  const check = createValidator();
  const title = str(body.title, 160);
  const subtitle = str(body.subtitle, 240) || null;
  const eventType = str(body.event_type, 20) || (current ? current.event_type : 'webinar');
  const deliveryMode = str(body.delivery_mode, 20) || (current ? current.delivery_mode : 'online');
  const shortDescription = str(body.short_description, 500);
  const descriptionHtml = sanitizeDescriptionHtml(body.description_html);
  const bannerPath = str(body.banner_image_path, 255) || null;
  const bannerAlt = str(body.banner_image_alt, 180) || null;
  const timezone = str(body.timezone, 64) || 'Asia/Kolkata';

  check.custom('title', Boolean(title), 'Enter a title for the webinar or training.');
  check.custom('short_description', Boolean(shortDescription), 'Enter a short summary (1-2 sentences).');
  if (!EVENT_TYPES.includes(eventType)) check.custom('event_type', false, 'Event type must be webinar or training.');
  if (!DELIVERY_MODES.includes(deliveryMode)) check.custom('delivery_mode', false, 'Delivery mode must be online or offline.');
  if (!isValidTimeZone(timezone)) check.custom('timezone', false, 'Enter a valid IANA timezone, e.g. Asia/Kolkata.');

  const startAt = parseDateInput(body.start_at);
  const endAt = parseDateInput(body.end_at);
  if (!startAt) check.custom('start_at', false, 'Enter a valid start date and time.');
  if (!endAt) check.custom('end_at', false, 'Enter a valid end date and time.');
  if (startAt && endAt && endAt <= startAt) {
    check.custom('end_at', false, 'End date and time must be strictly after the start date and time.');
  }

  if (bannerPath) {
    const imgErr = imageProblem(bannerPath);
    if (imgErr) check.custom('banner_image_path', false, imgErr);
  }

  // Slug
  const requestedSlug = str(body.slug, 180);
  const slug = await ensureUniqueSlug(requestedSlug || title || (current && current.slug) || 'event', current ? current.id : null);

  // Pricing
  const isFree = body.is_free === undefined ? true : isTrue(body.is_free);
  let priceMinor = 0;
  if (!isFree) {
    if (body.price_rupees !== undefined && body.price_rupees !== '' && body.price_rupees !== null) {
      const rupees = Number(body.price_rupees);
      if (!Number.isFinite(rupees) || rupees <= 0) {
        check.custom('price_minor', false, 'Paid events require a positive price greater than zero.');
      } else {
        priceMinor = Math.round(rupees * 100);
      }
    } else {
      const minor = Number(body.price_minor);
      if (!Number.isInteger(minor) || minor <= 0) {
        check.custom('price_minor', false, 'Paid events require a positive price greater than zero.');
      } else {
        priceMinor = minor;
      }
    }
  }
  const currency = (str(body.currency, 10) || 'INR').toUpperCase();

  // Registration & CTA URLs
  const regUrl = validateUrl(body.registration_url, { allowSitePath: true });
  if (regUrl === false) check.custom('registration_url', false, 'Registration link must be a valid website page or https:// link.');
  const ctaLabel = str(body.cta_label, 50) || null;

  // Mode-specific validation & stale field cleanup
  let onlinePlatform = null;
  let meetingUrl = null;
  let meetingVisibility = 'after_registration';
  let joiningInstructions = null;
  let venueName = null;
  let venueAddress = null;
  let venueCity = null;
  let venueState = null;
  let venueMapUrl = null;
  let venueNotes = null;

  if (deliveryMode === 'online') {
    onlinePlatform = str(body.online_platform, 100) || null;
    const mUrl = validateUrl(body.meeting_url, { allowSitePath: false });
    if (mUrl === false) check.custom('meeting_url', false, 'Meeting URL must start with http:// or https://.');
    meetingUrl = mUrl;
    const vis = str(body.meeting_visibility, 30) || 'after_registration';
    if (!MEETING_VISIBILITIES.includes(vis)) {
      check.custom('meeting_visibility', false, 'Meeting visibility must be after_registration or public.');
    } else {
      meetingVisibility = vis;
    }
    joiningInstructions = str(body.joining_instructions, 1000) || null;
    if (!onlinePlatform && !meetingUrl && !joiningInstructions) {
      check.custom('online_platform', false, 'Enter an online platform (e.g. Zoom) or joining details for an online event.');
    }
  } else {
    venueName = str(body.venue_name, 160) || null;
    venueAddress = str(body.venue_address, 400) || null;
    venueCity = str(body.venue_city, 80) || null;
    venueState = str(body.venue_state, 80) || null;
    const mapUrl = validateUrl(body.venue_map_url, { allowSitePath: false });
    if (mapUrl === false) check.custom('venue_map_url', false, 'Map link must start with http:// or https://.');
    venueMapUrl = mapUrl;
    venueNotes = str(body.venue_notes, 500) || null;

    check.custom('venue_name', Boolean(venueName), 'Enter the venue name for an offline / in-person event.');
    check.custom('venue_address', Boolean(venueAddress), 'Enter the venue address for an offline / in-person event.');
    check.custom('venue_city', Boolean(venueCity), 'Enter the city for an offline / in-person event.');
  }

  // Status & permissions
  let status = str(body.status, 20) || (current ? current.status : 'draft');
  if (!EVENT_STATUSES.includes(status)) {
    check.custom('status', false, 'Status must be draft, published, cancelled, or archived.');
  }
  const becomingPublished = status === 'published' && (!current || current.status !== 'published');
  if (becomingPublished && !canPublish) {
    const err = new Error('You do not have permission to publish events.');
    err.status = 403;
    throw err;
  }

  // Hidden & Popup rules
  const isHidden = isTrue(body.is_hidden);
  const isFeatured = isTrue(body.is_featured);
  let popupEnabled = isTrue(body.popup_enabled);
  const popupPriority = Number.isFinite(Number(body.popup_priority)) ? Math.trunc(Number(body.popup_priority)) : 0;
  const popupStartAt = body.popup_start_at ? parseDateInput(body.popup_start_at) : null;
  const popupEndAt = body.popup_end_at ? parseDateInput(body.popup_end_at) : null;

  if (body.popup_start_at && !popupStartAt) check.custom('popup_start_at', false, 'Enter a valid popup start date and time.');
  if (body.popup_end_at && !popupEndAt) check.custom('popup_end_at', false, 'Enter a valid popup end date and time.');
  if (popupStartAt && popupEndAt && popupEndAt <= popupStartAt) {
    check.custom('popup_end_at', false, 'Popup end date and time must be after popup start.');
  }
  if (popupStartAt && endAt && popupStartAt >= endAt) {
    check.custom('popup_start_at', false, 'Popup promotion must start before the event ends.');
  }
  if (status === 'cancelled' || status === 'archived' || isHidden) {
    popupEnabled = false;
  }

  // Capacity
  let capacity = null;
  if (body.capacity !== undefined && body.capacity !== '' && body.capacity !== null) {
    const cap = Number(body.capacity);
    if (!Number.isInteger(cap) || cap <= 0) {
      check.custom('capacity', false, 'Capacity must be a positive whole number.');
    } else {
      capacity = cap;
    }
  }

  check.throwIfErrors();

  const payload = {
    title,
    slug,
    subtitle,
    event_type: eventType,
    delivery_mode: deliveryMode,
    short_description: shortDescription,
    description_html: descriptionHtml,
    banner_image_path: bannerPath,
    banner_image_alt: bannerAlt,
    start_at: startAt,
    end_at: endAt,
    timezone,
    is_free: isFree,
    price_minor: priceMinor,
    currency,
    speaker_name: str(body.speaker_name, 120) || null,
    speaker_role: str(body.speaker_role, 120) || null,
    registration_url: regUrl,
    cta_label: ctaLabel,
    online_platform: onlinePlatform,
    meeting_url: meetingUrl,
    meeting_visibility: meetingVisibility,
    joining_instructions: joiningInstructions,
    venue_name: venueName,
    venue_address: venueAddress,
    venue_city: venueCity,
    venue_state: venueState,
    venue_map_url: venueMapUrl,
    venue_notes: venueNotes,
    capacity,
    seats_label: str(body.seats_label, 80) || null,
    target_audience: str(body.target_audience, 200) || null,
    status,
    is_hidden: isHidden,
    is_featured: isFeatured,
    popup_enabled: popupEnabled,
    popup_priority: popupPriority,
    popup_start_at: popupStartAt,
    popup_end_at: popupEndAt,
    published_at: status === 'published' ? (current?.published_at || new Date()) : (current?.published_at || null),
    updated_by_user_id: userId || (current ? current.updated_by_user_id : null)
  };

  if (current) {
    await current.update(payload);
    return toAdminJson(current);
  }
  payload.created_by_user_id = userId || null;
  payload.is_demo = Boolean(body.is_demo);
  const created = await TrainingEvent.create(payload);
  return toAdminJson(created);
}

async function setStatus(id, nextStatus, { userId = null } = {}) {
  if (!EVENT_STATUSES.includes(nextStatus)) {
    const err = new Error('Invalid status.');
    err.status = 400;
    throw err;
  }
  const row = await TrainingEvent.findByPk(id);
  if (!row) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  const updates = { status: nextStatus, updated_by_user_id: userId || row.updated_by_user_id };
  if (nextStatus === 'published' && !row.published_at) updates.published_at = new Date();
  if (nextStatus === 'cancelled' || nextStatus === 'archived') updates.popup_enabled = false;
  await row.update(updates);
  return toAdminJson(row);
}

async function setHidden(id, isHidden, { userId = null } = {}) {
  const row = await TrainingEvent.findByPk(id);
  if (!row) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  const hidden = Boolean(isHidden);
  const updates = {
    is_hidden: hidden,
    updated_by_user_id: userId || row.updated_by_user_id
  };
  if (hidden) updates.popup_enabled = false;
  await row.update(updates);
  return toAdminJson(row);
}

async function setPopup(id, popupEnabled, { userId = null } = {}) {
  const row = await TrainingEvent.findByPk(id);
  if (!row) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  const enable = Boolean(popupEnabled);
  if (enable && (row.status === 'cancelled' || row.status === 'archived' || row.is_hidden)) {
    const err = new Error('Cannot enable popup for a hidden, cancelled, or archived event.');
    err.status = 400;
    throw err;
  }
  await row.update({ popup_enabled: enable, updated_by_user_id: userId || row.updated_by_user_id });
  return toAdminJson(row);
}

async function remove(id) {
  const row = await TrainingEvent.findByPk(id);
  if (!row) {
    const err = new Error('Event not found.');
    err.status = 404;
    throw err;
  }
  await row.destroy();
  return { id: Number(id), deleted: true };
}

module.exports = {
  EVENT_TYPES,
  DELIVERY_MODES,
  EVENT_STATUSES,
  MEETING_VISIBILITIES,
  sanitizeDescriptionHtml,
  toPublicJson,
  toAdminJson,
  isGlobalPopupEnabled,
  listPublic,
  listPopupEvents,
  getPublicBySlug,
  listAdmin,
  getAdminById,
  save,
  setStatus,
  setHidden,
  setPopup,
  remove
};
