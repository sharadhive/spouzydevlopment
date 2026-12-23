/**
 * SPOUZY Secure Chat care assistant (pre-counselling and help desk).
 *
 * How it behaves: warm, calm and respectful, like a counsellor at the front desk.
 *  - Greets the client by name and already knows their SPOUZY account: upcoming bookings, orders,
 *    what is paid and what is waiting for payment, and what they talked about in an earlier chat.
 *    It never asks for details it already has (name, email, mobile).
 *  - Pre-counselling: one gentle question at a time (buttons, or the client's own words), a short kind
 *    acknowledgement after each answer, then notes for the counsellor and a suggestion that fits.
 *  - Help desk: bookings, payments, reschedule/cancel, joining links, bills, refunds and account help,
 *    answered from the client's own data, then "Did this help?" and a counsellor if needed.
 *  - Free questions are answered from the website's current content (pages, services, packages, FAQs).
 * Rules: no medical advice, no pressure, no promises of results; danger words always show help numbers.
 */
const { Op } = require('sequelize');
const chatEngine = require('../chat.service');
const booking = require('./booking');
const { CRISIS_WORDS } = require('../../config/chat-knowledge');

let models = null;
const m = () => { if (!models) models = require('../../models'); return models; };

// Services offered in the chat. `slug` = service in the database (prices, packages); `page` = website page;
// `faq` = service page key used for FAQs.
const SERVICES = [
  { id: 'pre', label: 'Pre-marriage guidance', hint: 'Before marriage: expectations, families, readiness', slug: 'premarital', page: 'pre-marriage-counselling', faq: 'pre-marriage', couple: true },
  { id: 'post', label: 'Marriage counselling', hint: 'After marriage: communication, trust, family', slug: 'couples-therapy', page: 'marriage-counselling', faq: 'post-marriage', couple: true },
  { id: 'rel', label: 'Relationship guidance', hint: 'Dating, living together, long distance, moving on', slug: 'general', page: 'relationship-counselling', faq: 'relationships', couple: true },
  { id: 'div', label: 'Divorce mediation', hint: 'Respectful separation, children, settlement', slug: 'mediation', page: 'divorce-mediation', faq: 'divorce-mediation', couple: true },
  { id: 'ihc', label: 'Intimate health care', hint: 'Private consultation with a qualified doctor', slug: 'intimacy-clinic', page: 'intimate-health-care', faq: 'intimate-health', doctor: true },
  { id: 'whc', label: 'Women’s & men’s health clinic', hint: 'Doctor-led health consultations', slug: 'intimacy-clinic', page: 'womens-mens-health-clinic', faq: 'intimate-aesthetics', doctor: true },
  { id: 'posh', label: 'Workplace harassment support (PoSH)', hint: 'For individuals and organisations', slug: null, page: 'posh-harassment-support', faq: 'harassment-support' },
  { id: 'web', label: 'Webinars & trainings', hint: 'Upcoming online and in-person sessions', slug: null, page: 'webinars-and-training' },
  { id: 'other', label: 'Something else / I have a question', hint: 'Ask me anything about SPOUZY', slug: null, page: null }
];

const SITUATION = {
  pre: { q: 'Where are you in your journey right now?', a: ['Engaged, the wedding date is fixed', 'Talking to a prospective partner', 'Planning to marry within a year', 'Just exploring for now'],
    ack: ['Congratulations on your engagement. This is a lovely time to prepare together.', 'That is a thoughtful step. Getting clarity early helps a lot.', 'That is wonderful. A year gives you good time to prepare.', 'That is perfectly fine. Exploring is a good place to start.'] },
  post: { q: 'How long have you been married?', a: ['Less than 1 year', '1 to 5 years', '5 to 10 years', 'More than 10 years'],
    ack: ['The first year brings many adjustments, and it is good that you are looking after your relationship early.', 'Thank you. These years often bring new responsibilities, and many couples look for support at this stage.', 'Thank you. Every stage of a marriage has its own challenges, and they can be worked through.', 'Thank you. A long marriage carries a lot of shared history, and it is never too late to strengthen it.'] },
  rel: { q: 'Which of these describes your situation best?', a: ['In a relationship', 'Living together', 'Long-distance relationship', 'It is complicated'],
    ack: ['Thank you for sharing.', 'Thank you. Living together brings its own adjustments.', 'Thank you. Distance can make even small things feel bigger.', 'That is all right. Many relationships are, and we will understand yours without judgement.'] },
  div: { q: 'Where are things at the moment?', a: ['We are thinking about separating', 'We have decided to separate', 'Legal proceedings have started', 'I need guidance about the children'],
    ack: ['I understand. This is a difficult place to be, and taking time to think it through is wise.', 'Thank you for telling me. Our mediators help couples separate with respect and care.', 'Thank you. Mediation can still help reduce conflict and reach fair arrangements.', 'Thank you. Children’s well-being is at the heart of how our mediators work.'] },
  ihc: { q: 'Who is the consultation for?', a: ['For me', 'For my partner', 'For both of us'], ack: ['Thank you.', 'Thank you.', 'Thank you.'] },
  whc: { q: 'Who is the consultation for?', a: ['For me', 'For my partner', 'For both of us'], ack: ['Thank you.', 'Thank you.', 'Thank you.'] },
  posh: { q: 'Are you looking for support for yourself or for an organisation?', a: ['For myself', 'For my organisation (training, committee or policy)'],
    ack: ['Thank you for reaching out. You deserve to feel safe at work.', 'Thank you. We work with organisations on awareness training, Internal Committees and policies.'] }
};

const CONCERN = {
  pre: ['Understanding each other’s expectations', 'Family involvement', 'Finances and career plans', 'Trust and communication', 'Feeling anxious about the marriage'],
  post: ['Frequent arguments or poor communication', 'Trust concerns', 'Family or in-law matters', 'Emotional distance', 'Money matters', 'Parenting'],
  rel: ['Communication', 'Trust', 'Commitment', 'Feeling distant', 'A breakup or moving on'],
  div: ['Talking with my spouse', 'Children and parenting plans', 'Financial settlement', 'Emotional support for me'],
  ihc: ['Intimacy concerns (private)', 'Planning a family', 'General well-being', 'I prefer to discuss it with the doctor'],
  whc: ['Women’s health consultation', 'Men’s health consultation', 'I prefer to discuss it with the doctor'],
  posh: ['A concern at my workplace', 'Advice on the next steps', 'Emotional support'],
  poshOrg: ['PoSH awareness training', 'Setting up the Internal Committee', 'Policy review']
};
const CONCERN_ACK = {
  pre: 'Thank you for sharing that. Many couples feel this before marriage, and talking about it early builds a strong foundation.',
  post: 'Thank you for trusting me with this. Many couples go through it, and with the right support things can feel better.',
  rel: 'Thank you for sharing that. Relationships go through seasons, and it really helps to talk it through.',
  div: 'I am sorry you are going through this. You do not have to handle it alone.',
  ihc: 'Thank you. Everything here stays private, and the doctor will guide you with care and respect.',
  whc: 'Thank you. Everything here stays private, and the doctor will guide you with care and respect.',
  posh: 'Thank you for trusting us with this. We will help you understand your options, at your pace.'
};

const ATTEND = ['Just me', 'Together with my partner', 'Not sure yet'];
const ATTEND_ACK = ['Starting on your own is completely fine; many people do.', 'Coming together is a lovely step. Your counsellor will make sure both of you feel heard.', 'No problem at all; you can decide later.'];
const MODE = ['Online video session', 'Mumbai clinic (Mulund)', 'Pune clinic (Koregaon Park)', 'Not sure yet'];
const MODE_ACK = ['Online sessions are private video calls that you can join from home.', 'Our Mumbai clinic is at 228-A Shanti Ind Estate, S N Road, Mulund West.', 'Our Pune clinic is on Koregaon Park North Main Road.', 'No problem; we can decide together.'];
const LANG = ['English', 'Hindi', 'Marathi', 'Gujarati'];
const TIMING = ['As soon as possible', 'This week', 'This month', 'Just exploring for now'];

const HUMAN = { id: 'human', label: 'Talk to a counsellor' };
const ASK = { id: 'ask', label: 'I have a question' };
const SKIP = { id: 'skip', label: 'Skip this question' };
const SUPPORT = { id: 'support', label: 'Help with my booking, payment or bill' };
const BOOK = { id: 'book', label: 'Book an appointment' };

const SUPPORT_TOPICS = [
  ['details', 'My details'],
  ['appts', 'My appointments'],
  ['cart', 'My cart'],
  ['pay', 'Payment or payment pending'],
  ['resched', 'Reschedule or cancel'],
  ['link', 'Joining link for an online session'],
  ['bill', 'My bills'],
  ['orders', 'My packages and orders'],
  ['refund', 'Refunds'],
  ['account', 'Login or account help']
];

