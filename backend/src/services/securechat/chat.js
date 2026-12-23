/**
 * SPOUZY Secure Chat: chats between clients (customer accounts) and the SPOUZY team.
 *  - A client sees only their own chats. Team members see all chats (permission securechat:use).
 *  - Message text, assistant answers and pre-counselling notes are stored encrypted (see crypto.js).
 *  - Photos and videos are encrypted files outside the database; they are removed from the server as
 *    soon as the other side has saved them, after the allowed views, or after the set number of days.
 *  - Ticks: sent (saved), delivered (the other side's app received it), read (the chat was opened).
 */
const { Op, QueryTypes } = require('sequelize');
const { v4: uuidv4 } = require('uuid');
const models = require('../../models');
const { seal, open, sealFile, openFile } = require('./crypto');
const store = require('./media');
const hub = require('./hub');
const push = require('./push');
const bot = require('./bot');
const { hasPermission } = require('../../middlewares/rbac.middleware');

const { sequelize, SecureChatThread: Thread, SecureChatMessage: Message, SecureChatMedia: Media, SecureChatBlock: Block, SecureChatSettings: Settings, User } = models;

const MAX_TEXT = 2000;
const MAX_THREADS_PER_CLIENT = 30;
const MSG = id => 't:' + id;
const STATE = id => 'state:' + id;
const STATUSES = ['bot', 'waiting', 'active', 'closed'];

function fail(message, status = 400, code) {
  const e = new Error(message);
  e.status = status;
  if (code) e.code = code;
  return e;
}

function cleanText(t) {
  return String(t == null ? '' : t).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, MAX_TEXT);
}

function fullName(u) { return u ? `${u.first_name || ''} ${u.last_name || ''}`.trim() : ''; }
function firstName(u) { return u ? String(u.first_name || '').trim().split(/\s+/)[0] : ''; }

// ---------------------------------------------------------------------------
// Settings (one row, edited in Admin → Secure Chat)
// ---------------------------------------------------------------------------
let settingsCache = { at: 0, row: null };
async function settings(force) {
  if (!force && settingsCache.row && Date.now() - settingsCache.at < 30000) return settingsCache.row;
  let row = await Settings.findOne({ order: [['id', 'ASC']] });
  if (!row) row = await Settings.create({});
  settingsCache = { at: Date.now(), row };
  return row;
}

async function publicConfig() {
  const s = await settings();
  let pushKey = null;
  try { pushKey = await push.publicKey(); } catch (e) { pushKey = null; }
  return { enabled: !!s.enabled, hours_text: s.hours_text, push_key: pushKey, max_upload_mb: 5 };
}

async function adminSettings() {
  const s = await settings(true);
  return { enabled: !!s.enabled, team_domains: s.team_domains, alert_minutes: s.alert_minutes, media_days: s.media_days, hours_text: s.hours_text, alert_email: s.alert_email || '' };
}

async function saveAdminSettings(body, actor) {
  const s = await settings(true);
  const domains = String(body.team_domains !== undefined ? body.team_domains : s.team_domains).toLowerCase()
    .split(/[\s,;]+/).map(d => d.replace(/^@/, '').trim()).filter(d => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d));
  if (!domains.length) throw fail('Add at least one company email domain, for example spouzy.com.');
  const alertMinutes = body.alert_minutes !== undefined ? parseInt(body.alert_minutes, 10) : s.alert_minutes;
  if (!(alertMinutes >= 0 && alertMinutes <= 240)) throw fail('Email alert time must be between 0 (off) and 240 minutes.');
  const mediaDays = body.media_days !== undefined ? parseInt(body.media_days, 10) : s.media_days;
  if (!(mediaDays >= 1 && mediaDays <= 30)) throw fail('Photos and videos can be kept for 1 to 30 days.');
  const alertEmail = String(body.alert_email !== undefined ? body.alert_email : (s.alert_email || '')).trim();
  if (alertEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(alertEmail)) throw fail('The alert email address is not valid.');
  const hours = String(body.hours_text !== undefined ? body.hours_text : s.hours_text).trim().slice(0, 150);
  await s.update({
    enabled: body.enabled !== undefined ? !!body.enabled : s.enabled,
    team_domains: Array.from(new Set(domains)).join(', ').slice(0, 255),
    alert_minutes: alertMinutes,
    media_days: mediaDays,
    alert_email: alertEmail || null,
    hours_text: hours || 'Monday to Saturday, 9 AM to 8 PM (IST)',
    updated_by: actor ? actor.id : null
  });
  settingsCache = { at: 0, row: null };
  return adminSettings();
}

async function ensureEnabled() {
  const s = await settings();
  if (!s.enabled) throw fail('SPOUZY Secure Chat is paused at the moment. Please call us on +91 85919 45055.', 503, 'CHAT_OFF');
}

// ---------------------------------------------------------------------------
// Saving messages
// ---------------------------------------------------------------------------
async function touch(thread, fields = {}) {
  thread.set(fields);
  thread.version = (thread.version || 1) + 1;
  await thread.save();
  hub.changed(thread.id, thread.user_id);
  return thread;
}

async function addMessage(thread, senderType, senderId, kind, body, mediaUuid) {
  const row = await Message.create({
    thread_id: thread.id,
    sender_type: senderType,
    sender_id: senderId || null,
    kind,
    body_enc: seal(body, MSG(thread.id)),
    media_uuid: mediaUuid || null
  });
  const fields = { last_message_at: new Date(), last_message_id: row.id, last_sender: senderType };
  if (senderType === 'user') {
    fields.last_user_message_id = row.id;
    fields.user_delivered_id = row.id;
    fields.user_read_id = row.id;
  } else {
    fields.last_team_message_id = row.id;
  }
  thread.set(fields);
  return row;
}

function presentMedia(m, viewerSide, names) {
  if (!m) return null;
  const mine = m.uploader_type === (viewerSide === 'team' ? 'staff' : 'user');
  const out = {
    uuid: m.uuid,
    kind: m.kind,
    mime: m.mime,
    size: m.size,
    view_limit: m.view_limit,
    views_left: m.view_limit ? Math.max(0, m.view_limit - m.view_count) : null,
    status: m.status,
    mine,
    expires_at: m.expires_at
  };
  if (viewerSide === 'team' && m.delivered_to && names) out.saved_by = names.get(m.delivered_to) || 'a team member';
  return out;
}

function presentMessage(row, mediaMap, viewerSide, names) {
  const b = open(row.body_enc, MSG(row.thread_id), {}) || {};
  const out = { id: row.id, at: row.created_at || row.createdAt, from: row.sender_type, kind: row.kind };
  ['text', 'options', 'links', 'plans', 'lines', 'caption'].forEach(k => { if (b[k] !== undefined && b[k] !== null && b[k] !== '') out[k] = b[k]; });
  if (row.sender_type === 'staff') out.by = b.by || 'SPOUZY team';
  if (row.media_uuid) out.media = presentMedia(mediaMap.get(row.media_uuid), viewerSide, names) || { uuid: row.media_uuid, status: 'deleted' };
  return out;
}

async function mediaFor(rows) {
  const uuids = rows.map(r => r.media_uuid).filter(Boolean);
  const map = new Map();
  if (uuids.length) (await Media.findAll({ where: { uuid: uuids } })).forEach(m => map.set(m.uuid, m));
  return map;
}

async function staffNames(ids) {
  const list = Array.from(new Set(ids.filter(Boolean)));
  const map = new Map();
  if (list.length) (await User.findAll({ where: { id: list }, attributes: ['id', 'first_name', 'last_name'] })).forEach(u => map.set(u.id, fullName(u)));
  return map;
}

