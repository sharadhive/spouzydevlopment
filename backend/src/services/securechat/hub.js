/**
 * Live updates for SPOUZY Secure Chat without extra servers: the apps ask "anything new?" and the
 * server answers at once when something changed, or holds the question for up to 25 seconds
 * (long polling). Works on every cPanel host because it is ordinary HTTPS.
 * Typing indicators live only in memory (a few seconds) and are never saved.
 */
const { EventEmitter } = require('events');

const bus = new EventEmitter();
bus.setMaxListeners(0);

const TYPING_MS = 6000;
const typing = new Map(); // threadId -> { user: until, team: until, teamName }

function changed(threadId, userId) {
  bus.emit('change', { threadId, userId });
}

function setTyping(threadId, side, name) {
  const t = typing.get(threadId) || {};
  t[side] = Date.now() + TYPING_MS;
  if (side === 'team') t.teamName = name || 'SPOUZY team';
  typing.set(threadId, t);
  bus.emit('change', { threadId, typing: true });
}

function clearTyping(threadId, side) {
  const t = typing.get(threadId);
  if (t && t[side]) { delete t[side]; bus.emit('change', { threadId, typing: true }); }
}

/** Who is typing in a chat right now, seen from one side ('user' sees the team, 'team' sees the client) */
function typingFor(threadId, viewer) {
  const t = typing.get(threadId);
  if (!t) return null;
  const now = Date.now();
  if (viewer === 'user' && t.team > now) return { who: 'team', name: t.teamName || 'SPOUZY team' };
  if (viewer === 'team' && t.user > now) return { who: 'user' };
  return null;
}

function typingThreads(viewer) {
  const now = Date.now();
  const out = [];
  typing.forEach((t, id) => {
    if ((viewer === 'team' && t.user > now) || (viewer === 'user' && t.team > now)) out.push(id);
  });
  return out;
}

/**
 * Wait until `check()` reports a change, an event matches `relevant`, or the time is up.
 * check() runs at the start, after each event and every `pollMs` (other server processes).
 */
function waitFor({ check, relevant, maxMs = 25000, pollMs = 3000, res }) {
  return new Promise(resolve => {
    let done = false;
    let timer = null;
    let poller = null;
    const finish = (value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poller);
      bus.removeListener('change', onEvent);
      if (res) res.removeListener('close', onClose);
      resolve(value);
    };
    const run = async () => {
      if (done) return;
      try {
        const r = await check();
        if (r) finish(r);
      } catch (e) { finish(null); }
    };
    const onEvent = (ev) => { if (!relevant || relevant(ev)) setTimeout(run, 40); };
    const onClose = () => finish(null);
    bus.on('change', onEvent);
    if (res) res.on('close', onClose); // the app was closed or the phone lost its connection
    timer = setTimeout(() => finish(null), maxMs);
    poller = setInterval(run, pollMs);
    run();
  });
}

// forget old typing entries
setInterval(() => {
  const now = Date.now();
  typing.forEach((t, id) => { if (!(t.user > now) && !(t.team > now)) typing.delete(id); });
}, 30000).unref();

module.exports = { changed, setTyping, clearTyping, typingFor, typingThreads, waitFor, bus };
