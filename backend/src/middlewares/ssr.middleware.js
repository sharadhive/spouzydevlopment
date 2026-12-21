/**
 * Server-side rendering of database content into the public pages.
 *
 * The website pages load some of their content from /api after they open (blog articles, FAQs).
 * Google runs that JavaScript, but AI search crawlers (ChatGPT, Claude, Perplexity) do not, and
 * visitors on slow phones see empty boxes first. So for these pages the server writes the same
 * content into the HTML before sending it. The page scripts still run afterwards as before
 * (popups, sharing links, the sliding banner), so nothing changes for visitors.
 *
 *   /blog/<slug>   one article, with its own title, description, canonical address and Article data
 *   /blog          the article cards
 *   /              the homepage questions (+ FAQPage data)
 *   service pages  the questions ticked for that page in the admin (+ FAQPage data)
 *   /faq           the list of questions by topic (answers stay one-at-a-time, as designed)
 *
 * Old addresses /blog?article=<slug> move permanently (301) to /blog/<slug>.
 * Pages are kept in memory for 2 minutes; if the database cannot be reached the normal page is sent.
 */
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { SITE_URL } = require('../config/seo');
const { resolveImage } = require('../config/media-paths');
const { isMainHost } = require('./seo.middleware');

const TTL_MS = 2 * 60 * 1000;
const MAX_ENTRIES = 300;
const cache = new Map();

