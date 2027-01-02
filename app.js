const state = {
  index: null,
  lesson: null,
  tier: "basic",
  remainingSeconds: 15 * 60,
  timerId: null,
  endTime: null,
  database: null,
  phase2StartedAt: null,
  phase2CompletionTimer: null,
  quizAnswered: new Set(),
  currentSentence: null,
  currentSentenceButton: null,
  utteranceRate: 1,
  translationVisible: false,
  placementQuestions: null,
  placement: null,
  userLevel: null,
  memberId: "default",
  members: ["default"],
  recallRevealed: new Set(),
  interests: [],
  dictionarySearchId: 0,
};

const $ = (selector) => document.querySelector(selector);
const DAY_MS = 24 * 60 * 60 * 1000;
const MEMBERS_KEY = "daily15-members";
const ACTIVE_MEMBER_KEY = "daily15-current-member";
const PLACEMENT_BANDS = ["A2", "B1", "B2", "C1"];
const PLACEMENT_QUESTION_COUNT = 12;
const PLACEMENT_BANK_SIZE = 40;
const PLACEMENT_QUESTIONS_PER_BAND = 10;
const PLACEMENT_QUESTION_TYPES = new Set([
  "main_idea",
  "detail",
  "inference",
  "vocabulary",
]);
const PERSONAL_LEVELS = ["A2", "A2+", "B1", "B1+", "B2", "C1"];
const INTEREST_OPTIONS = [
  { id: "technology", label: "科技與 AI" },
  { id: "work", label: "工作與職場" },
  { id: "social", label: "社會與時事" },
  { id: "health", label: "健康與生活" },
  { id: "environment", label: "環境與永續" },
];

function showToast(message) {
  const toast = $("#statusToast");
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(showToast.timeoutId);
  showToast.timeoutId = setTimeout(() => toast.classList.remove("visible"), 2200);
}

async function fetchJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function tierForLevel(level) {
  if (["A2", "A2+", "B1"].includes(level)) return "basic";
  if (["B1+", "B2"].includes(level)) return "intermediate";
  return "advanced";
}

const INTEREST_KEYWORDS = {
  technology: ["ai", "technology", "app", "apps", "software", "robot", "digital", "meta", "anthropic", "instagram", "whatsapp"],
  work: ["worker", "workers", "company", "repair", "job", "workplace", "business", "craft"],
  social: ["protest", "strike", "state", "states", "challenge", "lawsuit", "safety", "risk", "san francisco", "ofcom"],
  health: ["health", "hunger", "infection", "medical", "immune", "outage"],
  environment: ["environment", "climate", "energy", "solar", "craft", "sustainable"],
};

function lessonMatchesInterest(lesson, interest) {
  const category = String(lesson.category || "").toLowerCase();
  if (category === interest) return true;
  const text = `${category} ${lesson.title || ""}`.toLowerCase();
  return (INTEREST_KEYWORDS[interest] || []).some((keyword) => text.includes(keyword));
}

function lessonInterestScore(lesson) {
  const text = `${lesson.category || ""} ${lesson.title || ""}`.toLowerCase();
  const category = String(lesson.category || "").toLowerCase();
  return state.interests.reduce((score, interest) => {
    const keywords = INTEREST_KEYWORDS[interest] || [];
    return score
      + (category === interest ? 1 : 0)
      + keywords.filter((keyword) => text.includes(keyword)).length;
  }, 0);
}

function dailyInterestForDate(interests, date = new Date()) {
  if (!interests.length) return null;
  const localDay = Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
  );
  return interests[localDay % interests.length];
}

function getPreferredLessonEntry() {
  if (!state.index?.lessons?.length) throw new Error("找不到可用教材。");
  if (!state.interests.length) return state.index.lessons[0];
  const dailyInterest = dailyInterestForDate(state.interests);
  const matchingLessons = state.index.lessons
    .filter((lesson) => lessonMatchesInterest(lesson, dailyInterest))
    .sort((left, right) => String(right.date).localeCompare(String(left.date)));
  if (matchingLessons.length) return matchingLessons[0];

  return [...state.index.lessons]
    .sort((left, right) => {
      const scoreDiff = lessonInterestScore(right) - lessonInterestScore(left);
      if (scoreDiff !== 0) return scoreDiff;
      return String(right.date).localeCompare(String(left.date));
    })[0];
}

function levelStorageKey(memberId = state.memberId) {
  return `daily15-level-${memberId}`;
}

function levelUpdatedAtKey(memberId = state.memberId) {
  return `daily15-level-updated-${memberId}`;
}

function draftStorageKey(lessonId, memberId = state.memberId) {
  return `daily15-draft-${memberId}-${lessonId}`;
}

function draftUpdatedAtKey(lessonId, memberId = state.memberId) {
  return `daily15-draft-updated-${memberId}-${lessonId}`;
}

function completionStorageKey(lessonId, memberId = state.memberId) {
  return `daily15-completed-${memberId}-${lessonId}`;
}

function interestStorageKey(memberId = state.memberId) {
  return `daily15-interests-${memberId}`;
}

function getInterests() {
  try {
    const stored = JSON.parse(localStorage.getItem(interestStorageKey()) || "[]");
    return Array.isArray(stored)
      ? stored.filter((interest) =>
        INTEREST_OPTIONS.some((option) => option.id === interest)
      )
      : [];
  } catch {
    return [];
  }
}

function saveInterests(interests) {
  const valid = interests.filter((interest) =>
    INTEREST_OPTIONS.some((option) => option.id === interest)
  );
  state.interests = valid;
  localStorage.setItem(interestStorageKey(), JSON.stringify(valid));
}

function productionStorageKey(lessonId, memberId = state.memberId) {
  return `daily15-production-${memberId}-${lessonId}`;
}

