// Muse's private adapter calls these POST actions with MUSE_BACKEND_TOKEN.
// These actions do not use the website's WRITE_TOKEN.
var MUSE_REQUEST_SHEET_ = 'Muse記帳請求';
var MUSE_TRANSFER_REQUEST_SHEET_ = 'Muse轉帳請求';
var MUSE_REQUEST_HEADERS_ = [
  'request_id', 'payload_hash', 'status', 'entry_id', 'occurred_on', 'type',
  'category_id', 'account_id', 'amount', 'currency', 'note', 'updated_at'
];
var MUSE_CATEGORY_NAMES_ = {
  pxmart_groceries: '🛒全聯食材', food_dining: '🍽️外食餐飲',
  home_goods: '🏠家居用品', scooter_transport: '🛵機車交通',
  electronics_3c: '💻3C產品', utilities: '💧水電瓦斯',
  tax_insurance: '🏦稅務勞健保', clothing_appearance: '🧥服飾外貌',
  home_repair: '⚒️房屋修繕', medical_care: '💊醫療保健',
  telecom_internet: '☎️電信網路', app_subscriptions: '📱APP訂閱',
  books_materials: '📖書籍教材', sis_loan_expense: '👩Sis學貸/支出',
  loan_repayment: '⭐貸款還款', travel_lodging: '🛎️旅遊住宿',
  entertainment: '🤹娛樂費用', charitable_donation: '👤公益樂捐',
  parents_paid: '🎅爸媽代繳'
};
var MUSE_INCOME_SOURCE_NAMES_ = {
  work_income: '👷工作所得', side_income: '🪙副業兼職',
  trading_income: '💲交易所得', parents_income: '🤶爸媽收入',
  institution_tax_refund: '🪙機構退稅'
};
var MUSE_ACCOUNT_NAMES_ = {
  cash: '💰Cash', cathay_stock: '💵國泰Stock', ctbc_bank: '🔖中國信託',
  line_bank: '🟩連線商業銀行', esun_bank: '🏔️玉山銀行'
};
var MUSE_TRANSFER_REQUEST_HEADERS_ = [
  'request_id', 'payload_hash', 'status', 'entry_id', 'occurred_on', 'type',
  'from_account_id', 'to_account_id', 'amount', 'currency', 'note', 'updated_at'
];

function verifyMuseBackendToken_(body) {
  var expected = normalizeToken_(PropertiesService.getScriptProperties().getProperty('MUSE_BACKEND_TOKEN'));
  var supplied = normalizeToken_(body && body.museToken);
  if (!expected || !supplied) throw new Error('Muse 後端驗證未設定或未提供');
  var left = museTokenDigest_(expected);
  var right = museTokenDigest_(supplied);
  var difference = 0;
  for (var i = 0; i < left.length; i++) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  if (difference !== 0) throw new Error('Muse 後端驗證失敗');
}

function museTokenDigest_(value) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return bytes.map(function(byte) { return ('0' + (byte & 255).toString(16)).slice(-2); }).join('');
}

function museRequestId_(value) {
  var id = String(value || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error('request_id 必須是 UUIDv4');
  }
  return id.toLowerCase();
}

function museEntry_(p) {
  var id = museRequestId_(p.request_id);
  var date = String(p.occurred_on || '').trim();
  var parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts || +parts[1] < 2000 || new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])).toISOString().slice(0, 10) !== date) {
    throw new Error('occurred_on 必須是有效的 YYYY-MM-DD 日期');
  }
  var type = String(p.type || '').trim();
  if (type !== 'expense' && type !== 'income') throw new Error('type 必須是 expense 或 income');
  var category = String(p.category_id || '').trim();
  var account = String(p.account_id || '').trim();
  var categoryNames = type === 'income' ? MUSE_INCOME_SOURCE_NAMES_ : MUSE_CATEGORY_NAMES_;
  if (!Object.prototype.hasOwnProperty.call(categoryNames, category) ||
      !Object.prototype.hasOwnProperty.call(MUSE_ACCOUNT_NAMES_, account)) {
    throw new Error('不支援的分類或帳戶代碼');
  }
  var amount = String(p.amount || '').trim();
  if (!/^[1-9]\d{0,8}$/.test(amount)) throw new Error('amount 必須是正整數 TWD 金額');
  if (String(p.currency || '').trim() !== 'TWD') throw new Error('目前僅支援 TWD');
  var note = String(p.note || '').trim();
  if (note.length > 200 || /^[=+\-@]/.test(note)) throw new Error('note 超過 200 字或含試算表公式前綴');
  return {
    request_id: id, occurred_on: date, type: type, category_id: category,
    account_id: account, amount: amount, currency: 'TWD', note: note
  };
}