async function mediaStates(threadId, viewerSide) {
  const rows = await Media.findAll({ where: { thread_id: threadId }, attributes: ['uuid', 'status', 'view_limit', 'view_count', 'uploader_type', 'delivered_to'] });
  const names = viewerSide === 'team' ? await staffNames(rows.map(r => r.delivered_to)) : null;
  return rows.map(m => ({ uuid: m.uuid, status: m.status, views_left: m.view_limit ? Math.max(0, m.view_limit - m.view_count) : null, saved_by: names && m.delivered_to ? names.get(m.delivered_to) || null : undefined }));
}

async function saveBotReplies(thread, replies) {
  const rows = [];
  for (const r of replies.filter(Boolean)) rows.push(await addMessage(thread, 'bot', null, r.kind || 'text', r.body));
  return rows;
}

async function lastPreviews(threads) {
  const ids = threads.map(t => t.last_message_id).filter(Boolean);
  const map = new Map();
  if (!ids.length) return map;
  const rows = await Message.findAll({ where: { id: ids } });
  const media = await mediaFor(rows);
  rows.forEach(r => {
    const b = open(r.body_enc, MSG(r.thread_id), {}) || {};
    let text = b.text || (b.lines ? 'Pre-counselling notes' : '');
    if (r.media_uuid) {
      const m = media.get(r.media_uuid);
      text = (m && m.kind === 'video' ? 'Video' : 'Photo') + (b.caption ? ': ' + b.caption : '');
    }
    map.set(r.id, { from: r.sender_type, text: String(text).replace(/\s+/g, ' ').slice(0, 90) });
  });
  return map;
}

async function unreadCounts(threadIds, side) {
  const map = new Map();
  if (!threadIds.length) return map;
  const sql = side === 'team'
    ? "SELECT m.thread_id AS tid, COUNT(*) AS c FROM secure_chat_messages m JOIN secure_chat_threads t ON t.id = m.thread_id WHERE m.thread_id IN (:ids) AND m.sender_type = 'user' AND m.id > t.team_read_id GROUP BY m.thread_id"
    : "SELECT m.thread_id AS tid, COUNT(*) AS c FROM secure_chat_messages m JOIN secure_chat_threads t ON t.id = m.thread_id WHERE m.thread_id IN (:ids) AND m.sender_type <> 'user' AND m.id > t.user_read_id GROUP BY m.thread_id";
  const rows = await sequelize.query(sql, { replacements: { ids: threadIds }, type: QueryTypes.SELECT });
  rows.forEach(r => map.set(Number(r.tid), Number(r.c)));
  return map;
}

async function blockedSet(userIds) {
  const set = new Set();
  if (userIds.length) (await Block.findAll({ where: { user_id: userIds }, attributes: ['user_id'] })).forEach(b => set.add(b.user_id));
  return set;
}

const lastPush = new Map();
function throttled(key, ms) {
  const now = Date.now();
  if (lastPush.get(key) > now - ms) return true;
  lastPush.set(key, now);
  if (lastPush.size > 5000) lastPush.clear();
  return false;
}

async function teamRecipients(thread) {
  const subs = await models.SecureChatPushSubscription.findAll({ where: { app: 'team' }, attributes: ['user_id'] });
  const ids = Array.from(new Set(subs.map(s => s.user_id)));
  if (!ids.length) return [];
  const users = await User.findAll({ where: { id: ids, is_active: true }, include: [{ model: models.Role, as: 'role' }] });
  let allowed = users.filter(u => hasPermission(u, 'securechat:use')).map(u => u.id);
  if (thread.assigned_user_id && !thread.urgent && allowed.includes(thread.assigned_user_id)) allowed = [thread.assigned_user_id];
  return allowed;
}

// Notifications replace each other per chat (same tag), and at most one is sent every few seconds
function notifyTeam(thread) {
  (async () => {
    const ids = await teamRecipients(thread);
    if (!ids.length || throttled('team:' + thread.id, 8000)) return;
    await push.notify(ids, 'team', {
      title: 'SPOUZY Secure Chat Team',
      body: thread.urgent ? 'Urgent: a client needs support' : (thread.status === 'waiting' ? 'A client is waiting for a counsellor' : 'New message'),
      url: '/team-chat',
      tag: 'chat-' + thread.id
    });
  })().catch(() => {});
}

function notifyUser(thread) {
  (async () => {
    const has = await models.SecureChatPushSubscription.count({ where: { user_id: thread.user_id, app: 'user' } });
    if (!has || throttled('user:' + thread.id, 8000)) return;
    await push.notify([thread.user_id], 'user', { title: 'SPOUZY Secure Chat', body: 'New message from your SPOUZY counsellor', url: '/secure-chat', tag: 'chat-' + thread.id });
  })().catch(() => {});
}

// ---------------------------------------------------------------------------
// Client side
// ---------------------------------------------------------------------------
async function isBlocked(userId) {
  return !!(await Block.findOne({ where: { user_id: userId } }));
}

function presentThreadForUser(t, previews, unread) {
  return {
    id: t.id,
    status: t.status,
    service: t.service_slug,
    service_label: serviceLabel(t.service_slug),
    created_at: t.created_at || t.createdAt,
    last_at: t.last_message_at,
    last: previews ? previews.get(t.last_message_id) || null : null,
    unread: unread ? unread.get(t.id) || 0 : 0,
    team_delivered_id: t.team_delivered_id,
    team_read_id: t.team_read_id,
    last_user_message_id: t.last_user_message_id,
    ending_at: endingAt(t)
  };
}

/** A counsellor pressed "End chat": the chat closes by itself at this time */
function endingAt(t) {
  return t.status === 'active' && t.closed_at ? t.closed_at : null;
}

function serviceLabel(id) {
  const s = bot.SERVICES.find(x => x.id === id);
  return s ? s.label : null;
}

async function clientHome(user) {
  const threads = await Thread.findAll({ where: { user_id: user.id }, order: [['last_message_at', 'DESC'], ['id', 'DESC']], limit: 50 });
  // the client's app has now received everything the team sent
  for (const t of threads) {
    if (t.last_team_message_id > t.user_delivered_id) await touch(t, { user_delivered_id: t.last_team_message_id });
  }
  const [previews, unread] = await Promise.all([lastPreviews(threads), unreadCounts(threads.map(t => t.id), 'user')]);
  const cfg = await publicConfig();
  return {
    threads: threads.map(t => presentThreadForUser(t, previews, unread)),
    blocked: await isBlocked(user.id),
    config: cfg,
    me: { id: user.id, name: fullName(user), first_name: user.first_name, email: user.email, phone: user.phone }
  };
}

async function clientThread(user, id) {
  const t = await Thread.findOne({ where: { id: parseInt(id, 10) || 0, user_id: user.id } });
  if (!t) throw fail('This chat was not found. It may have been removed.', 404);
  return t;
}

async function newClientThread(user) {
  await ensureEnabled();
  if (await isBlocked(user.id)) throw fail('Secure Chat is not available on this account. Please call us on +91 85919 45055.', 403, 'BLOCKED');
  const count = await Thread.count({ where: { user_id: user.id } });
  if (count >= MAX_THREADS_PER_CLIENT) throw fail('You have many chats already. Please continue in one of your earlier chats.', 429);
  const recent = await Thread.count({ where: { user_id: user.id, created_at: { [Op.gte]: new Date(Date.now() - 3600 * 1000) } } });
  if (recent >= 5) throw fail('Please continue in your current chat. You can start another new chat a little later.', 429);
  const s = await settings();
  const thread = await Thread.create({ user_id: user.id, status: 'bot', last_message_at: new Date() });
  const first = await bot.start(user, s.hours_text);
  const rows = await saveBotReplies(thread, first.replies);
  thread.state_enc = seal(first.state, STATE(thread.id));
  await touch(thread);
  return { thread: presentThreadForUser(thread), messages: rows.map(r => presentMessage(r, new Map(), 'user')) };
}

