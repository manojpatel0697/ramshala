import { test, expect } from '@playwright/test';
import { loginTeacher } from './helpers.js';

test('teacher screens fit a phone without sideways scrolling', async ({ page }) => {
  await loginTeacher(page);
  for (const tab of ['voice', 'photo', 'tap', 'mine']) {
    await page.click(`[data-act=tab][data-t=${tab}]`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `tab ${tab}`).toBeLessThanOrEqual(1);
  }
});

test('login and landing fit a phone', async ({ page }) => {
  for (const url of ['/', '/app']) {
    await page.goto(url);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  }
});

test('owner screens fit a phone', async ({ page }) => {
  await page.goto('/app'); await page.fill('#lph', '98765 43210'); await page.fill('#lpw', 'ramshala-demo'); await page.click('[data-act=lvlogin]');
  await expect(page.locator('.shell')).toBeVisible();
  for (const v of ['dashboard', 'students', 'marks', 'attendance', 'fees', 'enquiries', 'notices', 'chats', 'team', 'settings', 'ai', 'knowledge', 'audit']) {
    await page.click(`[data-act=nav][data-v=${v}]`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), v).toBeLessThanOrEqual(1);
  }
});

test('landing page mobile menu opens, links work, closes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#lwlinks')).toBeHidden();
  await page.click('[data-act=lwmenu]'); await expect(page.locator('#lwlinks')).toBeVisible();
  await expect(page.locator('[data-act=lwmenu]')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#lwlinks').getByText('Pricing').click();
  await expect(page.locator('#lwlinks')).toBeHidden();
  await expect(page.locator('#pricing')).toBeInViewport();
});
