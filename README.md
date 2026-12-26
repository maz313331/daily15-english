# Daily15 English

目前可在本機執行教材閱讀與複習介面，不需要 API Key。

## Windows 本機啟動

在 PowerShell 進入專案資料夾後執行：

```powershell
.\.venv\Scripts\python.exe scripts\serve_local.py
```

使用瀏覽器開啟 <http://127.0.0.1:4173/>。請使用本機伺服器網址，不要直接以 `file://` 開啟，否則教材讀取與 PWA Service Worker 無法正常運作。

按 `Ctrl+C` 停止伺服器。

## 安裝為 App

- Chrome／Edge 等支援的瀏覽器會在可安裝時顯示「安裝 App」按鈕；若按鈕未出現，可使用瀏覽器選單中的安裝選項。
- iPhone／iPad 請使用 Safari 開啟網站，點「分享」並選擇「加入主畫面」。
- 本機測試請先啟動上述伺服器；部署到網路時必須使用 HTTPS。

## 驗證

```powershell
.\.venv\Scripts\python.exe scripts\validate_project.py
.\.venv\Scripts\python.exe -m unittest discover -s scripts -p "test_*.py"
node --check app.js
node --check sw.js
```

## 目前功能

- 基礎／中級／高級教材切換
- 自適應 12 題閱讀程度估級（40 題原創題庫；非正式 CEFR 檢定），結果儲存在此裝置
- 最多 50 個本機成員檔案，隔離程度、複習字庫、閱讀完成狀態與草稿
- 匯出／匯入目前成員的 JSON 學習備份；匯入以較新時間戳合併，排除 API Key
- 15 分鐘倒數計時
- 文章朗讀、逐句中譯與閱讀理解測驗；本課詞彙可離線查詢，未收錄單字會線上查字典並快取結果
- 逐句點播、單字／例句發音（使用裝置提供的英文語音）及 Android／iPhone 語音安裝指引、0.5x／0.8x／1.0x／1.2x 語速及循環跟讀
- SRS 主動回想、今日複習進度、逐句跟讀完成狀態與句型產出練習
- 個人學習儀表板、主題興趣偏好、本週複習包、閱讀錯題重現及個人徽章
- 本機個人化練習建議與學習分析；不需要雲端帳號或資料庫
- IndexedDB 單字複習字庫與評分排程
- PWA App Shell 與教材離線快取
- PWA 192／512 安裝圖示與瀏覽器安裝入口
- 作答草稿儲存於本機瀏覽器

多人與個人試用步驟請參考[試用 SOP](./BETA_TESTING_SOP.md)。
本機成員目前可新增／切換，但不能逐一刪除；重新測驗只更新程度，不會清空其他學習紀錄。

## 教材管線與部署狀態

- GitHub Actions 已於 2026-12-13 完成一次真實 Gemini 生成：三種難度教材與 MP3 均已產生並提交到 Repository。可查看[成功的執行紀錄](https://github.com/maz313331/daily15-english/actions/runs/49111552866)及[教材提交](https://github.com/maz313331/daily15-english/commit/2ef6b959f07b7d97134b5a33d3a41cf3de92f647)。
- `GEMINI_API_KEY` 已在 GitHub Actions 執行期使用。手動強制重新生成會再次呼叫 Gemini 並使用額度。
- Telegram 通知尚未設定；它是選配。啟用成功通知需 `TELEGRAM_BOT_TOKEN` 與 `TELEGRAM_CHAT_ID`，管理員失敗告警另需 `TELEGRAM_ADMIN_CHAT_ID`。
- Repository 已改為 Public，GitHub Pages 網站已上線於 <https://maz313331.github.io/daily15-english/>。已確認首頁、2026-12-13 最新教材及 basic／intermediate／advanced 三種難度可載入。
- Repository 的程式碼、教材、音檔與 Git 歷史目前皆為公開內容；GitHub Actions Secrets 不在 Repository 檔案中。AI 批改與跨裝置雲端同步尚未完成。

## 建議下一步

1. 在 Android Chrome 或 iPhone Safari 開啟網站，加入主畫面並試用三種難度、測驗及音檔。
2. 做離線測試前，先在線上開啟各級教材並播放音檔，讓 Service Worker 快取資產；再切換飛航模式重開網站及課程。
3. 下一階段評估個人 Gemini API Key：增加安全設定頁、單字語境解析與階段 3 作文批改，預估約 3–5 天；個人 Key 不會進入 GitHub、備份或雲端資料。
4. 若需要每日 Telegram 通知，再設定 Telegram Secrets；跨裝置同步則留待確認服務商、費用與隱私需求後另行規劃。

本機伺服器仍可不設定任何 API Key 使用。GitHub Actions 的教材生成 Secret 與前端個人 AI 教練使用的 Key 是不同用途；目前 AI 批改尚未完成。
