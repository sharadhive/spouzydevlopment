/**
 * Search settings for the public website: the main address, which pages go in sitemap.xml,
 * and which pages search engines should not list.
 * SEO_SITE_URL (optional, in backend/.env) overrides the main address.
 */
const SITE_URL = String(process.env.SEO_SITE_URL || 'https://spouzy.com').replace(/\/+$/, '');
const SITE_HOST = SITE_URL.replace(/^https?:\/\//, '').toLowerCase();

// Pages that are personal or only work for one person: never listed by search engines
const PRIVATE_PAGES = ['account', 'cart', 'invoice', 'register', 'create-account', 'under-construction', 'secure-chat', 'team-chat'];

// Sitemap: page -> priority (0.0-1.0) and how often it changes. Pages not listed get 0.5 / monthly.
const SITEMAP = {
  '': [1.0, 'weekly'],
  'marriage-counselling': [0.9, 'monthly'],
  'pre-marriage-counselling': [0.9, 'monthly'],
  'relationship-counselling': [0.8, 'monthly'],
  'divorce-mediation': [0.8, 'monthly'],
  'doctor-consultation': [0.8, 'monthly'],
  'intimate-health-care': [0.8, 'monthly'],
  'womens-mens-health-clinic': [0.7, 'monthly'],
  'posh-harassment-support': [0.8, 'monthly'],
  'marriage-counselling-mumbai': [0.9, 'monthly'],
  'marriage-counselling-thane': [0.8, 'monthly'],
  'marriage-counselling-pune': [0.8, 'monthly'],
  'online-marriage-counselling': [0.9, 'monthly'],
  'gujarati-marriage-counselling': [0.7, 'monthly'],
  'packages': [0.8, 'weekly'],
  'book-appointment': [0.7, 'monthly'],
  'webinars-and-training': [0.8, 'weekly'],
  'contact': [0.7, 'monthly'],
  'blog': [0.7, 'weekly'],
  'faq': [0.7, 'weekly'],
  'privacy-policy': [0.3, 'yearly'],
  'terms': [0.3, 'yearly'],
  'refund-policy': [0.3, 'yearly'],
  'delivery-policy': [0.3, 'yearly']
};

module.exports = { SITE_URL, SITE_HOST, PRIVATE_PAGES, SITEMAP };
