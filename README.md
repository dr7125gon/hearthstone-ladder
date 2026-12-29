# 爐石亞服標準排行榜追蹤器 v0.2（純 GitHub）

只使用暴雪官方 JSON，不連線 HSGuru。追蹤亞服標準當季前 2,000 名，目標每五分鐘一份快照。
保存當前與上一完整賽季；不嘗試還原未取得的歷史快照，不抓第 10,001 名以後的玩家。

## 實際驗證
2026-12-28 賽季 158，官方第一頁回應 HTTP 200、25 筆、460 頁、總人數 11,485。
前 100 名實際擷取 6 次請求、17.4 秒；前 500 名 22 次請求、39.4 秒。
目前正式範圍 2,000 名（80 頁＋5 次邊界複查）；既有 10,000 名快照保留，網頁匯出只使用前 2,000 名。
以 500 名實測速率外推約 12 分鐘，但 GitHub runner 的網路延遲可能不同。
正式擷取必須先測試；未完成全榜時不會保存部分資料。
examples/ 有真實前 500 名 SQLite 測試檔和效能結果；不會混入正式資料。

## 本機測試（Python 3.12）
無第三方 Python 依賴。無需 Blizzard API key。
```bash
python -m unittest discover -s tests -v
python collector.py collect --limit 100 --output test-data
python collector.py show examples/sample_ap_standard_s158_top500.sqlite
```

## 建立及啟用 GitHub Repository
1. 在 GitHub 新建獨立 Repository（公開資料及程式可接受時可以選 Public；公開標準 runner 可免計算費。若選 Private，請檢查 Actions 額度）。上傳本專案全部程式檔，包含 .github/workflows/。
2. Actions → Benchmark official leaderboard → Run workflow。先測 100、500、1000 名，評估時間及來源限制，再測 2000 名。此測試不需要設定秘密，成功才保存一天的測試 artifact。
3. 正式擷取要先確認符合 Blizzard 及 GitHub 使用條款，並確認全榜能在目標時間內穩定抓取。如果遇到 403/429 或資料不一致就停止該輪；頻繁遭拒時停止排程、降低頻率或與資料來源確認許可。
4. Actions → Capture AP Standard ladder → Run workflow。成功後會自動建立賽季 GitHub Release，並上傳完整、已通過校驗的當日 SQLite。
5. 本專案首次完整快照已驗證，正式排程預設啟用。於 Settings → Secrets and variables → Actions → Variables 設定 `LADDER_CAPTURE_ENABLED=false` 可暫停。排程為每小時 02、07、12…57 分（GitHub 可能延遲、跳過，非精準時鐘）。如果需停用排程，請將此 variable 設為 false；移除 variable 會恢復預設啟用。

不需個人 token、R2、額外帳號或伺服器。Actions 使用該 repo 的自動 GITHUB_TOKEN（contents: write）。
GitHub 若不允許 workflow 寫入 releases、強制 immutable releases、或服務限制頻繁替換資產，須改用其他持久儲存方式。
正式排程啟用；單次擷取失敗只捨棄該輪，不會無限期暫停後續排程。下一個排程可重新擷取，四分鐘內已嘗試擷取則略過重複執行；原本的資料一致性、請求速率限制、HTTP 403/429 停止該輪及手動暫停設定均保留。注意公開 repo 會公開 Releases 的玩家顯示名及歷史快照。

## 資料庫及保留規則
- GitHub Release tag：`ladder-data-s158`（賽季數字隨官方變更）。
- 每個賽季一個有明確標記的 prerelease；每一天一個最新 SQLite 資料檔，日期為台北時間。
- 附件名稱是 `YYYY-MM-DD--<版本時間>.sqlite`。先下載當日最新資料庫、追加完整快照；
  再上傳新版、讀回並核對 SHA256；只有新版驗證成功才刪除當日舊附件。
- 若任一步驟失敗，不會用不完整的排名覆蓋舊檔。遭不可驗證的上傳錯誤時可留下重複附件，
  需要人工檢查；不會刪除原本已驗證的資料。
