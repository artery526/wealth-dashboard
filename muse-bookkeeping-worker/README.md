# Muse 記帳 HTTPS 轉接層

支出使用正式設定中的 19 個分類，收入支援五個固定收入來源；兩者均使用固定帳戶與 TWD 正整數元。轉帳限固定帳戶間的帳務移轉，不會發動銀行實際匯款。正式帳本仍是 Apps Script 的 `資料庫`；NAS 最近記錄只是顯示快取。

## 端點

- `POST /v1/bookkeeping/entries`：支出本文使用 `type: "expense"`，收入本文使用 `type: "income"`；兩者都需 `category_id`、`account_id`、正整數 TWD `amount` 與 `occurred_on`。首次完成回 `201`，相同內容重送回 `200`，同編號不同內容回 `409`。
- `POST /v1/bookkeeping/transfers`：同樣的授權與防重送標頭；本文使用 `type: "transfer"`、`from_account_id`、`to_account_id`、正整數 TWD `amount`、`occurred_on` 與選填 `note`。轉出與轉入帳戶必須是已設定的不同帳戶。
- `GET /v1/bookkeeping/requests/{request_id}`：已完成回 `200`；處理中或部分成功待核對回 `202`；不存在回 `404`。

兩個端點都需 Muse 專用金鑰。`202 recorded_unverified` 表示正式帳本已有資料列，但尚無完整完成標記；此時只能查詢或人工核對，不可換編號重送。上游逾時回 `502/504 upstream_unconfirmed`，工具也應先查原編號。

## 部署前設定

1. 在 Apps Script 的 Script Properties 設定獨立的 `MUSE_BACKEND_TOKEN`。它只授權 Muse 的記帳、轉帳與狀態查詢 action；既有網站 `WRITE_TOKEN` 不提供給 Muse 或 Worker。
2. 在 Worker 設定三個 secret：`MUSE_API_KEY`、`APPS_SCRIPT_MUSE_TOKEN`（與前一步相同）、`APPS_SCRIPT_URL`（正式 `/exec` 網址）。不要把值放入 Git、對話、命令參數或測試輸出。
3. 部署後先以未授權、錯誤格式與不存在的隨機 UUID 驗證回應。真正寫入測試需另外確認測試帳本／test mode；不能拿正式帳本造一筆測試交易。
4. Muse 安全卡片只存 `MUSE_API_KEY`，限定此 Worker 主機與上述兩個端點。確認查詢與衝突回應後，才開放實際記帳。

## 本機檢查

從專案根目錄執行 `node --test tests/muse-bookkeeping-appscript.test.js tests/muse-bookkeeping-worker.test.mjs`，再於本目錄執行 `npm ci`、`npm run build`。這些測試使用模擬試算表和模擬上游，不會寫入正式帳本。

正式 Apps Script 專案由 `WebApp.gs`、`Maintenance.gs`、`MuseBookkeeping.gs` 與 `appsscript.json` 組成。部署時僅推送這四個檔案；GitHub Pages 的部署不會更新 Apps Script 或 Worker。