async function clientMessages(user, id, { after = 0, read = false } = {}) {
  const t = await clientThread(user, id);
  const afterId = parseInt(after, 10) || 0;
  let rows;
  if (afterId > 0) {
    rows = await Message.findAll({ where: { thread_id: t.id, id: { [Op.gt]: afterId } }, order: [['id', 'ASC']], limit: 300 });
  } else {
    rows = (await Message.findAll({ where: { thread_id: t.id }, order: [['id', 'DESC']], limit: 200 })).reverse();
  }
  const fields = {};
  if (t.last_team_message_id > t.user_delivered_id) fields.user_delivered_id = t.last_team_message_id;
  if (read && t.last_team_message_id > t.user_read_id) fields.user_read_id = t.last_team_message_id;
  if (Object.keys(fields).length) await touch(t, fields);
  const media = await mediaFor(rows);
  return {
    thread: presentThreadForUser(t),
    blocked: await isBlocked(user.id),
    typing: hub.typingFor(t.id, 'user'),
    messages: rows.map(r => presentMessage(r, media, 'user')),
    media_state: await mediaStates(t.id, 'user')
  };
}

async function clientSend(user, id, body = {}) {
  await ensureEnabled();
  if (await isBlocked(user.id)) throw fail('Secure Chat is not available on this account. Please call us on +91 85919 45055.', 403, 'BLOCKED');
  const t = await clientThread(user, id);
  const text = cleanText(body.text);
  const optionId = body.option_id && /^[a-z_]+(:[^\n]{0,80})?$/.test(String(body.option_id)) ? String(body.option_id) : null;
  if (!text) throw fail('Please type a message.');
  hub.clearTyping(t.id, 'user');

  const created = [];
  const before = t.status;
  created.push(await addMessage(t, 'user', user.id, 'text', optionId ? { text, option: optionId } : { text }));
  if (t.status === 'closed') {
    // the counsellor ended the chat: the care assistant looks after the client again
    t.status = 'bot';
    t.closed_at = null;
    t.waiting_since = null;
  }
  const s = await settings();
  const saved = t.status === 'active' ? open(t.state_enc, STATE(t.id), null) : null;
  const covering = !!(saved && saved.cover); // the counsellor has been silent for a while
  if (t.status === 'bot' || t.status === 'waiting' || covering) {
    // until a counsellor joins, the care assistant answers everything (the team sees the whole conversation)
    const waiting = t.status === 'waiting' || covering;
    const state = saved || open(t.state_enc, STATE(t.id), null);
    const position = t.status === 'waiting' ? await queuePosition(t) : 0;
    const r = await bot.handle(state, user, { text, optionId, waiting, position, covering }, s.hours_text);
    created.push(...await saveBotReplies(t, r.replies));
    t.state_enc = seal(r.state, STATE(t.id));
    if (r.service_slug && bot.SERVICES.find(x => x.id === (r.state.a || {}).service)) t.service_slug = r.state.a.service;
    if (r.urgent) t.urgent = true;
    if (r.handoff && t.status === 'bot') { t.status = 'waiting'; t.waiting_since = new Date(); }
  } else if (bot.isCrisis(text)) {
    // the counsellor is in charge, but safety numbers are shown straight away
    if (!t.urgent) created.push(...await saveBotReplies(t, [(await bot.handle({ step: 'open', a: {} }, user, { text }, s.hours_text)).replies[0]]));
    t.urgent = true;
  }
  if (t.status === 'waiting' && !t.waiting_since) t.waiting_since = new Date();
  await touch(t);
  // the team is told when a client starts waiting, writes in their own words while waiting, or writes to their counsellor
  if (t.status === 'active' || (t.status === 'waiting' && (before !== 'waiting' || !optionId || t.urgent))) notifyTeam(t);
  return { thread: presentThreadForUser(t), messages: created.map(r => presentMessage(r, new Map(), 'user')) };
}

/** Place in the queue of clients waiting for a counsellor (1 = next) */
async function queuePosition(t) {
  if (!t.waiting_since) return 1;
  return Thread.count({ where: { status: 'waiting', waiting_since: { [Op.lte]: t.waiting_since } } });
}

async function clientTyping(user, id) {
  const t = await clientThread(user, id);
  hub.setTyping(t.id, 'user');
  return { ok: true };
}

/** "Talk to a counsellor" button outside the assistant's questions */
async function clientRequestCounsellor(user, id) {
  const t = await clientThread(user, id);
  if (t.status === 'waiting' || t.status === 'active') return { thread: presentThreadForUser(t), messages: [] };
  return clientSend(user, id, { text: 'Talk to a counsellor', option_id: 'human' });
}

// ---------------------------------------------------------------------------
// Team side
// ---------------------------------------------------------------------------
async function teamThreadRow(id) {
  const t = await Thread.findByPk(parseInt(id, 10) || 0);
  if (!t) throw fail('This chat was not found. It may have been deleted.', 404);
  return t;
}

function likeValue(q) { return '%' + String(q).replace(/[\\%_]/g, m => '\\' + m) + '%'; }

