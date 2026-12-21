/**
 * Booking an appointment inside SPOUZY Secure Chat.
 * Uses exactly the same rules and services as the website booking form (appointment.service and
 * scheduling.service): free consultations from 2 months ahead (from today with an approved student /
 * ex-servicemen ID), one consultation at a time, only slots that are really free, payment hold for paid
 * sessions when online payment is on.
 */
const { Op } = require('sequelize');

let models = null;
const m = () => { if (!models) models = require('../../models'); return models; };
const scheduling = () => require('../scheduling.service');
const verification = () => require('../verification.service');

const MODE_OPTIONS = [
  { key: 'video', needs: 'video', label: 'Online video call' },
  { key: 'phone', needs: 'phone', label: 'Phone call' },
  { key: 'mumbai', needs: 'in-person', label: 'Mumbai clinic (Mulund)' },
  { key: 'pune', needs: 'in-person', label: 'Pune clinic (Koregaon Park)' }
];

const inr = n => '₹' + Number(n || 0).toLocaleString('en-IN');

function fmtDay(ymd) {
  const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00+05:30');
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
}
function fmtLongDay(ymd) {
  const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00+05:30');
  return d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
}
function fmtTime(hhmm) {
  const [h, mi] = String(hhmm || '').split(':').map(Number);
  if (Number.isNaN(h)) return String(hhmm || '');
  return `${((h + 11) % 12) + 1}:${String(mi || 0).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}
function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function services() {
  const rows = await m().Service.findAll({ where: { is_active: true }, order: [['sort_order', 'ASC'], ['id', 'ASC']] });
  return rows.map(s => {
    let modes = s.modes;
    if (typeof modes === 'string') { try { modes = JSON.parse(modes); } catch (e) { modes = []; } }
    let durations = s.duration_options;
    if (typeof durations === 'string') { try { durations = JSON.parse(durations); } catch (e) { durations = [30, 60]; } }
    return {
      slug: s.slug, name: s.name,
      price30: Math.round((s.price_30_minor || 0) / 100), price60: Math.round((s.price_60_minor || 0) / 100),
      modes: Array.isArray(modes) && modes.length ? modes : ['video', 'phone', 'in-person'],
      durations: Array.isArray(durations) && durations.length ? durations.map(Number) : [30, 60]
    };
  });
}

async function service(slug) {
  return (await services()).find(s => s.slug === slug) || null;
}

function modesFor(svc) {
  return MODE_OPTIONS.filter(o => svc.modes.includes(o.needs));
}

/** Account checks before booking: active booking, mobile number, student / ex-servicemen benefit */
async function checks(user) {
  const v = verification();
  let active = null;
  try { await v.assertNoActiveBooking({ userId: user.id, email: user.email }); } catch (e) { if (e.publicCode === 'ACTIVE_BOOKING' || e.status === 409) active = e.message; else throw e; }
  const benefit = await v.benefitFor(user).catch(() => ({ active: false }));
  const latest = await m().IdVerification.findOne({ where: { user_id: user.id }, order: [['id', 'DESC']] }).catch(() => null);
  const fresh = await m().User.findByPk(user.id, { attributes: ['phone'] });
  return {
    activeBooking: active,
    phoneMissing: !(fresh && String(fresh.phone || '').replace(/\D/g, '').length >= 10),
    benefit,
    verification: latest ? latest.status : null
  };
}

function windowFor(type, benefitActive) {
  return scheduling().getBookingWindow(type, { freeFromToday: !!benefitActive });
}

/** The next days that really have free slots (checks up to `scanDays` days from `from`) */
async function nextDates({ slug, type, duration, benefitActive, from, want = 5, scanDays = 45 }) {
  const win = windowFor(type, benefitActive);
  let day = from && from > win.earliest ? from : win.earliest;
  const out = [];
  for (let i = 0; i < scanDays && out.length < want && day <= win.latest; i++, day = addDays(day, 1)) {
    const a = await scheduling().getAvailability({ date: day, duration, serviceSlug: slug, bookingType: type, freeFromToday: !!benefitActive });
    if (!a.is_closed && a.available_slots > 0) out.push({ date: day, count: a.available_slots });
  }
  return { dates: out, next: day, earliest: win.earliest };
}

async function slots({ slug, type, duration, benefitActive, date }) {
  const a = await scheduling().getAvailability({ date, duration, serviceSlug: slug, bookingType: type, freeFromToday: !!benefitActive });
  if (a.is_closed) return { slots: [], reason: a.reason };
  return { slots: a.slots.filter(s => s.status === 'available').map(s => s.start_time), reason: null };
}

/** Create the booking (same function as the website form) */
async function book(user, b) {
  const appointmentService = require('../appointment.service');
  const fresh = await m().User.findByPk(user.id);
  const result = await appointmentService.createAppointment({
    userId: user.id,
    serviceSlug: b.svc,
    date: b.date,
    startTime: b.time,
    duration: b.dur,
    consultationMode: b.mode,
    bookingType: b.type,
    clientName: `${fresh.first_name || ''} ${fresh.last_name || ''}`.trim() || fresh.email,
    clientEmail: fresh.email,
    clientMobile: fresh.phone,
    clientWhatsapp: fresh.phone,
    clientNotes: b.note ? `[Booked in SPOUZY Secure Chat] ${b.note}` : '[Booked in SPOUZY Secure Chat]',
    consent: true
  });
  try {
    await require('../activity.service').record(user.id, 'booking', {
      label: `Secure Chat · ${result.service ? result.service.name : 'Appointment'} · ${result.appointment.appointment_date} ${result.appointment.start_time}`,
      details: { reference_no: result.appointment.reference_no, booking_type: result.appointment.booking_type, status: result.appointment.status }
    });
  } catch (e) { /* activity is optional */ }
  return result;
}

/** Save a mobile number to the client's profile (not used by another account) */
async function savePhone(user, raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 13) { const e = new Error('Please type a 10-digit mobile number.'); e.status = 400; throw e; }
  const authService = require('../auth.service');
  const others = (await authService.customersByPhone(raw)).filter(u => u.id !== user.id);
  if (others.length) { const e = new Error('This mobile number is already linked to another SPOUZY account. Please type a different number, or ask a counsellor to help.'); e.status = 409; throw e; }
  const phone = digits.length === 10 ? '+91 ' + digits.slice(0, 5) + ' ' + digits.slice(5) : '+' + digits;
  await m().User.update({ phone }, { where: { id: user.id } });
  user.phone = phone;
  return phone;
}

module.exports = { services, service, modesFor, checks, windowFor, nextDates, slots, book, savePhone, fmtDay, fmtLongDay, fmtTime, inr, MODE_OPTIONS };
