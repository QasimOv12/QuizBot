(function () {
  'use strict';

  const STORAGE_KEY_V2 = 'medical_quiz_state_v2';
  const LEGACY_KEY_V1 = 'pulmonology_quiz_state_v1';
  const MAX_HISTORY_ITEMS = 800;
  const MAX_SESSIONS = 150;
  const LETTERS = ['A', 'B', 'C', 'D', 'E'];

  const tg = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  if (tg) {
    try {
      tg.ready();
      tg.expand();
    } catch (_) {}
  }

  const CONFIG = window.QUIZ_CONFIG || { adminTelegramIds: [], allowAdminInBrowser: true };
  const BASE_CATEGORIES = Array.isArray(window.QUIZ_CATEGORIES) ? window.QUIZ_CATEGORIES : [];
  let CATEGORIES = [];
  let CAT_MAP = new Map();
  const LOADED_QUESTIONS = new Map(); // catId -> array of questions (base or overridden)
  const LOADED_QMAPS = new Map(); // catId -> Map(qid -> question)
  const LOADING_PROMISES = new Map(); // catId -> Promise

  function isAdminUser() {
    const ids = Array.isArray(CONFIG.adminTelegramIds) ? CONFIG.adminTelegramIds.map(Number) : [];
    const tgUserId = tg && tg.initDataUnsafe && tg.initDataUnsafe.user ? Number(tg.initDataUnsafe.user.id) : null;
    if (tgUserId && ids.length > 0) {
      return ids.includes(tgUserId);
    }
    if (tgUserId && ids.length === 0) {
      return true;
    }
    return Boolean(CONFIG.allowAdminInBrowser);
  }

  function rebuildCategories() {
    const overrides = Array.isArray(state.customCategories) ? state.customCategories : null;
    const source = overrides ? overrides : BASE_CATEGORIES;
    CATEGORIES = source.map((c) => Object.assign({}, c));
    CAT_MAP = new Map(CATEGORIES.map((c) => [c.id, c]));
    if (CATEGORIES.length > 0 && (!CAT_MAP.has(state.activeCategoryId) || !CAT_MAP.get(state.activeCategoryId).available)) {
      const firstAvail = CATEGORIES.find((c) => c.available) || CATEGORIES[0];
      state.activeCategoryId = firstAvail.id;
    }
  }

  function defaultCatState() {
    return {
      qStats: {},
      bookmarks: [],
      lastSeqIndex: 0,
      streak: 0,
      bestStreak: 0,
      totalAnswered: 0,
      totalCorrect: 0,
    };
  }

  function defaultState() {
    const firstAvail = BASE_CATEGORIES.find((c) => c.available);
    return {
      activeCategoryId: firstAvail ? firstAvail.id : (BASE_CATEGORIES[0] ? BASE_CATEGORIES[0].id : 'pulmonology'),
      categories: {},
      customCategories: null, // array override when edited in Admin Panel
      customQuestions: {}, // catId -> array override when edited in Admin Panel
      history: [],
      sessions: [],
      shuffleOptions: true,
      shuffleDefaultV3: true,
    };
  }

  function migrateV1ToV2(v1) {
    const base = defaultState();
    const pulmo = Object.assign(defaultCatState(), {
      qStats: v1.qStats || {},
      bookmarks: Array.isArray(v1.bookmarks) ? v1.bookmarks : [],
      lastSeqIndex: v1.lastSeqIndex || 0,
      streak: v1.streak || 0,
      bestStreak: v1.bestStreak || 0,
      totalAnswered: v1.totalAnswered || 0,
      totalCorrect: v1.totalCorrect || 0,
    });
    base.categories.pulmonology = pulmo;
    base.shuffleOptions = Boolean(v1.shuffleOptions);
    base.history = Array.isArray(v1.history)
      ? v1.history.map((h) => Object.assign({ categoryId: 'pulmonology' }, h))
      : [];
    base.sessions = Array.isArray(v1.sessions)
      ? v1.sessions.map((s) => Object.assign({ categoryId: 'pulmonology' }, s))
      : [];
    return base;
  }

  function loadState() {
    try {
      const rawV2 = localStorage.getItem(STORAGE_KEY_V2);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        const merged = Object.assign(defaultState(), parsed, {
          categories: parsed.categories && typeof parsed.categories === 'object' ? parsed.categories : {},
          history: Array.isArray(parsed.history) ? parsed.history : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        });
        if (!parsed.shuffleDefaultV3) {
          merged.shuffleOptions = true;
          merged.shuffleDefaultV3 = true;
        }
        return merged;
      }
      const rawV1 = localStorage.getItem(LEGACY_KEY_V1);
      if (rawV1) {
        const migrated = migrateV1ToV2(JSON.parse(rawV1));
        localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(migrated));
        return migrated;
      }
    } catch (_) {}
    return defaultState();
  }

  let state = loadState();
  rebuildCategories();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(state));
    } catch (_) {}
  }

  function getCatState(catId) {
    if (!state.categories[catId]) {
      state.categories[catId] = defaultCatState();
    }
    return state.categories[catId];
  }

  function getActiveCat() {
    return CAT_MAP.get(state.activeCategoryId) || CATEGORIES.find((c) => c.available) || CATEGORIES[0];
  }

  function getCatQuestions(catId) {
    return LOADED_QUESTIONS.get(catId) || [];
  }

  function getCatQMap(catId) {
    return LOADED_QMAPS.get(catId) || new Map();
  }

  function setCatQuestions(catId, arr) {
    LOADED_QUESTIONS.set(catId, arr);
    LOADED_QMAPS.set(catId, new Map(arr.map((q) => [q.id, q])));
  }

  // Dynamic script loader (works on both HTTPS GitHub Pages and local file://)
  function loadCategoryData(catId) {
    if (state.customQuestions && Array.isArray(state.customQuestions[catId])) {
      setCatQuestions(catId, state.customQuestions[catId]);
      return Promise.resolve(state.customQuestions[catId]);
    }
    if (LOADED_QUESTIONS.has(catId)) return Promise.resolve(LOADED_QUESTIONS.get(catId));
    if (LOADING_PROMISES.has(catId)) return LOADING_PROMISES.get(catId);

    const cat = CAT_MAP.get(catId);
    if (!cat || !cat.available) return Promise.resolve([]);

    // Already present globally?
    if (cat.dataVar && Array.isArray(window[cat.dataVar])) {
      setCatQuestions(catId, window[cat.dataVar]);
      return Promise.resolve(window[cat.dataVar]);
    }

    const p = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = cat.file;
      script.async = true;
      script.onload = () => {
        const arr = cat.dataVar && Array.isArray(window[cat.dataVar]) ? window[cat.dataVar] : [];
        setCatQuestions(catId, arr);
        LOADING_PROMISES.delete(catId);
        resolve(arr);
      };
      script.onerror = () => {
        LOADING_PROMISES.delete(catId);
        reject(new Error(`Fayl yüklənmədi: ${cat.file}`));
      };
      document.head.appendChild(script);
    });
    LOADING_PROMISES.set(catId, p);
    return p;
  }

  function getRangesForCategory(cat, questions) {
    if (Array.isArray(cat.ranges) && cat.ranges.length > 0) {
      return cat.ranges.filter((r) => r.start < questions.length).map((r) => ({
        label: r.label,
        start: r.start,
        end: Math.min(r.end, questions.length - 1),
      }));
    }
    const auto = [];
    const step = 100;
    if (questions.length <= step) {
      if (questions.length > 0) {
        auto.push({ label: `Bütün suallar (1 – ${questions.length})`, start: 0, end: questions.length - 1 });
      }
      return auto;
    }
    for (let s = 0; s < questions.length; s += step) {
      const e = Math.min(s + step - 1, questions.length - 1);
      auto.push({ label: `Suallar ${s + 1} – ${e + 1}`, start: s, end: e });
    }
    return auto;
  }

  // Runtime state
  let currentTab = 'home';
  let activeView = 'home';
  let answerFilter = 'all';
  let statsScope = 'active';
  let historyScope = 'all';
  let session = null;
  let timerHandle = null;

  const $ = (id) => document.getElementById(id);

  function haptic(type) {
    if (!tg || !tg.HapticFeedback) return;
    try {
      if (type === 'ok') tg.HapticFeedback.notificationOccurred('success');
      else if (type === 'bad') tg.HapticFeedback.notificationOccurred('error');
      else tg.HapticFeedback.impactOccurred('light');
    } catch (_) {}
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2200);
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleString('az-AZ', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch (_) {
      return new Date(ts).toLocaleString();
    }
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function uniqueIds(ids) {
    const seen = new Set();
    const out = [];
    (ids || []).forEach((id) => {
      const key = String(id);
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    });
    return out;
  }

  function normalizeQuestionStem(text) {
    return String(text || '').toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:!?()\[\]"'«»„“]/g, '').trim();
  }

  // Pick N unique questions (never repeat the same ID or identical stem inside one exam)
  function pickUniqueExamIds(qs, count) {
    const pool = shuffle(qs || []);
    const seenIds = new Set();
    const seenStems = new Set();
    const out = [];
    for (let i = 0; i < pool.length && out.length < count; i++) {
      const item = pool[i];
      if (!item || seenIds.has(item.id)) continue;
      const stem = normalizeQuestionStem(item.q);
      if (stem && seenStems.has(stem)) continue;
      seenIds.add(item.id);
      if (stem) seenStems.add(stem);
      out.push(item.id);
    }
    return out;
  }

  // Keep options unshuffled ONLY when an option explicitly references letters (e.g. "C və D cavabları düzgündür")
  function shouldShuffleQuestion(q) {
    if (!state.shuffleOptions || !q || q.noShuffle) return false;
    const opts = q.options || {};
    const vals = Object.values(opts).map((v) => String(v || ''));
    const refRe = /(\b[A-E]\s*(və|və ya|,|\/|-)\s*[A-E]\b|\b[A-E]\s+(bəndi|variantı|cavabı)|\b[A-E]-(də|da|yə|ya|nin|nın)\b)/;
    for (let i = 0; i < vals.length; i++) {
      if (refRe.test(vals[i])) return false;
    }
    return true;
  }

  function getAvailableLetters(q) {
    const opts = (q && q.options) || {};
    return LETTERS.filter((l) => opts[l] !== undefined && opts[l] !== null && String(opts[l]).trim() !== '');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getMistakeIds(catId) {
    const cs = getCatState(catId);
    return getCatQuestions(catId)
      .filter((q) => {
        const s = cs.qStats[q.id];
        return s && s.wrong > 0 && s.lastOk === false;
      })
      .map((q) => q.id);
  }

  function switchView(name) {
    activeView = name;
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    $(`view-${name}`).classList.add('active');

    const inSubView = name === 'quiz' || name === 'summary' || name === 'admin';
    $('btn-back').classList.toggle('hidden', !inSubView);
    $('btn-bookmark').classList.toggle('hidden', name !== 'quiz');
    $('btn-admin').classList.toggle('hidden', inSubView || !isAdminUser());
    $('tabbar').classList.toggle('hidden', inSubView);

    if (tg && tg.BackButton) {
      try {
        if (inSubView) tg.BackButton.show();
        else tg.BackButton.hide();
      } catch (_) {}
    }

    const cat = getActiveCat();
    if (name === 'categories') {
      $('topbar-title').textContent = 'Kateqoriyalar';
      $('topbar-sub').textContent = 'İmtahan fənnini seçin';
      renderCategories();
    } else if (name === 'home') {
      const qs = getCatQuestions(cat.id);
      $('topbar-title').textContent = cat.name;
      $('topbar-sub').textContent = `${qs.length} sual • ${cat.subtitle || 'İmtahana hazırlıq'}`;
      renderHome();
    } else if (name === 'stats') {
      $('topbar-title').textContent = 'Statistika';
      $('topbar-sub').textContent = statsScope === 'all' ? 'Bütün kateqoriyalar üzrə' : `${cat.icon} ${cat.name}`;
      renderStats();
    } else if (name === 'history') {
      $('topbar-title').textContent = 'Tarixçə';
      const filteredSessions = state.sessions.filter((s) => historyScope === 'all' || s.categoryId === cat.id);
      const filteredHistory = state.history.filter((h) => historyScope === 'all' || h.categoryId === cat.id);
      $('topbar-sub').textContent = `${filteredSessions.length} sessiya • ${filteredHistory.length} cavab`;
      renderHistory();
    } else if (name === 'summary') {
      $('topbar-title').textContent = 'Nəticə';
      $('topbar-sub').textContent = session ? session.label : '';
    } else if (name === 'admin') {
      $('topbar-title').textContent = 'Admin Panel';
      $('topbar-sub').textContent = 'Kateqoriya və sual idarəsi';
      renderAdmin();
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function goTab(tab) {
    stopTimer();
    currentTab = tab;
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    switchView(tab);
  }

  async function selectCategory(catId) {
    const cat = CAT_MAP.get(catId);
    if (!cat || !cat.available) {
      showToast('Bu kateqoriya tezliklə əlavə olunacaq');
      return;
    }
    try {
      await loadCategoryData(catId);
      state.activeCategoryId = catId;
      saveState();
      $('home-search').value = '';
      $('search-results').classList.add('hidden');
      haptic('tap');
      goTab('home');
    } catch (err) {
      showToast(err.message || 'Kateqoriya yüklənmədi');
    }
  }

  // ---------- CATEGORIES VIEW ----------
  function renderCategories() {
    let totalAnswered = 0;
    let totalCorrect = 0;
    CATEGORIES.forEach((c) => {
      const cs = state.categories[c.id];
      if (cs) {
        totalAnswered += cs.totalAnswered || 0;
        totalCorrect += cs.totalCorrect || 0;
      }
    });
    const overallAcc = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;
    const activeCount = CATEGORIES.filter((c) => c.available).length;

    $('cat-overall-acc').textContent = `${overallAcc}%`;
    $('cat-overall-answered').textContent = `${totalAnswered} cavab`;
    $('cat-overall-sessions').textContent = `${state.sessions.length} sessiya`;
    $('cat-overall-active').textContent = `${activeCount} aktiv bölmə`;

    const listEl = $('category-list');
    listEl.innerHTML = CATEGORIES.map((c) => {
      const cs = state.categories[c.id] || defaultCatState();
      const qs = getCatQuestions(c.id);
      const isSelected = c.id === state.activeCategoryId;
      const seen = Object.values(cs.qStats).filter((s) => s.attempts > 0).length;
      const acc = cs.totalAnswered > 0 ? Math.round((cs.totalCorrect / cs.totalAnswered) * 100) : 0;
      const totalQ = qs.length;
      const progressPct = totalQ > 0 ? Math.round((seen / totalQ) * 100) : 0;

      const badge = !c.available
        ? '<span class="cat-badge soon">Tezliklə</span>'
        : isSelected
          ? '<span class="cat-badge active">Aktiv</span>'
          : '';

      const subText = !c.available
        ? escapeHtml(c.subtitle || 'Tezliklə əlavə olunacaq')
        : totalQ > 0
          ? `${totalQ} sual • Əhatə: ${seen}/${totalQ}`
          : escapeHtml(c.subtitle || 'Yükləmək üçün toxunun');

      const rightText = !c.available
        ? '—'
        : cs.totalAnswered > 0
          ? `${acc}%`
          : 'Başla';

      return `<button type="button" class="cat-card ${isSelected ? 'selected' : ''} ${c.available ? '' : 'disabled'}" data-cat-id="${escapeHtml(c.id)}" style="--cat-color:${escapeHtml(c.color || '#2481cc')}">
        <span class="cat-icon">${escapeHtml(c.icon || '📚')}</span>
        <div class="cat-body">
          <div class="cat-head"><span class="cat-name">${escapeHtml(c.name)}</span>${badge}</div>
          <div class="cat-sub">${subText}</div>
          ${c.available && totalQ > 0 ? `<div class="cat-progress"><div class="cat-progress-fill" style="width:${progressPct}%"></div></div>` : ''}
        </div>
        <div class="cat-right">${rightText}</div>
      </button>`;
    }).join('');

    listEl.querySelectorAll('[data-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => selectCategory(btn.dataset.catId));
    });
  }

  // ---------- HOME ----------
  function renderHome() {
    const cat = getActiveCat();
    const cs = getCatState(cat.id);
    const qs = getCatQuestions(cat.id);
    const totalQ = qs.length;

    $('switcher-icon').textContent = cat.icon || '📚';
    $('switcher-name').textContent = cat.name;

    const seen = Object.values(cs.qStats).filter((s) => s.attempts > 0).length;
    const pct = cs.totalAnswered > 0 ? Math.round((cs.totalCorrect / cs.totalAnswered) * 100) : 0;

    $('hero-pct').textContent = `${pct}%`;
    const circumference = 232.48;
    $('hero-ring-fg').style.strokeDashoffset = String(circumference - (circumference * pct) / 100);

    $('hero-covered').textContent = `${seen} / ${totalQ}`;
    $('hero-correct').textContent = String(cs.totalCorrect);
    $('hero-wrong').textContent = String(Math.max(0, cs.totalAnswered - cs.totalCorrect));
    $('hero-streak').textContent = String(cs.streak);

    const nextIdx = Math.min(Math.max(0, cs.lastSeqIndex), Math.max(0, totalQ - 1));
    const nextQ = qs[nextIdx];
    $('continue-sub').textContent = nextQ ? `Sual #${nextQ.id} (${nextIdx + 1}/${totalQ})` : 'Sual yoxdur';

    const mistakes = getMistakeIds(cat.id);
    $('badge-mistakes').textContent = `${mistakes.length} sual`;
    $('badge-bookmarks').textContent = `${cs.bookmarks.length} sual`;

    // Dynamic range list
    const rangeList = $('range-list');
    const ranges = getRangesForCategory(cat, qs);
    const noted = qs.filter((q) => Boolean(q.note));
    const rowsHtml = ranges
      .map((r) => {
        const slice = qs.slice(r.start, r.end + 1);
        const done = slice.filter((q) => cs.qStats[q.id] && cs.qStats[q.id].attempts > 0).length;
        return `<button class="range-item" data-range="${r.start}-${r.end}"><span class="range-title">${escapeHtml(r.label)}</span><span class="range-meta">${done} / ${slice.length}</span></button>`;
      })
      .join('');
    const notedHtml =
      noted.length > 0
        ? `<button class="range-item" data-mode="noted"><span class="range-title">★ İzahlı suallar (${noted.length})</span><span class="range-meta">${noted.filter((q) => cs.qStats[q.id] && cs.qStats[q.id].attempts > 0).length} / ${noted.length}</span></button>`
        : '';

    rangeList.innerHTML = rowsHtml + notedHtml;
    const hasRanges = ranges.length > 0 || noted.length > 0;
    $('home-ranges-label').classList.toggle('hidden', !hasRanges);
    rangeList.classList.toggle('hidden', !hasRanges);

    rangeList.querySelectorAll('.range-item').forEach((item) => {
      item.addEventListener('click', () => {
        if (item.dataset.mode === 'noted') {
          const ids = noted.map((q) => q.id);
          startQuiz(cat.id, 'noted', 'İzahlı suallar', ids, 0, false);
          return;
        }
        const [s, e] = item.dataset.range.split('-').map(Number);
        const ids = qs.slice(s, e + 1).map((q) => q.id);
        const label = item.querySelector('.range-title').textContent;
        startQuiz(cat.id, 'range', label, ids, 0, false);
      });
    });
  }

  function renderSearch(query) {
    const cat = getActiveCat();
    const qs = getCatQuestions(cat.id);
    const box = $('search-results');
    const q = query.trim().toLowerCase();
    if (!q) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }

    const hits = qs
      .filter((item) => {
        if (item.id.toLowerCase() === q || item.id.toLowerCase().startsWith(q)) return true;
        return item.q.toLowerCase().includes(q);
      })
      .slice(0, 12);

    if (hits.length === 0) {
      box.innerHTML = '<div class="search-hit" style="color:var(--hint)">Heç nə tapılmadı</div>';
    } else {
      box.innerHTML = hits
        .map(
          (item) =>
            `<button class="search-hit" data-qid="${escapeHtml(item.id)}" data-cat-id="${escapeHtml(cat.id)}"><span class="search-hit-id">#${escapeHtml(item.id)}</span>${escapeHtml(item.q.slice(0, 110))}${item.q.length > 110 ? '…' : ''}</button>`
        )
        .join('');
    }
    box.classList.remove('hidden');
  }

  // ---------- QUIZ ----------
  function stopTimer() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function startTimer() {
    stopTimer();
    const timerEl = $('quiz-timer');
    if (!session) return;
    timerEl.classList.remove('hidden');
    timerEl.textContent = fmtTime((Date.now() - session.startedAt) / 1000);
    timerHandle = setInterval(() => {
      if (!session || session.finished) {
        stopTimer();
        return;
      }
      timerEl.textContent = fmtTime((Date.now() - session.startedAt) / 1000);
    }, 1000);
  }

  function startQuiz(catId, mode, label, ids, startIndex, trackSeq) {
    const dedupedIds = uniqueIds(ids);
    if (dedupedIds.length === 0) {
      showToast('Bu rejimdə hələ sual yoxdur');
      return;
    }
    const cat = CAT_MAP.get(catId) || getActiveCat();
    session = {
      id: `s_${Date.now()}`,
      categoryId: cat.id,
      mode,
      label,
      ids: dedupedIds,
      index: Math.min(Math.max(0, startIndex || 0), dedupedIds.length - 1),
      trackSeq: Boolean(trackSeq),
      answers: {},
      optionOrder: {},
      startedAt: Date.now(),
      finished: false,
      savedToSessions: false,
    };

    $('topbar-title').textContent = label;
    $('topbar-sub').textContent = `${cat.icon} ${cat.name} • ${dedupedIds.length} sual`;
    $('btn-shuffle-toggle').textContent = `Variantları qarışdır: ${state.shuffleOptions ? 'Açıq' : 'Bağlı'}`;
    switchView('quiz');
    startTimer();
    renderQuestion();
  }

  async function openSingleQuestion(catId, qid) {
    const targetCatId = catId && CAT_MAP.has(catId) ? catId : state.activeCategoryId;
    try {
      await loadCategoryData(targetCatId);
    } catch (_) {
      showToast('Sual tapılmadı');
      return;
    }
    if (!getCatQMap(targetCatId).has(qid)) {
      showToast('Bu sual tapılmadı');
      return;
    }
    startQuiz(targetCatId, 'single', `Sual #${qid}`, [qid], 0, false);
  }

  function getOptionOrder(q) {
    const avail = getAvailableLetters(q);
    if (session.optionOrder[q.id]) {
      return session.optionOrder[q.id];
    }
    if (!shouldShuffleQuestion(q)) {
      session.optionOrder[q.id] = avail;
      return avail;
    }
    session.optionOrder[q.id] = shuffle(avail);
    return session.optionOrder[q.id];
  }

  function mapToDisplayLetters(q, order, origLetters) {
    return origLetters
      .map((orig) => {
        const idx = order.indexOf(orig);
        return idx >= 0 ? LETTERS[idx] : orig;
      })
      .sort();
  }

  function updateBookmarkBtn(catId, qid) {
    const cs = getCatState(catId);
    const btn = $('btn-bookmark');
    const icon = $('bookmark-icon');
    const saved = cs.bookmarks.includes(qid);
    btn.classList.toggle('bookmarked', saved);
    icon.setAttribute('fill', saved ? 'currentColor' : 'none');
  }

  function renderQuestion() {
    if (!session) return;
    const catId = session.categoryId;
    const qid = session.ids[session.index];
    const q = getCatQMap(catId).get(qid);
    if (!q) return;

    if (session.trackSeq) {
      const qs = getCatQuestions(catId);
      const globalIdx = qs.findIndex((item) => item.id === qid);
      if (globalIdx >= 0) {
        getCatState(catId).lastSeqIndex = globalIdx;
        saveState();
      }
    }

    updateBookmarkBtn(catId, qid);

    const total = session.ids.length;
    const answeredList = Object.values(session.answers);
    const okCount = answeredList.filter((a) => a.ok).length;
    const badCount = answeredList.filter((a) => !a.isSpecial && !a.ok).length;

    $('quiz-counter').textContent = `${session.index + 1} / ${total}`;
    $('pill-ok').textContent = `✓ ${okCount}`;
    $('pill-bad').textContent = `✕ ${badCount}`;
    $('quiz-progress-fill').style.width = `${((session.index + 1) / total) * 100}%`;

    $('q-badge-num').textContent = `Sual #${q.id}`;
    const tagEl = $('q-badge-tag');
    if (q.special) {
      tagEl.textContent = 'Xüsusi cavab';
      tagEl.classList.remove('hidden');
    } else if (q.correct.length > 1) {
      tagEl.textContent = `${q.correct.join('/')} uyğundur`;
      tagEl.classList.remove('hidden');
    } else if (q.note) {
      tagEl.textContent = '★ İzahlı';
      tagEl.classList.remove('hidden');
    } else {
      tagEl.classList.add('hidden');
    }

    $('q-text').textContent = q.q;

    const existing = session.answers[qid];
    const isSpecial = Boolean(q.special);
    const order = getOptionOrder(q);

    const optsWrap = $('q-options');
    optsWrap.innerHTML = '';

    order.forEach((letter, displayIdx) => {
      const text = q.options[letter];
      if (text === undefined || text === null || String(text).trim() === '') return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'poll-option';
      const displayLetter = LETTERS[displayIdx];

      let mark = '';
      if (existing) {
        btn.classList.add('disabled');
        if (!isSpecial) {
          if (q.correct.includes(letter)) {
            btn.classList.add('correct');
            mark = '✓';
          } else if (existing.choice === letter) {
            btn.classList.add('wrong');
            mark = '✕';
          }
        }
      }

      btn.innerHTML = `<span class="opt-letter">${displayLetter}</span><span class="opt-text">${escapeHtml(text)}</span><span class="opt-mark">${mark}</span>`;

      if (!existing && !isSpecial) {
        btn.addEventListener('click', () => handleAnswer(q, letter, displayLetter, order));
      } else if (isSpecial) {
        btn.classList.add('disabled');
      }
      optsWrap.appendChild(btn);
    });

    const specWrap = $('q-special-wrap');
    const specBox = $('special-answer-box');
    const specBtn = $('btn-reveal-special');
    if (isSpecial) {
      specWrap.classList.remove('hidden');
      if (existing) {
        specBtn.classList.add('hidden');
        specBox.textContent = `Cavab: ${q.special}`;
        specBox.classList.remove('hidden');
      } else {
        specBtn.classList.remove('hidden');
        specBox.classList.add('hidden');
      }
    } else {
      specWrap.classList.add('hidden');
    }

    const noteBox = $('q-note-box');
    if (existing && q.note) {
      $('q-note-text').textContent = q.note;
      noteBox.classList.remove('hidden');
    } else {
      noteBox.classList.add('hidden');
    }

    const fb = $('q-feedback');
    if (existing && !isSpecial) {
      fb.classList.remove('hidden', 'ok', 'bad');
      const dispCorrect = existing.displayCorrect || mapToDisplayLetters(q, order, q.correct).join(' / ');
      if (existing.ok) {
        fb.classList.add('ok');
        fb.textContent =
          q.correct.length > 1
            ? `✓ Düzgün! (${dispCorrect} variantları uyğundur)`
            : `✓ Düzgün cavab! (${dispCorrect})`;
      } else {
        fb.classList.add('bad');
        fb.textContent = `✕ Səhv. Düzgün cavab: ${dispCorrect}`;
      }
    } else {
      fb.classList.add('hidden');
    }

    $('btn-prev').disabled = session.index === 0;
    const isLast = session.index === total - 1;
    $('btn-next').textContent = isLast ? 'Nəticəyə bax' : 'Növbəti';
  }

  function recordAnswer(catId, q, choice, displayChoice, displayCorrect, ok, isSpecial) {
    const cs = getCatState(catId);
    const now = Date.now();
    const prev = cs.qStats[q.id] || { attempts: 0, correct: 0, wrong: 0, lastChoice: null, lastOk: null, lastAt: 0 };
    prev.attempts += 1;
    if (!isSpecial) {
      if (ok) prev.correct += 1;
      else prev.wrong += 1;
      cs.totalAnswered += 1;
      if (ok) {
        cs.totalCorrect += 1;
        cs.streak += 1;
        if (cs.streak > cs.bestStreak) cs.bestStreak = cs.streak;
      } else {
        cs.streak = 0;
      }
    }
    prev.lastChoice = displayChoice || choice;
    prev.lastOk = isSpecial ? null : ok;
    prev.lastAt = now;
    cs.qStats[q.id] = prev;

    state.history.unshift({
      categoryId: catId,
      qid: q.id,
      choice: displayChoice || choice,
      correct: isSpecial ? q.special : (displayCorrect || q.correct.join('/')),
      ok: isSpecial ? null : ok,
      isSpecial,
      at: now,
      mode: session ? session.label : '',
    });
    if (state.history.length > MAX_HISTORY_ITEMS) {
      state.history.length = MAX_HISTORY_ITEMS;
    }

    saveState();
  }

  function handleAnswer(q, letter, displayLetter, order) {
    if (!session || session.answers[q.id]) return;
    const ok = q.correct.includes(letter);
    const dispCorrect = mapToDisplayLetters(q, order || getOptionOrder(q), q.correct).join(' / ');
    session.answers[q.id] = {
      choice: letter,
      displayChoice: displayLetter || letter,
      correct: dispCorrect,
      displayCorrect: dispCorrect,
      isSpecial: false,
      ok,
    };
    haptic(ok ? 'ok' : 'bad');
    recordAnswer(session.categoryId, q, letter, displayLetter || letter, dispCorrect, ok, false);
    renderQuestion();
  }

  function revealSpecial() {
    if (!session) return;
    const q = getCatQMap(session.categoryId).get(session.ids[session.index]);
    if (!q || !q.special || session.answers[q.id]) return;
    session.answers[q.id] = { choice: '—', displayChoice: '—', correct: q.special, displayCorrect: q.special, isSpecial: true, ok: true };
    haptic('tap');
    recordAnswer(session.categoryId, q, '—', '—', q.special, true, true);
    renderQuestion();
  }

  function finishSession() {
    if (!session) return;
    stopTimer();
    session.finished = true;

    const elapsedSec = Math.round((Date.now() - session.startedAt) / 1000);
    const items = session.ids
      .filter((qid) => session.answers[qid])
      .map((qid) => ({
        categoryId: session.categoryId,
        qid,
        choice: session.answers[qid].displayChoice || session.answers[qid].choice,
        correct: session.answers[qid].displayCorrect || session.answers[qid].correct,
        ok: session.answers[qid].ok,
        isSpecial: session.answers[qid].isSpecial,
      }));

    const graded = items.filter((i) => !i.isSpecial);
    const okCount = graded.filter((i) => i.ok).length;
    const badCount = graded.length - okCount;
    const pct = graded.length > 0 ? Math.round((okCount / graded.length) * 100) : 0;

    if (!session.savedToSessions && items.length > 0) {
      state.sessions.unshift({
        id: session.id,
        categoryId: session.categoryId,
        label: session.label,
        mode: session.mode,
        at: Date.now(),
        durationSec: elapsedSec,
        total: graded.length,
        ok: okCount,
        bad: badCount,
        pct,
        items,
      });
      if (state.sessions.length > MAX_SESSIONS) state.sessions.length = MAX_SESSIONS;
      session.savedToSessions = true;
      saveState();
    }

    const cat = CAT_MAP.get(session.categoryId) || getActiveCat();
    $('summary-emoji').textContent = pct >= 85 ? '🏆' : pct >= 60 ? '👏' : '📘';
    $('summary-title').textContent = pct >= 85 ? 'Əla nəticə!' : pct >= 60 ? 'Yaxşı gedirsən!' : 'Təkrar etmək faydalıdır';
    $('summary-sub').textContent = `${cat.icon} ${cat.name} • ${session.label} • ${items.length} sual`;
    $('summary-score-big').textContent = `${okCount} / ${graded.length}`;
    $('summary-pct').textContent = `${pct}%`;
    $('sum-ok').textContent = String(okCount);
    $('sum-bad').textContent = String(badCount);
    $('sum-time').textContent = fmtTime(elapsedSec);

    const wrongIds = graded.filter((i) => !i.ok).map((i) => i.qid);
    const retryBtn = $('btn-retry-wrong');
    retryBtn.classList.toggle('hidden', wrongIds.length === 0);
    retryBtn.onclick = () => startQuiz(session.categoryId, 'retry', 'Səhvlərin təkrarı', wrongIds, 0, false);

    const listEl = $('summary-list');
    if (items.length === 0) {
      listEl.innerHTML = '<div class="empty-state">Heç bir sual cavablanmadı.</div>';
    } else {
      listEl.innerHTML = items.map((item) => renderHistoryRow(item, false)).join('');
      bindHistoryClicks(listEl);
    }

    switchView('summary');
  }

  // ---------- STATS ----------
  function renderStats() {
    const activeCat = getActiveCat();
    const isAll = statsScope === 'all';
    const targetCats = isAll ? CATEGORIES.filter((c) => c.available) : [activeCat];

    let totalAnswered = 0;
    let totalCorrect = 0;
    let totalQ = 0;
    let seen = 0;
    let mastered = 0;
    let wrongNow = 0;
    let bestStreak = 0;
    const weakAll = [];

    targetCats.forEach((cat) => {
      const cs = getCatState(cat.id);
      const qs = getCatQuestions(cat.id);
      totalQ += qs.length;
      totalAnswered += cs.totalAnswered || 0;
      totalCorrect += cs.totalCorrect || 0;
      if ((cs.bestStreak || 0) > bestStreak) bestStreak = cs.bestStreak;

      qs.forEach((q) => {
        const s = cs.qStats[q.id];
        if (!s || !s.attempts) return;
        seen += 1;
        if (s.lastOk === true) mastered += 1;
        else if (s.lastOk === false) wrongNow += 1;
        if (s.wrong > 0) weakAll.push({ cat, q, s });
      });
    });

    const unseen = Math.max(0, totalQ - seen);
    const acc = totalAnswered > 0 ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

    $('st-total').textContent = String(totalAnswered);
    $('st-acc').textContent = `${acc}%`;
    $('st-cov').textContent = `${seen} / ${totalQ}`;
    $('st-best').textContent = String(bestStreak);

    $('st-progress-title').textContent = isAll ? `Ümumi irəliləyiş (${totalQ} sual)` : `${activeCat.name} irəliləyişi (${totalQ} sual)`;
    $('bar-ok').style.width = totalQ > 0 ? `${(mastered / totalQ) * 100}%` : '0%';
    $('bar-bad').style.width = totalQ > 0 ? `${(wrongNow / totalQ) * 100}%` : '0%';
    $('leg-ok').textContent = String(mastered);
    $('leg-bad').textContent = String(wrongNow);
    $('leg-unseen').textContent = String(unseen);

    const barsEl = $('section-bars');
    if (isAll) {
      $('st-breakdown-title').textContent = 'Kateqoriyalar üzrə dəqiqlik';
      barsEl.innerHTML = targetCats
        .map((cat) => {
          const cs = getCatState(cat.id);
          const p = cs.totalAnswered > 0 ? Math.round((cs.totalCorrect / cs.totalAnswered) * 100) : 0;
          return `<div class="sec-row"><div class="sec-row-head"><span>${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</span><strong>${cs.totalAnswered > 0 ? `${p}% (${cs.totalCorrect}/${cs.totalAnswered})` : '—'}</strong></div><div class="sec-bar"><div class="sec-bar-fill" style="width:${p}%;background:${escapeHtml(cat.color || 'var(--accent)')}"></div></div></div>`;
        })
        .join('');
    } else {
      $('st-breakdown-title').textContent = 'Bölmələr üzrə dəqiqlik';
      const cs = getCatState(activeCat.id);
      const qs = getCatQuestions(activeCat.id);
      const ranges = getRangesForCategory(activeCat, qs);
      barsEl.innerHTML = ranges
        .map((sec) => {
          const slice = qs.slice(sec.start, sec.end + 1);
          let att = 0;
          let ok = 0;
          slice.forEach((q) => {
            const s = cs.qStats[q.id];
            if (s) {
              att += s.correct + s.wrong;
              ok += s.correct;
            }
          });
          const p = att > 0 ? Math.round((ok / att) * 100) : 0;
          return `<div class="sec-row"><div class="sec-row-head"><span>${escapeHtml(sec.label)}</span><strong>${att > 0 ? `${p}% (${ok}/${att})` : '—'}</strong></div><div class="sec-bar"><div class="sec-bar-fill" style="width:${p}%"></div></div></div>`;
        })
        .join('');
    }

    weakAll.sort((a, b) => b.s.wrong - a.s.wrong);
    const weakEl = $('weak-list');
    if (weakAll.length === 0) {
      weakEl.innerHTML = '<div class="empty-state">Hələ səhv edilən sual yoxdur.</div>';
    } else {
      weakEl.innerHTML = weakAll
        .slice(0, 10)
        .map(
          ({ cat, q, s }) =>
            `<button class="history-item flat" data-cat-id="${escapeHtml(cat.id)}" data-qid="${escapeHtml(q.id)}"><span class="h-status bad">${s.wrong}</span><div class="h-body"><div class="h-title">${isAll ? `<span class="h-cat-pill">${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</span>` : ''}#${escapeHtml(q.id)} • ${escapeHtml(q.q)}</div><div class="h-meta">Düzgün: ${s.correct} • Səhv: ${s.wrong}</div></div></button>`
        )
        .join('');
      bindHistoryClicks(weakEl);
    }
  }

  // ---------- HISTORY ----------
  function renderHistoryRow(item, showCatPill) {
    const catId = item.categoryId || state.activeCategoryId;
    const cat = CAT_MAP.get(catId);
    const q = getCatQMap(catId).get(item.qid);
    const title = q ? `#${q.id} • ${q.q}` : `#${item.qid}`;
    const pill = showCatPill && cat ? `<span class="h-cat-pill">${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</span>` : '';
    const cls = item.isSpecial ? 'info' : item.ok ? 'ok' : 'bad';
    const sym = item.isSpecial ? '★' : item.ok ? '✓' : '✕';
    const meta = item.isSpecial
      ? `Xüsusi cavab: ${escapeHtml(item.correct)}`
      : `Sənin: ${escapeHtml(item.choice)} • Düzgün: ${escapeHtml(item.correct)}${item.at ? ' • ' + fmtDate(item.at) : ''}`;
    return `<button class="history-item" data-cat-id="${escapeHtml(catId)}" data-qid="${escapeHtml(item.qid)}"><span class="h-status ${cls}">${sym}</span><div class="h-body"><div class="h-title">${pill}${escapeHtml(title)}</div><div class="h-meta">${meta}</div></div></button>`;
  }

  function bindHistoryClicks(container) {
    container.querySelectorAll('[data-qid]').forEach((el) => {
      el.addEventListener('click', () => {
        closeModal();
        openSingleQuestion(el.dataset.catId || state.activeCategoryId, el.dataset.qid);
      });
    });
  }

  function renderHistory() {
    const activeCat = getActiveCat();
    $('hscope-active-chip').textContent = `${activeCat.icon} ${activeCat.name}`;
    const showCat = historyScope === 'all';

    const sessionsFiltered = state.sessions.filter((s) => showCat || (s.categoryId || 'pulmonology') === activeCat.id);
    const sessEl = $('sessions-list');
    if (sessionsFiltered.length === 0) {
      sessEl.innerHTML = '<div class="empty-state">Hələ tamamlanmış sessiya yoxdur.</div>';
    } else {
      sessEl.innerHTML = sessionsFiltered
        .map((s) => {
          const cat = CAT_MAP.get(s.categoryId || 'pulmonology');
          const pill = showCat && cat ? `<span class="h-cat-pill">${escapeHtml(cat.icon)} ${escapeHtml(cat.name)}</span>` : '';
          const scoreCls = s.pct >= 75 ? 'txt-green' : s.pct >= 50 ? 'txt-amber' : 'txt-red';
          return `<button class="history-item" data-sid="${escapeHtml(s.id)}"><span class="h-status ${s.pct >= 75 ? 'ok' : s.pct >= 50 ? 'info' : 'bad'}">${s.pct >= 75 ? '✓' : s.pct >= 50 ? '•' : '!'}</span><div class="h-body"><div class="h-title">${pill}${escapeHtml(s.label)}</div><div class="h-meta">${fmtDate(s.at)} • ${fmtTime(s.durationSec || 0)}</div></div><div class="h-score ${scoreCls}">${s.ok}/${s.total}<div class="h-meta">${s.pct}%</div></div></button>`;
        })
        .join('');
      sessEl.querySelectorAll('[data-sid]').forEach((el) => {
        el.addEventListener('click', () => openSessionModal(el.dataset.sid));
      });
    }

    const ansFiltered = state.history.filter((h) => {
      if (!showCat && (h.categoryId || 'pulmonology') !== activeCat.id) return false;
      if (answerFilter === 'wrong') return h.ok === false;
      if (answerFilter === 'correct') return h.ok === true;
      return true;
    });
    const ansEl = $('answers-list');
    if (ansFiltered.length === 0) {
      ansEl.innerHTML = '<div class="empty-state">Bu filtr üzrə cavab tapılmadı.</div>';
    } else {
      ansEl.innerHTML = ansFiltered.slice(0, 150).map((item) => renderHistoryRow(item, showCat)).join('');
      bindHistoryClicks(ansEl);
    }
  }

  function openSessionModal(sid) {
    const s = state.sessions.find((x) => x.id === sid);
    if (!s) return;
    const cat = CAT_MAP.get(s.categoryId || 'pulmonology');
    $('modal-title').textContent = s.label;
    $('modal-sub').textContent = `${cat ? cat.icon + ' ' + cat.name + ' • ' : ''}${fmtDate(s.at)} • ${s.ok}/${s.total} (${s.pct}%) • ${fmtTime(s.durationSec || 0)}`;
    const body = $('modal-body');
    body.innerHTML = (s.items || [])
      .map((item) => renderHistoryRow(Object.assign({ categoryId: s.categoryId || 'pulmonology' }, item), false))
      .join('');
    bindHistoryClicks(body);
    $('session-modal').classList.remove('hidden');
  }

  function closeModal() {
    $('session-modal').classList.add('hidden');
  }

  // ---------- ADMIN PANEL ----------
  let admSelectedCatId = null;

  function slugify(str) {
    return String(str || '')
      .toLowerCase()
      .replace(/ə/g, 'e').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ü/g, 'u')
      .replace(/ğ/g, 'g').replace(/ş/g, 's').replace(/ç/g, 'c')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || `cat_${Date.now()}`;
  }

  function ensureCustomCategories() {
    if (!Array.isArray(state.customCategories)) {
      state.customCategories = CATEGORIES.map((c) => Object.assign({}, c));
    }
    return state.customCategories;
  }

  function ensureCustomQuestions(catId) {
    if (!state.customQuestions || typeof state.customQuestions !== 'object') {
      state.customQuestions = {};
    }
    if (!Array.isArray(state.customQuestions[catId])) {
      state.customQuestions[catId] = getCatQuestions(catId).map((q) => JSON.parse(JSON.stringify(q)));
    }
    return state.customQuestions[catId];
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function closeAdminModal() {
    $('admin-modal').classList.add('hidden');
  }

  function openAdminModal(title, sub, html) {
    $('adm-modal-title').textContent = title;
    $('adm-modal-sub').textContent = sub || '';
    $('adm-modal-body').innerHTML = html;
    $('admin-modal').classList.remove('hidden');
  }

  function renderAdmin() {
    if (!admSelectedCatId || !CAT_MAP.has(admSelectedCatId)) {
      admSelectedCatId = state.activeCategoryId || (CATEGORIES[0] ? CATEGORIES[0].id : '');
    }
    renderAdminCategories();
    populateAdminSelects();
    renderAdminQuestions();
    updateAdminPubInfo();
  }

  function populateAdminSelects() {
    const opts = CATEGORIES.map(
      (c) => `<option value="${escapeHtml(c.id)}" ${c.id === admSelectedCatId ? 'selected' : ''}>${escapeHtml(c.icon || '📚')} ${escapeHtml(c.name)}</option>`
    ).join('');
    $('adm-q-cat').innerHTML = opts;
    $('adm-pub-cat').innerHTML = opts;
  }

  function renderAdminCategories() {
    const el = $('adm-cat-list');
    el.innerHTML = CATEGORIES.map((c) => {
      const qs = getCatQuestions(c.id);
      const edited = state.customQuestions && Array.isArray(state.customQuestions[c.id]);
      return `<button type="button" class="history-item" data-edit-cat="${escapeHtml(c.id)}">
        <span class="h-status" style="background:color-mix(in srgb,${escapeHtml(c.color || '#2481cc')} 16%,transparent);font-size:15px">${escapeHtml(c.icon || '📚')}</span>
        <div class="h-body">
          <div class="h-title">${escapeHtml(c.name)} ${c.available ? '<span class="cat-badge active">Aktiv</span>' : '<span class="cat-badge soon">Tezliklə</span>'}</div>
          <div class="h-meta">id: ${escapeHtml(c.id)} • ${qs.length} sual${edited ? ' • lokal redaktə' : ''}</div>
        </div>
        <span class="switcher-action">Redaktə</span>
      </button>`;
    }).join('');
    el.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => openCategoryEditor(btn.dataset.editCat));
    });
  }

  function openCategoryEditor(catId) {
    const existing = catId ? CAT_MAP.get(catId) : null;
    const isNew = !existing;
    const c = existing || { id: '', name: '', subtitle: 'İmtahana hazırlıq', icon: '🩺', color: '#2481cc', available: true };
    openAdminModal(
      isNew ? 'Yeni kateqoriya' : 'Kateqoriyanı redaktə et',
      isNew ? 'Məs: Kardiologiya, Pediatriya' : `id: ${c.id}`,
      `
      <div class="form-row"><label class="form-lbl">Ad</label><input id="f-cat-name" class="form-input" value="${escapeHtml(c.name)}" placeholder="Kardiologiya" /></div>
      <div class="form-grid-2">
        <div class="form-row"><label class="form-lbl">ID (latın)</label><input id="f-cat-id" class="form-input" value="${escapeHtml(c.id)}" ${isNew ? '' : 'disabled'} placeholder="cardiology" /></div>
        <div class="form-row"><label class="form-lbl">İkon (emoji)</label><input id="f-cat-icon" class="form-input" value="${escapeHtml(c.icon || '📚')}" /></div>
      </div>
      <div class="form-grid-2">
        <div class="form-row"><label class="form-lbl">Rəng</label><input id="f-cat-color" type="color" class="form-input" value="${escapeHtml(c.color || '#2481cc')}" style="height:40px;padding:4px" /></div>
        <div class="form-row"><label class="form-lbl">Qısa alt yazı</label><input id="f-cat-sub" class="form-input" value="${escapeHtml(c.subtitle || '')}" /></div>
      </div>
      <label class="form-check-row"><input id="f-cat-avail" type="checkbox" ${c.available ? 'checked' : ''} /> Aktiv olsun (Quiz-də görünsün)</label>
      <div class="form-actions">
        <button id="f-cat-save" class="primary-btn full">Yadda saxla</button>
        ${!isNew ? '<button id="f-cat-del" class="link-btn danger">Kateqoriyanı sil</button>' : ''}
      </div>`
    );

    $('f-cat-save').addEventListener('click', () => {
      const name = $('f-cat-name').value.trim();
      if (!name) {
        showToast('Kateqoriya adı yazın');
        return;
      }
      const id = isNew ? slugify($('f-cat-id').value.trim() || name) : c.id;
      const list = ensureCustomCategories();
      if (isNew && list.some((x) => x.id === id)) {
        showToast('Bu ID artıq mövcuddur');
        return;
      }
      const obj = {
        id,
        name,
        subtitle: $('f-cat-sub').value.trim() || 'İmtahana hazırlıq',
        icon: $('f-cat-icon').value.trim() || '📚',
        color: $('f-cat-color').value || '#2481cc',
        file: existing && existing.file ? existing.file : `categories/${id}.js`,
        dataVar: existing && existing.dataVar ? existing.dataVar : `QUIZ_QUESTIONS_${id.toUpperCase()}`,
        available: $('f-cat-avail').checked,
        ranges: existing && existing.ranges ? existing.ranges : undefined,
      };
      if (isNew) {
        list.push(obj);
        ensureCustomQuestions(id);
        setCatQuestions(id, state.customQuestions[id]);
      } else {
        const idx = list.findIndex((x) => x.id === id);
        if (idx >= 0) list[idx] = obj;
      }
      admSelectedCatId = id;
      saveState();
      rebuildCategories();
      closeAdminModal();
      renderAdmin();
      showToast(isNew ? 'Kateqoriya yaradıldı' : 'Yadda saxlanıldı');
    });

    const delBtn = $('f-cat-del');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        if (CATEGORIES.length <= 1) {
          showToast('Ən azı 1 kateqoriya qalmalıdır');
          return;
        }
        if (!window.confirm(`"${c.name}" kateqoriyası silinsin?`)) return;
        state.customCategories = ensureCustomCategories().filter((x) => x.id !== c.id);
        if (state.customQuestions) delete state.customQuestions[c.id];
        LOADED_QUESTIONS.delete(c.id);
        LOADED_QMAPS.delete(c.id);
        saveState();
        rebuildCategories();
        admSelectedCatId = CATEGORIES[0].id;
        closeAdminModal();
        renderAdmin();
        showToast('Kateqoriya silindi');
      });
    }
  }

  function renderAdminQuestions() {
    const catId = admSelectedCatId;
    const qs = getCatQuestions(catId);
    const filter = ($('adm-q-search').value || '').trim().toLowerCase();
    const matched = filter
      ? qs.filter((q) => String(q.id).toLowerCase().includes(filter) || q.q.toLowerCase().includes(filter))
      : qs;

    $('adm-q-count').textContent = `${matched.length} / ${qs.length} sual göstərilir${matched.length > 60 ? ' (ilk 60)' : ''}`;
    const el = $('adm-q-list');
    if (matched.length === 0) {
      el.innerHTML = '<div class="empty-state">Sual tapılmadı. "+ Yeni" düyməsi ilə əlavə edin.</div>';
      return;
    }
    el.innerHTML = matched
      .slice(0, 60)
      .map((q) => {
        const ans = q.special ? q.special : (q.correct || []).join('/');
        return `<button type="button" class="history-item" data-edit-q="${escapeHtml(q.id)}">
          <span class="h-status ok" style="font-size:11px">#${escapeHtml(q.id)}</span>
          <div class="h-body">
            <div class="h-title">${escapeHtml(q.q)}</div>
            <div class="h-meta">Cavab: ${escapeHtml(ans)}${q.note ? ' • İzahlı' : ''}</div>
          </div>
        </button>`;
      })
      .join('');
    el.querySelectorAll('[data-edit-q]').forEach((btn) => {
      btn.addEventListener('click', () => openQuestionEditor(catId, btn.dataset.editQ));
    });
  }

  function openQuestionEditor(catId, qid) {
    const qs = getCatQuestions(catId);
    const existing = qid ? qs.find((x) => x.id === qid) : null;
    const isNew = !existing;
    const nextNum = qs.length + 1;
    const q = existing || {
      id: String(nextNum),
      num: nextNum,
      q: '',
      options: { A: '', B: '', C: '', D: '', E: '' },
      correct: ['A'],
      note: '',
      special: '',
    };

    const optFields = LETTERS.map(
      (l) => `<div class="form-row"><label class="form-lbl">Variant ${l}</label><input id="f-opt-${l}" class="form-input" value="${escapeHtml((q.options && q.options[l]) || '')}" /></div>`
    ).join('');
    const correctChks = LETTERS.map(
      (l) => `<label class="chk-pill"><input type="checkbox" name="f-correct" value="${l}" ${(q.correct || []).includes(l) ? 'checked' : ''} /> ${l}</label>`
    ).join('');

    openAdminModal(
      isNew ? 'Yeni sual əlavə et' : `Sual #${q.id} redaktə`,
      (CAT_MAP.get(catId) || {}).name || catId,
      `
      <div class="form-row"><label class="form-lbl">Sual ID</label><input id="f-q-id" class="form-input" value="${escapeHtml(q.id)}" ${isNew ? '' : 'disabled'} /></div>
      <div class="form-row"><label class="form-lbl">Sual mətni</label><textarea id="f-q-text" class="form-textarea">${escapeHtml(q.q)}</textarea></div>
      ${optFields}
      <div class="form-row">
        <label class="form-lbl">Düzgün cavab(lar)</label>
        <div class="correct-checks">${correctChks}</div>
      </div>
      <div class="form-row"><label class="form-lbl">Xüsusi cavab (A–E kənarındadırsa)</label><input id="f-q-special" class="form-input" value="${escapeHtml(q.special || '')}" placeholder="İstəyə bağlı" /></div>
      <div class="form-row"><label class="form-lbl">İzah (istəyə bağlı)</label><textarea id="f-q-note" class="form-textarea">${escapeHtml(q.note || '')}</textarea></div>
      <div class="form-actions">
        <button id="f-q-save" class="primary-btn full">Sualı yadda saxla</button>
        ${!isNew ? '<button id="f-q-del" class="link-btn danger">Sualı sil</button>' : ''}
      </div>`
    );

    $('f-q-save').addEventListener('click', () => {
      const qText = $('f-q-text').value.trim();
      const newId = isNew ? $('f-q-id').value.trim() : q.id;
      if (!newId || !qText) {
        showToast('Sual ID və mətnini yazın');
        return;
      }
      const options = {};
      LETTERS.forEach((l) => {
        options[l] = $(`f-opt-${l}`).value.trim();
      });
      const correct = Array.from(document.querySelectorAll('input[name="f-correct"]:checked')).map((el) => el.value);
      const special = $('f-q-special').value.trim() || null;
      const note = $('f-q-note').value.trim() || null;
      if (!special && correct.length === 0) {
        showToast('Ən azı 1 düzgün cavab seçin');
        return;
      }

      const list = ensureCustomQuestions(catId);
      if (isNew && list.some((x) => x.id === newId)) {
        showToast('Bu ID artıq mövcuddur');
        return;
      }
      const parsedNum = parseInt(newId, 10);
      const newObj = {
        id: newId,
        num: Number.isNaN(parsedNum) ? list.length + 1 : parsedNum,
        q: qText,
        options,
        correct: special ? [] : correct,
        note,
        special,
      };
      if (isNew) {
        list.push(newObj);
      } else {
        const idx = list.findIndex((x) => x.id === newId);
        if (idx >= 0) list[idx] = newObj;
      }
      setCatQuestions(catId, list);
      saveState();
      closeAdminModal();
      renderAdminQuestions();
      renderAdminCategories();
      showToast(isNew ? 'Sual əlavə edildi' : 'Sual yeniləndi');
    });

    const delBtn = $('f-q-del');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        if (!window.confirm(`Sual #${q.id} silinsin?`)) return;
        const list = ensureCustomQuestions(catId).filter((x) => x.id !== q.id);
        state.customQuestions[catId] = list;
        setCatQuestions(catId, list);
        saveState();
        closeAdminModal();
        renderAdminQuestions();
        renderAdminCategories();
        showToast('Sual silindi');
      });
    }
  }

  function updateAdminPubInfo() {
    const cat = CAT_MAP.get(admSelectedCatId);
    if (!cat) return;
    $('adm-pub-path').innerHTML = `Yüklənəcək yer: <code>${escapeHtml(cat.file)}</code> (${getCatQuestions(cat.id).length} sual)`;
  }

  // ---------- EVENTS ----------
  function handleBack() {
    if (activeView === 'quiz' && session && Object.keys(session.answers).length > 0 && session.mode !== 'single') {
      finishSession();
      return;
    }
    goTab(currentTab);
  }

  $('btn-back').addEventListener('click', handleBack);
  if (tg && tg.BackButton) {
    try {
      tg.BackButton.onClick(handleBack);
    } catch (_) {}
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => goTab(btn.dataset.tab));
  });

  $('btn-switch-cat').addEventListener('click', () => goTab('categories'));

  $('btn-continue').addEventListener('click', () => {
    const cat = getActiveCat();
    const qs = getCatQuestions(cat.id);
    const cs = getCatState(cat.id);
    const allIds = qs.map((q) => q.id);
    const startIdx = Math.min(Math.max(0, cs.lastSeqIndex), Math.max(0, allIds.length - 1));
    startQuiz(cat.id, 'seq', 'Ardıcıl Quiz', allIds, startIdx, true);
  });

  document.querySelectorAll('.mode-card').forEach((card) => {
    card.addEventListener('click', () => {
      const cat = getActiveCat();
      const qs = getCatQuestions(cat.id);
      const cs = getCatState(cat.id);
      const mode = card.dataset.mode;
      if (mode === 'random20') {
        startQuiz(cat.id, 'random20', 'Sürətli 20 sual', pickUniqueExamIds(qs, 20), 0, false);
      } else if (mode === 'exam50') {
        startQuiz(cat.id, 'exam50', 'İmtahan (50 sual)', pickUniqueExamIds(qs, 50), 0, false);
      } else if (mode === 'mistakes') {
        startQuiz(cat.id, 'mistakes', 'Səhvlərim', uniqueIds(getMistakeIds(cat.id)), 0, false);
      } else if (mode === 'bookmarks') {
        startQuiz(cat.id, 'bookmarks', 'Seçilmişlər', uniqueIds(cs.bookmarks), 0, false);
      }
    });
  });

  $('home-search').addEventListener('input', (e) => renderSearch(e.target.value));
  $('search-results').addEventListener('click', (e) => {
    const hit = e.target.closest('[data-qid]');
    if (hit) openSingleQuestion(hit.dataset.catId || state.activeCategoryId, hit.dataset.qid);
  });

  $('btn-bookmark').addEventListener('click', () => {
    if (!session) return;
    const cs = getCatState(session.categoryId);
    const qid = session.ids[session.index];
    const i = cs.bookmarks.indexOf(qid);
    if (i >= 0) {
      cs.bookmarks.splice(i, 1);
      showToast('Seçilmişlərdən silindi');
    } else {
      cs.bookmarks.push(qid);
      showToast('Yadda saxlanıldı');
    }
    haptic('tap');
    saveState();
    updateBookmarkBtn(session.categoryId, qid);
  });

  $('btn-reveal-special').addEventListener('click', revealSpecial);

  $('btn-prev').addEventListener('click', () => {
    if (!session || session.index === 0) return;
    session.index -= 1;
    renderQuestion();
  });

  $('btn-next').addEventListener('click', () => {
    if (!session) return;
    if (session.index < session.ids.length - 1) {
      session.index += 1;
      renderQuestion();
    } else {
      finishSession();
    }
  });

  $('btn-shuffle-toggle').addEventListener('click', () => {
    state.shuffleOptions = !state.shuffleOptions;
    saveState();
    $('btn-shuffle-toggle').textContent = `Variantları qarışdır: ${state.shuffleOptions ? 'Açıq' : 'Bağlı'}`;
    if (session) {
      session.ids.forEach((qid) => {
        if (!session.answers[qid]) delete session.optionOrder[qid];
      });
      renderQuestion();
    }
  });

  $('btn-finish-session').addEventListener('click', finishSession);
  $('btn-summary-home').addEventListener('click', () => goTab('home'));

  document.querySelectorAll('.scope-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.scope-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      statsScope = btn.dataset.sscope;
      switchView('stats');
    });
  });

  document.querySelectorAll('.scope-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.scope-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      historyScope = chip.dataset.hscope;
      switchView('history');
    });
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.htab;
      document.querySelectorAll('.htab-panel').forEach((p) => p.classList.remove('active'));
      $(`htab-${target}`).classList.add('active');
    });
  });

  document.querySelectorAll('.chip[data-af]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.chip[data-af]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      answerFilter = chip.dataset.af;
      renderHistory();
    });
  });

  $('btn-close-modal').addEventListener('click', closeModal);
  document.querySelector('.modal-backdrop').addEventListener('click', closeModal);

  // Admin events
  $('btn-admin').addEventListener('click', () => switchView('admin'));
  $('btn-close-adm-modal').addEventListener('click', closeAdminModal);
  $('admin-modal').querySelector('.modal-backdrop').addEventListener('click', closeAdminModal);

  document.querySelectorAll('.adm-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.adm-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const target = btn.dataset.atab;
      document.querySelectorAll('.atab-panel').forEach((p) => p.classList.remove('active'));
      $(`atab-${target}`).classList.add('active');
    });
  });

  $('btn-adm-new-cat').addEventListener('click', () => openCategoryEditor(null));
  $('btn-adm-new-q').addEventListener('click', () => openQuestionEditor(admSelectedCatId, null));
  $('adm-q-search').addEventListener('input', renderAdminQuestions);

  $('adm-q-cat').addEventListener('change', async (e) => {
    admSelectedCatId = e.target.value;
    $('adm-pub-cat').value = admSelectedCatId;
    await loadCategoryData(admSelectedCatId).catch(() => []);
    renderAdminQuestions();
    updateAdminPubInfo();
  });

  $('adm-pub-cat').addEventListener('change', async (e) => {
    admSelectedCatId = e.target.value;
    $('adm-q-cat').value = admSelectedCatId;
    await loadCategoryData(admSelectedCatId).catch(() => []);
    renderAdminQuestions();
    updateAdminPubInfo();
  });

  $('btn-adm-dl-cats').addEventListener('click', () => {
    const cfg = `window.QUIZ_CONFIG = ${JSON.stringify(CONFIG, null, 2)};\n\nwindow.QUIZ_CATEGORIES = ${JSON.stringify(CATEGORIES, null, 2)};\n`;
    downloadFile('categories.js', cfg, 'application/javascript;charset=utf-8');
    showToast('categories.js endirildi');
  });

  $('btn-adm-dl-qjs').addEventListener('click', () => {
    const cat = CAT_MAP.get(admSelectedCatId);
    if (!cat) return;
    const qs = getCatQuestions(cat.id);
    const filename = (cat.file || `${cat.id}.js`).split('/').pop();
    const dataVar = cat.dataVar || `QUIZ_QUESTIONS_${cat.id.toUpperCase()}`;
    downloadFile(filename, `window.${dataVar} = ${JSON.stringify(qs, null, 2)};\n`, 'application/javascript;charset=utf-8');
    showToast(`${filename} endirildi`);
  });

  $('btn-adm-dl-qjson').addEventListener('click', () => {
    const cat = CAT_MAP.get(admSelectedCatId);
    if (!cat) return;
    const qs = getCatQuestions(cat.id);
    downloadFile(`${cat.id}.json`, JSON.stringify(qs, null, 2), 'application/json;charset=utf-8');
    showToast(`${cat.id}.json endirildi`);
  });

  $('btn-adm-import-q').addEventListener('click', () => $('adm-import-q-file').click());
  $('adm-import-q-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const arr = JSON.parse(String(reader.result));
        if (!Array.isArray(arr)) throw new Error('Massiv olmalıdır');
        if (!state.customQuestions) state.customQuestions = {};
        state.customQuestions[admSelectedCatId] = arr;
        setCatQuestions(admSelectedCatId, arr);
        saveState();
        renderAdminQuestions();
        renderAdminCategories();
        updateAdminPubInfo();
        showToast(`${arr.length} sual idxal edildi`);
      } catch (_) {
        showToast('JSON formatı düzgün deyil');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('btn-adm-reset-overrides').addEventListener('click', () => {
    if (!window.confirm('Bu cihazdakı bütün lokal admin dəyişiklikləri silinsin?')) return;
    state.customCategories = null;
    state.customQuestions = {};
    LOADED_QUESTIONS.clear();
    LOADED_QMAPS.clear();
    saveState();
    rebuildCategories();
    boot();
    showToast('Admin dəyişiklikləri sıfırlandı');
  });

  // Export / Import / Reset
  $('btn-export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medical-quiz-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Nüsxə endirildi');
  });

  $('btn-import').addEventListener('click', () => $('import-file').click());
  $('import-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(String(reader.result));
        if (!imported || typeof imported !== 'object') throw new Error('bad');
        state = imported.categories ? Object.assign(defaultState(), imported) : migrateV1ToV2(imported);
        saveState();
        renderStats();
        showToast('Nüsxə uğurla yükləndi');
      } catch (_) {
        showToast('Fayl düzgün deyil');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('btn-reset').addEventListener('click', () => {
    if (!window.confirm('Bütün kateqoriyaların statistika, tarixçə və seçilmişləri silinsin?')) return;
    state = defaultState();
    saveState();
    renderStats();
    showToast('Sıfırlandı');
  });

  // Boot: load all available categories (so combined stats & counts work seamlessly)
  async function boot() {
    const avail = CATEGORIES.filter((c) => c.available);
    try {
      await Promise.all(avail.map((c) => loadCategoryData(c.id).catch(() => [])));
    } catch (_) {}
    switchView('home');
  }

  boot();
})();