function cached(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  if (hit) cache.delete(key);
  return null;
}
function remember(key, value) {
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { ...value, at: Date.now() });
}
function clearCache() { cache.clear(); }

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"');
}
function plainText(html) {
  return decodeEntities(String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/(p|li|div|h\d)>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj).replace(/<\//g, '<\\/')}</script>`;
}
/** Same rule as the page scripts: only site images, uploaded media or full web addresses */
function safeImg(src) {
  const v = String(src || '').trim();
  return /^(https?:\/\/|\/|image\/|media\/)/i.test(v) && !/^javascript:/i.test(v) ? v : '';
}
function absImg(src) {
  const raw = safeImg(src);
  if (!raw) return '';
  const res = resolveImage(raw);
  if (res.kind === 'external') return raw;
  return `${SITE_URL}/${raw.replace(/^\/+/, '')}`;
}
function dateText(v) {
  if (!v) return '';
  try { return new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }); } catch (e) { return ''; }
}
function readMinutes(html) {
  const words = plainText(html).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
function isBot(req) {
  return /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|lighthouse|headless/i.test(String(req.get('user-agent') || ''));
}

/** Page templates, re-read only when the file changes */
const templates = new Map();
function template(file) {
  let stat;
  try { stat = fs.statSync(file); } catch (e) { return null; }
  const hit = templates.get(file);
  if (hit && hit.mtime === stat.mtimeMs) return hit.html;
  const html = fs.readFileSync(file, 'utf8');
  templates.set(file, { mtime: stat.mtimeMs, html });
  return html;
}

/** Index of the tag that closes the element opened at `start` (same tag name, nesting counted) */
function closingIndex(html, start, tag) {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  re.lastIndex = start;
  let depth = 0;
  let m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}
/** Replace the inner HTML of the first element whose opening tag matches `openRe` */
function replaceInner(html, openRe, tag, inner, openTagFn) {
  const m = openRe.exec(html);
  if (!m) return html;
  const close = closingIndex(html, m.index, tag);
  if (close < 0) return html;
  const openTag = openTagFn ? openTagFn(m[0]) : m[0];
  return html.slice(0, m.index) + openTag + inner + html.slice(close);
}

function setHead(html, { title, description, canonical, ogType, image }) {
  const rep = (re, value) => { html = html.replace(re, value); };
  if (title) {
    rep(/<title>[\s\S]*?<\/title>/i, `<title>${esc(title)}</title>`);
    rep(/(<meta\s+property="og:title"\s+content=")[^"]*(")/i, `$1${esc(title)}$2`);
    rep(/(<meta\s+name="twitter:title"\s+content=")[^"]*(")/i, `$1${esc(title)}$2`);
  }
  if (description) {
    rep(/(<meta\s+name="description"\s+content=")[^"]*(")/i, `$1${esc(description)}$2`);
    rep(/(<meta\s+property="og:description"\s+content=")[^"]*(")/i, `$1${esc(description)}$2`);
    rep(/(<meta\s+name="twitter:description"\s+content=")[^"]*(")/i, `$1${esc(description)}$2`);
  }
  if (canonical) {
    rep(/(<link\s+rel="canonical"\s+href=")[^"]*(")/i, `$1${esc(canonical)}$2`);
    rep(/(<meta\s+property="og:url"\s+content=")[^"]*(")/i, `$1${esc(canonical)}$2`);
  }
  if (ogType) rep(/(<meta\s+property="og:type"\s+content=")[^"]*(")/i, `$1${esc(ogType)}$2`);
  if (image) {
    rep(/(<meta\s+property="og:image"\s+content=")[^"]*(")/i, `$1${esc(image)}$2`);
    rep(/(<meta\s+name="twitter:image"\s+content=")[^"]*(")/i, `$1${esc(image)}$2`);
  }
  return html;
}

function send(res, entry) {
  res.status(entry.status || 200);
  if (entry.noindex) res.set('X-Robots-Tag', 'noindex');
  res.set('Cache-Control', 'no-cache');
  return res.type('text/html').send(entry.html);
}

// ---------------------------------------------------------------------------
// Blog
// ---------------------------------------------------------------------------
const articleHref = slug => '/blog/' + encodeURIComponent(slug);

/** The same card the blog script draws (js/spouzy-blog.js cardHtml), with the new address */
function cardHtml(a) {
  const img = safeImg(a.thumbnail_image) || safeImg(a.banner_image) || safeImg(a.cover_image);
  const mark = esc((a.title || 'S').trim().charAt(0).toUpperCase());
  const cat = a.category && a.category.name ? a.category.name : '';
  const meta = [cat, a.published_at ? dateText(a.published_at) : '', readMinutes(a.body_html) + ' min read'].filter(Boolean).join(' · ');
  const href = articleHref(a.slug);
  return '<article class="sp-blog-card" data-blog-slug="' + esc(a.slug) + '">' +
    '<a class="sp-blog-card-media' + (img ? '' : ' is-art') + '" href="' + href + '" tabindex="-1" aria-hidden="true" data-mark="' + mark + '">' +
      (img ? '<img src="' + esc(img) + '" alt="" loading="lazy" decoding="async" data-guard>' : '<span class="sp-blog-art-mark">' + mark + '</span>') +
    '</a>' +
    '<div class="sp-blog-card-body">' +
      '<p class="sp-blog-card-meta">' + esc(meta) + '</p>' +
      '<h2 class="sp-blog-card-title"><a href="' + href + '">' + esc(a.title) + '</a></h2>' +
      '<p class="sp-blog-card-text">' + esc(a.excerpt) + '</p>' +
      '<a class="sp-blog-card-link" href="' + href + '">Read article <span aria-hidden="true">↗</span></a>' +
    '</div></article>';
}

function publishedArticles(limit) {
  const { BlogArticle, BlogCategory } = require('../models');
  return BlogArticle.findAll({
    where: { is_published: true },
    include: [{ model: BlogCategory, as: 'category' }],
    order: [['published_at', 'DESC'], ['id', 'DESC']],
    limit
  });
}

/** An article whose address is also a full guide page (e.g. before-a-shared-decision) points Google to that page */
function guidePageFor(websitePath, slug) {
  return /^[a-z0-9][a-z0-9-]*$/.test(slug) && fs.existsSync(path.join(websitePath, slug + '.htm')) ? `${SITE_URL}/${slug}` : null;
}

/** Cards on /blog: database articles first (as the script does). A guide card already written in the page for
 *  the same address is marked with the article's slug, so neither the server nor the script adds a second card. */
async function renderBlogList(html) {
  const articles = await publishedArticles(60);
  if (!articles.length) return null;
  const linked = new Set();
  html = html.replace(/<article class="sp-blog-card">(\s*<a class="sp-blog-card-media[^"]*" href=")([a-z0-9-]+)(")/g, (all, mid, href, end) => {
    if (!articles.some(a => a.slug === href)) return all;
    linked.add(href);
    return '<article class="sp-blog-card" data-blog-slug="' + esc(href) + '">' + mid + href + end;
  });
  const cards = articles.filter(a => !linked.has(a.slug)).map(cardHtml).join('');
  return html.replace('<div class="sp-blog-grid" data-blog-grid>', '<div class="sp-blog-grid" data-blog-grid>' + cards);
}

async function renderArticle(websitePath, tpl, a, more) {
  const cat = a.category && a.category.name ? a.category.name : '';
  const own = `${SITE_URL}${articleHref(a.slug)}`;
  const canonical = guidePageFor(websitePath, a.slug) || own;
  const image = absImg(a.banner_image) || absImg(a.thumbnail_image) || absImg(a.cover_image);
  const title = `${a.title} | SPOUZY Blog`;
  const description = plainText(a.excerpt).slice(0, 300) || plainText(a.body_html).slice(0, 160);
  const author = a.author_name || 'SPOUZY';
  const isOrg = /spouzy|psg|problem solver|editorial|advisory|team/i.test(author);

  // Relative links in the page (css/…, js/…, image/…) must keep working one folder deeper
  let html = tpl.replace(/<head>/i, '<head>\n    <base href="/">');
  html = setHead(html, { title, description, canonical, ogType: 'article', image });

  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
          { '@type': 'ListItem', position: 3, name: a.title, item: own }
        ]
      },
      {
        '@type': 'BlogPosting',
        '@id': `${own}#article`,
        headline: String(a.title || '').slice(0, 110),
        description,
        ...(image ? { image: [image] } : {}),
        datePublished: a.published_at ? new Date(a.published_at).toISOString() : undefined,
        dateModified: a.updatedAt ? new Date(a.updatedAt).toISOString() : undefined,
        author: { '@type': isOrg ? 'Organization' : 'Person', name: author },
        publisher: { '@type': 'Organization', name: 'SPOUZY', url: `${SITE_URL}/`, logo: { '@type': 'ImageObject', url: `${SITE_URL}/image/logo.png` } },
        mainEntityOfPage: canonical,
        ...(cat ? { articleSection: cat } : {}),
        inLanguage: 'en-IN',
        wordCount: plainText(a.body_html).split(/\s+/).filter(Boolean).length
      }
    ]
  };
  // the page's own breadcrumb data is replaced by the article's
  html = html.replace(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@graph":\[\{"@type":"BreadcrumbList"[\s\S]*?<\/script>/, jsonLd(graph));
  if (!html.includes('"BlogPosting"')) html = html.replace('</head>', `    ${jsonLd(graph)}\n</head>`);

  html = html.replace(/<body class="([^"]*)"/, (m, c) => `<body class="${c} sp-blog-reading"`);

  const heading = '<p><a href="blog" class="sp-blog-back">Blog</a>' + (cat ? ' · ' + esc(cat) : '') + '</p><h1>' + esc(a.title) + '</h1><p>' + esc(a.excerpt) + '</p>';
  html = replaceInner(html, /<div class="guide-heading">/, 'div', heading);
  const banner = safeImg(a.banner_image);
  if (banner) {
    const hero = '<figure class="sp-blog-hero" data-mark="' + esc((a.title || 'S').charAt(0).toUpperCase()) + '"><img src="' + esc(banner) + '" alt="' + esc(a.alt_text || a.title) + '" decoding="async" fetchpriority="high" data-guard></figure>';
    const m = /<div class="guide-heading">/.exec(html);
    const close = m ? closingIndex(html, m.index, 'div') : -1;
    if (close >= 0) html = html.slice(0, close + 6) + hero + html.slice(close + 6);
  }

  const cover = safeImg(a.cover_image);
  const when = dateText(a.published_at);
  const moreCards = more.map(cardHtml).join('');
  const body =
    '<p class="sp-blog-byline">' + esc(author) + (when ? ' · <time datetime="' + esc(new Date(a.published_at).toISOString().slice(0, 10)) + '">' + esc(when) + '</time>' : '') + ' · ' + readMinutes(a.body_html) + ' min read</p>' +
    (cover ? '<img class="sp-blog-cover" src="' + esc(cover) + '" alt="' + esc(a.alt_text || a.title) + '" data-guard>' : '') +
    '<article class="sp-blog-article">' + (a.body_html || '') + '</article>' +
    '<div class="guide-actions"><a class="guide-action" href="blog">← All articles</a><a class="guide-action" href="book-appointment?type=free">Book a free consultation ↗</a></div>' +
    '<section class="sp-blog-more"' + (moreCards ? '' : ' hidden') + '><h2>More to read</h2><div class="sp-blog-grid" data-more-grid>' + moreCards + '</div></section>';
  html = replaceInner(html, /<div class="guide-body" data-blog-list>/, 'div', body,
    () => `<div class="guide-body" data-blog-list data-blog-ssr="article" data-blog-slug="${esc(a.slug)}">`);
  return html;
}

/** /blog?article=<slug> (and blog.htm?article=…) → /blog/<slug>, one permanent move */
function blogLegacyRedirect(req, res, next) {
  if ((req.method === 'GET' || req.method === 'HEAD') && /^\/blog(\.html?)?\/?$/i.test(req.path) && req.query && req.query.article) {
    const slug = String(req.query.article).trim();
    if (/^[A-Za-z0-9][A-Za-z0-9-]{0,190}$/.test(slug)) return res.redirect(301, articleHref(slug));
  }
  return next();
}

/** /blog/<slug> */
function blogArticle(websitePath) {
  const file = path.join(websitePath, 'blog.htm');
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const slug = String(req.params.slug || '');
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{0,190}$/.test(slug)) return next();
    const tpl = template(file);
    if (!tpl) return next();
    const noindexHost = !isMainHost(req);
    try {
      const { BlogArticle, BlogCategory } = require('../models');
      let a = await BlogArticle.findOne({ where: { slug, is_published: true }, include: [{ model: BlogCategory, as: 'category' }] });
      if (!a) {
        const { RENAMED_BLOG_SLUGS } = require('../config/wording-updates');
        if (RENAMED_BLOG_SLUGS[slug]) return res.redirect(301, articleHref(RENAMED_BLOG_SLUGS[slug]));
      }
      if (!a) {
        // Not (or no longer) published: the blog list with a note, status 404, kept out of search results
        let html = tpl.replace(/<head>/i, '<head>\n    <base href="/">');
        html = html.replace(/<div class="guide-body" data-blog-list>/, '<div class="guide-body" data-blog-list><p class="sp-blog-missing">This article is not available any more. Here are our other articles.</p>');
        const list = await renderBlogList(html);
        return send(res, { html: list || html, status: 404, noindex: true });
      }
      if (req.method === 'GET' && !isBot(req)) a.increment('view_count').catch(() => {});

      const key = 'article:' + slug;
      const hit = cached(key);
      if (hit) return send(res, { ...hit, noindex: noindexHost });
      const more = (await publishedArticles(4)).filter(x => x.id !== a.id).slice(0, 3);
      const html = await renderArticle(websitePath, tpl, a, more);
      remember(key, { html });
      return send(res, { html, noindex: noindexHost });
    } catch (e) {
      // database not reachable: the page draws the article itself from /api, as before
      return send(res, { html: tpl.replace(/<head>/i, '<head>\n    <base href="/">'), noindex: noindexHost });
    }
  };
}

// ---------------------------------------------------------------------------
// FAQs
// ---------------------------------------------------------------------------
/** The same question markup the FAQ script draws (js/spouzy-faqs.js item) */
function faqItem(f, open) {
  return '<details class="sp-faq-item" id="faq-' + f.id + '"' + (open ? ' open' : '') + '>' +
    '<summary><span class="sp-faq-q">' + esc(f.question) + '</span><span class="sp-faq-toggle" aria-hidden="true"></span></summary>' +
    '<div class="sp-faq-answer">' + (f.answer_html || '') + '</div></details>';
}
function faqPageLd(items) {
  return jsonLd({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(f => ({
      '@type': 'Question',
      name: plainText(f.question),
      acceptedAnswer: { '@type': 'Answer', text: plainText(f.answer_html) }
    }))
  });
}

async function renderHomeFaqs(html) {
  const faq = require('../services/faq.service');
  const { items } = await faq.listPublic('home');
  if (!items.length) return html; // keep the questions written in the page
  const inner = items.map(f => faqItem(f)).join('') +
    '<p class="sp-home-faq-more"><a href="faq#spFaqSection">More questions and answers ↗</a></p>';
  html = replaceInner(html, /<div data-faq-list="home"[^>]*>/, 'div', inner,
    open => open.replace(/^<div /, '<div class="sp-home-faqs" '));
  if (!html.includes('"FAQPage"')) html = html.replace('</head>', `    ${faqPageLd(items)}\n</head>`);
  return html;
}

async function renderServiceFaqs(html) {
  const m = /<section class="sp-page-faqs" data-faq-page="([a-z0-9-]+)"[^>]*>/.exec(html);
  if (!m) return html;
  const faq = require('../services/faq.service');
  const { items, total } = await faq.listPublic(m[1]);
  if (!items.length) return html; // the box stays hidden, as before
  const first = items.slice(0, 8);
  html = html.replace(m[0], m[0].replace(/\shidden(?=[\s>])/, ''));
  html = replaceInner(html, /<div class="sp-page-faq-list">/, 'div', first.map((f, i) => faqItem(f, i === 0)).join(''));
  if (total > first.length) {
    html = html.replace(/(<p class="sp-page-faq-more"><a [^>]*>)See all FAQs ↗(<\/a>)/, `$1See all ${total} questions ↗$2`);
  }
  if (!html.includes('"FAQPage"')) html = html.replace('</head>', `    ${faqPageLd(first)}\n</head>`);
  return html;
}

/** /faq: every question by topic, in the page (answers open one at a time, as designed) */
async function renderFaqIndex(html) {
  const faq = require('../services/faq.service');
  const { items } = await faq.listPublic('');
  if (!items.length) return html;
  const topics = new Map();
  items.forEach(f => {
    const t = f.category || 'General';
    if (!topics.has(t)) topics.set(t, []);
    topics.get(t).push(f);
  });
  const index = '<div class="sp-faq-index"><h3>All questions by topic</h3>' +
    [...topics.entries()].map(([t, list]) =>
      '<h4>' + esc(t) + '</h4><ul>' + list.map(f => '<li><a href="faq#faq-' + f.id + '">' + esc(f.question) + '</a></li>').join('') + '</ul>'
    ).join('') + '</div>';
  const m = /<div id="spFaqSection"[^>]*>/.exec(html);
  if (!m) return html;
  const close = closingIndex(html, m.index, 'div');
  if (close < 0) return html;
  return html.slice(0, close) + index + html.slice(close);
}

// ---------------------------------------------------------------------------
// Pages: /, /blog, /faq and the "What We Do" pages
// ---------------------------------------------------------------------------
const MARKERS = /data-faq-list="home"|data-faq-page="|id="spFaqSection"|data-blog-list/;

function pages(websitePath) {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = /^\/([a-z0-9][a-z0-9-]*)?$/i.exec(req.path);
    if (!m) return next();
    const name = m[1] ? m[1].toLowerCase() : 'index';
    const tpl = template(path.join(websitePath, name + '.htm'));
    if (!tpl || !MARKERS.test(tpl)) return next();

    const key = 'page:' + name;
    const hit = cached(key);
    if (hit) return send(res, hit);
    try {
      let html = tpl;
      if (html.includes('data-faq-list="home"')) html = await renderHomeFaqs(html);
      if (html.includes('data-faq-page="')) html = await renderServiceFaqs(html);
      if (html.includes('id="spFaqSection"')) html = await renderFaqIndex(html);
      if (html.includes('data-blog-list')) html = (await renderBlogList(html)) || html;
      remember(key, { html });
      return send(res, { html });
    } catch (e) {
      return next(); // database not reachable: the normal page, filled by its scripts as before
    }
  };
}

module.exports = { blogLegacyRedirect, blogArticle, pages, clearCache, articleHref };
