# Daily15 English - 專案進度

## 2026-12-26

### 已完成
- 閱讀頁新增一般段落閱讀與逐句翻譯／跟讀模式切換，閱讀工具列固定於上方
- 離線詞彙增加 AI 例句、用法及常見搭配；文章詞彙可選取後查詢
- 未收錄單字改由 Dictionary API 線上查詢，MyMemory 提供參考中譯；結果連同來源與授權資訊快取至 IndexedDB（最多 500 筆）
- 每日產課擴增科技、工作、社會、健康、環境五類 RSS，依日期輪替並於該類無適合文章時自動改查其他類別
- 各成員依已勾選主題每日輪播教材；優先使用該主題最新文章，缺教材時退回偏好評分或最新教材

### 進行中
- 等待每日排程逐步建立非科技教材庫；現有歷史教材仍以科技為主，個人輪播會隨新主題教材累積而更完整

### 已驗證
- Python 測試 14 項、教材資料驗證、JavaScript 語法及 `git diff --check` 通過
- 瀏覽器驗證 `recently` 可取得線上英語釋義、參考中譯與字典例句，並能讀取本機快取結果
- 五類 RSS 來源可解析
- 瀏覽器驗證個人偏好會依日期輪播所選主題，五類皆可挑到相符教材

## 2026-12-13

### 已完成
- 建立專案目錄與規格骨架
- 建立 GitHub Actions 每日排程
- 建立每日教材管線與 Telegram 推播腳本
- 建立 2026-12-13 的三個難度教材範例
- 建立本機 Python `.venv`
- 安裝 `scripts/requirements.txt` 所列套件
- 新增專案資料驗證腳本 `scripts/validate_project.py`
- 建立可本機執行的 Vanilla JS PWA：難度切換、15 分鐘計時、精讀、離線詞彙、測驗與草稿儲存
- 建立本機伺服器腳本 `scripts/serve_local.py`
- 建立 PWA Manifest 與 Service Worker 離線快取
- 新增 IndexedDB 單字複習：到期排序、每日最多 8 張、不認識 1 天／模糊 3 天／熟練 7 天後 21 天並可標記掌握
- 閱讀滿 60 秒且完成 2 題測驗後，當日核心單字自動加入字庫；閱讀 glossary 可手動收藏
- 支援逐句點播、0.8x／1.0x／1.2x 語速與循環跟讀（瀏覽器原生語音）
- 新增 CEFR 參照的閱讀程度估級：40 篇原創題（A2／B1／B2／C1 各 10 題），每次自適應作答 12 題
- 測驗會將估級保存於本機，並自動載入對應 basic／intermediate／advanced 教材；重新測驗可更新結果
- 加入最多 50 位成員的 slug 管理；目前成員各自隔離程度、IndexedDB 複習卡、閱讀完成狀態及草稿
- 加入成員專屬 JSON 備份匯出／匯入，白名單輸出學習資料，不輸出 API Key；匯入驗證 schema_version 並按更新時間戳合併
- 新增本機啟動說明 `README.md`

### 已驗證
- Python 腳本語法編譯：通過
- `data/index.json` 與最新三版教材結構一致性：通過
- 必要欄位、詞彙表數量、測驗數量與難度標記：通過
- 驗證執行：`python scripts/validate_project.py`
- 本機 PWA：首頁、索引及基礎教材 JSON 均回傳 HTTP 200
- JavaScript 語法：通過 `node --check app.js`
- 閱讀估級測驗：題庫包含主旨、細節、推論及語境詞義；結果標示為非正式閱讀估級，不提供 CEFR 證書或聽說寫評量
- 瀏覽器實測完成 12 題閱讀估級流程：作答後顯示正誤與正確答案約 2 秒再換題；結果依估級載入練習，關閉視窗後可切換其他級別；測試後已還原本機估級資料
- 專案驗證腳本、9 項 Python 單元測試、`node --check app.js`、`node --check sw.js` 及 `git diff --check` 全部通過
- 瀏覽器實測：新增 `Test Profile` 後收藏單字，只在該成員顯示；切回 `default` 字庫仍為空
- 瀏覽器實測：基礎／中級難度切換成功
- 瀏覽器實測：精讀頁、離線詞彙與雙題測驗成功載入
- 瀏覽器實測：glossary 收藏後複習卡立即出現；評為熟練後排入 7 天並重新載入後保留
- 瀏覽器實測：兩題完成後，未滿 60 秒不結算；滿 60 秒自動將 5 個核心單字加入字庫
- Service Worker：App Shell 使用 stale-while-revalidate、索引 3 秒網路優先、教材資產 cache-first
- 瀏覽器實測：逐句點播按鈕、語速選項與循環跟讀控制已載入；點播操作成功
- 驗證完成後已移除此次測試新增的複習資料與完成標記，保留乾淨的本機學習狀態
- 程度測驗測試完成後已清除測試等級，保留「尚未測驗」的乾淨狀態
- 成員隔離測試結束後已移除臨時測試成員與測試單字，保留乾淨的 default 成員
- 預設成員保留舊版程度鍵與草稿／完成標記相容讀取，避免升級後遺失先前本機資料
- 前端靜態資產加入版本化路徑，避免 Service Worker 持續提供舊 JavaScript

