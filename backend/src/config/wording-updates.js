/**
 * Wording updates (30 Nov 2026) so the website stays within Meta, Google Ads and payment-gateway
 * policies and Indian advertising rules (NMC, Drugs & Magic Remedies Act, CCPA, Bar Council Rule 36).
 * Based on "Spouzy: words and phrases to avoid, and what to say instead".
 *
 * Used by:
 *  - migration 16, which applies the same changes to text already saved in the admin
 *    (homepage sections, banners, tips, FAQs, packages, services, team profiles, site settings)
 *  - the website files were changed with the same list
 * Each pair is an exact phrase: [old, new]. Longer phrases are applied first.
 * No prices, offers or service keys are changed here.
 */

// Pages renamed: old file -> new file (old addresses 301-redirect, see moved-pages.js)
const RENAMED_PAGES = {
  'gen-z-kama-sutra.htm': 'gen-z-relationship-guide.htm',
  'corporate-kamasutra.htm': 'working-couples-guide.htm',
  'intimate-aesthetics-treatment.htm': 'womens-mens-health-clinic.htm'
};

const RENAMED_IMAGES = {
  'image/menu/gen-z-kama-sutra.webp': 'image/menu/gen-z-relationship-guide.webp',
  'image/menu/corporate-kamasutra.webp': 'image/menu/working-couples-guide.webp',
  'image/menu/intimate-aesthetics-treatment.webp': 'image/menu/womens-mens-health-clinic.webp'
};

// Blog articles whose address contained the old names: old slug -> new slug
const RENAMED_BLOG_SLUGS = {
  'gen-z-kama-sutra': 'gen-z-relationship-guide',
  'corporate-kamasutra': 'working-couples-guide'
};

const CLINIC = 'Women’s & Men’s Health Clinic';

