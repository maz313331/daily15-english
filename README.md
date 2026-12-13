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
- 自適應 10 題程度測驗，首次結果儲存在此裝置
- 最多 50 個本機成員檔案，隔離程度、複習字庫、閱讀完成狀態與草稿
- 匯出／匯入目前成員的 JSON 學習備份；匯入以較新時間戳合併，排除 API Key
- 15 分鐘倒數計時
- 文章朗讀、離線詞彙表與閱讀理解測驗
- 逐句點播、0.8x／1.0x／1.2x 語速及循環跟讀
- IndexedDB 單字複習字庫與評分排程
- PWA App Shell 與教材離線快取
- PWA 192／512 安裝圖示與瀏覽器安裝入口
- 作答草稿儲存於本機瀏覽器

## 教材管線與部署狀態

- GitHub Actions 已於 2026-12-13 完成一次真實 Gemini 生成：三種難度教材與 MP3 均已產生並提交到 Repository。可查看[成功的執行紀錄](https://github.com/maz313331/daily15-english/actions/runs/49111552866)及[教材提交](https://github.com/maz313331/daily15-english/commit/2ef6b959f07b7d97134b5a33d3a41cf3de92f647)。
- `GEMINI_API_KEY` 已在 GitHub Actions 執行期使用。手動強制重新生成會再次呼叫 Gemini 並使用額度。
- Telegram 通知尚未設定；它是選配。啟用成功通知需 `TELEGRAM_BOT_TOKEN` 與 `TELEGRAM_CHAT_ID`，管理員失敗告警另需 `TELEGRAM_ADMIN_CHAT_ID`。
- PWA 尚未部署到 GitHub Pages；Repository 目前為 Private，現有方案不允許直接啟用 Pages。已選擇「改為 Public 並使用 GitHub Pages」，但可見度仍待 Repository 管理者手動變更。AI 批改與跨裝置雲端同步也尚未完成。

## 建議下一步

1. 先檢查 Repository 內容與 Git 歷史，確認沒有要保留私密的資料或曾提交的憑證。改成 Public 後，程式碼、教材、音檔及整段 Git 歷史都會公開；GitHub Actions Secrets 本身不會因此顯示。
2. 在 **Settings → General → Danger Zone → Change repository visibility** 將 Repository 改為 Public。
3. 再到 **Settings → Pages**，選擇 **Deploy from a branch**、`main`、`/(root)` 並儲存。
4. 等待部署完成，開啟 <https://maz313331.github.io/daily15-english/>，確認首頁、三種難度教材與音檔均可載入；之後再於 Android Chrome 或 iPhone Safari 測試安裝與離線啟動。

本機伺服器仍可不設定任何 API Key 使用。GitHub Actions 的教材生成 Secret 與前端個人 AI 教練使用的 Key 是不同用途；目前 AI 批改尚未完成。
