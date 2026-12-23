const express = require('express');
const path = require('path');
const fs = require('fs');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const config = require('./config/environment');
const routes = require('./routes');
const errorHandler = require('./middlewares/errorHandler.middleware');
const { attachCsrfCookie, csrfProtection } = require('./middlewares/csrf.middleware');

const app = express();

// Security Headers (relaxed CSP for local scripts, styles, fonts, and WebM video transitions)
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));

// Behind cPanel / Passenger (or any reverse proxy) trust the first proxy so that
// req.ip and the rate limiters see the real visitor IP, and secure cookies work.
if (config.isProd || process.env.TRUST_PROXY) {
  app.set('trust proxy', parseInt(process.env.TRUST_PROXY || '1', 10));
}

// CORS: only the configured site origins (plus localhost while developing)
const allowedOrigins = new Set(config.urls.allowedOrigins);
try { allowedOrigins.add(new URL(config.urls.publicUrl).origin); } catch (e) { /* ignore bad PUBLIC_URL */ }
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true); // same-origin navigation, curl, server-to-server
    if (allowedOrigins.has(origin)) return callback(null, true);
    if (!config.isProd && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return callback(null, true);
    return callback(null, false); // no CORS headers → browser blocks cross-site reads
  },
  credentials: true
}));

// Body parsers with raw body buffer for webhook signature validation.
// Staff screens (/api/admin) may send large articles and lists, so they keep a 20 MB limit;
// public forms and APIs only ever send small JSON, so 1 MB is plenty and protects the server.
// (File uploads are multipart and have their own limits in the upload middleware.)
const jsonBody = (limit) => express.json({
  limit,
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
});
app.use('/api/admin', jsonBody('20mb'), express.urlencoded({ extended: true, limit: '20mb' }));
app.use(jsonBody('1mb'));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Keep the admin console and the API out of search results (ISS-14)
app.use(['/admin', '/api'], (req, res, next) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});

// Cookie parser & CSRF cookie attachment
app.use(cookieParser());
app.use(attachCsrfCookie);

// CSRF protection for cookie-authenticated staff actions (Bearer-token calls are exempt)
app.use(['/api/admin', '/api/customer', '/api/auth/logout', '/api/auth/change-password', '/api/secure-chat'], csrfProtection);

// API Routes
// When staff save anything in the admin panel, pages written by the server (blog, FAQs) are rebuilt on the next visit
app.use('/api/admin', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.on('finish', () => { if (res.statusCode < 400) require('./middlewares/ssr.middleware').clearCache(); });
  }
  next();
});
app.use('/api', routes);

// Public media library (images uploaded by staff for banners, blogs, etc.)
app.use('/media/public', express.static(config.storage.publicUploads, {
  index: false,
  dotfiles: 'deny',
  maxAge: '7d'
}));

// Serve Admin Panel (built React SPA) if available, with SPA fallback
const adminDistPath = path.resolve(__dirname, '../../admin/dist');
if (fs.existsSync(adminDistPath)) {
  // Requests from the admin panel say which page they come from (own website only), so the server can
  // tell the admin login from a client login in the same browser (middlewares/auth.middleware.js)
  app.use('/admin', (req, res, next) => { res.set('Referrer-Policy', 'same-origin'); next(); });
  app.use('/admin', express.static(adminDistPath));
  app.get('/admin/*', (req, res) => {
    res.sendFile(path.join(adminDistPath, 'index.html'));
  });
} else {
  app.get('/admin', (req, res) => {
    res.send(`
      <!DOCTYPE html>
      <html>
      <head><title>SPOUZY Admin</title><style>body{font-family:sans-serif;padding:40px;background:#FFFCF7;color:#4B2030;}</style></head>
      <body>
        <h2>SPOUZY Admin Panel</h2>
        <p>The Admin SPA is not yet built. In development, run <code>npm run dev:admin</code> to access the Vite dev server at <code>http://localhost:5173</code>.</p>
        <p>Or run <code>npm run build:admin</code> to compile the production bundle for this route.</p>
      </body>
      </html>
    `);
  });
}

// Serve Public Website static assets & HTML pages from website/ directory
const websitePath = path.resolve(__dirname, '../../website');
if (fs.existsSync(websitePath)) {
  // Search: clean addresses (/marriage-counselling, no .htm), 301 for old and renamed addresses,
  // robots.txt and sitemap.xml (see middlewares/seo.middleware.js)
  const seo = require('./middlewares/seo.middleware');
  app.get('/robots.txt', seo.robots);
  app.get('/sitemap.xml', seo.sitemap(websitePath));
  // Server-side rendering of database content (blog articles, FAQs): see middlewares/ssr.middleware.js
  const ssr = require('./middlewares/ssr.middleware');
  app.use(ssr.blogLegacyRedirect);
  app.use(seo.redirects(websitePath));
  app.get('/webinars-and-training', seo.eventPage(websitePath));
  // SPOUZY Secure Chat apps (client and team): strict browser security rules, no outside scripts,
  // no search listing, and the pages may only be shown inside SPOUZY's own website.
  // Basic browser protection for every public page: no plug-ins, no <base> tag tricks, and only SPOUZY
  // itself may show the pages inside a frame. Scripts and styles are not restricted here, so analytics,
  // payments and fonts keep working. (Secure Chat replaces this with its own stricter rules below.)
  app.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') {
      res.set('Content-Security-Policy', "object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    }
    next();
  });
  app.use(['/secure-chat', '/team-chat'], (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && /^\/(secure-chat|team-chat)(\.htm)?$/.test(req.originalUrl.split('?')[0])) {
      res.set({
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; " +
          "connect-src 'self'; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'",
        'Referrer-Policy': 'no-referrer',
        'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=()',
        'X-Robots-Tag': 'noindex, nofollow',
        'Cache-Control': 'no-cache'
      });
    }
    next();
  });
  app.get('/blog/:slug', ssr.blogArticle(websitePath));
  app.use(ssr.pages(websitePath));
  app.use(express.static(websitePath, {
    extensions: ['htm', 'html'],
    index: ['index.htm', 'index.html']
  }));
}

// Fallback for API 404s
app.use('/api/*', (req, res) => {
  res.status(404).json({ success: false, message: `API endpoint not found: ${req.method} ${req.originalUrl}` });
});

// Central Error Handler
app.use(errorHandler);

module.exports = app;
