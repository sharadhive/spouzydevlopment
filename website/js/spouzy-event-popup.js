/**
 * SPOUZY Site-Wide Floating Event Announcement Popup (Right-side)
 * Behaviour:
 *  - Active on the public website pages (Homepage, Services, Blog, Articles, FAQ, Policies,
 *    Packages, Careers/Doctor/Counsellor forms, Webinars). Not in /admin.
 *  - Shows ONLY when globally enabled + >= 1 eligible upcoming published event has popup_enabled.
 *  - Timing cycle on each public page visit / client-side route change:
 *    8s initial delay -> 4s visible -> 8s hidden -> repeat (12s cycle).
 *  - Not shown on booking, cart, login, sign-up, account and bill pages.
 *  - Closing (×) keeps it closed for the rest of the visit (browser tab session) while the same
 *    events are on; a new event brings it back.
 *  - Pauses active timer on hover, keyboard focus inside popup, or hidden browser tab.
 *  - Defers/tucks cleanly when Secure Chat, contact panel, offers drawer, search modal, mobile drawer,
 *    FAQ sheet, or intro loader is open.
 *  - Rotates eligible events without repeating the same event back-to-back when > 1 eligible event exists.
 *  - Fetches popup feed once per page visit (never every 8s); fails silently; strips private URLs.
 */