function getProductionProgress() {
  if (!state.lesson) return {};
  try {
    const stored = JSON.parse(localStorage.getItem(productionStorageKey(state.lesson.lesson_id)) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function saveProductionProgress(progress) {
  if (!state.lesson) return;
  localStorage.setItem(productionStorageKey(state.lesson.lesson_id), JSON.stringify(progress));
}

function shadowingStorageKey(lessonId, memberId = state.memberId) {
  return `daily15-shadowing-${memberId}-${lessonId}`;
}

function getShadowingProgress() {
  if (!state.lesson) return {};
  try {
    const stored = JSON.parse(localStorage.getItem(shadowingStorageKey(state.lesson.lesson_id)) || "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
}

function saveShadowingProgress(progress) {
  if (!state.lesson) return;
  localStorage.setItem(shadowingStorageKey(state.lesson.lesson_id), JSON.stringify(progress));
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function srsReviewStorageKey(memberId = state.memberId, dateKey = localDateKey()) {
  return `daily15-srs-review-${memberId}-${dateKey}`;
}

function getReviewedTodayWords() {
  try {
    const stored = JSON.parse(localStorage.getItem(srsReviewStorageKey()) || "[]");
    return new Set(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set();
  }
}

function recordSrsReview(word) {
  const reviewed = getReviewedTodayWords();
  reviewed.add(word.trim().toLowerCase());
  localStorage.setItem(srsReviewStorageKey(), JSON.stringify([...reviewed]));
}

function weeklyReviewStorageKey(memberId = state.memberId) {
  return `daily15-weekly-review-${memberId}`;
}

function wrongQuizStorageKey(memberId = state.memberId) {
  return `daily15-wrong-quiz-${memberId}`;
}

function quizHistoryStorageKey(memberId = state.memberId) {
  return `daily15-quiz-history-${memberId}`;
}

function recordQuizAnswer(questionKey, correct) {
  try {
    const stored = JSON.parse(localStorage.getItem(quizHistoryStorageKey()) || "{}");
    const entry = stored[questionKey] || { correct: 0, wrong: 0 };
    entry.correct = (entry.correct || 0) + (correct ? 1 : 0);
    entry.wrong = (entry.wrong || 0) + (correct ? 0 : 1);
    entry.updatedAt = new Date().toISOString();
    stored[questionKey] = entry;
    localStorage.setItem(quizHistoryStorageKey(), JSON.stringify(stored));
  } catch {
    // Ignore malformed local quiz history.
  }
}

function recordWrongQuiz(questionKey, question, answerIndex) {
  try {
    const stored = JSON.parse(localStorage.getItem(wrongQuizStorageKey()) || "{}");
    stored[questionKey] = {
      question: question.question,
      options: question.options,
      answerIndex,
      lessonId: state.lesson.lesson_id,
      wrongCount: (stored[questionKey]?.wrongCount || 0) + 1,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(wrongQuizStorageKey(), JSON.stringify(stored));
  } catch {
    // Ignore malformed local wrong-answer history.
  }
}

function clearWrongQuiz(questionKey) {
  try {
    const stored = JSON.parse(localStorage.getItem(wrongQuizStorageKey()) || "{}");
    delete stored[questionKey];
    localStorage.setItem(wrongQuizStorageKey(), JSON.stringify(stored));
  } catch {
    // Ignore malformed local wrong-answer history.
  }
}

function recordWeakReview(word, grade) {
  try {
    const stored = JSON.parse(localStorage.getItem(weeklyReviewStorageKey()) || "{}");
    const weakWords = stored.weakWords && typeof stored.weakWords === "object"
      ? stored.weakWords
      : {};
    const key = word.trim().toLowerCase();
    const entry = weakWords[key] || { count: 0, again: 0, hard: 0 };
    entry.count = (entry.count || 0) + 1;
    if (grade === "again") entry.again = (entry.again || 0) + 1;
    if (grade === "hard") entry.hard = (entry.hard || 0) + 1;
    entry.updatedAt = new Date().toISOString();
    weakWords[key] = entry;
    localStorage.setItem(weeklyReviewStorageKey(), JSON.stringify({
      weakWords,
      updatedAt: new Date().toISOString(),
    }));
  } catch {
    // Ignore malformed local weak-word history.
  }
}

function getSrsStreak() {
  const completedDates = new Set();
  const prefix = `daily15-srs-review-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(prefix)) {
      try {
        const words = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(words) && words.length) {
          completedDates.add(key.slice(prefix.length));
        }
      } catch {
        // Ignore malformed local review history.
      }
    }
  }

  let streak = 0;
  const cursor = new Date();
  if (!completedDates.has(localDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (completedDates.has(localDateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function normalizeMemberSlug(value) {
  const slug = String(value)
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) throw new Error("請輸入有效的成員名稱。");
  if (Array.from(slug).length > 40) throw new Error("成員代號最多 40 個字元。");
  return slug;
}

function loadMemberProfiles() {
  const storedMembers = localStorage.getItem(MEMBERS_KEY);
  const parsedMembers = storedMembers ? JSON.parse(storedMembers) : ["default"];
  if (!Array.isArray(parsedMembers)) {
    throw new Error("本機成員清單格式錯誤，請清除無效的成員設定後重試。");
  }
  const normalized = parsedMembers.map(normalizeMemberSlug);
  state.members = ["default", ...new Set(normalized.filter((member) => member !== "default"))]
    .slice(0, 50);

  const storedActive = localStorage.getItem(ACTIVE_MEMBER_KEY) || "default";
  const active = normalizeMemberSlug(storedActive);
  state.memberId = state.members.includes(active) ? active : "default";
  state.interests = getInterests();
  localStorage.setItem(MEMBERS_KEY, JSON.stringify(state.members));
  localStorage.setItem(ACTIVE_MEMBER_KEY, state.memberId);
  renderMemberControls();
}

function renderMemberControls() {
  $("#profileButton").textContent = `成員：${state.memberId}`;
  $("#memberSelect").innerHTML = state.members
    .map((member) => `<option value="${escapeHtml(member)}">${escapeHtml(member)}</option>`)
    .join("");
  $("#memberSelect").value = state.memberId;
}

async function switchMember(memberId) {
  const normalized = normalizeMemberSlug(memberId);
  if (!state.members.includes(normalized)) {
    throw new Error("找不到這個成員，請先新增成員。");
  }
  localStorage.setItem(ACTIVE_MEMBER_KEY, normalized);
  state.memberId = normalized;
  state.interests = getInterests();
  state.userLevel = localStorage.getItem(levelStorageKey()) || null;
  if (state.userLevel && !PERSONAL_LEVELS.includes(state.userLevel)) {
    state.userLevel = null;
  }
  $("#levelBadge").textContent = state.userLevel ? `閱讀估級 ${state.userLevel}` : "尚未估級";
  renderMemberControls();
  await loadLesson(state.userLevel ? tierForLevel(state.userLevel) : "basic");
  $("#profileDialog").close();
}

async function createMember() {
  const slug = normalizeMemberSlug($("#newMemberName").value);
  const exists = state.members.includes(slug);
  if (!exists && state.members.length >= 50) {
    throw new Error("成員數已達 50 位上限。");
  }
  if (!exists) {
    const updatedMembers = [...state.members, slug];
    localStorage.setItem(MEMBERS_KEY, JSON.stringify(updatedMembers));
    state.members = updatedMembers;
  }
  $("#newMemberName").value = "";
  renderMemberControls();
  await switchMember(slug);
}

async function loadLesson(tier = state.tier) {
  window.speechSynthesis?.cancel();
  $("#selectionDictionaryPopup").hidden = true;
  state.currentSentence = null;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = null;
  state.translationVisible = false;
  state.recallRevealed.clear();
  $("#translationButton").classList.remove("active");
  $("#translationButton").setAttribute("aria-pressed", "false");
  $("#translationButton").textContent = "逐句對照翻譯";
  $("#glossarySearch").value = "";
  $("#glossarySearchHint").textContent = "";
  $("#glossaryLookupResult").hidden = true;
  $("#glossaryLookupResult").replaceChildren();
  state.dictionarySearchId += 1;
  state.tier = tier;
  const lessonEntry = getPreferredLessonEntry();
  const tierPath = lessonEntry.tiers[tier];
  state.lesson = await fetchJson(`./${tierPath}`);
  state.phase2StartedAt = null;
  state.quizAnswered.clear();
  clearTimeout(state.phase2CompletionTimer);
  $("#lessonCompletion").textContent = "";
  document.title = `${state.lesson.title} | Daily15 English`;
  $("#lessonTitle").textContent = state.lesson.title;
  $("#lessonDate").textContent = state.lesson.date;
  $("#wordCount").textContent = `${state.lesson.word_count} words`;
  document.querySelectorAll(".tier-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.tier === tier);
  });
  await renderVocabulary();
  renderArticle();
  renderGlossary();
  renderQuiz();
  renderProductionPractice();
  renderDiscussion();
  showToast(`${state.lesson.target_cefr} 教材已載入`);
}

function openSrsDatabase() {
  if (state.database) return Promise.resolve(state.database);
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("此瀏覽器不支援 IndexedDB，無法保存複習字庫。"));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("daily15-learning", 2);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("srs")) {
        const store = database.createObjectStore("srs", { keyPath: "id" });
        store.createIndex("memberId", "memberId", { unique: false });
      }
      if (!database.objectStoreNames.contains("dictionary")) {
        database.createObjectStore("dictionary", { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      state.database = request.result;
      state.database.onversionchange = () => state.database.close();
      resolve(state.database);
    };
    request.onerror = () => reject(request.error || new Error("無法開啟複習字庫。"));
  });
}

function readCachedDictionaryEntry(word) {
  return openSrsDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction("dictionary", "readwrite");
    const store = transaction.objectStore("dictionary");
    const request = store.get(normalizeDictionaryTerm(word));
    let result = null;

    request.onsuccess = () => {
      result = request.result || null;
      if (result) {
        result.lastUsedAt = Date.now();
        store.put(result);
      }
    };
    request.onerror = () => reject(request.error || new Error("無法讀取離線字典快取。"));
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("離線字典快取讀取失敗。"));
    transaction.onabort = () => reject(transaction.error || new Error("離線字典快取讀取已取消。"));
  }));
}

function saveCachedDictionaryEntry(entry) {
  return openSrsDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction("dictionary", "readwrite");
    const store = transaction.objectStore("dictionary");
    const now = Date.now();
    store.put({
      ...entry,
      id: normalizeDictionaryTerm(entry.queryWord),
      cachedAt: now,
      lastUsedAt: now,
    });
    const request = store.getAll();
    request.onsuccess = () => {
      const entries = request.result.sort(
        (left, right) => (left.lastUsedAt || left.cachedAt) - (right.lastUsedAt || right.cachedAt)
      );
      entries.slice(0, Math.max(0, entries.length - 500))
        .forEach((cachedEntry) => store.delete(cachedEntry.id));
    };
    request.onerror = () => reject(request.error || new Error("無法整理離線字典快取。"));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("無法儲存離線字典快取。"));
    transaction.onabort = () => reject(transaction.error || new Error("離線字典快取儲存已取消。"));
  }));
}

async function getSrsCards() {
  const database = await openSrsDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("srs", "readonly");
    const request = transaction.objectStore("srs").index("memberId").getAll(state.memberId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("無法讀取複習字庫。"));
  });
}

async function saveSrsCard(card) {
  return saveSrsCards([card]);
}

async function saveSrsCards(cards) {
  if (!cards.length) return;
  const database = await openSrsDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("srs", "readwrite");
    const store = transaction.objectStore("srs");
    cards.forEach((card) => store.put(card));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("無法儲存複習單字。"));
    transaction.onabort = () => reject(transaction.error || new Error("複習單字儲存已取消。"));
  });
}

function srsCardId(word) {
  return `${state.memberId}:${word.trim().toLowerCase()}`;
}

async function renderVocabulary() {
  const container = $("#vocabularyGrid");
  const status = $("#srsStatus");
  try {
    const now = Date.now();
    const memberCards = (await getSrsCards())
      .filter((card) => card.memberId === state.memberId);
    const allDueCards = memberCards
      .filter((card) => !card.mastered && card.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt);
    const dueCards = allDueCards.slice(0, 8);
    const reviewedToday = getReviewedTodayWords();
    const masteredCount = memberCards.filter((card) => card.mastered).length;
    const remainingToday = Math.max(
      allDueCards.length - reviewedToday.size,
      0
    );

    container.innerHTML = dueCards.map((card) => `
      <article class="vocab-card">
        <strong>${escapeHtml(card.word)}</strong>
        <p class="recall-prompt">先回想中文意思，再查看答案。</p>
        <div class="vocab-pronounce-actions">
          <button class="vocab-pronounce secondary-button" type="button" data-pronounce-word="${escapeHtml(card.word)}">🔊 唸單字</button>
          ${card.example ? `<button class="vocab-pronounce secondary-button" type="button" data-pronounce-example="${escapeHtml(card.example)}">🔊 唸例句</button>` : ""}
        </div>
        <button class="secondary-button recall-reveal" type="button" data-reveal-word="${escapeHtml(card.word)}">看答案</button>
        <div class="recall-answer" data-answer-word="${escapeHtml(card.word)}" hidden>
          <em>${escapeHtml(card.ipa)} · ${escapeHtml(card.pos)}</em>
          <p><strong>${escapeHtml(card.meaning_zh)}</strong><br>${escapeHtml(card.example || "")}</p>
        </div>
        <div class="srs-actions">
          <button class="secondary-button" type="button" data-grade="again" data-word="${escapeHtml(card.word)}" disabled>不認識</button>
          <button class="secondary-button" type="button" data-grade="hard" data-word="${escapeHtml(card.word)}" disabled>模糊</button>
          <button class="primary-button" type="button" data-grade="easy" data-word="${escapeHtml(card.word)}" disabled>熟練</button>
        </div>
      </article>
    `).join("");

    $("#srsProgress").innerHTML = `
      <div><strong>${reviewedToday.size}</strong><span>今日已複習</span></div>
      <div><strong>${remainingToday}</strong><span>今日待複習</span></div>
      <div><strong>${masteredCount}</strong><span>已掌握</span></div>
      <div><strong>${getSrsStreak()}</strong><span>連續天數</span></div>
    `;

    status.textContent = dueCards.length
      ? `今日顯示 ${dueCards.length} 張到期卡片（最多 8 張）；今日剩餘 ${remainingToday} 張待複習，依逾期時間排序。`
      : "目前沒有到期單字；完成精讀後，今日重點單字會加入複習字庫。";

    container.querySelectorAll("[data-reveal-word]").forEach((button) => {
      button.addEventListener("click", () => {
        const word = button.dataset.revealWord;
        const card = button.closest(".vocab-card");
        card.querySelector(".recall-answer").hidden = false;
        card.querySelectorAll("[data-grade]").forEach((gradeButton) => {
          gradeButton.disabled = false;
        });
        button.hidden = true;
        state.recallRevealed.add(word.toLowerCase());
      });
    });

    container.querySelectorAll("[data-grade]").forEach((button) => {
      button.addEventListener("click", () =>
        gradeSrsCard(button.dataset.word, button.dataset.grade).catch(handleStorageError)
      );
    });
    container.querySelectorAll("[data-pronounce-word]").forEach((button) => {
      button.addEventListener("click", () => speakWord(button.dataset.pronounceWord));
    });
    container.querySelectorAll("[data-pronounce-example]").forEach((button) => {
      button.addEventListener("click", () => {
        speakText(button.dataset.pronounceExample, null, state.utteranceRate);
      });
    });
  } catch (error) {
    container.replaceChildren();
    status.textContent = "複習字庫載入失敗，請確認瀏覽器儲存空間可用。";
    handleStorageError(error);
  }
}

async function gradeSrsCard(word, grade) {
  const id = srsCardId(word);
  const card = (await getSrsCards()).find((item) => item.id === id);
  if (!card) throw new Error(`找不到複習單字：${word}`);

  if (grade === "again" || grade === "hard") {
    recordWeakReview(word, grade);
  }

  if (grade === "again") {
    card.intervalDays = 1;
    card.successfulReviews = 0;
    card.mastered = false;
  } else if (grade === "hard") {
    card.intervalDays = 3;
    card.successfulReviews = 0;
    card.mastered = false;
  } else if (grade === "easy") {
    if (card.successfulReviews >= 2) {
      card.mastered = true;
    } else {
      card.intervalDays = card.successfulReviews === 0 ? 7 : 21;
      card.successfulReviews += 1;
    }
  } else {
    throw new Error(`無效的複習評分：${grade}`);
  }

  card.dueAt = Date.now() + card.intervalDays * DAY_MS;
  card.updatedAt = Date.now();
  recordSrsReview(card.word);
  await saveSrsCard(card);
  await renderVocabulary();
  showToast(card.mastered ? `${card.word} 已標記為掌握` : `${card.word} 已排入 ${card.intervalDays} 天後複習`);
}

async function addToSrs(item) {
  const id = srsCardId(item.word);
  const cards = await getSrsCards();
  if (cards.some((card) => card.id === id)) {
    showToast(`${item.word} 已在複習字庫`);
    return;
  }
  await saveSrsCard({
    id,
    memberId: state.memberId,
    word: item.word,
    pos: item.pos,
    ipa: item.ipa,
    meaning_zh: item.meaning_zh,
    example: item.example || "",
    dueAt: Date.now(),
    intervalDays: 0,
    successfulReviews: 0,
    mastered: false,
    updatedAt: Date.now(),
  });
  await renderVocabulary();
  showToast(`${item.word} 已加入複習字庫`);
}

async function addCoreWordsToSrs() {
  const completionKey = completionStorageKey(state.lesson.lesson_id);
  const legacyCompletionKey = `daily15-completed-${state.lesson.lesson_id}`;
  if (
    localStorage.getItem(completionKey)
    || (state.memberId === "default" && localStorage.getItem(legacyCompletionKey))
  ) {
    $("#lessonCompletion").textContent = "本篇已完成；重讀不會重複計算或新增單字。";
    return;
  }
  for (const item of state.lesson.vocabulary) {
    const id = srsCardId(item.word);
    const cards = await getSrsCards();
    if (!cards.some((card) => card.id === id)) {
      await saveSrsCard({
        id,
        memberId: state.memberId,
        word: item.word,
        pos: item.pos,
        ipa: item.ipa,
        meaning_zh: item.meaning_zh,
        example: item.example,
        dueAt: Date.now(),
        intervalDays: 0,
        successfulReviews: 0,
        mastered: false,
        updatedAt: Date.now(),
      });
    }
  }
  localStorage.setItem(completionKey, new Date().toISOString());
  $("#lessonCompletion").textContent = "閱讀完成！5 個重點單字已加入複習字庫。";
  await renderVocabulary();
}

function handleStorageError(error) {
  console.error(error);
  showToast(error.message || "複習資料儲存失敗");
}

function checkPhase2Completion() {
  if (state.quizAnswered.size < 2 || !state.phase2StartedAt) return;
  const elapsed = Date.now() - state.phase2StartedAt;
  if (elapsed < 60_000) {
    $("#lessonCompletion").textContent = `請再停留 ${Math.ceil((60_000 - elapsed) / 1000)} 秒，完成閱讀。`;
    clearTimeout(state.phase2CompletionTimer);
    state.phase2CompletionTimer = setTimeout(
      () => addCoreWordsToSrs().catch(handleStorageError),
      60_000 - elapsed
    );
    return;
  }
  addCoreWordsToSrs().catch(handleStorageError);
}

function renderArticle() {
  const sentences = state.lesson.sentences || [];
  const articleText = $("#articleText");
  const progress = $("#shadowingProgress");
  progress.hidden = !state.translationVisible;
  articleText.classList.toggle("sentence-mode", state.translationVisible);

  if (!sentences.length) {
    articleText.textContent = "目前教材沒有文章內容。";
    progress.replaceChildren();
    return;
  }

  const paragraphs = new Map();
  sentences.forEach((sentence, index) => {
    if (!paragraphs.has(sentence.paragraph_index)) paragraphs.set(sentence.paragraph_index, []);
    paragraphs.get(sentence.paragraph_index).push({ sentence, index });
  });

  if (!state.translationVisible) {
    articleText.innerHTML = [...paragraphs.values()]
      .map((paragraph) => `<p>${paragraph.map(({ sentence }) => escapeHtml(sentence.text)).join(" ")}</p>`)
      .join("");
    return;
  }

  const shadowing = getShadowingProgress();
  const completedCount = sentences.filter((sentence) =>
    shadowing[String(sentence.id)]?.completed
  ).length;

  articleText.innerHTML = [...paragraphs.values()]
    .map((paragraph) => `<p>${paragraph.map(({ sentence, index }) => `
      <span class="sentence-row">
        <span class="sentence-line">
          <span class="sentence-text">${escapeHtml(sentence.text)}</span>
          <button class="sentence-button" type="button" data-sentence-index="${index}" aria-label="朗讀第 ${index + 1} 句" title="朗讀句子">🔊</button>
        </span>
        ${sentence.translation_zh ? `<span class="sentence-translation">${escapeHtml(sentence.translation_zh)}</span>` : ""}
        <span class="sentence-shadowing">
          <button class="sentence-complete secondary-button" type="button" data-shadowing-index="${index}" ${shadowing[String(sentence.id)]?.completed ? "disabled" : ""}>
            ${shadowing[String(sentence.id)]?.completed ? "✓ 已完成跟讀" : "完成跟讀"}
          </button>
          <span class="sentence-practice-count">練習 ${shadowing[String(sentence.id)]?.practices || 0} 次</span>
        </span>
      </span>
    `).join(" ")}</p>`)
    .join("");
  progress.innerHTML = `
    <strong>${completedCount} / ${sentences.length}</strong>
    <span>句已完成跟讀</span>
  `;
  progress.classList.toggle("complete", completedCount === sentences.length);
  articleText.querySelectorAll(".sentence-button").forEach((button) => {
    const index = Number(button.dataset.sentenceIndex);
    button.addEventListener("click", () => speakSentence(sentences[index].text, button));
  });
  articleText.querySelectorAll("[data-shadowing-index]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.shadowingIndex);
      completeShadowingSentence(sentences[index].id);
    });
  });
}

function recordSentencePractice(sentenceId) {
  const progress = getShadowingProgress();
  const key = String(sentenceId);
  const entry = progress[key] || { practices: 0, completed: false };
  entry.practices = (entry.practices || 0) + 1;
  progress[key] = entry;
  saveShadowingProgress(progress);
  const row = document.querySelector(`[data-sentence-index="${state.lesson.sentences.findIndex((sentence) => sentence.id === sentenceId)}"]`)?.closest(".sentence-row");
  if (row) {
    row.querySelector(".sentence-practice-count").textContent = `練習 ${entry.practices} 次`;
  }
}

function completeShadowingSentence(sentenceId) {
  const progress = getShadowingProgress();
  const key = String(sentenceId);
  const entry = progress[key] || { practices: 0, completed: false };
  if (!entry.practices) {
    showToast("請先朗讀或跟讀這一句，再標記完成");
    return;
  }
  entry.completed = true;
  entry.completedAt = new Date().toISOString();
  progress[key] = entry;
  saveShadowingProgress(progress);
  renderArticle();
  const completedCount = state.lesson.sentences.filter((sentence) =>
    progress[String(sentence.id)]?.completed
  ).length;
  showToast(completedCount === state.lesson.sentences.length
    ? "整篇逐句跟讀已完成！"
    : `已完成跟讀：${completedCount}/${state.lesson.sentences.length} 句`);
}

function normalizeDictionaryTerm(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function dictionaryTermVariants(value) {
  const normalized = normalizeDictionaryTerm(value);
  const variants = new Set([normalized]);
  const words = normalized.split(" ");
  const lastWord = words.pop();
  if (!lastWord) return variants;

  const addVariant = (word) => variants.add([...words, word].join(" "));
  const invariantWords = new Set(["news", "series", "species"]);
  if (!invariantWords.has(lastWord) && /ies$/.test(lastWord) && lastWord.length > 3) {
    addVariant(`${lastWord.slice(0, -3)}y`);
  } else if (!invariantWords.has(lastWord) && /(ches|shes|xes|zes|sses)$/.test(lastWord)) {
    addVariant(lastWord.slice(0, -2));
  } else if (!invariantWords.has(lastWord) && /[^s]s$/.test(lastWord) && lastWord.length > 3) {
    addVariant(lastWord.slice(0, -1));
  }
  if (/ied$/.test(lastWord) && lastWord.length > 4) {
    addVariant(`${lastWord.slice(0, -3)}y`);
  } else if (/ed$/.test(lastWord) && lastWord.length > 3) {
    addVariant(lastWord.slice(0, -2));
    addVariant(lastWord.slice(0, -1));
  }
  if (/ing$/.test(lastWord) && lastWord.length > 5) {
    addVariant(lastWord.slice(0, -3));
    addVariant(`${lastWord.slice(0, -3)}e`);
  }
  return variants;
}

function findArticleSentence(word) {
  const escaped = word.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
  if (!escaped) return null;
  const pattern = new RegExp(`\\b${escaped}\\b`, "i");
  return state.lesson.sentences?.find((sentence) => pattern.test(sentence.text)) || null;
}

function findArticleExample(word) {
  return findArticleSentence(word)?.text || "";
}

function renderOfflineGlossaryEntry(searchTerm, glossaryEntry, vocabularyEntry, container = $("#glossaryLookupResult")) {
  const entry = glossaryEntry || vocabularyEntry;
  const word = entry?.word || searchTerm.trim();
  const generatedExample = glossaryEntry?.example || vocabularyEntry?.example || "";
  const example = generatedExample
    || findArticleExample(searchTerm)
    || findArticleExample(word);
  const exampleLabel = generatedExample ? "課程 AI 例句" : "文章例句";
  const collocations = Array.isArray(glossaryEntry?.collocations)
    ? glossaryEntry.collocations.filter((item) => typeof item === "string" && item.trim())
    : [];

  container.hidden = false;
  container.innerHTML = `
    <strong>${escapeHtml(word)}</strong>
    ${entry?.ipa || entry?.pos ? `<span> · ${escapeHtml(entry.ipa || "")} · ${escapeHtml(entry.pos || "")}</span>` : ""}
    ${entry?.meaning_zh ? `<p><strong>字典解釋：</strong>${escapeHtml(entry.meaning_zh)}</p>` : ""}
    ${glossaryEntry?.usage_zh ? `<p><strong>用法：</strong>${escapeHtml(glossaryEntry.usage_zh)}</p>` : ""}
    ${collocations.length ? `<p><strong>常見搭配：</strong>${collocations.map(escapeHtml).join("；")}</p>` : ""}
    ${example ? `<p><strong>${exampleLabel}：</strong><br>${escapeHtml(example)}</p>` : ""}
    <button id="pronounceLookupWord" class="secondary-button" type="button">🔊 唸單字</button>
    ${example ? `<button id="pronounceLookupExample" class="secondary-button" type="button">🔊 唸例句</button>` : ""}
    <button id="collectLookupWord" class="secondary-button" type="button">收藏單字</button>
  `;
  container.querySelector("#pronounceLookupWord")?.addEventListener("click", () => speakWord(word));
  if (example) {
    container.querySelector("#pronounceLookupExample")?.addEventListener("click", () => {
      speakText(example, null, state.utteranceRate);
    });
  }
  container.querySelector("#collectLookupWord")?.addEventListener("click", () =>
    addToSrs(entry).catch(handleStorageError)
  );
  if (container === $("#selectionDictionaryResult")) {
    positionSelectionDictionaryPopup(window.getSelection());
  }
}

function safeHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : "";
  } catch {
    return "";
  }
}

function renderOnlineDictionaryEntry(entry, options = {}) {
  const dictionaryExamples = entry.definitions.filter((item) => item.example);
  const articleExample = dictionaryExamples.length
    ? ""
    : findArticleExample(entry.queryWord) || findArticleExample(entry.word);
  const sourceLinks = (entry.sourceUrls || [])
    .map((sourceUrl) => safeHttpsUrl(sourceUrl))
    .filter(Boolean)
    .map((sourceUrl) => `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer">Wiktionary</a>`);
  const licenseUrl = safeHttpsUrl(entry.license?.url);
  const synonyms = [...new Set(entry.definitions.flatMap((item) => item.synonyms || []))]
    .filter(Boolean)
    .slice(0, 8);

  const example = dictionaryExamples[0]?.example || articleExample;
  const container = options.container || $("#glossaryLookupResult");
  container.hidden = false;
  container.innerHTML = `
    <strong>${escapeHtml(entry.word)}</strong>
    ${entry.phonetic ? `<span> · ${escapeHtml(entry.phonetic)}</span>` : ""}
    ${entry.definitions.map((item) => `
      <section class="dictionary-definition">
        <p><strong>${escapeHtml(item.partOfSpeech || "詞義")}：</strong>${escapeHtml(item.definition)}</p>
        ${item.meaning_zh ? `<p><strong>參考中譯：</strong>${escapeHtml(item.meaning_zh)}</p>` : ""}
        ${item.example ? `<p><strong>字典例句：</strong><br>${escapeHtml(item.example)}</p>` : ""}
      </section>
    `).join("")}
    ${synonyms.length ? `<p><strong>同義詞：</strong>${synonyms.map(escapeHtml).join("、")}</p>` : ""}
    ${articleExample ? `<p><strong>文章例句：</strong><br>${escapeHtml(articleExample)}</p>` : ""}
    ${entry.translationWarning ? `<small>部分中文參考翻譯暫時無法取得，以上保留英文原義供參考。</small>` : ""}
    <footer class="dictionary-source">
      <span>字典資料：</span>
      ${sourceLinks.length ? sourceLinks.join("、") : `<a href="https://dictionaryapi.dev/" target="_blank" rel="noopener noreferrer">Free Dictionary API</a>`}
      ${entry.license?.name && licenseUrl ? ` · <a href="${escapeHtml(licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.license.name)}</a>` : ""}
      <br><span>中譯參考：<a href="https://mymemory.translated.net/" target="_blank" rel="noopener noreferrer">MyMemory</a></span>
      ${options.cacheWarning ? `<br><span>${escapeHtml(options.cacheWarning)}</span>` : ""}
      ${options.cached ? `<br><span>此結果已儲存在本機，可供離線查閱。</span>` : ""}
    </footer>
    <button id="pronounceLookupWord" class="secondary-button" type="button">🔊 唸單字</button>
    ${example ? `<button id="pronounceLookupExample" class="secondary-button" type="button">🔊 唸例句</button>` : ""}
    <button id="collectLookupWord" class="secondary-button" type="button">收藏單字</button>
  `;
  container.querySelector("#pronounceLookupWord")?.addEventListener("click", () => speakWord(entry.word));
  if (example) {
    container.querySelector("#pronounceLookupExample")?.addEventListener("click", () =>
      speakText(example, null, state.utteranceRate)
    );
  }
  container.querySelector("#collectLookupWord")?.addEventListener("click", () =>
    addToSrs(dictionaryEntryForSrs(entry)).catch(handleStorageError)
  );
  if (container === $("#selectionDictionaryResult")) {
    positionSelectionDictionaryPopup(window.getSelection());
  }
}

function dictionaryEntryForSrs(entry) {
  const definition = entry.definitions?.[0];
  return {
    word: entry.word || entry.queryWord,
    pos: definition?.partOfSpeech || "",
    ipa: entry.phonetic || "",
    meaning_zh: definition?.meaning_zh || `英文解釋：${definition?.definition || ""}`,
    example: definition?.example || findArticleExample(entry.queryWord || entry.word),
  };
}

function renderUnlistedWord(searchTerm, message, container = $("#glossaryLookupResult")) {
  const articleExample = findArticleExample(searchTerm);
  container.hidden = false;
  container.innerHTML = `
    <strong>${escapeHtml(searchTerm)}</strong>
    <p>${escapeHtml(message)}</p>
    ${articleExample ? `<p><strong>文章例句：</strong><br>${escapeHtml(articleExample)}</p>` : ""}
  `;
  if (container === $("#selectionDictionaryResult")) {
    positionSelectionDictionaryPopup(window.getSelection());
  }
}

function fetchWithTimeout(url, timeoutMs = 2500) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { cache: "no-store", signal: controller.signal })
    .finally(() => clearTimeout(timeoutId));
}

async function fetchOnlineDictionaryEntry(word) {
  const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.toLowerCase())}`;
  const response = await fetchWithTimeout(url);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`英文字典服務回應 HTTP ${response.status}`);
  }

  const payload = await response.json();
  const record = Array.isArray(payload)
    ? payload.find((item) => normalizeDictionaryTerm(item.word) === normalizeDictionaryTerm(word))
      || payload[0]
    : null;
  if (!record || !Array.isArray(record.meanings)) return null;

  const definitions = record.meanings.flatMap((meaning) =>
    (meaning.definitions || []).map((item) => ({
      partOfSpeech: meaning.partOfSpeech || "",
      definition: typeof item.definition === "string" ? item.definition.trim() : "",
      example: typeof item.example === "string" ? item.example.trim() : "",
      synonyms: [...new Set([
        ...(meaning.synonyms || []),
        ...(item.synonyms || []),
      ])].filter((synonym) => typeof synonym === "string" && synonym.trim()).slice(0, 8),
      meaning_zh: "",
    }))
  ).filter((item) => item.definition).slice(0, 5);
  if (!definitions.length) return null;

  return {
    queryWord: word,
    word: typeof record.word === "string" ? record.word : word,
    phonetic: record.phonetic
      || record.phonetics?.find((item) => item.text)?.text
      || "",
    definitions,
    sourceUrls: Array.isArray(record.sourceUrls)
      ? record.sourceUrls.filter((item) => typeof item === "string")
      : [],
    license: record.license && typeof record.license === "object"
      ? {
        name: typeof record.license.name === "string" ? record.license.name : "",
        url: typeof record.license.url === "string" ? record.license.url : "",
      }
      : null,
  };
}

async function translateDictionaryDefinition(definition) {
  if (new TextEncoder().encode(definition).length > 500) return "";
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", definition);
  url.searchParams.set("langpair", "en|zh-TW");
  const response = await fetchWithTimeout(url);
  if (!response.ok) {
    throw new Error(`中譯服務回應 HTTP ${response.status}`);
  }
  const result = await response.json();
  if (result.responseStatus !== 200) {
    throw new Error("中譯服務目前無法提供結果");
  }
  const match = Number(result.responseData?.match || 0);
  return match >= 0.8 && typeof result.responseData?.translatedText === "string"
    ? result.responseData.translatedText.trim()
    : "";
}

async function addChineseDictionaryTranslations(entry) {
  let translationWarning = entry.definitions.length > 3;
  for (const definition of entry.definitions.slice(0, 3)) {
    try {
      definition.meaning_zh = await translateDictionaryDefinition(definition.definition);
      if (!definition.meaning_zh) translationWarning = true;
    } catch (error) {
      console.error(error);
      translationWarning = true;
    }
  }
  entry.translationWarning = translationWarning;
}

async function showGlossaryEntry(searchTerm, options = {}) {
  const requestId = ++state.dictionarySearchId;
  const container = options.container || $("#glossaryLookupResult");
  const floatingLookup = Boolean(options.container);
  const searchVariants = dictionaryTermVariants(searchTerm);
  const matchesSearch = (value) => searchVariants.has(normalizeDictionaryTerm(value));
  const glossaryEntry = Object.entries(state.lesson.glossary || {})
    .find(([key, entry]) =>
      matchesSearch(key)
      || matchesSearch(entry.word)
    )?.[1];
  const vocabularyEntry = state.lesson.vocabulary?.find(
    (item) => matchesSearch(item.word)
  );
  const entry = glossaryEntry || vocabularyEntry;
  if (entry) {
    if (!floatingLookup) {
      const card = Array.from(document.querySelectorAll(".glossary-entry"))
        .find((item) => normalizeDictionaryTerm(item.dataset.word) === normalizeDictionaryTerm(entry.word));
      const explanation = card?.querySelector(".glossary-explanation");
      if (explanation) {
        explanation.open = true;
        card.scrollIntoView({ behavior: "smooth", block: "center" });
        container.hidden = true;
        $("#glossarySearchHint").textContent = `離線詞彙：${searchTerm}`;
        return;
      }
    }
    renderOfflineGlossaryEntry(searchTerm, glossaryEntry, vocabularyEntry, container);
    $("#glossarySearchHint").textContent = `離線詞彙：${searchTerm}`;
    return;
  }

  const queryWord = searchTerm.trim().replace(/^[^A-Za-z]+|[^A-Za-z'-]+$/g, "");
  if (!/^[A-Za-z]+(?:[-'][A-Za-z]+)*$/.test(queryWord)) {
    renderUnlistedWord(searchTerm, "本課離線詞彙未收錄此詞；線上字典目前支援單一英文單字查詢。", container);
    return;
  }

  renderUnlistedWord(searchTerm, "離線詞彙未收錄，正在連線查詢字典……", container);
  $("#glossarySearchHint").textContent = "將查詢單字送至線上英文字典；英文釋義會另取得參考中譯，結果快取於本機。";

  let cachedEntry = null;
  let cacheWarning = "";
  try {
    cachedEntry = await readCachedDictionaryEntry(queryWord);
  } catch (error) {
    console.error(error);
    cacheWarning = "本機快取無法使用，此次查詢結果可能無法離線保存。";
  }
  if (requestId !== state.dictionarySearchId) return;
  if (cachedEntry) {
    renderOnlineDictionaryEntry(cachedEntry, { cached: true, container });
    $("#glossarySearchHint").textContent = `離線字典快取：${queryWord}`;
    return;
  }

  let onlineEntry;
  try {
    onlineEntry = await fetchOnlineDictionaryEntry(queryWord);
  } catch (error) {
    console.error(error);
    if (requestId !== state.dictionarySearchId) return;
    renderUnlistedWord(searchTerm, `線上字典查詢失敗：${error.message}`, container);
    $("#glossarySearchHint").textContent = "查詢失敗；請確認網路後重試。";
    showToast("線上字典查詢失敗");
    return;
  }
  if (requestId !== state.dictionarySearchId) return;
  if (!onlineEntry) {
    renderUnlistedWord(searchTerm, "本課離線詞彙與線上字典都未收錄此字。", container);
    $("#glossarySearchHint").textContent = "沒有找到字典資料。";
    return;
  }

  await addChineseDictionaryTranslations(onlineEntry);
  if (requestId !== state.dictionarySearchId) return;
  try {
    await saveCachedDictionaryEntry(onlineEntry);
  } catch (error) {
    console.error(error);
    cacheWarning = "本次結果未能保存至本機，離線時無法查閱。";
  }
  if (requestId !== state.dictionarySearchId) return;
  renderOnlineDictionaryEntry(onlineEntry, { cacheWarning, container });
  $("#glossarySearchHint").textContent = cacheWarning
    ? "線上查詢完成，但無法儲存離線快取。"
    : `線上查詢完成並已快取：${queryWord}`;
}

function renderGlossary() {
  const entries = Object.entries(state.lesson.glossary || {});
  const coreWords = new Set((state.lesson.vocabulary || [])
    .map((item) => normalizeDictionaryTerm(item.word)));
  $("#glossarySectionLabel").textContent = `本課單字預習 · ${entries.length} 個`;
  $("#glossaryList").innerHTML = entries.map(([key, entry], index) => {
    const word = entry.word || key;
    const articleSentence = findArticleSentence(word);
    const example = articleSentence?.text || entry.example || "";
    const translation = articleSentence?.translation_zh || "";
    const isCoreWord = coreWords.has(normalizeDictionaryTerm(word));
    const collocations = Array.isArray(entry.collocations)
      ? entry.collocations.filter((item) => typeof item === "string" && item.trim())
      : [];
    const additionalExample = entry.example && entry.example !== example
      ? `<p><strong>課程例句：</strong>${escapeHtml(entry.example)}</p>`
      : "";

    return `
      <article class="glossary-entry${isCoreWord ? " core-vocabulary" : ""}" data-word="${escapeHtml(word)}">
        <div class="glossary-entry-heading">
          <span class="glossary-entry-number">${index + 1}</span>
          <h3 class="glossary-entry-title">
            <strong>${escapeHtml(word)}</strong>
            ${entry.ipa ? `<em>${escapeHtml(entry.ipa)}</em>` : ""}
            ${entry.pos ? `<em>${escapeHtml(entry.pos)}</em>` : ""}
            ${isCoreWord ? `<span class="core-word-badge">重點單字</span>` : ""}
          </h3>
          <div class="glossary-entry-actions">
            <button class="secondary-button" type="button" data-pronounce-word="${escapeHtml(word)}">🔊 只唸單字</button>
            ${example ? `<button class="secondary-button" type="button" data-pronounce-example="${escapeHtml(example)}">🔊 唸例句</button>` : ""}
            <button class="secondary-button" type="button" data-collect-word="${escapeHtml(key)}">收藏單字</button>
          </div>
        </div>
        ${example ? `
          <p class="glossary-example">
            <strong>${articleSentence ? "文章例句：" : "課程例句："}</strong>${escapeHtml(example)}
            ${translation ? `<span class="glossary-example-translation">${escapeHtml(translation)}</span>` : ""}
          </p>
        ` : ""}
        <details class="glossary-explanation">
          <summary>字典意思與用法</summary>
          <div class="glossary-explanation-content">
            <p><strong>字典意思：</strong>${entry.meaning_zh ? escapeHtml(entry.meaning_zh) : "本課未提供中文釋義。"}</p>
            <p><strong>用法：</strong>${entry.usage_zh ? escapeHtml(entry.usage_zh) : "本課未提供用法說明。"}</p>
            ${collocations.length ? `<p><strong>常見搭配：</strong>${collocations.map(escapeHtml).join("、")}</p>` : ""}
            ${additionalExample}
          </div>
        </details>
      </article>
    `;
  }).join("");
  $("#glossaryLookupResult").hidden = true;
  $("#glossaryLookupResult").replaceChildren();
  $("#glossarySearchHint").textContent =
    "點選單字可展開解說；查詢本課未收錄的字時，會嘗試使用線上字典並快取結果。";

  $("#glossaryList").querySelectorAll("[data-pronounce-word]").forEach((button) => {
    button.addEventListener("click", () => speakWord(button.dataset.pronounceWord));
  });
  $("#glossaryList").querySelectorAll("[data-pronounce-example]").forEach((button) => {
    button.addEventListener("click", () =>
      speakText(button.dataset.pronounceExample, null, state.utteranceRate)
    );
  });
  $("#glossaryList").querySelectorAll("[data-collect-word]").forEach((button) => {
    button.addEventListener("click", () =>
      addToSrs(state.lesson.glossary[button.dataset.collectWord]).catch(handleStorageError)
    );
  });
}

function handleDictionaryLookupError(error) {
  console.error(error);
  showToast(`字典查詢發生錯誤：${error.message || "請稍後再試"}`);
}

let selectionLookupTimer = null;

function positionSelectionDictionaryPopup(selection) {
  const popup = $("#selectionDictionaryPopup");
  const range = selection.rangeCount ? selection.getRangeAt(0) : null;
  if (!range) return;
  const rect = range.getBoundingClientRect();
  const popupWidth = Math.min(340, window.innerWidth - 24);
  const popupHeight = popup.offsetHeight || 220;
  let left = rect.left;
  let top = rect.bottom + 8;
  if (left + popupWidth > window.innerWidth - 12) left = window.innerWidth - popupWidth - 12;
  if (left < 12) left = 12;
  if (top + popupHeight > window.innerHeight - 12) top = rect.top - popupHeight - 8;
  if (top < 12) top = 12;
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
}

function closeSelectionDictionary() {
  $("#selectionDictionaryPopup").hidden = true;
  state.dictionarySearchId += 1;
}

function handleArticleSelection() {
  const selection = window.getSelection();
  const anchor = selection?.anchorNode;
  if (!selection || selection.isCollapsed || !anchor || !$("#articleText").contains(anchor)) return;

  const selectedText = selection.toString().trim();
  if (!/^[A-Za-z][A-Za-z'-]{0,59}$/.test(selectedText)) return;

  $("#glossarySearch").value = selectedText;
  $("#glossarySearchHint").textContent = "已選取文章單字，正在查詢……";
  const popup = $("#selectionDictionaryPopup");
  const container = $("#selectionDictionaryResult");
  popup.hidden = false;
  container.hidden = false;
  container.innerHTML = `<p>正在查詢「${escapeHtml(selectedText)}」……</p>`;
  positionSelectionDictionaryPopup(selection);
  showGlossaryEntry(selectedText, { container }).catch(handleDictionaryLookupError);
}

$("#articleText").addEventListener("mouseup", () => {
  window.setTimeout(handleArticleSelection, 0);
});
$("#articleText").addEventListener("touchend", () => {
  window.setTimeout(handleArticleSelection, 180);
});
document.addEventListener("selectionchange", () => {
  window.clearTimeout(selectionLookupTimer);
  selectionLookupTimer = window.setTimeout(handleArticleSelection, 240);
});
$("#closeSelectionDictionary").addEventListener("click", closeSelectionDictionary);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("#selectionDictionaryPopup").hidden) closeSelectionDictionary();
});
window.addEventListener("scroll", () => {
  if ($("#selectionDictionaryPopup").hidden || window.innerWidth <= 760) return;
  positionSelectionDictionaryPopup(window.getSelection());
}, { passive: true });
window.addEventListener("resize", () => {
  if ($("#selectionDictionaryPopup").hidden) return;
  positionSelectionDictionaryPopup(window.getSelection());
});

function renderQuiz() {
  $("#quiz").innerHTML = state.lesson.quiz.map((item, index) => `
    <div class="quiz-item" data-answer="${item.answer_index}" data-quiz-index="${index}">
      <p>${index + 1}. ${escapeHtml(item.question)}</p>
      ${item.options.map((option, optionIndex) => `
        <button class="quiz-option" type="button" data-option="${optionIndex}">
          ${escapeHtml(option)}
        </button>
      `).join("")}
    </div>
  `).join("");

  document.querySelectorAll(".quiz-item").forEach((item) => {
    item.dataset.question = String([...document.querySelectorAll(".quiz-item")].indexOf(item));
    item.querySelectorAll(".quiz-option").forEach((button) => {
      button.addEventListener("click", () => {
        if (item.dataset.answered === "true") return;
        item.dataset.answered = "true";
        const selected = Number(button.dataset.option);
        const answer = Number(item.dataset.answer);
        const quizKey = `${state.lesson.lesson_id}:${item.dataset.quizIndex}`;
        recordQuizAnswer(quizKey, selected === answer);
        button.classList.add(selected === answer ? "correct" : "wrong");
        if (selected !== answer) {
          item.querySelector(`[data-option="${answer}"]`).classList.add("correct");
          recordWrongQuiz(
            `${state.lesson.lesson_id}:${item.dataset.quizIndex}`,
            state.lesson.quiz[Number(item.dataset.quizIndex)],
            answer
          );
        } else {
          clearWrongQuiz(`${state.lesson.lesson_id}:${item.dataset.quizIndex}`);
        }
        state.quizAnswered.add(Number(item.dataset.question));
        checkPhase2Completion();
      });
    });
  });
}

function createClozeExercise() {
  const example = state.lesson.key_pattern?.example || state.lesson.sentences[0]?.text || "";
  const vocabularyWords = (state.lesson.vocabulary || []).map((item) => item.word);
  let answer = vocabularyWords.find((word) =>
    new RegExp(`\\b${escapeRegExp(word)}\\b`, "i").test(example)
  );

  if (!answer) {
    answer = example
      .match(/[A-Za-z][A-Za-z'-]{4,}/g)
      ?.find((word) => !["after", "before", "where", "while", "which", "would", "could", "should", "their", "people", "because", "these", "those"].includes(word.toLowerCase()));
  }

  if (!answer) {
    answer = "practice";
  }
  const cloze = example.replace(
    new RegExp(`\\b${escapeRegExp(answer)}\\b`, "i"),
    "_____"
  );
  return { cloze, answer };
}

function renderProductionPractice() {
  const container = $("#productionPractice");
  if (!container) return;
  const progress = getProductionProgress();
  const cloze = createClozeExercise();
  const pattern = state.lesson.key_pattern?.pattern || "";
  const example = state.lesson.key_pattern?.example || "";

  container.innerHTML = `
    <h2>把課文變成自己的英文</h2>
    <div class="production-progress">
      <strong id="productionStatus">${progress.completed ? "已完成" : "進行中"}</strong>
      <span>詞語填空、句型改寫、自寫短句</span>
    </div>
    <section class="production-task">
      <h3>1. 詞語填空</h3>
      <p>${escapeHtml(cloze.cloze)}</p>
      <div class="production-answer-row">
        <input id="clozeAnswer" type="text" autocomplete="off" placeholder="輸入正確單字" value="${escapeHtml(progress.clozeAnswer || "")}" />
        <button id="checkCloze" class="secondary-button" type="button">檢查答案</button>
      </div>
      <p id="clozeFeedback" class="production-feedback" aria-live="polite"></p>
    </section>
    <section class="production-task">
      <h3>2. 句型改寫</h3>
      <p>課文句型：<strong>${escapeHtml(pattern)}</strong></p>
      <p>參考例句：${escapeHtml(example)}</p>
      <label for="patternRewrite">使用相同句型寫一句自己的話</label>
      <textarea id="patternRewrite" rows="3" placeholder="Write your own sentence...">${escapeHtml(progress.rewrite || "")}</textarea>
    </section>
    <section class="production-task">
      <h3>3. 自寫短句</h3>
      <label for="personalSentence">用今天學到的一個單字，寫一句與自己相關的英文句子</label>
      <textarea id="personalSentence" rows="3" placeholder="Today I ...">${escapeHtml(progress.personal || "")}</textarea>
    </section>
    <div class="action-row">
      <button id="saveProduction" class="primary-button" type="button">儲存練習</button>
      <button id="completeProduction" class="secondary-button" type="button">完成練習</button>
    </div>
  `;

  const clozeAnswer = $("#clozeAnswer");
  const patternRewrite = $("#patternRewrite");
  const personalSentence = $("#personalSentence");

  clozeAnswer.addEventListener("input", () => {
    const current = getProductionProgress();
    current.clozeAnswer = clozeAnswer.value;
    saveProductionProgress(current);
  });
  patternRewrite.addEventListener("input", () => {
    const current = getProductionProgress();
    current.rewrite = patternRewrite.value;
    saveProductionProgress(current);
  });
  personalSentence.addEventListener("input", () => {
    const current = getProductionProgress();
    current.personal = personalSentence.value;
    saveProductionProgress(current);
  });

  $("#checkCloze").addEventListener("click", () => {
    const correct = clozeAnswer.value.trim().toLowerCase() === cloze.answer.toLowerCase();
    $("#clozeFeedback").textContent = correct
      ? `✓ 正確：${cloze.answer}`
      : `再試一次，正確答案是「${cloze.answer}」。`;
    $("#clozeFeedback").className = `production-feedback ${correct ? "correct" : "incorrect"}`;
  });

  $("#saveProduction").addEventListener("click", () => {
    saveCurrentProductionDraft();
    showToast("句型產出練習已儲存");
  });

  $("#completeProduction").addEventListener("click", () => {
    const current = getProductionProgress();
    const clozeCorrect = clozeAnswer.value.trim().toLowerCase() === cloze.answer.toLowerCase();
    if (!clozeCorrect || !patternRewrite.value.trim() || !personalSentence.value.trim()) {
      showToast("請完成填空、句型改寫與自寫短句");
      return;
    }
    current.completed = true;
    current.completedAt = new Date().toISOString();
    saveProductionProgress(current);
    $("#productionStatus").textContent = "已完成";
    showToast("句型產出練習已完成！");
  });

  if (progress.completed) {
    $("#productionStatus").textContent = "已完成";
  }
}

function saveCurrentProductionDraft() {
  saveProductionProgress({
    ...getProductionProgress(),
    clozeAnswer: $("#clozeAnswer")?.value || "",
    rewrite: $("#patternRewrite")?.value || "",
    personal: $("#personalSentence")?.value || "",
  });
}

function renderDiscussion() {
  const prompt = state.lesson.discussion_prompts[0];
  $("#discussionQuestion").textContent = prompt.question;
  const draftKey = draftStorageKey(state.lesson.lesson_id);
  const legacyDraftKey = `daily15-draft-${state.lesson.lesson_id}`;
  const draft = localStorage.getItem(draftKey)
    || (state.memberId === "default" ? localStorage.getItem(legacyDraftKey) : null)
    || "";
  $("#answerText").value = draft;
  if (draft && !localStorage.getItem(draftKey)) {
    localStorage.setItem(draftKey, draft);
    localStorage.setItem(draftUpdatedAtKey(state.lesson.lesson_id), new Date().toISOString());
  }
  $("#checklist").innerHTML = prompt.checklist.map((item) => `<div>□ ${escapeHtml(item)}</div>`).join("");
  $("#fallbackSample").innerHTML = `<strong>參考範例</strong><p>${escapeHtml(prompt.sample_answer)}</p>`;
  $("#checklist").classList.remove("visible");
  $("#fallbackSample").classList.remove("visible");
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function renderInterestPreferences() {
  const container = $("#interestPreferences");
  if (!container) return;
  state.interests = getInterests();
  container.innerHTML = `
    <div class="interest-options">
      ${INTEREST_OPTIONS.map((option) => `
        <label class="interest-option">
          <input type="checkbox" value="${option.id}" ${state.interests.includes(option.id) ? "checked" : ""} />
          <span>${escapeHtml(option.label)}</span>
        </label>
      `).join("")}
    </div>
    <div class="action-row">
      <button id="saveInterests" class="primary-button" type="button">儲存興趣偏好</button>
    </div>
    <p id="interestStatus" class="empty-state">${state.interests.length
      ? `目前偏好：${state.interests.map((id) => INTEREST_OPTIONS.find((option) => option.id === id)?.label).join("、")}`
      : "目前未設定偏好，會優先載入最新教材。"}</p>
  `;
  $("#saveInterests").addEventListener("click", () => {
    const selected = [...container.querySelectorAll("input[type=checkbox]:checked")]
      .map((input) => input.value);
    saveInterests(selected);
    const status = $("#interestStatus");
    status.textContent = selected.length
      ? `已儲存偏好：${selected.map((id) => INTEREST_OPTIONS.find((option) => option.id === id)?.label).join("、")}`
      : "已清除偏好，將優先載入最新教材。";
    showToast("興趣偏好已儲存");
    loadLesson(state.tier).catch(handleLoadError);
  });
}

async function renderLearningDashboard() {
  const cards = await getSrsCards();
  const memberCards = cards.filter((card) => card.memberId === state.memberId);
  const masteredCount = memberCards.filter((card) => card.mastered).length;
  const dueCount = memberCards.filter((card) =>
    !card.mastered && card.dueAt <= Date.now()
  ).length;
  const reviewedToday = getReviewedTodayWords();

  let completedLessonCount = 0;
  const completionPrefix = `daily15-completed-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(completionPrefix) && localStorage.getItem(key)) {
      completedLessonCount += 1;
    }
  }

  let shadowCompleted = 0;
  let shadowPractices = 0;
  let productionCompleted = 0;
  const shadowPrefix = `daily15-shadowing-${state.memberId}-`;
  const productionPrefix = `daily15-production-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(shadowPrefix)) {
      try {
        const progress = JSON.parse(localStorage.getItem(key) || "{}");
        for (const entry of Object.values(progress)) {
          shadowPractices += Number(entry?.practices || 0);
          if (entry?.completed) shadowCompleted += 1;
        }
      } catch {
        // Ignore malformed local shadowing history.
      }
    }
    if (key?.startsWith(productionPrefix)) {
      try {
        const progress = JSON.parse(localStorage.getItem(key) || "{}");
        if (progress.completed) productionCompleted += 1;
      } catch {
        // Ignore malformed local production history.
      }
    }
  }

  const container = $("#dashboardMetrics");
  if (container) {
    container.innerHTML = `
      <div class="dashboard-metric"><strong>${getSrsStreak()}</strong><span>連續學習天數</span></div>
      <div class="dashboard-metric"><strong>${masteredCount}</strong><span>已掌握單字</span></div>
      <div class="dashboard-metric"><strong>${reviewedToday.size}</strong><span>今日複習單字</span></div>
      <div class="dashboard-metric"><strong>${dueCount}</strong><span>待複習卡片</span></div>
      <div class="dashboard-metric"><strong>${completedLessonCount}</strong><span>已完成課程</span></div>
      <div class="dashboard-metric"><strong>${shadowCompleted}</strong><span>已完成跟讀句</span></div>
      <div class="dashboard-metric"><strong>${shadowPractices}</strong><span>累計跟讀練習</span></div>
      <div class="dashboard-metric"><strong>${productionCompleted}</strong><span>已完成產出練習</span></div>
    `;
  }

  const currentLessonStatus = $("#dashboardCurrentStatus");
  if (currentLessonStatus && state.lesson) {
    const shadowProgress = getShadowingProgress();
    const shadowCurrent = state.lesson.sentences.filter((sentence) =>
      shadowProgress[String(sentence.id)]?.completed
    ).length;
    const productionProgress = getProductionProgress();
    const lessonCompleted = Boolean(localStorage.getItem(completionStorageKey(state.lesson.lesson_id)));
    currentLessonStatus.innerHTML = `
      <li>今日教材：<strong>${escapeHtml(state.lesson.title)}</strong></li>
      <li>閱讀課程：<strong>${lessonCompleted ? "已完成" : "未完成"}</strong></li>
      <li>逐句跟讀：<strong>${shadowCurrent} / ${state.lesson.sentences.length} 句完成</strong></li>
      <li>句型產出：<strong>${productionProgress.completed ? "已完成" : "未完成"}</strong></li>
    `;
  }
}

function getWeekReviewItems() {
  const weakWords = [];
  try {
    const stored = JSON.parse(localStorage.getItem(weeklyReviewStorageKey()) || "{}");
    for (const [word, entry] of Object.entries(stored.weakWords || {})) {
      weakWords.push({
        word,
        count: Number(entry.count || 0),
        again: Number(entry.again || 0),
        hard: Number(entry.hard || 0),
      });
    }
  } catch {
    // Ignore malformed local weak-word history.
  }

  const incompleteSentences = [];
  const shadowPrefix = `daily15-shadowing-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(shadowPrefix)) continue;
    const lessonId = key.slice(shadowPrefix.length);
    try {
      const progress = JSON.parse(localStorage.getItem(key) || "{}");
      const incompleteCount = Object.values(progress).filter((entry) => !entry.completed).length;
      if (incompleteCount) {
        incompleteSentences.push({ lessonId, count: incompleteCount });
      }
    } catch {
      // Ignore malformed local shadowing history.
    }
  }

  const incompleteProduction = [];
  const productionPrefix = `daily15-production-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(productionPrefix)) continue;
    const lessonId = key.slice(productionPrefix.length);
    try {
      const progress = JSON.parse(localStorage.getItem(key) || "{}");
      if (!progress.completed) {
        incompleteProduction.push({ lessonId, text: progress.personal || "" });
      }
    } catch {
      // Ignore malformed local production history.
    }
  }

  return {
    weakWords: weakWords
      .sort((left, right) => (right.again + right.hard) - (left.again + left.hard))
      .slice(0, 8),
    incompleteSentences: incompleteSentences.slice(0, 8),
    incompleteProduction: incompleteProduction.slice(0, 8),
  };
}

function renderWeeklyReview() {
  const container = $("#weeklyReview");
  if (!container) return;
  const review = getWeekReviewItems();
  const weakWordHtml = review.weakWords.length
    ? review.weakWords.map((item) =>
      `<li><strong>${escapeHtml(item.word)}</strong>（不認識 ${item.again} 次／模糊 ${item.hard} 次）</li>`
    ).join("")
    : "<li>本週目前沒有模糊或不認識的單字。</li>";
  const shadowHtml = review.incompleteSentences.length
    ? review.incompleteSentences.map((item) =>
      `<li>${escapeHtml(item.lessonId)}：未完成 ${item.count} 句跟讀</li>`
    ).join("")
    : "<li>目前沒有未完成跟讀的課程。</li>";
  const productionHtml = review.incompleteProduction.length
    ? review.incompleteProduction.map((item) =>
      `<li>${escapeHtml(item.lessonId)}：句型產出練習尚未完成</li>`
    ).join("")
    : "<li>目前沒有未完成的句型產出練習。</li>";

  container.innerHTML = `
    <div class="weekly-review-grid">
      <section>
        <h3>需要加強的單字</h3>
        <ol>${weakWordHtml}</ol>
      </section>
      <section>
        <h3>未完成跟讀句</h3>
        <ul>${shadowHtml}</ul>
      </section>
      <section>
        <h3>未完成產出練習</h3>
        <ul>${productionHtml}</ul>
      </section>
    </div>
  `;
}

function getWrongQuizItems() {
  try {
    const stored = JSON.parse(localStorage.getItem(wrongQuizStorageKey()) || "{}");
    return Object.entries(stored).map(([key, item]) => ({ key, ...item }));
  } catch {
    return [];
  }
}

async function getBadgeData() {
  const cards = await getSrsCards();
  const memberCards = cards.filter((card) => card.memberId === state.memberId);
  const masteredCount = memberCards.filter((card) => card.mastered).length;
  const streak = getSrsStreak();
  const reviewed = getReviewedTodayWords().size;

  let shadowCompleted = 0;
  let productionCompleted = 0;
  let completedLessons = 0;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(`daily15-completed-${state.memberId}-`) && localStorage.getItem(key)) {
      completedLessons += 1;
    }
    if (key?.startsWith(`daily15-shadowing-${state.memberId}-`)) {
      try {
        const progress = JSON.parse(localStorage.getItem(key) || "{}");
        shadowCompleted += Object.values(progress).filter((entry) => entry.completed).length;
      } catch {
        // Ignore malformed local shadowing history.
      }
    }
    if (key?.startsWith(`daily15-production-${state.memberId}-`)) {
      try {
        if (JSON.parse(localStorage.getItem(key) || "{}").completed) productionCompleted += 1;
      } catch {
        // Ignore malformed local production history.
      }
    }
  }

  const score =
    reviewed * 2
    + masteredCount * 3
    + streak * 5
    + completedLessons * 8
    + shadowCompleted
    + productionCompleted * 10;
  const league = score >= 150
    ? "金級學習者"
    : score >= 70
      ? "銀級學習者"
      : "銅級學習者";
  const badges = [
    { name: "第一步", detail: "完成今日複習", earned: reviewed > 0 },
    { name: "詞彙達人", detail: "掌握 10 個單字", earned: masteredCount >= 10 },
    { name: "跟讀高手", detail: "完成 10句跟讀", earned: shadowCompleted >= 10 },
    { name: "產出之星", detail: "完成產出練習", earned: productionCompleted > 0 },
    { name: "閱讀三連", detail: "連續學習 3 天", earned: streak >= 3 },
  ];
  return { score, league, badges };
}

function renderWrongQuizReplay() {
  const container = $("#wrongQuizReplay");
  if (!container) return;
  const items = getWrongQuizItems();
  if (!items.length) {
    container.innerHTML = "<p class=\"empty-state\">目前沒有待重做的閱讀錯題。</p>";
    return;
  }
  container.innerHTML = items.map((item, itemIndex) => `
    <section class="wrong-quiz-item" data-wrong-key="${escapeHtml(item.key)}">
      <p><strong>${itemIndex + 1}. ${escapeHtml(item.question)}</strong></p>
      <div class="wrong-quiz-options">
        ${item.options.map((option, optionIndex) => `
          <button class="secondary-button" type="button" data-wrong-answer="${optionIndex}">${escapeHtml(option)}</button>
        `).join("")}
      </div>
      <p class="wrong-quiz-feedback" aria-live="polite"></p>
    </section>
  `).join("");

  container.querySelectorAll(".wrong-quiz-item").forEach((item) => {
    item.querySelectorAll("[data-wrong-answer]").forEach((button) => {
      button.addEventListener("click", () => {
        const record = getWrongQuizItems().find((entry) => entry.key === item.dataset.wrongKey);
        if (!record) return;
        const selected = Number(button.dataset.wrongAnswer);
        const feedback = item.querySelector(".wrong-quiz-feedback");
        item.querySelectorAll("[data-wrong-answer]").forEach((optionButton) => {
          optionButton.disabled = true;
        });
        if (selected === record.answerIndex) {
          clearWrongQuiz(record.key);
          feedback.textContent = "✓ 重做正確，已移除本題錯題紀錄。";
          feedback.className = "wrong-quiz-feedback correct";
        } else {
          record.wrongCount = (record.wrongCount || 0) + 1;
          feedback.textContent = "再試一次，正確答案已重點標示。";
          feedback.className = "wrong-quiz-feedback incorrect";
          const correctButton = item.querySelector(`[data-wrong-answer="${record.answerIndex}"]`);
          correctButton?.classList.add("correct");
        }
      });
    });
  });
}

function getQuizHistoryTotals() {
  try {
    const stored = JSON.parse(localStorage.getItem(quizHistoryStorageKey()) || "{}");
    return Object.values(stored).reduce((totals, entry) => {
      totals.correct += Number(entry.correct || 0);
      totals.wrong += Number(entry.wrong || 0);
      return totals;
    }, { correct: 0, wrong: 0 });
  } catch {
    return { correct: 0, wrong: 0 };
  }
}

function getActiveReviewDays() {
  const days = new Set();
  const prefix = `daily15-srs-review-${state.memberId}-`;
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const dateKey = key.slice(prefix.length);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      try {
        const reviews = JSON.parse(localStorage.getItem(key) || "[]");
        if (Array.isArray(reviews) && reviews.length) days.add(dateKey);
      } catch {
        // Ignore malformed local review history.
      }
    }
  }
  return [...days].sort().reverse();
}

function getPersonalizedTaskData() {
  const weakWords = getWeekReviewItems().weakWords;
  const primaryWord = weakWords[0]?.word
    || state.lesson?.vocabulary?.[0]?.word
    || "practice";
  const wrongQuizCount = getWrongQuizItems().length;
  const shadowProgress = state.lesson ? getShadowingProgress() : {};
  const shadowCompleted = state.lesson
    ? state.lesson.sentences.filter((sentence) => shadowProgress[String(sentence.id)]?.completed).length
    : 0;
  const totalShadow = state.lesson?.sentences?.length || 0;
  const productionProgress = getProductionProgress();

  return {
    primaryWord,
    wrongQuizCount,
    shadowCompleted,
    totalShadow,
    productionCompleted: Boolean(productionProgress.completed),
  };
}

function renderPersonalizedPractice() {
  const container = $("#personalizedPractice");
  if (!container) return;
  const task = getPersonalizedTaskData();
  const vocabularyEntry = state.lesson?.vocabulary?.find((item) =>
    item.word.toLowerCase() === task.primaryWord
  );
  const meaning = vocabularyEntry?.meaning_zh
    || "回想這個單字的中文意思";
  const pattern = state.lesson?.key_pattern?.pattern || "使用今天的句型";
  const needsShadow = task.totalShadow > 0 && task.shadowCompleted < task.totalShadow;

  container.innerHTML = `
    <div class="personalized-tasks">
      <section>
        <span class="task-type">今日弱字任務</span>
        <h3>${escapeHtml(task.primaryWord)}</h3>
        <p>先回想意思：<strong>${escapeHtml(meaning)}</strong></p>
      </section>
      <section>
        <span class="task-type">錯題重現</span>
        <h3>${task.wrongQuizCount} 題待重做</h3>
        <p>${task.wrongQuizCount
          ? "優先在錯題重現區重新作答。"
          : "目前沒有待重做的閱讀錯題。"}</p>
      </section>
      <section>
        <span class="task-type">今日跟讀任務</span>
        <h3>${task.shadowCompleted} / ${task.totalShadow} 句完成</h3>
        <p>${needsShadow
          ? "再完成未跟讀的句子，重點練習口說節奏。"
          : "本課逐句跟讀已完成。"}</p>
      </section>
      <section>
        <span class="task-type">句型產出任務</span>
        <h3>${escapeHtml(pattern)}</h3>
        <p>${task.productionCompleted
          ? "產出練習已完成，可再寫另一句。"
          : "完成句型改寫與自寫短句。"}</p>
      </section>
    </div>
  `;
}

function renderLearningAnalysis() {
  const container = $("#learningAnalysis");
  if (!container) return;
  const quiz = getQuizHistoryTotals();
  const totalAnswers = quiz.correct + quiz.wrong;
  const accuracy = totalAnswers
    ? Math.round((quiz.correct / totalAnswers) * 100)
    : 0;
  const activeDays = getActiveReviewDays();
  const weakWords = getWeekReviewItems().weakWords.slice(0, 3);
  const wrongItems = getWrongQuizItems();
  const primaryWeakness = weakWords.length
    ? weakWords.map((item) => item.word).join("、")
    : "目前沒有明顯弱字";
  const recommendation = accuracy >= 80
    ? "整體正確率良好：保持難度，加入較多句型改寫。"
    : accuracy > 0
      ? "整體正確率仍有提升空間：先重做錯題，再複習弱字。"
      : "先完成兩題閱讀測驗，系統會開始累積正確率與弱點分析。";

  container.innerHTML = `
    <div class="analysis-metrics">
      <div><strong>${accuracy}%</strong><span>累計測驗正確率</span></div>
      <div><strong>${activeDays.length}</strong><span>本機複習活躍天數</span></div>
      <div><strong>${wrongItems.length}</strong><span>待重做錯題</span></div>
      <div><strong>${weakWords.length}</strong><span>主要弱字數量</span></div>
    </div>
    <div class="analysis-insights">
      <p><strong>主要弱點：</strong>${escapeHtml(primaryWeakness)}</p>
      <p><strong>學習建議：</strong>${escapeHtml(recommendation)}</p>
      <p><strong>最近活躍：</strong>${activeDays.length
        ? escapeHtml(activeDays.slice(0, 7).join("、"))
        : "尚未累積複習紀錄"}</p>
    </div>
  `;
}

async function renderPersonalAchievements() {
  const container = $("#achievementBoard");
  if (!container) return;
  const achievement = await getBadgeData();
  container.innerHTML = `
    <div class="achievement-league">
      <strong>${escapeHtml(achievement.league)}</strong>
      <span>本週個人分數：${achievement.score}</span>
    </div>
    <div class="badge-grid">
      ${achievement.badges.map((badge) => `
        <div class="achievement-badge ${badge.earned ? "earned" : ""}">
          <span>${badge.earned ? "✓" : "○"}</span>
          <strong>${escapeHtml(badge.name)}</strong>
          <small>${escapeHtml(badge.detail)}</small>
        </div>
      `).join("")}
    </div>
  `;
}

function setPhase(phase) {
  document.querySelectorAll(".phase").forEach((button) => {
    button.classList.toggle("active", button.dataset.phase === String(phase));
  });
  document.querySelectorAll(".phase-panel").forEach((panel) => panel.classList.remove("active"));
  $(`#phase${phase}`).classList.add("active");
  if (phase === 2 && state.lesson && !state.phase2StartedAt) {
    state.phase2StartedAt = Date.now();
  }
  if (phase === 4) {
    renderLearningDashboard().catch(handleStorageError);
    renderInterestPreferences();
    renderWeeklyReview();
    renderWrongQuizReplay();
    renderLearningAnalysis();
    renderPersonalizedPractice();
    renderPersonalAchievements().catch(handleStorageError);
  }
}

function startTimer() {
  if (state.timerId) return;
  state.endTime = Date.now() + state.remainingSeconds * 1000;
  state.timerId = setInterval(() => {
    state.remainingSeconds = Math.max(0, Math.ceil((state.endTime - Date.now()) / 1000));
    const minutes = Math.floor(state.remainingSeconds / 60);
    const seconds = state.remainingSeconds % 60;
    $("#timerText").textContent = `${minutes}:${String(seconds).padStart(2, "0")}`;
    if (state.remainingSeconds <= 0) {
      clearInterval(state.timerId);
      state.timerId = null;
      showToast("十五分鐘練習結束！");
    }
  }, 250);
  showToast("計時開始");
}

function speakArticle() {
  if (!("speechSynthesis" in window)) {
    showToast("此瀏覽器不支援語音朗讀");
    return;
  }
  const sentences = state.lesson.sentences || [];
  const text = sentences.length
    ? sentences.map((sentence) => sentence.text).join(" ")
    : $("#articleText").innerText;
  state.currentSentence = null;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = null;
  speakText(text);
}

function speakSentence(text, button) {
  if (!("speechSynthesis" in window)) {
    showToast("此瀏覽器不支援語音朗讀");
    return;
  }
  const index = Number(button.dataset.sentenceIndex);
  recordSentencePractice(state.lesson.sentences[index].id);
  state.currentSentence = text;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = button;
  button.classList.add("active");
  speakText(text, text);
}

function speakWord(word) {
  if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") {
    showToast("此瀏覽器不支援語音朗讀");
    return;
  }
  state.currentSentence = null;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = null;
  speakText(word, null, 0.85);
}

function speakText(text, sentence = null, rate = state.utteranceRate) {
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = rate;
  utterance.onend = () => {
    if (sentence && $("#repeatSentence").checked && state.currentSentence === sentence) {
      speakText(sentence, sentence);
      return;
    }
    if (state.currentSentence === sentence) {
      state.currentSentence = null;
      state.currentSentenceButton?.classList.remove("active");
      state.currentSentenceButton = null;
    }
  };
  window.speechSynthesis.speak(utterance);
}

function validatePlacementQuestions(questions) {
  if (!Array.isArray(questions) || questions.length !== PLACEMENT_BANK_SIZE) {
    throw new Error(`閱讀估級題庫必須正好包含 ${PLACEMENT_BANK_SIZE} 題。`);
  }
  for (const band of PLACEMENT_BANDS) {
    const bandQuestions = questions.filter((question) => question.level === band);
    if (bandQuestions.length !== PLACEMENT_QUESTIONS_PER_BAND) {
      throw new Error(`${band} 題庫必須包含 ${PLACEMENT_QUESTIONS_PER_BAND} 題。`);
    }
    for (const type of PLACEMENT_QUESTION_TYPES) {
      const count = bandQuestions.filter((question) => question.type === type).length;
      if (count < 2) {
        throw new Error(`${band} 題庫的 ${type} 題型至少需要 2 題。`);
      }
    }
  }
  const typeCounts = new Map(
    [...PLACEMENT_QUESTION_TYPES].map((type) => [type, 0])
  );
  for (const question of questions) {
    if (
      !question.id
      || typeof question.passage !== "string"
      || question.passage.trim().split(/\s+/).length < 15
      || !question.question
      || !PLACEMENT_QUESTION_TYPES.has(question.type)
      || !Array.isArray(question.options)
      || question.options.length !== 4
      || question.options.some((option) => typeof option !== "string" || !option.trim())
      || new Set(question.options.map((option) => option.trim().toLowerCase())).size !== 4
      || !Number.isInteger(question.answer_index)
      || question.answer_index < 0
      || question.answer_index > 3
    ) {
      throw new Error(`程度測驗題目格式錯誤：${question.id || "未知題目"}`);
    }
    typeCounts.set(question.type, typeCounts.get(question.type) + 1);
  }
  if ([...typeCounts.values()].some((count) => count < 8)) {
    throw new Error("閱讀估級題庫每種閱讀能力題型至少需要 8 題。");
  }
}

async function startPlacementTest() {
  try {
    if (!state.placementQuestions) {
      const questions = await fetchJson("./data/placement_questions.json");
      validatePlacementQuestions(questions);
      state.placementQuestions = questions;
    }
    if (state.placement?.timeoutId) clearTimeout(state.placement.timeoutId);
    state.placement = {
      asked: new Set(),
      responses: [],
      currentDifficulty: 1,
      timeoutId: null,
      feedbackPending: false,
    };
    $("#placementQuestionView").hidden = false;
    $("#placementResultView").hidden = true;
    if (!$("#placementDialog").open) $("#placementDialog").showModal();
    renderPlacementQuestion();
  } catch (error) {
    console.error(error);
    showToast(error.message || "程度測驗無法載入");
  }
}

function choosePlacementQuestion() {
  const unused = state.placementQuestions.filter(
    (question) => !state.placement.asked.has(question.id)
  );
  if (!unused.length) return null;
  const targetBand = PLACEMENT_BANDS[state.placement.currentDifficulty];
  const matchingBand = unused.filter((question) => question.level === targetBand);
  const pool = matchingBand.length
    ? matchingBand
    : unused.filter((question) => {
      const distance = Math.abs(PLACEMENT_BANDS.indexOf(question.level) - state.placement.currentDifficulty);
      const closestDistance = Math.min(
        ...unused.map((item) => Math.abs(PLACEMENT_BANDS.indexOf(item.level) - state.placement.currentDifficulty))
      );
      return distance === closestDistance;
    });
  return pool[Math.floor(Math.random() * pool.length)];
}

function renderPlacementQuestion() {
  const question = choosePlacementQuestion();
  if (!question || state.placement.responses.length >= PLACEMENT_QUESTION_COUNT) {
    finishPlacementTest();
    return;
  }

  state.placement.currentQuestion = question;
  state.placement.asked.add(question.id);
  $("#placementProgress").textContent =
    `第 ${state.placement.responses.length + 1} / ${PLACEMENT_QUESTION_COUNT} 題`;
  $("#placementPassage").textContent = question.passage;
  $("#placementPrompt").textContent = question.question;
  const feedback = $("#placementFeedback");
  feedback.textContent = "";
  feedback.classList.remove("correct", "incorrect");
  const options = $("#placementOptions");
  options.replaceChildren();
  const shuffledOptions = question.options.map((text, originalIndex) => ({
    text,
    originalIndex,
  }));
  for (let index = shuffledOptions.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [shuffledOptions[index], shuffledOptions[swapIndex]] =
      [shuffledOptions[swapIndex], shuffledOptions[index]];
  }
  shuffledOptions.forEach(({ text, originalIndex }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "placement-option";
    button.textContent = text;
    button.dataset.answerIndex = String(originalIndex);
    button.addEventListener("click", () => answerPlacementQuestion(originalIndex));
    options.append(button);
  });
}

function answerPlacementQuestion(selectedIndex) {
  const question = state.placement?.currentQuestion;
  if (!question || state.placement.feedbackPending) return;
  state.placement.feedbackPending = true;
  const correct = selectedIndex === question.answer_index;
  const correctAnswer = question.options[question.answer_index];
  state.placement.responses.push({
    level: question.level,
    correct,
  });
  $("#placementOptions").querySelectorAll("button").forEach((button) => {
    button.disabled = true;
    const optionIndex = Number(button.dataset.answerIndex);
    if (optionIndex === question.answer_index) button.classList.add("correct");
    if (optionIndex === selectedIndex && !correct) button.classList.add("incorrect");
  });
  const feedback = $("#placementFeedback");
  feedback.textContent = correct
    ? `答對了！正確答案：${correctAnswer}`
    : `答錯了。正確答案是：${correctAnswer}`;
  feedback.classList.toggle("correct", correct);
  feedback.classList.toggle("incorrect", !correct);
  state.placement.currentDifficulty = Math.max(
    0,
    Math.min(
      PLACEMENT_BANDS.length - 1,
      state.placement.currentDifficulty + (correct ? 1 : -1)
    )
  );
  state.placement.timeoutId = setTimeout(() => {
    if (!state.placement || !$("#placementDialog").open) return;
    state.placement.feedbackPending = false;
    renderPlacementQuestion();
  }, 2000);
}

function determineReadingLevel(responses) {
  const estimatedAbility = responses.reduce((total, response) => {
    const difficulty = PLACEMENT_BANDS.indexOf(response.level);
    return total + difficulty + (response.correct ? 0.5 : -0.5);
  }, 0) / responses.length;

  if (estimatedAbility < 0.25) return PERSONAL_LEVELS[0];
  if (estimatedAbility < 0.65) return PERSONAL_LEVELS[1];
  if (estimatedAbility < 1.1) return PERSONAL_LEVELS[2];
  if (estimatedAbility < 1.6) return PERSONAL_LEVELS[3];
  if (estimatedAbility < 2.25) return PERSONAL_LEVELS[4];
  return PERSONAL_LEVELS[5];
}

function finishPlacementTest() {
  const { responses } = state.placement;
  const level = determineReadingLevel(responses);
  const correctCount = responses.filter((response) => response.correct).length;
  const tier = tierForLevel(level);
  state.userLevel = level;

  try {
    localStorage.setItem(levelStorageKey(), level);
    localStorage.setItem(levelUpdatedAtKey(), new Date().toISOString());
  } catch (error) {
    console.error(error);
    showToast("測驗結果無法儲存於此瀏覽器");
  }

  $("#levelBadge").textContent = `閱讀估級 ${level}`;
  $("#placementResultLevel").textContent = `你的初步閱讀估級：${level}`;
  const tierLabel = {
    basic: "基礎",
    intermediate: "中級",
    advanced: "高級",
  }[tier];
  $("#placementResultSummary").textContent =
    `答對 ${correctCount} / ${PLACEMENT_QUESTION_COUNT} 題，已先載入${tierLabel}練習教材。關閉後可隨時從上方切換基礎／中級／高級，不受估級限制。此結果只供閱讀分級參考，非正式 CEFR 檢定。`;
  $("#placementQuestionView").hidden = true;
  $("#placementResultView").hidden = false;
  loadLesson(tier).catch(handleLoadError);
}

async function initialize() {
  try {
    state.index = await fetchJson("./data/index.json");
    loadMemberProfiles();
    state.userLevel = localStorage.getItem(levelStorageKey());
    if (state.userLevel && PERSONAL_LEVELS.includes(state.userLevel)) {
      $("#levelBadge").textContent = `閱讀估級 ${state.userLevel}`;
    } else {
      state.userLevel = null;
    }
    await loadLesson(state.userLevel ? tierForLevel(state.userLevel) : "basic");
    document.querySelectorAll(".tier-button").forEach((button) => {
      button.addEventListener("click", () => loadLesson(button.dataset.tier).catch(handleLoadError));
    });
  } catch (error) {
    handleLoadError(error);
  }
}

function handleLoadError(error) {
  console.error(error);
  $("#lessonTitle").textContent = "教材載入失敗";
  showToast(error.message || "請確認已透過本機伺服器開啟");
}

function handleProfileError(error) {
  console.error(error);
  showToast(error.message || "成員資料處理失敗");
}

function handleBackupError(error) {
  console.error(error);
  showToast(error.message || "備份資料處理失敗");
}

function lessonIdIsValid(lessonId) {
  return /^\d{4}-\d{2}-\d{2}_(basic|intermediate|advanced)$/.test(lessonId);
}

function parseBackupTimestamp(value, fieldName) {
  if (typeof value !== "string") {
    throw new Error(`${fieldName} 必須是日期時間字串。`);
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    throw new Error(`${fieldName} 日期格式無效。`);
  }
  return timestamp;
}

function collectLocalBackupEntries(prefix, timestampPrefix, isDefaultMember = false) {
  const entries = new Map();
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (!key?.startsWith(prefix)) continue;
    const lessonId = key.slice(prefix.length);
    if (!lessonIdIsValid(lessonId)) continue;
    const value = localStorage.getItem(key);
    if (value === null) continue;
    const timestamp = localStorage.getItem(`${timestampPrefix}${lessonId}`);
    entries.set(lessonId, { value, updatedAt: timestamp || null });
  }

  if (isDefaultMember) {
    const legacyPrefix = prefix.startsWith("daily15-draft-")
      ? "daily15-draft-"
      : "daily15-completed-";
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(legacyPrefix)) continue;
      const lessonId = key.slice(legacyPrefix.length);
      if (!lessonIdIsValid(lessonId) || entries.has(lessonId)) continue;
      const value = localStorage.getItem(key);
      if (value !== null) entries.set(lessonId, { value, updatedAt: null });
    }
  }
  return entries;
}

