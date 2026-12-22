import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../muse-bookkeeping-worker/index.mjs';

const id = 'a6684fe8-1c93-4302-a0c9-495e01d71b91';
const entry = {
  request_id: id, occurred_on: '2026-12-22', type: 'expense',
  category_id: 'food_dining', account_id: 'cash', amount: '150',
  currency: 'TWD', note: '午餐',
};
const env = {
  MUSE_API_KEY: 'test-muse-key', APPS_SCRIPT_URL: 'https://example.invalid/exec',
  APPS_SCRIPT_MUSE_TOKEN: 'test-script-token',
};

function post(body = entry, headers = {}) {
  return new Request('https://bookkeeping.example/v1/bookkeeping/entries', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.MUSE_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': id,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

test('maps successful and duplicate writes to 201 and 200', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_, init) => {
    calls++;
    const payload = JSON.parse(init.body);
    assert.equal(payload.action, 'museBookkeepingEntry');
    assert.equal(payload.museToken, env.APPS_SCRIPT_MUSE_TOKEN);
    assert.equal(payload.token, undefined);
    assert.equal(payload.request_id, id);
    return Response.json({ ok: true, data: { status: 'posted', request_id: id, duplicate: calls > 1 } });
  };
  try {
    assert.equal((await worker.fetch(post(), env)).status, 201);
    assert.equal((await worker.fetch(post(), env)).status, 200);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = original; }
});

test('forwards each supported account unchanged and rejects unknown accounts before forwarding', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_, init) => {
    calls++;
    const payload = JSON.parse(init.body);
    return Response.json({ ok: true, data: { status: 'posted', request_id: id, entry: payload } });
  };
  try {
    for (const accountId of ['cash', 'cathay_stock', 'ctbc_bank', 'line_bank', 'esun_bank']) {
      const response = await worker.fetch(post({ ...entry, account_id: accountId }), env);
      assert.equal(response.status, 201);
      assert.equal((await response.json()).entry.account_id, accountId);
    }
    assert.equal((await worker.fetch(post({ ...entry, account_id: 'unknown' }), env)).status, 422);
    assert.equal(calls, 5);
  } finally { globalThis.fetch = original; }
});

test('accepts each configured expense category at cathay_stock and rejects unknown categories', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_, init) => {
    calls++;
    const payload = JSON.parse(init.body);
    assert.equal(payload.account_id, 'cathay_stock');
    return Response.json({ ok: true, data: { status: 'posted', request_id: id, entry: payload } });
  };
  try {
    const categories = [
      'pxmart_groceries', 'food_dining', 'home_goods', 'scooter_transport',
      'electronics_3c', 'utilities', 'tax_insurance', 'clothing_appearance',
      'home_repair', 'medical_care', 'telecom_internet', 'app_subscriptions',
      'books_materials', 'sis_loan_expense', 'loan_repayment', 'travel_lodging',
      'entertainment', 'charitable_donation', 'parents_paid',
    ];
    for (const categoryId of categories) {
      const response = await worker.fetch(post({ ...entry, category_id: categoryId, account_id: 'cathay_stock' }), env);
      assert.equal(response.status, 201);
      assert.equal((await response.json()).entry.category_id, categoryId);
    }
    assert.equal((await worker.fetch(post({ ...entry, category_id: 'unknown' }), env)).status, 422);
    assert.equal(calls, 19);
  } finally { globalThis.fetch = original; }
});

test('maps conflict and partial entry to 409 and 202', async () => {
  const original = globalThis.fetch;
  let status = 'conflict';
  globalThis.fetch = async () => Response.json({ ok: true, data: { status, request_id: id } });
  try {
    assert.equal((await worker.fetch(post(), env)).status, 409);
    status = 'recorded_unverified';
    assert.equal((await worker.fetch(post(), env)).status, 202);
  } finally { globalThis.fetch = original; }
});

test('status uses the same authenticated backend without claiming a missing entry', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_, init) => {
    const payload = JSON.parse(init.body);
    assert.equal(payload.action, 'museBookkeepingStatus');
    assert.equal(payload.request_id, id);
    return Response.json({ ok: true, data: { status: 'not_found', request_id: id } });
  };
  try {
    const request = new Request(`https://bookkeeping.example/v1/bookkeeping/requests/${id}`, {
      headers: { Authorization: `Bearer ${env.MUSE_API_KEY}` },
    });
    assert.equal((await worker.fetch(request, env)).status, 404);
  } finally { globalThis.fetch = original; }
});

test('rejects missing key, malformed payload, and missing secrets before forwarding', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('must not forward'); };
  try {
    assert.equal((await worker.fetch(post(entry, { Authorization: 'Bearer wrong' }), env)).status, 401);
    assert.equal((await worker.fetch(post({ ...entry, amount: '-150' }), env)).status, 422);
    assert.equal((await worker.fetch(post(), { ...env, APPS_SCRIPT_MUSE_TOKEN: '' })).status, 503);
  } finally { globalThis.fetch = original; }
});

test('unknown upstream outcome stays unconfirmed', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw Error('connection closed'); };
  try {
    const response = await worker.fetch(post(), env);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, 'upstream_unconfirmed');
  } finally { globalThis.fetch = original; }
});
