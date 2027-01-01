# Cloudflare Worker 排程（免費方案）

此 Worker 只負責發送 GitHub Actions 觸發請求，不接觸 Blizzard 或 SQLite 資料庫。
保留原有 GitHub 排程作為備援，兩端皆有間隔及重複擷取保護。

1. GitHub：Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token。
   直接連結：https://github.com/settings/personal-access-tokens/new
   Token name: hearthstone-ladder-scheduler；Resource owner: dr7125gon；Only select repositories: hearthstone-ladder；
   Repository permissions: Actions = Read and write；其餘維持預設；設定適當期限（例如 90 天）。
2. Cloudflare：Workers & Pages → Create → Worker，選免費方案，名稱 hearthstone-ladder-scheduler。
3. 編輯 Worker，將本目錄 worker.js 全文貼入，Deploy。無需網域或 GitHub Repo 整合。
4. Worker Settings → Variables and Secrets → Add → Secret，名稱 GITHUB_TOKEN，值為第 1 步的 Token。不要貼到聊天、GitHub 原始碼或一般明文變數。
5. Settings → Triggers → Cron Triggers → Add，輸入 `*/5 * * * *`，儲存。
6. 確認 Worker 的 Cron 執行日誌出現 capture dispatched；GitHub Actions 新增 workflow_dispatch 執行；
   確認完整快照的收集步驟成功、Release SQLite 更新，及 Pages 最近原始快照更新。

若擷取失敗，下個排程仍會自動執行，不因上一輪失敗、取消或逾時永久暫停。兩端仍保留重疊及四分鐘內重複執行的保護。若使用手動貼入 Worker 的方式，GitHub 更新後須重新貼入 worker.js 並 Deploy，不必重設 Secret 或 Cron。
Token 即將過期時須更新 Worker Secret。可移除 Cron Trigger 暫停外部排程。
GitHub 仍可能有 runner 排隊或擷取本身失敗；本配置不承諾精準五分鐘。

2027-01-01：同一個 Worker 每五分鐘獨立觸發 AP 工作流與 EU/US 矩陣工作流；兩組觸發失敗彼此隔離，各地區追加獨立快照。GitHub 原生排程仍保留為備援；兩個工作流皆有四分鐘重複擷取保護。原 Token 與 Cron 不需重建。
