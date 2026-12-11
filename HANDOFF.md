# CineRadar 專案交接文件（HANDOFF）

> **下次繼續開發時，請先完整閱讀本文件**，即可直接接續目前進度。
> 最後更新時間：2026-12-04 10:12 (UTC+8)

---

## 1. 專案基本資訊

- **網站名稱**：幕光時刻 CineRadar（雙北電影時刻表・票價試算・快速找場次）
- **線上正式網址**：https://robertlin96.github.io/taipei-movie-showtimes/
- **GitHub Repository**：https://github.com/robertlin96/taipei-movie-showtimes （主分支：`main`）
- **本機專案目錄**：`C:\Users\rober\OneDrive\Desktop\app課程\taipei-movie-showtimes`
- **技術型態**：純靜態前端（HTML / CSS / Vanilla JS + Firebase Web SDK 12.1.0 ESM）部署於 GitHub Pages；LINE 登入驗證端點使用 **Cloudflare Workers（免費免綁卡方案）**。

---

## 2. 目前已完成功能（已上線且驗證正常）

1. **雙北 13 間連鎖影城 × 4 週（28 天）時刻表與票價試算**
   - 涵蓋威秀、秀泰、國賓、美麗華大直、喜樂時代南港，支援「依電影比對」與「依影城瀏覽」。
   - 支援未來 4 週（第 1～4 週，28 天）每日場次切換、平日／週末票價（`+$10`）與優惠明細試算，點擊場次可跳轉各影城官網查看即時座位。
   - 註：場次與價格目前為 Option C 前端展示版模擬資料。

2. **實際院線電影海報與主題視覺**
   - `assets/posters/` 存放 6 部電影海報（《飢餓遊戲：黎明收割》、《哥吉拉 -0.0》、《門當父不對之親家駕到》、《聖誕驚奇夜》、《沙丘：第二部（重映）》、《神隱少女（重映）》）。
   - `assets/bg/cinema-popcorn-bg.jpg` 為 AI 升頻高畫質爆米花 × 紅絨影廳座椅背景，搭配深酒紅與暖金毛玻璃配色。

3. **Google 登入與 Firestore 雲端同步**
   - 共用 Firebase 專案：`project-2675303080804209126`（Spark 免費方案）。
   - Firestore 儲存路徑：`users/{uid}/cineradar/profile`（完全獨立，不會影響 `app課程` 行事曆網站的 `events` / `goals` 集合）。
   - 同步欄位：
     - `favoriteTheaters`：常用影城收藏
     - `savedShowtimes`：我的場次清單
     - `likedMovies`：登入後解鎖的「封面右下角紅心置頂」電影順序（下映自動清除）

4. **LINE 登入（已完成約 90%，僅差最後 2 個加密變數）**
   - **LINE Developers Console**：
     - Provider：`RRoBBerTT`（`2005828883`）
     - Channel：`CineRadar`（LINE Login，Channel ID：`2012972889`）
     - Callback URL：`https://robertlin96.github.io/taipei-movie-showtimes/`（已設定儲存）
     - 目前狀態：`Developing`（開發者本人 LINE 帳號可測試；正式對外開放需切換為 `Published`）
   - **前端整合（`firebase-sync.js`、`index.html`、`app.js`、`styles.css`）**：
     - 頁首已加上綠色 `LINE 登入` 按鈕（`#btn-line-signin`）。
     - 已實作 LINE OAuth 2.1 PKCE（`SHA-256`、`state`、`nonce`）＋ `signInWithCustomToken`，並已設定：
       `tokenExchangeEndpoint: "https://cineradar-line-auth.jasontatumw516mo.workers.dev"`
   - **Cloudflare Worker 後端（已部署上線）**：
     - 帳戶 ID：`3026195e6886aff1bdb61ac336f98e6f`（`Jasontatumw516mo@gmail.com`）
     - Worker 名稱：`cineradar-line-auth`
     - Worker 網址：`https://cineradar-line-auth.jasontatumw516mo.workers.dev`
     - 設定頁：`https://dash.cloudflare.com/3026195e6886aff1bdb61ac336f98e6f/workers/services/view/cineradar-line-auth/production/settings`
     - **已設定變數**：
       - Plaintext Variables：`LINE_CHANNEL_ID` (`2012972889`)、`ALLOWED_ORIGINS` (`https://robertlin96.github.io`)、`FIREBASE_PROJECT_ID` (`project-2675303080804209126`)
       - Encrypted Secret：`LINE_CHANNEL_SECRET`（✅ 已儲存並部署）

---

## 3. 目前進度與下次接續待辦事項

