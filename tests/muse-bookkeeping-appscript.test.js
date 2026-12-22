const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'MuseBookkeeping.gs'), 'utf8');
const id = 'a6684fe8-1c93-4302-a0c9-495e01d71b91';
const entry = {
  request_id: id, occurred_on: '2026-12-22', type: 'expense',
  category_id: 'food_dining', account_id: 'cash', amount: '150',
  currency: 'TWD', note: '午餐',
};

function makeHarness(writeMode = 'success') {
  class Sheet {
    constructor(name) { this.name = name; this.rows = []; }
    getLastRow() { return this.rows.length; }
    getMaxRows() { return 1000; }
    getMaxColumns() { return 20; }
    getRange(row, col, count = 1, width = 1) {
      const sheet = this;
      return {
        setValues(values) {
          for (let i = 0; i < values.length; i++) {
            const target = sheet.rows[row - 1 + i] ||= [];
            for (let j = 0; j < values[i].length; j++) target[col - 1 + j] = values[i][j];
          }
          return this;
        },
        setValue(value) { return this.setValues([[value]]); },
        setNumberFormat() { return this; },
        getDisplayValues() {
          return Array.from({ length: count }, (_, i) =>
            Array.from({ length: width }, (_, j) => String(sheet.rows[row - 1 + i]?.[col - 1 + j] ?? '')));
        },
        getDisplayValue() { return this.getDisplayValues()[0][0]; },
        createTextFinder(value) {
          return {
            matchEntireCell() { return this; },
            useRegularExpression() { return this; },
            findNext() {
              for (let i = row - 1; i < row - 1 + count; i++) {
                if (String(sheet.rows[i]?.[col - 1] ?? '') === value) return { getRow: () => i + 1 };
              }
              return null;
            },
          };
        },
      };
    }
  }
  const sheets = new Map([['資料庫', new Sheet('資料庫')]]);
  sheets.get('資料庫').rows.push(['date', 'type']);
  const ss = {
    getSheetByName: name => sheets.get(name) || null,
    insertSheet: name => { const sheet = new Sheet(name); sheets.set(name, sheet); return sheet; },
  };
  let writeCalls = 0;
  let lastWriteBody;
  const context = {
    Date, Math, JSON, Object, String, Number,
    LEDGER_REQUEST_ID_COLUMN: 17,
    SpreadsheetApp: { flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: name => name === 'MUSE_BACKEND_TOKEN' ? 'test-backend-token' : '' }) },
    normalizeToken_: value => String(value || '').trim(),
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (_, value) => [...crypto.createHash('sha256').update(value).digest()],
    },
    getConfig: () => ({ categories: [
      '🛒全聯食材', '🍽️外食餐飲', '🏠家居用品', '🛵機車交通',
      '💻3C產品', '💧水電瓦斯', '🏦稅務勞健保', '🧥服飾外貌',
      '⚒️房屋修繕', '💊醫療保健', '☎️電信網路', '📱APP訂閱',
      '📖書籍教材', '👩Sis學貸/支出', '⭐貸款還款', '🛎️旅遊住宿',
      '🤹娛樂費用', '👤公益樂捐', '🎅爸媽代繳',
    ], accounts: [
      '💰Cash', '💵國泰Stock', '🔖中國信託', '🟩連線商業銀行', '🏔️玉山銀行',
    ] }),
    writeExpense: (_, body) => {
      writeCalls++;
      lastWriteBody = body;
      if (writeMode === 'before-row') throw Error('mock write failed');
      const db = sheets.get('資料庫');
      db.rows.push(Array(16).fill('').concat(body.requestId));
      if (writeMode === 'after-row') throw Error('mock balance failed');
      return { message: '支出已記錄' };
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context, { filename: 'MuseBookkeeping.gs' });
  return { context, ss, sheets, get writeCalls() { return writeCalls; }, get lastWriteBody() { return lastWriteBody; } };
}

test('posts once and returns the original entry on the same request', () => {
  const h = makeHarness();
  const first = h.context.museBookkeepingEntry_(h.ss, entry);
  const again = h.context.museBookkeepingEntry_(h.ss, entry);
  assert.equal(first.status, 'posted');
  assert.equal(first.entry.amount, '150');
  assert.equal(again.status, 'posted');
  assert.equal(again.duplicate, true);
  assert.equal(h.writeCalls, 1);
  assert.equal(h.sheets.get('資料庫').getLastRow(), 2);
});

