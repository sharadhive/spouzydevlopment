/**
 * SPOUZY Development Demo Seeder — Webinars & Trainings
 * Usage:
 *   npm run seed:demo-events
 *   NODE_ENV=test node backend/src/scripts/seed-demo-events.js
 *
 * Rules:
 * - Never runs automatically during production startup or normal migrations.
 * - Refuses to run when NODE_ENV=production unless --force is explicitly supplied.
 * - Marks all inserted rows with `is_demo = true`.
 * - Idempotent by slug: preserves admin edits on existing demo records unless `--reset` is passed.
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
const models = require('../models');

function futureUtc(daysFromNow, istHour, istMinute = 0) {
  // Construct target IST calendar day + time cleanly (IST = UTC+05:30)
  const now = new Date();
  const istOffsetMs = 330 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  istNow.setUTCDate(istNow.getUTCDate() + daysFromNow);
  istNow.setUTCHours(istHour, istMinute, 0, 0);
  return new Date(istNow.getTime() - istOffsetMs);
}

function buildDemoEvents() {
  return [
    {
      title: 'Mindful Communication for Modern Couples (Demo)',
      slug: 'demo-mindful-communication-online-webinar',
      subtitle: 'Practical listening tools to reduce recurring misunderstandings before tension builds.',
      event_type: 'webinar',
      delivery_mode: 'online',
      short_description: 'A guided 75-minute live online webinar exploring calm conflict de-escalation, emotional safety, and everyday check-in habits for engaged and married couples.',
      description_html: '<p>Healthy relationships rely on how partners repair after everyday disagreements. In this live interactive webinar, senior SPOUZY relationship counsellors walk through clear, non-blaming communication scripts tailored to Indian households.</p><ul><li>Recognising early escalation patterns and taking constructive pauses</li><li>Separating logistical disagreements from emotional needs</li><li>Weekly 15-minute partner check-in template you can start tonight</li></ul>',
      banner_image_path: 'image/events/demo-online-webinar.jpg',
      banner_image_alt: 'Warm desk setup for SPOUZY Mindful Communication online webinar',
      start_at: futureUtc(5, 19, 0),
      end_at: futureUtc(5, 20, 15),
      timezone: 'Asia/Kolkata',
      is_free: true,
      price_minor: 0,
      currency: 'INR',
      speaker_name: 'Dr. Meera Deshmukh',
      speaker_role: 'Lead Relationship Counsellor, SPOUZY',
      registration_url: 'contact?subject=Webinar%20Registration%20-%20Mindful%20Communication',
      cta_label: 'Reserve Free Seat',
      online_platform: 'Zoom Live Webinar',
      meeting_url: 'https://zoom.us/j/99887766554',
      meeting_visibility: 'after_registration',
      joining_instructions: 'Registered participants receive their secure Zoom joining link and calendar invite 2 hours before the session.',
      capacity: 150,
      seats_label: 'Open Community Seats',
      target_audience: 'Engaged couples, newlyweds & long-term partners',
      status: 'published',
      is_hidden: false,
      is_featured: true,
      popup_enabled: true,
      popup_priority: 20,
      published_at: new Date(),
      is_demo: true
    },
    {
      title: 'Pre-Marital Readiness Workshop — Mumbai (Demo)',
      slug: 'demo-pre-marital-readiness-offline-webinar',
      subtitle: 'An in-person Mumbai seminar on expectations, family boundaries, and shared financial values.',
      event_type: 'webinar',
      delivery_mode: 'offline',
      short_description: 'Join SPOUZY specialists in person at our Mulund clinic in Mumbai for a structured pre-marital awareness seminar with open Q&A.',
      description_html: '<p>Before stepping into marriage, clarity around expectations prevents avoidable friction later. This welcoming in-person seminar gives engaged couples and parents a structured space to reflect thoughtfully.</p><ul><li>Aligning career goals, household responsibilities, and extended-family boundaries</li><li>Discussing finances, privacy, and decision-making respectfully</li><li>Moderated audience Q&amp;A with our counselling faculty</li></ul>',
      banner_image_path: 'image/events/demo-offline-webinar.jpg',
      banner_image_alt: 'Welcoming seminar room in Mumbai for Pre-Marital Readiness session',
      start_at: futureUtc(12, 11, 0),
      end_at: futureUtc(12, 13, 0),
      timezone: 'Asia/Kolkata',
      is_free: true,
      price_minor: 0,
      currency: 'INR',
      speaker_name: 'Raghavendra Kulkarni',
      speaker_role: 'Senior Family & Pre-Marital Specialist',
      registration_url: 'contact?subject=Mumbai%20Seminar%20-%20Pre-Marital%20Readiness',
      cta_label: 'Book Venue Pass',
      venue_name: 'SPOUZY Mumbai Clinic, Mulund West',
      venue_address: '228-A Shanti Ind Estate, S N Road, Mulund West, Mumbai 400080',
      venue_city: 'Mumbai',
      venue_state: 'Maharashtra',
      venue_map_url: 'https://maps.google.com/?q=Shanti+Industrial+Estate+Mulund+West+Mumbai',
      venue_notes: 'Doors open at 10:30 AM IST. Refreshments included; valid photo ID requested at reception.',
      capacity: 45,
      seats_label: '45 In-Person Seats',
      target_audience: 'Engaged couples & families in Mumbai',
      status: 'published',
      is_hidden: false,
      is_featured: false,
      popup_enabled: true,
      popup_priority: 10,
      published_at: new Date(),
      is_demo: true
    },
    {
      title: 'Intensive Skills Training: Couples Conflict De-escalation (Demo)',
      slug: 'demo-couples-conflict-resolution-online-training',
      subtitle: 'A 3-hour hands-on online skills training with case vignettes and guided frameworks.',
      event_type: 'training',
      delivery_mode: 'online',
      short_description: 'Live online skills training designed for partners and early-career facilitators covering structured repair dialogues, boundary agreements, and digital worksheets.',
      description_html: '<p>Unlike a lecture-style webinar, this interactive training walks participants step-by-step through guided practice exercises and downloadable SPOUZY toolkits.</p><ul><li>Structured dialogue framework for emotionally charged conversations</li><li>Digital workbook &amp; practice exercises included</li><li>Live breakout guidance and Q&amp;A</li></ul>',
      banner_image_path: 'image/events/demo-online-training.jpg',
      banner_image_alt: 'Study desk and digital reflection cards for online training',
      start_at: futureUtc(19, 15, 0),
      end_at: futureUtc(19, 18, 0),
      timezone: 'Asia/Kolkata',
      is_free: false,
      price_minor: 149900,
      currency: 'INR',
      speaker_name: 'Dr. Ananya Sen',
      speaker_role: 'Clinical Psychologist & Training Lead',
      registration_url: 'packages',
      cta_label: 'Enrol for Training',
      online_platform: 'Zoom Live Interactive Classroom',
      meeting_url: 'https://zoom.us/j/55443322110',
      meeting_visibility: 'after_registration',
      joining_instructions: 'Enrolled attendees receive the digital PDF workbook 24 hours prior and the private classroom link 2 hours before start.',
      capacity: 30,
      seats_label: 'Small Cohort (Max 30)',
      target_audience: 'Couples & relationship wellness learners',
      status: 'published',
      is_hidden: false,
      is_featured: true,
      popup_enabled: false,
      popup_priority: 5,
      published_at: new Date(),
      is_demo: true
    },
    {
      title: 'Workplace Respect & PoSH IC Readiness Workshop — Pune (Demo)',
      slug: 'demo-posh-workplace-leadership-offline-training',
      subtitle: 'Full-morning in-person compliance & empathetic inquiry training in Koregaon Park, Pune.',
      event_type: 'training',
      delivery_mode: 'offline',
      short_description: 'In-person classroom training for HR leaders, Internal Committee members, and founders on dignified workplace culture, PoSH procedures, and trauma-informed listening.',
      description_html: '<p>Build confident Internal Committee leadership and a genuinely respectful workplace culture. This in-person workshop combines statutory PoSH clarity with practical scenario role-plays.</p><ul><li>Statutory responsibilities, inquiry timelines, and documentation standards</li><li>Trauma-informed, impartial questioning without bias</li><li>Printed field manual and completion certificate included</li></ul>',
      banner_image_path: 'image/events/demo-offline-training.jpg',
      banner_image_alt: 'In-person workshop table with printed training manuals in Pune',
      start_at: futureUtc(26, 10, 0),
      end_at: futureUtc(26, 14, 0),
      timezone: 'Asia/Kolkata',
      is_free: false,
      price_minor: 299900,
      currency: 'INR',
      speaker_name: 'Kavita Nair & SPOUZY PoSH Faculty',
      speaker_role: 'Workplace Mediation & PoSH Advisors',
      registration_url: 'contact?subject=PoSH%20Training%20Pune',
      cta_label: 'Request Cohort Seat',
      venue_name: 'SPOUZY Wellness Lounge, Koregaon Park',
      venue_address: 'Koregaon Park North Main Road, Pune 411001',
      venue_city: 'Pune',
      venue_state: 'Maharashtra',
      venue_map_url: 'https://maps.google.com/?q=Koregaon+Park+North+Main+Road+Pune',
      venue_notes: 'Printed manual, working lunch, and participation certificate provided on site.',
      capacity: 24,
      seats_label: '24 Cohort Seats',
      target_audience: 'HR teams, founders & Internal Committee members',
      status: 'published',
      is_hidden: false,
      is_featured: false,
      popup_enabled: false,
      popup_priority: 0,
      published_at: new Date(),
      is_demo: true
    },
    {
      title: 'Healthy Boundaries with Extended Families (Past Demo Archive)',
      slug: 'demo-healthy-boundaries-past-webinar',
      subtitle: 'Recorded community session exploring warm, respectful family alignment.',
      event_type: 'webinar',
      delivery_mode: 'online',
      short_description: 'An earlier SPOUZY online session covering practical ways couples maintain closeness with parents while safeguarding marital autonomy.',
      description_html: '<p>This past community webinar examined respectful communication around holidays, parenting advice, and living arrangements across generations.</p>',
      banner_image_path: 'image/events/demo-online-webinar.jpg',
      banner_image_alt: 'Archived online webinar on healthy family boundaries',
      start_at: futureUtc(-10, 18, 30),
      end_at: futureUtc(-10, 19, 45),
      timezone: 'Asia/Kolkata',
      is_free: true,
      price_minor: 0,
      currency: 'INR',
      speaker_name: 'Dr. Meera Deshmukh',
      speaker_role: 'Lead Relationship Counsellor, SPOUZY',
      registration_url: 'contact?subject=Past%20Webinar%20Notes',
      cta_label: 'Request Notes',
      online_platform: 'Zoom Live Webinar',
      joining_instructions: 'Session concluded. Contact SPOUZY for upcoming schedules.',
      capacity: 120,
      seats_label: 'Concluded Session',
      target_audience: 'Married couples & families',
      status: 'published',
      is_hidden: false,
      is_featured: false,
      popup_enabled: false,
      popup_priority: 0,
      published_at: futureUtc(-20, 10, 0),
      is_demo: true
    }
  ];
}

async function seedDemoEvents({ reset = false, force = false } = {}) {
  const env = String(process.env.NODE_ENV || 'development').toLowerCase();
  if (env === 'production' && !force) {
    throw new Error('Refusing to seed demo events in production. Pass --force only if you truly want demo records in production.');
  }

  await models.TrainingEvent.sync();
  const demos = buildDemoEvents();
  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;

  for (const item of demos) {
    const existing = await models.TrainingEvent.findOne({ where: { slug: item.slug } });
    if (!existing) {
      await models.TrainingEvent.create(item);
      createdCount += 1;
    } else if (reset && existing.is_demo) {
      await existing.update(item);
      updatedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  return { created: createdCount, updated: updatedCount, skipped: skippedCount };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const force = args.includes('--force');

  seedDemoEvents({ reset, force })
    .then(async (res) => {
      console.log(`Demo Webinars & Trainings seed complete: created=${res.created}, updated=${res.updated}, skipped=${res.skipped}`);
      await models.sequelize.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Demo events seed failed:', err.message);
      try { await models.sequelize.close(); } catch (_) {}
      process.exit(1);
    });
}

module.exports = { seedDemoEvents, buildDemoEvents };
