# 專案需求規格書 (SPEC.md) - Daily15 English

## 1. 專案概述 (Project Overview)
* **專案名稱**：Daily15 English（15 分鐘分級自動化英文自學系統）
* **目標客群**：非公開封閉群組（個人、家庭及親友同好，上限 50 人）。現行本機版不需註冊；後續跨裝置同步需另行加入個人帳號與雲端資料隔離。
* **核心價值**：結合「可理解性輸入 (i+1)」、「主動回想 (Active Recall)」與「間隔重複 (SRS)」，透過每日自動化管線產出分級時事教材，實現每天 15 分鐘手機優先的無痛沉浸式學習。
* **系統架構（現行本機優先；雲端同步列為後續階段）**：
  * **學習主體（網頁版 PWA）**：React + Vite + Tailwind CSS（或 Vanilla JS），可部署於 GitHub Pages / Cloudflare Pages；現行學習進度與選配 API Key 保存於使用者裝置本機。未來跨裝置同步須另接具登入驗證與資料庫的服務，靜態網站主機本身不作為使用者資料庫。
  * **自動化管線**：GitHub Actions 每日定時執行 Python 腳本 + Gemini API (Free Tier) + `edge-tts`。
  * **早安喚醒（選配）**：Telegram Bot 單向群組廣播（優先推薦，每日發送 1 則今日標題與網頁連結，提示使用手機外部瀏覽器開啟或加入主畫面；LINE 僅支援單一群組廣播以符合免費每月 200 則額度）。

---

## 2. 系統核心模組與功能規格 (Functional Requirements)

### 模組 A：動態能力評估與分級適配 (Adaptive Leveling)
* **A1. 初始定錨測驗**：
  * 目前範圍為**閱讀程度估級**，不宣稱正式 CEFR 檢定，也不代表整體英文能力；不測聽力、口說或寫作。
  * 前端內建 40 篇原創閱讀題（A2／B1／B2／C1 各 10 題），涵蓋主旨、細節、推論與語境詞義；依作答結果自適應抽取 12 題。
  * 顯示初步閱讀級別與建議教材，結果保存在使用者裝置；允許重新測驗及手動切換教材。題目不得複製受版權保護的正式考題。
* **A2. 個人標籤與教材版本固定映射（3 級教材）**：
  * 系統內部維護 6 級個人程度標籤：`A2`、`A2+`、`B1`、`B1+`、`B2`、`C1`。
  * 後端每日固定產出 3 個難度版本教材：`basic` (A2–B1)、`intermediate` (B1+–B2)、`advanced` (B2+–C1)。
  * **映射規則**：`A2 / A2+ / B1` 讀取 `basic`；`B1+ / B2` 讀取 `intermediate`；`B2+ / C1` 讀取 `advanced`。
* **A3. i+1 動態難度調整與完讀門檻**：
  * **有效完讀 (`completed`) 定義**：使用者在階段 2 停留 ≥ 60 秒 **且** 送出 2 題閱讀理解測驗，才標記為完讀並結算生字率（重複閱讀同一 `(date, tier)` 不重複計算）。
  * **生字點擊率公式**：`文章內文不重複點擊單字數（排除預設 5 個核心單字） ÷ 教材 word_count`（若 `word_count <= 0` 則略過計算）。
  * **調級規則**：連續 3 篇 `< 5%` 調升半級（最高鎖定於 `C1`）；連續 2 篇 `> 15%` 調降半級（最低鎖定於 `A2`）。

### 模組 B：每日自動化教材管線 (GitHub Actions Pipeline)
* **B1. 排程時區與並發防護**：
  * Cron 設於 UTC `21:45`（台灣時間 `05:45`，預留 15 分鐘 GitHub 排隊緩衝），腳本強制使用 `Asia/Taipei` 作為教材 `date` 命名基準。
  * 設定 workflow `concurrency` 鎖定，且腳本具備冪等性（若當日有效教材已存在且非手動強制重跑，則直接安全退出）。
