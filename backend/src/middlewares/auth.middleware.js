/**
 * Logins. One browser can hold three at the same time, and none of them ends or replaces another:
 *   spouzy_session  the client (website, My Account, client chat)
 *   spouzy_admin    the admin panel
 *   spouzy_team     the Secure Chat team app (routes/secure-chat.routes.js)
 */
const authService = require('../services/auth.service');
const config = require('../config/environment');

const CLIENT_COOKIE = config.security.cookieName;
const ADMIN_COOKIE = config.security.adminCookieName;
const DAY = 24 * 60 * 60 * 1000;
const CUSTOMER_AGE = config.security.customerSessionDays * DAY;
const cookieOptions = maxAge => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', maxAge });

const isCustomer = session => !!(session && session.user && session.user.role && session.user.role.slug === 'customer');

/** Client login: the session cookie, and a readable flag that tells the website to show "My Account" */
function setCustomerCookies(res, token) {
  res.cookie(CLIENT_COOKIE, token, cookieOptions(CUSTOMER_AGE));
  res.cookie('spouzy_customer', '1', { ...cookieOptions(CUSTOMER_AGE), httpOnly: false });
}

function setAdminCookie(res, token, maxAge = config.security.sessionDurationHours * 60 * 60 * 1000) {
  res.cookie(ADMIN_COOKIE, token, cookieOptions(maxAge));
}

/** Asked by a page of the admin panel? (/api/auth/... is used by the website and the admin panel) */
function fromAdminPanel(req) {
  try { return /^\/admin(\/|$)/.test(new URL(req.headers.referer).pathname); } catch (e) { return false; }
}

const pathOf = req => String(req.originalUrl || req.url).split('?')[0];
/** Chat updates stay open for up to 25 seconds: their late answer must never set or clear a login cookie */
const isLongPoll = req => /\/updates$/.test(pathOf(req));

/**
 * Find the login this request belongs to.
 * @returns {{ session, token, cookie, admin, stale: string[] }}
 */
async function findLogin(req) {
  const path = pathOf(req);
  const adminApi = /^\/api\/(admin|secure-chat\/admin|media\/private)(\/|$)/.test(path);
  const adminPage = /^\/api\/auth\//.test(path) && fromAdminPanel(req);
  const admin = adminApi || adminPage;
  const bearer = req.headers.authorization && req.headers.authorization.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null;
  const names = admin ? [ADMIN_COOKIE, CLIENT_COOKIE] : [CLIENT_COOKIE, ADMIN_COOKIE];
  const options = names.map(cookie => ({ cookie, token: req.cookies[cookie] })).filter(o => o.token);
  if (bearer) options.push({ cookie: null, token: bearer });
  const stale = [];
  let other = null;
  for (const o of options) {
    const session = await authService.validateSession(o.token);
    if (!session) { if (o.cookie) stale.push(o.cookie); continue; }
    const found = { ...o, session, admin, stale };
    if (isCustomer(session) !== admin) return found; // the right kind of login for this request
    if (!other) other = found;
  }
  // The admin panel never opens with a client login: it shows its own login page
  if (other && !(adminPage && isCustomer(other.session))) return other;
  return { session: null, token: null, cookie: null, admin, stale };
}

/** Keep the login going while it is used (never on chat updates, see isLongPoll) */
async function keepLogin(req, res, login) {
  if (isLongPoll(req)) return;
  if (login.cookie === CLIENT_COOKIE && isCustomer(login.session)) {
    const left = new Date(login.session.expires_at).getTime() - Date.now();
    if (left < CUSTOMER_AGE - DAY) {
      await login.session.update({ expires_at: new Date(Date.now() + CUSTOMER_AGE) });
      setCustomerCookies(res, login.token);
    } else if (req.cookies.spouzy_customer !== '1' && !/\/logout$/.test(pathOf(req))) {
      setCustomerCookies(res, login.token); // the "My Account" flag was lost
    }
  } else if (login.admin && login.cookie === CLIENT_COOKIE) {
    // an admin login from before the logins were separated: move it to its own cookie
    setAdminCookie(res, login.token, Math.max(0, new Date(login.session.expires_at).getTime() - Date.now()));
    res.clearCookie(CLIENT_COOKIE);
  }
}

function attach(req, login) {
  req.sessionId = login.token;
  req.token = login.token;
  req.session = login.session;
  req.sessionCookie = login.cookie;
  req.user = login.session.user;
}

async function authenticate(req, res, next) {
  try {
    const login = await findLogin(req);
    if (!login.session) {
      if (!isLongPoll(req)) login.stale.forEach(name => res.clearCookie(name));
      return res.status(401).json({
        success: false,
        message: login.stale.length ? 'Session expired or invalidated. Please sign in again.' : 'Authentication required. Please sign in.'
      });
    }
    await keepLogin(req, res, login);
    attach(req, login);
    next();
  } catch (err) {
    console.error('Authentication error:', err);
    res.status(500).json({ success: false, message: 'Authentication verification failed.' });
  }
}

// Optional auth (attaches user if present, doesn't reject if anonymous)
async function optionalAuth(req, res, next) {
  try {
    const login = await findLogin(req);
    if (login.session) attach(req, login);
    next();
  } catch (err) {
    next();
  }
}

module.exports = { authenticate, optionalAuth, setCustomerCookies, setAdminCookie, CLIENT_COOKIE, ADMIN_COOKIE };
