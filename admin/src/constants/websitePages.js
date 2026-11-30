/**
 * Website pages the admin can link to, with the names staff see.
 * The file name is what gets saved (the website needs it); staff only see the label.
 */
export const WEBSITE_PAGES = [
  { group: 'Main pages', items: [
    { file: 'index.htm', label: 'Homepage' },
    { file: 'packages.htm', label: 'Care Packages' },
    { file: 'book-appoinment.htm', label: 'Book an Appointment' },
    { file: 'book-appoinment.htm?type=free', label: 'Book a Free Consultation' },
    { file: 'appointment.htm', label: 'Doctor Consultation' },
    { file: 'contactus.htm', label: 'Contact Us' },
    { file: 'faq.htm', label: 'FAQ page' },
    { file: 'blog.htm', label: 'Blog' },
    { file: 'about-us.htm', label: 'About Us' },
    { file: 'team.htm', label: 'Team' }
  ] },
  { group: 'What We Do', items: [
    { file: 'pre-marriage.htm', label: 'Pre-Marriage Guidance' },
    { file: 'post-marriage.htm', label: 'Post-Marriage Counselling' },
    { file: 'relationships.htm', label: 'Relationship Guidance' },
    { file: 'intimate-health.htm', label: 'Intimate Health Care' },
    { file: 'intimate-aesthetics-treatment.htm', label: 'Intimate Aesthetics Treatment' },
    { file: 'divorce-mediation.htm', label: 'Divorce Mediation' },
    { file: 'harassment-support.htm', label: 'Prevent Sexual Violence' },
    { file: 'counselling.htm', label: 'Counselling' },
    { file: 'coaching.htm', label: 'Coaching' },
    { file: 'treatment.htm', label: 'Treatment' },
    { file: 'training.htm', label: 'Training' },
    { file: 'webinar-ebook.htm', label: 'Webinar & E-book' },
    { file: 'gen-z-kama-sutra.htm', label: 'Gen Z Kama Sutra' },
    { file: 'corporate-kamasutra.htm', label: 'Corporate Kamasutra' },
    { file: 'students.htm', label: 'For Students' },
    { file: 'military-families.htm', label: 'For Ex-Servicemen Families' }
  ] },
  { group: 'Account & careers', items: [
    { file: 'register.htm', label: 'Login' },
    { file: 'create-account.htm', label: 'Create Account' },
    { file: 'account.htm', label: 'My Account' },
    { file: 'careers.htm', label: 'Careers' },
    { file: 'join-doctor.htm', label: 'Join as a Doctor' },
    { file: 'join-counsellor.htm', label: 'Join as a Counsellor' }
  ] },
  { group: 'Policies', items: [
    { file: 'privacy-policy.htm', label: 'Privacy Policy' },
    { file: 'terms.htm', label: 'Terms of Use' },
    { file: 'refund-policy.htm', label: 'Refund & Cancellation Policy' },
    { file: 'delivery-policy.htm', label: 'Delivery Policy' }
  ] }
];

const ALL = WEBSITE_PAGES.flatMap(g => g.items);

/** Normalise a saved link so "/pre-marriage.htm", "pre-marriage.htm" and "pre-marriage" match. */
function norm(url) {
  return String(url || '').trim().replace(/^https?:\/\/(www\.)?spouzy\.com/i, '').replace(/^\/+/, '').replace(/#.*$/, '').toLowerCase();
}

/** The exact page entry for a saved link, or null for an outside / unusual link. */
export function findWebsitePage(url) {
  const n = norm(url);
  if (!n) return null;
  return ALL.find(p => p.file.toLowerCase() === n) ||
    ALL.find(p => !p.file.includes('?') && (p.file.toLowerCase() === n.split('?')[0] || p.file.replace(/\.htm$/, '') === n.split('?')[0])) || null;
}

/** A friendly name for any saved link: "Pre-Marriage Guidance page", or the link itself if it is not a website page. */
export function linkLabel(url) {
  if (!url) return '';
  const p = findWebsitePage(url);
  return p ? p.label : url;
}
