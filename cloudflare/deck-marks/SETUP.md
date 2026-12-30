# 共享職業標記（獨立於排程 Worker）

這個 Worker 不使用 GitHub Token，也不執行排程。不要覆蓋原本的排行榜抓取 Worker。

1. 在 Cloudflare Dashboard 建立 D1 資料庫，名稱 `hearthstone-deck-marks`。
2. 在該資料庫的 Console 執行本目錄的 `schema.sql`（可分四個 SQL 指令執行）。
3. 在 Workers & Pages 建立新的 Worker，名稱 `hearthstone-deck-marks`。編輯程式碼，將本目錄的 `worker.js` 全部貼入並部署。
4. 在新 Worker 的 Bindings（或 Settings → Bindings）新增 D1 Database binding，變數名稱 `DB`，選擇上述資料庫，儲存部署。
5. 在 Worker 的 workers.dev 網址後加 `/health`，應顯示 `{"ok":true}`。將該 Worker 根網址寫入 GitHub 的 `docs/deck-config.js` 的 LADDER_DECK_API，等待 Pages 發布。
6. 不需變更舊 Worker、Cron 或原本 SQLite。若新服務暫時失效，天梯仍會正常載入。

未啟用登入：知道網址的人均可讀取，從排行榜網頁可標記、更新及撤銷；CORS 並非身分驗證。操作只追加事件，撤銷不刪除。每個玩家每分鐘最多 15 筆操作、同時最多 20 套標記，備註最多 24 字，記錄依賽季隔離。重複的職業與正規化備註更新時間。對榜上同名玩家暫不附加標記，避免錯置。若需要限制群組成員，應另外加真正的驗證。
