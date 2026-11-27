# 幕光時刻 CineRadar — 雙北電影時刻表（GitHub Pages 靜態網站版）

這是一個專為**雙北連鎖影城**設計的「跨影城電影時刻表、票價試算與官方選位跳轉」純前端互動網站（對應 **Option C** 路線），採用零建置依賴的純靜態架構，可直接透過 **GitHub Pages** 免費上線。

## 特色功能

1. **依「電影」快速比對各影城場次（主視圖）**
   - 自動標示「即將開演」的最近場次與倒數時間。
   - 支援依**日期、縣市／生活圈、影城品牌、放映版本（2D / IMAX / 4DX / Dolby Atmos / 巨幕廳）、開演時段**多維度即時篩選。
   - 支援依「最快開演時間」或「最低參考票價」排序。
2. **依「影城」瀏覽完整時刻表**
   - 涵蓋雙北 13 間代表性影城（威秀、秀泰、國賓、美麗華大直、喜樂時代南港），附帶捷運站步行資訊。
   - 支援「★ 收藏常用影城」（儲存於瀏覽器 `localStorage`），一鍵只看常去的戲院。
3. **票價明細與優惠試算彈窗**
   - 點擊任一場次即可查看預估散場時間、票價組成（全票、早場、學生／軍警、官方會員／銀行聯名卡參考折扣）、片長加價說明與張數試算。
   - 提供「前往官方網站選位／查看即時餘位」一鍵跳轉按鈕。

## 如何用 GitHub Pages 發布成網站

### 方法一：直接用 Git 指令推送（推薦）
1. 在 GitHub 新增一個公開（Public）Repository（例如 `taipei-movie-showtimes`）。
2. 在本資料夾執行：
   ```bash
   git remote add origin https://github.com/<你的帳號>/taipei-movie-showtimes.git
   git branch -M main
   git push -u origin main
   ```
3. 進入 GitHub Repository 的 **Settings → Pages**：
   - **Source** 選擇 `Deploy from a branch`
   - **Branch** 選擇 `main`、資料夾選擇 `/ (root)`，點擊 **Save**。
4. 等待約 1～2 分鐘，頁面會顯示網址：`https://<你的帳號>.github.io/taipei-movie-showtimes/`。

### 方法二：直接在 GitHub 網頁上傳檔案
1. 在 GitHub 建立新 Repository。
2. 點選 **Add file → Upload files**，把本資料夾內的所有檔案（`index.html`、`styles.css`、`data.js`、`app.js`、`.nojekyll`）拖曳上傳並 Commit。
3. 同樣到 **Settings → Pages** 開啟 `main` 分支 `/ (root)` 部署即可。

## 檔案結構

- `index.html`：主頁面結構與彈窗容器
- `styles.css`：深色影廳風格 RWD 樣式表
- `data.js`：雙北影城資訊、票價規則、電影清單與場次生成資料
- `app.js`：篩選邏輯、排序引擎、票價試算與互動控制
- `.nojekyll`：告知 GitHub Pages 直接提供靜態檔案，不經 Jekyll 編譯
- `.gitignore`：忽略作業系統暫存檔

## 後續如何升級為自動更新時刻表（GitHub Actions）

因為網站放在 GitHub 上，未來若取得合法公開的時刻表資料源，也可以搭配 **GitHub Actions 定時排程（Cron）**：
1. 每天自動抓取／更新場次資料並寫入 `data.json`。
2. 自動 Commit 回 Repository 觸發 GitHub Pages 更新，完全不需額外租用後端主機。
