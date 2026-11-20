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
