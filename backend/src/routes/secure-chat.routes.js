/**
 * SPOUZY Secure Chat API (mounted at /api/secure-chat, CSRF protected in app.js).
 *   /config, /team/register, /team/login      public (rate limited)
 *   /me/...                                   clients (customer accounts) — only their own chats
 *   /team/...                                 team app (permission securechat:use)
 *   /admin/...                                team approvals and settings (permission securechat:manage)
 */
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const { authenticate, CLIENT_COOKIE, ADMIN_COOKIE } = require('../middlewares/auth.middleware');
const { authLimiter } = require('../middlewares/rateLimit.middleware');
const { hasPermission, getEffectivePermissions } = require('../middlewares/rbac.middleware');
const chat = require('../services/securechat/chat');
const team = require('../services/securechat/team');
const push = require('../services/securechat/push');
const media = require('../services/securechat/media');
const authService = require('../services/auth.service');
const { Session } = require('../models');

const limiter = (max, windowMs, message, key) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: key ? key : (req) => (req.user ? 'u' + req.user.id : req.ip),
  message: { success: false, message }
});
const sendLimiter = limiter(40, 60 * 1000, 'You are sending messages very quickly. Please wait a moment.');
const typingLimiter = limiter(90, 60 * 1000, 'Please wait a moment.');
const uploadLimiter = limiter(20, 10 * 60 * 1000, 'Too many files in a short time. Please wait a few minutes.');
const registerLimiter = limiter(10, 15 * 60 * 1000, 'Too many attempts. Please try again in a few minutes.', req => req.ip);
const codeLimiter = limiter(20, 15 * 60 * 1000, 'Too many wrong codes. Please try again in a few minutes.', req => req.ip);
const deleteLimiter = limiter(30, 10 * 60 * 1000, 'Too many delete requests. Please wait a moment.');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: media.MAX_BYTES, files: 1, fields: 5 } });
function oneFile(req, res, next) {
  upload.single('file')(req, res, err => {
    if (!err) return next();
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 5 MB. Please choose a smaller photo or a shorter video.' : 'The file could not be uploaded. Please try again.';
    return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ success: false, message: msg });
  });
}

function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
}

function fail(res, err) {
  if (!err.status) {
    console.error('[secure-chat]', err);
    return res.status(500).json({ success: false, message: 'Something went wrong. Please try again.' });
  }
  const body = { success: false, message: err.message };
  if (err.errors) body.errors = err.errors;
  if (err.code && typeof err.code === 'string') body.code = err.code;
  if (err.publicCode) body.code = err.publicCode;
  return res.status(err.status).json(body);
}

const handle = fn => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store, private');
    res.json({ success: true, data: await fn(req, res) });
  } catch (err) { fail(res, err); }
};

function sendMedia(res, out) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }[out.mime] || 'bin';
  res.set({
    'Content-Type': out.mime,
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `inline; filename="spouzy-secure-chat.${ext}"`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Media-Final': out.final ? '1' : '0',
    'X-Views-Left': out.views_left == null ? '' : String(out.views_left)
  });
  res.send(out.buffer);
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------
router.get('/config', handle(() => chat.publicConfig()));

router.post('/team/register', registerLimiter, handle(req => team.register(req.body || {}, clientIp(req))));
router.post('/team/register/verify', codeLimiter, handle(req => team.verifyRegister(req.body || {})));
router.post('/team/register/without-code', registerLimiter, handle(req => team.requestWithoutCode(req.body || {})));
router.post('/team/register/resend', registerLimiter, handle(req => team.resendCode(req.body || {})));

// The team app has its own login cookie, so a counsellor signing in never replaces a client's login
// in the same browser (and logging out of one never logs out the other).
const TEAM_COOKIE = 'spouzy_team';
const TEAM_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const LOGGED_OUT = 'out'; // set by "Log out", so an admin panel login does not open the team app again by itself
const setTeamCookie = (res, value) => res.cookie(TEAM_COOKIE, value, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge: TEAM_DAYS * DAY });

