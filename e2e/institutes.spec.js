import { test, expect } from '@playwright/test';
import { nav, toast } from './helpers.js';

test('a computer institute signs up and runs a course end to end', async ({ page }) => {
  await page.goto('/app'); await page.click('[data-act=lvmode][data-m=signup]');
  await page.selectOption('#sgk', 'computer');
  await page.fill('#sgc', 'Byte Computers'); await page.fill('#sgy', 'Hubballi'); await page.fill('#sgn', 'Irfan');
  await page.fill('#sgp', '9123422222'); await page.fill('#sgw', 'byte-comp-1');
  await page.click('[data-act=lvsignup]'); await expect(page.locator('#toastx')).toContainText('accept the Terms');
  await page.check('#sgagree'); await page.waitForTimeout(2600); await page.click('[data-act=lvsignup]');
  await expect(page.locator('main h1').first()).toContainText('Trainers');
  await page.fill('#ncn', 'Tally Prime with GST'); await page.click('[data-act=lvcladd]'); await expect(toast(page)).toContainText('Added');
  await page.fill('#bs', 'Weekend batch'); await page.fill('#bti', '8:00 – 9:30 AM'); await page.check('.bday[value="0"]');
  await page.click('[data-act=addbatch]'); await expect(page.locator('.tt h4', { hasText: 'Sun' })).toBeVisible();
  await nav(page, 'settings'); await page.fill('input[data-ch=planamt]', '9000'); await page.press('input[data-ch=planamt]', 'Tab');
  await expect(toast(page)).toContainText('Fee plan saved');
  await page.selectOption('select[data-ch=plancyc]', 'installments'); await expect(toast(page)).toContainText('Fee type saved');
  await nav(page, 'students'); await page.click('[data-act=addstu]');
  await expect(page.locator('#aself')).toBeChecked(); await expect(page.locator('#ap')).toBeHidden();
  await page.fill('#an', 'Ramya K'); await page.fill('#aw', '9811100000'); await page.click('[data-act=savestu]');
  await nav(page, 'fees'); await expect(page.locator('main')).toContainText('Instalment 1 of 3');
  await nav(page, 'students'); await page.locator('[data-act=open]').first().click();
  await page.click('[data-act=lvdone]'); await expect(toast(page)).toContainText('completed');
  const dl = page.waitForEvent('download'); await page.click('[data-act=pdfcert]');
  expect((await dl).suggestedFilename()).toBe('Certificate Ramya K.pdf');
});

test('the public demo still works without an account', async ({ page }) => {
  await page.goto('/#demo');
  await page.click('[data-act=login][data-r=owner]');
  await expect(page.locator('.centre b')).toHaveText('Sunrise Tutorials');
  await page.click('[data-act=nav][data-v=ai]'); await page.locator('[data-act=oask][data-q]').first().click();
  await expect(page.locator('#ochat')).toContainText('paid');
});