function museTransfer_(p) {
  var id = museRequestId_(p.request_id);
  var date = String(p.occurred_on || '').trim();
  var parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts || +parts[1] < 2000 || new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])).toISOString().slice(0, 10) !== date) {
    throw new Error('occurred_on 必須是有效的 YYYY-MM-DD 日期');
  }
  if (String(p.type || '').trim() !== 'transfer') throw new Error('type 必須是 transfer');
  var fromAccount = String(p.from_account_id || '').trim();
  var toAccount = String(p.to_account_id || '').trim();
  if (!Object.prototype.hasOwnProperty.call(MUSE_ACCOUNT_NAMES_, fromAccount) ||
      !Object.prototype.hasOwnProperty.call(MUSE_ACCOUNT_NAMES_, toAccount)) {
    throw new Error('不支援的轉出或轉入帳戶代碼');
  }
  if (fromAccount === toAccount) throw new Error('轉出與轉入帳戶不可相同');
  var amount = String(p.amount || '').trim();
  if (!/^[1-9]\d{0,8}$/.test(amount)) throw new Error('amount 必須是正整數 TWD 金額');
  if (String(p.currency || '').trim() !== 'TWD') throw new Error('目前僅支援 TWD');
  var note = String(p.note || '').trim();
  if (note.length > 200 || /^[=+\-@]/.test(note)) throw new Error('note 超過 200 字或含試算表公式前綴');
  return {
    request_id: id, occurred_on: date, type: 'transfer', from_account_id: fromAccount,
    to_account_id: toAccount, amount: amount, currency: 'TWD', note: note
  };
}

function musePayloadHash_(entry) {
  return museTokenDigest_(JSON.stringify(entry));
}

function museRequestSheet_(ss, create) {
  var sheet = ss.getSheetByName(MUSE_REQUEST_SHEET_);
  if (!sheet && create) {
    sheet = ss.insertSheet(MUSE_REQUEST_SHEET_);
    sheet.getRange(1, 1, 1, MUSE_REQUEST_HEADERS_.length).setValues([MUSE_REQUEST_HEADERS_]);
    sheet.getRange(1, 1, sheet.getMaxRows(), 2).setNumberFormat('@');
  }
  if (sheet) {
    var headers = sheet.getRange(1, 1, 1, MUSE_REQUEST_HEADERS_.length).getDisplayValues()[0];
    if (headers.some(function(value, index) { return value !== MUSE_REQUEST_HEADERS_[index]; })) {
      throw new Error('Muse 記帳請求欄位不符，已停止操作');
    }
  }
  return sheet;
}

function museTransferRequestSheet_(ss, create) {
  var sheet = ss.getSheetByName(MUSE_TRANSFER_REQUEST_SHEET_);
  if (!sheet && create) {
    sheet = ss.insertSheet(MUSE_TRANSFER_REQUEST_SHEET_);
    sheet.getRange(1, 1, 1, MUSE_TRANSFER_REQUEST_HEADERS_.length).setValues([MUSE_TRANSFER_REQUEST_HEADERS_]);
    sheet.getRange(1, 1, sheet.getMaxRows(), 2).setNumberFormat('@');
  }
  if (sheet) {
    var headers = sheet.getRange(1, 1, 1, MUSE_TRANSFER_REQUEST_HEADERS_.length).getDisplayValues()[0];
    if (headers.some(function(value, index) { return value !== MUSE_TRANSFER_REQUEST_HEADERS_[index]; })) {
      throw new Error('Muse 轉帳請求欄位不符，已停止操作');
    }
  }
  return sheet;
}

function museRequestRow_(sheet, id) {
  if (!sheet || sheet.getLastRow() < 2) return 0;
  var match = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(id).matchEntireCell(true).useRegularExpression(false).findNext();
  return match ? match.getRow() : 0;
}

function museLedgerRow_(ss, id) {
  var db = ss.getSheetByName('資料庫');
  if (!db || db.getLastRow() < 2 || db.getMaxColumns() < LEDGER_REQUEST_ID_COLUMN) return 0;
  var match = db.getRange(2, LEDGER_REQUEST_ID_COLUMN, db.getLastRow() - 1, 1)
    .createTextFinder(id).matchEntireCell(true).useRegularExpression(false).findNext();
  return match ? match.getRow() : 0;
}

function museSavedEntry_(values) {
  return {
    request_id: String(values[0]), occurred_on: String(values[4]), type: String(values[5]),
    category_id: String(values[6]), account_id: String(values[7]), amount: String(values[8]),
    currency: String(values[9]), note: String(values[10] || '')
  };
}

function museSavedTransfer_(values) {
  return {
    request_id: String(values[0]), occurred_on: String(values[4]), type: 'transfer',
    from_account_id: String(values[6]), to_account_id: String(values[7]), amount: String(values[8]),
    currency: String(values[9]), note: String(values[10] || '')
  };
}

