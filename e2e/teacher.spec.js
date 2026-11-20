import { test, expect } from '@playwright/test';
import { loginOwner, loginTeacher, nav, toast } from './helpers.js';

test('teacher speaks marks, confirms, and the owner sees it in the audit log', async ({ page }) => {
  await loginTeacher(page);
  await expect(page.getByText('Your batches: 10th A · Maths, 9th B · Maths')).toBeVisible();
  await page.fill('#vt', '10th A maths weekly test 5 out of 25. Rahul 21, Prya 18. Absent Kiran');
  await page.click('[data-act=vparse]');
  await expect(page.getByRole('heading', { name: /Teacher confirms/ })).toBeVisible();
  await expect(page.locator('select[data-ch=rsid]').nth(1)).toHaveValue(/.+/); // "Prya" matched to Priya
  await page.click('[data-act=rconfirm]'); await expect(toast(page)).toContainText('Saved');
  await page.click('[data-act=logout]');
  await loginOwner(page); await nav(page, 'audit');
  await expect(page.locator('main')).toContainText('Weekly Test 5: 2 students via voice');
});

test('tap attendance saves for today', async ({ page }) => {
  await loginTeacher(page);
  await page.click('[data-act=tab][data-t=tap]');
  await page.locator('.att button').first().click();
  await page.click('[data-act=tapsave]'); await expect(toast(page)).toContainText('Attendance saved');
  await expect(page.getByText('Saved today')).toBeVisible();
});

test('teacher cannot see fees or other owner screens', async ({ page }) => {
  await loginTeacher(page);
  await expect(page.locator('[data-act=nav][data-v=fees]')).toHaveCount(0);
  const r = await page.request.get('/api/state'); const s = await r.json();
  expect(s.fee_dues).toEqual([]); expect(s.parents).toEqual([]);
});
