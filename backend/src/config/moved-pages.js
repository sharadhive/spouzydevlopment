/**
 * Website addresses that changed: old address -> new address (301 redirect, see app.js).
 * - policy pages merged into the 5 main policies (Privacy, Terms, Refund & Cancellation, Delivery, Contact & Grievance)
 * - pages renamed so their names follow ad-platform and payment-gateway rules
 * - pages renamed to keyword addresses for search (SEO), Dec 2026
 * Every other "page.htm" address goes to "/page" (no .htm) automatically.
 * Used by app.js (redirects) and migrations 15 and 17 (links already saved in the admin).
 */
const MOVED_PAGES = {
  'confidentiality.htm': 'privacy-policy#confidentiality',
  'cookie-policy.htm': 'privacy-policy#cookies',
  'teleconsultation-policy.htm': 'terms#online-consultations',
  'informed-consent.htm': 'terms#consent',
  'disclaimer.htm': 'terms#medical-disclaimer',
  'payment-policy.htm': 'refund-policy#payments',
  'solution-guarantee.htm': 'refund-policy',
  'grievance-redressal.htm': 'contact#grievance',
  'testimonials-policy.htm': '/',
  // pages renamed for ad-platform and payment-gateway wording rules (30 Nov 2026)
  'gen-z-kama-sutra.htm': 'gen-z-relationship-guide',
  'corporate-kamasutra.htm': 'working-couples-guide',
  'intimate-aesthetics-treatment.htm': 'womens-mens-health-clinic',
  // keyword addresses for search
  'post-marriage.htm': 'marriage-counselling',
  'pre-marriage.htm': 'pre-marriage-counselling',
  'relationships.htm': 'relationship-counselling',
  'intimate-health.htm': 'intimate-health-care',
  'appointment.htm': 'doctor-consultation',
  'book-appoinment.htm': 'book-appointment',
  'harassment-support.htm': 'posh-harassment-support',
  'contactus.htm': 'contact',
  'webinar-ebook.htm': 'webinars-and-ebooks',
  'index.html': '/'
};

module.exports = { MOVED_PAGES };
