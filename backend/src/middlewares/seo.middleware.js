/**
 * Search-friendly addresses for the public website:
 *  - canonical tags in the pages point to https://spouzy.com (www and non-www both work)
 *  - "/page.htm" -> "/page", "/index.htm" -> "/", renamed or merged pages -> their new address (301)
 *    The ?query (e.g. ?service=premarital) is kept; #sections are kept by the browser.
 *  - /robots.txt and /sitemap.xml
 *  - "noindex" header on personal pages (account, cart, bill, login) and on test copies of the site
 */
const fs = require('fs');
const path = require('path');
const { MOVED_PAGES } = require('../config/moved-pages');
const { SITE_URL, SITE_HOST, PRIVATE_PAGES, SITEMAP } = require('../config/seo');
const { resolveImage } = require('../config/media-paths');

const MOVED = {};
Object.entries(MOVED_PAGES).forEach(([from, to]) => { MOVED[from.replace(/\.html?$/i, '').toLowerCase()] = to; });

function isMainHost(req) {
  const h = String(req.hostname || '').toLowerCase();
  return h === SITE_HOST || h === 'www.' + SITE_HOST;
}

function queryOf(req) {
  const q = req.originalUrl.indexOf('?');
  return q >= 0 ? req.originalUrl.slice(q) : '';
}

function redirects(websitePath) {
  const exists = name => fs.existsSync(path.join(websitePath, name + '.htm'));
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (req.path === '/' && !isMainHost(req)) res.set('X-Robots-Tag', 'noindex');
    const m = /^\/([a-z0-9][a-z0-9-]*)(\.html?)?(\/)?$/i.exec(req.path);
    if (!m) return next();
    const name = m[1].toLowerCase();
    const ext = !!m[2];
    const slash = !!m[3];
    const go = target => {
      const [page, hash] = String(target).split('#');
      const to = page === '/' || page === '' ? '/' : '/' + page.replace(/^\/+/, '');
      return res.redirect(301, to + queryOf(req) + (hash ? '#' + hash : ''));
    };
    if (MOVED[name]) return go(MOVED[name]);
    if (name === 'index') return go('/');
    if ((ext || slash) && exists(name)) return go(name);
    if (PRIVATE_PAGES.includes(name) || !isMainHost(req)) res.set('X-Robots-Tag', 'noindex');
    return next();
  };
}

function robots(req, res) {
  res.type('text/plain');
  if (!isMainHost(req)) {
    // test or preview copy of the website: keep it out of search results
    return res.send('User-agent: *\nDisallow: /\n');
  }
  const lines = [
    '# SPOUZY: search engines and AI search tools may read all public pages',
    'User-agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /admin',
    '# personal pages (account, cart, bill, login) are marked "noindex" on the page itself',
    '',
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    ''
  ];
  res.send(lines.join('\n'));
}

let sitemapCache = { at: 0, xml: '' };

function invalidateSitemapCache() {
  sitemapCache = { at: 0, xml: '' };
}

function sitemap(websitePath) {
  return async (req, res, next) => {
    try {
      if (Date.now() - sitemapCache.at > 10 * 60 * 1000) {
        const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const urls = [];
        const files = fs.readdirSync(websitePath).filter(f => f.endsWith('.htm'));
        for (const f of files) {
          const name = f.replace(/\.htm$/, '');
          if (PRIVATE_PAGES.includes(name)) continue;
          const html = fs.readFileSync(path.join(websitePath, f), 'utf8');
          if (/<meta name="robots" content="[^"]*noindex/i.test(html)) continue;
          const key = name === 'index' ? '' : name;
          const [priority, freq] = SITEMAP[key] || [0.5, 'monthly'];
          const lastmod = fs.statSync(path.join(websitePath, f)).mtime.toISOString().slice(0, 10);
          urls.push({ loc: `${SITE_URL}/${key}`, lastmod, priority, freq });
        }
        try {
          const { BlogArticle } = require('../models');
          const articles = await BlogArticle.findAll({ where: { is_published: true }, attributes: ['slug', 'updatedAt'] });
          for (const a of articles) {
            const d = a.get('updatedAt');
            // an article with the same address as a guide page is listed once, as that page
            if (fs.existsSync(path.join(websitePath, a.slug + '.htm'))) continue;
            urls.push({ loc: `${SITE_URL}/blog/${encodeURIComponent(a.slug)}`, lastmod: d ? new Date(d).toISOString().slice(0, 10) : null, priority: 0.6, freq: 'monthly' });
          }
        } catch (e) { /* blog list optional */ }
        try {
          const { TrainingEvent } = require('../models');
          const events = await TrainingEvent.findAll({
            where: { status: 'published', is_hidden: false },
            attributes: ['slug', 'updatedAt']
          });
          for (const ev of events) {
            const d = ev.get('updatedAt');
            urls.push({
              loc: `${SITE_URL}/webinars-and-training?event=${encodeURIComponent(ev.slug)}`,
              lastmod: d ? new Date(d).toISOString().slice(0, 10) : null,
              priority: 0.7,
              freq: 'weekly'
            });
          }
        } catch (e) { /* training events list optional */ }
        urls.sort((x, y) => y.priority - x.priority || x.loc.localeCompare(y.loc));
        sitemapCache = {
          at: Date.now(),
          xml: '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            urls.map(u => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<changefreq>${u.freq}</changefreq><priority>${u.priority.toFixed(1)}</priority></url>`).join('\n') +
            '\n</urlset>\n'
        };
      }
      res.type('application/xml').send(sitemapCache.xml);
    } catch (e) { next(e); }
  };
}