* **B2. RSS 抓文、去重與候選備援池**：
  * 來源清單涵蓋 4–5 個無硬性 Paywall 的英語新聞 RSS（如 BBC Technology, NPR Science, The Guardian Business, MIT News）。
  * 優先抓過去 24 小時內文章，無適合者自動放寬至 72 小時；比對近 14 天 `data/history_urls.json` 去重。
  * 萃取正文需達 **≥ 180 words**，挑出 Top 3 候選文章依序嘗試改寫，單篇失敗自動輪替下一篇。
* **B3. 多難度改寫與內嵌離線詞彙表**：
  * 分 3 次獨立呼叫 Gemini API 生成 `basic` / `intermediate` / `advanced`（每次間隔 `sleep(5)` 防 429，遇 `429/500/503` 採指數退避重試）。
  * 強制使用 Structured Output + Pydantic 驗證結構完整性，每篇約 220–280 字，包含：
    1. 改寫後標題、分段與句子清單（含後端預先計算之 `word_count`）。
    2. **內嵌詞彙表 (`glossary`)**：15–25 個文中關鍵難字/片語（含詞形變化對應、詞性、IPA 音標、中文釋義、例句、用法與常見搭配），供基礎模式與離線零延遲查詢。
    3. 5 個重點單字 (`vocabulary`)、1 個重點句型 (`key_pattern`)、2 題閱讀理解 (`quiz`)、2 題開放式問題與參考範本 (`discussion_prompts`)。
  * 使用仍受支援且具結構化輸出能力的模型；遇 404 切換備援模型，遇 429／5xx 重試；若輸出未通過結構驗證，回饋錯誤並要求原模型修正一次，再切換備援模型。錯誤日誌須保留已遮蔽憑證的狀態資訊，避免依賴已退役模型。
* **B4. 語音生成 (`edge-tts`) 與單句時間軸**：
  * 針對 3 個版本分別產出 MP3，並利用 `SentenceBoundary` 事件（或逐句合併）產出精確的單句 `start_ms` / `end_ms`。
  * **局部降級機制**：若 TTS 重試 3 次仍失敗，允許將 `audio_url` 設為 `null` 先行發布純文字版教材（前端自動改用 `window.speechSynthesis`）。
* **B5. 原子化發佈、體積控管與推播告警**：
  * 所有產物先寫入暫存區，通過 JSON Schema 與 MP3 檔案大小（`> 30 KB`）檢查後，再原子化更新 `data/lessons/YYYY-MM-DD/` 與 `data/index.json`。
  * **Repo 容量控管**：僅保留近 30 天歷史檔案（或將 MP3 託管於 GitHub Release Assets），避免 `.git` 膨脹突破 GitHub Pages 限制。
  * 更新成功後發送群組每日早安通知；若管線失敗則**不發群組通知**，僅私訊管理員異常告警。

### 模組 C：15 分鐘專注學習介面 (15-Min Focus Flow)
頂部固定顯示「15 分鐘倒數計時器」（以 `Date.now()` 目標時間戳差值計算，抗手機休眠漂移）、「三階段進度條」與「API 連線狀態燈號」：
* **階段 1：SRS 單字熱身 (00:00 - 03:00)**
  * **字庫來源**：完成階段 2 後自動將當日 5 個核心單字入庫，另支援閱讀時手動收藏單字。
  * **SM-2 簡化版**：`不認識 (1天)`、`模糊 (3天)`、`熟練 (7天 -> 21天 -> 標記為已掌握)`。每日最多抽取 8 張，依「逾期天數最多者」優先。
* **階段 2：精讀與跟讀 (03:00 - 10:00)**
  * **查字降級鏈**：`當篇內嵌 glossary (完全離線) -> IndexedDB 共用快取 (上限 500 筆 LRU) -> Dictionary API (2.5s timeout) -> MyMemory 參考中譯 (最多翻譯 3 條釋義)`。
  * 線上字典提供英文釋義、詞性、音標、同義詞與可用例句；例句缺漏時回退至文章語境。字典資料附 Wiktionary／CC BY-SA 3.0 來源標示；首次查詢需網路，之後快取可離線查看。查詢只傳單字及字典釋義，不傳整篇文章。
  * **同步與單句跟讀 (Shadowing)**：依 `sentences[].start_ms/end_ms` 提供單句點擊與循環重播，支援 `0.8x / 1.0x / 1.2x` 語速；無音檔時自動切換瀏覽器原生語音。
  * **快速測驗**：完成 2 題閱讀理解單選題。