備份功能驗證：
- 匯入較新的設定、SRS 卡、完成標記與草稿成功；隨後匯入較舊備份，0 筆更新，較新資料未被覆蓋
- 匯出 JSON Blob 可解析，schema_version 與欄位白名單正確；API Key／測試哨兵字串未輸出，成功提示已顯示
- `node --check app.js`、`node --check sw.js`、Python `compileall` 與 `python scripts/validate_project.py` 均通過
- 驗證後已清除測試複習卡、程度、草稿與完成標記
- 新增 PWA 192／512 PNG 圖示、Manifest 安裝資訊、iOS 主畫面圖示與瀏覽器安裝提示按鈕；Service Worker 快取版號更新為 `daily15-v9`
- 瀏覽器驗證兩種圖示載入及尺寸正確；Service Worker 控制頁面且快取版本為 `daily15-v9`
- 離線瀏覽器測試：`navigator.onLine` 為 false 時，索引 JSON、程度題庫及 PWA 圖示仍由快取回應 HTTP 200
- 安裝流程以模擬 `beforeinstallprompt` 事件驗證按鈕顯示及成功提示；整合瀏覽器未提供真實作業系統安裝提示，尚未做實機安裝確認
- Windows 執行每日腳本時發現缺少 IANA 時區資料；新增 `tzdata>=2025.1` 並安裝至 `.venv`，之後可正確載入 `Asia/Taipei`
- 無 Secrets 執行管線時，確認當日教材已存在會安全略過，未呼叫 RSS、Gemini、TTS 或 Telegram；教材結構驗證通過
- 修正 Telegram 失敗通知不得退回群組的路由，新增管理員專用 `TELEGRAM_ADMIN_CHAT_ID`；3 個 mock 單元測試通過（無真實網路請求）
- 公開 RSS 候選擷取實測找到 3 篇合格候選（Guardian、NPR），未寫入教材或歷史紀錄
- `edge-tts` 使用合成英文測試成功，產生 313,200-byte 暫存 MP3 後已刪除
- GitHub Actions 首次真實生成嘗試（run 49109246623）在 Gemini 模型請求失敗，未產生教材或提交資料；log 顯示 `GEMINI_API_KEY` 已注入但遮蔽，不能據此確認 Key 有效
- 對照 Google 官方模型生命週期：`gemini-2.0-flash` 已於 2026-06-01 關閉，`gemini-2.5-flash` 已於 2026-12-01 退役；改用仍支援結構化輸出的 `gemini-3.5-flash-lite` 與 `gemini-3.6-flash`
- 第二次 Actions run（49110953258）已成功收到 Gemini JSON，但 `glossary` 只有 4 筆，未達 15 筆下限，因此未產生教材或提交
- 加入明確詞彙數提示；schema 驗證失敗時回傳錯誤摘要並要求原模型修正一次，再試備援模型。Gemini mock 測試 6 項、Telegram mock 測試 3 項，共 9 項通過
- 第三次 Actions run [49111552866](https://github.com/maz313331/daily15-english/actions/runs/49111552866) 使用修正後版本成功；教材生成及提交步驟皆通過
- 自動提交 [2ef6b959](https://github.com/maz313331/daily15-english/commit/2ef6b959f07b7d97134b5a33d3a41cf3de92f647)，包含 2026-12-13 basic／intermediate／advanced 三版 JSON、三個 MP3、索引與來源歷史更新
- Repository 已改為 Public，GitHub Pages 已上線；瀏覽器確認首頁可讀取 2026-12-13 最新教材，basic／intermediate／advanced 三個難度均載入成功。實機手機安裝及離線播放尚未測試；Telegram 仍未設定
- 已建立試用 SOP：包含 12 題閱讀估級、建議級別對照、桌機／手機／離線測試；估級只供教材分級參考，非正式 CEFR 檢定

### Beta 試用及完成後建議順序
1. **進行 Beta 試用**：依 [試用 SOP](./BETA_TESTING_SOP.md) 邀請不同英文程度的試用者，測試估級、教材、桌機／手機操作與音訊。
2. **整理並分類回饋**：記錄估級與實際感受是否相符、題目疑問、錯誤重現步驟及裝置／瀏覽器；先分出阻礙使用的問題、內容問題和改善建議。
3. **修正高優先問題**：優先修正測驗、教材載入或手機操作的阻斷問題，再調整題目和介面。
4. **回歸測試與確認發布**：修正後重跑驗證和測試；在 Android Chrome 或 iPhone Safari 檢查三種難度、閱讀測驗、音檔及 PWA 離線功能，再確認 Pages 更新。
5. **列入下一階段目標**：評估個人 Gemini API Key 設定與 AI 教練，預估約 3–5 天；分階段實作單字語境解析、作文批改、Key 儲存安全、限流、429／斷網降級與測試。
6. **決定後續同步範圍**：依回饋決定是否先做單一成員重置／刪除，再評估跨裝置帳號與同步。正式 CEFR 成績若有需要，應另採認可機構的正式測驗；目前 App 只提供閱讀估級。

### 下一階段目標：個人 Gemini API 教練
- 預估工程：約 3–5 天。
- 第一階段：設定頁、新增 Key 儲存方式、連線測試、單字語境解析。
- 第二階段：階段 3 英文作文批改、母語者改寫建議與稍後重試。
- 安全要求：Key 不得進入 GitHub、教材、備份或雲端資料；公用裝置建議僅本次瀏覽儲存。
- 降級要求：無 Key、Key 無效、額度不足、斷網或 API 429／5xx 時仍可使用本機詞彙、跟讀、測驗與自我檢核模式。
- 完成前後仍保留免 Key 完整閱讀與複習功能。

其他選配事項：
- 若需要每日 Telegram 通知，再設定 `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID`；失敗告警另需 `TELEGRAM_ADMIN_CHAT_ID`，目前通知仍為選配。
- 跨裝置同步已列入 `SPEC.MD` 後續階段；Supabase 暫列候選，尚未申請、建立專案或上傳資料。AI 批改及雲端同步尚未完成。
- Gemini 教材生成已由 Actions 真實驗證成功；強制重跑仍會呼叫 Gemini 並使用額度。
