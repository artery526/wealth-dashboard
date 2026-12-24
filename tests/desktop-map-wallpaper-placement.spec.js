const { test, expect } = require('@playwright/test');
const path = require('node:path');

const dashboardUrl = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/');

test('desktop command-center omits Zhuge and preserves the other scene characters', async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 1024 });
  await page.addInitScript(() => {
    localStorage.setItem('wealth_api_url', 'https://example.test/exec');
    localStorage.setItem('wealth_write_token', 'test-write-token');
    localStorage.setItem('wealth_web_verify_status', 'ok');
    localStorage.setItem('wealth_web_verify_checked_at', String(Date.now()));
    sessionStorage.setItem('wealth_empire_unlocked_v1', 'ok');
  });
  await page.goto(dashboardUrl);

  const map = page.locator('.npc-web-scene-map');
  await expect(map).toHaveJSProperty('naturalWidth', 1536, { timeout: 15000 });
  await expect(map).toHaveJSProperty('naturalHeight', 1024);

  await expect(page.locator('.npc-web-scene .animated-character')).toHaveCount(3, { timeout: 15000 });
  await expect(page.getByRole('button', { name: '諸葛亮，開啟角色面板' })).toHaveCount(0);
  const labels = await page.locator('.npc-web-scene .animated-character').evaluateAll(buttons =>
    buttons.map(button => button.getAttribute('aria-label'))
  );
  expect(labels).toEqual(['龐統，開啟角色面板', '陳群，開啟角色面板', '滿寵，開啟角色面板']);

  await page.screenshot({ path: path.join(__dirname, '..', 'test-results', 'desktop-map-placement.png') });
});
