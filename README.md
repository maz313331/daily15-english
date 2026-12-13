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

Gemini 教材生成、AI 批改、多成員管理及 GitHub Secrets 設定尚未完成；目前不需要設定任何 Key 即可使用本機教材。

每日管線已安全測試公開 RSS 候選擷取與合成文字 TTS；主程式也會略過已存在的當日教材。尚未使用真實 Gemini API 或 Telegram 進行端對端測試。正式啟用時，GitHub Actions 需設定 `GEMINI_API_KEY`；選配群組成功通知使用 `TELEGRAM_BOT_TOKEN` 與 `TELEGRAM_CHAT_ID`，失敗通知只使用管理員 `TELEGRAM_ADMIN_CHAT_ID`，不會退回群組。
