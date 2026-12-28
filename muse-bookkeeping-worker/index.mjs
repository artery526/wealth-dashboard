const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function equalSecrets(left, right) {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([left, right].map(async value =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))));
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

async function forward(action, payload, env) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(env.APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, action, museToken: env.APPS_SCRIPT_MUSE_TOKEN }),
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('upstream_http');
    const raw = await response.text();
    if (raw.length > 16384) throw new Error('upstream_oversized');
    const result = JSON.parse(raw);
    if (result?.ok !== true || typeof result.data !== 'object' || !result.data) {
      throw new Error('upstream_rejected');
    }
    return result.data;
  } finally {
    clearTimeout(timeout);
  }
}

function validEntry(value) {
  const expenseCategories = [
    'pxmart_groceries', 'food_dining', 'home_goods', 'scooter_transport',
    'electronics_3c', 'utilities', 'tax_insurance', 'clothing_appearance',
    'home_repair', 'medical_care', 'telecom_internet', 'app_subscriptions',
    'books_materials', 'sis_loan_expense', 'loan_repayment', 'travel_lodging',
    'entertainment', 'charitable_donation', 'parents_paid',
  ];
  const incomeCategories = [
    'work_income', 'side_income', 'trading_income', 'parents_income', 'institution_tax_refund',
  ];
  const categories = value.type === 'income' ? incomeCategories : expenseCategories;
  if (!['expense', 'income'].includes(value.type) || !categories.includes(value.category_id) ||
      !['cash', 'cathay_stock', 'ctbc_bank', 'line_bank', 'esun_bank'].includes(value.account_id) ||
      value.currency !== 'TWD' || typeof value.amount !== 'string' ||
      !/^[1-9]\d{0,8}$/.test(value.amount)) return false;
  const date = String(value.occurred_on || '');
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts || Number(parts[1]) < 2000 || new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])).toISOString().slice(0, 10) !== date) return false;
  const note = String(value.note || '');
  return note.length <= 200 && !/^[=+\-@]/.test(note);
}

function validTransfer(value) {
  const accounts = ['cash', 'cathay_stock', 'ctbc_bank', 'line_bank', 'esun_bank'];
  if (value.type !== 'transfer' || !accounts.includes(value.from_account_id) ||
      !accounts.includes(value.to_account_id) || value.from_account_id === value.to_account_id ||
      value.currency !== 'TWD' || typeof value.amount !== 'string' ||
      !/^[1-9]\d{0,8}$/.test(value.amount)) return false;
  const date = String(value.occurred_on || '');
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!parts || Number(parts[1]) < 2000 || new Date(Date.UTC(+parts[1], +parts[2] - 1, +parts[3])).toISOString().slice(0, 10) !== date) return false;
  const note = String(value.note || '');
  return note.length <= 200 && !/^[=+\-@]/.test(note);
}

function toResponse(data, method) {
  const status = data.status;
  if (status === 'conflict') return json(409, { status, error: 'idempotency_conflict' });
  if (status === 'not_found') return json(method === 'GET' ? 404 : 502, { status });
  if (status === 'processing' || status === 'recorded_unverified') return json(202, data);
  if (status === 'posted') return json(method === 'POST' && !data.duplicate ? 201 : 200, data);
  return json(502, { error: 'invalid_upstream_status' });
}

export default {
  async fetch(request, env) {
    if (!env.MUSE_API_KEY || !env.APPS_SCRIPT_URL || !env.APPS_SCRIPT_MUSE_TOKEN) {
      return json(503, { error: 'service_not_configured' });
    }
    const match = /^Bearer (\S+)$/i.exec(request.headers.get('Authorization') || '');
    if (!match || !(await equalSecrets(match[1], env.MUSE_API_KEY))) {
      return json(401, { error: 'unauthorized' });
    }
    const url = new URL(request.url);
    const statusRoute = /^\/v1\/bookkeeping\/requests\/([^/]+)$/.exec(url.pathname);
    let action;
    let payload;
    if (request.method === 'GET' && statusRoute) {
      const requestId = statusRoute[1].toLowerCase();
      if (!UUID_V4.test(requestId)) return json(400, { error: 'invalid_request_id' });
      action = 'museBookkeepingStatus';
      payload = { request_id: requestId };
    } else if (request.method === 'POST' &&
        (url.pathname === '/v1/bookkeeping/entries' || url.pathname === '/v1/bookkeeping/transfers')) {
      if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) {
        return json(415, { error: 'json_required' });
      }
      const length = Number(request.headers.get('Content-Length') || 0);
      if (length > 4096) return json(413, { error: 'request_too_large' });
      let raw;
      try { raw = await request.text(); } catch { return json(400, { error: 'invalid_body' }); }
      if (raw.length > 4096) return json(413, { error: 'request_too_large' });
      try { payload = JSON.parse(raw); } catch { return json(400, { error: 'invalid_json' }); }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return json(400, { error: 'invalid_body' });
      const requestId = String(payload.request_id || '').toLowerCase();
      if (!UUID_V4.test(requestId) || request.headers.get('Idempotency-Key')?.toLowerCase() !== requestId) {
        return json(400, { error: 'request_id_mismatch' });
      }
      if (url.pathname === '/v1/bookkeeping/entries') {
        if (!validEntry(payload)) return json(422, { error: 'invalid_entry' });
        payload = {
          request_id: requestId, occurred_on: payload.occurred_on, type: payload.type,
          category_id: payload.category_id, account_id: payload.account_id,
          amount: String(payload.amount), currency: payload.currency, note: String(payload.note || ''),
        };
        action = 'museBookkeepingEntry';
      } else {
        if (!validTransfer(payload)) return json(422, { error: 'invalid_transfer' });
        payload = {
          request_id: requestId, occurred_on: payload.occurred_on, type: payload.type,
          from_account_id: payload.from_account_id, to_account_id: payload.to_account_id,
          amount: String(payload.amount), currency: payload.currency, note: String(payload.note || ''),
        };
        action = 'museBookkeepingTransfer';
      }
    } else {
      return json(404, { error: 'not_found' });
    }
    try {
      return toResponse(await forward(action, payload, env), request.method);
    } catch (error) {
      return json(error?.name === 'AbortError' ? 504 : 502, { error: 'upstream_unconfirmed', request_id: payload.request_id });
    }
  },
};