### 已完成：LINE 登入後端 Custom Token 修正與端到端驗證通過
- 已於 Cloudflare Worker `cineradar-line-auth` 填入並啟用 `FIREBASE_CLIENT_EMAIL`、`FIREBASE_PRIVATE_KEY` 與 `LINE_CHANNEL_SECRET`（Encrypted Secret）。
- 針對實測出現的 `auth/invalid-custom-token` 錯誤，透過 Firebase IdentityToolkit REST API 交叉驗證後，確認問題為 `backend/cloudflare-worker/worker.js` 的 `aud` 欄位路徑誤差；已修正為 `https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit`（實測回傳 `HTTP 200` 通過），同步推送至 GitHub（`a48f4da`）並重新部署 Cloudflare Worker（版本 `de4bb5e5`）。
- 已更新 `firebase-sync.js?v=20261211a`，讓 LINE OAuth PKCE `state` / `codeVerifier` 同時保存於 `localStorage` 與 `sessionStorage` 並記錄回呼診斷階段；線上實測已記錄 `data-line-stage="success"`（成功取得 LINE Custom Token 並完成 Firebase Auth 登入）。

### 已完成：透過 Figma MCP 設計並替換電影院與爆米花主題背景
- 已於 Figma（帳號 `Robert.`）透過 Figma MCP 建立設計檔 [`CineRadar Cinema Popcorn Theme`](https://www.figma.com/design/lx0gXnxywMLdnVfUg835GP)（畫布節點 `1:3`，`1920x1080`）。
- 於 Figma 內結合生成式影像圖層與酒紅天鵝絨漸層遮罩、爆米花金柔光及銀幕微光圖層，匯出並最佳化為 `assets/bg/cinema-popcorn-bg.jpg`（`1920x1080`），已更新 `styles.css` 與 `index.html?v=20261211b` 並部署（0 console errors）。

### 已完成：即時真實電影時刻表、系統現在時間與頁首排版升級
- **即時真實數據串接**：於 Cloudflare Worker `backend/cloudflare-worker/worker.js`（版本 `97eaa6c0`）新增 `GET /showtimes?date=YYYY-MM-DD`，即時抓取開眼電影網雙北 14 間影城時刻表（並快取 15 分鐘），實測今日回傳 **81 部熱映電影 / 955 場真實場次**，支援已公布日期（目前為 `12/11 ~ 12/17`）查詢與未排片日期提示。
- **全面採用現在時間與頁首調整**：移除 `Option C 展示版` 與 `模擬 12:30` 切換，改為即時系統時鐘（每 30 秒自動更新）；縮小左上角 `幕光時刻 CineRadar` 主題標題區塊，並將右上角登入區（`訪客模式`／`Google 登入`／`LINE 登入`／`登出`）放大且靠右對齊（`65a9474`、`v=20261211d`）。

### 後續可選維護事項
1. 若需開放其他使用者用自己的 LINE 帳號登入，再到 LINE Developers Console（`https://developers.line.biz/console/channel/2012972889`）將頻道狀態從 `Developing` 切換為 `Published`。
2. **安全提醒**：先前對話與上傳檔案中含有 Firebase 服務帳戶私鑰內容，測試完成後建議於 Firebase Console 輪替一組新的私密金鑰並移除舊金鑰。

---

## 4. 重要檔案一覽與開發注意事項

- [index.html](index.html)：主頁面結構（**注意**：每次更新 CSS/JS 後需同步遞增 `?v=...` 查詢參數，避免 GitHub Pages 舊快取）。
- [styles.css](styles.css)：酒紅 × 暖金主題與毛玻璃響應式樣式。
- [data.js](data.js)：雙北 13 間影城、6 部電影資料與 28 天場次／票價引擎。
- [app.js](app.js)：主互動邏輯、4 週篩選、愛心置頂排序、票價試算彈窗與雲端橋接。
- [firebase-sync.js](firebase-sync.js)：Firebase Google 登入、LINE PKCE 登入與 Firestore 同步模組。
- [backend/cloudflare-worker/worker.js](backend/cloudflare-worker/worker.js)：Cloudflare Worker 驗證與 Firebase Custom Token 簽發程式。
- [backend/firebase-functions/index.js](backend/firebase-functions/index.js)：備用 Firebase Cloud Functions 版本（需 Blaze 方案）。
- [LINE_SETUP.md](LINE_SETUP.md)：LINE 登入完整技術設定指南。
- ⚠️ **額外提醒**：遠端 Repo 內仍有一份先前推入的課程 PDF `系統開發需求定義書B.docx.pdf`，若不欲公開可於下次一併從 Git 移除並加入 `.gitignore`。