function museBookkeepingStatus_(ss, requestId) {
  var id = museRequestId_(requestId);
  var transferSheet = museTransferRequestSheet_(ss, false);
  var transferRow = museRequestRow_(transferSheet, id);
  var sheet = museRequestSheet_(ss, false);
  var requestRow = museRequestRow_(sheet, id);
  var ledgerRow = museLedgerRow_(ss, id);
  if (transferRow && requestRow) return { request_id: id, status: 'conflict', error: 'idempotency_conflict' };
  if (transferRow) {
    var transferValues = transferSheet.getRange(transferRow, 1, 1, MUSE_TRANSFER_REQUEST_HEADERS_.length).getDisplayValues()[0];
    var transferStatus = transferValues[2] === 'posted' && ledgerRow && transferValues[3] === 'sheet-row-' + ledgerRow ? 'posted' :
      ledgerRow ? 'recorded_unverified' : 'processing';
    return {
      request_id: id, status: transferStatus, entry_id: ledgerRow ? 'sheet-row-' + ledgerRow : null,
      entry: museSavedTransfer_(transferValues), completed_at: transferStatus === 'posted' ? transferValues[11] : null
    };
  }
  if (!requestRow) {
    return { request_id: id, status: ledgerRow ? 'recorded_unverified' : 'not_found',
      entry_id: ledgerRow ? 'sheet-row-' + ledgerRow : null };
  }
  var values = sheet.getRange(requestRow, 1, 1, MUSE_REQUEST_HEADERS_.length).getDisplayValues()[0];
  var status = values[2] === 'posted' && ledgerRow && values[3] === 'sheet-row-' + ledgerRow ? 'posted' :
    ledgerRow ? 'recorded_unverified' : 'processing';
  return {
    request_id: id, status: status, entry_id: ledgerRow ? 'sheet-row-' + ledgerRow : null,
    entry: museSavedEntry_(values), completed_at: status === 'posted' ? values[11] : null
  };
}

