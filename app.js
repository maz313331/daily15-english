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
  placementQuestions: null,
  placement: null,
  userLevel: null,
  memberId: "default",
  members: ["default"],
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
  state.currentSentence = null;
  state.currentSentenceButton?.classList.remove("active");
  state.currentSentenceButton = null;
  state.tier = tier;
  const tierPath = state.index.lessons[0].tiers[tier];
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
  renderDiscussion();
  showToast(`${state.lesson.target_cefr} 教材已載入`);
}

function openSrsDatabase() {
  if (state.database) return Promise.resolve(state.database);
  if (!("indexedDB" in window)) {
    return Promise.reject(new Error("此瀏覽器不支援 IndexedDB，無法保存複習字庫。"));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("daily15-learning", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("srs")) {
        const store = database.createObjectStore("srs", { keyPath: "id" });
        store.createIndex("memberId", "memberId", { unique: false });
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
    const dueCards = (await getSrsCards())
      .filter((card) => card.memberId === state.memberId && !card.mastered && card.dueAt <= now)
      .sort((a, b) => a.dueAt - b.dueAt)
      .slice(0, 8);

    container.innerHTML = dueCards.map((card) => `
      <article class="vocab-card">
        <strong>${escapeHtml(card.word)}</strong>
        <button class="vocab-pronounce secondary-button" type="button" data-pronounce-word="${escapeHtml(card.word)}">🔊 發音</button>
        <em>${escapeHtml(card.ipa)} · ${escapeHtml(card.pos)}</em>
        <p>${escapeHtml(card.meaning_zh)}<br>${escapeHtml(card.example || "")}</p>
        <div class="srs-actions">
          <button class="secondary-button" type="button" data-grade="again" data-word="${escapeHtml(card.word)}">不認識</button>
          <button class="secondary-button" type="button" data-grade="hard" data-word="${escapeHtml(card.word)}">模糊</button>
          <button class="primary-button" type="button" data-grade="easy" data-word="${escapeHtml(card.word)}">熟練</button>
        </div>
      </article>
    `).join("");

    status.textContent = dueCards.length
      ? `今日顯示 ${dueCards.length} 張到期卡片（最多 8 張），依逾期時間排序。`
      : "目前沒有到期單字；完成精讀後，今日重點單字會加入複習字庫。";

    container.querySelectorAll("[data-grade]").forEach((button) => {
      button.addEventListener("click", () =>
        gradeSrsCard(button.dataset.word, button.dataset.grade).catch(handleStorageError)
      );
    });
    container.querySelectorAll("[data-pronounce-word]").forEach((button) => {
      button.addEventListener("click", () => speakWord(button.dataset.pronounceWord));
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
  if (state.lesson.sentences?.length) {
    const paragraphs = new Map();
    state.lesson.sentences.forEach((sentence, index) => {
      if (!paragraphs.has(sentence.paragraph_index)) paragraphs.set(sentence.paragraph_index, []);
      paragraphs.get(sentence.paragraph_index).push({ sentence, index });
    });

    const glossaryKeyByNormalized = new Map(
      Object.keys(state.lesson.glossary).map((key) => [key.toLowerCase().replace(/\s+/g, " ").trim(), key])
    );
    for (const [normalized, key] of [...glossaryKeyByNormalized]) {
      const words = normalized.split(" ");
      const lastWord = words.pop();
      const prefix = words.length ? `${words.join(" ")} ` : "";
      const plural = /[^aeiou]y$/.test(lastWord)
        ? `${lastWord.slice(0, -1)}ies`
        : /(s|x|z|ch|sh)$/.test(lastWord)
          ? `${lastWord}es`
          : `${lastWord}s`;
      glossaryKeyByNormalized.set(`${prefix}${plural}`, key);
    }
    const glossaryPattern = glossaryKeyByNormalized.size
      ? new RegExp(
        `\\b(${[...glossaryKeyByNormalized.keys()]
          .sort((a, b) => b.length - a.length)
          .map((key) => key.split(/\s+/).map(escapeRegExp).join("\\s+"))
          .join("|")})\\b`,
        "gi"
      )
      : null;
    const renderSentenceText = (text) => {
      if (!glossaryPattern) return escapeHtml(text);
      return text.split(glossaryPattern).map((part) => {
        const key = glossaryKeyByNormalized.get(part.toLowerCase().replace(/\s+/g, " ").trim());
        return key
          ? `<button class="article-word" type="button" data-word="${escapeHtml(key)}">${escapeHtml(part)}</button>`
          : escapeHtml(part);
      }).join("");
    };

    $("#articleText").innerHTML = [...paragraphs.values()]
      .map((paragraph) => `<p>${paragraph.map(({ sentence, index }) => `
        <span class="sentence-text">${renderSentenceText(sentence.text)}</span>
        <button class="sentence-button" type="button" data-sentence-index="${index}" aria-label="朗讀第 ${index + 1} 句" title="朗讀句子">🔊</button>
      `).join(" ")}</p>`)
      .join("");
    $("#articleText").querySelectorAll(".sentence-button").forEach((button) => {
      const index = Number(button.dataset.sentenceIndex);
      button.addEventListener("click", () => speakSentence(state.lesson.sentences[index].text, button));
    });
    $("#articleText").querySelectorAll(".article-word").forEach((button) => {
      button.addEventListener("click", () => showGlossaryEntry(button.dataset.word));
    });
  }
}

function showGlossaryEntry(key) {
  const entry = state.lesson.glossary[key];
  $("#glossaryDetail").innerHTML = `
    <strong>${escapeHtml(entry.word)}</strong>
    <span> · ${escapeHtml(entry.ipa)} · ${escapeHtml(entry.pos)}</span>
    <p>${escapeHtml(entry.meaning_zh)}</p>
    <button id="pronounceGlossaryWord" class="secondary-button" type="button">🔊 播放發音</button>
    <button id="collectGlossaryWord" class="secondary-button" type="button">收藏單字</button>
  `;
  $("#pronounceGlossaryWord").addEventListener("click", () => speakWord(entry.word));
  $("#collectGlossaryWord").addEventListener("click", () =>
    addToSrs(entry).catch(handleStorageError)
  );
}

function renderGlossary() {
  const entries = Object.entries(state.lesson.glossary);
  $("#glossaryList").innerHTML = entries.map(([key, entry]) => `
    <button class="glossary-word" type="button" data-word="${escapeHtml(key)}">
      ${escapeHtml(entry.word)}
    </button>
  `).join("");
  $("#glossaryDetail").textContent = "點擊單字查看解釋";

  document.querySelectorAll(".glossary-word").forEach((button) => {
    button.addEventListener("click", () => showGlossaryEntry(button.dataset.word));
  });
}

function renderQuiz() {
  $("#quiz").innerHTML = state.lesson.quiz.map((item, index) => `
    <div class="quiz-item" data-answer="${item.answer_index}">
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
        button.classList.add(selected === answer ? "correct" : "wrong");
        if (selected !== answer) {
          item.querySelector(`[data-option="${answer}"]`).classList.add("correct");
        }
        state.quizAnswered.add(Number(item.dataset.question));
        checkPhase2Completion();
      });
    });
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

function setPhase(phase) {
  document.querySelectorAll(".phase").forEach((button) => {
    button.classList.toggle("active", button.dataset.phase === String(phase));
  });
  document.querySelectorAll(".phase-panel").forEach((panel) => panel.classList.remove("active"));
  $(`#phase${phase}`).classList.add("active");
  if (phase === 2 && state.lesson && !state.phase2StartedAt) {
    state.phase2StartedAt = Date.now();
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
    settings: { level, updatedAt: settingsUpdatedAt },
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
