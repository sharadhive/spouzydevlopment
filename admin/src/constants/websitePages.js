/**
 * Website pages the admin can link to, with the names staff see.
 * The file name is what gets saved (the website needs it); staff only see the label.
 */
export const WEBSITE_PAGES = [
  { group: 'Main pages', items: [
    { file: '/', label: 'Homepage' },
    { file: 'packages', label: 'Care Packages' },
    { file: 'book-appointment', label: 'Book an Appointment' },
    { file: 'book-appointment?type=free', label: 'Book a Free Consultation' },
    { file: 'doctor-consultation', label: 'Doctor Consultation' },
    { file: 'contact', label: 'Contact Us' },
    { file: 'faq', label: 'FAQ page' },
    { file: 'blog', label: 'Blog' },
    { file: 'about-us', label: 'About Us' },
    { file: 'team', label: 'Team' }
  ] },
  { group: 'What We Do', items: [
    { file: 'pre-marriage-counselling', label: 'Pre-Marriage Counselling' },
    { file: 'marriage-counselling', label: 'Marriage Counselling (Post-Marriage)' },
    { file: 'relationship-counselling', label: 'Relationship Counselling' },
    { file: 'intimate-health-care', label: 'Intimate Health Care' },
    { file: 'womens-mens-health-clinic', label: 'Women’s & Men’s Health Clinic' },
    { file: 'divorce-mediation', label: 'Divorce Mediation' },
    { file: 'posh-harassment-support', label: 'Harassment Support (PoSH)' },
    { file: 'webinars-and-training', label: 'Webinars & Trainings' },
    { file: 'counselling', label: 'Counselling' },
    { file: 'coaching', label: 'Coaching' },
    { file: 'treatment', label: 'Treatment' },
    { file: 'training', label: 'Training' },
    { file: 'webinars-and-ebooks', label: 'Webinars & E-books' },
    { file: 'gen-z-relationship-guide', label: 'Gen Z Relationship Guide' },
    { file: 'working-couples-guide', label: 'Working Couples Guide' },
    { file: 'students', label: 'For Students' },
    { file: 'military-families', label: 'For Ex-Servicemen Families' }
  ] },
  { group: 'Clinics & online', items: [
    { file: 'marriage-counselling-mumbai', label: 'Marriage Counselling in Mumbai (Mulund)' },
    { file: 'marriage-counselling-thane', label: 'Marriage Counselling near Thane' },
    { file: 'marriage-counselling-pune', label: 'Marriage Counselling in Pune' },
    { file: 'online-marriage-counselling', label: 'Online Marriage Counselling' },
    { file: 'gujarati-marriage-counselling', label: 'Marriage Counselling in Gujarati' }
  ] },
  { group: 'Account & careers', items: [
    { file: 'register', label: 'Login' },
    { file: 'create-account', label: 'Create Account' },
    { file: 'account', label: 'My Account' },
    { file: 'careers', label: 'Careers' },
    { file: 'join-doctor', label: 'Join as a Doctor' },
    { file: 'join-counsellor', label: 'Join as a Counsellor' }
  ] },
  { group: 'Policies', items: [
    { file: 'privacy-policy', label: 'Privacy Policy' },
    { file: 'terms', label: 'Terms of Use' },
    { file: 'refund-policy', label: 'Refund & Cancellation Policy' },
    { file: 'delivery-policy', label: 'Delivery Policy' }
  ] }
];

const ALL = WEBSITE_PAGES.flatMap(g => g.items);

/** Normalise a saved link so "/marriage-counselling", "marriage-counselling.htm" and "marriage-counselling" match ("/" is the homepage). */
function norm(url) {
  return String(url || '').trim().replace(/^https?:\/\/(www\.)?spouzy\.com/i, '').replace(/^\/+/, '').replace(/#.*$/, '').toLowerCase();
}

/** The exact page entry for a saved link, or null for an outside / unusual link. */
export function findWebsitePage(url) {
  const raw = String(url || '').trim();
  if (raw && /^\/?(index\.html?)?$/i.test(raw)) return ALL.find(p => p.file === '/') || null;
  const n = norm(url);
  if (!n) return null;
  return ALL.find(p => p.file.toLowerCase() === n) ||
    ALL.find(p => !p.file.includes('?') && (p.file.toLowerCase() === n.split('?')[0] || p.file === n.split('?')[0].replace(/\.html?$/, ''))) || null;
}

/** A friendly name for any saved link: "Pre-Marriage Guidance page", or the link itself if it is not a website page. */
export function linkLabel(url) {
  if (!url) return '';
  const p = findWebsitePage(url);
  return p ? p.label : url;
}
