import { expect } from '@playwright/test';

export async function login(page, phone, password) {
  await page.goto('/app');
  await page.fill('#lph', phone); await page.fill('#lpw', password);
  await page.click('[data-act=lvlogin]');
  await expect(page.locator('.shell')).toBeVisible();
}
export const loginOwner = page => login(page, '98765 43210', 'ramshala-demo');
export const loginTeacher = page => login(page, '98450 10001', 'teacher-demo');
export const nav = (page, view) => page.click(`[data-act=nav][data-v=${view}]`);
/** The short message shown after an action. */
export const toast = page => page.locator('#toastx');