function first(user) { return String((user && user.first_name) || '').trim().split(/\s+/)[0] || ''; }
function opts(list, prefix) { return list.map((label, i) => ({ id: `${prefix}:${i}`, label })); }
function say(text, extra = {}) { return { kind: extra.options || extra.links ? 'options' : 'text', body: { text, ...extra } }; }
function norm(t) { return String(t || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim(); }
function service(id) { return SERVICES.find(s => s.id === id) || null; }
const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');

function isCrisis(text) {
  const t = ' ' + norm(text).replace(/[^a-z0-9' ]/g, ' ') + ' ';
  return CRISIS_WORDS.some(w => t.includes(' ' + w + ' ') || t.includes(' ' + w));
}

function crisisReply() {
  return say(
    'I am really sorry you are going through this. If you are in immediate danger, please call 112 (emergency) right now. ' +
    'For free, confidential mental-health support at any time, you can call Tele-MANAS on 14416.\n\n' +
    'I have alerted our counsellors so that someone can reach you here as soon as possible. You are not alone.',
    { links: [{ label: 'Call 112 (emergency)', url: 'tel:112' }, { label: 'Call Tele-MANAS 14416', url: 'tel:14416' }] }
  );
}

// ---------------------------------------------------------------------------
// What SPOUZY already knows about this client (their own account only)
// ---------------------------------------------------------------------------
function fmtDate(ymd) {
  if (!ymd) return '';
  const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00+05:30');
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
function fmtTime(hhmm) {
  const [h, mi] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h)) return '';
  return `${((h + 11) % 12) + 1}:${String(mi || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
const PAY_LABEL = { paid: 'paid', pending: 'payment pending', not_required: 'free', refunded: 'refunded', failed: 'payment failed' };
const APPT_LABEL = { hold: 'reserved, waiting for payment', confirmed: 'confirmed', completed: 'completed', cancelled: 'cancelled', rescheduled: 'rescheduled', no_show: 'missed' };
const ORDER_LABEL = { pending_payment: 'waiting for payment', paid: 'paid', confirmed: 'confirmed', completed: 'completed', cancelled: 'cancelled' };

async function context(user) {
  const { Appointment, Service, PackageOrder, Invoice, SecureChatThread } = m();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [appts, orders, bills, threads, cartRows, fresh, idv, threadCount] = await Promise.all([
    Appointment.findAll({ where: { user_id: user.id }, include: [{ model: Service, as: 'service', attributes: ['name', 'slug'] }], order: [['appointment_date', 'DESC'], ['start_time', 'DESC']], limit: 12 }).catch(() => []),
    PackageOrder.findAll({ where: { user_id: user.id }, order: [['id', 'DESC']], limit: 10 }).catch(() => []),
    Invoice.count({ where: { user_id: user.id, status: { [Op.ne]: 'void' } } }).catch(() => 0),
    SecureChatThread.findAll({ where: { user_id: user.id, service_slug: { [Op.ne]: null } }, order: [['last_message_at', 'DESC']], limit: 1 }).catch(() => []),
    m().CartItem.findAll({ where: { user_id: user.id }, include: [{ model: m().Package, as: 'package' }] }).catch(() => []),
    m().User.findByPk(user.id).catch(() => null),
    m().IdVerification.findOne({ where: { user_id: user.id }, order: [['id', 'DESC']] }).catch(() => null),
    SecureChatThread.count({ where: { user_id: user.id } }).catch(() => 0)
  ]);
  const cart = cartRows.filter(c => c.package && c.package.is_active).map(c => ({ name: c.package.name, qty: c.quantity, price: Math.round((c.package.price_minor || 0) / 100) }));
  const list = appts.map(a => ({
    ref: a.reference_no, date: a.appointment_date, time: a.start_time, status: a.status, pay: a.payment_status,
    type: a.booking_type, mode: a.consultation_mode, clinic: a.clinic_location, service: a.service ? a.service.name : 'Consultation',
    amount: Math.round((a.amount_minor_units || 0) / 100)
  }));
  const upcoming = list.filter(a => a.date >= today && ['confirmed', 'hold', 'rescheduled'].includes(a.status)).sort((x, y) => (x.date + x.time).localeCompare(y.date + y.time));
  const orderList = orders.map(o => {
    let items = o.items;
    if (typeof items === 'string') { try { items = JSON.parse(items); } catch (e) { items = []; } }
    return { no: o.order_no, status: o.status, pay: o.payment_status, total: Math.round((o.total_minor || 0) / 100), items: (items || []).map(i => i.name).filter(Boolean) };
  });
  return {
    appointments: list,
    upcoming,
    orders: orderList,
    bills,
    pendingOrders: orderList.filter(o => o.status === 'pending_payment' || o.pay === 'pending'),
    pendingAppts: upcoming.filter(a => a.pay === 'pending' || a.status === 'hold'),
    paidOrders: orderList.filter(o => o.pay === 'paid' || ['paid', 'confirmed', 'completed'].includes(o.status)),
    lastService: threads[0] ? threads[0].service_slug : null,
    cart,
    profile: fresh ? {
      name: `${fresh.first_name || ''} ${fresh.last_name || ''}`.trim(), email: fresh.email, phone: fresh.phone || '',
      since: fresh.created_at || fresh.createdAt
    } : null,
    phoneMissing: !(fresh && String(fresh.phone || '').replace(/\D/g, '').length >= 10),
    idStatus: idv ? { status: idv.status, category: idv.category, until: idv.expiry_date } : null,
    firstTime: !list.length && !orderList.length && threadCount <= 1
  };
}

function apptLine(a) {
  const where = /in.?person/.test(a.mode || '') || a.clinic ? (a.clinic ? `at the ${a.clinic.charAt(0).toUpperCase() + a.clinic.slice(1)} clinic` : 'in person') : 'online';
  return `• ${fmtDate(a.date)}, ${fmtTime(a.time)}: ${a.service} (${where}) · ${APPT_LABEL[a.status] || a.status}${a.type === 'free' ? ' · free' : a.pay ? ' · ' + (PAY_LABEL[a.pay] || a.pay) : ''} · Ref ${a.ref}`;
}
function orderLine(o) {
  return `• ${o.items.join(', ') || 'Package'} · ${o.total ? inr(o.total) : 'Free'} · ${ORDER_LABEL[o.status] || o.status} · Order ${o.no}`;
}

async function pageText(pageUrl) {
  if (!pageUrl) return '';
  try {
    const d = await chatEngine.knowledge();
    const p = (d.pages || []).find(x => x.url === pageUrl);
    return p ? p.description : '';
  } catch (e) { return ''; }
}

// ---------------------------------------------------------------------------
// First messages of a new chat
// ---------------------------------------------------------------------------
async function start(user, hoursText) {
  const name = first(user);
  let ctx = null;
  try { ctx = await context(user); } catch (e) { ctx = null; }
  const replies = [];
  replies.push(say(`Namaste${name ? ' ' + name : ''}, and welcome to SPOUZY Secure Chat. I am the SPOUZY care assistant. Thank you for reaching out; taking this step is not always easy, and we are glad you are here.`));
  replies.push(say('Everything you share here stays private and encrypted, and only approved SPOUZY counsellors can read it. By continuing, you agree to our Privacy Policy and Terms of Use.', {
    links: [{ label: 'How we keep it private', url: 'privacy-policy#secure-chat' }, { label: 'Terms of Use', url: 'terms' }]
  }));

  const notes = [];
  if (ctx && ctx.upcoming.length) {
    const a = ctx.upcoming[0];
    notes.push(`I can see your ${a.service} session on ${fmtDate(a.date)} at ${fmtTime(a.time)} (${APPT_LABEL[a.status] || a.status}).`);
  }
  if (ctx && (ctx.pendingOrders.length || ctx.pendingAppts.length)) notes.push('I also notice a payment is still pending on your account; I would be happy to help you with it whenever you like.');
  if (ctx && ctx.cart.length) notes.push(`Your cart is holding ${ctx.cart.map(c => c.name).join(', ')} for you.`);
  if (ctx && ctx.phoneMissing) notes.push('One small thing: your mobile number is missing from your profile. Adding it helps your counsellor reach you if a call is ever needed.');
  const options = [];
  const prev = ctx && ctx.lastService && service(ctx.lastService);
  if (prev && prev.id !== 'other') options.push({ id: 'cont:' + prev.id, label: `Continue with ${prev.label.toLowerCase()}` });
  options.push({ id: 'go', label: 'I would like guidance for myself or us' }, BOOK, SUPPORT);
  if (ctx && ctx.phoneMissing) options.push({ id: 'addphone', label: 'Add my mobile number' });
  options.push(HUMAN);
  const hours = hoursText ? ` Our counsellors are available ${hoursText}.` : '';
  if (ctx && ctx.firstTime) {
    replies.push(say((notes.length ? notes.join(' ') + '\n\n' : '') + 'Whenever you feel ready, please tell me in your own words what is on your mind, or what brings you here today. There is no right or wrong way to say it. Or simply choose one of the options below.' + hours, { options }));
    return { state: { step: 'open_q', a: {} }, replies };
  }
  replies.push(say((notes.length ? notes.join(' ') + '\n\n' : '') + 'How may I help you today? You can also simply type what is on your mind.' + hours, { options: [...options, ASK] }));
  return { state: { step: 'menu', a: {} }, replies };
}

function menu(text) {
  return say(text || 'Is there anything else I can help you with?', { options: [{ id: 'go', label: 'I would like guidance' }, BOOK, SUPPORT, ASK, HUMAN] });
}

// ---------------------------------------------------------------------------
// Pre-counselling questions
// ---------------------------------------------------------------------------
function askService() {
  return say('Of course. What would you like support with? Please choose what feels closest; we can adjust later.', { options: SERVICES.map(s => ({ id: 'svc:' + s.id, label: s.label, hint: s.hint })) });
}
function askSituation(st) {
  const q = SITUATION[st.a.service];
  return q ? say(q.q, { options: [...opts(q.a, 'sit'), SKIP] }) : null;
}
function concernList(st) {
  if (st.a.service === 'posh' && /organisation/i.test(st.a.situation || '')) return CONCERN.poshOrg;
  return CONCERN[st.a.service] || [];
}
function askConcern(st) {
  const s = service(st.a.service);
  const intro = s && s.doctor
    ? 'What would you like the doctor to help with? You do not need to share medical details here; you can discuss them privately in the consultation.'
    : 'May I ask what is weighing on you most right now? Choose one, or tell me in your own words.';
  return say(intro, { options: [...opts(concernList(st), 'con'), { id: 'own', label: 'Write it in my own words' }, SKIP] });
}
function askAttend() { return say('Would you like to attend on your own, or together with your partner?', { options: [...opts(ATTEND, 'att'), SKIP] }); }
function askMode() { return say('How would you prefer to meet?', { options: [...opts(MODE, 'mode'), SKIP] }); }
function askLang() { return say('Which language would you be most comfortable speaking in?', { options: [...opts(LANG, 'lang'), SKIP] }); }
function askTiming() { return say('And when would you like to start?', { options: [...opts(TIMING, 'time'), SKIP] }); }

function nextStep(st) {
  const s = service(st.a.service);
  const order = ['situation', 'concern'];
  if (s && s.couple) order.push('attend');
  if (st.a.service !== 'posh' || !/organisation/i.test(st.a.situation || '')) order.push('mode');
  order.push('lang', 'timing');
  for (const step of order) if (!(step in st.a)) return step;
  return 'summary';
}
const ASKERS = { service: askService, situation: askSituation, concern: askConcern, attend: askAttend, mode: askMode, lang: askLang, timing: askTiming };
function ask(step, st) {
  return ASKERS[step] ? ASKERS[step](st) : null;
}

const SUMMARY_LABELS = { situation: 'Situation', concern: 'Main concern', attend: 'Attending', mode: 'Meeting', lang: 'Language', timing: 'Start' };
function intakeLines(st) {
  const s = service(st.a.service);
  const lines = [];
  if (s) lines.push(['Support with', s.label]);
  Object.keys(SUMMARY_LABELS).forEach(k => { if (st.a[k] && st.a[k] !== '—') lines.push([SUMMARY_LABELS[k], st.a[k]]); });
  return lines;
}

/** More about a service: from the website page, the services list (prices), packages and FAQs */
async function serviceInfo(s) {
  const d = await chatEngine.knowledge();
  const desc = await pageText(s.page);
  const svc = s.slug ? (d.services || []).find(x => x.slug === s.slug) : null;
  const lines = [];
  if (desc) lines.push(desc);
  lines.push('\nHow it works:');
  lines.push('1. A first conversation, so that your counsellor understands you and what you need.' + (d.freeEarliest && s.slug ? ` A free 30-minute first consultation is available, with dates from ${fmtDate(d.freeEarliest)}.` : ''));
  if (svc) lines.push(`2. Sessions of 30 minutes (${inr(svc.price30)}) or 60 minutes (${inr(svc.price60)}), at a pace that suits you. Packages with several sessions cost less per session.`);
  lines.push(`${svc ? '3' : '2'}. Online by video, or in person at our Mumbai (Mulund) and Pune clinics, in Hindi, English, Marathi or Gujarati.`);
  lines.push('Everything you share stays confidential.');
  const faqs = (d.faqs || []).filter(f => s.faq && (f.pages || []).includes(s.faq)).slice(0, 3);
  return say(lines.join('\n'), {
    links: [s.page ? { label: `Read about ${s.label}`, url: s.page } : null, s.slug ? { label: 'See plans', url: 'packages' } : null].filter(Boolean),
    options: [...faqs.map(f => ({ id: 'q:' + f.question.slice(0, 78), label: f.question })), { id: 'yes', label: 'Yes, please ask me the questions' }, HUMAN]
  });
}

async function plansFor(st, ctx) {
  const s = service(st.a.service);
  const d = await chatEngine.knowledge();
  const list = s && s.slug ? (d.packages || []).filter(p => !p.service_slugs.length || p.service_slugs.includes(s.slug)) : [];
  const together = /together/i.test(st.a.attend || '');
  const exploring = /exploring/i.test(st.a.timing || '');
  // a gentle suggestion: exploring → the free first consultation; couples → a couple plan; alone → a single session
  let pick = null;
  if (exploring) pick = list.find(p => p.is_free);
  if (!pick && together) pick = list.find(p => /couple/i.test(p.name));
  if (!pick && /just me/i.test(st.a.attend || '')) pick = list.find(p => /single|individual/i.test(p.name));
  if (!pick) pick = list.find(p => p.is_free) || list[0];
  const owned = new Set(((ctx && ctx.paidOrders) || []).flatMap(o => o.items));
  const shown = list.find(p => owned.has(p.name)) || pick; // one suggestion, no pressure
  return (shown ? [shown] : []).map(p => ({
    name: p.name,
    tagline: p.tagline || '',
    price_inr: p.price_inr,
    compare_at_inr: p.compare_at_inr,
    is_free: !!p.is_free,
    sessions: p.sessions_included,
    minutes: p.session_minutes,
    offer: p.offer && p.offer.title ? p.offer.title : null,
    recommended: pick ? p.name === pick.name : false,
    owned: owned.has(p.name),
    url: 'packages#pkg-' + p.slug
  }));
}

async function summary(st, user, ctx) {
  const s = service(st.a.service);
  const name = first(user);
  const replies = [{ kind: 'summary', body: {
    text: `Thank you${name ? ', ' + name : ''}. Here is what I have noted for your counsellor, so that you will not need to repeat yourself:`,
    lines: intakeLines(st)
  } }];
  const plans = await plansFor(st, ctx);
  const owned = plans.find(p => p.owned);
  if (owned) {
    replies.push(say(`You already have the ${owned.name}, so you can book your next session from it whenever you are ready. I can book it for you right here.`, { links: [{ label: 'My orders', url: 'account#orders' }], options: [BOOK, HUMAN, ASK] }));
  } else if (plans.length) {
    replies.push({ kind: 'plans', body: {
      text: 'Based on what you have shared, here is what I would gently suggest. Many people begin with a first consultation and decide on a plan afterwards; there is no pressure at all. I can book your first session for you right here, whenever you are ready.',
      plans,
      options: [{ id: 'book', label: 'Book my first session here' }, HUMAN, ASK],
      links: [{ label: 'See all plans', url: 'packages' }]
    } });
  } else {
    replies.push(say(st.a.service === 'posh'
      ? 'Our team will first understand your situation and then suggest the right next step for you or your organisation.'
      : 'The best next step is a first consultation, where your counsellor understands your situation before suggesting anything.', {
      options: [BOOK, HUMAN, ASK],
      links: [s && s.page ? { label: `Read about ${s.label}`, url: s.page } : null].filter(Boolean)
    }));
  }
  return replies;
}

// ---------------------------------------------------------------------------
// Help desk: answers from the client's own account
// ---------------------------------------------------------------------------
const HELPED = [{ id: 'helped', label: 'Yes, that helps. Thank you' }, { id: 'human', label: 'I still need help' }];

async function supportAnswer(topic, user) {
  const ctx = await context(user);
  const d = await chatEngine.knowledge();
  const name = first(user);
  switch (topic) {
    case 'appts': {
      if (!ctx.appointments.length) return say('I could not find any appointments on your account yet. Would you like to book one?', { links: [{ label: 'Book a session', url: 'book-appointment' }], options: HELPED });
      const lines = ctx.upcoming.length ? ['Your upcoming appointments:', ...ctx.upcoming.slice(0, 4).map(apptLine)] : ['You have no upcoming appointments right now.'];
      const past = ctx.appointments.filter(a => !ctx.upcoming.includes(a)).slice(0, 2);
      if (past.length) lines.push('', 'Earlier:', ...past.map(apptLine));
      return say(lines.join('\n'), { links: [{ label: 'My appointments', url: 'account#appointments' }, { label: 'Book another session', url: 'book-appointment' }], options: HELPED });
    }
    case 'pay': {
      const lines = [];
      if (ctx.pendingAppts.length) lines.push('Appointments waiting for payment:', ...ctx.pendingAppts.map(apptLine));
      if (ctx.pendingOrders.length) lines.push(...(lines.length ? [''] : []), 'Orders waiting for payment:', ...ctx.pendingOrders.map(orderLine));
      if (!lines.length) lines.push(`Good news${name ? ', ' + name : ''}: nothing is waiting for payment on your account.` + (ctx.paidOrders.length ? ` Your paid orders: ${ctx.paidOrders.map(o => o.items.join(', ')).filter(Boolean).join('; ')}.` : ''));
      else lines.push('', d.paymentEnabled
        ? 'You can complete the payment securely online (UPI, cards or net banking) from My Account. Your bill is created automatically once it is paid.'
        : 'Online payment is opening soon. Until then, our team will contact you to complete the payment, or a counsellor can help you here right away.');
      return say(lines.join('\n'), { links: [{ label: 'My orders', url: 'account#orders' }, { label: 'My appointments', url: 'account#appointments' }, { label: 'Payments & refunds', url: 'refund-policy#payments' }], options: HELPED });
    }
    case 'resched': {
      const lines = [];
      if (ctx.upcoming.length) lines.push('Your upcoming appointments:', ...ctx.upcoming.slice(0, 4).map(apptLine), '');
      lines.push('To change the date or time, or to cancel, a counsellor can do it for you right here. Just tap “Talk to a counsellor” and mention your booking reference. Refunds and changes follow our Refund & Cancellation Policy.');
      return say(lines.join('\n'), { links: [{ label: 'Refund & Cancellation Policy', url: 'refund-policy' }], options: [HUMAN, { id: 'helped', label: 'That is all, thank you' }] });
    }
    case 'link': {
      const online = ctx.upcoming.filter(a => !(/in.?person/.test(a.mode || '') || a.clinic));
      const lines = ['For online sessions, the joining link is shared before your session, by email and here on Secure Chat. Please join from a quiet, private place a few minutes early.'];
      if (online.length) lines.push('', 'Your next online session:', apptLine(online[0]));
      else lines.push('', 'You do not have an upcoming online session right now.');
      return say(lines.join('\n'), { links: [{ label: 'Online consultation terms', url: 'terms#online-consultations' }], options: HELPED });
    }
    case 'bill':
      return say(ctx.bills
        ? `You have ${ctx.bills} ${ctx.bills === 1 ? 'bill' : 'bills'}. You can open and download ${ctx.bills === 1 ? 'it' : 'them'} from My Account → My bills.`
        : 'You do not have any bills yet. A bill is created automatically when a payment is completed.', { links: [{ label: 'My bills', url: 'account#bills' }], options: HELPED });
    case 'orders': {
      const owned = [...new Set(ctx.paidOrders.flatMap(o => o.items))].filter(Boolean);
      const lines = [owned.length ? `Your current plan: ${owned.join(', ')}.` : 'You do not have a paid plan yet.'];
      if (ctx.orders.length) lines.push('', 'Your packages and orders:', ...ctx.orders.slice(0, 5).map(orderLine));
      if (ctx.upcoming.length) lines.push('', 'Your next session:', apptLine(ctx.upcoming[0]));
      return say(lines.join('\n'), { links: [{ label: 'My orders', url: 'account#orders' }, { label: 'See available plans', url: 'packages' }], options: HELPED });
    }
    case 'refund': {
      const r = await chatEngine.answerQuestion('refund policy', {}, user);
      return say(r.text + '\n\nIf you would like a refund for a specific booking or order, a counsellor can look into it with you here.', { links: [{ label: 'Refund & Cancellation Policy', url: 'refund-policy' }], options: HELPED });
    }
    case 'details': {
      const p = ctx.profile || {};
      const idText = ctx.idStatus ? `${ctx.idStatus.category === 'ex_servicemen' ? 'Ex-servicemen' : 'Student'} ID ${ctx.idStatus.status === 'approved' ? 'approved' + (ctx.idStatus.until ? ' until ' + fmtDate(ctx.idStatus.until) : '') : ctx.idStatus.status === 'pending' ? 'waiting for review' : ctx.idStatus.status}` : 'not added';
      const lines = [
        `Here are the details on your SPOUZY account${name ? ', ' + name : ''}:`,
        `• Name: ${p.name || '—'}`,
        `• Email: ${p.email || '—'}`,
        `• Mobile: ${p.phone || 'not added yet'}`,
        `• With us since: ${p.since ? fmtDate(new Date(p.since).toISOString().slice(0, 10)) : '—'}`,
        `• Student / ex-servicemen ID: ${idText}`,
        `• Appointments: ${ctx.appointments.length} (${ctx.upcoming.length} upcoming) · Orders: ${ctx.orders.length} · Bills: ${ctx.bills}`,
        `• Cart: ${ctx.cart.length ? ctx.cart.map(c => c.name).join(', ') : 'empty'}`,
        '',
        'Only you can see these details here. You can change your name, mobile and password in My Account.'
      ];
      return say(lines.join('\n'), { links: [{ label: 'My Account', url: 'account' }], options: [ctx.phoneMissing ? { id: 'addphone', label: 'Add my mobile number' } : null, ...HELPED].filter(Boolean) });
    }
    case 'cart': {
      if (!ctx.cart.length) return say('Your cart is empty right now. Whenever you like, I can show you our plans or book a session for you here.', { links: [{ label: 'See plans', url: 'packages' }], options: [BOOK, ...HELPED] });
      const total = ctx.cart.reduce((n, c) => n + c.price * c.qty, 0);
      return say(['Your cart is holding:', ...ctx.cart.map(c => `• ${c.name}${c.qty > 1 ? ' × ' + c.qty : ''} · ${c.price ? inr(c.price * c.qty) : 'Free'}`), `Total: ${total ? inr(total) : 'Free'}`, '', d.paymentEnabled ? 'You can complete it securely from your cart whenever you are ready.' : 'Online payment is opening soon; our team will help you complete it.'].join('\n'),
        { links: [{ label: 'Open my cart', url: 'cart' }], options: HELPED });
    }
    case 'account':
      return say(`You are logged in as ${`${user.first_name || ''} ${user.last_name || ''}`.trim()} (${user.email}). You can change your name, mobile number and password in My Account. If you ever forget your password, use “Forgot password” on the login screen and we will email you a code.`, { links: [{ label: 'My Account', url: 'account' }], options: HELPED });
    default:
      return say('Please tell me a little more, and I will do my best to help.', { options: [HUMAN] });
  }
}

function supportMenu() {
  return say('Of course. What do you need help with?', { options: [...SUPPORT_TOPICS.map(([id, label]) => ({ id: 'sup:' + id, label })), HUMAN] });
}

function supportTopicFromText(t) {
  if (/\b(my (details|profile|information|info)|account details|profile details|meri (details|profile))\b/.test(t)) return 'details';
  if (/\b(cart|basket)\b/.test(t)) return 'cart';
  if (/\b(refund|money back)\b/.test(t)) return 'refund';
  if (/\b(reschedul\w*|postpone|change (the )?(date|time|slot)|cancel\w*)\b/.test(t)) return 'resched';
  if (/\b(pay|paid|payment|upi|card|debited|charged|amount|pending payment|not paid|pay now)\b/.test(t)) return 'pay';
  if (/\b(link|join|joining|video call|meeting link|zoom|google meet)\b/.test(t)) return 'link';
  if (/\b(bill|bills|invoice|receipt|gst)\b/.test(t)) return 'bill';
  if (/\b(password|log ?in|login|otp|verification code|my account|update (my )?(name|mobile|number|email))\b/.test(t)) return 'account';
  if (/\b(my (order|orders|package|packages|plan|subscription)|(my|current|active) (current |active )?(plan|package|subscription))\b/.test(t)) return 'orders';
  if (/\b(my (appointment|appointments|booking|bookings|session|sessions)|when is my|booking status|appointment status)\b/.test(t)) return 'appts';
  return null;
}

/** A free question, answered from the website's own content */
async function answerQuestion(text, st, user) {
  st.ctx = st.ctx || {};
  const s = st.a && service(st.a.service);
  if (s && s.slug) st.ctx.lastService = st.ctx.lastService || s.slug;
  const r = await chatEngine.answerQuestion(text, st.ctx, user);
  const links = (r.links || []).filter(l => l && l.url && !/^secure-chat/.test(l.url) && !/wa\.me|whatsapp/i.test(l.url));
  const chips = (r.chips || []).filter(c => !/team|whatsapp|call back/i.test(c)).slice(0, 3).map(c => ({ id: 'q:' + c.slice(0, 60), label: c }));
  if (r.matched === false) {
    if (st.inQueue) return { reply: say('That is a good question for your counsellor, and I have kept it right here for them. They will answer it as soon as they join you. Meanwhile, is there anything else I can help you with?', { options: [BOOK, SUPPORT] }), matched: false };
    return { reply: say('I want to be sure you get the right answer to this. I can connect you with a counsellor who will reply here, or you can ask me in other words.', { options: [HUMAN, SUPPORT] }), matched: false };
  }
  return { reply: say(r.text, { options: [...chips, HUMAN], links }), matched: true };
}

// ---------------------------------------------------------------------------
// "I want a demo", "I cannot pay", "too costly" and questions about the price
// ---------------------------------------------------------------------------
const ABOUT_OTHERS = /\b(husband|wife|pati|patni|biwi|saas|sasural|in-?laws?|mother|father|parents|brother|sister|partner|boyfriend|girlfriend|son|daughter|he|she|they|wo|woh|uska|uski|fight\w*|argu\w*|jhagd\w*)\b/;
const ABOUT_US = /\b(session|sessions|counsel\w*|consult\w*|therapy|doctor|mediation|demo|trial|spouzy|fees?|package|packages|plan|plans|book\w*|yahan|here)\b/;
const PAYMENT_TROUBLE = /\b(refund|debited|deducted|twice|already paid|paid already|money back|invoice|bill)\b/;
const WANTS_DEMO = /\b(demo|free trial|trial (session|class|call|consult\w*|counsel\w*)|sample session|(try|test) (it |this |once |one |you )?(first|before|once)|(first|before) (try|trial))\b/;
const CANNOT_PAY = [
  /\b(don'?t|do not|can'?t|cannot|won'?t|will not|not able to|unable to|not ready to|not willing to) (want to |wanna |like to |be able to )?(pay|afford|spend)\b/,
  /\bwithout (pay\w*|money|any (payment|charge|cost|money))\b/,
  /\b(have no|don'?t have|do not have|haven'?t got|no|low|less) (any |enough |much |so much |that much )?(money|budget|paise|paisa)\b/,
  /\b(bina|bagair) (paise|paisa|pese|fees?|payment|kharch)\b/,
  /\b(paise|paisa|pese|budget|fees?|payment) (abhi |to |toh )?(nahi|nahin|nhi|nai)\b/,
  /\b(paise|paisa|pese|fees?) (bhi )?(kam|nahi de|nahin de)\b/
];
const TOO_COSTLY = /\b(costly|expensive|unaffordable|mehn?ga|mehn?gi|mehn?ge|mahan?ga|mahan?gi|mahe?nga)\b|\b(fees?|price|prices|charges?|rates?|cost) (is|are|hai|bahut|bohot)?\s*(too |very |so |bahut |bohot )(high|much|zyada|jyada)\b/;
const FREE_WORD = /\b(free|muft|no cost|free of cost)\b/;

/** The client does not want to pay (yet), or asks for a demo: 'demo' | 'nopay' | 'costly' | null */
function wantsFree(t) {
  if (!t || PAYMENT_TROUBLE.test(t)) return null;
  if (ABOUT_OTHERS.test(t) && !ABOUT_US.test(t)) return null; // "my husband does not pay for the house" is a worry, not a price talk
  if (WANTS_DEMO.test(t)) return 'demo';
  if (CANNOT_PAY.some(re => re.test(t))) return 'nopay';
  if (TOO_COSTLY.test(t)) return 'costly';
  if (FREE_WORD.test(t) && !/\b(feel free|(am|i'm|are you|never|not|kabhi|when) free|free (time|on|at|today|tomorrow|now))\b/.test(t) &&
    (t.split(' ').length <= 5 || ABOUT_US.test(t) || /\bfree (me|mein|mai|main) \b/.test(t))) return 'demo';
  return null;
}

/** A question about SPOUZY's prices */
function asksPrice(t) {
  if (!t || PAYMENT_TROUBLE.test(t) || /\b(school|college|tuition|lawyer|court|vakil|cost of living)\b/.test(t)) return false;
  if (/\b(fee|fees|price|prices|pricing|charges)\b/.test(t) && t.split(' ').length <= 16) return true;
  const other = ABOUT_OTHERS.test(t) && !ABOUT_US.test(t);
  if (other || /\b(time|long|din|days|waqt|samay|sessions|years|saal)\b/.test(t)) return false;
  if (/\b(cost|costs|rate|rates|charge)\b/.test(t)) return true;
  return /\bhow much\b|\bkitn[aei]\b/.test(t) && (t.split(' ').length <= 4 || ABOUT_US.test(t) || /\b(pay|paise|paisa|rupees?|rs|lagega|lagenge|lagta)\b/.test(t));
}

/** What a client can have without paying; every date and price comes from the live settings */
async function freeReply(st, user, out, why) {
  const [d, c] = await Promise.all([chatEngine.knowledge(), B.checks(user)]);
  const benefit = !!(c.benefit && c.benefit.active);
  const name = first(user) ? ', ' + first(user) : '';
  const from = B.windowFor('free', benefit).earliest;
  st.step = 'open';
  const lines = [why === 'costly'
    ? `I understand${name}. You do not have to pay anything to begin with us.`
    : why === 'nopay' ? `That is completely fine${name}. You do not have to pay anything to begin with us.`
      : `Of course${name}. You can try SPOUZY first, without paying anything.`];
  lines.push('');
  if (c.activeBooking) lines.push('• Your free session: you already have a session booked with us, so you can book the next one after it.');
  else lines.push(`• Your free session (demo): 30 minutes with our specialist. ${benefit ? 'With your approved ID, you can book it from today.' : `Dates are open from ${fmtDate(from)}.`}`);
  lines.push('• Right now: ask me anything here, or write to a counsellor in this chat. There is no charge for chatting.');
  if (!benefit && !c.activeBooking) lines.push('• Students and ex-servicemen with an approved ID can book the free session from today.');
  const prices = d.services.map(s => s.price30).filter(n => n > 0);
  if (why === 'costly' && prices.length) lines.push('', `If you would like a paid session later, it starts at ${inr(Math.min(...prices))} for 30 minutes.`);
  out.replies.push(say(lines.join('\n'), {
    options: [c.activeBooking ? { id: 'sup:appts', label: 'My appointments' } : { id: 'bookfree', label: 'Book my free session' }, st.inQueue ? null : HUMAN, { id: 'q:prices', label: 'See prices' }].filter(Boolean),
    links: [{ label: 'Free guides to read', url: 'blog' }]
  }));
  return out;
}

function pick(list, id, prefix) {
  const mm = new RegExp('^' + prefix + ':(\\d+)$').exec(id || '');
  return mm && list[parseInt(mm[1], 10)] !== undefined ? parseInt(mm[1], 10) : -1;
}

const SERVICE_WORDS = {
  pre: /pre ?marri|before (marriage|wedding)|shaadi se pehle|shadi se pehle|engage|fianc|arranged marriage|rishta/,
  post: /after marriage|my (husband|wife|spouse)|married|shaadi ke baad|shadi ke baad|marriage counsel|in-?laws|sasural/,
  rel: /relationship|girlfriend|boyfriend|my partner|breakup|break up|dating|live[- ]in/,
  div: /divorce|separat|mediation|custody|talaq|alimony/,
  ihc: /intima|sexolog|doctor|erectile|premature|libido/,
  whc: /women'?s health|men'?s health|health clinic|gynae|gyne/,
  posh: /posh|harass|workplace/,
  web: /webinar|training|workshop|event/
};
function serviceFromText(t) {
  return Object.keys(SERVICE_WORDS).find(k => SERVICE_WORDS[k].test(t)) || null;
}

/** A typed answer that matches one of the buttons counts as pressing it */
function matchOption(text, step, st) {
  const t = norm(text);
  if (!t) return null;
  const lists = {
    service: SERVICES.map(s => ['svc:' + s.id, s.label]),
    situation: (SITUATION[st.a.service] ? SITUATION[st.a.service].a : []).map((l, i) => ['sit:' + i, l]),
    concern: concernList(st).map((l, i) => ['con:' + i, l]),
    attend: ATTEND.map((l, i) => ['att:' + i, l]),
    mode: MODE.map((l, i) => ['mode:' + i, l]),
    lang: LANG.map((l, i) => ['lang:' + i, l]),
    timing: TIMING.map((l, i) => ['time:' + i, l]),
    support: SUPPORT_TOPICS.map(([id, l]) => ['sup:' + id, l])
  }[step] || [];
  const hit = lists.find(([, l]) => norm(l) === t) || lists.find(([, l]) => t.length >= 4 && norm(l).startsWith(t));
  if (hit) return hit[0];
  if (step === 'lang') { const i = LANG.findIndex(l => t.includes(l.toLowerCase())); if (i >= 0) return 'lang:' + i; }
  if (step === 'mode') { if (/online|video|zoom|call/.test(t)) return 'mode:0'; if (/mumbai|mulund|thane/.test(t)) return 'mode:1'; if (/pune|koregaon/.test(t)) return 'mode:2'; }
  if (step === 'attend') { if (/alone|myself|just me|only me|akele/.test(t)) return 'att:0'; if (/together|both|partner|wife|husband|couple|dono/.test(t)) return 'att:1'; }
  if (/^(skip|later|no idea|don'?t know|pass)$/.test(t) && ['situation', 'concern', 'attend', 'mode', 'lang', 'timing'].includes(step)) return 'skip';
  return null;
}

/** Ask the pre-counselling questions one by one; each can be skipped */
function startQuestions(st, out) {
  st.step = nextStep(st);
  if (st.step === 'summary') { st.step = 'open'; return; }
  out.replies.push(say('So that your counsellor understands you before you even meet, I will ask a few short questions. You can skip any of them, or ask to book or talk to a counsellor at any time.'));
  out.replies.push(ask(st.step, st));
}

async function goToService(st, s, out) {
  st.a = { service: s.id };
  out.service_slug = s.id;
  if (s.id === 'other') {
    st.step = 'open';
    out.replies.push(say('Of course. Please type your question, and I will do my best to help. If you would rather speak to a person, choose “Talk to a counsellor”.', { options: [HUMAN] }));
    return out;
  }
  if (s.id === 'web') {
    st.step = 'open';
    let events = [];
    try { events = (await require('../event.service').listPublic({})).upcoming.slice(0, 3); } catch (e) { events = []; }
    const lines = events.map(e => `• ${e.title} (${new Date(e.start_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}, ${e.delivery_mode === 'online' ? 'online' : 'in person'})`);
    out.replies.push(say((lines.length ? 'Here are our upcoming webinars and trainings:\n' + lines.join('\n') : 'New webinars and trainings are announced on our Webinars & Trainings page.') + '\n\nWould you like to know anything else?', {
      links: [{ label: 'See all webinars & trainings', url: 'webinars-and-training' }, ...events.map(e => ({ label: e.title.slice(0, 40), url: 'webinars-and-training?event=' + encodeURIComponent(e.slug) }))],
      options: [HUMAN, ASK]
    }));
    return out;
  }
  const desc = await pageText(s.page);
  out.replies.push(say(`Thank you for trusting us with this. ${s.label}${desc ? ': ' + desc : '.'}`));
  startQuestions(st, out);
  return out;
}

// ---------------------------------------------------------------------------
// Booking an appointment here in the chat (same rules as the website form)
// ---------------------------------------------------------------------------
const B = booking;

function bookSay(text, options, extra = {}) {
  return say(text, { options: [...options, { id: 'b_cancel', label: 'Not now' }], ...extra });
}

async function startBooking(st, user, out, onlyFree) {
  const c = await B.checks(user);
  st.book = { from: null, benefit: !!(c.benefit && c.benefit.active), verification: c.verification, onlyFree: !!onlyFree };
  if (c.activeBooking) {
    const ctx = await context(user);
    const a = ctx.upcoming[0];
    st.step = 'open';
    out.replies.push(say(a
      ? `You already have a session with us on ${fmtDate(a.date)} at ${fmtTime(a.time)} (Ref ${a.ref}), and we are so looking forward to it. We book one consultation at a time, so you can book the next one after this session. If you would like to change the date or time, a counsellor will happily do it for you right here.`
      : c.activeBooking, { options: [{ id: 'sup:appts', label: 'My appointments' }, HUMAN, ASK] }));
    return out;
  }
  if (c.phoneMissing) {
    st.step = 'b_phone';
    out.replies.push(say('I would love to book this for you. Before we begin, may I have your mobile number? It is saved safely in your profile and used only if your counsellor needs to call you.', { options: [{ id: 'b_cancel', label: 'Not now' }] }));
    return out;
  }
  return bookAskService(st, user, out);
}

async function bookAskService(st, user, out) {
  const list = await B.services();
  const hint = st.a && service(st.a.service);
  const fromIntake = hint && hint.slug ? list.find(x => x.slug === hint.slug) : null;
  if (fromIntake) { st.book.svc = fromIntake.slug; return bookAskType(st, user, out, true); }
  if (list.length === 1) { st.book.svc = list[0].slug; return bookAskType(st, user, out); }
  st.step = 'b_svc';
  out.replies.push(bookSay('Lovely, let us find a time that suits you. Which service would you like to book?', list.map(x => ({ id: 'b_svc:' + x.slug, label: x.name }))));
  return out;
}

async function bookAskType(st, user, out, fromIntake) {
  const svc = await B.service(st.book.svc);
  if (!svc) { st.book.svc = null; return bookAskService(st, user, out); }
  const free = B.windowFor('free', st.book.benefit);
  if (st.book.onlyFree) { // the client asked for the free session: no question about paid ones
    st.book.onlyFree = false;
    return bookFree(st, user, out, `Wonderful, I will book your free session for ${svc.name}. It is 30 minutes, and there is nothing to pay.`);
  }
  const opts2 = [];
  const freeNote = st.book.benefit ? 'Available from today with your verified ID' : `Dates from ${fmtDate(free.earliest)}`;
  opts2.push({ id: 'b_type:free', label: 'Free first consultation (30 min)', hint: freeNote });
  if (svc.durations.includes(30)) opts2.push({ id: 'b_type:p30', label: `Paid session, 30 min · ${inr(svc.price30)}`, hint: 'Earliest dates available' });
  if (svc.durations.includes(60)) opts2.push({ id: 'b_type:p60', label: `Paid session, 60 min · ${inr(svc.price60)}`, hint: 'More time to talk' });
  st.step = 'b_type';
  let intro = `${fromIntake ? `Wonderful, I will book ${svc.name} for you. ` : ''}Would you like to begin with a free first consultation, or a paid session?`;
  if (!st.book.benefit && st.book.verification === 'pending') intro += ' Your student / ex-servicemen ID is still being reviewed; once it is approved, free consultations open from today.';
  out.replies.push(bookSay(intro, opts2));
  return out;
}

/** Free session: keeps what the client already chose, and goes on to how / which day */
async function bookFree(st, user, out, text) {
  st.book.type = 'free';
  st.book.dur = 30;
  st.book.from = null;
  st.book.time = null;
  out.replies.push(say(text));
  return st.book.mode ? bookAskDate(st, user, out) : bookAskMode(st, user, out);
}

async function bookAskMode(st, user, out) {
  const svc = await B.service(st.book.svc);
  const modes = B.modesFor(svc);
  const prefer = st.a && st.a.mode ? (/online/i.test(st.a.mode) ? 'video' : /mumbai/i.test(st.a.mode) ? 'mumbai' : /pune/i.test(st.a.mode) ? 'pune' : null) : null;
  modes.sort((x, y) => (x.key === prefer ? -1 : y.key === prefer ? 1 : 0));
  if (modes.length === 1) { st.book.mode = modes[0].key; return bookAskDate(st, user, out); }
  st.step = 'b_mode';
  out.replies.push(bookSay('How would you like to meet?', modes.map(x => ({ id: 'b_mode:' + x.key, label: x.label }))));
  return out;
}

async function bookAskDate(st, user, out, later) {
  const r = await B.nextDates({ slug: st.book.svc, type: st.book.type, duration: st.book.dur, benefitActive: st.book.benefit, from: later ? st.book.from : null });
  st.book.from = r.next;
  st.step = 'b_date';
  if (!r.dates.length) {
    out.replies.push(say(later
      ? 'I am so sorry, I could not find more open days in the next few weeks. A counsellor can look for a time with you personally.'
      : 'I am so sorry, all slots are full for the next few weeks. A counsellor will gladly find a time with you personally.', { options: [HUMAN, { id: 'b_type_again', label: 'Try a different type of session' }, { id: 'b_cancel', label: 'Not now' }] }));
    return out;
  }
  const note = st.book.type === 'free' && !st.book.benefit ? ` Free consultations open from ${fmtDate(r.earliest)}.` : '';
  out.replies.push(bookSay((later ? 'Here are some later days with open times.' : 'Here are the next days with open times.') + note + ' Which day suits you best?',
    [...r.dates.map(d => ({ id: 'b_date:' + d.date, label: B.fmtDay(d.date), hint: `${d.count} ${d.count === 1 ? 'time' : 'times'} free` })), { id: 'b_later', label: 'Show later dates' }]));
  return out;
}

async function bookAskTime(st, user, out, takenNote) {
  const r = await B.slots({ slug: st.book.svc, type: st.book.type, duration: st.book.dur, benefitActive: st.book.benefit, date: st.book.date });
  st.step = 'b_time';
  if (!r.slots.length) {
    out.replies.push(say(`I am sorry, ${B.fmtDay(st.book.date)} has just filled up. Let us choose another day.`));
    return bookAskDate(st, user, out);
  }
  const list = r.slots.slice(0, 16).map(t => ({ id: 'b_time:' + t, label: B.fmtTime(t) }));
  out.replies.push(bookSay(`${takenNote ? takenNote + ' ' : 'Wonderful. '}These times are free on ${B.fmtLongDay(st.book.date)} (India time):`, [...list, { id: 'b_otherday', label: 'Choose another day' }]));
  return out;
}

async function bookReview(st, user, out) {
  const svc = await B.service(st.book.svc);
  const fresh = await m().User.findByPk(user.id);
  const mode = B.MODE_OPTIONS.find(x => x.key === st.book.mode);
  const price = st.book.type === 'free' ? 'Free' : inr(st.book.dur === 60 ? svc.price60 : svc.price30);
  const [h, mi] = st.book.time.split(':').map(Number);
  const endMin = h * 60 + mi + st.book.dur;
  const end = `${String(Math.floor(endMin / 60)).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`;
  st.step = 'b_review';
  out.replies.push(say(`Wonderful choice${first(user) ? ', ' + first(user) : ''}. By confirming, you agree to our Terms of Use and Refund & Cancellation Policy.`));
  out.replies.push({ kind: 'summary', body: {
    text: 'Here is your booking. Please check everything once before I confirm it:',
    lines: [
      ['Service', svc.name],
      ['Type', st.book.type === 'free' ? 'Free first consultation' : 'Paid session'],
      ['Date', B.fmtLongDay(st.book.date)],
      ['Time', `${B.fmtTime(st.book.time)} – ${B.fmtTime(end)} (India time)`],
      ['Duration', `${st.book.dur} minutes`],
      ['How', mode ? mode.label : st.book.mode],
      ['Fee', price],
      ['Name', `${fresh.first_name || ''} ${fresh.last_name || ''}`.trim()],
      ['Email', fresh.email],
      ['Mobile', fresh.phone || '—'],
      st.book.note ? ['Note for your counsellor', st.book.note] : null
    ].filter(Boolean),
    options: [{ id: 'b_confirm', label: 'Confirm booking' }, { id: 'b_note', label: st.book.note ? 'Change my note' : 'Add a note for my counsellor' }, { id: 'b_change', label: 'Change the time' }, { id: 'b_cancel', label: 'Not now' }],
    links: [{ label: 'Terms of Use', url: 'terms' }, { label: 'Refund & Cancellation', url: 'refund-policy' }]
  } });
  return out;
}

async function bookConfirm(st, user, out) {
  let r;
  try {
    r = await B.book(user, st.book);
  } catch (e) {
    const fieldMsg = e.errors ? Object.values(e.errors).filter(Boolean)[0] : null;
    let msg = String(fieldMsg || e.message || '');
    if (/whatsapp/i.test(msg)) msg = 'I am sorry, no counsellor is free for this service at the moment.';
    if (e.publicCode === 'ACTIVE_BOOKING') { st.step = 'open'; out.replies.push(say(msg, { options: [{ id: 'sup:appts', label: 'My appointments' }, HUMAN] })); return out; }
    if (e.status === 409 && e.errors && e.errors.startTime && st.book.date) return bookAskTime(st, user, out, 'Oh, that time was just taken by someone else. I am sorry about that.');
    if (e.errors && (e.errors.clientMobile || e.errors.clientWhatsapp)) { st.step = 'b_phone'; out.replies.push(say('Your mobile number in the profile does not look right. Please type your 10-digit mobile number, and I will update it.')); return out; }
    if (e.errors && (e.errors.date || e.errors.startTime)) { out.replies.push(say(msg + ' Let us pick another time together.')); st.book.time = null; return bookAskDate(st, user, out); }
    st.step = 'open';
    st.book = null;
    out.replies.push(say((msg || 'I could not complete the booking right now.') + ' Please do not worry; a counsellor will happily book it for you.', { options: [HUMAN, BOOK] }));
    return out;
  }
  const a = r.appointment;
  const p = r.payment || {};
  const mode = B.MODE_OPTIONS.find(x => x.key === st.book.mode);
  st.step = 'open';
  st.lastBooking = a.reference_no;
  const lines = [
    ['Reference', a.reference_no],
    ['Service', r.service ? r.service.name : ''],
    ['Date', B.fmtLongDay(a.appointment_date)],
    ['Time', `${B.fmtTime(a.start_time)} – ${B.fmtTime(a.end_time)} (India time)`],
    ['How', mode ? mode.label : a.consultation_mode],
    ['With', r.practitioner ? r.practitioner.name + (r.practitioner.title ? ', ' + r.practitioner.title : '') : 'Your SPOUZY counsellor']
  ];
  out.replies.push({ kind: 'summary', body: { text: `Your session is booked${first(user) ? ', ' + first(user) : ''}. Thank you for trusting SPOUZY; we are really looking forward to meeting you.`, lines } });
  let next;
  const links = [{ label: 'My appointments', url: 'account#appointments' }];
  if (!p.required) next = 'It is a free consultation, so there is nothing to pay. We will share the joining details before your session' + (st.book.mode === 'mumbai' || st.book.mode === 'pune' ? ' and the clinic address in your confirmation' : '') + '.';
  else if (p.onlineEnabled) {
    next = `Your time is held for 15 minutes. Please complete the payment of ${inr(p.amountInr)} securely to confirm it; your bill is created automatically.`;
    links.unshift({ label: `Pay ${inr(p.amountInr)} securely`, url: `book-appointment?pay=${encodeURIComponent(a.reference_no)}` });
  } else next = `Your time is reserved for you. Online payment is opening soon, so our team will contact you to complete the payment of ${inr(p.amountInr)}.`;
  st.book = null;
  out.replies.push(say(next + ' You will also find this booking in My Account.', { links, options: [{ id: 'helped', label: 'Thank you' }, HUMAN, ASK] }));
  return out;
}

const BOOK_STEPS = ['b_phone', 'b_svc', 'b_type', 'b_mode', 'b_date', 'b_time', 'b_review', 'b_note'];

/** Typed answers during booking: match the buttons by their words */
function bookMatch(text, st, lastOptions) {
  const t = norm(text);
  if (!t || !lastOptions) return null;
  const ids = lastOptions.map(o => o.id);
  if (st.step !== 'b_svc' && wantsFree(t)) { // "I cannot pay" while booking: the free session
    if (ids.includes('b_type:free')) return 'b_type:free';
    if (st.book && st.book.type === 'paid') return 'b_free';
  }
  if (/^(no|not now|cancel|stop|leave it|later|nahi|nahin|rehne do)\b/.test(t)) return 'b_cancel';
  if (st.step === 'b_review' && /^(yes|ok|okay|confirm|confirmed|book it|go ahead|haan|ha|ji|done|sure)\b/.test(t)) return 'b_confirm';
  if (st.step === 'b_time') {
    const tm = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|baje)?\b/.exec(t);
    if (tm) {
      let h = parseInt(tm[1], 10);
      const mi = tm[2] || '00';
      if (tm[3] === 'pm' && h < 12) h += 12;
      if (tm[3] === 'am' && h === 12) h = 0;
      if (!tm[3] && h >= 1 && h <= 7) h += 12; // "5" in a counselling day means 5 PM
      const want = 'b_time:' + String(h).padStart(2, '0') + ':' + mi;
      if (ids.includes(want)) return want;
    }
    if (/other day|another day|different day|dusra din/.test(t)) return 'b_otherday';
  }
  if (st.step === 'b_date') {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const plus = n => { const d = new Date(today + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    if (/\btomorrow|\bkal\b/.test(t) && ids.includes('b_date:' + plus(1))) return 'b_date:' + plus(1);
    if (/\btoday|\baaj\b/.test(t) && ids.includes('b_date:' + today)) return 'b_date:' + today;
    const day = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].findIndex(d => new RegExp('\\b' + d).test(t));
    if (day >= 0) { const o = lastOptions.find(x => /^b_date:/.test(x.id) && new Date(x.id.slice(7) + 'T00:00:00Z').getUTCDay() === day); if (o) return o.id; }
    const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(t);
    if (dm) { const o = lastOptions.find(x => /^b_date:/.test(x.id) && parseInt(x.id.slice(-2), 10) === parseInt(dm[1], 10)); if (o) return o.id; }
    if (/later|more dates|next week|aur dates/.test(t)) return 'b_later';
  }
  if (st.step === 'b_type') {
    if (/\bfree\b/.test(t) && ids.includes('b_type:free')) return 'b_type:free';
    if (/\b(60|one hour|1 hour|hour)\b/.test(t) && ids.includes('b_type:p60')) return 'b_type:p60';
    if (/\b(30|half|paid)\b/.test(t) && ids.includes('b_type:p30')) return 'b_type:p30';
  }
  if (st.step === 'b_mode') {
    if (/online|video|zoom|meet/.test(t) && ids.includes('b_mode:video')) return 'b_mode:video';
    if (/phone|call/.test(t) && ids.includes('b_mode:phone')) return 'b_mode:phone';
    if (/mumbai|mulund/.test(t) && ids.includes('b_mode:mumbai')) return 'b_mode:mumbai';
    if (/pune|koregaon/.test(t) && ids.includes('b_mode:pune')) return 'b_mode:pune';
  }
  const hit = lastOptions.find(o => norm(o.label) === t) || lastOptions.find(o => t.length >= 3 && norm(o.label).startsWith(t)) || lastOptions.find(o => t.length >= 3 && norm(o.label).includes(t));
  return hit ? hit.id : null;
}

async function bookingStep(st, user, id, text, out) {
  st.book = st.book || {};
  if (id === 'b_cancel') {
    st.book = null;
    st.step = 'open';
    out.replies.push(menu('Of course, no problem at all. I am right here whenever you need me. Is there anything else I can do for you?'));
    return out;
  }
  if (st.step === 'b_phone' && !id && text) {
    try {
      await B.savePhone(user, text);
    } catch (e) {
      out.replies.push(say(e.message, { options: [{ id: 'b_cancel', label: 'Not now' }] }));
      return out;
    }
    out.replies.push(say('Thank you so much. I have saved your mobile number safely in your profile.'));
    return bookAskService(st, user, out);
  }
  if (id && id.startsWith('b_svc:')) { st.book.svc = id.slice(6); return bookAskType(st, user, out); }
  if (id === 'b_type_again') return bookAskType(st, user, out);
  if (id === 'b_free') return bookFree(st, user, out, 'Of course. I have changed it to the free session: 30 minutes, and there is nothing to pay.');
  if (id && id.startsWith('b_type:')) {
    const k = id.slice(7);
    st.book.type = k === 'free' ? 'free' : 'paid';
    st.book.dur = k === 'p60' ? 60 : 30;
    st.book.from = null;
    return bookAskMode(st, user, out);
  }
  if (id && id.startsWith('b_mode:')) {
    st.book.mode = id.slice(7);
    st.book.from = null;
    return bookAskDate(st, user, out);
  }
  if (id === 'b_later') return bookAskDate(st, user, out, true);
  if (id && id.startsWith('b_date:')) { st.book.date = id.slice(7); return bookAskTime(st, user, out); }
  if (id === 'b_otherday' || id === 'b_change') { st.book.from = null; st.book.time = null; return bookAskDate(st, user, out); }
  if (id && id.startsWith('b_time:')) { st.book.time = id.slice(7); return bookReview(st, user, out); }
  if (id === 'b_note') {
    st.step = 'b_note';
    out.replies.push(say('Of course. Please write your note for your counsellor, as short or as long as you like.'));
    return out;
  }
  if (st.step === 'b_note' && !id && text) { st.book.note = text.slice(0, 500); return bookReview(st, user, out); }
  if (id === 'b_confirm') return bookConfirm(st, user, out);
  // anything else typed during booking: answer kindly and repeat the current step
  if (text) {
    const r = await answerQuestion(text, st, user);
    out.replies.push(r.reply);
  }
  const again = { b_svc: () => bookAskService(st, user, out), b_type: () => bookAskType(st, user, out), b_mode: () => bookAskMode(st, user, out), b_date: () => bookAskDate(st, user, out), b_time: () => bookAskTime(st, user, out), b_review: () => bookReview(st, user, out) }[st.step];
  if (again) return again();
  return out;
}

// ---------------------------------------------------------------------------
// Understanding a first message written in the client's own words
// ---------------------------------------------------------------------------
const FEELINGS = [
  [/\b(fight|fights|fighting|argu\w*|jhagd\w*|ladai|ladte|shout\w*)\b/, 'you have been arguing a lot', 'post'],
  [/\b(trust|cheat\w*|affair|lie|lies|lying|doubt|suspicio\w*)\b/, 'trust has been shaken', 'post'],
  [/\b(in-?laws?|mother-?in-?law|father-?in-?law|sasural|saas|family pressure|joint family)\b/, 'family pressures are affecting your relationship', 'post'],
  [/\b(distant|distance|cold|ignor\w*|no time|don'?t talk|do not talk|lonely|alone)\b/, 'you have been feeling distant or alone', null],
  [/\b(money|finance\w*|loan|debt|salary|expenses?)\b/, 'money matters are causing stress', null],
  [/\b(divorce|separat\w*|talaq|leave (him|her)|end (the|our) marriage)\b/, 'you are thinking about separation', 'div'],
  [/\b(intima\w*|physical|sex\w*|bedroom)\b/, 'there are some private concerns about intimacy', 'ihc'],
  [/\b(anxious|anxiety|nervous|scared|afraid|fear|stress\w*|worried|overthink\w*|tension)\b/, 'you have been feeling anxious and worried', null],
  [/\b(child|children|kids?|son|daughter|parenting)\b/, 'parenting has been weighing on you', null],
  [/\b(harass\w*|boss|colleague|workplace|office)\b/, 'something at work has made you feel unsafe', 'posh'],
  [/\b(break ?up|broke up|ex|heart ?break|moving on|move on)\b/, 'you are going through a breakup', 'rel'],
  [/\b(interfere\w*|not listening|does ?n'?t listen|communicat\w*|not talking)\b/, 'it has become hard to talk and be heard', null],
  [/\b(wedding|engage\w*|fianc\w*|rishta|arranged marriage|getting married|shaadi)\b/, 'you are preparing for marriage', 'pre'],
  [/\b(girlfriend|boyfriend|dating|my partner|relationship)\b/, 'your relationship needs some care', 'rel'],
  [/\b(husband|wife|spouse|my marriage)\b/, 'your marriage needs some care', 'post']
];

function understand(text) {
  const t = norm(text);
  const found = FEELINGS.filter(([re]) => re.test(t));
  const svc = serviceFromText(t) || (found.find(f => f[2]) || [])[2] || null;
  return { feelings: found.map(f => f[1]).slice(0, 2), svc };
}

async function openQuestion(st, user, text, out) {
  const u = understand(text);
  const name = first(user);
  const t0 = norm(text);
  if (/^(hi|hello|hey|namaste|namaskar|good (morning|afternoon|evening)|hii+)\b/.test(t0) && t0.split(' ').length <= 4) {
    out.replies.push(say(`Hello${name ? ' ' + name : ''}, it is lovely to hear from you. Take your time; whenever you feel ready, tell me a little about what is on your mind, or choose an option below.`, { options: [{ id: 'go', label: 'I would like guidance for myself or us' }, BOOK, SUPPORT, HUMAN] }));
    return out;
  }
  if (!u.feelings.length && !u.svc) {
    const topic = supportTopicFromText(norm(text));
    if (topic) { st.step = 'support-done'; out.replies.push(await supportAnswer(topic, user)); return out; }
    const r = await answerQuestion(text, st, user);
    if (r.matched) { st.step = 'open'; out.replies.push(r.reply); return out; }
    st.step = 'service';
    out.replies.push(say(`Thank you for sharing that with me${name ? ', ' + name : ''}. I want to understand you properly, so may I ask which of these feels closest to what you are going through?`));
    out.replies.push(askService());
    return out;
  }
  const s = service(u.svc || 'rel');
  st.a = { service: s.id, concern: text.slice(0, 500) };
  out.service_slug = s.id;
  const feel = u.feelings.length ? `It sounds like ${u.feelings.join(', and ')}. ` : '';
  out.replies.push(say(`Thank you for trusting me with this${name ? ', ' + name : ''}. ${feel}That can feel really heavy, and you have done the right thing by reaching out. You are not alone in this; many people we help have felt exactly the same.`));
  const desc = await pageText(s.page);
  out.replies.push(say(`From what you have shared, our ${s.label.toLowerCase()} would be a gentle fit${desc ? ': ' + desc : '.'}`));
  startQuestions(st, out);
  return out;
}

// ---------------------------------------------------------------------------
// Call back request and waiting messages
// ---------------------------------------------------------------------------
async function callbackStep(st, user, id, out) {
  const map = { 'cb:m': 'Morning (9 AM – 12 PM)', 'cb:a': 'Afternoon (12 – 4 PM)', 'cb:e': 'Evening (4 – 8 PM)' };
  if (id === 'callback') {
    const fresh = await m().User.findByPk(user.id);
    if (!fresh.phone) { st.step = 'p_phone'; st.afterPhone = 'callback'; out.replies.push(say('I would be glad to arrange a call. May I have your mobile number first?')); return out; }
    st.step = 'cb_time';
    out.replies.push(say(`Of course. When would you like us to call you on ${fresh.phone}?`, { options: [...Object.entries(map).map(([k, v]) => ({ id: k, label: v })), { id: 'b_cancel', label: 'Not now' }] }));
    return out;
  }
  if (map[id]) {
    const fresh = await m().User.findByPk(user.id);
    try {
      await require('../enquiry.service').submitEnquiry({
        name: `${fresh.first_name || ''} ${fresh.last_name || ''}`.trim() || 'Secure Chat client', email: fresh.email, phone: fresh.phone || '',
        message: `Call-back requested from SPOUZY Secure Chat. Preferred time: ${map[id]}.`, preferred_contact_method: 'Phone call', consent: true, source: 'floating_widget'
      });
    } catch (e) { /* the counsellor still sees the request in this chat */ }
    st.step = 'open';
    out.replies.push(say(`Thank you. I have asked our team to call you in the ${map[id].split(' (')[0].toLowerCase()}. You can keep chatting here too; a counsellor will reply as soon as they are free.`, { options: [{ id: 'helped', label: 'Thank you' }] }));
    return out;
  }
  return null;
}

async function phoneStep(st, user, text, out) {
  try {
    await B.savePhone(user, text);
  } catch (e) {
    out.replies.push(say(e.message, { options: [{ id: 'b_cancel', label: 'Not now' }] }));
    return out;
  }
  out.replies.push(say('Thank you so much. I have saved your mobile number safely in your profile.'));
  const next = st.afterPhone;
  st.afterPhone = null;
  st.step = 'open';
  if (next === 'callback') return callbackStep(st, user, 'callback', out);
  out.replies.push(menu('Is there anything else I can help you with?'));
  return out;
}

/**
 * Handle one client message while the assistant is in charge.
 * input: { text, optionId }
 * returns { replies, state, handoff, urgent, service_slug }
 */
async function handle(state, user, input, hoursText) {
  const out = await handleInner(state, user, input, hoursText);
  const last = [...out.replies].reverse().find(r => r.body && Array.isArray(r.body.options) && r.body.options.length);
  out.state.lastOpts = last ? last.body.options.map(o => ({ id: o.id, label: o.label })).slice(0, 24) : null;
  return out;
}

function toCounsellor(st, user, out, hoursText) {
  st.step = 'handoff';
  out.handoff = true;
  out.replies.push(say(`I do not want to guess on this${first(user) ? ', ' + first(user) : ''}. I have passed your chat to a SPOUZY counsellor, who will reply right here` +
    (hoursText ? `. Our counsellors are available ${hoursText}` : '') + '. Meanwhile, you can keep writing to me.'));
  return out;
}

async function handleInner(state, user, input, hoursText) {
  const st = state && state.step ? state : { step: 'menu', a: {} };
  if (st.step === 'welcome') st.step = 'menu';
  st.a = st.a || {};
  const text = String(input.text || '').trim();
  const t = norm(text);
  let id = input.optionId || null;
  const out = { replies: [], state: st, handoff: false, urgent: false, service_slug: null };
  st.inQueue = !!input.waiting; // waiting for a counsellor: the assistant keeps the client company
  st.covering = !!input.covering;

  if (text && isCrisis(text)) {
    out.urgent = true;
    out.handoff = true;
    out.replies.push(crisisReply());
    return out;
  }

  // Asking for a person
  const asked = String(text || '').trim().replace(/^((please|pls|kindly|hi|hello)[, ]+)?((i|we) (want|need|wish|would like|'d like)( to)? |i'd like( to)? |(can|could|may) (i|we|you) (please )?|let me )?/i, '').replace(/([ ,]+(please|pls|now))?[.!? ]*$/i, '');
  if (!id && text && (/^(talk|speak|connect|chat)( me)?( to| with)? (a |the |your )?(counsel\w*|human|person|someone|team|doctor|real person)$/i.test(asked) || /^(talk|speak|connect|chat)( me)?( to| with)? (a |the |your )?(counsel\w*|human|person|someone|team|doctor|real person)|^(a |the |your )?(counsel\w*|human|agent|person|real person)$/i.test(asked) || /\b(counsel\w*|kisi) se baat\b/i.test(text))) id = 'human';

  // Booking, mobile number, call back: their own small conversations
  if (!id && text && /\b(book\w*|schedule|appointment)\b/.test(t) && !(st.a && st.a.service)) { const sv = serviceFromText(t); if (sv && service(sv).slug) st.a = { ...st.a, service: sv }; }
  if (id === 'book' || (!id && text && !BOOK_STEPS.includes(st.step) && st.step !== 'p_phone' && /\b(book\w*|schedule|slot|slots|appointment)\b/.test(t) && !/\bmy (booking|bookings|appointment|appointments)\b|reschedul|cancel|when is|status|joining|link|refund/.test(t) && !PAYMENT_TROUBLE.test(t))) return startBooking(st, user, out, !id && !!wantsFree(t));
  if (id === 'bookfree' || /^q:book (a|my) free\b/i.test(id || '')) return startBooking(st, user, out, true);
  if ((id && (id.startsWith('b_'))) || (BOOK_STEPS.includes(st.step) && text && !id)) {
    if (!id && text && st.step !== 'b_phone' && st.step !== 'b_note') id = bookMatch(text, st, st.lastOpts) || null;
    return bookingStep(st, user, id, id ? '' : text, out);
  }
  if (id === 'addphone') { st.step = 'p_phone'; out.replies.push(say('Of course. Please type your 10-digit mobile number, and I will save it safely in your profile.', { options: [{ id: 'b_cancel', label: 'Not now' }] })); return out; }
  if (st.step === 'p_phone' && text && !id) return phoneStep(st, user, text, out);
  if (!id && text && st.step === 'cb_time') id = /morning|subah/.test(t) ? 'cb:m' : /afternoon|dopahar|lunch/.test(t) ? 'cb:a' : /evening|shaam|night|after work/.test(t) ? 'cb:e' : null;
  if (!id && text && st.step !== 'cb_time' && /\b(call me|call back|callback|phone me|ring me)\b/.test(t)) id = 'callback';
  if (id === 'callback' || /^cb:/.test(id || '')) { const r = await callbackStep(st, user, id, out); if (r) return r; }
  if (id === 'wait') { out.replies.push(say(`Thank you so much for your patience${first(user) ? ', ' + first(user) : ''}. You are in the queue, and a counsellor will join you here as soon as they are free. Feel free to write anything you would like them to know.`)); return out; }
  if (!id && text && !(st.step === 'concern' && st.awaitOwn)) {
    const why = wantsFree(t);
    if (why) return freeReply(st, user, out, why);
    if (asksPrice(t)) { // always the prices that are in the admin right now
      const sv = serviceFromText(t);
      if (sv && !st.a.service) { st.a = { ...st.a, service: sv }; out.service_slug = sv; }
      const r = await answerQuestion(text, st, user);
      if (r.matched) {
        out.replies.push(r.reply);
        const again = ['situation', 'concern', 'attend', 'mode', 'lang', 'timing'].includes(st.step) ? ask(st.step, st) : null;
        if (again) out.replies.push(say('Whenever you are ready, we can continue.'), again);
        else st.step = 'open';
        return out;
      }
    }
  }
  if (!id && text && ['menu', 'open', 'open_q', 'service', 'support-done'].includes(st.step) && !supportTopicFromText(t) && !(st.step === 'service' && matchOption(text, 'service', st))) {
    if (/^(ok(ay)?|k|hmm+|yes|no|fine|good|great|nice|cool|alright|sure|haan|ha|ji|theek( hai)?|ac+ha|bye|goodbye|see you)[.! ]*$/.test(t)) {
      st.step = 'open';
      out.replies.push(menu('Sure. How else may I help you?'));
      return out;
    }
    // a problem told in the client's own words: start collecting the details
    const asking = /\?\s*$|^(what|how|why|when|where|which|who|can|could|do|does|is|are|will|kya|kaise|kitna)\b|\b(price|cost|fees?|packages?|plans?)\b/.test(t);
    if (!asking && !st.done && understand(text).feelings.length) return openQuestion(st, user, text, out);
  }
  if (st.step === 'open_q' && text && !id) return openQuestion(st, user, text, out);

  const answering = ['situation', 'concern', 'attend', 'mode', 'lang', 'timing', 'service', 'support'].includes(st.step);
  if (!id && text && answering && !(st.step === 'concern' && st.awaitOwn)) id = matchOption(text, st.step, st);

  if (id === 'human' && input.covering) {
    out.replies.push(say('I have reminded your counsellor. They will reply to you right here as soon as they can.'));
    return out;
  }
  if (id === 'human' && input.waiting) {
    const pos = input.position || 1;
    out.replies.push(say(`You are already in the queue${first(user) ? ', ' + first(user) : ''}, and ${pos <= 1 ? 'you are next in line' : `you are number ${pos}`}. A SPOUZY counsellor will join you right here as soon as they are free. Until then, I am happy to help you with anything.`, { options: [BOOK, SUPPORT, ASK] }));
    return out;
  }
  if (id === 'human') {
    st.step = 'handoff';
    out.handoff = true;
    out.replies.push(say(`Of course${first(user) ? ', ' + first(user) : ''}. I have let our counsellors know, and a SPOUZY counsellor will join this chat shortly` +
      (hoursText ? `. Our counsellors are available ${hoursText}; if we are away, we will reply as soon as we are back` : '') +
      '.\n\nWhile you wait, please feel free to write anything you would like your counsellor to know. Take your time.'));
    return out;
  }
  if (id === 'ask') {
    st.prevStep = st.step === 'open' ? st.prevStep : st.step;
    st.step = 'open';
    out.replies.push(say('Of course. Please type your question, and I will answer from SPOUZY’s information. You can also talk to a counsellor at any time.', { options: [HUMAN] }));
    return out;
  }
  if (id === 'support') { st.step = 'support'; out.replies.push(supportMenu()); return out; }
  if (id && id.startsWith('sup:')) {
    st.step = 'support-done';
    out.replies.push(await supportAnswer(id.slice(4), user));
    return out;
  }
  if (id === 'helped') {
    st.step = 'open';
    out.replies.push(menu(`I am glad I could help${first(user) ? ', ' + first(user) : ''}. Is there anything else I can do for you?`));
    return out;
  }
  if (id && id.startsWith('q:')) {
    const r = await answerQuestion(id.slice(2), st, user);
    out.replies.push(r.reply);
    return out;
  }
  if (id === 'go') { st.step = 'service'; out.replies.push(askService()); return out; }
  if (id && id.startsWith('cont:')) {
    const s = service(id.slice(5));
    if (s) return goToService(st, s, out);
  }
  if (id === 'restart') { st.step = 'service'; st.a = {}; out.replies.push(askService()); return out; }

  // Typed messages outside a question: understand what the client wants
  if (!id && text && !answering && !(st.step === 'concern' && st.awaitOwn)) {
    const topic = supportTopicFromText(t);
    if (topic) { st.step = 'support-done'; out.replies.push(await supportAnswer(topic, user)); return out; }
    if (/^(hi|hello|hey|namaste|namaskar|good (morning|afternoon|evening)|hii+)\b/.test(t) && t.split(' ').length <= 4) {
      out.replies.push(menu(`Hello${first(user) ? ' ' + first(user) : ''}, it is good to hear from you. How may I help you today?`));
      return out;
    }
    if (/^(thanks|thank you|thank u|thx|dhanyavad|shukriya)\b/.test(t)) {
      out.replies.push(menu('You are most welcome. I am here whenever you need.'));
      return out;
    }
    const svcId = serviceFromText(t);
    if (svcId && ['menu', 'service', 'consent', 'open', 'support-done'].includes(st.step) && (!st.a.service || st.step === 'menu' || st.step === 'service')) {
      if (/\b(what|how|price|cost|fee|tell me|explain|kya|kaise|details|info)\b/.test(t)) {
        st.a = { service: svcId };
        out.service_slug = svcId;
        st.step = 'consent';
        out.replies.push(await serviceInfo(service(svcId)));
        return out;
      }
      return goToService(st, service(svcId), out);
    }
  }

  switch (st.step) {
    case 'service': {
      const s = service(id && id.startsWith('svc:') ? id.slice(4) : null);
      if (s) return goToService(st, s, out);
      break;
    }
    case 'consent': {
      const s = service(st.a.service);
      if (id === 'more' && s) { out.replies.push(await serviceInfo(s)); return out; }
      if (id === 'yes' || (!id && /^(yes|ok|okay|sure|haan|ha|ji|go ahead|please)\b/.test(t))) {
        st.step = nextStep(st);
        out.replies.push(say('Thank you. Let us take it one step at a time.'));
        out.replies.push(ask(st.step, st));
        return out;
      }
      break;
    }
    case 'support': {
      if (id && id.startsWith('sup:')) { st.step = 'support-done'; out.replies.push(await supportAnswer(id.slice(4), user)); return out; }
      const topic = supportTopicFromText(t);
      if (topic) { st.step = 'support-done'; out.replies.push(await supportAnswer(topic, user)); return out; }
      break;
    }
    case 'situation':
    case 'concern':
    case 'attend':
    case 'mode':
    case 'lang':
    case 'timing': {
      const lists = { situation: [SITUATION[st.a.service] ? SITUATION[st.a.service].a : [], 'sit'], concern: [concernList(st), 'con'], attend: [ATTEND, 'att'], mode: [MODE, 'mode'], lang: [LANG, 'lang'], timing: [TIMING, 'time'] };
      const [list, prefix] = lists[st.step];
      if (st.step === 'concern' && id === 'own') {
        st.awaitOwn = true;
        out.replies.push(say('Please write it in your own words, as much or as little as you are comfortable sharing.'));
        return out;
      }
      let index = pick(list, id, prefix);
      let value = id === 'skip' ? '—' : (index >= 0 ? list[index] : null);
      let ack = id === 'skip' ? 'That is absolutely fine.' : null;
      if (!value && st.step === 'concern' && st.awaitOwn && text) {
        value = text.slice(0, 500);
        ack = 'Thank you for putting that into words. I have noted it for your counsellor, exactly as you wrote it.';
      }
      if (value) {
        if (!ack && index >= 0) {
          if (st.step === 'situation') ack = (SITUATION[st.a.service].ack || [])[index] || 'Thank you.';
          else if (st.step === 'concern') ack = CONCERN_ACK[st.a.service] || 'Thank you for sharing that.';
          else if (st.step === 'attend') ack = ATTEND_ACK[index];
          else if (st.step === 'mode') ack = MODE_ACK[index];
          else if (st.step === 'lang') ack = `Our counsellors speak Hindi, English, Marathi and Gujarati, so we will match you with someone you are comfortable with in ${value}.`;
          else if (st.step === 'timing') ack = 'Thank you, that is very helpful.';
        }
        st.awaitOwn = false;
        st.a[st.step] = value;
        st.step = nextStep(st);
        if (ack && st.step !== 'summary') out.replies.push(say(ack));
        if (st.step === 'summary') {
          let ctx = null;
          try { ctx = await context(user); } catch (e) { ctx = null; }
          if (ack) out.replies.push(say(ack));
          out.replies.push(...await summary(st, user, ctx));
          st.step = 'open';
          st.done = true;
        } else {
          out.replies.push(ask(st.step, st));
        }
        return out;
      }
      break;
    }
    default: break;
  }

  // Anything else is a question: answer it, then gently continue where we were
  if (text) {
    const topic = supportTopicFromText(t);
    if (topic && !answering) { st.step = 'support-done'; out.replies.push(await supportAnswer(topic, user)); return out; }
    const r = await answerQuestion(text, st, user);
    // no answer found: hand the chat to a counsellor instead of guessing
    if (r.matched === false && !st.inQueue && (!answering || st.step === 'service')) return toCounsellor(st, user, out, hoursText);
    out.replies.push(r.reply);
    if (answering && st.step !== 'support' && st.step !== 'service') {
      out.replies.push(say('Whenever you are ready, we can continue.'));
      const again = ask(st.step, st);
      if (again) out.replies.push(again);
    } else if (st.step === 'service' || st.step === 'support') {
      out.replies.push(st.step === 'service' ? askService() : supportMenu());
    }
    return out;
  }
  const again = st.step === 'menu' ? menu('How may I help you today?') : ask(st.step, st);
  if (again) out.replies.push(again);
  return out;
}

/** Pre-counselling notes for the team app */
function intake(state) {
  if (!state || !state.a) return [];
  return intakeLines(state).map(([label, value]) => ({ label, value }));
}

module.exports = { start, handle, intake, isCrisis, context, SERVICES, PAY_LABEL, APPT_LABEL, ORDER_LABEL, BOOK_STEPS };