(function () {
  'use strict';

  if (window.__spouzyEventPopupLoaded) return;
  window.__spouzyEventPopupLoaded = true;

  const INITIAL_DELAY_MS = 8000;
  const VISIBLE_MS = 4000;
  const HIDDEN_MS = 8000;
  const SESSION_LAST_SLUG_KEY = 'spouzy_event_popup_last_slug';
  const FEED_CACHE_MS = 60000;

  // Personal and checkout pages stay calm: no popup on booking, cart, login, sign-up, account and bills
  const QUIET_PAGES = ['book-appointment', 'doctor-consultation', 'cart', 'register', 'create-account', 'account', 'invoice', 'under-construction'];
  const SESSION_DISMISS_KEY = 'spouzy_event_popup_closed';

  function isAdminArea() {
    const p = String(window.location.pathname || '/').toLowerCase();
    if (p === '/admin' || p.startsWith('/admin/')) return true;
    const page = p.replace(/^\/+|\/+$/g, '').replace(/\.html?$/, '');
    return QUIET_PAGES.indexOf(page) !== -1;
  }

  // Closed with ×: stays closed for the rest of this visit (browser tab session) for the same events
  function closedThisSession(events) {
    try {
      const sig = (events || []).map(function (e) { return e.slug; }).sort().join('|');
      return !!sig && sessionStorage.getItem(SESSION_DISMISS_KEY) === sig;
    } catch (_) { return false; }
  }
  function rememberClosed(events) {
    try { sessionStorage.setItem(SESSION_DISMISS_KEY, (events || []).map(function (e) { return e.slug; }).sort().join('|')); } catch (_) {}
  }

  function currentRouteKey() {
    return String(window.location.pathname || '/') + String(window.location.search || '');
  }

  function isBlockingOverlayOpen() {
    const doc = document.documentElement;
    const body = document.body;
    if (doc.classList.contains('sp-intro-on')) return true;
    if (doc.classList.contains('sp-offers-open')) return true;
    if (body && (body.classList.contains('sp-chat-open') || body.classList.contains('sp-gate-open'))) return true;
    if (document.querySelector('#spFloatingWidget.panel-open')) return true;
    if (document.querySelector('.sp-search-modal.open, .sp-mobile-drawer.open, .sp-faqx-pop.is-in')) return true;
    return false;
  }

  if (isAdminArea()) return;

  function isGloballyDisabled() {
    return Boolean(
      window.SpouzySiteSettings &&
      String(window.SpouzySiteSettings.events_popup_enabled).toLowerCase() === 'false'
    );
  }

  if (isGloballyDisabled()) return;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function safeUrl(raw, fallback) {
    const s = String(raw || '').trim();
    if (!s || /^(javascript|data|vbscript):/i.test(s)) return fallback || '/webinars-and-training';
    if (/^(https?:\/\/)/i.test(s)) return s;
    if (/^\/?[a-z0-9][a-z0-9_\-./]*(\?[\w=&%-]*)?(#[\w-]*)?$/i.test(s) && !s.includes('..')) return s;
    return fallback || '/webinars-and-training';
  }

  function formatShortDate(iso, tz) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const zone = tz || 'Asia/Kolkata';
    try {
      const dStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: zone,
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      }).format(d);
      const tStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      }).format(d);
      return dStr + ' · ' + tStr + (zone === 'Asia/Kolkata' ? ' IST' : '');
    } catch (_) {
      return d.toLocaleDateString('en-IN');
    }
  }

  function formatPriceTag(ev) {
    if (ev.is_free || Number(ev.price_minor || 0) <= 0) return 'Free';
    return '₹' + Math.round(Number(ev.price_minor) / 100).toLocaleString('en-IN');
  }

  const engine = {
    events: [],
    currentIndex: -1,
    phase: 'stopped', // waiting | visible | cooldown | stopped
    remainingMs: 0,
    phaseStartedAt: 0,
    timerId: null,
    overlayCheckId: null,
    hovered: false,
    focused: false,
    dismissedThisVisit: false,
    routeKey: currentRouteKey(),
    fetchedAt: 0,
    fetchInFlight: false,
    rootEl: null
  };

  function clearTimer() {
    if (engine.timerId) {
      clearTimeout(engine.timerId);
      engine.timerId = null;
    }
  }

  function isPaused() {
    return engine.hovered || engine.focused || document.hidden || isBlockingOverlayOpen();
  }

  function pickNextEvent() {
    const now = Date.now();
    const list = engine.events.filter(function (e) {
      return !e.start_at || new Date(e.start_at).getTime() > now;
    });
    if (!list.length) return null;
    if (list.length === 1) {
      engine.currentIndex = 0;
      return list[0];
    }
    let lastSlug = '';
    try { lastSlug = sessionStorage.getItem(SESSION_LAST_SLUG_KEY) || ''; } catch (_) {}

    let nextIdx = (engine.currentIndex + 1) % list.length;
    if (engine.currentIndex === -1 && lastSlug) {
      const firstDifferent = list.findIndex(function (e) { return e.slug !== lastSlug; });
      if (firstDifferent >= 0) nextIdx = firstDifferent;
    } else if (list[nextIdx] && list[nextIdx].slug === lastSlug) {
      nextIdx = (nextIdx + 1) % list.length;
    }
    engine.currentIndex = nextIdx;
    const chosen = list[nextIdx];
    try { sessionStorage.setItem(SESSION_LAST_SLUG_KEY, chosen.slug); } catch (_) {}
    return chosen;
  }

  function ensureContainer() {
    if (engine.rootEl && document.body.contains(engine.rootEl)) return engine.rootEl;
    document.querySelectorAll('#spEventPopup').forEach(function (stale) { stale.remove(); });
    const wrap = document.createElement('aside');
    wrap.className = 'sp-event-popup';
    wrap.id = 'spEventPopup';
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', 'Upcoming Webinar or Training Announcement');
    wrap.setAttribute('aria-hidden', 'true');

    wrap.addEventListener('mouseenter', function () {
      engine.hovered = true;
      syncTimer();
    });
    wrap.addEventListener('mouseleave', function () {
      engine.hovered = false;
      syncTimer();
    });
    wrap.addEventListener('focusin', function () {
      engine.focused = true;
      syncTimer();
    });
    wrap.addEventListener('focusout', function (e) {
      if (!wrap.contains(e.relatedTarget)) {
        engine.focused = false;
        syncTimer();
      }
    });

    document.body.appendChild(wrap);
    engine.rootEl = wrap;
    return wrap;
  }

  function renderPopupEvent(ev) {
    const wrap = ensureContainer();
    const detailUrl = '/webinars-and-training?event=' + encodeURIComponent(ev.slug);
    const typeText = ev.event_type === 'training' ? 'Training' : 'Webinar';
    const modeText = ev.delivery_mode === 'offline' ? (ev.venue_city ? 'In Person · ' + ev.venue_city : 'In Person') : 'Online Live';

    wrap.innerHTML =
      '<div class="sp-event-popup-card">' +
        '<button type="button" class="sp-event-popup-close" aria-label="Close event announcement">&times;</button>' +
        (ev.banner_image_path
          ? '<a class="sp-event-popup-media" href="' + esc(detailUrl) + '" tabindex="-1">' +
              '<img src="' + esc(safeUrl(ev.banner_image_path, '')) + '" alt="' + esc(ev.banner_image_alt || ev.title) + '" decoding="async">' +
            '</a>'
          : '') +
        '<div class="sp-event-popup-content">' +
          '<div class="sp-event-popup-pills">' +
            '<span class="sp-event-popup-pill is-type">' + esc(typeText) + '</span>' +
            '<span class="sp-event-popup-pill is-mode">' + esc(modeText) + '</span>' +
            '<span class="sp-event-popup-pill is-price">' + esc(formatPriceTag(ev)) + '</span>' +
          '</div>' +
          '<h4 class="sp-event-popup-title"><a href="' + esc(detailUrl) + '">' + esc(ev.title) + '</a></h4>' +
          '<p class="sp-event-popup-date"><i class="fa fa-calendar-o" aria-hidden="true"></i> ' + esc(formatShortDate(ev.start_at, ev.timezone)) + '</p>' +
          '<div class="sp-event-popup-actions">' +
            '<a class="sp-event-popup-cta" href="' + esc(detailUrl) + '">View Details <span aria-hidden="true">↗</span></a>' +
          '</div>' +
        '</div>' +
      '</div>';

    const popupImg = wrap.querySelector('.sp-event-popup-media img');
    if (popupImg) {
      popupImg.addEventListener('error', function onImgErr() {
        popupImg.removeEventListener('error', onImgErr);
        const mediaEl = popupImg.closest('.sp-event-popup-media');
        if (mediaEl) {
          mediaEl.classList.add('is-fallback');
          mediaEl.innerHTML = '<span class="sp-event-popup-fallback-label">' + esc(typeText + ' · ' + modeText) + '</span>';
        }
      });
    }

    const closeBtn = wrap.querySelector('.sp-event-popup-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        dismissForCurrentVisit();
      });
    }
  }

  function showPopup() {
    if (engine.phase === 'stopped' || engine.dismissedThisVisit || isGloballyDisabled()) return;
    if (isBlockingOverlayOpen()) {
      clearTimer();
      engine.timerId = setTimeout(showPopup, 600);
      return;
    }
    const ev = pickNextEvent();
    if (!ev) {
      stopPopup();
      return;
    }
    renderPopupEvent(ev);
    const wrap = ensureContainer();
    wrap.classList.add('is-visible');
    wrap.setAttribute('aria-hidden', 'false');
    startPhase('visible', VISIBLE_MS);
  }

  function hidePopup(scheduleNext) {
    if (engine.rootEl) {
      engine.rootEl.classList.remove('is-visible');
      engine.rootEl.setAttribute('aria-hidden', 'true');
    }
    if (scheduleNext && engine.phase !== 'stopped' && !engine.dismissedThisVisit) {
      startPhase('cooldown', HIDDEN_MS);
    }
  }

  function startPhase(phase, durationMs) {
    clearTimer();
    engine.phase = phase;
    engine.remainingMs = durationMs;
    engine.phaseStartedAt = 0;
    scheduleActivePhase();
  }

  function scheduleActivePhase() {
    clearTimer();
    if (engine.phase === 'stopped' || engine.dismissedThisVisit) return;
    if (isPaused()) return;
    engine.phaseStartedAt = Date.now();
    engine.timerId = setTimeout(function () {
      engine.remainingMs = 0;
      engine.phaseStartedAt = 0;
      if (engine.phase === 'waiting' || engine.phase === 'cooldown') {
        showPopup();
      } else if (engine.phase === 'visible') {
        hidePopup(true);
      }
    }, Math.max(0, engine.remainingMs));
  }

  function syncTimer() {
    if (engine.phase === 'stopped' || engine.dismissedThisVisit) return;
    if (isPaused()) {
      if (engine.phase === 'visible' && isBlockingOverlayOpen()) {
        hidePopup(true);
        return;
      }
      if (engine.phaseStartedAt > 0) {
        const elapsed = Date.now() - engine.phaseStartedAt;
        engine.remainingMs = Math.max(0, engine.remainingMs - elapsed);
        engine.phaseStartedAt = 0;
      }
      clearTimer();
    } else if (!engine.timerId) {
      scheduleActivePhase();
    }
  }

  function dismissForCurrentVisit() {
    rememberClosed(engine.events);
    engine.dismissedThisVisit = true;
    engine.hovered = false;
    engine.focused = false;
    stopPopup();
  }

  function removeDomEl() {
    if (engine.rootEl) {
      const el = engine.rootEl;
      el.classList.remove('is-visible');
      el.setAttribute('aria-hidden', 'true');
      setTimeout(function () {
        if (engine.phase === 'stopped' && el && el.parentNode) {
          el.parentNode.removeChild(el);
          if (engine.rootEl === el) engine.rootEl = null;
        }
      }, 320);
    }
  }

  function stopPopup() {
    engine.phase = 'stopped';
    clearTimer();
    if (engine.overlayCheckId) {
      clearInterval(engine.overlayCheckId);
      engine.overlayCheckId = null;
    }
    removeDomEl();
  }

  function ensureOverlayWatcher() {
    if (engine.overlayCheckId) return;
    engine.overlayCheckId = setInterval(function () {
      if (engine.phase === 'stopped' || engine.dismissedThisVisit) return;
      syncTimer();
    }, 500);
  }

  function beginCycleWithEvents(events) {
    if (isGloballyDisabled() || engine.dismissedThisVisit || isAdminArea()) return;
    engine.events = Array.isArray(events) ? events : [];
    if (!engine.events.length || closedThisSession(engine.events)) {
      stopPopup();
      return;
    }
    ensureOverlayWatcher();
    startPhase('waiting', INITIAL_DELAY_MS);
  }

  function loadFeedAndStart(forceFetch) {
    if (isGloballyDisabled() || isAdminArea()) return;
    if (!forceFetch && engine.fetchedAt && (Date.now() - engine.fetchedAt < FEED_CACHE_MS) && engine.events.length) {
      beginCycleWithEvents(engine.events);
      return;
    }
    if (engine.fetchInFlight) return;
    engine.fetchInFlight = true;

    fetch('/api/events/popup', { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        engine.fetchedAt = Date.now();
        if (!j || !j.success || !j.data || j.data.popup_enabled === false) {
          engine.events = [];
          stopPopup();
          return;
        }
        const events = Array.isArray(j.data.events) ? j.data.events : [];
        beginCycleWithEvents(events);
      })
      .catch(function () {
        // Fail silently
      })
      .finally(function () {
        engine.fetchInFlight = false;
      });
  }

  function handleRouteChange() {
    const nextKey = currentRouteKey();
    if (nextKey === engine.routeKey) return;
    engine.routeKey = nextKey;

    if (isAdminArea() || isGloballyDisabled()) {
      stopPopup();
      return;
    }

    // New client-side navigation behaves as a fresh public-page visit:
    // clear current-visit dismissal and reset initial 8s delay cleanly without stacking timers.
    engine.dismissedThisVisit = false;
    engine.hovered = false;
    engine.focused = false;
    clearTimer();
    if (engine.rootEl) {
      engine.rootEl.classList.remove('is-visible');
      engine.rootEl.setAttribute('aria-hidden', 'true');
    }
    engine.phase = 'waiting';
    loadFeedAndStart(false);
  }

  // Patch pushState once safely so SPA route transitions (e.g. /blog?article=..., /webinars-and-training?event=...)
  // act cleanly as new page visits without polling the API on every timer cycle.
  if (window.history && typeof window.history.pushState === 'function' && !window.history.__spouzyPopupPatched) {
    const origPush = window.history.pushState;
    window.history.pushState = function () {
      const ret = origPush.apply(this, arguments);
      handleRouteChange();
      return ret;
    };
    window.history.__spouzyPopupPatched = true;
  }

  window.addEventListener('popstate', handleRouteChange);
  document.addEventListener('visibilitychange', syncTimer);
  document.addEventListener('spouzy:settings', function (e) {
    const settings = e && e.detail;
    if (settings && String(settings.events_popup_enabled).toLowerCase() === 'false') {
      stopPopup();
    }
  });

  loadFeedAndStart(true);
})();
