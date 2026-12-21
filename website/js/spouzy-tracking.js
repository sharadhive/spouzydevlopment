/**
 * SPOUZY Tracking & Ads loader
 * The administrator switches tools on and enters their IDs in Admin → Settings & Drivers → Tracking & Ads.
 * This file then, on every page:
 *   1. Remembers where the visitor came from (ad campaign, search, social) in a first-party cookie (sp_src),
 *      so bookings, enquiries, accounts and orders show their source in the admin panel.
 *   2. Asks the visitor first (cookie banner) when the administrator wants that, and loads
 *      Google Analytics 4, Google Ads, Meta Pixel, Microsoft Clarity and Google Tag Manager only after "Accept".
 *   3. Reports the important moments (booking, payment, enquiry, sign-up, order, WhatsApp and call clicks)
 *      to the switched-on tools. Never names, emails, phone numbers or health details.
 * Public helpers: window.SpouzyTracking.track(name, params), .openConsent(), .consent()
 */
(function () {
  'use strict';
  if (window.SpouzyTracking) return;

  var API = '/api';
  var CONSENT_KEY = 'spouzy_consent_v1';
  var CONSENT_DAYS = 180;
  var SRC_COOKIE = 'sp_src';
  var SRC_DAYS = 90;
  var PENDING_CLICK = 'spouzy_pending_click';
  var AMOUNTS = 'spouzy_conv_amounts';
  var OWN_HOST = String(location.hostname || '').replace(/^www\./, '');
  var PAGE = (location.pathname.split('/').pop() || '/').toLowerCase();

  var cfg = null;            // public config from the backend
  var loaded = false;        // tags injected
  var queue = [];            // events waiting for the config / the visitor's choice
  var choice = readChoice(); // 'granted' | 'denied' | null

  // ------------------------------------------------------------------ storage helpers
  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  function ssGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
  function ssDel(k) { try { window.sessionStorage.removeItem(k); } catch (e) { /* storage blocked */ } }

  function readChoice() {
    try {
      var c = JSON.parse(lsGet(CONSENT_KEY) || 'null');
      if (c && (c.a === 'granted' || c.a === 'denied') && Date.now() - (c.t || 0) < CONSENT_DAYS * 86400000) return c.a;
    } catch (e) { /* ignore */ }
    return null;
  }

  function getCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]*)'));
    return m ? m[1] : null;
  }
  function setCookie(name, value, days) {
    var c = name + '=' + value + '; path=/; max-age=' + Math.round(days * 86400) + '; SameSite=Lax';
    if (location.protocol === 'https:') c += '; Secure';
    document.cookie = c;
  }

  function b64urlEncode(obj) {
    var s = btoa(unescape(encodeURIComponent(JSON.stringify(obj))));
    return s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(s) {
    try {
      s = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
      while (s.length % 4) s += '=';
      return JSON.parse(decodeURIComponent(escape(atob(s))));
    } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ 1. where the visitor came from
  function cut(v, n) { return String(v == null ? '' : v).replace(/[<>"`\u0000-\u001f]/g, '').trim().slice(0, n); }

  function adsAllowed() { return !!cfg && (!cfg.consent || choice === 'granted'); }

  function readSource() { return b64urlDecode(getCookie(SRC_COOKIE)) || {}; }
  function writeSource(src) { if (src && (src.f || src.l)) setCookie(SRC_COOKIE, b64urlEncode(src), SRC_DAYS); }

  function captureSource() {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { return; }
    var t = {
      s: cut(q.get('utm_source'), 100), m: cut(q.get('utm_medium'), 100), c: cut(q.get('utm_campaign'), 150),
      t: cut(q.get('utm_term'), 150), n: cut(q.get('utm_content'), 150),
      p: cut(location.pathname, 200), at: Math.floor(Date.now() / 1000)
    };
    var types = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'];
    var click = null;
    for (var i = 0; i < types.length; i++) {
      var v = q.get(types[i]);
      if (v) { click = { k: types[i], i: cut(v, 255).replace(/[^A-Za-z0-9_\-.~]/g, '') }; break; }
    }
    var ref = '';
    try { if (document.referrer) ref = new URL(document.referrer).hostname.replace(/^www\./, ''); } catch (e) { ref = ''; }
    if (ref && ref !== OWN_HOST) t.r = cut(ref, 150);

    var src = readSource();
    var isNew = !!(t.s || t.m || t.c || click || t.r);
    if (!isNew) {
      if (!src.f) { src.f = { p: t.p, at: t.at }; src.l = src.f; writeSource(src); }
      return;
    }
    Object.keys(t).forEach(function (k) { if (t[k] === '') delete t[k]; });
    if (click) {
      // ad click IDs are kept only once the visitor accepts (or when no banner is used)
      ssSet(PENDING_CLICK, JSON.stringify({ k: click.k, i: click.i, at: t.at }));
    }
    src.l = t;
    if (!src.f) src.f = t;
    writeSource(src);
  }

  function applyPendingClick() {
    var pending = null;
    try { pending = JSON.parse(ssGet(PENDING_CLICK) || 'null'); } catch (e) { pending = null; }
    if (!pending || !pending.k) return;
    var src = readSource();
    if (src.l && src.l.at === pending.at) { src.l.k = pending.k; src.l.i = pending.i; }
    if (src.f && src.f.at === pending.at) { src.f.k = pending.k; src.f.i = pending.i; }
    writeSource(src);
    ssDel(PENDING_CLICK);
  }

  function dropClickIds() {
    ssDel(PENDING_CLICK);
    var src = readSource();
    ['f', 'l'].forEach(function (k) { if (src[k]) { delete src[k].k; delete src[k].i; } });
    writeSource(src);
  }

  // ------------------------------------------------------------------ 2. loading the tools
  function addScript(src, attrs) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    if (attrs) Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    (document.head || document.documentElement).appendChild(s);
    return s;
  }

  // the page address without personal bits (emails, codes, references); campaign tags stay
  function cleanUrl() {
    try {
      var u = new URL(location.href);
      var keep = /^(utm_(source|medium|campaign|term|content|id)|gclid|gbraid|wbraid|fbclid|msclkid)$/;
      Array.from(u.searchParams.keys()).forEach(function (k) { if (!keep.test(k)) u.searchParams.delete(k); });
      u.hash = '';
      return u.toString();
    } catch (e) { return location.origin + location.pathname; }
  }

  function gtag() { window.dataLayer = window.dataLayer || []; window.dataLayer.push(arguments); }

  // private pages (account, sign-up, cart, bill, booking...): Clarity never records them, and when the
  // administrator wishes, ad tags stay off there too (their conversions are then sent on the next page)
  function isPrivatePage() {
    var list = (cfg && cfg.private) || [];
    var path = location.pathname.replace(/^\/+/, '').toLowerCase();
    var bare = PAGE.replace(/\.html?$/, '');
    for (var i = 0; i < list.length; i++) {
      var s = String(list[i]).toLowerCase();
      if (s === PAGE || s === path || s.replace(/\.html?$/, '') === bare) return true;
    }
    return false;
  }
  // Pages about sensitive services (medical and sexual health, harassment): advertising tools
  // (Google Ads, Meta Pixel, Tag Manager) never load here, as the Privacy Policy promises (section 10).
  // Their conversions wait for the next ordinary page. Add a page name here to protect it too.
  var SENSITIVE_PAGES = ['intimate-health-care', 'womens-mens-health-clinic', 'doctor-consultation', 'treatment', 'posh-harassment-support'];
  function isSensitivePage() { return SENSITIVE_PAGES.indexOf(PAGE.replace(/\.html?$/, '')) !== -1; }
  function adsHere() { return !!cfg && !isSensitivePage() && (cfg.adsOnPrivate !== false || !isPrivatePage()); }

  var MASK_SEL = '#spChat, .sp-chat, .sp-sc-panel, form, input, textarea, select, [data-private], .sp-account, .sp-modal, .sp-code-input';
  function maskIn(root) {
    try {
      if (root.matches && root.matches(MASK_SEL)) root.setAttribute('data-clarity-mask', 'True');
      if (root.querySelectorAll) root.querySelectorAll(MASK_SEL).forEach(function (el) { el.setAttribute('data-clarity-mask', 'True'); });
    } catch (e) { /* ignore */ }
  }
  function maskPrivateAreas() {
    // Clarity: never record what is typed or shown in the chat, forms, pop-ups and account areas,
    // including the ones the page adds later (chat window, booking pop-up)
    var run = function () {
      maskIn(document);
      if (window.MutationObserver && document.body) {
        new MutationObserver(function (list) {
          list.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) maskIn(n); }); });
        }).observe(document.body, { childList: true, subtree: true });
      }
    };
    if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
  }

  function loadTools() {
    if (loaded || !cfg) return;
    loaded = true;
    var google = cfg.ga4 || cfg.gads || cfg.gtm;

    if (google) {
      window.dataLayer = window.dataLayer || [];
      gtag('consent', 'default', {
        ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted',
        ad_personalization: 'denied' // health services may not use remarketing audiences
      });
      gtag('set', 'allow_ad_personalization_signals', false);
      gtag('set', 'url_passthrough', false);
    }
    if (cfg.gtm && adsHere()) {
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      addScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(cfg.gtm));
    }
    var gadsHere = cfg.gads && adsHere();
    if (cfg.ga4 || gadsHere) {
      addScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(cfg.ga4 || cfg.gads.id));
      gtag('js', new Date());
      if (cfg.ga4) gtag('config', cfg.ga4, { page_location: cleanUrl(), allow_google_signals: false, allow_ad_personalization_signals: false });
      if (gadsHere) gtag('config', cfg.gads.id, { page_location: cleanUrl(), allow_ad_personalization_signals: false });
    }
    if (cfg.meta && adsHere()) {
      /* Meta Pixel base code */
      (function (f, b, e, v, n, t, s) {
        if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
        t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
      })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('set', 'autoConfig', false, cfg.meta); // no automatic reading of buttons and page text
      window.fbq('init', cfg.meta);
      window.fbq('track', 'PageView');
    }
    if (cfg.clarity && !isPrivatePage()) {
      maskPrivateAreas();
      window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
      addScript('https://www.clarity.ms/tag/' + encodeURIComponent(cfg.clarity));
      window.clarity('consent');
    }
    if (adsHere()) sendDeferred();
    flush();
  }

  // ------------------------------------------------------------------ 3. events
  var EVENTS = {
    booking: { ga: 'book_appointment', meta: 'Schedule', label: 'booking' },
    payment: { ga: 'purchase', meta: 'Purchase', label: 'payment' },
    order: { ga: 'begin_checkout', meta: 'InitiateCheckout', label: null },
    lead: { ga: 'generate_lead', meta: 'Lead', label: 'lead' },
    signup: { ga: 'sign_up', meta: 'CompleteRegistration', label: 'signup' },
    whatsapp: { ga: 'whatsapp_click', meta: 'Contact', label: 'whatsapp' },
    call: { ga: 'call_click', meta: 'Contact', label: 'call' }
  };

  // parts: { analytics: true, ads: true }. Ads parts on a private page (ads off there) wait for the next page.
  function send(name, p, parts) {
    var e = EVENTS[name];
    if (!e) return;
    parts = parts || { analytics: true, ads: true };
    var value = Number(p.value) > 0 ? Math.round(Number(p.value) * 100) / 100 : 0;
    var ga = { currency: 'INR' };
    if (value) ga.value = value;
    if (p.ref) ga.transaction_id = String(p.ref).slice(0, 60);
    if (name === 'signup') ga.method = 'email';
    if (parts.analytics) {
      if (cfg.ga4) gtag('event', e.ga, Object.assign({ send_to: cfg.ga4 }, ga));
      if (window.clarity && cfg.clarity && !isPrivatePage()) window.clarity('event', name);
    }
    if (!parts.ads) return;
    if (!adsHere()) { deferAds(name, p); return; }
    if (cfg.gads && e.label && cfg.gads.labels && cfg.gads.labels[e.label]) {
      gtag('event', 'conversion', Object.assign({ send_to: cfg.gads.id + '/' + cfg.gads.labels[e.label] }, ga));
    }
    if (cfg.gtm) window.dataLayer.push(Object.assign({ event: 'spouzy_' + name }, ga));
    if (cfg.meta && window.fbq) {
      var m = {};
      if (value) { m.value = value; m.currency = 'INR'; }
      window.fbq('track', e.meta, m);
    }
  }

  var DEFERRED = 'spouzy_deferred_ads';
  function deferAds(name, p) {
    var list = [];
    try { list = JSON.parse(ssGet(DEFERRED) || '[]') || []; } catch (e) { list = []; }
    list.push([name, { value: p.value || 0, ref: p.ref || '' }]);
    ssSet(DEFERRED, JSON.stringify(list.slice(-10)));
  }
  function sendDeferred() {
    var list = [];
    try { list = JSON.parse(ssGet(DEFERRED) || '[]') || []; } catch (e) { list = []; }
    ssDel(DEFERRED);
    list.forEach(function (x) { try { send(x[0], x[1] || {}, { ads: true }); } catch (e) { /* ignore */ } });
  }

  function flush() {
    if (!cfg) return;
    if (cfg.consent && choice !== 'granted') { if (choice === 'denied') queue = []; return; }
    if (!loaded) return;
    var q = queue; queue = [];
    q.forEach(function (x) { try { send(x[0], x[1]); } catch (e) { /* never break the page */ } });
  }

  function track(name, params) {
    if (!EVENTS[name]) return;
    queue.push([name, params || {}]);
    if (queue.length > 30) queue.shift();
    flush();
  }

  // remember the amount of a booking / order so the payment can report its value
  function rememberAmount(ref, value) {
    if (!(value > 0)) return;
    var m = {};
    try { m = JSON.parse(ssGet(AMOUNTS) || '{}') || {}; } catch (e) { m = {}; }
    if (ref) m[String(ref)] = value;
    m.__last = value; // the payment screen that follows may not repeat the reference
    ssSet(AMOUNTS, JSON.stringify(m));
  }
  function amountOf(ref) {
    try { return (JSON.parse(ssGet(AMOUNTS) || '{}') || {})[String(ref)] || 0; } catch (e) { return 0; }
  }

  // ------------------------------------------------------------------ conversions from the site's own API calls
  function apiPath(input) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      var u = new URL(url, location.href);
      if (u.origin !== location.origin) return null;
      return u.pathname.indexOf(API + '/') === 0 ? u.pathname.slice(API.length) : null;
    } catch (e) { return null; }
  }

  function bodyJson(init) {
    try { return init && typeof init.body === 'string' ? JSON.parse(init.body) : {}; } catch (e) { return {}; }
  }

  function onApiSuccess(path, status, json, reqBody) {
    var d = (json && json.data !== undefined) ? json.data : json || {};
    if (/^\/appointments(\/book)?\/?$/.test(path)) {
      var amount = d && d.payment && d.payment.required ? Number(d.payment.amountInr) || 0 : 0;
      rememberAmount(d && d.referenceNo, amount);
      track('booking', { value: amount, ref: d && d.referenceNo });
    } else if (/^\/enquiries\/?$/.test(path)) {
      if (!(json && json.duplicate)) track('lead', {});
    } else if (/^\/auth\/customer\/register(\/verify)?\/?$/.test(path)) {
      if (status === 201) track('signup', {});
    } else if (/^\/customer\/checkout\/?$/.test(path)) {
      var o = d && d.order ? d.order : {};
      var total = parseFloat(String(o.total_inr == null ? '' : o.total_inr).replace(/[^\d.]/g, '')) || (o.total_minor ? o.total_minor / 100 : 0);
      rememberAmount(o.order_no, total);
      track('order', { value: total, ref: o.order_no });
    } else if (/^\/payments\/verify\/?$/.test(path)) {
      if (json && json.success !== false && !json.alreadyPaid) {
        var ref = reqBody.orderReference || reqBody.appointmentReference || '';
        track('payment', { value: amountOf(ref) || amountOf('__last'), ref: ref || undefined });
      }
    }
  }

  function watchFetch() {
    if (!window.fetch || window.fetch.__spouzyTracked) return;
    var original = window.fetch;
    var wrapped = function (input, init) {
      var p = original.apply(this, arguments);
      try {
        var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        var path = method === 'POST' ? apiPath(input) : null;
        if (path && /^\/(appointments|enquiries|auth\/customer\/register|customer\/checkout|payments\/verify)/.test(path)) {
          var reqBody = bodyJson(init);
          p.then(function (res) {
            if (!res || !res.ok) return;
            var status = res.status;
            res.clone().json().then(function (json) { onApiSuccess(path, status, json, reqBody); }).catch(function () { /* not JSON */ });
          }).catch(function () { /* network error: nothing to report */ });
        }
      } catch (e) { /* never break the request */ }
      return p;
    };
    wrapped.__spouzyTracked = true;
    window.fetch = wrapped;
  }

  // Chat and call buttons anywhere on the site. The "whatsapp" goal now means "chat opened":
  // SPOUZY Secure Chat links (and any old WhatsApp link) count as a chat started from an ad.
  function watchClicks() {
    document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (!a) return;
      var href = String(a.getAttribute('href') || '');
      if (/^tel:/i.test(href)) track('call', {});
      else if (/(^https?:\/\/)?(wa\.me|api\.whatsapp\.com|web\.whatsapp\.com)\//i.test(href) || /^whatsapp:/i.test(href)) track('whatsapp', {});
    }, true);
    if (window.open && !window.open.__spouzyTracked) {
      var open = window.open;
      var w = function (url) {
        try { if (/(wa\.me|whatsapp\.com)\//i.test(String(url || ''))) track('whatsapp', {}); } catch (e) { /* ignore */ }
        return open.apply(this, arguments);
      };
      w.__spouzyTracked = true;
      window.open = w;
    }
  }

  // ------------------------------------------------------------------ cookie banner
  function anyTool() { return !!(cfg && (cfg.ga4 || cfg.gads || cfg.meta || cfg.clarity || cfg.gtm)); }

  function decide(value) {
    choice = value;
    lsSet(CONSENT_KEY, JSON.stringify({ a: value, t: Date.now() }));
    hideBanner();
    if (value === 'granted') {
      applyPendingClick();
      if (loaded) {
        // the visitor declined earlier on this page and now accepts
        try { if (window.dataLayer) gtag('consent', 'update', { ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied' }); } catch (e) { /* ignore */ }
        try { if (window.fbq) window.fbq('consent', 'grant'); } catch (e) { /* ignore */ }
        try { if (window.clarity) window.clarity('consent'); } catch (e) { /* ignore */ }
        flush();
      } else loadTools();
    }
    else {
      dropClickIds();
      queue = [];
      if (loaded) {
        // tools already running on this page: tell them to stop using cookies
        try { if (window.dataLayer) gtag('consent', 'update', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' }); } catch (e) { /* ignore */ }
        try { if (window.fbq) window.fbq('consent', 'revoke'); } catch (e) { /* ignore */ }
        try { if (window.clarity) window.clarity('consent', false); } catch (e) { /* ignore */ }
      }
    }
  }

  function hideBanner() {
    var b = document.getElementById('spConsentBar');
    if (b) b.parentNode.removeChild(b);
  }

  function showBanner() {
    if (document.getElementById('spConsentBar')) return;
    if (!document.body) { document.addEventListener('DOMContentLoaded', showBanner); return; }
    if (!document.getElementById('spConsentCss')) {
      var css = document.createElement('style');
      css.id = 'spConsentCss';
      css.textContent =
        '#spConsentBar{position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483000;max-width:760px;margin:0 auto;' +
        'background:#FFFDF6;color:#3A1820;border:1px solid #E7CFC2;border-radius:16px;box-shadow:0 14px 40px rgba(72,30,40,.22);' +
        'padding:16px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;font:14px/1.5 "Plus Jakarta Sans",Arial,sans-serif}' +
        '#spConsentBar p{margin:0;flex:1 1 320px}' +
        '#spConsentBar a{color:#8B3A4A;text-decoration:underline}' +
        '#spConsentBar .sp-cb-actions{display:flex;gap:8px;flex:0 0 auto}' +
        '#spConsentBar button{border-radius:999px;padding:9px 18px;font:600 14px "Plus Jakarta Sans",Arial,sans-serif;cursor:pointer}' +
        '#spConsentBar .sp-cb-yes{background:#481E28;color:#fff;border:1px solid #481E28}' +
        '#spConsentBar .sp-cb-no{background:transparent;color:#481E28;border:1px solid #C9A9A0}' +
        '#spConsentBar button:focus-visible{outline:3px solid #E8A07F;outline-offset:2px}' +
        '@media (max-width:560px){#spConsentBar{left:10px;right:10px;bottom:10px;padding:14px}#spConsentBar .sp-cb-actions{width:100%}#spConsentBar button{flex:1}}';
      document.head.appendChild(css);
    }
    var bar = document.createElement('div');
    bar.id = 'spConsentBar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-live', 'polite');
    bar.setAttribute('aria-label', 'Cookie choice');
    bar.innerHTML =
      '<p>We use cookies to understand which pages and ads help people find SPOUZY. We never share your name, contact details or health information. ' +
      '<a href="privacy-policy#cookies">About cookies</a></p>' +
      '<div class="sp-cb-actions"><button type="button" class="sp-cb-no">Decline</button><button type="button" class="sp-cb-yes">Accept</button></div>';
    bar.querySelector('.sp-cb-yes').addEventListener('click', function () { decide('granted'); });
    bar.querySelector('.sp-cb-no').addEventListener('click', function () { decide('denied'); });
    document.body.appendChild(bar);
  }

  function openConsent() {
    if (!cfg) { loadConfig().then(function () { if (anyTool()) showBanner(); }); return; }
    if (anyTool()) showBanner();
  }

  // a "Cookie settings" link next to "Privacy Policy" in the footer, so visitors can change their choice
  function addSettingsLink() {
    var run = function () {
      if (document.getElementById('spCookieSettingsLink')) return;
      var links = document.querySelectorAll('footer .sp-footer-policy-nav a[href="privacy-policy"], .sp-footer-modern a[href="privacy-policy"]');
      var a = links[links.length - 1];
      if (!a || !a.parentNode) return;
      var link = document.createElement('a');
      link.id = 'spCookieSettingsLink';
      link.href = '#cookie-settings';
      link.textContent = 'Cookie settings';
      link.addEventListener('click', function (ev) { ev.preventDefault(); openConsent(); });
      var sep = a.previousElementSibling && /sp-sep/.test(a.previousElementSibling.className || '') ? a.previousElementSibling.cloneNode(true) : null;
      var next = a.nextSibling;
      if (sep) a.parentNode.insertBefore(sep, next);
      a.parentNode.insertBefore(link, next);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  }

  // ------------------------------------------------------------------ start
  function start() {
    if (!anyTool()) return;
    if (cfg.consent) addSettingsLink();
    if (!cfg.consent) { applyPendingClick(); loadTools(); return; }
    if (choice === 'granted') { applyPendingClick(); loadTools(); return; }
    if (choice === 'denied') { dropClickIds(); queue = []; return; }
    showBanner();
  }

  var configPromise = null;
  function loadConfig() {
    if (configPromise) return configPromise;
    if (!window.fetch) { cfg = null; configPromise = Promise.resolve(); return configPromise; }
    configPromise = window.fetch(API + '/content/tracking', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { cfg = j && j.data ? j.data : null; })
      .catch(function () { cfg = null; });
    return configPromise;
  }

  captureSource();
  watchFetch();
  watchClicks();
  loadConfig().then(start);

  window.SpouzyTracking = {
    track: track,
    openConsent: openConsent,
    consent: function () { return choice; }
  };
})();
