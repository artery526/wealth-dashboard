# Muse 記帳工具

此目錄是供 Muse 的 `custom.muse-bookkeeping-gateway/bin/` 使用的 helper 來源。
`get_request_status.py` 是既有的唯讀查詢；`post_entry.py` 新增準備與送出兩階段。
兩個程式都透過 Muse 已註冊的 `custom.muse-bookkeeping-gateway` 動態憑證取得 Bearer 替代值，不接受金鑰參數，也不把金鑰寫入檔案。

## 安裝與啟用

在 Muse 工作區把兩個 `.py` 檔放在同一個 `~/workspace/custom-connectors/custom.muse-bookkeeping-gateway/bin/` 目錄。先核對來源與檔案內容，再用 Muse 的離線模擬測試確認命令；未完成前不要讓 Muse 自動呼叫 `send`。此 repo 的 GitHub Pages 部署**不會**自動安裝 Muse helper。

`post_entry.py` 支援 `expense`、`income`、`transfer` 與 TWD 正整數元。支出分類見下表；固定帳戶為 `cash`（💰Cash）、`cathay_stock`（💵國泰Stock）、`ctbc_bank`（🔖中國信託）、`line_bank`（🟩連線商業銀行）、`esun_bank`（🏔️玉山銀行）。轉帳只記錄帳戶間的帳務移轉，不會發動銀行實際匯款。

| category_id | 正式支出分類 |
| --- | --- |
| `pxmart_groceries` | 🛒全聯食材 |
| `food_dining` | 🍽️外食餐飲 |
| `home_goods` | 🏠家居用品 |
| `scooter_transport` | 🛵機車交通 |
| `electronics_3c` | 💻3C產品 |
| `utilities` | 💧水電瓦斯 |
| `tax_insurance` | 🏦稅務勞健保 |
| `clothing_appearance` | 🧥服飾外貌 |
| `home_repair` | ⚒️房屋修繕 |
| `medical_care` | 💊醫療保健 |
| `telecom_internet` | ☎️電信網路 |
| `app_subscriptions` | 📱APP訂閱 |
| `books_materials` | 📖書籍教材 |
| `sis_loan_expense` | 👩Sis學貸/支出 |
| `loan_repayment` | ⭐貸款還款 |
| `travel_lodging` | 🛎️旅遊住宿 |
| `entertainment` | 🤹娛樂費用 |
| `charitable_donation` | 👤公益樂捐 |
| `parents_paid` | 🎅爸媽代繳 |

| category_id | 正式收入來源 |
| --- | --- |
| `work_income` | 👷工作所得 |
| `side_income` | 🪙副業兼職 |
| `trading_income` | 💲交易所得 |
| `parents_income` | 🤶爸媽收入 |
| `institution_tax_refund` | 🪙機構退稅 |

## 簡短指令別名

僅在使用者明確下達記帳指令時套用；問句或舉例不可自動入帳。未指定日期時以 Asia/Taipei 當天為準。

- 帳戶：「現金／Cash」→ `cash`；「國泰／國泰Stock」→ `cathay_stock`；「中信／中國信託」→ `ctbc_bank`；「連線／連線商業銀行」→ `line_bank`；「玉山／玉山銀行」→ `esun_bank`。
- 分類：完整中文名稱（可省略前方 emoji）依上表對照。「餐飲／外食」→ `food_dining`；「修繕」→ `home_repair`；「全聯」→ `pxmart_groceries`。其他簡稱若無明確對照，先詢問。
- 收入來源：「工作／工作所得」→ `work_income`；「兼職／副業」→ `side_income`；「交易／交易所得」→ `trading_income`；「爸媽／父母」→ `parents_income`；「退稅」→ `institution_tax_refund`。收入簡稱未帶帳戶時預設入帳 `cathay_stock`（💵國泰Stock）；指令明確指定帳戶時使用指定帳戶。例：「爸媽 1000」代表記錄 🤶爸媽收入 TWD 1,000 元，入帳 💵國泰Stock。
- 例如「國泰 房屋修繕 金額」表示從國泰Stock 記錄房屋修繕支出；不認得的別名或缺少欄位時先詢問，不可猜測，也不可改記為外食餐飲。
- 轉帳：兩個帳戶依序代表「轉出、轉入」，「國泰」→ `cathay_stock`、「cash／現金」→ `cash`，其餘帳戶依上方代碼表對照。明確指令「國泰 cash 1000」表示從國泰Stock 轉入 Cash TWD 1,000 元；「cash 國泰 1000」則是反方向。未指定日期時用 Asia/Taipei 當天。帳戶不明、帳戶相同、金額缺漏或方向不確定時先詢問，不能自行送出。

## 操作順序

1. Muse 將這一筆交易的 JSON 草稿存成只限自身讀取的暫存檔。支出欄位為 `occurred_on`、`type: "expense"`、`category_id`、`account_id`、`amount`、`currency`、選填 `note`；收入欄位為 `occurred_on`、`type: "income"`、收入來源 `category_id`、`account_id`、`amount`、`currency`、選填 `note`；轉帳欄位改用 `type: "transfer"`、`from_account_id`、`to_account_id`、`amount`、`currency`、選填 `note`。草稿**不可**含 `request_id`。
2. 執行 `python3 post_entry.py prepare --draft-file <草稿路徑>`。程式會產生 UUIDv4，將完整內容以私有檔案保存於 `pending/`，再回報 `request_id`。Muse 應保留該編號與交易的對應關係；草稿檔可由 Muse 安全清除。
3. 只有使用者清楚下達一筆支出、收入或轉帳指令（例如「國泰 cash 1000」或「爸媽 1000」）才視為授權送出；問句、討論或單純舉例都不送出。授權後執行 `python3 post_entry.py send --request-id <原編號>`。第一次送出前會在磁碟記下已嘗試標記。
4. 若逾時或結果不明，再執行同一個 `send --request-id <原編號>`。程式會先透過 GET 查原編號；`posted` 或 `processing` 不會再送 POST。只有權威 GET 回 `404 not_found` 時，才重送**已保存的同一份內容與編號**。
5. `409 idempotency_conflict`、`202 recorded_unverified`、401／403 或上游不確定錯誤都應停止自動重試並回報；不可換 UUID，也不可修改已保存的請求內容。

本機 `pending/` 會暫存交易內容，不含 API 密鑰；在 Linux 需為私有目錄，檔案以 `0600` 建立。備份、日誌與聊天內容都不要包含密鑰或私人帳務明細。

## 驗證界線

既有支出流程已完成正式入帳與最近紀錄核對。轉帳功能須分別確認 Apps Script、Worker 與 Muse 工作區 helper 的部署；離線驗證不會建立正式帳目或轉帳。
