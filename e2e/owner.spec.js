import { test, expect } from '@playwright/test';
import { loginOwner, nav, toast } from './helpers.js';

test.beforeEach(async ({ page }) => { await loginOwner(page); });

test('dashboard shows live numbers, charts and parent questions', async ({ page }) => {
  await expect(page.locator('main h1').first()).toContainText('Lakshmi');
  await expect(page.locator('.kpi, .card').first()).toBeVisible();
  await expect(page.locator('.apexcharts-canvas').first()).toBeVisible();
  await expect(page.getByText('Parent questions handed to you')).toBeVisible();
});

test('every owner screen opens without errors', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  for (const v of ['students', 'marks', 'attendance', 'fees', 'enquiries', 'notices', 'chats', 'team', 'settings', 'ai', 'knowledge', 'audit', 'dashboard']) {
    await nav(page, v); await expect(page.locator('main h1').first()).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('Owner AI answers from the centre data and refuses unrelated questions', async ({ page }) => {
  await nav(page, 'ai');
  await page.fill('#oq', 'Who has not paid fees this month?'); await page.keyboard.press('Enter');
  await expect(page.locator('#ochat')).toContainText('haven\'t fully paid');
  await page.fill('#oq', 'Who won the IPL?'); await page.keyboard.press('Enter');
  await expect(page.locator('#ochat')).toContainText('doesn\'t look related');
});

test('add a class, a batch and a student; record a payment and download the receipt', async ({ page }) => {
  await nav(page, 'team');
  await page.fill('#ncn', 'Class 7'); await page.fill('#ncs', 'A'); await page.click('[data-act=lvcladd]');
  await expect(toast(page)).toContainText('Added Class 7 A');
  await page.selectOption('#bc', 'Class 7 A'); await page.fill('#bs', 'Maths'); await page.fill('#bti', '4:00 – 5:00 PM'); await page.check('.bday[value="1"]');
  await page.click('[data-act=addbatch]'); await expect(toast(page)).toContainText('Batch added');
  await nav(page, 'settings'); await page.fill('input[data-ch=planamt][data-c="Class 7 A"]', '2000'); await page.press('input[data-ch=planamt][data-c="Class 7 A"]', 'Tab');
  await expect(toast(page)).toContainText('Fee plan saved');
  await nav(page, 'students'); await page.click('[data-act=addstu]');
  await page.fill('#an', 'Kavya Test'); await page.selectOption('#ac', 'Class 7 A'); await page.fill('#ap', 'Mrs. Test'); await page.fill('#aw', '9811122200');
  await page.click('[data-act=savestu]'); await expect(toast(page)).toContainText('Kavya Test added');
  await nav(page, 'fees'); await page.selectOption('select[data-k=cls]', 'Class 7 A');
  await page.click('[data-act=pay]'); await page.fill('#pa', '2000'); await page.click('[data-act=savepay]');
  await expect(page.locator('.rcpt')).toContainText('Kavya Test');
  const dl = page.waitForEvent('download'); await page.click('[data-act=pdfrcpt]');
  expect((await dl).suggestedFilename()).toMatch(/^Receipt .*Kavya Test\.pdf$/);
});

test('WhatsApp test chat answers a parent about their own child only', async ({ page }) => {
  await nav(page, 'chats');
  const kid = (await page.locator('select[data-ch=contact] option:checked').innerText()).match(/\((\w+)/)[1];
  await page.fill('#pq', 'Is there class on Monday?'); await page.click('.waf button');
  await expect(page.locator('#wab')).toContainText(`${kid} has class on Monday`);
  await page.fill('#pq', 'What did Priya score?'); await page.click('.waf button');
  await expect(page.locator('#wab')).toContainText('For privacy');
});

test('text typed by users is shown as text, never run as code (XSS)', async ({ page }) => {
  await nav(page, 'notices');
  await page.fill('#nt', '<img src=x onerror="window.__xss=1">'); await page.fill('#nx', '<script>window.__xss=2</script>hello');
  await page.click('[data-act=addnotice]'); await expect(toast(page)).toContainText('Notice posted');
  await expect(page.getByText('<img src=x onerror="window.__xss=1">')).toBeVisible();
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('logout returns to the login screen', async ({ page }) => {
  await page.click('[data-act=logout]');
  await expect(page.locator('#lph')).toBeVisible();
  await page.reload(); await expect(page.locator('#lph')).toBeVisible();
});