async function createMemberBackup() {
  const now = new Date();
  const nowIso = now.toISOString();
  const cards = await getSrsCards();
  const draftPrefix = `daily15-draft-${state.memberId}-`;
  const completedPrefix = `daily15-completed-${state.memberId}-`;
  const drafts = collectLocalBackupEntries(
    draftPrefix,
    `daily15-draft-updated-${state.memberId}-`,
    state.memberId === "default"
  );
  const completed = collectLocalBackupEntries(
    completedPrefix,
    "",
    state.memberId === "default"
  );

  return {
    schema_version: 1,
    member_id: state.memberId,
    updated_at: nowIso,
    settings: {
      level: state.userLevel,
      interests: getInterests(),
      updated_at: state.userLevel
        ? localStorage.getItem(levelUpdatedAtKey()) || new Date(0).toISOString()
        : nowIso,
    },
    srs_cards: cards.map((card) => ({
      word: card.word,
      pos: card.pos,
      ipa: card.ipa,
      meaning_zh: card.meaning_zh,
      example: card.example,
      due_at: new Date(card.dueAt).toISOString(),
      interval_days: card.intervalDays,
      successful_reviews: card.successfulReviews,
      mastered: card.mastered,
      updated_at: new Date(card.updatedAt).toISOString(),
    })),
    completed_lessons: [...completed.entries()].map(([lesson_id, item]) => ({
      lesson_id,
      completed_at: item.value,
    })),
    drafts: [...drafts.entries()].map(([lesson_id, item]) => ({
      lesson_id,
      text: item.value,
      updated_at: item.updatedAt || nowIso,
    })),
  };
}

