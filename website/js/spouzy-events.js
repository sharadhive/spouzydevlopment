/**
 * SPOUZY Public Webinars & Trainings Page Controller
 * Renders:
 *  - Upcoming events filterable by Event type (All | Webinars | Trainings) and Format (All | Online | Offline / In person)
 *  - Shareable detail view (?event=<slug>) supporting history pushState/popstate
 *  - Past events cleanly separated from Upcoming
 *  - Exact graceful empty-state fallback & contact/enquiry CTAs
 * Privacy: Never fabricates or displays private meeting_url unless backend explicitly includes it (`meeting_visibility === 'public'`).
 */
(function () {
  'use strict';

  const API_BASE = '/api/events';
  const EMPTY_MESSAGE = 'New sessions are being planned. Please check back soon or contact SPOUZY for training enquiries.';

  const root = document.getElementById('spEventsApp');
  if (!root) return;

  const els = {
    listView: document.getElementById('spEventsListView'),
    detailView: document.getElementById('spEventDetailView'),
    upcomingGrid: document.getElementById('spUpcomingEventsGrid'),
    upcomingCount: document.getElementById('spUpcomingCount'),
    pastSection: document.getElementById('spPastEventsSection'),
    pastGrid: document.getElementById('spPastEventsGrid'),
    loadingBox: document.getElementById('spEventsLoading'),
    errorBox: document.getElementById('spEventsError'),
    errorText: document.getElementById('spEventsErrorText'),
    retryBtn: document.getElementById('spRetryEventsBtn'),
    emptyBox: document.getElementById('spEventsEmpty'),
    emptyText: document.getElementById('spEventsEmptyText'),
    resetFiltersBtn: document.getElementById('spResetEventFiltersBtn')
  };

  let state = {
    upcoming: [],
    past: [],
    loaded: false,
    error: false,
    filterType: 'all',
    filterMode: 'all',
    activeSlug: getSlugFromUrl()
  };

  function getSlugFromUrl() {
    try {
      const p = new URLSearchParams(window.location.search);
      return (p.get('event') || '').trim();
    } catch (_) {
      return '';
    }
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function safeUrl(raw, fallback) {
    const s = String(raw || '').trim();
    if (!s || /^(javascript|data|vbscript):/i.test(s)) return fallback || '#';
    if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) return s;
    if (/^\/?[a-z0-9][a-z0-9_\-./]*(\?[\w=&%-]*)?(#[\w-]*)?$/i.test(s) && !s.includes('..')) return s;
    return fallback || '#';
  }

  function formatDateRange(startIso, endIso, tz) {
    const zone = tz || 'Asia/Kolkata';
    const start = new Date(startIso);
    const end = new Date(endIso);
    if (Number.isNaN(start.getTime())) return 'Date to be announced';

    try {
      const dayFmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: zone,
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
      const timeFmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: zone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true
      });
      const tzFmt = new Intl.DateTimeFormat('en-IN', {
        timeZone: zone,
        timeZoneName: 'short'
      });
      const tzPart = tzFmt.formatToParts(start).find(function (p) { return p.type === 'timeZoneName'; });
      const tzLabel = zone === 'Asia/Kolkata' ? 'IST' : (tzPart ? tzPart.value : zone);

      const startDay = dayFmt.format(start);
      const endDay = Number.isNaN(end.getTime()) ? startDay : dayFmt.format(end);
      const startTime = timeFmt.format(start);
      const endTime = Number.isNaN(end.getTime()) ? '' : timeFmt.format(end);

      if (startDay === endDay) {
        return startDay + ' · ' + startTime + (endTime ? ' – ' + endTime : '') + ' (' + tzLabel + ')';
      }
      return startDay + ', ' + startTime + ' – ' + endDay + (endTime ? ', ' + endTime : '') + ' (' + tzLabel + ')';
    } catch (_) {
      return start.toLocaleString('en-IN');
    }
  }

  function formatPrice(ev) {
    if (ev.is_free || Number(ev.price_minor || 0) <= 0) return 'Free';
    const rupees = Math.round(Number(ev.price_minor) / 100);
    try {
      return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: ev.currency || 'INR',
        maximumFractionDigits: 0
      }).format(rupees);
    } catch (_) {
      return 'INR ' + rupees;
    }
  }

  function typeLabel(ev) {
    return ev.event_type === 'training' ? 'Training' : 'Webinar';
  }

  function modeLabel(ev) {
    return ev.delivery_mode === 'offline' ? 'Offline / In Person' : 'Online Live';
  }

  function locationSummary(ev) {
    if (ev.delivery_mode === 'online') {
      return ev.online_platform ? 'Online · ' + ev.online_platform : 'Online Live Session';
    }
    const parts = [ev.venue_name, ev.venue_city].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'In-Person Venue';
  }

  function renderCard(ev, isPast) {
    const detailHref = 'webinars-and-training?event=' + encodeURIComponent(ev.slug);
    const hasBanner = Boolean(ev.banner_image_path);
    const isCancelled = ev.status === 'cancelled';
    const ctaHref = safeUrl(
      ev.registration_url,
      'contact?subject=' + encodeURIComponent(typeLabel(ev) + ' Enquiry - ' + ev.title)
    );
    const ctaText = ev.cta_label || (isPast ? 'Enquire About Next Batch' : 'Register / Enquire');

    return (
      '<article class="sp-event-card' + (isPast ? ' is-past' : '') + (isCancelled ? ' is-cancelled' : '') + '" data-event-slug="' + esc(ev.slug) + '">' +
        '<a class="sp-event-card-media" href="' + esc(detailHref) + '" data-open-event="' + esc(ev.slug) + '">' +
          (hasBanner
            ? '<img src="' + esc(safeUrl(ev.banner_image_path, '')) + '" alt="' + esc(ev.banner_image_alt || ev.title) + '" loading="lazy" decoding="async">'
            : '<div class="sp-event-card-placeholder"><span>' + esc(typeLabel(ev)) + '</span><strong>' + esc(modeLabel(ev)) + '</strong></div>') +
          '<div class="sp-event-card-badges">' +
            '<span class="sp-event-pill sp-pill-type">' + esc(typeLabel(ev)) + '</span>' +
            '<span class="sp-event-pill sp-pill-mode is-' + esc(ev.delivery_mode) + '">' + esc(modeLabel(ev)) + '</span>' +
            (isCancelled
              ? '<span class="sp-event-pill sp-pill-cancelled">Cancelled</span>'
              : (isPast
                ? '<span class="sp-event-pill sp-pill-past">Completed</span>'
                : '<span class="sp-event-pill sp-pill-price">' + esc(formatPrice(ev)) + '</span>')) +
          '</div>' +
        '</a>' +
        '<div class="sp-event-card-body">' +
          '<div class="sp-event-card-meta-row">' +
            '<span><i class="fa fa-calendar-o" aria-hidden="true"></i> ' + esc(formatDateRange(ev.start_at, ev.end_at, ev.timezone)) + '</span>' +
          '</div>' +
          '<h3 class="sp-event-card-title"><a href="' + esc(detailHref) + '" data-open-event="' + esc(ev.slug) + '">' + esc(ev.title) + '</a></h3>' +
          '<p class="sp-event-card-desc">' + esc(ev.short_description) + '</p>' +
          '<div class="sp-event-card-facts">' +
            '<div><i class="fa ' + (ev.delivery_mode === 'online' ? 'fa-video-camera' : 'fa-map-marker') + '" aria-hidden="true"></i> <span>' + esc(locationSummary(ev)) + '</span></div>' +
            (ev.speaker_name ? '<div><i class="fa fa-user-md" aria-hidden="true"></i> <span>' + esc(ev.speaker_name) + '</span></div>' : '') +
          '</div>' +
          '<div class="sp-event-card-actions">' +
            '<a class="sp-event-btn-secondary" href="' + esc(detailHref) + '" data-open-event="' + esc(ev.slug) + '">View Details</a>' +
            (!isCancelled && !isPast
              ? '<a class="sp-event-btn-primary" href="' + esc(ctaHref) + '"' + (/^https?:\/\//i.test(ctaHref) ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + esc(ctaText) + ' <span aria-hidden="true">↗</span></a>'
              : '') +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function applyFilters(list) {
    return list.filter(function (ev) {
      if (state.filterType !== 'all' && ev.event_type !== state.filterType) return false;
      if (state.filterMode !== 'all' && ev.delivery_mode !== state.filterMode) return false;
      return true;
    });
  }

  function renderList() {
    if (!els.listView || !els.detailView) return;
    els.detailView.hidden = true;
    els.listView.hidden = false;

    if (state.error) {
      if (els.upcomingCount) els.upcomingCount.textContent = 'Schedule temporarily unavailable';
      if (els.upcomingGrid) {
        els.upcomingGrid.innerHTML = '';
        els.upcomingGrid.hidden = true;
      }
      if (els.emptyBox) els.emptyBox.hidden = true;
      if (els.pastSection) els.pastSection.hidden = true;
      if (els.errorBox) els.errorBox.hidden = false;
      return;
    }

    if (els.errorBox) els.errorBox.hidden = true;
    const filteredUpcoming = applyFilters(state.upcoming);
    const filteredPast = applyFilters(state.past);

    if (els.upcomingCount) {
      els.upcomingCount.textContent = filteredUpcoming.length === 1 ? '1 upcoming session' : filteredUpcoming.length + ' upcoming sessions';
    }

    if (els.upcomingGrid) {
      if (filteredUpcoming.length) {
        els.upcomingGrid.innerHTML = filteredUpcoming.map(function (ev) { return renderCard(ev, false); }).join('');
        els.upcomingGrid.hidden = false;
        if (els.emptyBox) els.emptyBox.hidden = true;
      } else {
        els.upcomingGrid.innerHTML = '';
        els.upcomingGrid.hidden = true;
        if (els.emptyBox) {
          els.emptyBox.hidden = false;
          const anyFilterActive = state.filterType !== 'all' || state.filterMode !== 'all';
          if (els.emptyText) {
            els.emptyText.textContent = EMPTY_MESSAGE;
          }
          if (els.resetFiltersBtn) {
            els.resetFiltersBtn.hidden = !(anyFilterActive && state.upcoming.length > 0);
          }
        }
      }
    }

    if (els.pastSection && els.pastGrid) {
      if (filteredPast.length) {
        els.pastGrid.innerHTML = filteredPast.map(function (ev) { return renderCard(ev, true); }).join('');
        els.pastSection.hidden = false;
      } else {
        els.pastGrid.innerHTML = '';
        els.pastSection.hidden = true;
      }
    }
    attachImageFallbacks(els.listView, state.upcoming.concat(state.past));
  }

  function attachImageFallbacks(container, eventsList) {
    if (!container) return;
    container.querySelectorAll('img').forEach(function (img) {
      if (img.dataset.spBoundErr === '1') return;
      img.dataset.spBoundErr = '1';
      img.addEventListener('error', function onErr() {
        img.removeEventListener('error', onErr);
        const card = img.closest('.sp-event-card');
        const detailBanner = img.closest('.sp-event-detail-banner');
        if (detailBanner) {
          detailBanner.hidden = true;
          return;
        }
        const media = img.closest('.sp-event-card-media');
        if (media && card) {
          const slug = card.getAttribute('data-event-slug');
          const ev = (eventsList || []).find(function (x) { return x.slug === slug; });
          const ph = document.createElement('div');
          ph.className = 'sp-event-card-placeholder';
          ph.innerHTML = '<span>' + esc(ev ? typeLabel(ev) : 'Session') + '</span><strong>' + esc(ev ? modeLabel(ev) : 'SPOUZY Event') + '</strong>';
          img.replaceWith(ph);
        } else {
          img.style.display = 'none';
        }
      });
    });
  }

  function renderDetailNotFound(slug) {
    els.listView.hidden = true;
    els.detailView.hidden = false;
    els.detailView.innerHTML =
      '<div class="sp-event-detail-shell">' +
        '<a href="webinars-and-training" class="sp-event-back-link" data-back-to-events="1"><i class="fa fa-arrow-left" aria-hidden="true"></i> Back to all Webinars &amp; Trainings</a>' +
        '<div class="sp-events-empty-box" style="margin-top: 20px;">' +
          '<h2>Session Unavailable</h2>' +
          '<p>' + esc(EMPTY_MESSAGE) + '</p>' +
          '<p style="font-size:13px;opacity:0.8;">Requested link: <code>' + esc(slug) + '</code></p>' +
          '<div class="sp-events-empty-actions">' +
            '<a href="webinars-and-training" class="sp-event-btn-primary" data-back-to-events="1">Browse Active Schedule</a>' +
            '<a href="contact?subject=Training%20Enquiry" class="sp-event-btn-secondary">Contact SPOUZY</a>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderDetail(ev) {
    els.listView.hidden = true;
    els.detailView.hidden = false;

    const isCancelled = ev.status === 'cancelled';
    const isPast = Boolean(ev.is_past);
    const ctaHref = safeUrl(
      ev.registration_url,
      'contact?subject=' + encodeURIComponent(typeLabel(ev) + ' Enquiry - ' + ev.title)
    );
    const ctaText = ev.cta_label || (isPast ? 'Request Future Batch Notification' : 'Register / Enquire');
    const shareUrl = window.location.origin + '/webinars-and-training?event=' + encodeURIComponent(ev.slug);

    const statusBadge = isCancelled
      ? '<span class="sp-event-pill sp-pill-cancelled">Cancelled</span>'
      : (isPast ? '<span class="sp-event-pill sp-pill-past">Past Session</span>' : '<span class="sp-event-pill sp-pill-live">Upcoming</span>');

    let logisticsHtml = '';
    if (ev.delivery_mode === 'online') {
      logisticsHtml =
        '<div class="sp-event-logistics-card">' +
          '<h3><i class="fa fa-laptop" aria-hidden="true"></i> Online Session Access</h3>' +
          '<dl class="sp-event-dl">' +
            '<div><dt>Format</dt><dd>Online Live (' + esc(ev.online_platform || 'Virtual Room') + ')</dd></div>' +
            (ev.joining_instructions ? '<div><dt>How to Join</dt><dd>' + esc(ev.joining_instructions) + '</dd></div>' : '') +
            '<div><dt>Meeting Link</dt><dd>' +
              (ev.meeting_url
                ? '<a class="sp-event-inline-link" href="' + esc(safeUrl(ev.meeting_url, '#')) + '" target="_blank" rel="noopener noreferrer">Open Joining Link ↗</a>'
                : '<span>Shared securely after registration confirmation.</span>') +
            '</dd></div>' +
          '</dl>' +
        '</div>';
    } else {
      const addr = [ev.venue_address, ev.venue_city, ev.venue_state].filter(Boolean).join(', ');
      logisticsHtml =
        '<div class="sp-event-logistics-card">' +
          '<h3><i class="fa fa-map-marker" aria-hidden="true"></i> In-Person Venue Details</h3>' +
          '<dl class="sp-event-dl">' +
            (ev.venue_name ? '<div><dt>Venue</dt><dd>' + esc(ev.venue_name) + '</dd></div>' : '') +
            (addr ? '<div><dt>Address</dt><dd>' + esc(addr) + '</dd></div>' : '') +
            (ev.venue_notes ? '<div><dt>Arrival Notes</dt><dd>' + esc(ev.venue_notes) + '</dd></div>' : '') +
            (ev.venue_map_url ? '<div><dt>Directions</dt><dd><a class="sp-event-inline-link" href="' + esc(safeUrl(ev.venue_map_url, '#')) + '" target="_blank" rel="noopener noreferrer">View on Map ↗</a></dd></div>' : '') +
          '</dl>' +
        '</div>';
    }

    els.detailView.innerHTML =
      '<article class="sp-event-detail-shell">' +
        '<div class="sp-event-detail-nav">' +
          '<a href="webinars-and-training" class="sp-event-back-link" data-back-to-events="1"><i class="fa fa-arrow-left" aria-hidden="true"></i> Back to all Webinars &amp; Trainings</a>' +
          '<button type="button" class="sp-event-copy-link" id="spCopyEventLinkBtn"><i class="fa fa-share-alt" aria-hidden="true"></i> Copy Share Link</button>' +
        '</div>' +
        (ev.banner_image_path
          ? '<figure class="sp-event-detail-banner"><img src="' + esc(safeUrl(ev.banner_image_path, '')) + '" alt="' + esc(ev.banner_image_alt || ev.title) + '"></figure>'
          : '') +
        '<div class="sp-event-detail-head">' +
          '<div class="sp-event-card-badges is-static">' +
            '<span class="sp-event-pill sp-pill-type">' + esc(typeLabel(ev)) + '</span>' +
            '<span class="sp-event-pill sp-pill-mode is-' + esc(ev.delivery_mode) + '">' + esc(modeLabel(ev)) + '</span>' +
            '<span class="sp-event-pill sp-pill-price">' + esc(formatPrice(ev)) + '</span>' +
            statusBadge +
          '</div>' +
          '<h1>' + esc(ev.title) + '</h1>' +
          (ev.subtitle ? '<p class="sp-event-detail-sub">' + esc(ev.subtitle) + '</p>' : '') +
        '</div>' +
        '<div class="sp-event-detail-grid">' +
          '<div class="sp-event-detail-main">' +
            (ev.description_html
              ? '<div class="sp-event-rich-body">' + ev.description_html + '</div>'
              : '<p class="sp-event-rich-body">' + esc(ev.short_description) + '</p>') +
            logisticsHtml +
          '</div>' +
          '<aside class="sp-event-detail-aside">' +
            '<div class="sp-event-aside-box">' +
              '<h3>Session Snapshot</h3>' +
              '<ul class="sp-event-aside-list">' +
                '<li><strong>Date &amp; Time:</strong><span>' + esc(formatDateRange(ev.start_at, ev.end_at, ev.timezone)) + '</span></li>' +
                '<li><strong>Fee:</strong><span>' + esc(formatPrice(ev)) + '</span></li>' +
                (ev.speaker_name ? '<li><strong>Facilitator:</strong><span>' + esc(ev.speaker_name) + (ev.speaker_role ? '<br><small>' + esc(ev.speaker_role) + '</small>' : '') + '</span></li>' : '') +
                (ev.target_audience ? '<li><strong>Who Should Attend:</strong><span>' + esc(ev.target_audience) + '</span></li>' : '') +
                (ev.seats_label || ev.capacity ? '<li><strong>Seats:</strong><span>' + esc(ev.seats_label || (ev.capacity + ' participants')) + '</span></li>' : '') +
              '</ul>' +
              (!isCancelled
                ? '<a class="sp-event-btn-primary sp-event-btn-block" href="' + esc(ctaHref) + '"' + (/^https?:\/\//i.test(ctaHref) ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + esc(isPast ? 'Enquire About Next Cohort' : ctaText) + ' ↗</a>'
                : '<p class="sp-event-cancelled-note">This session has been cancelled. Contact SPOUZY for upcoming alternatives.</p>') +
              '<a class="sp-event-btn-secondary sp-event-btn-block" href="contact?subject=' + encodeURIComponent('Enquiry: ' + ev.title) + '">Questions? Contact SPOUZY</a>' +
            '</div>' +
          '</aside>' +
        '</div>' +
      '</article>';

    attachImageFallbacks(els.detailView, [ev]);
    const copyBtn = document.getElementById('spCopyEventLinkBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(shareUrl).then(function () {
            copyBtn.innerHTML = '<i class="fa fa-check" aria-hidden="true"></i> Link Copied';
            setTimeout(function () {
              copyBtn.innerHTML = '<i class="fa fa-share-alt" aria-hidden="true"></i> Copy Share Link';
            }, 2200);
          }).catch(function () {});
        }
      });
    }
  }

  function openSlug(slug, pushState) {
    state.activeSlug = slug || '';
    if (pushState) {
      const targetUrl = slug
        ? 'webinars-and-training?event=' + encodeURIComponent(slug)
        : 'webinars-and-training';
      window.history.pushState({ event: state.activeSlug }, '', targetUrl);
    }

    if (!state.activeSlug) {
      renderList();
      return;
    }

    const combined = state.upcoming.concat(state.past);
    const cached = combined.find(function (e) { return e.slug === state.activeSlug; });
    if (cached) {
      renderDetail(cached);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    fetch(API_BASE + '/' + encodeURIComponent(state.activeSlug), {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (j && j.success && j.data) {
          renderDetail(j.data);
        } else {
          renderDetailNotFound(state.activeSlug);
        }
      })
      .catch(function () {
        renderDetailNotFound(state.activeSlug);
      });
  }

  function syncFilterButtons() {
    root.querySelectorAll('[data-filter-type]').forEach(function (btn) {
      const active = btn.getAttribute('data-filter-type') === state.filterType;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    root.querySelectorAll('[data-filter-mode]').forEach(function (btn) {
      const active = btn.getAttribute('data-filter-mode') === state.filterMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function bindEvents() {
    root.addEventListener('click', function (e) {
      const typeBtn = e.target.closest('[data-filter-type]');
      if (typeBtn) {
        state.filterType = typeBtn.getAttribute('data-filter-type') || 'all';
        syncFilterButtons();
        renderList();
        return;
      }
      const modeBtn = e.target.closest('[data-filter-mode]');
      if (modeBtn) {
        state.filterMode = modeBtn.getAttribute('data-filter-mode') || 'all';
        syncFilterButtons();
        renderList();
        return;
      }
      const openLink = e.target.closest('[data-open-event]');
      if (openLink && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        openSlug(openLink.getAttribute('data-open-event'), true);
        return;
      }
      const backLink = e.target.closest('[data-back-to-events]');
      if (backLink && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        openSlug('', true);
      }
    });

    if (els.resetFiltersBtn) {
      els.resetFiltersBtn.addEventListener('click', function () {
        state.filterType = 'all';
        state.filterMode = 'all';
        syncFilterButtons();
        renderList();
      });
    }

    if (els.retryBtn) {
      els.retryBtn.addEventListener('click', function () {
        loadAll();
      });
    }

    window.addEventListener('popstate', function () {
      openSlug(getSlugFromUrl(), false);
    });
  }

  function loadAll() {
    state.error = false;
    if (els.loadingBox) els.loadingBox.hidden = false;
    if (els.errorBox) els.errorBox.hidden = true;
    if (els.emptyBox) els.emptyBox.hidden = true;
    fetch(API_BASE, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP_' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || j.success !== true || !j.data) throw new Error('BAD_PAYLOAD');
        state.upcoming = Array.isArray(j.data.upcoming) ? j.data.upcoming : [];
        state.past = Array.isArray(j.data.past) ? j.data.past : [];
      })
      .catch(function () {
        state.error = true;
        state.upcoming = [];
        state.past = [];
      })
      .finally(function () {
        state.loaded = true;
        if (els.loadingBox) els.loadingBox.hidden = true;
        if (state.activeSlug) {
          openSlug(state.activeSlug, false);
        } else {
          renderList();
        }
      });
  }

  syncFilterButtons();
  bindEvents();
  loadAll();
})();