* **階段 3：AI 輸出與教練回饋 (10:00 - 15:00)**
  * 支援打字與語音輸入；啟動時先偵測 `SpeechRecognition` 支援度，若於不支援環境（如 LINE / Telegram 內嵌瀏覽器）則隱藏麥克風並引導使用系統鍵盤聽寫。
  * 輸入內容即時暫存草稿；**有個人 Key 且連線成功**由 Gemini 批改與提供母語者改寫建議；**無 Key、斷網或遇 429/API 錯誤時**，自動切換顯示「自我檢核清單 + 參考範例作答」，並保留「稍後重試批改」按鈕，確保使用者不卡關並正常結算 Streak。

### 模組 E：個人 Gemini API 教練（下一階段）
* **目標**：使用者可選填自己的 Gemini API Key，解鎖單字語境解析與階段 3 英文作文批改，不影響免 Key 模式。
* **分階段時程**：預估約 3–5 天；第一階段先完成設定與單字解析，第二階段再完成作文批改與降級設計。
* **儲存與隔離**：Key 依成員及裝置儲存在瀏覽器；一般個人裝置可選擇本機儲存，共用或公用裝置可選擇僅本次瀏覽儲存。
* **安全規範**：Key 不得進入 GitHub Repository、教材 JSON、匯出備份、前端頁面原始碼或一般學習資料；匯出備份須明確排除 Key。
* **功能範圍**：
  1. 設定頁新增啟用／停用、清除 Key、儲存方式與連線測試。
  2. 個人 Gemini 教練可進一步分析單字在當篇文章中的語境、用法差異與常見搭配；基礎字典查詢由 Dictionary API 提供。
  3. 階段 3 草稿可取得文法、詞彙、結構與母語者改寫建議。
  4. 請求需有模型清單、逾時、單一佇列、限流、404／429／5xx／無網路降級及稍後重試。
* **使用限制**：前端直連個人 Key 時，應引導使用者設定 API 使用限制與 HTTP Referrer 網域白名單；公用裝置不建議儲存。
* **降級要求**：無 Key、Key 無效、額度不足、斷網或 API 回應失敗時，仍可使用內嵌詞彙、例句、快速測驗、自我檢核清單與參考範例，不得阻擋學習進度。

### 模組 D：多人隔離、儲存分層與中斷補課 (Multi-Profile & Persistence)
* **D1. 成員隔離與儲存分層**：
  * 成員代號強制正規化（trim + lowercase slug），支援上限 50 人切換不互相覆蓋。
  * **儲存分層**：`localStorage` 僅存輕量設定（目前成員、等級、Streak、API Key），避免超過 5 MB 上限；`IndexedDB` 存放 SRS 字庫、歷史作答紀錄與共用 AI 單字快取。
* **D2. 學習數據與安全備份**：
  * 記錄 Streak（可選配每週 1 次自動冷凍護盾）、累計字數、已掌握單字數與難度曲線。
  * 提供 JSON 匯出/匯入（作為人工備份與搬移方式）；**匯出資料嚴禁包含任何 API Key**，匯入時依 `schema_version` 與 `updated_at` 支援合併（Merge）而非盲目覆寫。
* **D3. 中斷使用與補課機制**：
  * 當天未使用不影響任何難度指標。首頁預設載入「今日最新教材」，下方另提供「近 7 天未讀課程」入口方便補課。