async function teamSession(req, res, next) {
  try {
    const longPoll = req.path === '/updates'; // its late answer must never set or clear a login cookie
    let token = req.cookies[TEAM_COOKIE];
    let session = token && token !== LOGGED_OUT ? await authService.validateSession(token) : null;
    if (!session && token !== LOGGED_OUT) {
      if (token && !longPoll) res.clearCookie(TEAM_COOKIE);
      // An administrator already signed in to the admin panel may open the team app. It gets its own login
      // there, so a client logging in on the same browser later does not end it.
      let own = null;
      for (const name of [ADMIN_COOKIE, CLIENT_COOKIE]) {
        if (!own && req.cookies[name]) own = await authService.validateSession(req.cookies[name]);
        if (own && !team.canUse(own.user)) own = null;
      }
      if (own) {
        session = own;
        token = null;
        if (req.method === 'GET' && req.path === '/me') {
          token = require('crypto').randomUUID();
          await Session.create({ id: token, user_id: own.user.id, ip_address: own.ip_address, user_agent: own.user_agent, expires_at: new Date(Date.now() + TEAM_DAYS * DAY) });
          setTeamCookie(res, token);
        }
      }
    } else if (session && !longPoll && new Date(session.expires_at).getTime() - Date.now() < (TEAM_DAYS - 1) * DAY) {
      // in use: stays logged in until "Log out"
      await session.update({ expires_at: new Date(Date.now() + TEAM_DAYS * DAY) });
      setTeamCookie(res, token);
    }
    if (!session) return res.status(401).json({ success: false, message: 'Please log in to the team app.' });
    req.sessionId = token;
    req.token = token;
    req.session = session;
    req.user = session.user;
    next();
  } catch (err) { fail(res, err); }
}

router.post('/team/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ success: false, message: 'Please enter your work email and password.' });
    await team.loginGate(email, password);
    let result;
    try {
      result = await authService.loginAdmin({ email, password, req });
    } catch (e) {
      return res.status(401).json({ success: false, message: 'The email or password is not correct.' });
    }
    if (!hasPermission(result.user, 'securechat:use')) {
      await authService.logout(result.token).catch(() => {});
      return res.status(403).json({ success: false, message: 'This account does not have access to the Secure Chat team app. Please ask the administrator.' });
    }
    setTeamCookie(res, result.token);
    res.set('Cache-Control', 'no-store');
    res.json({ success: true, data: { user: { id: result.user.id, name: result.user.name, email: result.user.email } } });
  } catch (err) { fail(res, err); }
});

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------
const client = express.Router();
client.use(authenticate);
client.use((req, res, next) => {
  if (!req.user || !req.user.role || req.user.role.slug !== 'customer') {
    return res.status(403).json({ success: false, code: 'NOT_CLIENT', message: 'Please log in with your SPOUZY client account to use Secure Chat.' });
  }
  next();
});

client.get('/', handle(req => chat.clientHome(req.user)));
client.post('/threads', sendLimiter, handle(req => chat.newClientThread(req.user)));
client.get('/threads/:id/messages', handle(req => chat.clientMessages(req.user, req.params.id, { after: req.query.after, read: req.query.read === '1' })));
client.post('/threads/:id/messages', sendLimiter, handle(req => chat.clientSend(req.user, req.params.id, req.body || {})));
client.post('/threads/:id/typing', typingLimiter, handle(req => chat.clientTyping(req.user, req.params.id)));
client.post('/threads/:id/counsellor', sendLimiter, handle(req => chat.clientRequestCounsellor(req.user, req.params.id)));
client.post('/threads/:id/media', uploadLimiter, oneFile, handle(req => chat.upload('user', req.user, req.params.id, req.file, req.body || {})));
client.get('/media/:uuid', async (req, res) => {
  try { sendMedia(res, await chat.fetchMedia('user', req.user, req.params.uuid, { view: req.query.view === '1' })); } catch (err) { fail(res, err); }
});
client.post('/media/:uuid/ack', handle(req => chat.ackMedia('user', req.user, req.params.uuid)));
client.get('/updates', handle((req, res) => chat.updates('user', req.user, req.query, res)));
client.post('/push', handle(req => push.subscribe(req.user.id, 'user', (req.body || {}).subscription)));
client.delete('/push', handle(req => push.unsubscribe(req.user.id, (req.body || {}).endpoint)));
router.use('/me', client);