async function searchThreadIds(q, baseWhere) {
  const ids = new Set();
  const term = String(q || '').trim().slice(0, 100);
  if (!term) return null;
  const digits = term.replace(/\D/g, '');
  const or = [
    { first_name: { [Op.like]: likeValue(term) } },
    { last_name: { [Op.like]: likeValue(term) } },
    { email: { [Op.like]: likeValue(term) } }
  ];
  if (digits.length >= 4) or.push({ phone: { [Op.like]: likeValue(digits.slice(-10)) } });
  const parts = term.split(/\s+/);
  if (parts.length === 2) or.push({ [Op.and]: [{ first_name: { [Op.like]: likeValue(parts[0]) } }, { last_name: { [Op.like]: likeValue(parts[1]) } }] });
  const users = await User.findAll({ where: { [Op.or]: or }, attributes: ['id'], limit: 500 });
  if (users.length) (await Thread.findAll({ where: { ...baseWhere, user_id: users.map(u => u.id) }, attributes: ['id'] })).forEach(t => ids.add(t.id));
  if (/^#?\d+$/.test(term)) ids.add(parseInt(term.replace('#', ''), 10));

  // message text: messages are encrypted, so recent messages of the matching chats are opened and searched here
  const candidates = await Thread.findAll({ where: baseWhere, attributes: ['id'], order: [['last_message_at', 'DESC']], limit: 400 });
  if (candidates.length) {
    const rows = await Message.findAll({
      where: { thread_id: candidates.map(c => c.id), sender_type: { [Op.in]: ['user', 'staff'] } },
      attributes: ['id', 'thread_id', 'body_enc'],
      order: [['id', 'DESC']],
      limit: 5000
    });
    const needle = term.toLowerCase();
    rows.forEach(r => {
      if (ids.has(r.thread_id)) return;
      const b = open(r.body_enc, MSG(r.thread_id), {}) || {};
      if (String(b.text || b.caption || '').toLowerCase().includes(needle)) ids.add(r.thread_id);
    });
  }
  return Array.from(ids);
}

async function teamInbox(staff, f = {}) {
  const where = {};
  const status = String(f.status || 'all');
  if (STATUSES.includes(status)) where.status = status;
  else if (status === 'open') where.status = { [Op.ne]: 'closed' };
  if (f.mine === '1' || f.mine === true) where.assigned_user_id = staff.id;
  if (f.unassigned === '1') { where.assigned_user_id = null; where.status = where.status || { [Op.in]: ['waiting', 'active'] }; }
  if (f.urgent === '1') where.urgent = true;
  if (f.unread === '1') where.last_user_message_id = { [Op.gt]: sequelize.col('team_read_id') };
  if (f.service && bot.SERVICES.find(s => s.id === f.service)) where.service_slug = f.service;
  const range = {};
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.from || ''))) range[Op.gte] = new Date(f.from + 'T00:00:00+05:30');
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.to || ''))) range[Op.lte] = new Date(f.to + 'T23:59:59.999+05:30');
  if (Object.getOwnPropertySymbols(range).length) where.last_message_at = range;
  if (f.blocked === '1') {
    const blocked = await Block.findAll({ attributes: ['user_id'] });
    where.user_id = blocked.map(b => b.user_id);
  }
  if (f.q) {
    const ids = await searchThreadIds(f.q, { ...where });
    where.id = ids && ids.length ? ids : [0];
  }
  const limit = Math.min(100, Math.max(10, parseInt(f.limit, 10) || 40));
  const offset = Math.max(0, parseInt(f.offset, 10) || 0);
  const { rows, count } = await Thread.findAndCountAll({
    where,
    include: [{ model: User, as: 'customer', attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] }],
    order: [['last_message_at', 'DESC'], ['id', 'DESC']],
    limit,
    offset
  });
  // the team's app has now received the client's messages
  for (const t of rows) {
    if (t.last_user_message_id > t.team_delivered_id) await touch(t, { team_delivered_id: t.last_user_message_id });
  }
  const [previews, unread, blocked, names, paid] = await Promise.all([
    lastPreviews(rows),
    unreadCounts(rows.map(t => t.id), 'team'),
    blockedSet(rows.map(t => t.user_id)),
    staffNames(rows.map(t => t.assigned_user_id)),
    paidClients(Array.from(new Set(rows.map(t => t.user_id))))
  ]);
  const typingIds = new Set(hub.typingThreads('team'));
  const [waiting, urgent] = await Promise.all([
    Thread.count({ where: { status: 'waiting' } }),
    Thread.count({ where: { urgent: true, status: { [Op.ne]: 'closed' } } })
  ]);
  return {
    total: count,
    offset,
    counts: { waiting, urgent },
    threads: rows.map(t => ({
      id: t.id,
      status: t.status,
      service: t.service_slug,
      service_label: serviceLabel(t.service_slug),
      urgent: !!t.urgent,
      assigned: t.assigned_user_id ? { id: t.assigned_user_id, name: names.get(t.assigned_user_id) || 'Team member', me: t.assigned_user_id === staff.id } : null,
      customer: t.customer ? { id: t.customer.id, name: fullName(t.customer), phone: t.customer.phone || '', email: t.customer.email } : { id: t.user_id, name: 'Client', phone: '', email: '' },
      last_at: t.last_message_at,
      last: previews.get(t.last_message_id) || null,
      unread: unread.get(t.id) || 0,
      blocked: blocked.has(t.user_id),
      paid_client: paid.has(t.user_id),
      typing: typingIds.has(t.id),
      waiting_since: t.waiting_since,
      ending_at: endingAt(t)
    }))
  };
}

const viewLogged = new Map();
async function logView(staff, thread, req) {
  const key = staff.id + ':' + thread.id;
  if (viewLogged.get(key) > Date.now() - 30 * 60 * 1000) return;
  viewLogged.set(key, Date.now());
  if (viewLogged.size > 5000) viewLogged.clear();
  await audit(staff, 'SECURECHAT_VIEW', thread.id, req, null);
}

async function audit(staff, action, entityId, req, values) {
  try {
    await require('../audit.service').log({ userId: staff ? staff.id : null, action, entityType: 'SecureChatThread', entityId: entityId != null ? String(entityId) : null, newValues: values || null, req });
  } catch (e) { /* audit must not break the chat */ }
}

/** Short account summary for the team: bookings, what is paid and what is waiting for payment */
async function accountSnapshot(userId) {
  try {
    const ctx = await bot.context({ id: userId });
    const paidAppts = ctx.appointments.filter(a => a.pay === 'paid');
    const paidTotal = ctx.paidOrders.reduce((n, o) => n + (o.total || 0), 0) + paidAppts.reduce((n, a) => n + (a.amount || 0), 0);
    const next = ctx.upcoming[0];
    return {
      bookings: ctx.appointments.length,
      upcoming: ctx.upcoming.length,
      paid_orders: ctx.paidOrders.length,
      paid_bookings: paidAppts.length,
      paid_total_inr: paidTotal,
      pending_payments: ctx.pendingOrders.length + ctx.pendingAppts.length,
      paid_client: paidTotal > 0 || ctx.paidOrders.length > 0 || paidAppts.length > 0,
      next: next ? { service: next.service, date: next.date, time: next.time, status: next.status, payment: next.pay, reference: next.ref } : null
    };
  } catch (e) {
    return null;
  }
}

async function paidClients(userIds) {
  const set = new Set();
  if (!userIds.length) return set;
  const [orders, appts] = await Promise.all([
    models.PackageOrder.findAll({ where: { user_id: userIds, payment_status: 'paid' }, attributes: ['user_id'] }),
    models.Appointment.findAll({ where: { user_id: userIds, payment_status: 'paid' }, attributes: ['user_id'] })
  ]);
  orders.concat(appts).forEach(r => set.add(r.user_id));
  return set;
}

async function teamMessages(staff, id, { after = 0, read = false } = {}, req) {
  const t = await teamThreadRow(id);
  const afterId = parseInt(after, 10) || 0;
  let rows;
  if (afterId > 0) rows = await Message.findAll({ where: { thread_id: t.id, id: { [Op.gt]: afterId } }, order: [['id', 'ASC']], limit: 300 });
  else rows = (await Message.findAll({ where: { thread_id: t.id }, order: [['id', 'DESC']], limit: 300 })).reverse();
  const fields = {};
  if (t.last_user_message_id > t.team_delivered_id) fields.team_delivered_id = t.last_user_message_id;
  if (read && t.last_user_message_id > t.team_read_id) fields.team_read_id = t.last_user_message_id;
  if (Object.keys(fields).length) await touch(t, fields);
  if (!afterId) await logView(staff, t, req);
  const media = await mediaFor(rows);
  const names = await staffNames([t.assigned_user_id, ...Array.from(media.values()).map(m => m.delivered_to)]);
  const customer = await User.findByPk(t.user_id, { attributes: ['id', 'first_name', 'last_name', 'email', 'phone'] });
  const state = afterId ? null : open(t.state_enc, STATE(t.id), null);
  return {
    thread: {
      id: t.id,
      status: t.status,
      service: t.service_slug,
      service_label: serviceLabel(t.service_slug),
      urgent: !!t.urgent,
      assigned: t.assigned_user_id ? { id: t.assigned_user_id, name: names.get(t.assigned_user_id) || 'Team member', me: t.assigned_user_id === staff.id } : null,
      user_delivered_id: t.user_delivered_id,
      user_read_id: t.user_read_id,
      last_team_message_id: t.last_team_message_id,
      created_at: t.created_at || t.createdAt,
      waiting_since: t.waiting_since,
      ending_at: endingAt(t)
    },
    customer: customer ? { id: customer.id, name: fullName(customer), phone: customer.phone || '', email: customer.email } : null,
    blocked: await isBlocked(t.user_id),
    intake: state ? bot.intake(state) : undefined,
    account: afterId ? undefined : await accountSnapshot(t.user_id),
    typing: hub.typingFor(t.id, 'team'),
    messages: rows.map(r => presentMessage(r, media, 'team', names)),
    media_state: await mediaStates(t.id, 'team')
  };
}

/** A counsellor takes the chat: from now on the counsellor chats and the care assistant stays quiet */
async function joinChat(t, staff) {
  const name = firstName(staff) || 'Your counsellor';
  const changed = t.status !== 'active' || t.assigned_user_id !== staff.id;
  if (t.status !== 'active') {
    t.status = 'active';
    t.closed_at = null;
    t.waiting_since = null;
  }
  if (!changed) return null;
  t.assigned_user_id = staff.id;
  return addMessage(t, 'system', staff.id, 'system', { text: `${name} (SPOUZY counsellor) has joined the chat.` });
}