- 上一賽季不再持續抓取；其既存日檔保留。只有新賽季首次成功儲存後，才清除比上一賽季更舊且具備本專案標記的資料 release。未知資產及非資料 release 不刪除。
- 使用 Releases 避免每五分鐘 commit 一個二進位檔造成 Git 歷史快速增長。
  此屬試行架構，需實測 GitHub Releases 寫入頻率、服務政策及 runner 限額，不保證永久免費。

SQLite schema：metadata、names、rank_vectors、snapshots。
排序位置即排名，zlib 壓縮 32-bit little-endian 名稱 ID 陣列；同樣陣列只保存一次。
日檔內 ID 只是名稱字典編號而不是帳號 ID。暴雪顯示名可能同名，保留重複位置，
不能確認它們對應同一帳號。保存 UTC 擷取開始和完成時間、官方榜單人數、追蹤人數、請求數及一致性標誌。
首尾頁複查只能降低部分跨頁不一致，不能證明每一頁屬於同一原子快照。
不將入榜/離榜、被動排名變動當作真實勝敗。缺失快照不是無活動。

## 後續
LIS、活動推估、勝敗推估、特記戰力、個人分析與 GitHub Pages 網站尚未實作。
本版本的 GitHub API 互動經本機模擬測試，尚未部署到真正 Repository；完整現場測試需建立空 repo。

## 按需分析網站（初版）
docs/ 已有原始快照閱覽介面，預設前 100 名，可調整到 2,000 名。
搜尋使用全部抓取名單；星號按排名位置選擇玩家，並將名稱、排名及賽季作為本機特記戰力的重定位線索。分析範圍為前 N 名加上已定位的特記玩家。
使用完整共同排名作 LIS 上下文，但只對所選玩家建立近期活動結果。變動證據分數不顯示為機率，未偵測不代表離線。
近期「活躍中」及「疑似活躍」是 10/30 分鐘的暫定規則，長缺口和過舊資料不補猜；
資料不足時顯示未知。每份快照先建立獨立的排名位置，使用一對一、雙向最近的同名配對串接歷史，不以名稱作帳號 ID。暫定配對距離為 20 名或較高排名數字的 10%（取較大者，上限 200 名）。孤立的名稱變更若被兩個已配對鄰居夾住（榜首用下面兩名），且無其他鄰近未配對同名候選，作為疑似舊 ID／改名延續；該區間不計活動。距離太遠或最近位置平手則不連接，不硬猜。原始快照不會被改寫。這是可調整的保守啟發式，不能保證完全識別帳號。沒有計算每日實際勝敗、交手或真實對局場數。
目前打開一份明確標註的 2026-12-28 前 500 名實測樣本，在正式資料之前不宣稱即時。

GitHub Pages 已成功發布：https://dr7125gon.github.io/hearthstone-ladder/ 。每次完整快照成功後預設更新網站，可設定 repository variable LADDER_PAGES_ENABLED=false 暫停自動更新。網站只發布最近 24 份完整快照（約兩小時），不把長期資料塞進 Pages。
兩日內若有跨午夜資料會自動合併最近快照；只分析同賽季資料。
歷史日檔仍保存在 Releases；可下載 SQLite 後使用
`python export_web.py <檔案> --limit 288 --output history.json`，
匯入網站可重算歷史。日後可改善歷史日期查詢體驗；尚未做日期直接瀏覽或自動載入整月。

GitHub runner 首次 100 名 benchmark 已成功：2026-12-28 18:08 台北時間，6 次請求約 3.82 秒；1000 名測試隨後成功，耗時 21.52 秒；第一次 10000 名正式擷取成功，402 次請求，UTC 2026-12-28 10:10:47 至 10:14:46，239.15 秒，賽季 158 release SQLite 409600 bytes，上傳讀回驗證成功。

本機模擬每日 288 份完整快照（1 萬名、固定名字）測試：局部交換 4.70 MB/日，完全打亂 7.82 MB/日。60 日約 282–469 MB，實際取決於動態名單及變動。