// ---------------------------------------------------------------------------
// Team app
// ---------------------------------------------------------------------------
const teamApp = express.Router();
teamApp.use(teamSession);
teamApp.post('/logout', handle(async (req, res) => {
  await authService.logout(req.sessionId);
  setTeamCookie(res, LOGGED_OUT);
  return { ok: true };
}));
teamApp.use((req, res, next) => {
  if (!team.canUse(req.user)) {
    return res.status(403).json({ success: false, code: 'NO_TEAM_ACCESS', message: 'This account does not have access to the Secure Chat team app.' });
  }
  next();
});

teamApp.get('/me', handle(async req => ({
  user: { id: req.user.id, name: `${req.user.first_name || ''} ${req.user.last_name || ''}`.trim(), email: req.user.email },
  can_manage: hasPermission(req.user, 'securechat:manage'),
  permissions: getEffectivePermissions(req.user),
  pending_requests: hasPermission(req.user, 'securechat:manage') ? await team.pendingCount() : 0,
  config: await chat.publicConfig(),
  services: require('../services/securechat/bot').SERVICES.map(s => ({ id: s.id, label: s.label }))
})));
teamApp.get('/threads', handle(req => chat.teamInbox(req.user, req.query)));
teamApp.post('/threads/delete', deleteLimiter, handle(req => chat.teamDelete(req.user, req.body || {}, req)));
teamApp.get('/threads/:id/messages', handle(req => chat.teamMessages(req.user, req.params.id, { after: req.query.after, read: req.query.read === '1' }, req)));
teamApp.post('/threads/:id/messages', sendLimiter, handle(req => chat.teamSend(req.user, req.params.id, req.body || {})));
teamApp.post('/threads/:id/typing', typingLimiter, handle(req => chat.teamTyping(req.user, req.params.id)));
teamApp.patch('/threads/:id', handle(req => chat.teamUpdate(req.user, req.params.id, req.body || {}, req)));
teamApp.delete('/threads/:id', deleteLimiter, handle(req => chat.teamDelete(req.user, { ids: [req.params.id] }, req)));
teamApp.post('/threads/:id/media', uploadLimiter, oneFile, handle(req => chat.upload('team', req.user, req.params.id, req.file, req.body || {})));
teamApp.get('/users/:id', handle(req => chat.customerProfile(req.user, req.params.id)));
teamApp.post('/users/:id/block', handle(req => chat.block(req.user, req.params.id, (req.body || {}).reason, req)));
teamApp.delete('/users/:id/block', handle(req => chat.unblock(req.user, req.params.id, req)));
teamApp.get('/media/:uuid', async (req, res) => {
  try { sendMedia(res, await chat.fetchMedia('team', req.user, req.params.uuid, { view: req.query.view === '1' })); } catch (err) { fail(res, err); }
});
teamApp.post('/media/:uuid/ack', handle(req => chat.ackMedia('team', req.user, req.params.uuid)));
teamApp.get('/updates', handle((req, res) => chat.updates('team', req.user, req.query, res)));
teamApp.post('/push', handle(req => push.subscribe(req.user.id, 'team', (req.body || {}).subscription)));
teamApp.delete('/push', handle(req => push.unsubscribe(req.user.id, (req.body || {}).endpoint)));
router.use('/team', teamApp);

// ---------------------------------------------------------------------------
// Admin: team approvals and settings
// ---------------------------------------------------------------------------
const admin = express.Router();
admin.use(authenticate);
admin.use((req, res, next) => {
  if (!hasPermission(req.user, 'securechat:manage')) return res.status(403).json({ success: false, message: 'Only administrators can manage Secure Chat.' });
  next();
});
admin.get('/team', handle(() => team.list()));
admin.post('/team/:userId/:action', handle(req => team.decide(req.user, req.params.userId, req.params.action, req)));
admin.get('/settings', handle(() => chat.adminSettings()));
admin.put('/settings', handle(req => chat.saveAdminSettings(req.body || {}, req.user)));
router.use('/admin', admin);

module.exports = router;
