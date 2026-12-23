/**
 * SPOUZY Secure Chat — team app (/team-chat) for approved SPOUZY counsellors and staff.
 * Inbox of all client chats with search and filters, the conversation with the client's pre-counselling
 * notes, client profile (account, bookings, orders), photos saved on this device, block and delete.
 */
(function () {
  'use strict';
  const SC = window.SC;
  const h = SC.h;
  const API = '/api/secure-chat/team';
  const root = document.getElementById('app');

  const S = {
    me: null, config: null, canManage: false, pending: 0, services: [],
    view: 'all', filters: { q: '', service: '', from: '', to: '' }, moreFilters: false,
    threads: [], total: 0, counts: { waiting: 0, urgent: 0 }, limit: 40,
    selecting: false, selected: new Set(),
    openId: null, open: null, live: null, reg: null, upload: null, typingThreads: [],
    sendingTypingAt: 0, loadChain: Promise.resolve(), lastUnread: null, profileOpen: false
  };
  let el = {};

  // ---------------------------------------------------------------------------
  // Start, log in, request access
  // ---------------------------------------------------------------------------
  function screen(...children) {
    SC.clear(root);
    const app = h('div', { class: 'sc-app' }, children);
    root.appendChild(app);
    return app;
  }
  function errBox() { return h('div', { class: 'sc-error', role: 'alert', hidden: true }); }
  function showErr(box, msg) { box.textContent = msg || ''; box.hidden = !msg; }
  function authShell(card, sub) {
    const app = screen(h('div', { class: 'sc-auth' }, h('div', { class: 'sc-auth-inner' },
      h('div', { class: 'sc-brand' },
        h('img', { src: '/image/securechat/team-icon-192.png', alt: '' }),
        h('h1', { text: 'SPOUZY Secure Chat Team' }),
        h('p', { text: sub || 'For approved SPOUZY counsellors and staff.' })),
      card,
      h('ul', { class: 'sc-safe-list' },
        h('li', {}, SC.icon('shield'), 'Team access needs a SPOUZY work email and an administrator’s approval.'),
        h('li', {}, SC.icon('lock'), 'Client chats are encrypted. Every chat you open is recorded in the activity log.'),
        h('li', {}, SC.icon('alert'), 'Do not share client details outside SPOUZY. Log out on shared computers.')))));
    const f = app.querySelector('input');
    if (f && !('ontouchstart' in window)) f.focus();
  }

  async function start() {
    screen(h('div', { class: 'sc-loading' }, h('div', { class: 'sc-spinner', role: 'status', 'aria-label': 'Loading' })));
    SC.registerSW('/team-chat-sw.js', '/team-chat').then(reg => { S.reg = reg; });
    const r = await SC.api('GET', API + '/me');
    if (r.status === 401) { const wait = pendingCode.get(); return wait ? showCode(wait.challenge, wait.email) : showLogin(); }
    if (r.status === 403) return showNoAccess(r.message);
    if (!r.ok) return showLogin(null, r.message);
    S.me = r.data.user;
    S.canManage = r.data.can_manage;
    S.pending = r.data.pending_requests;
    S.config = r.data.config;
    S.services = r.data.services || [];
    await SC.claimDevice('team:' + S.me.id);
    drawMain();
    await loadInbox();
    startLive();
    if (new URLSearchParams(location.search).get('install') === '1' && SC.canInstall()) setTimeout(() => SC.install('SPOUZY Secure Chat Team'), 400);
  }

  /** The login ended on the server: forget everything here once, so later checks cannot replace the page again */
  function signedOut(noAccess) {
    if (!S.me) return;
    leave();
    if (noAccess) showNoAccess(); else showLogin(null, 'Your login has ended. Please log in again.');
  }
  function leave() {
    if (S.live) S.live.stop();
    Object.assign(S, { me: null, live: null, openId: null, open: null, upload: null, threads: [], lastUnread: null, typingThreads: [], selecting: false });
    S.selected.clear();
    document.querySelectorAll('.sc-overlay, .sc-menu').forEach(x => x.remove());
    document.title = 'SPOUZY Secure Chat Team';
  }

  // The email code step is remembered for 30 minutes, so opening the mail app or reloading does not lose it.
  // Only the request number and the email are kept here, never the code or the password.
  const pendingCode = {
    set(challenge, email) { try { localStorage.setItem('spouzyTeamCode', JSON.stringify({ challenge: { challenge_id: challenge.challenge_id, masked_email: challenge.masked_email }, email, until: Date.now() + 30 * 60 * 1000 })); } catch (e) { /* ignore */ } },
    get() { try { const v = JSON.parse(localStorage.getItem('spouzyTeamCode')); return v && v.until > Date.now() && v.challenge ? v : null; } catch (e) { return null; } },
    clear() { try { localStorage.removeItem('spouzyTeamCode'); } catch (e) { /* ignore */ } }
  };

  function showNoAccess(message) {
    authShell(h('div', { class: 'sc-card' },
      h('h2', { text: 'No team access' }),
      h('p', { class: 'sc-muted', text: message || 'This account cannot use the team app.' }),
      h('button', { class: 'sc-btn is-block', type: 'button', text: 'Log out', onclick: logout })));
  }

  function showLogin(prefill, message) {
    const err = errBox();
    const email = h('input', { class: 'sc-input', type: 'email', autocomplete: 'username', value: prefill || '', required: true });
    const pw = h('input', { class: 'sc-input', type: 'password', autocomplete: 'current-password', required: true });
    const btn = h('button', { class: 'sc-btn is-block', type: 'submit', text: 'Log in' });
    const form = h('form', { class: 'sc-card', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      showErr(err, '');
      if (!email.value.trim() || !pw.value) return showErr(err, 'Please enter your work email and password.');
      btn.disabled = true;
      const r = await SC.api('POST', API + '/login', { email: email.value.trim(), password: pw.value });
      btn.disabled = false;
      if (!r.ok) return showErr(err, r.message);
      start();
    } },
    h('h2', { text: 'Team log in' }),
    h('p', { class: 'sc-muted', text: 'Use your SPOUZY work email and password.' }),
    err,
    h('label', { class: 'sc-field' }, h('span', { text: 'Work email' }), email),
    h('label', { class: 'sc-field' }, h('span', { text: 'Password' }), pw),
    btn,
    h('div', { class: 'sc-links' },
      h('button', { class: 'sc-link', type: 'button', text: 'Request team access', onclick: showRegister }),
      h('span', { class: 'sc-muted', text: 'Forgot password? Ask the administrator.' })));
    authShell(form);
    if (message) showErr(err, message);
  }

  function showRegister() {
    const err = errBox();
    const first = h('input', { class: 'sc-input', type: 'text', autocomplete: 'given-name' });
    const last = h('input', { class: 'sc-input', type: 'text', autocomplete: 'family-name' });
    const email = h('input', { class: 'sc-input', type: 'email', autocomplete: 'email', placeholder: 'name@spouzy.com' });
    const phone = h('input', { class: 'sc-input', type: 'tel', autocomplete: 'tel', inputmode: 'tel' });
    const pw = h('input', { class: 'sc-input', type: 'password', autocomplete: 'new-password' });
    const pw2 = h('input', { class: 'sc-input', type: 'password', autocomplete: 'new-password' });
    const btn = h('button', { class: 'sc-btn is-block', type: 'submit', text: 'Request access' });
    const form = h('form', { class: 'sc-card', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      showErr(err, '');
      if (pw.value !== pw2.value) return showErr(err, 'The two passwords are not the same.');
      btn.disabled = true;
      const r = await SC.api('POST', API + '/register', { first_name: first.value.trim(), last_name: last.value.trim(), email: email.value.trim(), phone: phone.value.trim(), password: pw.value });
      btn.disabled = false;
      if (!r.ok) return showErr(err, (r.errors && Object.values(r.errors)[0]) || r.message);
      if (r.data && r.data.otp_required) return showCode(r.data.challenge, email.value.trim());
      showPending(email.value.trim());
    } },
    h('h2', { text: 'Request team access' }),
    h('p', { class: 'sc-muted', text: 'Use your SPOUZY work email. An administrator approves every request before you can log in.' }),
    err,
    h('div', { class: 'sc-row' }, h('label', { class: 'sc-field' }, h('span', { text: 'First name' }), first), h('label', { class: 'sc-field' }, h('span', { text: 'Last name' }), last)),
    h('label', { class: 'sc-field' }, h('span', { text: 'Work email' }), email),
    h('label', { class: 'sc-field' }, h('span', { text: 'Mobile number' }), phone),
    h('label', { class: 'sc-field' }, h('span', { text: 'Create a password' }), pw),
    h('label', { class: 'sc-field' }, h('span', { text: 'Repeat the password' }), pw2),
    h('p', { class: 'sc-muted', style: 'margin:-4px 0 12px', text: 'At least 8 characters, with an upper-case letter, a lower-case letter and a number.' }),
    btn,
    h('div', { class: 'sc-links' }, h('button', { class: 'sc-link', type: 'button', text: 'I already have access: log in', onclick: () => showLogin(email.value.trim()) })));
    authShell(form, 'Ask for access to the team app.');
  }

  function showCode(challenge, email) {
    pendingCode.set(challenge, email);
    const err = errBox();
    const code = h('input', { class: 'sc-input sc-code-input', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', 'aria-label': '6-digit code' });
    const btn = h('button', { class: 'sc-btn is-block', type: 'submit', text: 'Confirm email' });
    const form = h('form', { class: 'sc-card', novalidate: true, onsubmit: async e => {
      e.preventDefault();
      showErr(err, '');
      btn.disabled = true;
      const r = await SC.api('POST', API + '/register/verify', { challenge_id: challenge.challenge_id, code: code.value });
      btn.disabled = false;
      if (!r.ok) return showErr(err, r.message);
      pendingCode.clear();
      showPending(email);
    } },
    h('h2', { text: 'Confirm your work email' }),
    h('p', { class: 'sc-muted', text: `We sent a 6-digit code to ${challenge.masked_email}.` }),
    err,
    h('label', { class: 'sc-field' }, h('span', { text: 'Code' }), code),
    btn,
    h('button', { class: 'sc-btn is-ghost is-block', style: 'margin-top:10px', type: 'button', text: 'No code? Ask the administrator', onclick: async e => {
      const b = e.currentTarget;
      b.disabled = true;
      const r = await SC.api('POST', API + '/register/without-code', { challenge_id: challenge.challenge_id });
      b.disabled = false;
      if (!r.ok) return showErr(err, r.message);
      pendingCode.clear();
      showPending(email);
    } }),
    h('div', { class: 'sc-links' }, h('button', { class: 'sc-link', type: 'button', text: 'Send a new code', onclick: async () => {
      const r = await SC.api('POST', API + '/register/resend', { challenge_id: challenge.challenge_id });
      if (r.ok) { showErr(err, ''); pendingCode.set(challenge, email); SC.toast('A new code has been sent.'); } else showErr(err, r.message);
    } }),
    h('button', { class: 'sc-link', type: 'button', text: 'Use a different email', onclick: () => { pendingCode.clear(); showRegister(); } }),
    h('button', { class: 'sc-link', type: 'button', text: 'Back to log in', onclick: () => { pendingCode.clear(); showLogin(); } })));
    authShell(form);
  }

  function showPending(email) {
    authShell(h('div', { class: 'sc-card' },
      h('h2', { text: 'Request sent' }),
      h('p', { class: 'sc-muted', text: 'A SPOUZY administrator will review your request. You can log in as soon as it is approved' + (email ? ' (' + email + ')' : '') + '.' }),
      h('button', { class: 'sc-btn is-block', type: 'button', text: 'Back to log in', onclick: () => showLogin(email) })));
  }

  async function logout() {
    if (S.live) S.live.stop();
    try { await SC.disablePush(S.reg, API); } catch (e) { /* ignore */ }
    await SC.api('POST', `${API}/logout`, {});
    await SC.media.clear();
    leave();
    showLogin();
  }

  // ---------------------------------------------------------------------------
  // Main layout
  // ---------------------------------------------------------------------------
  const VIEWS = [
    ['all', 'All'], ['waiting', 'Waiting'], ['mine', 'Mine'], ['unassigned', 'Unassigned'], ['unread', 'Unread'],
    ['urgent', 'Urgent'], ['active', 'With counsellor'], ['bot', 'With assistant'], ['closed', 'Closed'], ['blocked', 'Blocked']
  ];
  const STATUS = { bot: ['With assistant', 'bot'], waiting: ['Waiting', 'waiting'], active: ['Active', 'active'], closed: ['Closed', 'closed'] };

  function drawMain() {
    el = {};
    const menuBtn = h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Menu', onclick: () => openMainMenu(menuBtn) }, SC.icon('more'), S.pending ? h('span', { class: 'sc-dot' }) : null);
    el.search = h('input', { type: 'search', placeholder: 'Search name, number, email or message', 'aria-label': 'Search chats', value: S.filters.q });
    let t = null;
    el.search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.filters.q = el.search.value.trim(); loadInbox(); }, 350); });
    el.chips = h('div', { class: 'sc-filters', role: 'tablist', 'aria-label': 'Filter chats' });
    el.more = h('div', { class: 'sc-morefilters', hidden: !S.moreFilters });
    el.selbar = h('div', { hidden: true });
    el.list = h('ul', { class: 'sc-list' });
    el.moreBtn = h('div', { class: 'sc-more', hidden: true }, h('button', { class: 'sc-btn is-light is-small', type: 'button', text: 'Show more chats', onclick: () => { S.limit += 40; loadInbox(); } }));
    el.side = h('aside', { class: 'sc-side', 'aria-label': 'Chats' },
      h('header', { class: 'sc-top' },
        h('div', { class: 'sc-top-title' },
          h('span', { class: 'sc-avatar' }, h('img', { src: '/image/securechat/team-icon-192.png', alt: '' })),
          h('span', { class: 'sc-top-text' }, h('div', { class: 'sc-top-name', text: 'SPOUZY Team' }), h('div', { class: 'sc-top-sub', text: S.me.name }))),
        h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'More filters', title: 'Service and date filters', onclick: toggleMoreFilters }, SC.icon('filter')),
        menuBtn),
      h('div', { class: 'sc-search' }, h('div', { class: 'sc-search-box' }, SC.icon('search'), el.search)),
      el.chips, el.more, el.selbar,
      h('div', { class: 'sc-scroll' }, el.list, el.moreBtn));
    el.main = h('section', { class: 'sc-main', 'aria-label': 'Conversation' });
    el.team = h('div', { class: 'sc-team' }, el.side, el.main);
    screen(el.team);
    drawChips();
    drawMoreFilters();
    drawEmptyMain();
  }

  function drawChips() {
    SC.clear(el.chips);
    VIEWS.forEach(([key, label]) => {
      const count = key === 'waiting' ? S.counts.waiting : key === 'urgent' ? S.counts.urgent : null;
      el.chips.appendChild(h('button', { type: 'button', role: 'tab', 'aria-selected': String(S.view === key), class: 'sc-chip' + (S.view === key ? ' is-on' : ''), onclick: () => { S.view = key; S.limit = 40; drawChips(); loadInbox(); } }, label, count ? h('b', { text: String(count) }) : null));
    });
  }

  function toggleMoreFilters() { S.moreFilters = !S.moreFilters; el.more.hidden = !S.moreFilters; }

  function drawMoreFilters() {
    SC.clear(el.more);
    const svc = h('select', { class: 'sc-input', onchange: e => { S.filters.service = e.target.value; loadInbox(); } },
      h('option', { value: '', text: 'All services' }), S.services.map(s => h('option', { value: s.id, text: s.label, selected: S.filters.service === s.id })));
    const from = h('input', { class: 'sc-input', type: 'date', value: S.filters.from, onchange: e => { S.filters.from = e.target.value; loadInbox(); } });
    const to = h('input', { class: 'sc-input', type: 'date', value: S.filters.to, onchange: e => { S.filters.to = e.target.value; loadInbox(); } });
    el.more.append(
      h('label', { class: 'is-full' }, 'Service', svc),
      h('label', {}, 'From', from),
      h('label', {}, 'To', to),
      h('button', { class: 'sc-btn is-ghost is-small is-full', type: 'button', text: 'Clear filters', onclick: () => { S.filters = { q: '', service: '', from: '', to: '' }; el.search.value = ''; S.view = 'all'; drawChips(); drawMoreFilters(); loadInbox(); } }));
  }

  async function openMainMenu(anchor) {
    const pushState = await SC.pushState(S.reg);
    SC.menu(anchor, [
      { icon: 'check', label: S.selecting ? 'Stop selecting' : 'Select chats', onClick: () => { S.selecting = !S.selecting; S.selected.clear(); drawSelbar(); drawList(); } },
      { icon: 'trash', label: 'Delete all chats in this list…', onClick: deleteAllFiltered },
      SC.canInstall() ? { icon: 'install', label: 'Install the team app', onClick: () => SC.install('SPOUZY Secure Chat Team') } : null,
      pushState === 'on' ? { icon: 'belloff', label: 'Turn off notifications', onClick: () => SC.disablePush(S.reg, API) } : null,
      pushState !== 'on' && pushState !== 'unsupported' ? { icon: 'bell', label: 'Turn on notifications', onClick: () => SC.enablePush(S.reg, API, S.config && S.config.push_key) } : null,
      S.canManage ? { icon: 'settings', label: 'Team access & settings' + (S.pending ? ` (${S.pending} waiting)` : ''), href: '/admin#/secure-chat', target: '_blank' } : null,
      { icon: 'refresh', label: 'Refresh', onClick: () => loadInbox() },
      { icon: 'logout', label: 'Log out', onClick: logout }
    ]);
  }

  // ---------------------------------------------------------------------------
  // Inbox
  // ---------------------------------------------------------------------------
  function query() {
    const q = new URLSearchParams();
    const v = S.view;
    if (['waiting', 'active', 'bot', 'closed'].includes(v)) q.set('status', v);
    if (v === 'mine') q.set('mine', '1');
    if (v === 'unassigned') q.set('unassigned', '1');
    if (v === 'unread') q.set('unread', '1');
    if (v === 'urgent') q.set('urgent', '1');
    if (v === 'blocked') q.set('blocked', '1');
    Object.keys(S.filters).forEach(k => { if (S.filters[k]) q.set(k, S.filters[k]); });
    q.set('limit', String(S.limit));
    return q;
  }
  function filterObject() {
    const out = {};
    query().forEach((v, k) => { if (k !== 'limit') out[k] = v; });
    return out;
  }

  let inboxSeq = 0;
  async function loadInbox() {
    const seq = ++inboxSeq;
    const r = await SC.api('GET', API + '/threads?' + query().toString());
    if (seq !== inboxSeq) return;
    if (r.status === 401) return signedOut();
    if (!r.ok) return SC.toast(r.message);
    S.threads = r.data.threads;
    S.total = r.data.total;
    S.counts = r.data.counts;
    const unread = S.threads.reduce((n, t) => n + (t.id === S.openId && document.visibilityState === 'visible' ? 0 : t.unread), 0);
    if (S.lastUnread !== null && unread > S.lastUnread) SC.ping();
    S.lastUnread = unread;
    document.title = (unread ? `(${unread}) ` : '') + 'SPOUZY Secure Chat Team';
    drawChips();
    drawList();
  }

  function drawList() {
    if (!el.list) return;
    SC.clear(el.list);
    if (!S.threads.length) {
      el.list.appendChild(h('li', { class: 'sc-empty' }, SC.icon('chat'), h('div', { text: S.filters.q ? 'No chats match your search.' : 'No chats here yet.' })));
    }
    S.threads.forEach(t => {
      const typing = S.typingThreads.includes(t.id);
      const st = STATUS[t.status] || [t.status, 'closed'];
      const check = S.selecting ? h('input', { type: 'checkbox', class: 'sc-list-check', 'aria-label': 'Select chat with ' + t.customer.name, checked: S.selected.has(t.id), onclick: e => { e.stopPropagation(); if (e.target.checked) S.selected.add(t.id); else S.selected.delete(t.id); drawSelbar(); } }) : null;
      el.list.appendChild(h('li', {}, h('div', { class: 'sc-list-item' + (t.id === S.openId ? ' is-active' : ''), role: 'button', tabindex: '0',
        onclick: () => { if (S.selecting) { if (S.selected.has(t.id)) S.selected.delete(t.id); else S.selected.add(t.id); drawSelbar(); drawList(); } else openThread(t.id); },
        onkeydown: e => { if (e.key === 'Enter') openThread(t.id); } },
      check,
      h('span', { class: 'sc-avatar is-light', text: SC.initials(t.customer.name) }),
      h('span', { class: 'sc-list-main' },
        h('span', { class: 'sc-list-top' },
          t.urgent ? h('span', { class: 'sc-urgent-dot', title: 'Urgent' }) : null,
          h('span', { class: 'sc-list-name', text: t.customer.name }),
          h('span', { class: 'sc-list-time' + (t.unread ? ' is-unread' : ''), text: SC.listTime(t.last_at) })),
        h('span', { class: 'sc-list-phone', text: t.customer.phone || t.customer.email }),
        h('span', { class: 'sc-list-sub' },
          h('span', { class: 'sc-list-preview' + (typing ? ' is-typing' : ''), text: typing ? 'typing…' : (t.last ? (t.last.from === 'staff' ? 'You/team: ' : t.last.from === 'bot' ? 'Assistant: ' : '') + t.last.text : '') }),
          t.unread ? h('span', { class: 'sc-badge', text: String(t.unread) }) : null),
        h('span', { class: 'sc-list-meta' },
          h('span', { class: 'sc-pill is-' + st[1], text: st[0] }),
          t.service_label ? h('span', { class: 'sc-pill', text: t.service_label }) : null,
          t.assigned ? h('span', { class: 'sc-pill', text: t.assigned.me ? 'Mine' : t.assigned.name }) : null,
          t.paid_client ? h('span', { class: 'sc-pill is-active', text: 'Paid' }) : null,
          t.blocked ? h('span', { class: 'sc-pill is-blocked', text: 'Blocked' }) : null)))));
    });
    el.moreBtn.hidden = S.threads.length >= S.total;
  }

  function drawSelbar() {
    let fresh;
    if (!S.selecting) fresh = h('div', { hidden: true });
    else {
      fresh = h('div', { class: 'sc-selbar' },
        h('span', { class: 'sc-grow', text: `${S.selected.size} selected` }),
        h('button', { class: 'sc-btn is-light is-small', type: 'button', text: 'Select all shown', onclick: () => { S.threads.forEach(t => S.selected.add(t.id)); drawSelbar(); drawList(); } }),
        h('button', { class: 'sc-btn is-danger is-small', type: 'button', disabled: !S.selected.size, onclick: deleteSelected }, SC.icon('trash'), 'Delete'),
        h('button', { class: 'sc-btn is-ghost is-small', type: 'button', text: 'Cancel', onclick: () => { S.selecting = false; S.selected.clear(); drawSelbar(); drawList(); } }));
    }
    el.selbar.replaceWith(fresh);
    el.selbar = fresh;
  }

  async function deleteSelected() {
    const ids = Array.from(S.selected);
    if (!ids.length) return;
    const ok = await SC.confirm('Delete chats?', `Delete ${ids.length} chat${ids.length === 1 ? '' : 's'} for good? All messages, photos and videos in ${ids.length === 1 ? 'it' : 'them'} are removed. This cannot be undone.`, 'Delete', true);
    if (!ok) return;
    const r = await SC.api('POST', API + '/threads/delete', { ids });
    if (!r.ok) return SC.toast(r.message);
    SC.toast(`${r.data.deleted} chat${r.data.deleted === 1 ? '' : 's'} deleted.`);
    if (ids.includes(S.openId)) closeThread();
    S.selecting = false; S.selected.clear(); drawSelbar();
    loadInbox();
  }

  function deleteAllFiltered() {
    const input = h('input', { class: 'sc-input', type: 'text', autocomplete: 'off', placeholder: 'Type DELETE' });
    const filters = filterObject();
    const desc = Object.keys(filters).length ? 'every chat that matches the current search and filters' : 'EVERY chat';
    SC.sheet({
      title: 'Delete all chats in this list',
      body: h('div', {}, h('p', { text: `This deletes ${desc} (${S.total} chat${S.total === 1 ? '' : 's'}), with all messages, photos and videos. It cannot be undone.` }), h('label', { class: 'sc-field' }, h('span', { text: 'Type DELETE to confirm' }), input)),
      actions: [{ label: 'Cancel', kind: 'light' }, { label: 'Delete all', kind: 'danger', onClick: async () => {
        if (input.value.trim().toUpperCase() !== 'DELETE') { SC.toast('Type DELETE to confirm.'); return false; }
        const r = await SC.api('POST', API + '/threads/delete', { all: true, confirm: 'DELETE', filters });
        if (!r.ok) { SC.toast(r.message); return false; }
        SC.toast(`${r.data.deleted} chats deleted.`);
        closeThread();
        loadInbox();
        return true;
      } }]
    });
  }

  // ---------------------------------------------------------------------------
  // Conversation
  // ---------------------------------------------------------------------------
  function drawEmptyMain() {
    SC.clear(el.main);
    el.main.appendChild(h('div', { class: 'sc-main-empty' }, h('div', {},
      h('img', { src: '/image/securechat/team-icon-192.png', alt: '' }),
      h('h2', { text: 'SPOUZY Secure Chat Team' }),
      h('p', { text: 'Choose a chat on the left. Waiting chats need a counsellor.' }),
      h('p', { class: 'sc-muted', text: 'Tip: install this app and switch on notifications (menu ⋮) so you know when a client writes.' }))));
  }

  function closeThread() {
    S.openId = null;
    S.open = null;
    el.team.classList.remove('has-thread');
    drawEmptyMain();
    drawList();
    if (S.live) S.live.kick();
  }

  async function openThread(id) {
    S.openId = id;
    S.open = { thread: null, customer: null, intake: [], blocked: false, messages: [], ids: new Set(), lastId: 0, typing: null };
    S.upload = null;
    el.team.classList.add('has-thread');
    drawList();
    drawThreadShell();
    await loadMessages(true);
    if (S.live) S.live.kick();
  }

  function threadSub() {
    const o = S.open;
    if (!o || !o.thread) return '';
    if (o.typing) return 'typing…';
    const st = STATUS[o.thread.status] ? STATUS[o.thread.status][0] : o.thread.status;
    return [o.customer && o.customer.phone, st, o.thread.assigned ? 'with ' + (o.thread.assigned.me ? 'you' : o.thread.assigned.name) : null].filter(Boolean).join(' · ');
  }

  function drawThreadShell() {
    SC.clear(el.main);
    el.t = {};
    const t = el.t;
    t.title = h('div', { class: 'sc-top-name', text: 'Loading…' });
    t.sub = h('div', { class: 'sc-top-sub', text: '' });
    t.avatar = h('span', { class: 'sc-avatar', text: '' });
    t.actions = h('div', { class: 'sc-thread-actions' });
    t.top = h('header', { class: 'sc-top' },
      h('button', { class: 'sc-icon-btn sc-back-mobile', type: 'button', 'aria-label': 'Back to chats', onclick: closeThread }, SC.icon('back')),
      h('button', { class: 'sc-top-title', type: 'button', title: 'Client details', onclick: showProfile }, t.avatar, h('span', { class: 'sc-top-text' }, t.title, t.sub)),
      t.actions);
    t.banner = h('div', { hidden: true });
    t.intake = h('div', { hidden: true });
    t.account = h('div', { hidden: true });
    t.messages = h('div', { class: 'sc-messages', role: 'log', 'aria-label': 'Messages' });
    t.inner = h('div', { class: 'sc-messages-inner' });
    t.typing = h('div', { class: 'sc-typing-bubble', hidden: true }, h('span'), h('span'), h('span'));
    t.inner.appendChild(t.typing);
    t.messages.appendChild(t.inner);
    t.scrollBtn = h('button', { class: 'sc-scrolldown', type: 'button', hidden: true, 'aria-label': 'Scroll to the newest message', onclick: () => scrollToEnd(true) }, SC.icon('down'));
    t.messages.addEventListener('scroll', () => { if (nearEnd()) t.scrollBtn.hidden = true; });
    t.composer = h('div', { class: 'sc-composer' });
    el.main.append(t.top, t.banner, h('div', { class: 'sc-thread' }, t.account, t.intake, t.messages, t.scrollBtn, t.composer));
    drawComposer();
  }

  function drawThreadHeader() {
    const o = S.open;
    const t = el.t;
    if (!o || !o.thread || !t) return;
    t.title.textContent = (o.customer ? o.customer.name : 'Client') + (o.thread.urgent ? '  ·  Urgent' : '');
    t.sub.textContent = threadSub();
    t.sub.classList.toggle('is-typing', !!o.typing);
    t.avatar.textContent = SC.initials(o.customer && o.customer.name);
    SC.clear(t.actions);
    const th = o.thread;
    const mine = th.assigned && th.assigned.me;
    if (th.status !== 'active' || !mine) t.actions.appendChild(h('button', { class: 'sc-btn is-small is-light', type: 'button', text: th.status === 'active' && th.assigned && !mine ? 'Take over' : 'Take chat', onclick: () => update({ assign: 'me' }) }));
    const more = h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Chat options', onclick: () => SC.menu(more, [
      { icon: 'user', label: 'Client details', onClick: showProfile },
      th.ending_at ? { icon: 'refresh', label: 'Keep chat open', onClick: () => update({ status: 'active' }) }
        : th.status !== 'closed' ? { icon: 'check', label: th.status === 'active' ? 'End chat' : 'Close request', onClick: endChat } : { icon: 'refresh', label: 'Reopen chat', onClick: () => update({ status: 'active' }) },
      th.assigned && th.assigned.me ? { icon: 'user', label: 'Unassign me', onClick: () => update({ assign: 'none' }) } : null,
      th.urgent ? { icon: 'check', label: 'Mark as not urgent', onClick: () => update({ urgent: false }) } : null,
      o.blocked ? { icon: 'block', label: 'Unblock client', onClick: () => setBlock(false) } : { icon: 'block', label: 'Block client', onClick: () => setBlock(true) },
      { icon: 'trash', label: 'Delete chat', onClick: deleteOpen }
    ]) }, SC.icon('more'));
    t.actions.appendChild(more);
    let banner = null;
    if (o.blocked) banner = h('div', { class: 'sc-banner is-danger' }, SC.icon('block'), 'This client is blocked and cannot send messages.', h('button', { class: 'sc-btn is-small is-light', type: 'button', text: 'Unblock', onclick: () => setBlock(false) }));
    else if (th.urgent) banner = h('div', { class: 'sc-banner is-danger' }, SC.icon('alert'), 'Urgent: the client used words about danger or harm. Help numbers were shown to them. Please reply as soon as possible.');
    else if (th.ending_at) banner = h('div', { class: 'sc-banner is-info' }, SC.icon('clock'), 'This chat ends by itself at ' + SC.time(th.ending_at) + ' (30 seconds after “End chat”). The care assistant then looks after the client.', h('button', { class: 'sc-btn is-small is-light', type: 'button', text: 'Keep chat open', onclick: () => update({ status: 'active' }) }));
    else if (th.status === 'waiting') banner = h('div', { class: 'sc-banner' }, SC.icon('clock'), 'The client is waiting for a counsellor' + (th.waiting_since ? ' since ' + SC.time(th.waiting_since) : '') + '. The care assistant is helping them meanwhile. Press “Take chat” to talk to them yourself.');
    else if (th.status === 'bot' || th.status === 'closed') banner = h('div', { class: 'sc-banner is-info' }, SC.icon('sparkle'), 'The care assistant is looking after this client. Press “Take chat” to talk to them yourself.');
    const fresh = banner || h('div', { hidden: true });
    t.banner.replaceWith(fresh);
    t.banner = fresh;
  }

  function drawIntake() {
    const o = S.open;
    if (!o || !o.intake) return;
    let fresh;
    if (!o.intake.length) fresh = h('div', { hidden: true });
    else {
      const dl = h('dl', {});
      o.intake.forEach(i => { dl.appendChild(h('dt', { text: i.label })); dl.appendChild(h('dd', { text: i.value })); });
      fresh = h('details', { class: 'sc-intake', open: window.innerWidth > 860 }, h('summary', {}, SC.icon('list'), 'Pre-counselling notes'), dl);
    }
    el.t.intake.replaceWith(fresh);
    el.t.intake = fresh;
  }

  // The client's account at a glance: paid or not, payments pending, bookings, next session
  function accountChips(a) {
    if (!a) return [];
    const out = [];
    out.push(h('span', { class: 'sc-pill ' + (a.paid_client ? 'is-paid' : ''), text: a.paid_client ? 'Paid client' : 'No payments yet' }));
    if (a.paid_total_inr) out.push(h('span', { class: 'sc-pill is-paid', text: '₹' + Number(a.paid_total_inr).toLocaleString('en-IN') + ' paid' }));
    if (a.pending_payments) out.push(h('span', { class: 'sc-pill is-due', text: a.pending_payments + (a.pending_payments === 1 ? ' payment pending' : ' payments pending') }));
    out.push(h('span', { class: 'sc-pill', text: a.bookings + (a.bookings === 1 ? ' booking' : ' bookings') }));
    if (a.next) out.push(h('span', { class: 'sc-pill', text: `Next: ${a.next.service}, ${a.next.date} ${a.next.time}` }));
    return out;
  }
  function drawAccount() {
    const o = S.open;
    const fresh = o && o.account ? h('div', { class: 'sc-account', 'aria-label': 'Client account summary' }, accountChips(o.account)) : h('div', { hidden: true });
    el.t.account.replaceWith(fresh);
    el.t.account = fresh;
  }

  /** End chat: the chat closes and the care assistant takes over */
  async function endChat() {
    const th = S.open && S.open.thread;
    if (th && th.status === 'active' && !(await SC.confirm('End this chat?', 'The chat closes now and the care assistant looks after the client again.', 'End chat'))) return;
    await update({ status: 'closed' });
  }

  async function update(body) {
    const r = await SC.api('PATCH', `${API}/threads/${S.openId}`, body);
    if (!r.ok) return SC.toast(r.message);
    await loadMessages(false);
    loadInbox();
  }

  async function setBlock(on) {
    const o = S.open;
    if (!o || !o.customer) return;
    if (on && !(await SC.confirm('Block this client?', `${o.customer.name} will not be able to send messages on Secure Chat until unblocked. Their chats stay visible to the team.`, 'Block', true))) return;
    const r = on ? await SC.api('POST', `${API}/users/${o.customer.id}/block`, { reason: '' }) : await SC.api('DELETE', `${API}/users/${o.customer.id}/block`);
    if (!r.ok) return SC.toast(r.message);
    SC.toast(on ? 'Client blocked.' : 'Client unblocked.');
    await loadMessages(false);
    loadInbox();
  }

  async function deleteOpen() {
    if (!(await SC.confirm('Delete this chat?', 'All messages, photos and videos in this chat are removed for good. This cannot be undone.', 'Delete', true))) return;
    const r = await SC.api('DELETE', `${API}/threads/${S.openId}`);
    if (!r.ok) return SC.toast(r.message);
    SC.toast('Chat deleted.');
    closeThread();
    loadInbox();
  }

  function nearEnd() { const m = el.t && el.t.messages; return !m || m.scrollHeight - m.scrollTop - m.clientHeight < 140; }
  function scrollToEnd(smooth) { const m = el.t.messages; m.scrollTo({ top: m.scrollHeight, behavior: smooth ? 'smooth' : 'auto' }); el.t.scrollBtn.hidden = true; }

  function addMessages(list) {
    const o = S.open;
    const stick = nearEnd();
    let incoming = false;
    list.forEach(m => {
      if (o.ids.has(m.id)) return;
      const prev = o.messages[o.messages.length - 1];
      o.ids.add(m.id);
      o.messages.push(m);
      if (!prev || SC.day(prev.at) !== SC.day(m.at)) el.t.inner.insertBefore(h('div', { class: 'sc-day', text: SC.day(m.at) }), el.t.typing);
      const isFollow = prev && prev.from === m.from && m.kind !== 'system' && prev.kind !== 'system' && prev.kind !== 'summary' && (new Date(m.at) - new Date(prev.at) < 5 * 60 * 1000) && SC.day(prev.at) === SC.day(m.at) && prev.by === m.by;
      el.t.inner.insertBefore(SC.renderMessage(m, { side: 'team', thread: o.thread, mediaNode, isFollow }), el.t.typing);
      if (m.id > o.lastId) o.lastId = m.id;
      if (m.from === 'user') incoming = true;
    });
    if (stick || !incoming) scrollToEnd(); else el.t.scrollBtn.hidden = false;
  }

  function refreshTicks() {
    const th = S.open && S.open.thread;
    if (!th) return;
    el.t.inner.querySelectorAll('.sc-msg.is-mine').forEach(node => {
      const id = Number(node.dataset.id);
      const old = node.querySelector('.sc-ticks');
      if (!old || !id) return;
      old.replaceWith(SC.ticks(th.user_read_id >= id ? 'read' : th.user_delivered_id >= id ? 'delivered' : 'sent'));
    });
  }

  function loadMessages(full) {
    S.loadChain = S.loadChain.then(async () => {
      const id = S.openId;
      if (!id || !S.open) return;
      const read = document.visibilityState === 'visible' ? '1' : '0';
      const r = await SC.api('GET', `${API}/threads/${id}/messages?after=${full ? 0 : S.open.lastId}&read=${read}`);
      if (S.openId !== id) return;
      if (r.status === 401) return signedOut();
      if (!r.ok) { SC.toast(r.message); if (r.status === 404) { closeThread(); loadInbox(); } return; }
      const o = S.open;
      o.thread = r.data.thread;
      o.customer = r.data.customer || o.customer;
      o.blocked = r.data.blocked;
      o.typing = r.data.typing;
      if (r.data.intake) { o.intake = r.data.intake; drawIntake(); }
      if (r.data.account !== undefined) { o.account = r.data.account; drawAccount(); }
      addMessages(r.data.messages);
      refreshMedia(o.messages, r.data.media_state);
      refreshTicks();
      drawThreadHeader();
      el.t.typing.hidden = !o.typing;
    });
    return S.loadChain;
  }

  // ---------- composer ----------
  function drawComposer() {
    const t = el.t;
    SC.clear(t.composer);
    t.uploadRow = h('div', { hidden: true });
    t.input = h('textarea', { class: 'sc-textarea', rows: '1', placeholder: 'Type a reply', 'aria-label': 'Reply', maxlength: '2000' });
    t.fit = SC.autoGrow(t.input);
    t.file = h('input', { type: 'file', accept: 'image/*,video/mp4,video/quicktime,video/webm', hidden: true, onchange: onFile });
    t.send = h('button', { class: 'sc-send', type: 'button', 'aria-label': 'Send', onclick: onSend }, SC.icon('send'));
    t.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); onSend(); }
    });
    t.input.addEventListener('input', () => {
      if (Date.now() - S.sendingTypingAt > 3000 && t.input.value.trim()) { S.sendingTypingAt = Date.now(); SC.api('POST', `${API}/threads/${S.openId}/typing`, {}); }
    });
    t.composer.append(t.uploadRow, h('div', { class: 'sc-composer-row' },
      h('div', { class: 'sc-compose-box' },
        h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Send a photo or video', title: 'Photo or video (up to 5 MB)', onclick: () => t.file.click() }, SC.icon('attach')),
        t.input, t.file),
      t.send));
  }

  async function onSend() {
    const t = el.t;
    if (S.upload) return sendUpload();
    const text = t.input.value.trim();
    if (!text) return t.input.focus();
    t.input.value = '';
    t.fit();
    const temp = { id: 'p' + Date.now(), from: 'staff', by: S.me.name.split(' ')[0], kind: 'text', text, at: new Date().toISOString(), pending: true };
    const node = SC.renderMessage(temp, { side: 'team', thread: S.open.thread });
    t.inner.insertBefore(node, t.typing);
    scrollToEnd();
    const r = await SC.api('POST', `${API}/threads/${S.openId}/messages`, { text });
    node.remove();
    if (!r.ok) { SC.toast(r.message, 4500); if (!t.input.value) { t.input.value = text; t.fit(); } return; }
    addMessages([r.data.message]);
    loadMessages(false);
    loadInbox();
  }

  async function onFile() {
    const t = el.t;
    const file = t.file.files && t.file.files[0];
    t.file.value = '';
    if (!file) return;
    try {
      const prepared = await SC.prepareFile(file);
      S.upload = Object.assign(prepared, { viewLimit: 0, preview: URL.createObjectURL(prepared.blob) });
      drawUploadRow();
    } catch (e) { SC.toast(e.message, 5000); }
  }

  function drawUploadRow() {
    const t = el.t;
    const u = S.upload;
    let fresh;
    if (!u) fresh = h('div', { hidden: true });
    else {
      const seg = h('div', { class: 'sc-seg', role: 'group', 'aria-label': 'How many times it can be opened' });
      [[0, 'Normal'], [1, 'View once'], [2, 'View twice']].forEach(([v, label]) => seg.appendChild(h('button', { type: 'button', class: u.viewLimit === v ? 'is-on' : '', 'aria-pressed': String(u.viewLimit === v), text: label, onclick: () => { u.viewLimit = v; drawUploadRow(); } })));
      fresh = h('div', { class: 'sc-upload-row' },
        u.kind === 'video' ? h('span', { class: 'sc-upload-thumb', style: 'display:grid;place-items:center;color:#8a402f' }, SC.icon('video')) : h('img', { class: 'sc-upload-thumb', src: u.preview, alt: '' }),
        h('div', { class: 'sc-upload-info' }, h('div', { class: 'sc-upload-name', text: (u.kind === 'video' ? 'Video' : 'Photo') + ' · ' + Math.max(1, Math.round(u.size / 1024)) + ' KB' }), seg, h('div', { class: 'sc-progress', hidden: true }, h('span'))),
        h('button', { class: 'sc-icon-btn is-dark', type: 'button', 'aria-label': 'Remove', onclick: () => { URL.revokeObjectURL(u.preview); S.upload = null; drawUploadRow(); } }, SC.icon('close')));
    }
    t.uploadRow.replaceWith(fresh);
    t.uploadRow = fresh;
    t.input.placeholder = u ? 'Add a caption (optional)' : 'Type a reply';
  }

  async function sendUpload() {
    const t = el.t;
    const u = S.upload;
    if (!u || u.busy) return;
    u.busy = true;
    t.send.disabled = true;
    const bar = t.uploadRow.querySelector('.sc-progress');
    if (bar) bar.hidden = false;
    const fd = new FormData();
    fd.append('view_limit', String(u.viewLimit));
    fd.append('caption', t.input.value.trim().slice(0, 300));
    fd.append('file', u.blob, u.name);
    const r = await SC.upload(`${API}/threads/${S.openId}/media`, fd, p => { const s = bar && bar.querySelector('span'); if (s) s.style.width = Math.round(p * 100) + '%'; });
    t.send.disabled = false;
    u.busy = false;
    if (!r.ok) { SC.toast(r.message, 5000); if (bar) bar.hidden = true; return; }
    const msg = r.data.messages[0];
    if (msg && msg.media && !u.viewLimit) await SC.media.put(msg.media.uuid, u.blob, { mine: true });
    URL.revokeObjectURL(u.preview);
    S.upload = null;
    t.input.value = '';
    t.fit();
    drawUploadRow();
    addMessages(r.data.messages);
    loadInbox();
  }

  // ---------- photos & videos: saved on this device, then removed from the server ----------
  // A photo was opened or saved on the other side: show its new state
  function refreshMedia(messages, states) {
    if (!Array.isArray(states)) return;
    const map = new Map(states.map(x => [x.uuid, x]));
    messages.forEach(m => {
      const md = m.media;
      const st = md && map.get(md.uuid);
      if (!st || (st.status === md.status && st.views_left === md.views_left)) return;
      md.status = st.status;
      md.views_left = st.views_left;
      if (st.saved_by !== undefined) md.saved_by = st.saved_by;
      const node = document.querySelector('.sc-msg[data-id="' + m.id + '"] .sc-media');
      if (node && (md.view_limit || md.status !== 'delivered')) fillMedia(node, m);
    });
  }

  function mediaNode(m) {
    const box = h('div', { class: 'sc-media' });
    fillMedia(box, m);
    return box;
  }
  function mstate(box, icon, text, action) {
    SC.clear(box);
    box.appendChild(h('div', { class: 'sc-media-state' }, SC.icon(icon), h('span', { text }), action || null));
  }
  function showBlob(box, blob, kind, m) {
    SC.clear(box);
    const url = URL.createObjectURL(blob);
    const name = 'spouzy-chat-' + (m.id || 'file') + (kind === 'video' ? '.mp4' : '.jpg');
    if (kind === 'video') box.appendChild(h('video', { src: url, controls: true, playsinline: true, preload: 'metadata' }));
    else box.appendChild(h('img', { src: url, alt: 'Photo from the chat', loading: 'lazy', onclick: () => SC.viewer({ blob, kind, title: 'Photo', allowSave: true, fileName: name }) }));
    box.appendChild(h('div', { class: 'sc-media-actions' }, h('a', { class: 'sc-linkbtn', href: url, download: name }, SC.icon('save'), 'Save to this device')));
  }
  async function fillMedia(box, m) {
    const md = m.media || {};
    const label = md.kind === 'video' ? 'Video' : 'Photo';
    if (md.view_limit) {
      const kindText = md.view_limit === 1 ? 'view once' : 'view twice';
      if (md.mine) return mstate(box, md.view_limit === 1 ? 'once' : 'twice', `${label} · ${kindText} · ${md.status === 'viewed' ? 'opened by the client' : md.views_left < md.view_limit ? 'opened once' : 'not opened yet'}`);
      if (md.status === 'stored' && md.views_left > 0) {
        const btn = h('button', { class: 'sc-viewonce', type: 'button' }, SC.icon(md.view_limit === 1 ? 'once' : 'twice'), `View ${label.toLowerCase()} (${md.views_left} ${md.views_left === 1 ? 'view' : 'views'} left)`);
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          const r = await SC.fetchBlob(`${API}/media/${md.uuid}?view=1`);
          if (!r.ok) { SC.toast(r.message); return mstate(box, 'eye', `${label} · already opened`); }
          md.views_left = Math.max(0, md.views_left - 1);
          SC.viewer({ blob: r.blob, kind: md.kind, title: `${label} · ${kindText}`, note: r.final ? 'This was the last view. It disappears when you close it.' : 'One more view is left.', allowSave: false });
          if (r.final || !md.views_left) mstate(box, 'eye', `${label} · opened`); else fillMedia(box, m);
        });
        SC.clear(box);
        return box.appendChild(h('div', { class: 'sc-media-state' }, btn));
      }
      return mstate(box, 'eye', `${label} · ${kindText} · opened`);
    }
    const local = await SC.media.get(md.uuid);
    if (local && local.blob) return showBlob(box, local.blob, md.kind, m);
    if (md.status === 'stored') {
      mstate(box, md.kind === 'video' ? 'video' : 'image', 'Saving to this device…');
      const r = await SC.fetchBlob(`${API}/media/${md.uuid}`);
      if (!r.ok) return mstate(box, 'alert', r.message);
      await SC.media.put(md.uuid, r.blob, { mine: !!md.mine });
      if (!md.mine) await SC.api('POST', `${API}/media/${md.uuid}/ack`, {});
      return showBlob(box, r.blob, md.kind, m);
    }
    if (md.status === 'delivered') return mstate(box, md.kind === 'video' ? 'video' : 'image', md.mine ? `${label} sent · saved on the client’s device` : `${label} saved on ${md.saved_by || 'another team member'}’s device`);
    if (md.status === 'expired') return mstate(box, 'clock', `${label} expired (not opened within the allowed days)`);
    return mstate(box, md.kind === 'video' ? 'video' : 'image', `${label} is no longer on the server`);
  }

  // ---------- client profile ----------
  async function showProfile() {
    const o = S.open;
    if (!o || !o.customer) return;
    const body = h('div', { class: 'sc-drawer-body' }, h('div', { class: 'sc-spinner is-dark' }));
    const close = () => { drawer.remove(); S.profileOpen = false; };
    const drawer = h('aside', { class: 'sc-drawer', role: 'dialog', 'aria-label': 'Client details' },
      h('div', { class: 'sc-drawer-head' }, h('button', { class: 'sc-icon-btn is-dark', type: 'button', 'aria-label': 'Close', onclick: close }, SC.icon('close')), h('h3', { text: 'Client details' })),
      body);
    el.main.appendChild(drawer);
    S.profileOpen = true;
    drawer.querySelector('button').focus();
    const r = await SC.api('GET', `${API}/users/${o.customer.id}`);
    SC.clear(body);
    if (!r.ok) { body.appendChild(h('p', { class: 'sc-error', text: r.message })); return; }
    const p = r.data;
    const kv = h('dl', { class: 'sc-kv' });
    const row = (k, v) => { if (v) { kv.appendChild(h('dt', { text: k })); kv.appendChild(h('dd', {}, v)); } };
    row('Email', h('a', { href: 'mailto:' + p.email, text: p.email }));
    row('Mobile', p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^\d+]/g, ''), text: p.phone }) : null);
    row('Account since', SC.dateTime(p.joined_at));
    row('Last login', SC.dateTime(p.last_login_at));
    row('Status', p.blocked ? 'Blocked on Secure Chat' : 'Active');
    body.append(
      h('div', { class: 'sc-profile-top' }, h('span', { class: 'sc-avatar is-light', text: SC.initials(p.name) }), h('h4', { text: p.name }), p.phone ? h('a', { href: 'tel:' + p.phone.replace(/[^\d+]/g, ''), text: p.phone }) : null),
      kv,
      p.account ? h('div', { class: 'sc-account', style: 'margin:0 0 14px;width:100%' }, accountChips(p.account)) : null);
    if (o.intake && o.intake.length) {
      body.appendChild(h('div', { class: 'sc-section-title', text: 'Pre-counselling notes (this chat)' }));
      const dl = h('dl', { class: 'sc-kv' });
      o.intake.forEach(i => { dl.appendChild(h('dt', { text: i.label })); dl.appendChild(h('dd', { text: i.value })); });
      body.appendChild(dl);
    }
    body.appendChild(h('div', { class: 'sc-section-title', text: `Appointments (${p.appointments.length})` }));
    body.appendChild(p.appointments.length ? h('ul', { class: 'sc-mini' }, p.appointments.map(a => h('li', {}, h('strong', { text: a.service || 'Consultation' }), h('br'), `${a.date || ''} ${a.time || ''} · ${a.status} · ${a.payment || ''}${a.amount_inr && a.type !== 'free' ? ' (₹' + Number(a.amount_inr).toLocaleString('en-IN') + ')' : ''}${a.reference ? ' · ' + a.reference : ''}`))) : h('p', { class: 'sc-muted', text: 'No appointments.' }));
    body.appendChild(h('div', { class: 'sc-section-title', text: `Orders (${p.orders.length})` }));
    body.appendChild(p.orders.length ? h('ul', { class: 'sc-mini' }, p.orders.map(x => h('li', {}, h('strong', { text: x.order_no }), h('br'), `${x.items.join(', ') || 'Package'} · ₹${Number(x.total_inr).toLocaleString('en-IN')} · ${x.status} · ${x.payment || ''}`))) : h('p', { class: 'sc-muted', text: 'No orders.' }));
    body.appendChild(h('div', { class: 'sc-section-title', text: `Chats (${p.chats.length})` }));
    body.appendChild(h('ul', { class: 'sc-mini' }, p.chats.map(c => h('li', {}, h('button', { class: 'sc-link', type: 'button', text: `Chat #${c.id}${c.service_label ? ' · ' + c.service_label : ''}`, onclick: () => { close(); openThread(c.id); } }), h('br'), `${(STATUS[c.status] || [c.status])[0]} · last message ${SC.dateTime(c.last_at)}`))));
    body.appendChild(h('div', { style: 'margin-top:18px;display:flex;gap:8px;flex-wrap:wrap' },
      p.blocked ? h('button', { class: 'sc-btn is-light is-small', type: 'button', text: 'Unblock client', onclick: () => { close(); setBlock(false); } })
        : h('button', { class: 'sc-btn is-ghost is-small', type: 'button', onclick: () => { close(); setBlock(true); } }, SC.icon('block'), 'Block client')));
  }

  // ---------------------------------------------------------------------------
  // Live updates
  // ---------------------------------------------------------------------------
  function startLive() {
    if (S.live) S.live.stop();
    S.live = SC.live({
      path: API + '/updates',
      params: () => (S.openId ? { thread: S.openId } : {}),
      onUpdate: async (u) => {
        if (u.authLost) return signedOut(u.status === 403);
        const before = S.typingThreads.join(',');
        S.typingThreads = u.typingThreads || [];
        if (S.open) {
          const was = !!S.open.typing;
          S.open.typing = u.typing && u.typing.who === 'user' ? u.typing : null;
          if (was !== !!S.open.typing) { drawThreadHeader(); el.t.typing.hidden = !S.open.typing; if (S.open.typing && nearEnd()) scrollToEnd(); }
        }
        if (u.changed) {
          await loadInbox();
          if (S.openId) await loadMessages(false);
        } else if (before !== S.typingThreads.join(',')) drawList();
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { if (S.openId) loadMessages(false); if (S.me) loadInbox(); }
  });

  start();
})();