function museBookkeepingEntry_(ss, p) {
  var entry = museEntry_(p);
  var id = entry.request_id;
  var hash = musePayloadHash_(entry);
  var cat = (entry.type === 'income' ? MUSE_INCOME_SOURCE_NAMES_ : MUSE_CATEGORY_NAMES_)[entry.category_id];
  var account = MUSE_ACCOUNT_NAMES_[entry.account_id];
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  var shouldWrite = false;
  try {
    if (museRequestRow_(museTransferRequestSheet_(ss, false), id)) {
      return { request_id: id, status: 'conflict', error: 'idempotency_conflict' };
    }
    var sheet = museRequestSheet_(ss, false);
    var requestRow = museRequestRow_(sheet, id);
    if (requestRow) {
      var savedHash = String(sheet.getRange(requestRow, 2).getDisplayValue() || '');
      if (savedHash !== hash) return { request_id: id, status: 'conflict', error: 'idempotency_conflict' };
      var existing = museBookkeepingStatus_(ss, id);
      existing.duplicate = existing.status === 'posted';
      return existing;
    }
    // A previous browser write may have used this UUID without a Muse request row.
    if (museLedgerRow_(ss, id)) return { request_id: id, status: 'recorded_unverified' };
    var config = getConfig(ss);
    var configuredCategories = entry.type === 'income' ? config.sources : config.categories;
    if (configuredCategories.indexOf(cat) < 0 || config.accounts.indexOf(account) < 0) {
      throw new Error('分類或帳戶目前不在正式設定中；請先核對映射');
    }
    sheet = museRequestSheet_(ss, true);
    var row = [id, hash, 'processing', '', entry.occurred_on, entry.type,
      entry.category_id, entry.account_id, entry.amount, entry.currency, entry.note, new Date().toISOString()];
    var rowNumber = sheet.getLastRow() + 1;
    sheet.getRange(rowNumber, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    var persisted = sheet.getRange(rowNumber, 1, 1, 2).getDisplayValues()[0];
    if (persisted[0] !== id || persisted[1] !== hash) throw new Error('Muse 請求狀態寫入驗證失敗');
    shouldWrite = true;
  } finally {
    lock.releaseLock();
  }
  if (!shouldWrite) throw new Error('Muse 請求狀態未建立');

  var writeBody = {
    date: entry.occurred_on.replace(/-/g, '/'), amount: entry.amount,
    note: entry.note, requestId: id
  };
  if (entry.type === 'income') {
    writeBody.source = cat;
    writeBody.account = account;
  } else {
    writeBody.cat = cat;
    writeBody.account = account;
  }
  var writeResult = entry.type === 'income' ? writeIncome(ss, writeBody) : writeExpense(ss, writeBody);
  if (writeResult.duplicate) return museBookkeepingStatus_(ss, id);

  lock.waitLock(15000);
  try {
    var postedRow = museLedgerRow_(ss, id);
    if (!postedRow) throw new Error('正式帳本尚未確認寫入，請查詢原請求狀態');
    var requestSheet = museRequestSheet_(ss, false);
    var statusRow = museRequestRow_(requestSheet, id);
    if (!statusRow || requestSheet.getRange(statusRow, 2).getDisplayValue() !== hash) {
      throw new Error('Muse 請求狀態不一致，請人工核對');
    }
    requestSheet.getRange(statusRow, 3, 1, 2).setValues([['posted', 'sheet-row-' + postedRow]]);
    requestSheet.getRange(statusRow, 12).setValue(new Date().toISOString());
    SpreadsheetApp.flush();
    if (requestSheet.getRange(statusRow, 3).getDisplayValue() !== 'posted') {
      throw new Error('Muse 入帳完成標記未落盤，請查詢原請求狀態');
    }
  } finally {
    lock.releaseLock();
  }
  return museBookkeepingStatus_(ss, id);
}

function museBookkeepingTransfer_(ss, p) {
  var transfer = museTransfer_(p);
  var id = transfer.request_id;
  var hash = musePayloadHash_(transfer);
  var from = MUSE_ACCOUNT_NAMES_[transfer.from_account_id];
  var to = MUSE_ACCOUNT_NAMES_[transfer.to_account_id];
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  var shouldWrite = false;
  try {
    if (museRequestRow_(museRequestSheet_(ss, false), id)) {
      return { request_id: id, status: 'conflict', error: 'idempotency_conflict' };
    }
    var sheet = museTransferRequestSheet_(ss, false);
    var requestRow = museRequestRow_(sheet, id);
    if (requestRow) {
      var savedHash = String(sheet.getRange(requestRow, 2).getDisplayValue() || '');
      if (savedHash !== hash) return { request_id: id, status: 'conflict', error: 'idempotency_conflict' };
      var existing = museBookkeepingStatus_(ss, id);
      existing.duplicate = existing.status === 'posted';
      return existing;
    }
    if (museLedgerRow_(ss, id)) return { request_id: id, status: 'recorded_unverified' };
    var config = getConfig(ss);
    if (config.accounts.indexOf(from) < 0 || config.accounts.indexOf(to) < 0) {
      throw new Error('轉出或轉入帳戶目前不在正式設定中；請先核對映射');
    }
    sheet = museTransferRequestSheet_(ss, true);
    var row = [id, hash, 'processing', '', transfer.occurred_on, 'transfer',
      transfer.from_account_id, transfer.to_account_id, transfer.amount, transfer.currency, transfer.note, new Date().toISOString()];
    var rowNumber = sheet.getLastRow() + 1;
    sheet.getRange(rowNumber, 1, 1, row.length).setValues([row]);
    SpreadsheetApp.flush();
    var persisted = sheet.getRange(rowNumber, 1, 1, 2).getDisplayValues()[0];
    if (persisted[0] !== id || persisted[1] !== hash) throw new Error('Muse 轉帳請求狀態寫入驗證失敗');
    shouldWrite = true;
  } finally {
    lock.releaseLock();
  }
  if (!shouldWrite) throw new Error('Muse 轉帳請求狀態未建立');

  var writeResult = writeTransfer(ss, {
    date: transfer.occurred_on.replace(/-/g, '/'), from: from, to: to,
    amount: transfer.amount, note: transfer.note, requestId: id
  });
  if (writeResult.duplicate) return museBookkeepingStatus_(ss, id);

  lock.waitLock(15000);
  try {
    var postedRow = museLedgerRow_(ss, id);
    if (!postedRow) throw new Error('正式帳本尚未確認轉帳寫入，請查詢原請求狀態');
    var requestSheet = museTransferRequestSheet_(ss, false);
    var statusRow = museRequestRow_(requestSheet, id);
    if (!statusRow || requestSheet.getRange(statusRow, 2).getDisplayValue() !== hash) {
      throw new Error('Muse 轉帳請求狀態不一致，請人工核對');
    }
    requestSheet.getRange(statusRow, 3, 1, 2).setValues([['posted', 'sheet-row-' + postedRow]]);
    requestSheet.getRange(statusRow, 12).setValue(new Date().toISOString());
    SpreadsheetApp.flush();
    if (requestSheet.getRange(statusRow, 3).getDisplayValue() !== 'posted') {
      throw new Error('Muse 轉帳完成標記未落盤，請查詢原請求狀態');
    }
  } finally {
    lock.releaseLock();
  }
  return museBookkeepingStatus_(ss, id);
}