async function teamSend(staff, id, body = {}) {
  const t = await teamThreadRow(id);
  const text = cleanText(body.text);
  if (!text) throw fail('Please type a message.');
  hub.clearTyping(t.id, 'team');
  if (t.status !== 'active' || !t.assigned_user_id) await joinChat(t, staff);
  const state = open(t.state_enc, STATE(t.id), null);
  if (state && state.cover) { state.cover = false; t.state_enc = seal(state, STATE(t.id)); } // the counsellor is back
  const row = await addMessage(t, 'staff', staff.id, 'text', { text, by: firstName(staff) || 'SPOUZY team' });
  t.waiting_since = null;
  t.team_read_id = Math.max(t.team_read_id, t.last_user_message_id);
  await touch(t);
  notifyUser(t);
  return { message: presentMessage(row, new Map(), 'team') };
}

async function teamTyping(staff, id) {
  const t = await teamThreadRow(id);
  hub.setTyping(t.id, 'team', firstName(staff));
  return { ok: true };
}

const COVER_AFTER_MS = 10 * 60 * 1000; // no counsellor reply for this long: the assistant helps meanwhile

async function teamUpdate(staff, id, body = {}, req) {
  const t = await teamThreadRow(id);
  const changes = {};
  let endNow = false;
  if (body.assign === 'me') {
    await joinChat(t, staff);
    changes.assigned_user_id = staff.id;
    changes.status = 'active';
  } else if (body.assign === 'none') changes.assigned_user_id = null;
  if (body.status === 'closed' && t.status !== 'closed') {
    endNow = true; // the chat closes at once and the care assistant takes over
  }
  if (body.status === 'active') {
    if (t.status === 'closed') {
      await joinChat(t, staff);
      changes.status = 'active';
      changes.assigned_user_id = staff.id;
    }
  }
  if (body.urgent === false) changes.urgent = false;
  if (!Object.keys(changes).length && !endNow) throw fail('Nothing to change.');
  await touch(t, changes);
  await audit(staff, 'SECURECHAT_UPDATE', t.id, req, endNow ? { ...changes, status: 'closed' } : changes);
  if (endNow) await finishEnd(t.id, new Date(), { force: true, by: staff });
  notifyUser(t);
  return { ok: true, ending_at: null };
}

/** Close a chat, and let the care assistant look after the client again */
async function finishEnd(id, now = new Date(), { force = false, by = null } = {}) {
  const t = await Thread.findByPk(id);
  if (!t) return false;
  if (!force && !(t.status === 'active' && t.closed_at && new Date(t.closed_at) <= now)) return false;
  const counsellor = by || (t.assigned_user_id ? await User.findByPk(t.assigned_user_id, { attributes: ['id', 'first_name'] }) : null);
  const cName = firstName(counsellor);
  const client = await User.findByPk(t.user_id, { attributes: ['id', 'first_name'] });
  const wasActive = t.status === 'active';
  await addMessage(t, 'system', counsellor ? counsellor.id : null, 'system', { text: wasActive ? `${cName || 'Your counsellor'} ended the chat.` : 'The SPOUZY team closed this request.' });
  const hi = firstName(client) ? ', ' + firstName(client) : '';
  await addMessage(t, 'bot', null, 'options', {
    text: wasActive
      ? `Thank you for talking with ${cName || 'us'}${hi}. I hope it helped, even a little. How else may I help you? Choose below, or just type your question.`
      : `Thank you for your patience${hi}. I am right here to help you with anything: a question, a booking, or help with a payment. And whenever you wish, I can connect you with a counsellor again.`,
    options: [{ id: 'go', label: 'I would like guidance' }, { id: 'book', label: 'Book an appointment' }, { id: 'support', label: 'Help with my booking, payment or bill' }, { id: 'ask', label: 'I have a question' }, { id: 'human', label: 'Talk to a counsellor again' }]
  });
  const state = open(t.state_enc, STATE(t.id), null) || { a: {} };
  state.step = 'menu';
  state.cover = false;
  state.book = null;
  state.wait = null;
  state.lastOpts = null;
  t.state_enc = seal(state, STATE(t.id));
  t.status = 'closed';
  t.closed_at = now;
  t.waiting_since = null;
  await touch(t);
  return true;
}

async function deleteThreadRows(ids) {
  if (!ids.length) return 0;
  const media = await Media.findAll({ where: { thread_id: ids }, attributes: ['uuid'] });
  media.forEach(m => store.remove(m.uuid));
  await Media.destroy({ where: { thread_id: ids } });
  await Message.destroy({ where: { thread_id: ids } });
  const threads = await Thread.findAll({ where: { id: ids }, attributes: ['id', 'user_id'] });
  const n = await Thread.destroy({ where: { id: ids } });
  threads.forEach(t => hub.changed(t.id, t.user_id));
  return n;
}

/**
 * Delete chats: one, several (ids) or every chat matching the current filter (all=true, confirm "DELETE").
 * Messages, photos and videos are removed for good.
 */
async function teamDelete(staff, body = {}, req) {
  let ids = [];
  if (body.all) {
    if (String(body.confirm || '').trim().toUpperCase() !== 'DELETE') throw fail('Type DELETE to confirm deleting all these chats.');
    const filters = { ...(body.filters || {}), limit: 100, offset: 0 };
    for (let guard = 0; guard < 200; guard++) {
      const page = await teamInbox(staff, filters);
      const pageIds = page.threads.map(t => t.id);
      if (!pageIds.length) break;
      await deleteThreadRows(pageIds);
      ids.push(...pageIds);
    }
  } else {
    ids = (Array.isArray(body.ids) ? body.ids : [body.id]).map(x => parseInt(x, 10)).filter(x => x > 0).slice(0, 500);
    if (!ids.length) throw fail('Choose the chats to delete.');
    await deleteThreadRows(ids);
  }
  await audit(staff, 'SECURECHAT_DELETE', ids.length === 1 ? ids[0] : null, req, { deleted: ids.length, ids: ids.slice(0, 200), all: !!body.all });
  return { deleted: ids.length };
}

async function block(staff, userId, reason, req) {
  const u = await User.findByPk(parseInt(userId, 10) || 0, { include: [{ model: models.Role, as: 'role' }] });
  if (!u || !u.role || u.role.slug !== 'customer') throw fail('Client not found.', 404);
  const [row, created] = await Block.findOrCreate({ where: { user_id: u.id }, defaults: { user_id: u.id, blocked_by: staff.id, reason: String(reason || '').slice(0, 255) || null } });
  if (!created) await row.update({ reason: String(reason || '').slice(0, 255) || row.reason });
  const threads = await Thread.findAll({ where: { user_id: u.id } });
  for (const t of threads) await touch(t);
  await audit(staff, 'SECURECHAT_BLOCK', null, req, { user_id: u.id });
  return { blocked: true };
}

async function unblock(staff, userId, req) {
  const id = parseInt(userId, 10) || 0;
  await Block.destroy({ where: { user_id: id } });
  const threads = await Thread.findAll({ where: { user_id: id } });
  for (const t of threads) await touch(t);
  await audit(staff, 'SECURECHAT_UNBLOCK', null, req, { user_id: id });
  return { blocked: false };
}