function validateMemberBackup(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("備份檔必須是 JSON 物件。");
  }
  if (data.schema_version !== 1) {
    throw new Error(`不支援此備份版本：${data.schema_version ?? "未知"}。`);
  }
  const backupUpdatedAt = parseBackupTimestamp(data.updated_at, "updated_at");
  const sourceMember = normalizeMemberSlug(data.member_id);
  if (!data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) {
    throw new Error("備份缺少 settings 設定。");
  }
  const level = data.settings.level;
  if (level !== null && !PERSONAL_LEVELS.includes(level)) {
    throw new Error("備份中的程度標籤無效。");
  }
  const interests = data.settings.interests;
  if (
    interests !== undefined
    && (
      !Array.isArray(interests)
      || interests.some((interest) =>
        !INTEREST_OPTIONS.some((option) => option.id === interest)
      )
    )
  ) {
    throw new Error("備份中的主題興趣設定無效。");
  }
  const settingsUpdatedAt = data.settings.updated_at
    ? parseBackupTimestamp(data.settings.updated_at, "settings.updated_at")
    : backupUpdatedAt;
  if (
    !Array.isArray(data.srs_cards)
    || !Array.isArray(data.completed_lessons)
    || !Array.isArray(data.drafts)
  ) {
    throw new Error("備份中的 SRS、完成紀錄與草稿必須是陣列。");
  }

  const srsCards = data.srs_cards.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`第 ${index + 1} 張 SRS 卡片格式錯誤。`);
    }
    const word = typeof item.word === "string" ? item.word.trim() : "";
    if (!word || word.length > 100) throw new Error(`第 ${index + 1} 張卡片的單字無效。`);
    const textField = (field, maxLength) => {
      const value = item[field] ?? "";
      if (typeof value !== "string" || value.length > maxLength) {
        throw new Error(`${word} 的 ${field} 欄位無效。`);
      }
      return value;
    };
    const dueAt = parseBackupTimestamp(item.due_at, `${word}.due_at`);
    const updatedAt = parseBackupTimestamp(item.updated_at, `${word}.updated_at`);
    if (
      !Number.isInteger(item.interval_days)
      || item.interval_days < 0
      || !Number.isInteger(item.successful_reviews)
      || item.successful_reviews < 0
      || typeof item.mastered !== "boolean"
    ) {
      throw new Error(`${word} 的複習排程欄位無效。`);
    }
    return {
      word,
      pos: textField("pos", 50),
      ipa: textField("ipa", 100),
      meaning_zh: textField("meaning_zh", 2000),
      example: textField("example", 5000),
      dueAt,
      intervalDays: item.interval_days,
      successfulReviews: item.successful_reviews,
      mastered: item.mastered,
      updatedAt,
    };
  });

  const completedLessons = data.completed_lessons.map((item) => {
    if (!item || typeof item !== "object" || !lessonIdIsValid(item.lesson_id)) {
      throw new Error("備份包含無效的完成課程識別碼。");
    }
    parseBackupTimestamp(item.completed_at, `${item.lesson_id}.completed_at`);
    return { lessonId: item.lesson_id, completedAt: item.completed_at };
  });

  const drafts = data.drafts.map((item) => {
    if (!item || typeof item !== "object" || !lessonIdIsValid(item.lesson_id)) {
      throw new Error("備份包含無效的草稿課程識別碼。");
    }
    if (typeof item.text !== "string" || item.text.length > 100_000) {
      throw new Error(`${item.lesson_id} 的草稿內容無效或過長。`);
    }
    parseBackupTimestamp(item.updated_at, `${item.lesson_id}.updated_at`);
    return { lessonId: item.lesson_id, text: item.text, updatedAt: item.updated_at };
  });

  return {
    sourceMember,
    backupUpdatedAt,
    settings: { level, interests: interests || [], updatedAt: settingsUpdatedAt },
    srsCards,
    completedLessons,
    drafts,
  };
}