function eventPage(websitePath) {
  const escHtml = (s) => String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const absImg = (p) => {
    const raw = String(p || '').trim();
    const res = resolveImage(raw);
    if (res.kind === 'external') return raw;
    if (res.kind === 'local') return `${SITE_URL}/${raw.replace(/^\/+/, '')}`;
    return `${SITE_URL}/image/logo.png`;
  };

  return async (req, res, next) => {
    const slug = String(req.query && req.query.event ? req.query.event : '').trim();
    if (!slug) return next();
    const filePath = path.join(websitePath, 'webinars-and-training.htm');
    if (!fs.existsSync(filePath)) return next();

    try {
      const eventService = require('../services/event.service');
      const ev = await eventService.getPublicBySlug(slug);
      let html = fs.readFileSync(filePath, 'utf8');

      if (!ev) {
        if (!/<meta\s+name="robots"/i.test(html)) {
          html = html.replace('</head>', '  <meta name="robots" content="noindex" />\n</head>');
        }
        res.setHeader('Cache-Control', 'no-cache');
        return res.type('text/html').send(html);
      }

      const canonical = `${SITE_URL}/webinars-and-training?event=${encodeURIComponent(ev.slug)}`;
      const pageTitle = `${ev.title} | Webinars & Trainings | SPOUZY`;
      const desc = ev.short_description || ev.subtitle || 'Upcoming webinar and training session by SPOUZY.';
      const imgUrl = absImg(ev.banner_image_path);

      html = html
        .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escHtml(pageTitle)}</title>`)
        .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escHtml(desc)}" />`)
        .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escHtml(canonical)}" />`)
        .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escHtml(pageTitle)}" />`)
        .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${escHtml(desc)}" />`)
        .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escHtml(canonical)}" />`)
        .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${escHtml(imgUrl)}" />`);

      const locationSchema = ev.delivery_mode === 'online'
        ? {
            '@type': 'VirtualLocation',
            name: ev.online_platform || 'Online Session',
            ...(ev.meeting_url ? { url: ev.meeting_url } : {})
          }
        : {
            '@type': 'Place',
            name: ev.venue_name || 'In-Person Venue',
            address: {
              '@type': 'PostalAddress',
              streetAddress: ev.venue_address || '',
              addressLocality: ev.venue_city || '',
              addressRegion: ev.venue_state || '',
              addressCountry: 'IN'
            }
          };

      const ldJson = {
        '@context': 'https://schema.org',
        '@type': 'Event',
        name: ev.title,
        description: desc,
        startDate: ev.start_at ? new Date(ev.start_at).toISOString() : undefined,
        endDate: ev.end_at ? new Date(ev.end_at).toISOString() : undefined,
        eventAttendanceMode: ev.delivery_mode === 'online'
          ? 'https://schema.org/OnlineEventAttendanceMode'
          : 'https://schema.org/OfflineEventAttendanceMode',
        eventStatus: ev.status === 'cancelled'
          ? 'https://schema.org/EventCancelled'
          : 'https://schema.org/EventScheduled',
        image: [imgUrl],
        location: locationSchema,
        organizer: {
          '@type': 'Organization',
          name: 'SPOUZY',
          url: SITE_URL
        },
        ...(ev.speaker_name ? { performer: { '@type': 'Person', name: ev.speaker_name } } : {}),
        offers: {
          '@type': 'Offer',
          url: canonical,
          price: ev.is_free ? '0' : String((ev.price_minor || 0) / 100),
          priceCurrency: ev.currency || 'INR',
          availability: ev.status === 'cancelled'
            ? 'https://schema.org/Discontinued'
            : 'https://schema.org/InStock'
        }
      };

      const safeLd = JSON.stringify(ldJson).replace(/<\//g, '<\\/');
      html = html.replace('</head>', `  <script type="application/ld+json">${safeLd}</script>\n</head>`);

      res.setHeader('Cache-Control', 'no-cache');
      return res.type('text/html').send(html);
    } catch (e) {
      return next();
    }
  };
}

module.exports = { redirects, robots, sitemap, invalidateSitemapCache, eventPage, isMainHost };