/** Client details for the profile panel (name, number, account, bookings, orders, chats) */
async function customerProfile(staff, userId) {
  const u = await User.findByPk(parseInt(userId, 10) || 0, { include: [{ model: models.Role, as: 'role' }] });
  if (!u || !u.role || u.role.slug !== 'customer') throw fail('Client not found.', 404);
  const [appointments, orders, threads, blockRow] = await Promise.all([
    models.Appointment.findAll({ where: { user_id: u.id }, include: [{ model: models.Service, as: 'service', attributes: ['name'] }], order: [['appointment_date', 'DESC'], ['start_time', 'DESC']], limit: 10 }),
    models.PackageOrder.findAll({ where: { user_id: u.id }, order: [['id', 'DESC']], limit: 10 }),
    Thread.findAll({ where: { user_id: u.id }, order: [['last_message_at', 'DESC']], limit: 30 }),
    Block.findOne({ where: { user_id: u.id } })
  ]);
  return {
    id: u.id,
    name: fullName(u),
    first_name: u.first_name,
    last_name: u.last_name,
    email: u.email,
    phone: u.phone || '',
    joined_at: u.created_at || u.createdAt,
    last_login_at: u.last_login_at,
    blocked: !!blockRow,
    block_reason: blockRow ? blockRow.reason : null,
    account: await accountSnapshot(u.id),
    appointments: appointments.map(a => ({
      reference: a.reference_no, date: a.appointment_date, time: a.start_time, status: bot.APPT_LABEL[a.status] || a.status,
      service: a.service ? a.service.name : null, type: a.booking_type, mode: a.clinic_location || a.consultation_mode || null,
      payment: a.booking_type === 'free' ? 'free' : (bot.PAY_LABEL[a.payment_status] || a.payment_status || ''),
      amount_inr: Math.round((a.amount_minor_units || 0) / 100)
    })),
    orders: orders.map(o => {
      let items = o.items;
      if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { items = []; } }
      return { order_no: o.order_no, status: bot.ORDER_LABEL[o.status] || o.status, payment_status: o.payment_status, payment: bot.PAY_LABEL[o.payment_status] || o.payment_status, total_inr: Math.round((o.total_minor || 0) / 100), items: (items || []).map(i => i.name).filter(Boolean), at: o.created_at || o.createdAt };
    }),
    chats: threads.map(t => ({ id: t.id, status: t.status, service_label: serviceLabel(t.service_slug), created_at: t.created_at || t.createdAt, last_at: t.last_message_at }))
  };
}

// ---------------------------------------------------------------------------
// Photos and videos
// ---------------------------------------------------------------------------
async function upload(side, actor, threadId, file, body = {}) {
  await ensureEnabled();
  let t;
  if (side === 'user') {
    if (await isBlocked(actor.id)) throw fail('Secure Chat is not available on this account.', 403, 'BLOCKED');
    t = await clientThread(actor, threadId);
  } else {
    t = await teamThreadRow(threadId);
  }
  if (!file || !file.buffer) throw fail('Please choose a photo or a video.');
  hub.clearTyping(t.id, side === 'user' ? 'user' : 'team');
  const prepared = store.prepare(file.buffer);
  const limit = [0, 1, 2].includes(parseInt(body.view_limit, 10)) ? parseInt(body.view_limit, 10) : 0;
  const caption = cleanText(body.caption).slice(0, 300);
  const s = await settings();
  const uuid = uuidv4();
  const sealed = sealFile(prepared.buffer, uuid);
  store.write(uuid, sealed.data);
  try {
    const m = await Media.create({
      uuid, thread_id: t.id, uploader_type: side === 'user' ? 'user' : 'staff', uploader_id: actor.id,
      kind: prepared.kind, mime: prepared.mime, size: prepared.buffer.length,
      key_enc: sealed.key_enc, iv: sealed.iv, tag: sealed.tag, view_limit: limit, view_count: 0, status: 'stored',
      expires_at: new Date(Date.now() + (s.media_days || 7) * 86400000)
    });
    const msgBody = { caption: caption || undefined };
    if (side !== 'user') msgBody.by = firstName(actor) || 'SPOUZY team';
    const joined = side !== 'user' && (t.status !== 'active' || !t.assigned_user_id) ? await joinChat(t, actor) : null;
    const row = await addMessage(t, side === 'user' ? 'user' : 'staff', actor.id, 'media', msgBody, uuid);
    await m.update({ message_id: row.id });
    const created = joined ? [joined, row] : [row];
    if (side === 'user') {
      if (t.status === 'closed') { t.status = 'bot'; t.waiting_since = null; t.closed_at = null; }
      if (t.status === 'bot') {
        created.push(...await saveBotReplies(t, [{ kind: 'options', body: {
          text: 'Thank you for sharing this. It is kept private and only a SPOUZY counsellor can open it. Would you like to talk to a counsellor now?',
          options: [{ id: 'human', label: 'Talk to a counsellor' }, { id: 'ask', label: 'I have a question' }]
        } }]));
      }
      await touch(t);
      if (t.status === 'waiting' || t.status === 'active') notifyTeam(t);
    } else {
      t.waiting_since = null;
      await touch(t);
      notifyUser(t);
    }
    const map = new Map([[uuid, m]]);
    return { messages: created.map(r => presentMessage(r, map, side === 'user' ? 'user' : 'team')) };
  } catch (e) {
    store.remove(uuid);
    throw e;
  }
}

async function mediaRow(side, actor, uuid) {
  if (!/^[0-9a-f-]{36}$/.test(String(uuid))) throw fail('File not found.', 404);
  const m = await Media.findOne({ where: { uuid } });
  if (!m) throw fail('This file is no longer available.', 410);
  if (side === 'user') {
    const t = await Thread.findOne({ where: { id: m.thread_id, user_id: actor.id } });
    if (!t) throw fail('File not found.', 404);
  }
  return m;
}

/**
 * Open a photo/video. The other side (recipient) saves normal files on their device and then confirms
 * with ack(); view-once / view-twice files count one view per opening and disappear after the last one.
 */
async function fetchMedia(side, actor, uuid, { view } = {}) {
  const m = await mediaRow(side, actor, uuid);
  const mine = m.uploader_type === (side === 'user' ? 'user' : 'staff');
  if (m.status !== 'stored') {
    const why = { delivered: 'This file was already saved on the receiving device and removed from the server.', viewed: 'This file could only be viewed a limited number of times and has disappeared.', expired: 'This file has expired and was removed from the server.' };
    throw fail(why[m.status] || 'This file is no longer available.', 410, 'MEDIA_GONE');
  }
  if (m.view_limit && mine) throw fail('View-once files cannot be opened again by the sender.', 403);
  if (m.view_limit && !view) throw fail('Tap "View" to open this file.', 400);
  const data = store.read(m.uuid);
  if (!data) { await m.update({ status: 'expired' }); throw fail('This file is no longer available.', 410, 'MEDIA_GONE'); }
  const buffer = openFile(data, m);
  let final = false;
  if (m.view_limit && !mine) {
    // count the view first (two quick requests cannot both get the last view)
    const [n] = await Media.update({ view_count: m.view_count + 1 }, { where: { id: m.id, view_count: m.view_count, status: 'stored' } });
    if (!n) throw fail('This file is no longer available.', 410, 'MEDIA_GONE');
    if (m.view_count + 1 >= m.view_limit) {
      await Media.update({ status: 'viewed' }, { where: { id: m.id } });
      store.remove(m.uuid);
      final = true;
    }
    const t = await Thread.findByPk(m.thread_id);
    if (t) await touch(t);
  }
  return { buffer, mime: m.mime, final, views_left: m.view_limit ? Math.max(0, m.view_limit - m.view_count - 1) : null };
}

/** The recipient's device saved the file: remove it from the server */
async function ackMedia(side, actor, uuid) {
  const m = await mediaRow(side, actor, uuid);
  const mine = m.uploader_type === (side === 'user' ? 'user' : 'staff');
  if (mine || m.view_limit || m.status !== 'stored') return { removed: false, status: m.status };
  const [n] = await Media.update({ status: 'delivered', delivered_to: actor.id, delivered_at: new Date() }, { where: { id: m.id, status: 'stored' } });
  if (n) store.remove(m.uuid);
  const t = await Thread.findByPk(m.thread_id);
  if (t) await touch(t);
  return { removed: !!n, status: 'delivered' };
}