* **D4. 跨裝置帳號與雲端同步（後續階段，現階段不啟用）**：
  * 使用者可在不同電腦與手機登入同一帳號，取得同一份程度、SRS 字庫、完成紀錄、Streak 與草稿；未登入時仍可使用本機模式。
  * 雲端資料以驗證後的帳號 ID 隔離，資料庫政策必須強制使用者只能讀寫自己的資料；前端不得持有資料庫管理員／service-role 金鑰。
  * 維持離線可讀與本機快取；離線期間的變更排入同步佇列，恢復連線後以冪等方式上傳。採每筆資料的更新時間與刪除標記處理衝突，避免舊資料覆蓋新資料或刪除項目復活。
  * 個人 Gemini API Key 預設仍只存在該裝置，不納入雲端同步、JSON 備份或一般學習資料；換裝置需重新設定，除非未來另行設計安全的伺服器端代理。
  * 首次同步前須告知使用者將上傳的資料並取得同意；提供資料匯出、帳號刪除及雲端資料清除流程。從本機升級時先預覽將匯入的筆數，不得未經確認直接覆蓋本機資料。
  * 身分驗證方式、服務供應商、資料區域、費用及正式部署須另行評估並取得使用者明確同意；本規格記錄需求不代表已建立帳號、專案或服務。

---

## 3. 雙軌 API Key 管理與安全規範

* **系統自動化側（管理員）**：
  * `GEMINI_API_KEY`、`TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`、`TELEGRAM_ADMIN_CHAT_ID` 一律存放於 **GitHub Repository Secrets**，僅於 Actions 執行期注入，絕不進入前端或 Git 檔案。
* **個人進階側（50 位親友選配・內建於 App「設定」頁說明）**：
  * **模式一：免填 API Key（開箱即用・基礎模式）** — 可完整使用分級閱讀、MP3/單句跟讀、SRS 複習、內嵌離線詞彙查詢、閱讀測驗與範例作答對照。
  * **模式二：自備免費 Gemini API Key（AI 個人教練模式）** — 額外解鎖句子語境單字解析、初期短文定錨與階段 3 即時文法批改。提供「1 分鐘 Google AI Studio 免費申請教學（無需綁卡）」，Key **僅存於使用者瀏覽器本機**（一般個人裝置存 `localStorage`；公用/共用平板可勾選「僅本次瀏覽暫存」存於 `sessionStorage`）。
  * **安全強化**：前端設定嚴格 CSP 防護，並於教學中引導為個人 Key 設定 HTTP Referrer 網域白名單限制；前端實作模型優先序清單（遇模型下線 404 時自動 fallback 備援模型）。

---

## 4. 資料結構定義 (Data Schema)

### 4.1 全域索引檔 (`data/index.json`)
```json
{
  "latest_date": "2026-12-13",
  "lessons": [
    {
      "date": "2026-12-13",
      "title": "Sample Lesson Title",
      "category": "Technology",
      "tiers": {
        "basic": "data/lessons/2026-12-13/lesson_basic.json",
        "intermediate": "data/lessons/2026-12-13/lesson_intermediate.json",
        "advanced": "data/lessons/2026-12-13/lesson_advanced.json"
      }
    }
  ]
}
```

### 4.2 每日分級教材 (`data/lessons/YYYY-MM-DD/lesson_<tier>.json`)
* `lesson_id`: 字串（如 `"2026-12-13_basic"`）
* `date`: 字串 (`YYYY-MM-DD`, Asia/Taipei)
* `tier`: `"basic" | "intermediate" | "advanced"`
* `target_cefr`: `"A2-B1" | "B1+-B2" | "B2+-C1"`
* `word_count`: 整數（內文總字數）
* `source_url`, `category`, `title`
* `audio_url`: 字串或 `null`（如 `"./data/lessons/2026-12-13/audio_basic.mp3"`）
* `sentences`: 物件陣列 `[{ "id": 1, "paragraph_index": 0, "text": "...", "start_ms": 0, "end_ms": 3420 }]`
* `glossary`: 物件字典 `{ "<lowercase_word_or_phrase>": { "word": "...", "pos": "...", "ipa": "...", "meaning_zh": "..." } }`
* `vocabulary`: 5 個重點單字陣列 `[{ "word", "pos", "ipa", "meaning_zh", "example" }]`
* `key_pattern`: `{ "pattern", "explanation_zh", "example" }`
* `quiz`: 2 題陣列 `[{ "question", "options", "answer_index" }]`
* `discussion_prompts`: 2 題陣列 `[{ "question", "sample_answer", "checklist" }]`

