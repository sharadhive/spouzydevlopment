/**
 * SPOUZY Secure Chat — client app (/secure-chat).
 * Log in or create an account, chat with the SPOUZY care assistant, then with a SPOUZY counsellor.
 * Also opens inside the website's chat window (/secure-chat?embed=1).
 */
(function () {
  'use strict';
  const SC = window.SC;
  const h = SC.h;
  const API = '/api/secure-chat/me';
  const root = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const embedded = params.get('embed') === '1' && window.parent !== window;
  if (embedded) document.documentElement.classList.add('sc-embedded');

  const S = {
    me: null, config: null, threads: [], blocked: false,
    view: 'loading', threadId: null, thread: null, messages: [], ids: new Set(), lastId: 0,
    typing: null, live: null, reg: null, upload: null, sendingTypingAt: 0, loadChain: Promise.resolve(),
    codeStatus: {}, counsellorName: '', reserved: new Set(), botTyping: false
  };

  function toParent(action, extra) {
    if (!embedded) return;
    try { window.parent.postMessage(Object.assign({ source: 'spouzy-secure-chat', action }, extra || {}), location.origin); } catch (e) { /* ignore */ }
  }

  function screen(...children) {
    SC.clear(root);
    const app = h('div', { class: 'sc-app' }, children);
    root.appendChild(app);
    return app;
  }

  function topBar({ back, title, sub, avatar, onTitle, right }) {
    return h('header', { class: 'sc-top' },
      back ? h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Back to my chats', onclick: back }, SC.icon('back')) : null,
      h('button', { class: 'sc-top-title', type: 'button', disabled: !onTitle, onclick: onTitle || null },
        avatar || h('span', { class: 'sc-avatar' }, h('img', { src: '/image/securechat/icon-192.png', alt: '' })),
        h('span', { class: 'sc-top-text' }, h('div', { class: 'sc-top-name', text: title }), sub ? h('div', { class: 'sc-top-sub', id: 'scTopSub', text: sub }) : null)),
      right);
  }

  function headerButtons() {
    const lockBtn = h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Privacy and security', title: 'Privacy and security', onclick: showSecurity }, SC.icon('shield'));
    const moreBtn = h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'More options', onclick: () => openMenu(moreBtn) }, SC.icon('more'));
    const out = [lockBtn];
    out.push(moreBtn);
    if (embedded) out.push(h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Close chat', onclick: () => toParent('close') }, SC.icon('close')));
    return out;
  }

  async function openMenu(anchor) {
    const pushState = S.me ? await SC.pushState(S.reg) : 'unsupported';
    SC.menu(anchor, [
      S.me && S.view === 'thread' ? { icon: 'list', label: 'My chats', onClick: showList } : null,
      S.me && !S.blocked ? { icon: 'newchat', label: 'New chat', onClick: newChat } : null,
      !embedded && SC.canInstall() ? { icon: 'install', label: 'Install the app', onClick: () => SC.install('SPOUZY Secure Chat') } : null,
      embedded ? { icon: 'external', label: 'Open in a full window', onClick: () => window.open('/secure-chat', '_blank', 'noopener') } : null,
      embedded ? { icon: 'install', label: 'Install the app', onClick: () => window.open('/secure-chat?install=1', '_blank', 'noopener') } : null,
      S.me && !embedded && pushState === 'on' ? { icon: 'belloff', label: 'Turn off notifications', onClick: () => SC.disablePush(S.reg, API) } : null,
      S.me && !embedded && pushState !== 'on' && pushState !== 'unsupported' ? { icon: 'bell', label: 'Turn on notifications', onClick: () => SC.enablePush(S.reg, API, S.config && S.config.push_key) } : null,
      { icon: 'shield', label: 'Privacy & security', onClick: showSecurity },
      S.me ? { icon: 'logout', label: 'Log out', onClick: logout } : null
    ]);
  }

  function showSecurity() {
    SC.sheet({
      title: 'Your privacy on SPOUZY Secure Chat',
      body: h('div', {}, h('ul', {}, SC.SECURITY_TEXT.map(t => h('li', { text: t }))),
        h('p', {}, 'Read our ', h('a', { href: '/privacy-policy#secure-chat', target: embedded ? '_top' : '_blank', rel: 'noopener', text: 'Privacy Policy' }), '.')),
      actions: [{ label: 'OK' }]
    });
  }

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------
  async function start() {
    screen(h('div', { class: 'sc-loading' }, h('div', { class: 'sc-spinner', role: 'status', 'aria-label': 'Loading' })));
    if (!embedded) SC.registerSW('/secure-chat-sw.js', '/secure-chat').then(reg => { S.reg = reg; });
    const r = await SC.api('GET', API);
    if (r.status === 401 || (r.status === 403 && r.code === 'NOT_CLIENT')) return showGuest();
    if (!r.ok) return showError(r.message);
    S.me = r.data.me;
    S.config = r.data.config;
    S.blocked = r.data.blocked;
    S.threads = r.data.threads;
    await SC.claimDevice('client:' + S.me.id);
    startLive();
    if (params.get('install') === '1' && SC.canInstall()) setTimeout(() => SC.install('SPOUZY Secure Chat'), 400);
    if (!S.config.enabled && !S.threads.length) return showPaused();
    const open = S.threads.find(t => t.status !== 'closed') || S.threads[0];
    if (open) return openThread(open.id);
    if (S.blocked) return showList();
    return newChat();
  }

  function showError(msg) {
    screen(topBar({ title: 'SPOUZY Secure Chat', right: headerButtons() }),
      h('div', { class: 'sc-empty' }, SC.icon('alert'), h('p', { text: msg || 'Something went wrong.' }), h('button', { class: 'sc-btn', type: 'button', text: 'Try again', onclick: start })));
  }

  function showPaused() {
    screen(topBar({ title: 'SPOUZY Secure Chat', right: headerButtons() }),
      h('div', { class: 'sc-empty' }, SC.icon('clock'), h('p', { text: 'Secure Chat is paused at the moment. Please call us on +91 85919 45055 or try again later.' }), h('a', { class: 'sc-btn', href: 'tel:+918591945055', text: 'Call SPOUZY' })));
  }

  // ---------------------------------------------------------------------------
  // Visitors who are not logged in: the assistant greets them and they log in or create an
  // account right here in the chat, step by step (the same SPOUZY account as the website).
  // Passwords are never shown or kept in the chat.
  // ---------------------------------------------------------------------------
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const STRONG = pw => String(pw || '').length >= 8 && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);
  const G = { step: null, flow: {}, seq: 0, busy: false };

  function secureNote() {
    return h('button', { class: 'sc-secure-note', type: 'button', onclick: showSecurity },
      SC.icon('lock'),
      h('span', { text: 'Messages are private and encrypted, on SPOUZY’s own servers. Only approved SPOUZY counsellors can read them. Tap to learn more.' }));
  }

  // The email code step is remembered for 30 minutes (never the code or the password), so opening the
  // mail app or reloading the page does not lose it
  const pendingCode = {
    set(f) { try { localStorage.setItem('spouzyChatCode', JSON.stringify({ kind: f.kind, challenge: { challenge_id: f.challenge.challenge_id, masked_email: f.challenge.masked_email }, until: Date.now() + 30 * 60 * 1000 })); } catch (e) { /* ignore */ } },
    get() { try { const v = JSON.parse(localStorage.getItem('spouzyChatCode')); return v && v.until > Date.now() && v.challenge ? v : null; } catch (e) { return null; } },
    clear() { try { localStorage.removeItem('spouzyChatCode'); } catch (e) { /* ignore */ } }
  };

  async function showGuest() {
    if (S.live) { S.live.stop(); S.live = null; }
    S.view = 'guest';
    S.me = null;
    await loadCodeStatus();
    el = {};
    el.messages = h('div', { class: 'sc-messages', role: 'log', 'aria-live': 'polite', 'aria-label': 'Messages' });
    el.inner = h('div', { class: 'sc-messages-inner' });
    el.typing = h('div', { class: 'sc-typing-bubble', hidden: true, 'aria-label': 'Typing' }, h('span'), h('span'), h('span'));
    el.inner.append(secureNote(), el.typing);
    el.messages.appendChild(el.inner);
    el.input = h('input', { class: 'sc-textarea', type: 'text', 'aria-label': 'Your answer', autocomplete: 'off', disabled: true, placeholder: 'Choose an option above' });
    el.send = h('button', { class: 'sc-send', type: 'button', 'aria-label': 'Send', disabled: true, onclick: guestSubmit }, SC.icon('send'));
    el.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); guestSubmit(); } });
    el.composer = h('div', { class: 'sc-composer' }, h('div', { class: 'sc-composer-row' }, h('div', { class: 'sc-compose-box' }, el.input), el.send));
    screen(topBar({ title: 'SPOUZY Care', sub: 'Private & encrypted chat', right: headerButtons() }), h('div', { class: 'sc-thread' }, el.messages, el.composer));
    const wait = pendingCode.get();
    if (wait) {
      G.flow = { kind: wait.kind, challenge: wait.challenge };
      await gBot(`Welcome back. Please type the 6-digit code I sent to ${wait.challenge.masked_email}.`, [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
      return expect('code');
    }
    await gBot('Namaste, and welcome to SPOUZY Secure Chat. I am the SPOUZY care assistant, and I am glad you are here.');
    await gBot('To keep what you share private, our chat works with your SPOUZY account. Please log in, or create a free account in a few seconds, right here in the chat.', [
      { id: 'login', label: 'Log in' }, { id: 'signup', label: 'Create an account' }
    ], [{ label: 'How we keep it private', url: 'privacy-policy#secure-chat' }]);
  }

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
  function scrollGuest() { el.messages.scrollTo({ top: el.messages.scrollHeight }); }

  async function gBot(text, options, links) {
    el.typing.hidden = false;
    scrollGuest();
    await sleep(Math.min(1100, 350 + String(text).length * 6));
    el.typing.hidden = true;
    el.inner.querySelectorAll('.sc-option').forEach(b => { b.disabled = true; });
    const m = { id: 'g' + (++G.seq), from: 'bot', kind: options || links ? 'options' : 'text', text, options, links, at: new Date().toISOString() };
    const prev = el.typing.previousElementSibling;
    el.inner.insertBefore(SC.renderMessage(m, { side: 'user', lastOptionsId: m.id, onOption: o => guestChoose(o), embedded, isFollow: !!(prev && prev.classList.contains('is-theirs')) }), el.typing);
    scrollGuest();
  }
  function gUser(text) {
    const m = { id: 'u' + (++G.seq), from: 'user', kind: 'text', text, at: new Date().toISOString() };
    const node = SC.renderMessage(m, { side: 'user' });
    const tk = node.querySelector('.sc-ticks');
    if (tk) tk.remove();
    el.inner.insertBefore(node, el.typing);
    scrollGuest();
  }

  // What the input box expects at each step
  const ASK = {
    login_id: { type: 'email', mode: 'email', auto: 'username', ph: 'Email or mobile number' },
    login_pw: { type: 'password', auto: 'current-password', ph: 'Password' },
    code: { type: 'text', mode: 'numeric', auto: 'one-time-code', ph: '6-digit code' },
    forgot_id: { type: 'email', mode: 'email', auto: 'username', ph: 'Email or mobile number' },
    forgot_pw: { type: 'password', auto: 'new-password', ph: 'New password' },
    su_name: { type: 'text', auto: 'name', ph: 'Your full name' },
    su_email: { type: 'email', mode: 'email', auto: 'email', ph: 'Email address' },
    su_phone: { type: 'tel', mode: 'tel', auto: 'tel', ph: '10-digit mobile number' },
    su_pw: { type: 'password', auto: 'new-password', ph: 'Create a password' }
  };
  function expect(step) {
    G.step = step;
    const a = ASK[step];
    el.input.value = '';
    if (!a) { el.input.disabled = true; el.send.disabled = true; el.input.placeholder = 'Choose an option above'; return; }
    el.input.disabled = false;
    el.send.disabled = false;
    el.input.type = a.type;
    el.input.setAttribute('autocomplete', a.auto);
    if (a.mode) el.input.setAttribute('inputmode', a.mode); else el.input.removeAttribute('inputmode');
    el.input.placeholder = a.ph;
    if (!('ontouchstart' in window)) el.input.focus();
  }

  async function guestChoose(o) {
    if (G.busy) return;
    gUser(o.label);
    const f = G.flow;
    switch (o.id) {
      case 'login': G.flow = {}; await gBot('Please type the email or mobile number of your SPOUZY account.'); return expect('login_id');
      case 'signup': G.flow = {}; await gBot('Happy to help you set it up. What is your full name?'); return expect('su_name');
      case 'forgot':
        if (f.identifier) return startForgot(f.identifier);
        await gBot('No problem. Please type the email or mobile number of your account, and I will email you a code.');
        return expect('forgot_id');
      case 'code_login': return startCodeLogin(f.identifier);
      case 'resend': {
        const r = await SC.api('POST', '/api/auth/customer/code/resend', { challenge_id: f.challenge && f.challenge.challenge_id });
        await gBot(r.ok ? 'I have sent a new code. Please type it here.' : r.message);
        return expect('code');
      }
      case 'keep_pw': return finishForgot('');
      case 'agree': return finishSignup();
      case 'other_id': await gBot('Please type the email or mobile number of your account.'); return expect('login_id');
      case 'cancel': return backToStart();
      default: return null;
    }
  }

  async function backToStart() {
    pendingCode.clear();
    G.flow = {};
    expect(null);
    await gBot('No problem. Would you like to log in or create an account?', [{ id: 'login', label: 'Log in' }, { id: 'signup', label: 'Create an account' }]);
  }

  async function guestSubmit() {
    if (G.busy || !G.step || !ASK[G.step]) return;
    const raw = el.input.value.trim();
    if (!raw) return el.input.focus();
    const secret = ['login_pw', 'forgot_pw', 'su_pw'].includes(G.step);
    gUser(secret ? '••••••••' : raw);
    el.input.value = '';
    el.input.disabled = true; // until the assistant has answered
    el.send.disabled = true;
    G.busy = true;
    const step = G.step;
    try { await guestStep(step, raw); } finally {
      G.busy = false;
      if (G.step === step && ASK[step] && el.input.disabled) expect(step);
    }
  }

  async function guestStep(step, v) {
    const f = G.flow;
    if (step === 'login_id') {
      f.identifier = v;
      await gBot('Thank you. Now please type your password.', [
        { id: 'forgot', label: 'Forgot password' }, S.codeStatus.login_code ? { id: 'code_login', label: 'Email me a login code instead' } : null, { id: 'cancel', label: 'Cancel' }
      ].filter(Boolean));
      return expect('login_pw');
    }
    if (step === 'login_pw') {
      expect(null);
      const r = await SC.api('POST', '/api/auth/customer/login', { identifier: f.identifier, password: v, source: 'Secure Chat' });
      if (r.ok) return welcomed();
      await gBot((r.message || 'That did not work.') + ' Please try your password again.', [
        { id: 'forgot', label: 'Forgot password' }, S.codeStatus.login_code ? { id: 'code_login', label: 'Email me a login code' } : null, { id: 'other_id', label: 'Use a different email or number' }, { id: 'cancel', label: 'Cancel' }
      ].filter(Boolean));
      return expect('login_pw');
    }
    if (step === 'code') {
      const code = v.replace(/\D/g, '');
      if (code.length !== 6) { await gBot('Please type the 6-digit code from the email.'); return expect('code'); }
      expect(null);
      let r;
      if (f.kind === 'login') r = await SC.api('POST', '/api/auth/customer/login/code/verify', { challenge_id: f.challenge.challenge_id, code, source: 'Secure Chat' });
      else if (f.kind === 'signup') r = await SC.api('POST', '/api/auth/customer/register/verify', { challenge_id: f.challenge.challenge_id, code });
      else if (f.kind === 'forgot') {
        f.code = code;
        await gBot('Thank you. Would you like to set a new password now? Type it here, or keep your current password.', [{ id: 'keep_pw', label: 'Keep my current password' }]);
        return expect('forgot_pw');
      }
      if (r && r.ok) return welcomed(f.kind === 'signup');
      await gBot((r && r.message) || 'That code did not work.', [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
      return expect('code');
    }
    if (step === 'forgot_id') { f.identifier = v; return startForgot(v); }
    if (step === 'forgot_pw') {
      if (!STRONG(v)) { await gBot('Please use at least 8 characters, with an upper-case letter, a lower-case letter and a number.', [{ id: 'keep_pw', label: 'Keep my current password' }]); return expect('forgot_pw'); }
      return finishForgot(v);
    }
    if (step === 'su_name') {
      if (v.length < 2) { await gBot('Please type your full name.'); return expect('su_name'); }
      f.name = v.slice(0, 120);
      await gBot(`Thank you, ${f.name.split(/\s+/)[0]}. What is your email address?`);
      return expect('su_email');
    }
    if (step === 'su_email') {
      if (!EMAIL_RE.test(v)) { await gBot('That email does not look right. Please type it again.'); return expect('su_email'); }
      f.email = v;
      await gBot('And your mobile number? Our counsellors use it only if you ask us to call you.');
      return expect('su_phone');
    }
    if (step === 'su_phone') {
      if (v.replace(/\D/g, '').length < 10) { await gBot('Please type a 10-digit mobile number.'); return expect('su_phone'); }
      f.phone = v;
      await gBot('Now please create a password: at least 8 characters, with an upper-case letter, a lower-case letter and a number.');
      return expect('su_pw');
    }
    if (step === 'su_pw') {
      if (!STRONG(v)) { await gBot('That password is not strong enough yet. Please use at least 8 characters, with an upper-case letter, a lower-case letter and a number.'); return expect('su_pw'); }
      f.password = v;
      expect(null);
      return gBot('Last step: please confirm that you agree to our Terms of Use and Privacy Policy.', [{ id: 'agree', label: 'I agree' }, { id: 'cancel', label: 'Cancel' }],
        [{ label: 'Terms of Use', url: 'terms' }, { label: 'Privacy Policy', url: 'privacy-policy' }]);
    }
    return null;
  }

  async function startCodeLogin(identifier) {
    expect(null);
    const r = await SC.api('POST', '/api/auth/customer/login/code', { identifier });
    if (!r.ok) { await gBot(r.message + ' Please type your password instead.'); return expect('login_pw'); }
    G.flow = { kind: 'login', identifier, challenge: r.data };
    pendingCode.set(G.flow);
    await gBot(`I have sent a 6-digit login code to ${r.data.masked_email}. Please type it here.`, [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
    return expect('code');
  }

  async function startForgot(identifier) {
    expect(null);
    const r = await SC.api('POST', '/api/auth/customer/password/forgot', { identifier });
    if (!r.ok) {
      await gBot(r.message || 'I could not send a code right now.', [{ id: 'other_id', label: 'Try a different email or number' }, { id: 'cancel', label: 'Cancel' }]);
      return null;
    }
    G.flow = { kind: 'forgot', identifier, challenge: r.data };
    pendingCode.set(G.flow);
    await gBot(`I have sent a 6-digit code to ${r.data.masked_email}. Please type it here.`, [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
    return expect('code');
  }

  async function finishForgot(newPassword) {
    const f = G.flow;
    expect(null);
    const r = await SC.api('POST', '/api/auth/customer/password/reset', { challenge_id: f.challenge.challenge_id, code: f.code, newPassword });
    if (r.ok) return welcomed();
    await gBot(r.message || 'That did not work.', [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
    return expect('code');
  }

  async function finishSignup() {
    const f = G.flow;
    expect(null);
    const r = await SC.api('POST', '/api/auth/customer/register', { name: f.name, email: f.email, phone: f.phone, password: f.password, consent: true, source: 'Secure Chat' });
    f.password = null;
    if (r.ok && r.raw && r.raw.otp_required) {
      G.flow = { kind: 'signup', challenge: r.data };
      pendingCode.set(G.flow);
      await gBot(`To confirm your email, I have sent a 6-digit code to ${r.data.masked_email}. Please type it here.`, [{ id: 'resend', label: 'Send a new code' }, { id: 'cancel', label: 'Cancel' }]);
      return expect('code');
    }
    if (r.ok) return welcomed(true);
    const errs = r.errors || {};
    const msg = (Object.values(errs)[0]) || r.message || 'The account could not be created.';
    if (errs.email || /email/i.test(msg)) { await gBot(msg + ' Please type a different email address.', [{ id: 'login', label: 'Log in instead' }]); return expect('su_email'); }
    if (errs.phone || /mobile|phone/i.test(msg)) { await gBot(msg + ' Please type your mobile number again.'); return expect('su_phone'); }
    if (errs.password || /password/i.test(msg)) { await gBot(msg); return expect('su_pw'); }
    await gBot(msg, [{ id: 'signup', label: 'Start again' }, { id: 'login', label: 'Log in instead' }]);
    return null;
  }

  async function welcomed(isNew) {
    pendingCode.clear();
    expect(null);
    await gBot(isNew ? 'Your account is ready. Opening your private chat now…' : 'Thank you, you are logged in. Opening your private chat now…');
    await afterLogin();
  }

  async function loadCodeStatus() {
    const r = await SC.api('GET', '/api/auth/customer/email-codes');
    S.codeStatus = r.ok ? r.data || {} : {};
  }

  async function afterLogin() {
    toParent('login');
    await start();
  }

  async function logout() {
    if (S.live) S.live.stop();
    try { await SC.disablePush(S.reg, API); } catch (e) { /* ignore */ }
    await SC.api('POST', '/api/auth/logout', {});
    await SC.media.clear();
    document.cookie = 'spouzy_customer=; Max-Age=0; path=/';
    S.me = null;
    toParent('logout');
    showGuest();
  }

  // ---------------------------------------------------------------------------
  // Chat list (history)
  // ---------------------------------------------------------------------------
  const STATUS_TEXT = { bot: 'With care assistant', waiting: 'Waiting for a counsellor', active: 'With a counsellor', closed: 'Counsellor chat ended' };

  async function loadHome() {
    const r = await SC.api('GET', API);
    if (r.status === 401) return showGuest();
    if (!r.ok) return;
    S.threads = r.data.threads;
    S.blocked = r.data.blocked;
    S.config = r.data.config;
    if (S.view === 'list') drawList();
  }

  function showList() {
    S.view = 'list';
    S.threadId = null;
    drawList();
    loadHome();
    if (S.live) S.live.kick();
  }

  function drawList() {
    const list = h('ul', { class: 'sc-list' });
    S.threads.forEach(t => {
      list.appendChild(h('li', {}, h('button', { class: 'sc-list-item', type: 'button', onclick: () => openThread(t.id) },
        h('span', { class: 'sc-avatar is-light' }, h('img', { src: '/image/securechat/icon-192.png', alt: '' })),
        h('span', { class: 'sc-list-main' },
          h('span', { class: 'sc-list-top' },
            h('span', { class: 'sc-list-name', text: t.service_label ? 'SPOUZY · ' + t.service_label : 'SPOUZY Care' }),
            h('span', { class: 'sc-list-time' + (t.unread ? ' is-unread' : ''), text: SC.listTime(t.last_at) })),
          h('span', { class: 'sc-list-sub' },
            h('span', { class: 'sc-list-preview', text: t.last ? (t.last.from === 'user' ? 'You: ' : '') + t.last.text : 'New chat' }),
            t.unread ? h('span', { class: 'sc-badge', text: String(t.unread) }) : null),
          h('span', { class: 'sc-list-meta' }, h('span', { class: 'sc-pill is-' + t.status, text: STATUS_TEXT[t.status] || t.status }))))));
    });
    screen(
      topBar({ title: 'SPOUZY Secure Chat', sub: 'Your chats', right: headerButtons() }),
      S.blocked ? h('div', { class: 'sc-banner is-danger' }, SC.icon('block'), 'Secure Chat is not available on this account. Please call us on +91 85919 45055.') : null,
      h('div', { class: 'sc-screen', style: 'position:relative;background:#fff' },
        h('div', { class: 'sc-scroll' }, S.threads.length ? list : h('div', { class: 'sc-empty' }, SC.icon('chat'), h('p', { text: 'No chats yet. Start a new chat and our care assistant will guide you.' }))),
        S.blocked ? null : h('button', { class: 'sc-fab', type: 'button', onclick: newChat }, SC.icon('newchat'), 'New chat')));
  }

  async function newChat() {
    const r = await SC.api('POST', API + '/threads', {});
    if (!r.ok) { SC.toast(r.message, 5000); if (S.view !== 'list') showList(); return; }
    S.threads.unshift(r.data.thread);
    openThread(r.data.thread.id, r.data.messages);
  }

  // ---------------------------------------------------------------------------
  // Conversation
  // ---------------------------------------------------------------------------
  let el = {};

  async function openThread(id, initialMessages) {
    S.view = 'thread';
    S.threadId = id;
    S.messages = [];
    S.ids = new Set();
    S.lastId = 0;
    S.typing = null;
    S.upload = null;
    S.thread = S.threads.find(t => t.id === id) || { id, status: 'bot' };
    S.reserved = new Set();
    drawThreadShell();
    // a brand-new chat: the assistant's greeting appears message by message
    if (initialMessages) initialMessages.forEach(m => { if (m.from === 'bot') S.reserved.add(m.id); });
    await loadMessages(true);
    if (initialMessages) await reveal(initialMessages);
    takeDraft();
    if (S.live) S.live.kick();
    toParent('ready');
  }

  function statusLine() {
    if (S.typing) return (S.typing.name || 'Your counsellor') + ' is typing…';
    const t = S.thread || {};
    if (S.blocked) return 'Not available';
    if (t.status === 'bot' || t.status === 'closed') return 'Care assistant · online';
    if (t.status === 'waiting') return 'Care assistant · you are in the queue';
    if (t.status === 'active') return S.counsellorName ? S.counsellorName + ' · SPOUZY counsellor' : 'SPOUZY counsellor';
    return 'Private & encrypted';
  }

  function drawThreadShell() {
    el = {};
    el.messages = h('div', { class: 'sc-messages', role: 'log', 'aria-live': 'polite', 'aria-label': 'Messages' });
    el.inner = h('div', { class: 'sc-messages-inner' });
    el.messages.appendChild(el.inner);
    el.typing = h('div', { class: 'sc-typing-bubble', hidden: true, 'aria-label': 'Typing' }, h('span'), h('span'), h('span'));
    el.inner.append(secureNote(), el.typing);
    el.scrollBtn = h('button', { class: 'sc-scrolldown', type: 'button', hidden: true, 'aria-label': 'Scroll to the newest message', onclick: () => scrollToEnd(true) }, SC.icon('down'));
    el.messages.addEventListener('scroll', () => { if (nearEnd()) el.scrollBtn.hidden = true; });
    el.banner = h('div', { hidden: true });
    el.composer = h('div', { class: 'sc-composer' });
    el.top = topBar({ back: showList, title: 'SPOUZY Care', sub: statusLine(), right: headerButtons() });
    screen(el.top, el.banner, h('div', { class: 'sc-thread' }, el.messages, el.scrollBtn, el.composer));
    drawComposer();
    drawBanner();
  }

  function updateHeader() {
    const sub = document.getElementById('scTopSub');
    if (sub) { sub.textContent = statusLine(); sub.classList.toggle('is-typing', !!S.typing); }
    if (el.typing) { el.typing.hidden = !S.typing && !S.botTyping; if (S.typing && nearEnd()) scrollToEnd(); }
  }

  function drawBanner() {
    if (!el.banner) return;
    const t = S.thread || {};
    let node = null;
    if (S.blocked) node = h('div', { class: 'sc-banner is-danger' }, SC.icon('block'), 'Secure Chat is not available on this account. Please call us on +91 85919 45055.');
    else if (t.status === 'waiting') node = h('div', { class: 'sc-banner is-info' }, SC.icon('clock'), `A SPOUZY counsellor will join you shortly${S.config && S.config.hours_text ? ' (available ' + S.config.hours_text + ')' : ''}. Until then, the care assistant is here for you.`);
    const fresh = node || h('div', { hidden: true });
    el.banner.replaceWith(fresh);
    el.banner = fresh;
  }

  function nearEnd() { return el.messages.scrollHeight - el.messages.scrollTop - el.messages.clientHeight < 140; }
  function scrollToEnd(smooth) {
    el.messages.scrollTo({ top: el.messages.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    el.scrollBtn.hidden = true;
  }

  function lastOptionsId() {
    for (let i = S.messages.length - 1; i >= 0; i--) {
      const m = S.messages[i];
      // the client wrote, a counsellor joined or wrote: earlier answer buttons are done
      if (m.from === 'user' || m.from === 'staff' || m.kind === 'system') return null;
      if (m.options && m.options.length) return m.id;
    }
    return null;
  }

  function renderOne(m, prev) {
    const isFollow = prev && prev.from === m.from && m.kind !== 'system' && prev.kind !== 'system' && prev.kind !== 'summary' && (new Date(m.at) - new Date(prev.at) < 5 * 60 * 1000) && SC.day(prev.at) === SC.day(m.at);
    return SC.renderMessage(m, { side: 'user', thread: S.thread, lastOptionsId: lastOptionsId(), onOption: chooseOption, mediaNode, embedded, isFollow });
  }

  async function reveal(list) {
    const bots = list.filter(m => m.from === 'bot');
    addMessages(list.filter(m => m.from !== 'bot'));
    bots.forEach(m => S.reserved.add(m.id));
    for (const m of bots) {
      if (S.ids.has(m.id) || S.view !== 'thread') { S.reserved.delete(m.id); continue; }
      S.botTyping = true;
      el.typing.hidden = false;
      if (nearEnd()) scrollToEnd();
      const len = String(m.text || '').length + (m.lines ? 80 : 0) + (m.plans ? 120 : 0);
      await new Promise(r => setTimeout(r, Math.min(1400, 380 + len * 5)));
      S.botTyping = false;
      el.typing.hidden = !S.typing;
      S.reserved.delete(m.id);
      addMessages([m], true);
    }
  }

  function addMessages(list, force) {
    const stick = nearEnd();
    let added = 0;
    let fromTeam = false;
    list.forEach(m => {
      if (S.ids.has(m.id) || (S.reserved.has(m.id) && !force)) return;
      const prev = S.messages[S.messages.length - 1];
      S.ids.add(m.id);
      S.messages.push(m);
      if (!prev || SC.day(prev.at) !== SC.day(m.at)) el.inner.insertBefore(h('div', { class: 'sc-day', text: SC.day(m.at) }), el.typing);
      el.inner.insertBefore(renderOne(m, prev), el.typing);
      if (m.id > S.lastId) S.lastId = m.id;
      if (m.from === 'staff' && m.by) S.counsellorName = m.by;
      if (m.from !== 'user') fromTeam = true;
      added++;
    });
    if (!added) return;
    refreshOptions();
    if (stick || !fromTeam) scrollToEnd(); else el.scrollBtn.hidden = false;
    updateHeader();
  }

  function refreshOptions() {
    const active = lastOptionsId();
    el.inner.querySelectorAll('.sc-msg').forEach(node => {
      const on = Number(node.dataset.id) === active;
      node.querySelectorAll('.sc-option').forEach(b => { b.disabled = !on; });
    });
    if (el.quick) drawQuick();
  }

  function refreshTicks() {
    el.inner.querySelectorAll('.sc-msg.is-mine').forEach(node => {
      const id = Number(node.dataset.id);
      const old = node.querySelector('.sc-ticks');
      if (!old || !id) return;
      const t = S.thread || {};
      const state = t.team_read_id >= id ? 'read' : t.team_delivered_id >= id ? 'delivered' : 'sent';
      old.replaceWith(SC.ticks(state));
    });
  }

  function loadMessages(full) {
    S.loadChain = S.loadChain.then(async () => {
      if (S.view !== 'thread' || !S.threadId) return;
      const id = S.threadId;
      const read = document.visibilityState === 'visible' ? '1' : '0';
      const r = await SC.api('GET', `${API}/threads/${id}/messages?after=${full ? 0 : S.lastId}&read=${read}`);
      if (S.threadId !== id) return;
      if (r.status === 401) return showGuest();
      if (!r.ok) { if (r.status === 404) { SC.toast(r.message); showList(); } return; }
      const prevStatus = S.thread && S.thread.status;
      S.thread = Object.assign({}, S.thread, r.data.thread);
      S.blocked = r.data.blocked;
      S.typing = r.data.typing;
      addMessages(r.data.messages);
      refreshMedia(S.messages, r.data.media_state);
      refreshTicks();
      updateHeader();
      if (prevStatus !== S.thread.status || full) { drawBanner(); drawComposer(); }
      drawQuick();
    });
    return S.loadChain;
  }

  // ---------- sending ----------
  async function send(text, option) {
    const clean = String(text || '').trim();
    if (!clean || !S.threadId) return;
    const tempId = 'p' + Date.now();
    const temp = { id: tempId, from: 'user', kind: 'text', text: clean, at: new Date().toISOString(), pending: true };
    const tempNode = SC.renderMessage(temp, { side: 'user', thread: S.thread });
    el.inner.insertBefore(tempNode, el.typing);
    scrollToEnd();
    if (option) el.inner.querySelectorAll('.sc-option').forEach(b => { b.disabled = true; });
    const r = await SC.api('POST', `${API}/threads/${S.threadId}/messages`, { text: clean, option_id: option ? option.id : undefined });
    tempNode.remove();
    if (!r.ok) {
      if (r.code === 'BLOCKED') { S.blocked = true; drawBanner(); drawComposer(); }
      SC.toast(r.message || 'Your message was not sent.', 4500);
      if (!option && el.input && !el.input.value) { el.input.value = clean; el.fit(); }
      refreshOptions();
      return;
    }
    const before = S.thread.status;
    S.thread = Object.assign({}, S.thread, r.data.thread);
    refreshTicks();
    await reveal(r.data.messages);
    if (before !== S.thread.status) { drawBanner(); drawComposer(); }
    updateHeader();
    drawQuick();
  }

  function chooseOption(o) {
    if (o.id === 'book' || o.id === 'plans') { /* links are shown under the message */ }
    send(o.label, o);
  }

  async function talkToCounsellor() {
    const r = await SC.api('POST', `${API}/threads/${S.threadId}/counsellor`, {});
    if (!r.ok) return SC.toast(r.message);
    S.thread = Object.assign({}, S.thread, r.data.thread);
    await reveal(r.data.messages);
    drawBanner(); drawComposer(); updateHeader();
  }

  function drawQuick() {
    if (!el.quick) return;
    SC.clear(el.quick);
    const t = S.thread || {};
    if (S.blocked) return;
    // shown unless the latest question already offers "Talk to a counsellor"
    const lastOpts = S.messages.find(m => m.id === lastOptionsId());
    const offered = lastOpts && lastOpts.options.some(o => o.id === 'human');
    if ((t.status === 'bot' || t.status === 'closed') && !offered) el.quick.appendChild(h('button', { class: 'sc-option is-human', type: 'button', onclick: talkToCounsellor }, 'Talk to a counsellor'));
    el.quick.hidden = !el.quick.childNodes.length;
  }

  /** Talking with the care assistant: questions are welcome; with a counsellor: a plain message */
  function placeholderText() {
    return S.thread && S.thread.status === 'active' ? 'Type a message' : 'Type a message or a question…';
  }

  function drawComposer() {
    if (!el.composer) return;
    SC.clear(el.composer);
    if (S.blocked) return;
    el.quick = h('div', { class: 'sc-quick' });
    el.uploadRow = h('div', { hidden: true });
    el.input = h('textarea', { class: 'sc-textarea', rows: '1', placeholder: placeholderText(), 'aria-label': 'Message', maxlength: '2000' });
    el.fit = SC.autoGrow(el.input);
    el.file = h('input', { type: 'file', accept: 'image/*,video/mp4,video/quicktime,video/webm', hidden: true, onchange: onFile });
    el.send = h('button', { class: 'sc-send', type: 'button', 'aria-label': 'Send', onclick: onSend }, SC.icon('send'));
    el.input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); onSend(); }
    });
    el.input.addEventListener('input', () => {
      if (Date.now() - S.sendingTypingAt > 3000 && el.input.value.trim()) {
        S.sendingTypingAt = Date.now();
        SC.api('POST', `${API}/threads/${S.threadId}/typing`, {});
      }
    });
    el.composer.append(el.quick, el.uploadRow, h('div', { class: 'sc-composer-row' },
      h('div', { class: 'sc-compose-box' },
        h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Share a photo or video', title: 'Photo or video (up to 5 MB)', onclick: () => el.file.click() }, SC.icon('attach')),
        el.input, el.file),
      el.send));
    drawQuick();
  }

  async function onSend() {
    if (S.upload) return sendUpload();
    const text = el.input.value;
    if (!text.trim()) { el.input.focus(); return; }
    el.input.value = '';
    el.fit();
    send(text);
  }

  // ---------- photos & videos ----------
  async function onFile() {
    const file = el.file.files && el.file.files[0];
    el.file.value = '';
    if (!file) return;
    try {
      const prepared = await SC.prepareFile(file);
      S.upload = Object.assign(prepared, { viewLimit: 0, preview: URL.createObjectURL(prepared.blob) });
      drawUploadRow();
    } catch (e) {
      SC.toast(e.message, 5000);
    }
  }

  function drawUploadRow() {
    const u = S.upload;
    let fresh;
    if (!u) fresh = h('div', { hidden: true });
    else {
      const seg = h('div', { class: 'sc-seg', role: 'group', 'aria-label': 'How many times it can be opened' });
      [[0, 'Normal'], [1, 'View once'], [2, 'View twice']].forEach(([v, label]) => seg.appendChild(h('button', { type: 'button', class: u.viewLimit === v ? 'is-on' : '', 'aria-pressed': String(u.viewLimit === v), text: label, onclick: () => { u.viewLimit = v; drawUploadRow(); } })));
      fresh = h('div', { class: 'sc-upload-row' },
        u.kind === 'video' ? h('span', { class: 'sc-upload-thumb', style: 'display:grid;place-items:center;color:#8a402f' }, SC.icon('video')) : h('img', { class: 'sc-upload-thumb', src: u.preview, alt: '' }),
        h('div', { class: 'sc-upload-info' },
          h('div', { class: 'sc-upload-name', text: (u.kind === 'video' ? 'Video' : 'Photo') + ' · ' + Math.max(1, Math.round(u.size / 1024)) + ' KB' }),
          seg,
          h('div', { class: 'sc-progress', hidden: true }, h('span'))),
        h('button', { class: 'sc-icon-btn is-dark', type: 'button', 'aria-label': 'Remove', onclick: () => { URL.revokeObjectURL(u.preview); S.upload = null; drawUploadRow(); } }, SC.icon('close')));
    }
    el.uploadRow.replaceWith(fresh);
    el.uploadRow = fresh;
    if (el.input) el.input.placeholder = u ? 'Add a caption (optional)' : placeholderText();
  }

  async function sendUpload() {
    const u = S.upload;
    if (!u || u.busy) return;
    u.busy = true;
    el.send.disabled = true;
    const bar = el.uploadRow.querySelector('.sc-progress');
    if (bar) bar.hidden = false;
    const fd = new FormData();
    fd.append('view_limit', String(u.viewLimit));
    fd.append('caption', el.input.value.trim().slice(0, 300));
    fd.append('file', u.blob, u.name);
    const r = await SC.upload(`${API}/threads/${S.threadId}/media`, fd, p => { const s = bar && bar.querySelector('span'); if (s) s.style.width = Math.round(p * 100) + '%'; });
    el.send.disabled = false;
    u.busy = false;
    if (!r.ok) { SC.toast(r.message, 5000); if (bar) bar.hidden = true; return; }
    const msg = r.data.messages[0];
    if (msg && msg.media && !u.viewLimit) await SC.media.put(msg.media.uuid, u.blob, { mine: true });
    URL.revokeObjectURL(u.preview);
    S.upload = null;
    el.input.value = '';
    el.fit();
    drawUploadRow();
    addMessages(r.data.messages);
  }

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

  function state(box, icon, text, action) {
    SC.clear(box);
    box.appendChild(h('div', { class: 'sc-media-state' }, SC.icon(icon), h('span', { text }), action || null));
  }

  function showBlob(box, blob, kind) {
    SC.clear(box);
    const url = URL.createObjectURL(blob);
    if (kind === 'video') box.appendChild(h('video', { src: url, controls: true, playsinline: true, preload: 'metadata' }));
    else box.appendChild(h('img', { src: url, alt: 'Shared photo', loading: 'lazy', onclick: () => SC.viewer({ blob, kind, title: 'Photo', allowSave: true, fileName: 'spouzy-chat-photo.jpg' }) }));
  }

  async function fillMedia(box, m) {
    const md = m.media || {};
    const label = md.kind === 'video' ? 'Video' : 'Photo';
    if (md.view_limit) {
      const kindText = md.view_limit === 1 ? 'view once' : 'view twice';
      if (md.mine) {
        const opened = md.status === 'viewed' ? 'Opened' : (md.views_left < md.view_limit ? 'Opened ' + (md.view_limit - md.views_left) + ' time' : 'Not opened yet');
        return state(box, md.view_limit === 1 ? 'once' : 'twice', `${label} · ${kindText} · ${opened}`);
      }
      if (md.status === 'stored' && md.views_left > 0) {
        const btn = h('button', { class: 'sc-viewonce', type: 'button' }, SC.icon(md.view_limit === 1 ? 'once' : 'twice'), `View ${label.toLowerCase()} (${md.views_left} ${md.views_left === 1 ? 'view' : 'views'} left)`);
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          const r = await SC.fetchBlob(`${API}/media/${md.uuid}?view=1`);
          if (!r.ok) { SC.toast(r.message); return state(box, 'eye', `${label} · opened`); }
          md.views_left = Math.max(0, md.views_left - 1);
          SC.viewer({ blob: r.blob, kind: md.kind, title: `${label} · ${kindText}`, note: r.final ? 'This was the last view. It disappears when you close it.' : 'You can open it one more time.', allowSave: false });
          if (r.final || !md.views_left) state(box, 'eye', `${label} · opened`); else fillMedia(box, m);
        });
        SC.clear(box);
        return box.appendChild(h('div', { class: 'sc-media-state' }, btn));
      }
      return state(box, 'eye', `${label} · opened`);
    }
    const local = await SC.media.get(md.uuid);
    if (local && local.blob) return showBlob(box, local.blob, md.kind);
    if (md.status === 'stored') {
      state(box, md.kind === 'video' ? 'video' : 'image', 'Loading…');
      const r = await SC.fetchBlob(`${API}/media/${md.uuid}`);
      if (!r.ok) return state(box, 'alert', r.message);
      await SC.media.put(md.uuid, r.blob, { mine: !!md.mine });
      if (!md.mine) SC.api('POST', `${API}/media/${md.uuid}/ack`, {});
      return showBlob(box, r.blob, md.kind);
    }
    return state(box, md.kind === 'video' ? 'video' : 'image', md.mine ? `${label} sent · saved on the counsellor’s device` : `${label} is no longer on the server`);
  }

  // ---------------------------------------------------------------------------
  // Live updates
  // ---------------------------------------------------------------------------
  function startLive() {
    if (S.live) S.live.stop();
    S.live = SC.live({
      path: API + '/updates',
      params: () => (S.view === 'thread' && S.threadId ? { thread: S.threadId } : {}),
      onUpdate: async (u) => {
        if (u.authLost) return showGuest();
        if (S.view === 'thread') {
          const wasTyping = !!S.typing;
          S.typing = u.typing && u.typing.who === 'team' ? u.typing : null;
          if (u.changed || u.first) await loadMessages(false);
          else if (wasTyping !== !!S.typing) updateHeader();
        } else if (S.view === 'list' && (u.changed || u.first)) {
          await loadHome();
        }
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.view === 'thread') loadMessages(false);
  });
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.source !== 'spouzy-site') return;
    if (e.data.action === 'draft' && typeof e.data.text === 'string' && el.input) { el.input.value = e.data.text.slice(0, 2000); el.fit(); el.input.focus(); }
  });

  // A message prepared on the website (for example an application summary) waits here until the chat opens
  function takeDraft() {
    try {
      const d = sessionStorage.getItem('spouzySecureChatDraft');
      if (d && el.input) { sessionStorage.removeItem('spouzySecureChatDraft'); el.input.value = d.slice(0, 2000); el.fit(); }
    } catch (e) { /* storage blocked */ }
  }

  start();
})();
