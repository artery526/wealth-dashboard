const { test, expect } = require('@playwright/test');
const path = require('node:path');
const mainUrl = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');
const warRoomUrl = 'file:///' + path.resolve(__dirname, '..', 'war-room.html').replace(/\\/g, '/');

async function prepareRoster(page) {
  await page.addInitScript(() => {
    localStorage.setItem('wealth_api_url', 'https://example.test/exec');
    localStorage.setItem('wealth_write_token', 'fixture-only');
    localStorage.setItem('wealth_web_verify_status', 'ok');
    localStorage.setItem('wealth_web_verify_checked_at', String(Date.now()));
    sessionStorage.setItem('wealth_web_session_token', 'fixture-session');
  });
  const actions = [];
  await page.route('https://example.test/**', route => {
    actions.push(new URL(route.request().url()).searchParams.get('action'));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({ ok: true, data: [] })
    });
  });
  return actions;
}

test('old Morning Brief URL opens the active roster without monitoring requests', async ({ page }) => {
  const actions = await prepareRoster(page);
  await page.goto(`${warRoomUrl}?tab=war-briefing`);
  await expect(page).toHaveURL(/tab=war-roster$/);
  await expect(page.locator('.tabs button')).toHaveText(['部隊陣容']);
  await expect(page.locator('#page-title')).toHaveText('部隊陣容');
  await expect(page.locator('.roster-stats')).toBeVisible();
  expect(actions).toContain('holdingsOverview');
  expect(actions).not.toContain('macroOverview');
  expect(actions).not.toContain('marketDashboard');
  expect(actions).not.toContain('advisorWorldBriefSnapshotRefresh');
  expect(actions).not.toContain('nasdaq100Valuation');
  await expect(page.locator('#content')).not.toContainText('帝國晨報');
});

test('mobile roster fits the viewport and retains the home link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepareRoster(page);
  await page.goto(warRoomUrl);
  await expect(page.locator('.roster-stats')).toBeVisible();
  await expect(page.getByRole('link', { name: '返回主城' })).toHaveAttribute('href', './');
  const size = await page.locator('html').evaluate(el => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
});

test('main page opens War Room in a new tab at the roster', async ({ page }) => {
  await page.goto(mainUrl);
  const result = await page.evaluate(() => {
    let opened;
    const oldOpen = window.open;
    window.open = (...args) => { opened = args; return null; };
    openWarRoomInNewTab();
    window.open = oldOpen;
    return opened;
  });
  expect(result).toEqual(['./war-room.html?tab=war-roster', '_blank', 'noopener']);
});

test('main page blocks retired monitoring actions before any network request', async ({ page }) => {
  await page.goto(mainUrl);
  const result = await page.evaluate(async () => {
    window.API_URL = 'https://example.test/exec';
    const sent = [];
    const oldFetch = window.fetch;
    window.fetch = (...args) => { sent.push(args[0]); return Promise.reject(new Error('unexpected request')); };
    let error = '';
    try { await apiGet({ action: 'macroOverview' }); } catch (e) { error = e.message; }
    window.fetch = oldFetch;
    return { error, sent };
  });
  expect(result.error).toContain('已停用');
  expect(result.sent).toEqual([]);
});