---

## 5. PWA 離線快取與非功能性需求
1. **響應式設計 (Mobile-First)**：內文至少 18px、行高 1.7、單手好點擊、支援深色模式 (Dark Mode)。
2. **Service Worker 快取策略**：
   * App Shell（HTML/JS/CSS）：`Stale-While-Revalidate`。
   * `data/index.json`：`Network-First`（3 秒超時退回本機快取）。
   * 教材 JSON 與 MP3：進入課程時以標準完整 `GET`（避免 HTTP `206 Partial Content`）寫入 Cache Storage 並採 `Cache-First`，確保離線仍可閱讀與單句播放。
   * 若當日排程失敗未更新，自動讀取 `index.json` 中最近一期未讀的歷史教材。

---

## 6. 後續跨裝置同步方案評估（尚未申請／設定）

### 6.1 方案比較

| 方案 | 優點 | 限制／風險 | 評估 |
|---|---|---|---|
| **Supabase Auth + PostgreSQL** | 登入與關聯式資料庫整合；SRS、完成紀錄等資料適合關聯式結構；可用 Row Level Security 隔離帳號 | 需設計資料表、RLS、備份與登入流程；免費方案有用量限制，官方目前標示閒置一週可能暫停專案 | **首選候選**：適合小型多人 PWA；先用測試資料驗證 RLS 與同步，再決定是否正式採用 |
| **Firebase Authentication + Cloud Firestore** | Web SDK 整合成熟；支援登入及離線快取／恢復同步 | NoSQL 資料模型與查詢規則需熟悉；依讀寫量計費，需避免大量讀寫並評估供應商綁定 | 可行替代：若優先考量即時同步與離線 SDK，可另行比較 |
| **Appwrite Cloud 或自架** | 提供登入與資料 API；自架可提高部署控制權 | 自架需自行維護主機、更新、備份與監控；託管方案限制及費用需依採用時方案確認 | 可行替代：有自管主機需求時再評估 |
| **自建 API + PostgreSQL** | 架構、資料位置與存取政策最可控；避免把核心資料邏輯綁在特定 BaaS | 需自行處理登入、API、主機、資料庫安全、備份、監控與更新，維護成本最高 | 目前不建議作為第一版，除非已有後端維護需求 |
| **GitHub Pages / GitHub Repo / Gist** | 可保存程式碼或發布靜態前端 | Pages 是靜態主機，Repo/Gist 不是具帳號資料隔離的應用資料庫；不可安全地用來保存多人進度或 API Key | 不適合作為進度同步後端 |
| **JSON 匯出／匯入** | 不需後端，使用者可自行保管及搬移資料 | 手動操作、無即時同步；備份檔遺失或外流需由使用者承擔風險 | 保留為本機模式與雲端服務不可用時的備援 |

### 6.2 暫定建議與採用門檻

* 暫以 **Supabase Auth + PostgreSQL** 作為第一順位評估對象，**不是已定案或已申請**；Firebase 與 Appwrite 保留為替代選項。
* Supabase 官方價格與免費方案限制會變動；目前官方價格頁列有 Free 方案，並註明免費專案可能因一週閒置而暫停。正式採用前須重新確認價格、限制、資料區域、條款與備份需求：[Supabase Pricing](https://supabase.com/pricing)（評估日期：2026-12-13）。
* GitHub 可保存原始碼並託管前端；使用者進度應存於具身份驗證、資料存取政策及備份能力的後端，不得提交到公開 Repository。
* 申請／建立任何雲端服務、啟用計費、選擇資料區域或上傳真實使用者資料前，先向使用者確認；服務金鑰只放在伺服器端或受保護的 Secrets，不可放入前端。