async function importMemberBackup(file) {
  if (!file) throw new Error("請先選擇 JSON 備份檔。");
  if (file.size > 5 * 1024 * 1024) throw new Error("備份檔不可大於 5 MB。");
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (error) {
    throw new Error(`無法讀取 JSON 備份：${error.message}`);
  }
  const backup = validateMemberBackup(parsed);
  const existingCards = new Map((await getSrsCards()).map((card) => [card.id, card]));
  const updatedCards = new Map();
  for (const card of backup.srsCards) {
    const id = srsCardId(card.word);
    const current = updatedCards.get(id) || existingCards.get(id);
    if (!current || card.updatedAt > current.updatedAt) {
      updatedCards.set(id, {
        ...card,
        id,
        memberId: state.memberId,
      });
    }
  }
  await saveSrsCards([...updatedCards.values()]);

  let mergedCompletions = 0;
  for (const item of backup.completedLessons) {
    const key = completionStorageKey(item.lessonId);
    const legacyKey = `daily15-completed-${item.lessonId}`;
    const current = localStorage.getItem(key)
      || (state.memberId === "default" ? localStorage.getItem(legacyKey) : null);
    const currentTimestamp = current ? Date.parse(current) : 0;
    const incomingTimestamp = Date.parse(item.completedAt);
    if (!Number.isFinite(currentTimestamp) || incomingTimestamp > currentTimestamp) {
      localStorage.setItem(key, item.completedAt);
      mergedCompletions += 1;
    }
  }

  let mergedDrafts = 0;
  for (const item of backup.drafts) {
    const draftKey = draftStorageKey(item.lessonId);
    const updatedKey = draftUpdatedAtKey(item.lessonId);
    const currentTimestamp = Date.parse(localStorage.getItem(updatedKey) || "") || 0;
    if (Date.parse(item.updatedAt) > currentTimestamp) {
      localStorage.setItem(draftKey, item.text);
      localStorage.setItem(updatedKey, item.updatedAt);
      mergedDrafts += 1;
    }
  }

  let levelChanged = false;
  if (
    backup.settings.level
    && backup.settings.updatedAt > (Date.parse(localStorage.getItem(levelUpdatedAtKey()) || "") || 0)
  ) {
    localStorage.setItem(levelStorageKey(), backup.settings.level);
    localStorage.setItem(levelUpdatedAtKey(), new Date(backup.settings.updatedAt).toISOString());
    state.userLevel = backup.settings.level;
    $("#levelBadge").textContent = `閱讀估級 ${state.userLevel}`;
    levelChanged = true;
  }

  if (
    backup.settings.updatedAt
    > (Date.parse(localStorage.getItem(levelUpdatedAtKey()) || "") || 0)
  ) {
    saveInterests(backup.settings.interests || []);
  }

  if (levelChanged) {
    await loadLesson(tierForLevel(state.userLevel));
  } else {
    await renderVocabulary();
    renderDiscussion();
  }
  showToast(
    `備份已合併至 ${state.memberId}（單字 ${updatedCards.size}、完成紀錄 ${mergedCompletions}、草稿 ${mergedDrafts}）`
  );
}