test('each fixed account code writes to the matching ledger account and remains on lookup', () => {
  for (const [accountId, ledgerName] of Object.entries({
    cash: '💰Cash', cathay_stock: '💵國泰Stock', ctbc_bank: '🔖中國信託',
    line_bank: '🟩連線商業銀行', esun_bank: '🏔️玉山銀行',
  })) {
    const h = makeHarness();
    const first = h.context.museBookkeepingEntry_(h.ss, { ...entry, account_id: accountId });
    assert.equal(first.status, 'posted');
    assert.equal(first.entry.account_id, accountId);
    assert.equal(h.lastWriteBody.account, ledgerName);
    assert.equal(h.context.museBookkeepingStatus_(h.ss, id).entry.account_id, accountId);
    assert.equal(h.writeCalls, 1);
  }
});

test('every configured expense category maps to its ledger label at cathay_stock', () => {
  const categories = {
    pxmart_groceries: '🛒全聯食材', food_dining: '🍽️外食餐飲',
    home_goods: '🏠家居用品', scooter_transport: '🛵機車交通',
    electronics_3c: '💻3C產品', utilities: '💧水電瓦斯',
    tax_insurance: '🏦稅務勞健保', clothing_appearance: '🧥服飾外貌',
    home_repair: '⚒️房屋修繕', medical_care: '💊醫療保健',
    telecom_internet: '☎️電信網路', app_subscriptions: '📱APP訂閱',
    books_materials: '📖書籍教材', sis_loan_expense: '👩Sis學貸/支出',
    loan_repayment: '⭐貸款還款', travel_lodging: '🛎️旅遊住宿',
    entertainment: '🤹娛樂費用', charitable_donation: '👤公益樂捐',
    parents_paid: '🎅爸媽代繳',
  };
  assert.equal(Object.keys(categories).length, 19);
  for (const [categoryId, ledgerName] of Object.entries(categories)) {
    const h = makeHarness();
    const first = h.context.museBookkeepingEntry_(h.ss, {
      ...entry, category_id: categoryId, account_id: 'cathay_stock',
    });
    assert.equal(first.status, 'posted');
    assert.equal(first.entry.category_id, categoryId);
    assert.equal(h.lastWriteBody.cat, ledgerName);
    assert.equal(h.lastWriteBody.account, '💵國泰Stock');
    assert.equal(h.writeCalls, 1);
  }
});

test('same request id with different content returns conflict without writing', () => {
  const h = makeHarness();
  h.context.museBookkeepingEntry_(h.ss, entry);
  const result = h.context.museBookkeepingEntry_(h.ss, { ...entry, amount: '151' });
  assert.equal(result.status, 'conflict');
  assert.equal(result.error, 'idempotency_conflict');
  assert.equal(h.writeCalls, 1);
});

test('a failed write remains processing and is not resent', () => {
  const h = makeHarness('before-row');
  assert.throws(() => h.context.museBookkeepingEntry_(h.ss, entry), /mock write failed/);
  assert.equal(h.context.museBookkeepingStatus_(h.ss, id).status, 'processing');
  assert.equal(h.context.museBookkeepingEntry_(h.ss, entry).status, 'processing');
  assert.equal(h.writeCalls, 1);
});

test('a row written before a later failure is not reported as posted', () => {
  const h = makeHarness('after-row');
  assert.throws(() => h.context.museBookkeepingEntry_(h.ss, entry), /mock balance failed/);
  assert.equal(h.context.museBookkeepingStatus_(h.ss, id).status, 'recorded_unverified');
  assert.equal(h.context.museBookkeepingEntry_(h.ss, entry).status, 'recorded_unverified');
  assert.equal(h.writeCalls, 1);
});

test('unknown codes and malformed money fail before a request row is created', () => {
  const h = makeHarness();
  assert.throws(() => h.context.museBookkeepingEntry_(h.ss, { ...entry, account_id: 'unknown' }), /不支援/);
  assert.throws(() => h.context.museBookkeepingEntry_(h.ss, { ...entry, category_id: 'unknown' }), /不支援/);
  assert.throws(() => h.context.museBookkeepingEntry_(h.ss, { ...entry, amount: '-150' }), /正整數/);
  assert.equal(h.sheets.has('Muse記帳請求'), false);
  assert.equal(h.writeCalls, 0);
});

test('the dedicated backend token rejects absent and incorrect credentials', () => {
  const h = makeHarness();
  assert.throws(() => h.context.verifyMuseBackendToken_({}), /未提供/);
  assert.throws(() => h.context.verifyMuseBackendToken_({ museToken: 'wrong' }), /驗證失敗/);
  assert.doesNotThrow(() => h.context.verifyMuseBackendToken_({ museToken: 'test-backend-token' }));
});
