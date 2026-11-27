# 平行機台批次排程優化系統 (MILP) — 純靜態瀏覽器版

此專案已將 **HiGHS MILP 求解器 (WebAssembly)** 內嵌於瀏覽器端 (`static/solver-worker.js`)，不需任何後端伺服器即可直接在手機與電腦瀏覽器中完成最佳化排程。

## 靜態檔案目錄

整個可部署的純靜態網站位於 `static/` 資料夾：
- `static/index.html`
- `static/styles.css`
- `static/app.js`
- `static/solver-worker.js`
- `static/vendor/highs.mjs`
- `static/vendor/highs.wasm`

## 如何取得「電腦關機也能 24 小時開啟」的永久網址

任選以下一種免費靜態託管服務，上傳 `static/` 資料夾即可：

1. **Netlify Drop（最快、免指令）**
   - 開啟 https://app.netlify.com/drop
   - 將 `static` 整個資料夾拖曳進去，幾秒內即可獲得永久 `https://xxxx.netlify.app` 網址。
2. **Cloudflare Pages**
   - 登入 Cloudflare Dashboard → Workers & Pages → Create → Pages → Upload assets
   - 上傳 `static` 資料夾，即可獲得 `https://xxxx.pages.dev` 網址。
3. **GitHub Pages**
   - 將 `static/` 內容推上 GitHub Repository 的 `main` 分支（或設 GitHub Pages 來源資料夾），即可獲得 `https://<帳號>.github.io/<專案>/`。

## 本機預覽

```bash
node server.js
```
瀏覽器開啟 `http://127.0.0.1:8765` 即可預覽。