async function downloadMemberBackup() {
  const backup = await createMemberBackup();
  const blob = new Blob([`${JSON.stringify(backup, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `daily15-${state.memberId}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("JSON 備份已下載");
}

document.querySelectorAll(".phase").forEach((button) => {
  button.addEventListener("click", () => setPhase(Number(button.dataset.phase)));
});

$("#startButton").addEventListener("click", () => {
  startTimer();
  setPhase(1);
});

$("#placementButton").addEventListener("click", startPlacementTest);
$("#closePlacement").addEventListener("click", () => $("#placementDialog").close());
$("#restartPlacement").addEventListener("click", startPlacementTest);
$("#placementDialog").addEventListener("close", () => {
  clearTimeout(state.placement?.timeoutId);
});

$("#profileButton").addEventListener("click", () => {
  renderMemberControls();
  $("#profileDialog").showModal();
});
$("#closeProfile").addEventListener("click", () => $("#profileDialog").close());
$("#switchMember").addEventListener("click", () =>
  switchMember($("#memberSelect").value).catch(handleProfileError)
);
$("#createMember").addEventListener("click", () => createMember().catch(handleProfileError));
$("#profileDialog").addEventListener("close", () => {
  $("#newMemberName").value = "";
});

$("#backupButton").addEventListener("click", () => {
  $("#backupMemberName").textContent = state.memberId;
  $("#backupFile").value = "";
  $("#importBackup").disabled = true;
  $("#backupDialog").showModal();
});
$("#closeBackup").addEventListener("click", () => $("#backupDialog").close());
$("#exportBackup").addEventListener("click", () =>
  downloadMemberBackup().catch(handleBackupError)
);
$("#backupFile").addEventListener("change", (event) => {
  $("#importBackup").disabled = !event.target.files?.length;
});
$("#importBackup").addEventListener("click", () => {
  const file = $("#backupFile").files?.[0];
  if (!file) {
    showToast("請先選擇 JSON 備份檔");
    return;
  }
  if (!window.confirm(`將備份資料合併至目前成員「${state.memberId}」，確定繼續？`)) return;
  importMemberBackup(file)
    .then(() => {
      $("#backupFile").value = "";
      $("#importBackup").disabled = true;
    })
    .catch(handleBackupError);
});
$("#backupDialog").addEventListener("close", () => {
  $("#backupFile").value = "";
  $("#importBackup").disabled = true;
});

$("#listenButton").addEventListener("click", speakArticle);
$("#translationButton").addEventListener("click", () => {
  state.translationVisible = !state.translationVisible;
  $("#translationButton").classList.toggle("active", state.translationVisible);
  $("#translationButton").setAttribute("aria-pressed", String(state.translationVisible));
  $("#translationButton").textContent = state.translationVisible ? "一般文章閱讀" : "逐句對照翻譯";
  renderArticle();
  if (state.translationVisible) {
    const translatedCount = state.lesson.sentences
      .filter((sentence) => sentence.translation_zh).length;
    showToast(
      translatedCount
        ? "已切換逐句對照與跟讀模式"
        : "本課程目前沒有逐句翻譯資料，仍可進行跟讀"
    );
  }
});
$("#glossarySearchForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const searchTerm = $("#glossarySearch").value.trim();
  if (!searchTerm) {
    showToast("請輸入或選取文章中的英文單字");
    return;
  }
  showGlossaryEntry(searchTerm).catch(handleDictionaryLookupError);
});
$("#stopButton").addEventListener("click", () => {
  window.speechSynthesis?.cancel();
  state.currentSentence = null;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = null;
});
$("#speechRate").addEventListener("change", (event) => {
  state.utteranceRate = Number(event.target.value);
});

$("#saveAnswer").addEventListener("click", () => {
  if (!state.lesson) return;
  try {
    localStorage.setItem(draftStorageKey(state.lesson.lesson_id), $("#answerText").value);
    localStorage.setItem(draftUpdatedAtKey(state.lesson.lesson_id), new Date().toISOString());
    showToast("草稿已儲存");
  } catch (error) {
    handleProfileError(error);
  }
});

$("#showChecklist").addEventListener("click", () => {
  $("#checklist").classList.toggle("visible");
  $("#fallbackSample").classList.toggle("visible");
});

const installButton = $("#installApp");
let deferredInstallPrompt = null;
const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isIos = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

if (!isStandalone) {
  if (isIos) installButton.hidden = false;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
  });

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) {
      showToast("iPhone／iPad：請在 Safari 點分享，再選「加入主畫面」。");
      return;
    }

    try {
      await deferredInstallPrompt.prompt();
      const { outcome } = await deferredInstallPrompt.userChoice;
      showToast(outcome === "accepted" ? "Daily15 已加入安裝流程" : "已取消安裝");
    } catch (error) {
      console.error("PWA installation prompt failed:", error);
      showToast("無法開啟安裝提示，請使用瀏覽器選單安裝。");
    } finally {
      deferredInstallPrompt = null;
      installButton.hidden = true;
    }
  });

  window.addEventListener("appinstalled", () => {
    installButton.hidden = true;
    showToast("Daily15 已安裝");
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(console.error);
  });
}

initialize();
