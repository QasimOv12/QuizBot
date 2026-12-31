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
  adminTelegramIds: [1759497449],
  allowAdminInBrowser: false,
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
    id: 'ftiziatriya',
    name: 'Ftiziatriya',
    subtitle: 'Vərəm xəstəlikləri • İmtahana hazırlıq',
    icon: '🩻',
    color: '#0e9f8a',
    file: 'categories/ftiziatriya.js',
    dataVar: 'QUIZ_QUESTIONS_FTIZIATRIYA',
    available: true,
    ranges: [
      { label: 'Bölmə 1: Təşkilati tədbirlər (1 – 88)', start: 0, end: 87 },
      { label: 'Bölmə 2: Dispanser müşahidəsi (89 – 357)', start: 88, end: 356 },
      { label: 'Bölmə 3: Nəzəri əsaslar (358 – 446)', start: 357, end: 445 },
      { label: 'Bölmə 4: Uşaq və yeniyetmələr (447 – 516)', start: 446, end: 515 },
      { label: 'Bölmə 5: Yaşlılarda vərəm (517 – 612)', start: 516, end: 611 },
      { label: 'Bölmə 6: Müayinə üsulları (613 – 695)', start: 612, end: 694 },
      { label: 'Bölmə 7: Yanaşı xəstəliklər (696 – 766)', start: 695, end: 765 },
      { label: 'Bölmə 8: Ağciyərdən kənar vərəm (767 – 882)', start: 766, end: 881 },
      { label: 'Bölmə 9: Müalicə (883 – 964)', start: 882, end: 963 },
      { label: 'Bölmə 10: Əksepidemik tədbirlər (965 – 1018)', start: 964, end: 1017 },
      { label: 'Kliniki hallar (1019 – 1046)', start: 1018, end: 1045 },
      { label: 'Kliniki məsələlər (Məsələ 1 – 10)', start: 1046, end: 1095 },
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