/** Remove files that were never saved or viewed after the set number of days, and stray files */
async function cleanupMedia() {
  const fs = require('fs');
  const path = require('path');
  let removed = 0;
  try {
    const old = await Media.findAll({ where: { status: 'stored', expires_at: { [Op.lt]: new Date() } }, limit: 500 });
    for (const m of old) { store.remove(m.uuid); await m.update({ status: 'expired' }); removed++; }
    const dir = store.dir();
    const known = new Set((await Media.findAll({ where: { status: 'stored' }, attributes: ['uuid'] })).map(m => m.uuid));
    for (const f of fs.readdirSync(dir)) {
      const uuid = f.replace(/\.bin$/, '');
      const full = path.join(dir, f);
      if (!known.has(uuid) && Date.now() - fs.statSync(full).mtimeMs > 3600 * 1000) { store.remove(uuid); removed++; }
    }
  } catch (e) {
    console.error('[secure-chat] media cleanup:', e.message);
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Email alert when a client waits without a reply (no names, no message text)
// ---------------------------------------------------------------------------
async function sendWaitingAlerts() {
  try {
    const s = await settings(true);
    if (!s.enabled || !s.alert_minutes) return 0;
    const mailService = require('../mail.service');
    if (!(await mailService.isEnabled())) return 0;
    const cutoff = new Date(Date.now() - s.alert_minutes * 60 * 1000);
    const threads = await Thread.findAll({
      where: {
        status: { [Op.in]: ['waiting', 'active'] },
        last_user_message_id: { [Op.gt]: sequelize.col('team_read_id') },
        [Op.or]: [
          { status: 'waiting', waiting_since: { [Op.lte]: cutoff } },
          { status: 'active', last_sender: 'user', last_message_at: { [Op.lte]: cutoff } }
        ]
      },
      limit: 200
    });
    const due = threads.filter(t => !t.alert_sent_at || (new Date(t.alert_sent_at) < new Date(t.last_message_at) && new Date(t.alert_sent_at) <= cutoff));
    if (!due.length) return 0;
    const emails = new Set();
    if (s.alert_email) emails.add(s.alert_email.toLowerCase());
    const members = await models.SecureChatTeamMember.findAll({ where: { status: 'approved' }, include: [{ model: User, as: 'member', attributes: ['email', 'is_active'] }] });
    members.forEach(mm => { if (mm.member && mm.member.is_active) emails.add(mm.member.email.toLowerCase()); });
    if (!emails.size) emails.add(String(require('../../config/environment').spouzy.email || 'care@spouzy.com').toLowerCase());
    const urgent = due.filter(t => t.urgent).length;
    const base = mailService.siteUrl();
    const mail = mailService.noticeEmail({
      title: urgent ? 'Urgent: a client is waiting on SPOUZY Secure Chat' : `${due.length} client chat${due.length === 1 ? ' is' : 's are'} waiting for a reply`,
      lines: [
        `${due.length} chat${due.length === 1 ? ' has' : 's have'} not had a reply for more than ${s.alert_minutes} minutes on SPOUZY Secure Chat.` + (urgent ? ` ${urgent} of them ${urgent === 1 ? 'is' : 'are'} marked urgent.` : ''),
        'For privacy, this email does not contain names or messages. Please open the team app to reply.'
      ],
      buttonLabel: 'Open SPOUZY Secure Chat Team',
      buttonUrl: (base || '') + '/team-chat'
    });
    for (const to of emails) {
      try { await mailService.send({ to, ...mail }); } catch (e) { console.error('[secure-chat] alert email failed:', e.message); }
    }
    await Thread.update({ alert_sent_at: new Date() }, { where: { id: due.map(t => t.id) } });
    return due.length;
  } catch (e) {
    console.error('[secure-chat] waiting alerts:', e.message);
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Kind, honest messages while a client waits for a counsellor (no countdowns, real queue position)
// ---------------------------------------------------------------------------
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
/** Opening hours from the text in Admin → Secure Chat, e.g. "Monday to Saturday, 9 AM to 8 PM (IST)" */
function openingHours(text) {
  const t = String(text || '').toLowerCase();
  const hours = { days: [1, 2, 3, 4, 5, 6], from: 9 * 60, to: 20 * 60 };
  const d = /(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\s*(?:to|-|–)\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/.exec(t);
  if (d) {
    const a = DAYS.indexOf(d[1]); const b = DAYS.indexOf(d[2]);
    hours.days = [];
    for (let i = a; ; i = (i + 1) % 7) { hours.days.push(i); if (i === b || hours.days.length > 7) break; }
  } else if (/every ?day|all days|7 days|daily/.test(t)) hours.days = [0, 1, 2, 3, 4, 5, 6];
  const tm = /(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\s*(?:to|-|–)\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)/.exec(t);
  if (tm) {
    const mins = (h, mi, ap) => ((parseInt(h, 10) % 12) + (ap === 'pm' ? 12 : 0)) * 60 + parseInt(mi || '0', 10);
    hours.from = mins(tm[1], tm[2], tm[3]);
    hours.to = mins(tm[4], tm[5], tm[6]);
  }
  if (/24\s*(x|\/|hours)/.test(t)) { hours.from = 0; hours.to = 24 * 60; hours.days = [0, 1, 2, 3, 4, 5, 6]; }
  return hours;
}
function isOpenNow(hoursText, now = new Date()) {
  const h = openingHours(hoursText);
  const ist = new Date(now.getTime() + 330 * 60000);
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return h.days.includes(ist.getUTCDay()) && mins >= h.from && mins < h.to;
}

const WAIT_STAGES = [15, 120, 300, 900]; // seconds after asking for a counsellor

function waitMessage(stage, name, position, open, hoursText) {
  const hi = name ? `, ${name}` : '';
  const queue = position <= 1 ? 'You are next in line.' : `There ${position - 1 === 1 ? 'is 1 person' : `are ${position - 1} people`} ahead of you, and you are number ${position} in the queue.`;
  if (!open) {
    return { kind: 'options', body: { text: `Thank you so much for reaching out${hi}. Our counsellors are away right now; we are available ${hoursText}. Your messages are safe here, and a counsellor will reply in this chat as soon as we are back. If notifications are on, we will let you know.\n\nIn the meantime, I would be happy to book a session for you or arrange a call back.`, options: [{ id: 'book', label: 'Book an appointment' }, { id: 'callback', label: 'Please call me back' }], wait: 'away' } };
  }
  switch (stage) {
    case 0: return { kind: 'text', body: { text: `Thank you for waiting${hi}. Our counsellors may be finishing a conversation with another client. ${queue} Someone will be with you as soon as they are free.`, wait: 1 } };
    case 1: return { kind: 'text', body: { text: `Thank you for your patience${hi}; we have not forgotten you. ${queue} While you wait, you are welcome to write a little about what you would like to talk about, so your counsellor can be ready for you.`, wait: 2 } };
    case 2: return { kind: 'options', body: { text: `I am really sorry for the wait${hi}. Our counsellors are taking a little longer than usual right now. ${queue} Would you like to keep waiting, or shall we call you back at a time that suits you? I can also book a session for you here.`, options: [{ id: 'wait', label: 'I will keep waiting' }, { id: 'callback', label: 'Please call me back' }, { id: 'book', label: 'Book an appointment' }], wait: 3 } };
    default: return { kind: 'options', body: { text: `Thank you for staying with us${hi}; it really means a lot. Your messages are safely with our team, and a counsellor will reply right here as soon as they are free. You can close this window if you like; your chat will be waiting for you, and we will notify you when they reply.`, options: [{ id: 'callback', label: 'Please call me back' }, { id: 'book', label: 'Book an appointment' }], wait: 4 } };
  }
}

/** Sends the next waiting message when it is due (runs every 15 seconds) */
let ticking = false;
async function waitingTick(now = new Date()) {
  if (ticking) return 0;
  ticking = true;
  let sent = 0;
  try {
    const s = await settings();
    if (!s.enabled) return 0;
    const isOpen = isOpenNow(s.hours_text, now);
    // chats a counsellor ended (backup for the 30-second timer, e.g. after a server restart)
    const ending = await Thread.findAll({ where: { status: 'active', closed_at: { [Op.ne]: null, [Op.lte]: now } }, attributes: ['id'], limit: 100 });
    for (const e of ending) if (await finishEnd(e.id, now)) sent++;
    // a counsellor has not replied for a while: the assistant says it is here (the chat stays with the counsellor)
    const quiet = await Thread.findAll({ where: { status: 'active', closed_at: null, last_sender: 'user' }, limit: 100 });
    for (const q of quiet) {
      const state = open(q.state_enc, STATE(q.id), null) || { a: {} };
      if (state.cover) continue;
      const first = await Message.findOne({ where: { thread_id: q.id, sender_type: 'user', id: { [Op.gt]: q.last_team_message_id || 0 } }, order: [['id', 'ASC']] });
      if (!first || now - new Date(first.created_at || first.createdAt) < COVER_AFTER_MS) continue;
      const client = await User.findByPk(q.user_id, { attributes: ['id', 'first_name'] });
      const staff = q.assigned_user_id ? await User.findByPk(q.assigned_user_id, { attributes: ['id', 'first_name'] }) : null;
      const prev = { last_sender: q.last_sender, last_message_at: q.last_message_at };
      await addMessage(q, 'bot', null, 'options', {
        text: `${firstName(staff) || 'Your counsellor'} has not been able to reply yet${firstName(client) ? ', ' + firstName(client) : ''}. I am here with you meanwhile. How else may I help you? Your counsellor will see everything you write.`,
        options: [{ id: 'book', label: 'Book an appointment' }, { id: 'support', label: 'Help with my booking, payment or bill' }, { id: 'ask', label: 'I have a question' }]
      });
      q.last_sender = prev.last_sender; // the team still sees that the client is waiting for a reply
      q.last_message_at = prev.last_message_at;
      state.cover = true;
      state.step = 'open';
      q.state_enc = seal(state, STATE(q.id));
      await touch(q);
      notifyTeam(q);
      sent++;
    }
    const waiting = await Thread.findAll({ where: { status: 'waiting', waiting_since: { [Op.ne]: null } }, order: [['waiting_since', 'ASC'], ['id', 'ASC']], limit: 300 });
    for (let i = 0; i < waiting.length; i++) {
      const t = waiting[i];
      const since = new Date(t.waiting_since);
      const secs = (now - since) / 1000;
      if (secs < WAIT_STAGES[0]) continue;
      const state = open(t.state_enc, STATE(t.id), null) || { step: 'handoff', a: {} };
      const key = since.toISOString();
      const w = state.wait && state.wait.since === key ? state.wait : { since: key, stage: -1 };
      if (w.away) continue; // one "we are away" message per wait
      let stage = -1;
      WAIT_STAGES.forEach((sec, n) => { if (secs >= sec) stage = n; });
      if (stage <= w.stage) continue;
      // the client is talking with the care assistant right now: the note waits for a quiet moment
      if (t.last_user_message_id) {
        const last = await Message.findByPk(t.last_user_message_id);
        const at = last ? new Date(last.created_at || last.createdAt) : null;
        if (at && at > since && now - at < 45 * 1000) continue;
      }
      // a message only for the stage that is due now (no burst of old ones after a restart)
      const user = await User.findByPk(t.user_id, { attributes: ['id', 'first_name'] });
      const msg = waitMessage(stage, firstName(user), i + 1, isOpen, s.hours_text);
      const fresh = await Thread.findByPk(t.id);
      if (!fresh || fresh.status !== 'waiting' || String(fresh.waiting_since && new Date(fresh.waiting_since).toISOString()) !== key) continue;
      const prev = { last_sender: fresh.last_sender, last_message_at: fresh.last_message_at };
      await addMessage(fresh, 'bot', null, msg.kind, msg.body);
      // the waiting note does not move the chat up in the team inbox or hide that the client wrote last
      fresh.last_sender = prev.last_sender;
      fresh.last_message_at = prev.last_message_at;
      const st2 = open(fresh.state_enc, STATE(fresh.id), null) || state;
      st2.wait = { since: key, stage: isOpen ? stage : WAIT_STAGES.length, away: !isOpen };
      fresh.state_enc = seal(st2, STATE(fresh.id));
      await touch(fresh);
      if (isOpen && stage >= 2) notifyTeam(fresh); // a gentle reminder to the team
      sent++;
    }
  } catch (e) {
    console.error('[secure-chat] waiting messages:', e.message);
  } finally {
    ticking = false;
  }
  return sent;
}

// ---------------------------------------------------------------------------
// Live updates (long polling): a short "version" of everything the viewer can see
// ---------------------------------------------------------------------------
async function signature(side, userId) {
  const sql = side === 'team'
    ? 'SELECT COUNT(*) AS c, COALESCE(SUM(version), 0) AS s, COALESCE(MAX(id), 0) AS m FROM secure_chat_threads'
    : 'SELECT COUNT(*) AS c, COALESCE(SUM(version), 0) AS s, COALESCE(MAX(id), 0) AS m FROM secure_chat_threads WHERE user_id = :uid';
  const [r] = await sequelize.query(sql, { replacements: { uid: userId }, type: QueryTypes.SELECT });
  return `${Number(r.c)}.${Number(r.s)}.${Number(r.m)}`;
}

function typingSignature(side, openThreadId) {
  if (side === 'team') {
    const list = hub.typingThreads('team').sort((a, b) => a - b).join(',');
    const t = openThreadId ? hub.typingFor(openThreadId, 'team') : null;
    return list + (t ? '|' + openThreadId : '');
  }
  const t = openThreadId ? hub.typingFor(openThreadId, 'user') : null;
  return t ? 'team:' + openThreadId : '';
}

async function updates(side, user, { v, tv, thread } = {}, res) {
  const openId = parseInt(thread, 10) || 0;
  if (side === 'user' && openId) await clientThread(user, openId);
  const relevant = side === 'team' ? null : (ev) => !ev.userId || ev.userId === user.id || ev.typing;
  const check = async () => {
    const sig = await signature(side, user.id);
    const tsig = typingSignature(side, openId);
    if (sig !== String(v || '') || tsig !== String(tv || '')) return { v: sig, tv: tsig };
    return null;
  };
  const r = await hub.waitFor({ check, relevant, res, maxMs: 25000, pollMs: 3000 });
  if (!r) return { v: String(v || ''), tv: String(tv || ''), changed: false };
  return {
    ...r,
    changed: r.v !== String(v || ''),
    typing: openId ? hub.typingFor(openId, side) : null,
    typing_threads: side === 'team' ? hub.typingThreads('team') : undefined
  };
}

module.exports = {
  settings, publicConfig, adminSettings, saveAdminSettings,
  clientHome, newClientThread, clientMessages, clientSend, clientTyping, clientRequestCounsellor,
  teamInbox, teamMessages, teamSend, teamTyping, teamUpdate, teamDelete, block, unblock, customerProfile,
  upload, fetchMedia, ackMedia, cleanupMedia, sendWaitingAlerts, waitingTick, isOpenNow, openingHours, finishEnd,
  updates, signature, deleteThreadRows, fail
};
