/**
 * SPOUZY Secure Chat on the website (loaded on every page by js/spouzy-content.js).
 * The round chat button, and every "Secure Chat" link on the pages, open SPOUZY Secure Chat in a window
 * on the same page (a full screen on phones). The chat itself runs at /secure-chat: login, the care
 * assistant, counsellors, photos — see js/securechat/. Nothing from the chat is visible to this page.
 *
 * Other scripts can open it: window.SpouzySecureChat.open('optional message to put in the box')
 */
(function () {
  'use strict';
  if (window.__spouzyChat) return;
  window.__spouzyChat = true;

  const APP = '/secure-chat';
  const ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 8.5-8.5h.5a8.5 8.5 0 0 1 8 8v.5z"/></svg>';
  let panel = null;
  let frame = null;
  let ready = false;
  let pendingDraft = '';
  let lastFocus = null;

  function isOpen() { return !!panel && !panel.hidden; }

  function build() {
    panel = document.createElement('div');
    panel.className = 'sp-sc-panel sp-chat';
    panel.id = 'spChat';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'SPOUZY Secure Chat');
    panel.setAttribute('data-clarity-mask', 'True');
    frame = document.createElement('iframe');
    frame.title = 'SPOUZY Secure Chat';
    frame.setAttribute('allow', 'clipboard-write');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    panel.appendChild(frame);
    document.body.appendChild(panel);
  }

  function open(draft) {
    if (draft) pendingDraft = String(draft).slice(0, 2000);
    if (!panel) build();
    if (!frame.src) frame.src = APP + '?embed=1';
    else if (pendingDraft && ready) sendDraft();
    lastFocus = document.activeElement;
    panel.hidden = false;
    document.body.classList.add('sp-chat-open');
    const launcher = document.getElementById('spWidgetLauncher');
    if (launcher) launcher.setAttribute('aria-expanded', 'true');
    setTimeout(() => { try { frame.focus(); } catch (e) { /* ignore */ } }, 60);
    try { if (window.SpouzyTracking) window.SpouzyTracking.track('whatsapp', {}); } catch (e) { /* ads are optional */ }
  }

  function close() {
    if (!panel) return;
    panel.hidden = true;
    document.body.classList.remove('sp-chat-open');
    const launcher = document.getElementById('spWidgetLauncher');
    if (launcher) launcher.setAttribute('aria-expanded', 'false');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function sendDraft() {
    if (!pendingDraft || !frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage({ source: 'spouzy-site', action: 'draft', text: pendingDraft }, location.origin);
    pendingDraft = '';
  }

  // Messages from the chat window (same website only)
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || !e.data || e.data.source !== 'spouzy-secure-chat') return;
    if (frame && e.source !== frame.contentWindow) return;
    const a = e.data.action;
    if (a === 'close') close();
    else if (a === 'ready') { ready = true; sendDraft(); }
    else if (a === 'login') {
      fetch('/api/auth/me', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(r => (r.ok ? r.json() : null))
        .then(j => { if (j && j.user) document.dispatchEvent(new CustomEvent('spouzy:login', { detail: { user: j.user } })); })
        .catch(() => {});
    } else if (a === 'logout') {
      setTimeout(() => location.reload(), 50);
    }
  });

  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });

  // The round button at the bottom right
  function setLauncher() {
    const launcher = document.getElementById('spWidgetLauncher');
    if (!launcher) return;
    const icon = launcher.querySelector('.sp-floating-launcher-icon');
    if (icon) { icon.className = 'sp-floating-launcher-icon'; icon.innerHTML = ICON; }
    launcher.setAttribute('aria-label', 'Open SPOUZY Secure Chat');
    launcher.setAttribute('aria-controls', 'spChat');
    const label = document.getElementById('spFloatingHoverLabel');
    if (label) label.textContent = 'SPOUZY Secure Chat';
    launcher.addEventListener('click', e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (isOpen()) close(); else open();
    }, true);
  }

  // Any link to the chat on the page opens the window instead of leaving the page
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href') || '';
    if (!/^\/?secure-chat(\?|#|$)/.test(href) && !a.hasAttribute('data-secure-chat')) return;
    if (a.target === '_blank' && !a.hasAttribute('data-secure-chat')) return; // e.g. "Install the app" opens the full app
    e.preventDefault();
    open(a.getAttribute('data-draft') || '');
  }, true);

  window.SpouzySecureChat = { open, close, isOpen };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setLauncher);
  else setLauncher();
})();
