/**
 * Policy pages that were removed and merged into the 5 main policies
 * (Privacy, Terms, Refund & Cancellation, Delivery, Contact & Grievance).
 * Used by app.js (301 redirects) and migration 15 (links already saved in the admin).
 */
const MOVED_PAGES = {
  'confidentiality.htm': 'privacy-policy.htm#confidentiality',
  'cookie-policy.htm': 'privacy-policy.htm#cookies',
  'teleconsultation-policy.htm': 'terms.htm#online-consultations',
  'informed-consent.htm': 'terms.htm#consent',
  'disclaimer.htm': 'terms.htm#medical-disclaimer',
  'payment-policy.htm': 'refund-policy.htm#payments',
  'solution-guarantee.htm': 'refund-policy.htm',
  'grievance-redressal.htm': 'contactus.htm#grievance',
  'testimonials-policy.htm': 'index.htm'
};

module.exports = { MOVED_PAGES };
