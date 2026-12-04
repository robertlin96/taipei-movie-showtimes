# LINE 登入設定與部署指南（CineRadar）

依照課程第 11 週講義流程，已完成 **LINE Developers Console** 設定與前／後端程式整合。

## 1. LINE Developers Console（已完成）

- **Provider**：`RRoBBerTT` (`2005828883`)
- **Channel 名稱**：`CineRadar`（LINE Login）
- **Channel ID**：`2012972889`（已填入前端 [firebase-sync.js](firebase-sync.js)）
- **Callback URL**：`https://robertlin96.github.io/taipei-movie-showtimes/`（已儲存）
- **Status**：目前為 `Developing`（僅開發者本人 LINE 帳號可直接測試；若要開放給所有人使用，請到 LINE Console 點擊 `Developing` 切換為 `Published`）。

> ⚠️ **資安提醒**：`Channel Secret` 與 Firebase 服務帳戶私鑰絕不可放進前端或推送至 GitHub，必須只存在後端 Secrets 中。

---

## 2. 部署驗證後端（二選一）

### 選項 A：Cloudflare Workers（免費免綁卡，推薦）
檔案位置：`backend/cloudflare-worker/`
1. 在 Cloudflare 建立免費 Worker，或本機安裝 Wrangler CLI：
   ```bash
   cd backend/cloudflare-worker
   npx wrangler login
   npx wrangler secret put LINE_CHANNEL_SECRET
   npx wrangler secret put FIREBASE_CLIENT_EMAIL
   npx wrangler secret put FIREBASE_PRIVATE_KEY
   npx wrangler deploy
   ```
   - `LINE_CHANNEL_SECRET`：從 LINE Console → `CineRadar` → **Basic settings** 複製。
   - `FIREBASE_CLIENT_EMAIL` 與 `FIREBASE_PRIVATE_KEY`：從 Firebase Console → **專案設定 → 服務帳戶 → 產生新的私密金鑰** 下載的 JSON 取得（用完請勿放入 Git）。
2. 部署後會取得一組 HTTPS 網址（例如 `https://cineradar-line-auth.<你的帳號>.workers.dev`）。

### 選項 B：Firebase Cloud Functions（完全照講義第 2 頁架構，需 Blaze 方案）
檔案位置：`backend/firebase-functions/`
1. 至 Firebase Console 將專案 `project-2675303080804209126` 升級至 Blaze 方案。
2. 執行部署：
   ```bash
   cd backend/firebase-functions
   npm install
   firebase login --no-localhost
   firebase functions:secrets:set LINE_CHANNEL_SECRET
   firebase deploy --only functions
   ```
3. 部署完成後會取得函式網址（例如 `https://asia-east1-project-2675303080804209126.cloudfunctions.net/lineCustomAuth`）。

---

## 3. 啟用前端 LINE 登入

1. 開啟 [firebase-sync.js](firebase-sync.js)，將 `lineConfig.tokenExchangeEndpoint` 填入你部署好的後端網址：
   ```js
   const lineConfig = {
     channelId: "2012972889",
     redirectUri: "https://robertlin96.github.io/taipei-movie-showtimes/",
     tokenExchangeEndpoint: "https://你的後端網址"
   };
   ```
2. 更新 `index.html` 的 `?v=...` 參數並 `git push` 到 GitHub `main` 分支即可正式啟用！
3. 登入後將取得 Firebase Custom Token（UID 格式為 `line:<LINE_USER_ID>`），同樣可使用 Firestore 雲端同步、**電影封面愛心置頂**與**我的場次清單**。
