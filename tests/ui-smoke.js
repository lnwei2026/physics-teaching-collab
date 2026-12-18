import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const executablePath = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error' && !message.text().includes('fonts.googleapis')) errors.push(message.text()); });
try {
  await page.goto(process.env.TEST_URL || 'http://127.0.0.1:3000', { waitUntil: 'networkidle' });
  await page.locator('#login-form input[name="username"]').fill('admin');
  await page.locator('#login-form input[name="password"]').fill(process.env.ADMIN_PASSWORD || 'Physics@2026');
  await page.locator('#login-form button[type="submit"]').click();
  await page.locator('#app:not(.hidden)').waitFor();
  assert.match(await page.locator('#page h1').innerText(), /教研组长/);
  await page.locator('[data-page="lessons"]').click(); await page.locator('.lesson-item').first().click(); await page.locator('#lesson-content').waitFor();
  await page.locator('[data-editor-mode="preview"]').click(); await page.locator('.markdown-preview h1').waitFor();
  await page.locator('[data-page="materials"]').click(); assert.equal(await page.locator('#page h1').innerText(), '教学资料库');
  await page.locator('[data-page="tasks"]').click(); assert.equal(await page.locator('.kanban-column').count(), 3);
  await page.locator('[data-page="tools"]').click(); await page.locator('#formula-output .katex').first().waitFor();
  await page.locator('[data-tool="circuit"]').click(); await page.locator('#switch-btn').click(); assert.equal(await page.locator('#current-value').innerText(), '0.00');
  await page.locator('[data-tool="data"]').click(); assert.match(await page.locator('#fit-result').innerText(), /R²/); assert.equal(await page.locator('#fit-chart circle').count(), 6);
  assert.deepEqual(errors, []);
  console.log('UI smoke test passed: 登录、工作台、教案预览、资料库、任务看板、公式、电路和数据拟合均正常。');
} catch (error) { console.error('Browser errors:', errors); console.error('Page content:', (await page.locator('body').innerText()).slice(0, 1200)); throw error; } finally { await browser.close(); }
