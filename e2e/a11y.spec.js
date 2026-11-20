// Accessibility (WCAG 2.1 A/AA) checks with axe-core on the main screens.
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loginOwner, loginTeacher, nav } from './helpers.js';

const scan = async page => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => `${v.id} (${v.impact}): ${v.nodes.length} × ${v.nodes[0].target.join(' ')}`);
};

test('landing page', async ({ page }) => { await page.goto('/'); expect(await scan(page)).toEqual([]); });
test('login and sign-up', async ({ page }) => {
  await page.goto('/app'); expect(await scan(page)).toEqual([]);
  await page.click('[data-act=lvmode][data-m=signup]'); expect(await scan(page)).toEqual([]);
});
test('every owner screen and the student drawer', async ({ page }) => {
  await loginOwner(page);
  for (const v of ['dashboard', 'students', 'marks', 'attendance', 'fees', 'enquiries', 'notices', 'chats', 'team', 'settings', 'ai', 'knowledge', 'audit']) { await nav(page, v); expect(await scan(page), v).toEqual([]); }
  await nav(page, 'students'); await page.locator('[data-act=open]').first().click(); expect(await scan(page), 'student drawer').toEqual([]);
});
test('teacher screens', async ({ page }) => {
  await loginTeacher(page);
  for (const t of ['voice', 'photo', 'tap', 'mine']) { await page.click(`[data-act=tab][data-t=${t}]`); expect(await scan(page), t).toEqual([]); }
});

test('keyboard: the login form works without a mouse', async ({ page }) => {
  await page.goto('/app'); await page.focus('#lph');
  await page.keyboard.type('98765 43210'); await page.keyboard.press('Tab'); await page.keyboard.type('ramshala-demo'); await page.keyboard.press('Enter');
  await expect(page.locator('.shell')).toBeVisible();
});
