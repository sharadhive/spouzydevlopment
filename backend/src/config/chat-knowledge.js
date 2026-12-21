/**
 * Fixed knowledge for the website chat assistant.
 * Everything here is taken from the website pages (contact, service pages).
 * Prices, packages, FAQs, phone, WhatsApp and email are NOT here: they are read live from the
 * database so the admin panel stays the single place to change them.
 */

// Clinic addresses and hours exactly as listed on contact
const CLINICS = [
  { key: 'mumbai', city: 'Mumbai', name: 'Flagship Clinic, Mulund', address: '228-A Shanti Ind Estate, S N Road, Mulund West, Mumbai - 400080', hours: 'Mon–Sat 9:00 AM – 8:00 PM, Sunday by prior appointment', words: ['mumbai', 'mulund', 'thane', 'bombay'] },
  { key: 'pune', city: 'Pune', name: 'SPOUZY Wellness Lounge', address: 'Koregaon Park North Main Rd, Pune - 411001', hours: 'Mon–Fri 10:00 AM – 7:00 PM, Saturday 10:00 AM – 4:00 PM', words: ['pune', 'koregaon'] },
];

// Service slug → words people use for it (English + common Hinglish) and its website page
const SERVICE_TOPICS = {
  'premarital': {
    words: ['pre marriage counselling', 'pre marriage counseling', 'pre marriage guidance', 'premarital counselling', 'pre marriage', 'premarriage', 'pre marital', 'premarital', 'before marriage', 'before wedding', 'shaadi se pehle', 'shadi se pehle', 'engaged', 'engagement', 'fiance', 'fiancee', 'would be', 'getting married', 'pre wedding'],
    page: 'pre-marriage-counselling', pageLabel: 'Pre-Marriage guidance'
  },
  'couples-therapy': {
    words: ['post marriage', 'postmarriage', 'post marital', 'after marriage', 'shaadi ke baad', 'shadi ke baad', 'marriage counselling', 'marriage counseling', 'couple', 'couples', 'marital', 'husband', 'wife', 'spouse', 'married', 'marriage problem', 'relationship problem', 'fights', 'fighting', 'trust issue', 'affair', 'cheating', 'communication'],
    page: 'marriage-counselling', pageLabel: 'Post-Marriage counselling'
  },
  'intimacy-clinic': {
    words: ['intimacy', 'intimate', 'sexual', 'sex', 'erectile', 'premature', 'libido', 'performance', 'doctor consultation', 'breast', 'genital', 'aesthetic', 'aesthetics', 'physical intimacy', 'sexologist'],
    page: 'intimate-health-care', pageLabel: 'Intimate health care'
  },
  'mediation': {
    words: ['divorce', 'mediation', 'mediator', 'separation', 'separate', 'custody', 'alimony', 'settlement', 'talaq', 'dispute'],
    page: 'divorce-mediation', pageLabel: 'Divorce mediation'
  },
  'general': {
    words: ['general guidance', 'individual session', 'alone', 'personal guidance', 'stress', 'guidance'],
    page: 'relationship-counselling', pageLabel: 'Relationship guidance'
  }
};

// Key pages the assistant can link to
const PAGES = {
  booking: { url: 'book-appointment', label: 'Book an appointment' },
  freeBooking: { url: 'book-appointment?type=free', label: 'Book a free consultation' },
  packages: { url: 'packages', label: 'See all packages' },
  cart: { url: 'cart', label: 'Open your cart' },
  account: { url: 'account', label: 'My Account' },
  appointments: { url: 'account#appointments', label: 'My appointments' },
  orders: { url: 'account#orders', label: 'My orders' },
  contact: { url: 'contact', label: 'Contact & clinics' },
  faq: { url: 'faq', label: 'FAQs' },
  team: { url: 'team', label: 'Meet the team' },
  about: { url: 'about-us', label: 'About SPOUZY' },
  careers: { url: 'careers', label: 'Careers' },
  joinDoctor: { url: 'join-doctor', label: 'Join as a doctor' },
  joinCounsellor: { url: 'join-counsellor', label: 'Join as a counsellor' },
  refund: { url: 'refund-policy', label: 'Refund & cancellation policy' },
  payment: { url: 'refund-policy#payments', label: 'Payments & refunds' },
  privacy: { url: 'privacy-policy', label: 'Privacy policy' },
  confidentiality: { url: 'privacy-policy#confidentiality', label: 'Our confidentiality promise' },
  tele: { url: 'terms#online-consultations', label: 'Online consultation terms' },
  terms: { url: 'terms', label: 'Terms of use' },
  blog: { url: 'blog', label: 'Blog' }
};

// Spelling mistakes people often make → the word we understand
const TYPOS = {
  marrage: 'marriage', marraige: 'marriage', mariage: 'marriage', marrige: 'marriage', marriege: 'marriage', mrriage: 'marriage',
  shadi: 'shaadi', shaadi: 'shaadi',
  councelling: 'counselling', counciling: 'counselling', counceling: 'counselling', counseling: 'counselling', cousnelling: 'counselling',
  councellor: 'counsellor', counselor: 'counsellor', councelor: 'counsellor',
  consultaion: 'consultation', consulation: 'consultation', consultion: 'consultation', consultaton: 'consultation',
  appoinment: 'appointment', appointmnet: 'appointment', apointment: 'appointment', appointmet: 'appointment', appoitment: 'appointment',
  pakage: 'package', packege: 'package', pacakge: 'package', packge: 'package', pakages: 'packages', packeges: 'packages',
  prise: 'price', pirce: 'price', pric: 'price', prize: 'price', cost: 'cost',
  adress: 'address', addres: 'address', loaction: 'location', locaton: 'location',
  numbr: 'number', nmber: 'number', mobil: 'mobile',
  emial: 'email', mail: 'mail', gmail: 'email',
  timimg: 'timing', timeing: 'timing', timmings: 'timings',
  refnd: 'refund', cancle: 'cancel', cancell: 'cancel',
  docter: 'doctor', doctr: 'doctor', dr: 'doctor',
  divorse: 'divorce', devorce: 'divorce', divorce: 'divorce'
};

// Crisis words → safety message (always answered first)
const CRISIS_WORDS = ['suicide', 'kill myself', 'end my life', 'want to die', 'self harm', 'hurt myself', 'cutting myself', 'marna chahta', 'marna chahti', 'jeena nahi', 'abuse', 'beating me', 'hits me', 'domestic violence', 'violence at home', 'rape', 'assault', 'emergency'];

module.exports = { CLINICS, SERVICE_TOPICS, PAGES, TYPOS, CRISIS_WORDS };
