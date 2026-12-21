/**
 * SPOUZY Secure Chat — shared code for the client app (/secure-chat) and the team app (/team-chat).
 * Everything a person types is shown with textContent (never as HTML), links are limited to SPOUZY's own
 * pages, phone and email, and photos saved on this device are kept in this browser's private storage.
 */
(function () {
  'use strict';
  const SC = window.SC = {};

  // ---------------------------------------------------------------------------
  // Icons (fixed SVG drawings, no user content)
  // ---------------------------------------------------------------------------
  const P = {
    back: '<path d="M15 18l-6-6 6-6"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/>',
    more: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
    send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/>',
    attach: '<path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
    video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="M22 8l-6 4 6 4V8z"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    once: '<circle cx="12" cy="12" r="9"/><path d="M11 9l2-1v8"/>',
    twice: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 5 .3c0 1.7-5 3.2-5 6.2h5"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    chat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5a8.5 8.5 0 0 1 8 8v.5z"/>',
    newchat: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5a8.5 8.5 0 0 1 8 8v.5z"/><path d="M12 8v6M9 11h6"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    filter: '<path d="M22 3H2l8 9.5V19l4 2v-8.5L22 3z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
    block: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M22 6l-10 7L2 6"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    belloff: '<path d="M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17.9 17.9 0 0 1 18 8M6.3 6.3A5.9 5.9 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M1 1l22 22"/>',
    install: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><path d="M15 3h6v6M10 14L21 3"/>',
    sparkle: '<path d="M12 3l1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z"/><path d="M19 15l.8 1.9 1.9.8-1.9.8L19 20.4l-.8-1.9-1.9-.8 1.9-.8z"/>',
    alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
    refresh: '<path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10M1 14l4.6 4.4A9 9 0 0 0 20.5 15"/>'
  };
  SC.icon = function (name, cls) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);
    svg.innerHTML = P[name] || '';
    return svg;
  };
  SC.ticks = function (state) {
    const span = document.createElement('span');
    span.className = 'sc-ticks' + (state === 'read' ? ' is-read' : '');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 18 11');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.7');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = state === 'pending' ? '<circle cx="9" cy="5.5" r="4.3"/><path d="M9 3.2v2.4l1.6 1"/>'
      : state === 'sent' ? '<path d="M3.5 6l3 3 7-7.5"/>'
        : '<path d="M1 6l3 3 7-7.5"/><path d="M6.5 8.6l.4.4 7-7.5"/>';
    span.title = { pending: 'Sending', sent: 'Sent', delivered: 'Delivered', read: 'Read' }[state] || '';
    span.appendChild(svg);
    return span;
  };

  // ---------------------------------------------------------------------------
  // Small DOM helper: h('div', { class: 'x', onclick: fn, text: 'Hi' }, child, ...)
  // ---------------------------------------------------------------------------
  SC.h = function (tag, props) {
    const el = document.createElement(tag);
    const p = props || {};
    Object.keys(p).forEach(k => {
      const v = p[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') el.setAttribute('style', v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.keys(v).forEach(d => { el.dataset[d] = v[d]; });
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  };
  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(x => append(el, x)); return; }
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  SC.clear = el => { while (el && el.firstChild) el.removeChild(el.firstChild); return el; };

  // ---------------------------------------------------------------------------
  // Server calls (same site only, with the anti-forgery token)
  // ---------------------------------------------------------------------------
  SC.cookie = function (name) {
    const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  };
  async function ensureCsrf() {
    if (!SC.cookie('spouzy_csrf')) { try { await fetch('/api/health', { credentials: 'same-origin', cache: 'no-store' }); } catch (e) { /* offline */ } }
  }
  SC.api = async function (method, path, body, opts) {
    const o = opts || {};
    if (method !== 'GET') await ensureCsrf();
    const init = { method, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: o.signal };
    if (body !== undefined && body !== null) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    if (method !== 'GET') init.headers['X-CSRF-Token'] = SC.cookie('spouzy_csrf');
    try {
      const res = await fetch(path, init);
      const json = await res.json().catch(() => ({}));
      const out = { ok: res.ok && json.success !== false, status: res.status, data: json.data !== undefined ? json.data : json, message: json.message || '', errors: json.errors || null, code: json.code || null, raw: json };
      if (!out.ok && !out.message) out.message = res.status >= 500 ? 'The server could not complete this right now. Please try again.' : 'Something went wrong. Please try again.';
      return out;
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, status: 0, aborted: true, message: '' };
      return { ok: false, status: 0, message: 'No connection. Please check your internet and try again.' };
    }
  };
  /** Upload with progress (photos and videos) */
  SC.upload = async function (path, formData, onProgress) {
    await ensureCsrf();
    return new Promise(resolve => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', path);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-CSRF-Token', SC.cookie('spouzy_csrf'));
      xhr.setRequestHeader('Accept', 'application/json');
      xhr.upload.onprogress = e => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onload = () => {
        let json = {};
        try { json = JSON.parse(xhr.responseText); } catch (e) { json = {}; }
        resolve({ ok: xhr.status >= 200 && xhr.status < 300 && json.success !== false, status: xhr.status, data: json.data, message: json.message || (xhr.status === 413 ? 'The file is larger than 5 MB.' : 'The file could not be sent. Please try again.') });
      };
      xhr.onerror = () => resolve({ ok: false, status: 0, message: 'No connection. The file was not sent.' });
      xhr.send(formData);
    });
  };
  /** Download a protected file as a blob */
  SC.fetchBlob = async function (path) {
    try {
      const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        return { ok: false, status: res.status, message: j.message || 'This file is not available.', code: j.code };
      }
      return { ok: true, blob: await res.blob(), final: res.headers.get('X-Media-Final') === '1', viewsLeft: res.headers.get('X-Views-Left') };
    } catch (e) {
      return { ok: false, status: 0, message: 'No connection. Please try again.' };
    }
  };

  // ---------------------------------------------------------------------------
  // Dates and times (device time)
  // ---------------------------------------------------------------------------
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  SC.time = d => new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  SC.day = function (d) {
    const x = new Date(d);
    const now = new Date();
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (sameDay(x, now)) return 'Today';
    if (sameDay(x, y)) return 'Yesterday';
    return x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: x.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  SC.listTime = function (d) {
    if (!d) return '';
    const x = new Date(d);
    const now = new Date();
    if (sameDay(x, now)) return SC.time(x);
    const y = new Date(now); y.setDate(now.getDate() - 1);
    if (sameDay(x, y)) return 'Yesterday';
    return x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };
  SC.dateTime = d => d ? new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  SC.initials = function (name) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
  };

  // ---------------------------------------------------------------------------
  // Toasts, sheets, confirmations
  // ---------------------------------------------------------------------------
  let toastTimer = null;
  SC.toast = function (text, ms) {
    let t = document.querySelector('.sc-toast');
    if (!t) { t = SC.h('div', { class: 'sc-toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 3200);
  };
  SC.sheet = function ({ title, body, actions, onClose }) {
    const prevFocus = document.activeElement;
    const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const sheet = SC.h('div', { class: 'sc-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' },
      SC.h('div', { class: 'sc-sheet-head' }, SC.h('h3', { text: title || '' }), SC.h('button', { class: 'sc-icon-btn is-dark', type: 'button', 'aria-label': 'Close', onclick: close }, SC.icon('close'))),
      body,
      actions && actions.length ? SC.h('div', { class: 'sc-sheet-actions' }, actions.map(a => SC.h('button', {
        type: 'button', class: 'sc-btn ' + (a.kind ? 'is-' + a.kind : ''), text: a.label,
        onclick: async (e) => { const r = a.onClick ? await a.onClick(e) : undefined; if (r !== false) close(); }
      }))) : null);
    const overlay = SC.h('div', { class: 'sc-overlay', onclick: e => { if (e.target === overlay) close(); } }, sheet);
    document.body.appendChild(overlay);
    document.addEventListener('keydown', onKey);
    const f = sheet.querySelector('input, textarea, select, .sc-sheet-actions .sc-btn');
    setTimeout(() => (f || sheet.querySelector('button')).focus(), 30);
    return close;
  };
  SC.confirm = function (title, text, okLabel, danger) {
    return new Promise(resolve => {
      let answered = false;
      SC.sheet({
        title,
        body: SC.h('p', { text }),
        actions: [{ label: 'Cancel', kind: 'light', onClick: () => { answered = true; resolve(false); } }, { label: okLabel || 'OK', kind: danger ? 'danger' : '', onClick: () => { answered = true; resolve(true); } }],
        onClose: () => { if (!answered) resolve(false); }
      });
    });
  };
  SC.menu = function (anchor, items) {
    const existing = document.querySelector('.sc-menu');
    if (existing) { existing.remove(); return; }
    const m = SC.h('div', { class: 'sc-menu', role: 'menu' }, items.filter(Boolean).map(it => it.href
      ? SC.h('a', { href: it.href, role: 'menuitem', target: it.target || null, rel: it.target ? 'noopener' : null }, SC.icon(it.icon), it.label)
      : SC.h('button', { type: 'button', role: 'menuitem', onclick: () => { m.remove(); it.onClick(); } }, SC.icon(it.icon), it.label)));
    (anchor.closest('.sc-top') || document.body).appendChild(m);
    const off = e => { if (!m.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) { m.remove(); document.removeEventListener('click', off, true); } };
    setTimeout(() => document.addEventListener('click', off, true), 0);
    const first = m.querySelector('button, a');
    if (first) first.focus();
  };

  // ---------------------------------------------------------------------------
  // Safe links: only SPOUZY pages, phone and email
  // ---------------------------------------------------------------------------
  SC.safeUrl = function (url) {
    const u = String(url || '').trim();
    if (/^tel:\+?[0-9 ]{3,20}$/.test(u) || /^mailto:[^\s@<>"]+@[^\s@<>"]+$/.test(u)) return u;
    if (/^\/?[a-z0-9][a-z0-9-]*(\?[a-zA-Z0-9=&%._+-]*)?(#[a-zA-Z0-9_-]*)?$/.test(u)) return '/' + u.replace(/^\//, '');
    if (/^https:\/\/(www\.)?spouzy\.com(\/[^\s<>"]*)?$/.test(u)) return u;
    return null;
  };

  // ---------------------------------------------------------------------------
  // Photos & videos kept on this device (IndexedDB, this browser only)
  // ---------------------------------------------------------------------------
  const DB_NAME = 'spouzy-secure-chat';
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) return reject(new Error('no-idb'));
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('media')) d.createObjectStore('media', { keyPath: 'uuid' }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'k' }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    dbp.catch(() => { dbp = null; });
    return dbp;
  }
  function tx(store, mode, fn) {
    return db().then(d => new Promise((resolve, reject) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      const req = fn(s);
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    })).catch(() => null);
  }
  SC.media = {
    get: uuid => tx('media', 'readonly', s => s.get(uuid)),
    put: (uuid, blob, extra) => tx('media', 'readwrite', s => s.put(Object.assign({ uuid, blob, at: Date.now() }, extra || {}))),
    del: uuid => tx('media', 'readwrite', s => s.delete(uuid)),
    clear: () => tx('media', 'readwrite', s => s.clear()),
    owner: () => tx('meta', 'readonly', s => s.get('owner')).then(r => (r ? r.v : null)),
    setOwner: v => tx('meta', 'readwrite', s => s.put({ k: 'owner', v }))
  };
  /** Photos saved for another account on this device are removed when someone else logs in */
  SC.claimDevice = async function (ownerKey) {
    const current = await SC.media.owner();
    if (current && current !== ownerKey) await SC.media.clear();
    await SC.media.setOwner(ownerKey);
  };

  // ---------------------------------------------------------------------------
  // Preparing a photo before upload: turned the right way, resized, saved as JPEG without hidden details
  // ---------------------------------------------------------------------------
  const MAX_BYTES = 5 * 1024 * 1024;
  SC.prepareFile = async function (file) {
    if (!file) throw new Error('Please choose a photo or a video.');
    const type = String(file.type || '').toLowerCase();
    const isVideo = /^video\//.test(type) || /\.(mp4|mov|webm|m4v)$/i.test(file.name || '');
    if (isVideo) {
      if (file.size > MAX_BYTES) throw new Error('This video is larger than 5 MB. Please choose a shorter video.');
      return { blob: file, kind: 'video', name: file.name || 'video.mp4', size: file.size };
    }
    let bitmap = null;
    try {
      bitmap = window.createImageBitmap ? await createImageBitmap(file, { imageOrientation: 'from-image' }) : null;
    } catch (e) { bitmap = null; }
    if (!bitmap) {
      bitmap = await new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This photo format cannot be opened here. Please choose a JPG or PNG photo, or take a screenshot of it.')); };
        img.src = url;
      });
    }
    const w0 = bitmap.width || bitmap.naturalWidth;
    const h0 = bitmap.height || bitmap.naturalHeight;
    const scale = Math.min(1, 2048 / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (bitmap.close) bitmap.close();
    let quality = 0.86;
    let blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality));
    while (blob && blob.size > MAX_BYTES && quality > 0.4) { quality -= 0.15; blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', quality)); }
    if (!blob) throw new Error('This photo could not be prepared. Please try another photo.');
    if (blob.size > MAX_BYTES) throw new Error('This photo is too large. Please choose a smaller photo.');
    return { blob, kind: 'image', name: 'photo.jpg', size: blob.size };
  };

  // ---------------------------------------------------------------------------
  // Install as an app, and phone/computer notifications
  // ---------------------------------------------------------------------------
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; document.dispatchEvent(new Event('sc-installable')); });
  window.addEventListener('appinstalled', () => { deferredPrompt = null; SC.toast('SPOUZY Secure Chat is installed.'); });
  SC.isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  SC.isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  SC.canInstall = () => !SC.isStandalone() && (!!deferredPrompt || SC.isIOS());
  SC.install = async function (appName) {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      deferredPrompt = null;
      return choice && choice.outcome === 'accepted';
    }
    const ios = SC.isIOS();
    SC.sheet({
      title: 'Install ' + appName,
      body: SC.h('div', {},
        ios
          ? SC.h('ol', {}, SC.h('li', { text: 'Open this page in Safari.' }), SC.h('li', { text: 'Tap the Share button (square with an arrow).' }), SC.h('li', { text: 'Choose “Add to Home Screen”, then “Add”.' }), SC.h('li', { text: 'Open ' + appName + ' from your home screen. Notifications work only from the installed app.' }))
          : SC.h('ol', {}, SC.h('li', { text: 'Android (Chrome): tap the ⋮ menu → “Install app” or “Add to Home screen”.' }), SC.h('li', { text: 'Computer (Chrome or Edge): click the install icon at the right end of the address bar, or ⋮ menu → “Install SPOUZY…”.' }), SC.h('li', { text: 'Mac (Safari): File → “Add to Dock”.' })),
        SC.h('p', { class: 'sc-muted', text: 'The app opens in its own window and stays signed in on this device until you log out.' })),
      actions: [{ label: 'OK' }]
    });
    return false;
  };

  SC.registerSW = async function (url, scope) {
    if (!('serviceWorker' in navigator)) return null;
    try { return await navigator.serviceWorker.register(url, { scope }); } catch (e) { return null; }
  };
  const keyBytes = b64 => {
    const pad = '='.repeat((4 - (b64.length % 4)) % 4);
    const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  };
  SC.pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  SC.pushState = async function (reg) {
    if (!SC.pushSupported() || !reg) return SC.isIOS() && !SC.isStandalone() ? 'install-first' : 'unsupported';
    if (Notification.permission === 'denied') return 'blocked';
    const sub = await reg.pushManager.getSubscription().catch(() => null);
    return sub && Notification.permission === 'granted' ? 'on' : 'off';
  };
  SC.enablePush = async function (reg, apiBase, publicKey) {
    if (!SC.pushSupported() || !reg) {
      SC.toast(SC.isIOS() && !SC.isStandalone() ? 'On iPhone, install the app first (Share → Add to Home Screen), then switch on notifications from the app.' : 'This browser cannot show notifications.', 5000);
      return false;
    }
    if (!publicKey) { SC.toast('Notifications are not available right now.'); return false; }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { SC.toast('Notifications are blocked. You can allow them in this browser’s site settings.', 5000); return false; }
    try {
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const r = await SC.api('POST', apiBase + '/push', { subscription: sub.toJSON() });
      if (!r.ok) throw new Error(r.message);
      SC.toast('Notifications are on for this device.');
      return true;
    } catch (e) {
      SC.toast('Could not switch on notifications: ' + (e.message || 'please try again'), 5000);
      return false;
    }
  };
  SC.disablePush = async function (reg, apiBase) {
    try {
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) { await SC.api('DELETE', apiBase + '/push', { endpoint: sub.endpoint }); await sub.unsubscribe(); }
      SC.toast('Notifications are off for this device.');
    } catch (e) { /* ignore */ }
  };

  // A soft sound for new messages (no audio file needed)
  let audioCtx = null;
  SC.ping = function () {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(880, audioCtx.currentTime);
      o.frequency.exponentialRampToValueAtTime(1320, audioCtx.currentTime + 0.12);
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.18, audioCtx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + 0.4);
    } catch (e) { /* no sound */ }
  };

  // ---------------------------------------------------------------------------
  // Live updates: ask the server "anything new?"; it answers at once or within 25 seconds
  // ---------------------------------------------------------------------------
  SC.live = function ({ path, params, onUpdate }) {
    let stopped = false;
    let v = '';
    let tv = '';
    let ctrl = null;
    let failures = 0;
    async function loop() {
      while (!stopped) {
        ctrl = new AbortController();
        const q = new URLSearchParams(Object.assign({ v, tv }, params ? params() : {}));
        const r = await SC.api('GET', path + '?' + q.toString(), null, { signal: ctrl.signal });
        if (stopped) break;
        if (r.aborted) continue;
        if (!r.ok) {
          if (r.status === 401 || r.status === 403) { onUpdate({ authLost: true, status: r.status }); break; }
          failures++;
          await new Promise(res => setTimeout(res, Math.min(30000, 1500 * failures)));
          continue;
        }
        failures = 0;
        const d = r.data || {};
        const changed = d.v !== v;
        const typingChanged = d.tv !== tv;
        const first = !v;
        v = d.v || v;
        tv = d.tv !== undefined ? d.tv : tv;
        if (changed || typingChanged) await onUpdate({ changed: changed && !first, first, typing: d.typing || null, typingThreads: d.typing_threads || [] });
      }
    }
    loop();
    return {
      stop() { stopped = true; if (ctrl) ctrl.abort(); },
      kick() { if (ctrl) ctrl.abort(); } // ask again now (e.g. another chat was opened)
    };
  };

  // ---------------------------------------------------------------------------
  // Messages
  // ---------------------------------------------------------------------------
  /**
   * ctx: { side: 'user'|'team', thread, lastOptionsId, onOption(option, msg), mediaNode(msg), embedded, isFollow }
   */
  SC.renderMessage = function (m, ctx) {
    const h = SC.h;
    if (m.kind === 'system') return h('div', { class: 'sc-sys', dataset: { id: String(m.id) } }, m.text || '');
    const ours = ctx.side === 'user' ? m.from === 'user' : (m.from === 'staff' || m.from === 'bot');
    const isBot = m.from === 'bot';
    const wide = m.kind === 'summary' || m.kind === 'plans' || (m.options && m.options.length > 3);
    const wrap = h('div', { class: 'sc-msg ' + (ours ? 'is-mine' : 'is-theirs') + (wide ? ' is-wide' : '') + (ctx.isFollow ? ' is-follow' : ''), dataset: { id: String(m.id) } });

    let who = null;
    if (!ctx.isFollow) {
      if (isBot) who = h('div', { class: 'sc-who is-bot' }, SC.icon('sparkle'), ctx.side === 'team' ? 'Care assistant (automatic)' : 'SPOUZY care assistant');
      else if (m.from === 'staff' && ctx.side === 'user') who = h('div', { class: 'sc-who' }, (m.by || 'Your counsellor') + ' · SPOUZY counsellor');
      else if (m.from === 'staff' && ctx.side === 'team') who = h('div', { class: 'sc-who' }, m.by || 'Team');
    }

    if (m.kind === 'summary') {
      const dl = h('dl', {});
      (m.lines || []).forEach(pair => { dl.appendChild(h('dt', { text: pair[0] })); dl.appendChild(h('dd', { text: pair[1] })); });
      wrap.appendChild(h('div', { class: 'sc-summary' }, who, h('div', { class: 'sc-summary-title', text: m.text || '' }), dl));
      addExtras(wrap, m, ctx);
      return wrap;
    }

    const bubble = h('div', { class: 'sc-bubble' });
    if (who && !(ours && ctx.side === 'user')) bubble.appendChild(who);
    if (m.media) bubble.appendChild(ctx.mediaNode ? ctx.mediaNode(m) : h('div', { class: 'sc-media-state', text: 'Photo' }));
    const text = m.media ? m.caption : m.text;
    if (text) bubble.appendChild(h('span', { class: 'sc-text' + (m.media ? ' sc-caption' : ''), text }));
    const meta = h('span', { class: 'sc-meta' }, m.pending ? '' : SC.time(m.at));
    if (ours && !isBot) {
      let state = 'sent';
      if (m.pending) state = 'pending';
      else if (ctx.thread) {
        const read = ctx.side === 'user' ? ctx.thread.team_read_id : ctx.thread.user_read_id;
        const dlv = ctx.side === 'user' ? ctx.thread.team_delivered_id : ctx.thread.user_delivered_id;
        if (read >= m.id) state = 'read';
        else if (dlv >= m.id) state = 'delivered';
      }
      meta.appendChild(SC.ticks(state));
    }
    bubble.appendChild(meta);
    wrap.appendChild(bubble);

    if (m.plans && m.plans.length) {
      wrap.appendChild(h('div', { class: 'sc-plans' }, m.plans.map(p => {
        const href = SC.safeUrl(p.url);
        return h(href ? 'a' : 'div', { class: 'sc-plan' + (p.recommended && !p.owned ? ' is-suggested' : ''), href: href, target: href ? (ctx.embedded ? '_top' : '_blank') : null, rel: href ? 'noopener' : null },
          p.owned ? h('span', { class: 'sc-plan-badge is-owned', text: 'You have this plan' }) : p.recommended ? h('span', { class: 'sc-plan-badge', text: 'Suggested for you' }) : null,
          h('div', { class: 'sc-plan-name', text: p.name }),
          p.tagline ? h('div', { class: 'sc-plan-tag', text: p.tagline }) : null,
          h('div', { class: 'sc-plan-row' },
            h('span', { class: 'sc-plan-price', text: p.is_free ? 'Free' : '₹' + Number(p.price_inr).toLocaleString('en-IN') }),
            p.compare_at_inr ? h('span', { class: 'sc-plan-was', text: '₹' + Number(p.compare_at_inr).toLocaleString('en-IN') }) : null,
            h('span', { class: 'sc-plan-sessions', text: `${p.sessions} ${p.sessions === 1 ? 'session' : 'sessions'} × ${p.minutes} min` })),
          p.offer ? h('span', { class: 'sc-plan-offer', text: p.offer }) : null);
      })));
    }
    addExtras(wrap, m, ctx);
    return wrap;
  };

  /** Links and answer buttons under a message (also under a booking summary) */
  function addExtras(wrap, m, ctx) {
    const h = SC.h;
    if (m.links && m.links.length) {
      const row = h('div', { class: 'sc-linkrow' });
      m.links.forEach(l => {
        const href = SC.safeUrl(l.url);
        if (!href) return;
        const external = !/^(tel|mailto):/.test(href);
        row.appendChild(h('a', { class: 'sc-linkbtn', href, target: external ? (ctx.embedded ? '_top' : '_blank') : null, rel: external ? 'noopener' : null }, l.label, external ? SC.icon('external') : null));
      });
      if (row.childNodes.length) wrap.appendChild(row);
    }
    // many short answers (dates, times) sit in a tidy grid
    const grid = m.options && m.options.length > 6 && m.options.every(o => String(o.label).length <= 18);
    if (m.options && m.options.length && (ctx.side === 'user')) {
      const active = ctx.lastOptionsId === m.id && !ctx.disabledOptions;
      wrap.appendChild(h('div', { class: 'sc-options' + (grid ? ' is-grid' : ''), role: 'group', 'aria-label': 'Choose an answer' }, m.options.map(o => h('button', {
        type: 'button',
        class: 'sc-option' + (o.hint ? ' is-tall' : '') + (o.id === 'human' ? ' is-human' : ''),
        disabled: !active,
        onclick: () => { if (ctx.onOption) ctx.onOption(o, m); }
      }, o.label, o.hint ? h('small', { text: o.hint }) : null))));
    } else if (m.options && m.options.length && ctx.side === 'team') {
      wrap.appendChild(h('div', { class: 'sc-options' }, m.options.map(o => h('span', { class: 'sc-option', style: 'cursor:default;opacity:.7', text: o.label }))));
    }
  }

  /** Full-screen viewer (view-once / view-twice files have no save button) */
  SC.viewer = function ({ blob, kind, title, note, allowSave, fileName }) {
    const url = URL.createObjectURL(blob);
    const close = () => { try { URL.revokeObjectURL(url); } catch (e) { /* ignore */ } v.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    const media = kind === 'video'
      ? SC.h('video', { src: url, controls: true, autoplay: true, playsinline: true, controlsList: allowSave ? null : 'nodownload noplaybackrate', disablePictureInPicture: allowSave ? null : true, oncontextmenu: allowSave ? null : (e => e.preventDefault()) })
      : SC.h('img', { src: url, alt: title || 'Photo', draggable: 'false', oncontextmenu: allowSave ? null : (e => e.preventDefault()) });
    const v = SC.h('div', { class: 'sc-viewer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Photo' },
      SC.h('div', { class: 'sc-viewer-top' },
        SC.h('button', { class: 'sc-icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, SC.icon('close')),
        SC.h('div', { class: 'sc-grow', text: title || '' }),
        allowSave ? SC.h('a', { class: 'sc-icon-btn', href: url, download: fileName || 'spouzy-chat-file', 'aria-label': 'Save to this device', title: 'Save to this device' }, SC.icon('save')) : null),
      SC.h('div', { class: 'sc-viewer-body' }, media),
      note ? SC.h('div', { class: 'sc-viewer-note', text: note }) : null);
    document.body.appendChild(v);
    document.addEventListener('keydown', onKey);
    v.querySelector('button').focus();
    return close;
  };

  SC.autoGrow = function (ta) {
    const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
    ta.addEventListener('input', fit);
    return fit;
  };

  SC.SECURITY_TEXT = [
    'Your conversation stays private. SPOUZY Secure Chat runs on SPOUZY’s own servers, with no outside chat or advertising service.',
    'Messages travel over an encrypted connection (HTTPS) and are stored encrypted (AES-256).',
    'Photos and videos are encrypted, delivered only to your SPOUZY counsellor, and removed from our server once they are saved on the counsellor’s device, after the allowed views, or after 7 days. Hidden location details are removed from photos.',
    'View-once and view-twice photos disappear after viewing.',
    'Only approved SPOUZY counsellors can read your chat, and every access is recorded. You can ask us to delete your chat at any time.',
    'Screenshots cannot be blocked on any device, so please share only what you are comfortable sharing.'
  ];
})();
