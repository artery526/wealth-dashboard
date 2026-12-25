const { test, expect } = require('@playwright/test');
const path = require('node:path');

const calculatorUrl = 'file:///' + path.resolve(__dirname, '..', 'compound-calculator.html').replace(/\\/g, '/');

test('compound calculator shows inflation-adjusted purchasing power', async ({ page }) => {
  await page.goto(calculatorUrl);
  const result = await page.evaluate(() => {
    document.getElementById('compound-interest-principal').value = '100000';
    document.getElementById('compound-interest-inflation').value = '2';
    document.getElementById('compound-interest-years').value = '1';
    renderCompoundInterest();
    document.querySelector('.compound-interest-rate-input').value = '0';
    renderCompoundInterest();
    return {
      realValue: document.getElementById('compound-interest-real-value-1').textContent,
      summary: document.getElementById('compound-interest-summary').textContent
    };
  });

  expect(result.realValue).toContain('NT$98,039');
  expect(result.summary).toContain('購買力約 NT$98,039');
  expect(result.summary).toContain('約減 NT$1,961');
});

test('deflation shows the purchasing power increase in red', async ({ page }) => {
  await page.goto(calculatorUrl);
  const result = await page.evaluate(() => {
    document.getElementById('compound-interest-principal').value = '100000';
    document.getElementById('compound-interest-inflation').value = '-2';
    document.getElementById('compound-interest-years').value = '1';
    renderCompoundInterest();
    document.querySelector('.compound-interest-rate-input').value = '0';
    renderCompoundInterest();
    const delta = document.querySelector('.purchasing-gain');
    return { text: delta.textContent, color: getComputedStyle(delta).color };
  });

  expect(result.text).toBe('約加 NT$2,041');
  expect(result.color).toBe('rgb(255, 139, 139)');
});

test('compound calculator text is enlarged and remains usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(calculatorUrl);
  const result = await page.evaluate(() => {
    const main = document.querySelector('main').getBoundingClientRect();
    return {
      labelSize: getComputedStyle(document.querySelector('.input-grid label')).fontSize,
      inputSize: getComputedStyle(document.getElementById('compound-interest-principal')).fontSize,
      summarySize: getComputedStyle(document.getElementById('compound-interest-summary')).fontSize,
      mainRight: main.right,
      viewportHeight: window.innerHeight
    };
  });

  expect(result.labelSize).toBe('13px');
  expect(result.inputSize).toBe('16px');
  expect(result.summarySize).toBe('14px');
  expect(result.mainRight).toBeLessThanOrEqual(390);
});
