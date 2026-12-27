/*
 * Category Registry & Admin Configuration
 *
 * Add new categories (Cardiology, Pediatrics, etc.) here OR using the in-app Admin Panel
 * (and then download the updated `categories.js` + `<id>.js` files to upload to GitHub Pages).
 *
 * ADMIN ACCESS (UI visibility only — static apps have no backend auth):
 * - Leave `adminTelegramIds` empty `[]` to allow opening Admin via the ⚙️ icon in browser or Telegram.
 * - Or add numeric Telegram user IDs, e.g. [123456789], so only those accounts see the ⚙️ button in Telegram.
 *   (Find your Telegram ID via @userinfobot)
 */
window.QUIZ_CONFIG = {
  adminTelegramIds: [],
  allowAdminInBrowser: true,
};

window.QUIZ_CATEGORIES = [
  {
    id: 'pulmonology',
    name: 'Pulmonologiya',
    subtitle: 'Terapiya • İmtahana hazırlıq',
    icon: '🫁',
    color: '#2481cc',
    file: 'questions.js',
    dataVar: 'QUIZ_QUESTIONS',
    available: true,
    ranges: [
      { label: 'Suallar 1 – 100', start: 0, end: 99 },
      { label: 'Suallar 101 – 210', start: 100, end: 209 },
      { label: 'Suallar 211 – 319', start: 210, end: 319 },
      { label: 'Suallar 320 – 422', start: 320, end: 422 },
    ],
  },
  {
    id: 'cardiology',
    name: 'Kardiologiya',
    subtitle: 'Tezliklə əlavə olunacaq',
    icon: '❤️',
    color: '#df3f40',
    file: 'categories/cardiology.js',
    dataVar: 'QUIZ_QUESTIONS_CARDIOLOGY',
    available: false,
  },
  {
    id: 'pediatrics',
    name: 'Pediatriya',
    subtitle: 'Tezliklə əlavə olunacaq',
    icon: '👶',
    color: '#1ea861',
    file: 'categories/pediatrics.js',
    dataVar: 'QUIZ_QUESTIONS_PEDIATRICS',
    available: false,
  },
];
