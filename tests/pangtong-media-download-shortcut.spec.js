const { test, expect } = require('@playwright/test');
const path = require('node:path');

const dashboardUrl = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

test('龐統影音下載入口辨識五個平台並對應下載站', async ({ page }) => {
  await page.goto(dashboardUrl);

  const results = await page.evaluate(() => [
    ['https://vt.tiktok.com/ZSteJr6WW/', 'https://tiksave.io/zh-tw'],
    ['https://www.facebook.com/share/r/19whMXmgqx/?mibextid=wwXIfr', 'https://fdownloader.net/zh-tw'],
    ['https://www.threads.com/share/GD6a4FWYu', 'https://www.throk.ai/tools/threads-downloader'],
    ['https://youtu.be/WkQZI2jqDaA?si=xt53GWvyLy-FTB7U', 'https://vd6s.net/zh-tw4/'],
    ['https://x.com/Mr0xGoodman/status/2136313210781519878?s=20', 'https://snapany.com/zh-Hant/twitter']
  ].map(([source, expected]) => ({ source, expected, actual: pangtongMediaDownloadInfo(source) })));

  for (const result of results) expect(result.actual.url).toBe(result.expected);
  expect(await page.evaluate(() => pangtongMediaDownloadInfo('https://example.com/video'))).toBeNull();
  expect(await page.evaluate(() => pangtongMediaDownloadInfo('javascript:alert(1)'))).toBeNull();
});

test('下載快捷按鈕清空輸入並跳轉到正確下載站', async ({ page }) => {
  await page.addInitScript(() => {
    window.__downloadOpens = [];
    window.open = (...args) => { window.__downloadOpens.push(args); return null; };
    localStorage.setItem('wealth_web_verify_status', 'ok');
    localStorage.setItem('wealth_web_verify_checked_at', String(Date.now()));
    sessionStorage.setItem('wealth_empire_unlocked_v1', 'ok');
  });
  await page.goto(dashboardUrl);
  await page.locator('#web-login-overlay').evaluate(element => element.remove());
  const trigger = page.locator('.pangtong-download-trigger');
  await expect(trigger).toHaveCount(1);
  await trigger.click();
  await expect(page.getByRole('dialog', { name: '影音下載站' })).toBeVisible();
  await page.locator('#pangtong-download-url').fill('https://youtu.be/WkQZI2jqDaA');
  await page.getByRole('button', { name: '下載跳轉' }).click();
  await expect(page.locator('#pangtong-download-url')).toHaveValue('');
  await expect.poll(() => page.evaluate(() => window.__downloadOpens)).toEqual([
    ['https://vd6s.net/zh-tw4/', '_blank', 'noopener,noreferrer']
  ]);
});

test('不支援的影音網址不會開啟外部下載站', async ({ page }) => {
  await page.addInitScript(() => {
    window.__downloadOpens = [];
    window.open = (...args) => { window.__downloadOpens.push(args); return null; };
    localStorage.setItem('wealth_web_verify_status', 'ok');
    localStorage.setItem('wealth_web_verify_checked_at', String(Date.now()));
    sessionStorage.setItem('wealth_empire_unlocked_v1', 'ok');
  });
  await page.goto(dashboardUrl);
  await page.locator('#web-login-overlay').evaluate(element => element.remove());
  await page.locator('.pangtong-download-trigger').click();
  await page.locator('#pangtong-download-url').fill('https://example.com/video');
  await page.getByRole('button', { name: '下載跳轉' }).click();
  await expect(page.locator('.pangtong-download-state')).toContainText('這不是支援的平台連結');
  expect(await page.evaluate(() => window.__downloadOpens)).toEqual([]);
});