const PHRASES = [
  // ---- Page names (Kama Sutra = "never use"; genital/aesthetic procedures are never advertised by name)
  ['Intimate Aesthetics Treatment – Breast & Genital Clinic | SPOUZY', `${CLINIC} | SPOUZY`],
  ['Breast & Genital Clinic (Intimate Aesthetics Treatment)', CLINIC],
  ['Breast & Genital Specialized Clinic', CLINIC],
  ['Breast & Genital Clinic', CLINIC],
  ['Breast & genital specialized clinical practice: physical wellness examinations, symptom evaluation & discreet corrective care.', 'Doctor-led clinic for women’s and men’s health: physical examinations, symptom evaluation and a treatment plan after assessment.'],
  ['Questions about Intimate Aesthetics Treatment', `Questions about the ${CLINIC}`],
  ['Explore Intimate Aesthetics Treatment', `Explore the ${CLINIC}`],
  ['Intimate Aesthetics Treatment', CLINIC],
  ['Intimate Aesthetics & Reproductive Medicine', 'Women’s & Men’s Health & Reproductive Medicine'],
  ['Intimate Aesthetics', 'Women’s & Men’s Health'],
  ['Intimacy & Aesthetics', 'Intimate & Physical Health'],
  ['discussing intimate aesthetics and physical wellness', 'discussing intimate and physical health'],
  ['Corporate Kamasutra, corporate kama sutra, working professionals', 'Working Couples Guide, working couples, working professionals'],
  ['Gen Z Kama Sutra, healthy relationships', 'Gen Z Relationship Guide, healthy relationships'],
  ['Gen Z Kama Sutra', 'Gen Z Relationship Guide'],
  ['Corporate Kamasutra', 'Working Couples Guide'],
  ['A contemporary, consent-first interpretation of traditional intimacy literature for modern young adults.', 'A consent-first guide to healthy relationships for young people aged 18 and over.'],
  ['No Cost Resources • Educational Resource for Adults 18+', 'No Cost Resources • For Readers Aged 18 and Over'],
  ['A tasteful, modern educational resource for adults (18+) on', 'A modern guide for young people aged 18 and over on'],
  ['A tasteful, practical framework for adult professionals navigating', 'A practical guide for working professionals navigating'],
  ['A thoughtful educational guide for adult working professionals on', 'A practical guide for working professionals on'],
  ['Intimacy in adult professional life rarely happens by accident', 'Closeness in a busy working life rarely happens by accident'],
  ['gradually crowd out shared companionship', 'gradually crowd out time together'],
  ['Medico-legal discretion guaranteed.', 'Strictly confidential, within the law.'],

  // ---- Sexual wording in menus and labels (gateways flag "sexual wellness" as a category)
  ['Intimacy & Sexual Health MD Consultation', 'Intimate Health Doctor Consultation'],
  ['Intimacy & Sexual Health MDs', 'Intimate Health Doctors'],
  ['Intimacy & Sexual Health', 'Intimate Health Care'],
  ['Sexual Harassment (PoSH) Victim or Accused Help', 'Workplace Harassment (PoSH): Complainant or Respondent Help'],
  ['Sexual Harassment & PoSH Advisory', 'Workplace Harassment & PoSH Advisory'],
  ['Explore Sexual Harassment Support guidance', 'Explore Harassment Support guidance'],
  ['Questions about Sexual Harassment Support', 'Questions about Harassment Support'],
  ['Sexual Harassment Support | SPOUZY', 'Harassment Support (PoSH) | SPOUZY'],
  ['Sexual Harassment Support', 'Harassment Support (PoSH)'],
  ['Sexual Harassment (PoSH)', 'Harassment Support (PoSH)'],
  ['Explore Prevent Sexual Violence', 'Explore Harassment Support (PoSH)'],
  ['Prevent Sexual Violence', 'Harassment Support (PoSH)'],
  ['Consult qualified physicians and sexual wellness specialists in a completely confidential, non-judgmental atmosphere for both male and female intimate concerns.', 'Consult registered doctors in a confidential, non-judgmental setting about intimate and physical health concerns, for men and women.'],
  ['Medical diagnosis for intimate physical dysfunctions', 'Doctor assessment of intimate health concerns'],
  ['Psychosexual counseling & overcoming anxiety', 'Counselling for intimacy-related worries'],
  ['From emotional bonding to physical intimacy and dispute resolution, our accredited multidisciplinary experts provide private, empathetic solutions.', 'From communication and intimate health to dispute resolution, our team of doctors, counsellors and mediators offers private, empathetic support.'],
  ['Confidential clinical evaluation by licensed medical specialists in andrology, endocrinology, and sexual wellness.', 'Confidential evaluation by registered doctors in andrology and endocrinology, for intimate and hormonal health concerns.'],
  ['Confidential clinical care for sexual health, discomfort, physical intimacy & well-being.', 'Confidential care for intimate health, discomfort and well-being.'],
  ['Bring a question about physical intimacy, sexual well-being or clinical health to an experienced practitioner.', 'Bring a question about intimate or physical health to an experienced doctor or counsellor.'],
  ['A safe space for sexual intimacy concerns, infidelity recovery, and delicate relationship issues.', 'A safe space for intimacy concerns, rebuilding trust after infidelity, and delicate relationship issues.'],
  ['Relationship friction or sexual health difficulties rarely emerge in isolation', 'Relationship friction or intimate health difficulties rarely emerge in isolation'],
  ['For too long, issues of sexual inadequacy, marital dissatisfaction, and domestic friction', 'For too long, intimate health concerns, marital unhappiness and domestic friction'],
  ['Normalizing medical consultation for intimacy issues, erectile dysfunction, and relationship therapy.', 'Normalising doctor consultations for intimate health concerns, and counselling for relationships.'],
  ['relationship harmony, mental equilibrium, and sexual health are treated with scientific precision, emotional maturity, and complete confidentiality.', 'relationship harmony, mental well-being and intimate health are treated with scientific care, emotional maturity and strict confidentiality.'],
  ['general psychosexual consultations', 'general intimacy counselling'],
  ['intimate vitality consultations', 'intimate health consultations'],
  ['Pediatric & Adult Endocrinologist • Intimate Hormonal Health', 'Endocrinologist • Hormonal Health'],
  [', doctor consultation, sexual health, PSG', ', doctor consultation, intimate health, PSG'],
  ['marriage counsellor, sexologist, divorce mediator', 'marriage counsellor, divorce mediator'],
  ['marriage clinic Mumbai, sexologist contact, divorce mediation Mumbai', 'marriage clinic Mumbai, divorce mediation Mumbai'],

  // ---- Medical claims (NMC: no corrective/cure promises; registered, not "certified")
  ['Specialized physical wellness examinations, symptom evaluation, and corrective clinical care at the SPOUZY', 'Physical examinations, symptom evaluation and treatment planning by registered doctors at the SPOUZY'],
  ['The Breast & Genital Specialized Clinic provides discreet physical examinations and thorough diagnostic assessments for sensitive anatomical and physiological concerns.', `The ${CLINIC} provides discreet physical examinations and diagnostic assessments for sensitive physical health concerns.`],
  ['Personal well-being and intimate confidence are deeply tied to underlying hormonal balance and physiological health. Our specialists evaluate symptoms related to tissue health, hormonal variations, discomfort, and physical changes across different stages of life, developing tailored clinical corrective pathways.', 'Personal well-being is closely tied to hormonal balance and physical health. Our doctors assess symptoms such as discomfort, hormonal changes and physical changes across different stages of life, and suggest a treatment plan where needed.'],
  ['what an examination or corrective procedure involves', 'what an examination or treatment involves'],
  ['corrective clinical care', 'treatment planning'],
  ['Consultations and clinical assessments are strictly confidential and conducted by certified medical doctors.', 'Consultations and clinical assessments are strictly confidential and conducted by registered medical doctors.'],
  ['All intimacy and endocrine treatments are administered by board-certified physicians.', 'All intimate health and endocrine treatment is given by registered medical practitioners.'],
  ['hormonal & intimate health treatments by certified MDs, PoSH victim advocacy, and pre-marital alignment.', 'hormonal and intimate health consultations with registered doctors, PoSH support, and pre-marital guidance.'],
  ['Evidence-based couples psychotherapy,', 'Couples counselling,'],
  ['Dedicated clinics established for sexual health, couples therapy, and andrology research centers in Mumbai, Pune, and Delhi.', 'Clinics opened for couples counselling and women’s and men’s health consultations in Mumbai and Pune.'],
  ['• Certified Medical Doctors', '• Registered Medical Doctors'],
  ['Certified Medical Doctors', 'Registered Medical Doctors'],
  ['certified endocrinologists, marital therapists, intimacy counselors', 'registered endocrinologists, marriage counsellors, intimacy counsellors'],
  ['certified doctors', 'registered doctors'],

  // ---- "India's first / only", superlatives and numbers without proof (CCPA)
  ['Fully Confidential and all under one roof care by India’s first and only specialist lab of its kind since 2004.', 'Confidential counselling, doctor consultations and mediation, all under one roof since 2004.'],
  ['India’s leading', 'SPOUZY’s'],
  ['Leading couples therapy specialist helping couples break repetitive conflict cycles and re-establish deep mutual trust.', 'Couples counselling specialist helping couples break repeated conflict cycles and rebuild trust.'],
  ['Pioneer of non-adversarial marital dispute mediation in India with over two decades of successful confidential resolutions.', 'Family mediator focused on non-adversarial, confidential resolution of marital disputes.'],
  ['Pioneered corporate training on Prevention of Sexual Harassment and executive psychological wellness across leading Indian conglomerates.', 'Began corporate training on the Prevention of Sexual Harassment (PoSH) and executive wellness for Indian companies.'],
  ['Over 40 years of pioneering human-centric conflict resolution, bridging the intricate lines between enterprise strategy, law, and personal intimate well-being.', 'Four decades of experience in conflict resolution, across business, law and personal well-being.'],
  ['Leverage Problem Solver Group’s 40-year multi-disciplinary dispute resolution expertise for respectful, amicable settlements prioritizing dignity and emotional wellbeing.', 'Draw on Problem Solver Group’s multi-disciplinary dispute resolution experience since 2004 for respectful, amicable settlements that put dignity and emotional wellbeing first.'],
  ['PSG brings 40+ years of multi-sector wisdom to resolve gridlocks.', 'our founder brings four decades of multi-sector experience to help resolve deadlocks.'],
  ['Encrypted virtual telehealth allows access to world-class care from the comfort of home.', 'Encrypted online sessions let you access care from the comfort of home.'],
  ['Yes. Over 40% of our clients begin with individual sessions', 'Yes. Many of our clients begin with individual sessions'],
  ['Substantial reduction in emotional & financial trauma', 'A calmer process for the whole family'],
  ['Visit our accredited centers in major metropolitan hubs', 'Visit our centres in major cities'],
  ['Access accredited clinical specialists across', 'Access our doctors, counsellors and mediators across'],
  ['Consulting an accredited couples therapist, medical specialist, or mediator', 'Consulting a qualified couples counsellor, doctor or mediator'],
  ['Every practitioner is a licensed MD, certified psychologist, or accredited legal fellow.', 'Every practitioner is a registered doctor, a qualified counsellor or a trained mediator.'],
  ['Accredited Specialists', 'Qualified Specialists'],
  ['brings together licensed medical doctors, clinical psychologists, and dispute mediators under one roof', 'brings together registered doctors, counsellors and dispute mediators under one roof'],
  ['Multidisciplinary team of physicians, clinical psychologists & accredited mediators.', 'Team of doctors, counsellors & trained mediators.'],
  ['Verified directory of medical doctors, psychologists & dispute mediators across pan-India centers.', 'Directory of doctors, counsellors & mediators across our centres.'],
  ['Our team includes certified doctors, licensed counsellors and trained mediators.', 'Our team includes registered doctors, qualified counsellors and trained mediators.'],
  ['Every specialist in the SPOUZY network is a certified medical practitioner (MD/MBBS), licensed clinical psychologist, or accredited family dispute mediator vetted under Problem Solver Group’s stringent credentialing committee.', 'Our doctors are registered medical practitioners (MBBS/MD), and their registration numbers are shared at booking. Our counsellors hold recognised qualifications in psychology or counselling, and our mediators are trained in family mediation. Every professional is checked by Problem Solver Group before joining.'],
  ['Every specialist in the SPOUZY network is a certified medical practitioner (MD/MBBS), licensed clinical psychologist, or accredited family dispute mediator vetted under Problem Solver Group’s credentialing committee.', 'Our doctors are registered medical practitioners (MBBS/MD), and their registration numbers are shared at booking. Our counsellors hold recognised qualifications in psychology or counselling, and our mediators are trained in family mediation. Every professional is checked by Problem Solver Group before joining.'],
  ['• Partner Compatibility Analysis', '• Compatibility Assessment for Couples'],
  ['Partner Compatibility Analysis', 'Compatibility Assessment for Couples'],
  ['after years of matrimony', 'after years of marriage'],
  ['Dignified resolution of matrimonial discord', 'Dignified resolution of marital disputes'],
  ['Educating organizations on respectful gender dynamics and robust PoSH compliance to protect employees and eliminate harassment in the modern workplace.', 'Educating organisations on respectful conduct and PoSH compliance, to protect employees and prevent harassment at work.'],
  ['Best value', 'Most complete'],

  // ---- Guarantees and "100%" (CCPA: no false guarantees; confidentiality has legal limits)
  ['Every engagement starts with a written plan. If we don’t deliver the agreed solution, you get your money back, as per our', 'Every engagement starts with a written plan. If we can’t deliver the sessions agreed in it, you get your money back, as per our'],
  ['Solution Guaranteed', 'Written Care Plan'],
  ['100% Confidentiality Assured', 'Strict Confidentiality'],
  ['Your story stays strictly between you and your care team, protected by legal privilege and our', 'Your story stays between you and your care team, within the law, as set out in our'],
  ['• 100% Private Consultations', '• Private Consultations'],
  ['100% Private Consultations', 'Private Consultations'],
  ['100% Private', 'Private'],
  ['Reserve your slot instantly with 100% anonymity & medical confidentiality.', 'Reserve your slot online, with medical confidentiality.'],
  ['Real-time booking · 100% Doctor-Patient Privilege', 'Real-time booking · Doctor-Patient Confidentiality'],
  ['100% Doctor-Patient Privilege', 'Doctor-Patient Confidentiality'],
  ['Doctor-Patient Privilege: All communications sent through this form are covered under our medical & mediation confidentiality charter.', 'Confidentiality: Messages sent through this form are kept confidential, as set out in our Privacy Policy.'],
  ['Doctor-patient privilege: your details stay confidential under Problem Solver Group clinical discretion standards.', 'Doctor-patient confidentiality: your details stay confidential, as set out in our Privacy Policy.'],
  ['Doctor-Patient Privilege', 'Doctor-Patient Confidentiality'],
  ['Doctor-patient privilege', 'Doctor-patient confidentiality'],
  ['100% Encrypted & Confidential', 'Encrypted & Confidential'],
  ['100% Strict Discretion', 'Strict Discretion'],
  ['PSG Strict Discretion Guarantee:', 'Our Confidentiality Commitment:'],
  ['Our 5 Patient Guarantees', 'Our 5 Patient Commitments'],
  ['2. Absolute Privilege & Secrecy', '2. Strict Confidentiality'],
  ['We treat all information shared during therapy and mediation sessions with ironclad legal and medical privilege.', 'We keep everything shared in counselling and mediation sessions strictly confidential, within the law.'],
  ['with the highest clinical ethics, dignity, and absolute confidentiality.', 'with the highest clinical ethics, dignity and strict confidentiality.'],
  ['No medical or therapy records are ever disclosed to families, employers, or third parties.', 'No medical or counselling records are disclosed to families, employers or third parties without your consent, except where the law requires it.'],
  ['Yes, absolutely. All sessions adhere to strict clinical confidentiality and legal privilege under', 'Yes. All sessions are strictly confidential, within the law, under'],
  ['We do not share records with any third parties, and anonymous consultation options are readily available.', 'We do not share records with third parties without your consent. For counselling you may book under a first name or alias; doctor consultations need your real name, as medical rules require.'],
  ['under our Confidentiality Pledge and Privacy Policy. Records are never disclosed to third parties.', 'under our Privacy Policy. We do not share records with third parties without your consent.'],
  ['Instant confidential response • 24/7', 'Quick, confidential replies'],
  ['24/7 Crisis Helpline & WhatsApp Triage:', 'WhatsApp & Call Support:'],

  // ---- Legal services (Bar Council Rule 36: no advertising of advocates or legal advice)
  ['Confidential private chamber sessions with Adv. Neilesh Jethmal.', 'Confidential private sessions with our founder, Neilesh Jethmal.'],
  ['Adv. Neilesh Jethmal & Panel (Amicable Divorce Mediation)', 'Neilesh Jethmal & Mediation Panel (Amicable Divorce Mediation)'],
  ['Adv. Neilesh Jethmal', 'Neilesh Jethmal'],
  ['Senior Legal & Marital Mediator', 'Senior Family Mediator'],
  ['Mulund Mumbai Flagship • Private Chamber', 'Mulund Mumbai Flagship • Private Room'],
  ['Empathetic psychological and legal counsel for victims of workplace harassment, alongside PoSH Internal Committee (IC) advisory for corporate organizations.', 'Empathetic counselling and legal-awareness support for people facing workplace harassment, alongside PoSH Internal Committee (IC) advisory for organisations.'],
  ['Empathetic, confidential legal and psychological counsel for workplace harassment matters.', 'Empathetic, confidential counselling and legal-awareness support for workplace harassment matters.'],
  ['Confidential trauma counseling for victims', 'Confidential counselling for people affected'],
  ['PoSH Victim Advocacy', 'PoSH Complainant Support'],
  ['Integrating legal advisory, marital mediation, and intimate clinical health.', 'Bringing together mediation, counselling and clinical health.'],
  ['work hand-in-hand with clinical psychologists and veteran legal mediators', 'work hand-in-hand with counsellors and experienced mediators'],
  ['responses to relationships, intimacy, and legal affairs.', 'responses to relationships, intimacy and family disputes.'],
  ['amicable legal mediation', 'amicable mediation'],
  ['Avoid toxic courtroom wars through compassionate mediation', 'Avoid bitter court battles through compassionate mediation'],

  // ---- Titles: counsellor, not psychologist/therapist unless registered (RCI)
  ['Doctor & Therapist Consultations:', 'Doctor & Counsellor Consultations:'],
  ['Couples & Marital Therapy (De-escalation & Trust)', 'Couples & Marriage Counselling (De-escalation & Trust)'],
  ['Couples & Marital Therapy', 'Couples & Marriage Counselling'],
  ['Marriage & Couples Therapy', 'Marriage & Couples Counselling'],
  ['Recommended: Couples Communication & Conflict Resolution Therapy', 'Recommended: Couples Communication & Conflict Resolution Counselling'],
  ['Book Consultation Doctor • Couples Therapy • Mediation', 'Book Consultation Doctor • Couples Counselling • Mediation'],
  ['marriage counselling, relationship therapy, intimacy guidance', 'marriage counselling, relationship counselling, intimacy guidance'],
  ['marital counselling, intimacy therapy, and dignified dispute mediation', 'marital counselling, intimacy counselling, and dignified dispute mediation'],

  // ---- Misc (not dating/companionship)
  ['SPOUZY companion animation fallback', 'SPOUZY mascot animation fallback'],
  ['SPOUZY companion animation', 'SPOUZY mascot animation'],

  // ---- Client stories: counselling and mediation only, no outcome claims
  ['Real Transformations', 'Client Stories'],
  ['Words from Those Who Found Their Way Back', 'In Our Clients’ Words'],
  // the same heading when it is saved in two parts (headline + highlighted words)
  ['Words from Those Who Found', 'In Our'],
  ['Their Way Back', 'Clients’ Words'],
  ['Read how our confidential counselling and clinical guidance helped couples and individuals navigate their most critical moments.', 'Read what clients shared about their counselling and mediation sessions with SPOUZY.'],
  ['Client Testimonials', 'Client Stories'],
  ['Previous testimonial', 'Previous story'],
  ['Next testimonial', 'Next story'],
  ['Show testimonial', 'Show story'],
  ['Testimonial navigation', 'Story navigation'],
  ['Senior Clinical Psychologist • Couples & Marriage Therapy', 'Senior Clinical Psychologist • Couples & Marriage Counselling'],
  ['Instant confidential response &bull; 24/7', 'Quick, confidential replies'],
  ['Doctor &bull; Couples Therapy &bull; Mediation', 'Doctor &bull; Couples Counselling &bull; Mediation']
];

/** HTML-escaped form of a phrase (& -> &amp;) */
function htmlForm(s) { return String(s).replace(/&/g, '&amp;'); }

/** All [old, new] pairs, longest first, plain and HTML forms, plus renamed page and image paths */
function allPairs() {
  const out = [];
  const seen = new Set();
  const push = (a, b) => { if (a !== b && !seen.has(a)) { seen.add(a); out.push([a, b]); } };
  const sorted = [...PHRASES].sort((x, y) => y[0].length - x[0].length);
  for (const [a, b] of sorted) { push(a, b); push(htmlForm(a), htmlForm(b)); }
  for (const [a, b] of Object.entries(RENAMED_IMAGES)) push(a, b);
  for (const [a, b] of Object.entries(RENAMED_PAGES)) push(a, b);
  return out;
}

module.exports = { PHRASES, RENAMED_PAGES, RENAMED_IMAGES, RENAMED_BLOG_SLUGS, allPairs, htmlForm };
