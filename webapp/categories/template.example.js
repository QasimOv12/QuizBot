/*
 * NÜMUNƏ ŞABLON (Example template for adding a new category, e.g. cardiology.js)
 *
 * 1. Bu faylın surətini çıxarıb məsələn `cardiology.js` adı ilə saxlayın.
 * 2. Dəyişən adını dəyişin (məs. QUIZ_QUESTIONS_CARDIOLOGY).
 * 3. `webapp/categories.js` faylında `available: true` edin.
 *
 * Qeyd:
 * - Tək düzgün cavab:     "correct": ["B"]
 * - Çox düzgün cavab:     "correct": ["A", "E"]
 * - Xüsusi (A-E kənarı):  "correct": [], "special": "İzahlı qısa cavab"
 * - İzah yoxdursa:        "note": null
 */
window.QUIZ_QUESTIONS_CARDIOLOGY = [
  {
    id: '1',
    num: 1,
    q: 'Nümunə sual: Arterial hipertenziya nədir?',
    options: {
      A: 'Variant A',
      B: 'Variant B',
      C: 'Variant C',
      D: 'Variant D',
      E: 'Variant E',
    },
    correct: ['A'],
    note: 'İstəyə bağlı qısa izah buraya yazılır.',
    special: null,
  },
];
