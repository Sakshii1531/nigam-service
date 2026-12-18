import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API, call, lastOtp, startApplicant, completeApplicant, verifyAll } from '../helpers/partnerApplicant.js';

const PDF = { name: 'police.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%police\n') };
const SHOTS = process.env.SPM_SHOTS;
const SHOT_CSS = '[aria-label="Notifications"] { display: none !important; }';
async function adminSession(request) {
  const email = `police-admin-${randomUUID().slice(0, 8)}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123', name: 'NCC Admin' } });
  await call(request, 'post', '/auth/login', '', { role: 'super_admin', identifier: email, password: 'password123' });
  return call(request, 'post', '/auth/otp/verify', '', { role: 'super_admin', identifier: email, code: await lastOtp(request, email) });
}
async function signIn(page, value, portal) {
  await page.addInitScript(({ value, portal }) => { localStorage.setItem(`ncc_access_token_${portal}`, value.accessToken); localStorage.setItem(`ncc_refresh_token_${portal}`, value.refreshToken); localStorage.setItem(`ncc_user_${portal}`, JSON.stringify(value.user)); }, { value, portal });
}
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true, style: SHOT_CSS });

test('a partner who joined over 2 months ago is listed, reminded, uploads, is sent back once, and is accepted', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const admin = await adminSession(request), tag = randomUUID().slice(0, 6), name = `Police Partner ${tag.replace(/\d/g, 'x')}`;
  const city = await call(request, 'post', '/super-admin/cities', admin.accessToken, { name: `Police City ${tag}`, state: 'Madhya Pradesh', status: 'Active' });
  const categories = (await call(request, 'get', '/super-admin/catalogue/categories', admin.accessToken)).filter(c => c.isActive).slice(0, 1);
  const applicant = await startApplicant(request, { city, categories, name });
  const id = (await completeApplicant(request, applicant, { city, categories })).provider.id;
  await verifyAll(request, admin.accessToken, id);
  await request.post(`${API}/_dev/deliver-partner-kit/${id}`);
  await call(request, 'post', `/super-admin/service-partners/${id}/decision`, admin.accessToken, { action: 'approve', reason: 'Welcome' });
  const session = await call(request, 'post', '/auth/login', '', { role: 'service_provider', identifier: applicant.phone, password: 'password123' });

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const desk = await (await browser.newContext({ viewport: { width: 1366, height: 900 } })).newPage();
  const errors = []; for (const p of [phone, desk]) p.on('pageerror', e => errors.push(e.message));
  await signIn(phone, session, 'service_provider'); await signIn(desk, admin, 'super_admin');

  // Just joined: nothing to do yet, so no reminder on the dashboard.
  await phone.goto('/service-provider/verification');
  const card = phone.getByRole('region', { name: 'Police verification' });
  await expect(card.getByText('Not due yet')).toBeVisible();
  await phone.goto('/service-provider/dashboard');
  await expect(phone.getByText('New offers')).toBeVisible();
  await expect(phone.getByText('Police verification overdue')).toHaveCount(0);

  // 70 days later NCC sees them under Overdue and reminds them.
  await request.post(`${API}/_dev/partner-joined/${id}/70`);
  await desk.goto(`/super-admin/service-partners?tab=police&search=${encodeURIComponent(name)}`);
  const row = desk.getByRole('row', { name: new RegExp(name) });
  await expect(row.getByText('Overdue')).toBeVisible();
  await expect(row.getByText('10 days late')).toBeVisible();
  await expect(row.getByText('Never')).toBeVisible();
  await row.getByRole('checkbox').check();
  await desk.getByRole('button', { name: 'Send reminder (1)' }).click();
  await expect(desk.getByRole('status')).toContainText('Police verification reminder sent to 1 partner.');
  await expect(row.getByText(/1 reminder, last/)).toBeVisible();
  await shot(desk, 'police-admin-list');

  // The partner is told on the dashboard and uploads from there.
  await phone.reload();
  await phone.getByRole('button', { name: /Keep Offline/ }).click();
  await shot(phone, 'police-partner-home');
  await phone.getByRole('link', { name: /Police verification overdue/ }).click();
  await expect(phone).toHaveURL(/\/service-provider\/verification$/);
  await expect(card.getByText('Overdue')).toBeVisible();
  expect(await noSideScroll(phone)).toBe(true);
  await shot(phone, 'police-partner-overdue');
  await card.getByLabel('Upload your police verification document').setInputFiles(PDF);
  await expect(card.getByRole('status')).toHaveText('Uploaded. You will be told once NCC has checked it.');
  await expect(card.getByLabel('Upload your police verification document')).toHaveCount(0);

  // NCC opens it from the list and asks for a new copy.
  await desk.getByRole('button', { name: /^Waiting for check/ }).click();
  await row.getByText(name).click();
  await expect(desk.getByRole('tab', { name: 'Police verification' })).toHaveAttribute('aria-selected', 'true');
  await desk.getByRole('button', { name: 'View document', exact: true }).click();
  await expect(desk.locator('iframe[title^="Police verification uploaded on"]')).toHaveAttribute('src', /^blob:/);
  await shot(desk, 'police-admin-check');
  await desk.getByRole('button', { name: 'Ask for a new copy' }).click();
  await desk.getByLabel('What is wrong? (sent to the partner)').fill('The photo is blurred');
  await desk.getByRole('button', { name: 'Send to partner' }).click();
  await expect(desk.getByRole('status')).toHaveText('The partner has been asked for a new copy.');
  await expect(desk.getByRole('button', { name: 'Suspend partner' })).toBeVisible();

  await phone.reload();
  await expect(card.getByText('NCC says: The photo is blurred')).toBeVisible();
  await card.getByRole('button', { name: /^View document uploaded on/ }).click();
  await expect(card.locator('iframe')).toHaveAttribute('src', /^blob:/);
  expect(await noSideScroll(phone)).toBe(true);
  await card.getByLabel('Upload your police verification document').setInputFiles(PDF);
  await expect(card.getByText('Waiting for check', { exact: true })).toBeVisible();

  await desk.reload();
  await desk.getByRole('button', { name: 'Accept', exact: true }).click();
  await expect(desk.getByRole('status')).toContainText('Accepted.');
  await expect(desk.getByText('Up to date')).toBeVisible();
  await shot(desk, 'police-admin-accepted');
  await phone.reload();
  await expect(card.getByText(/^Accepted. The next one is due by/)).toBeVisible();
  await shot(phone, 'police-partner-ok');
  expect(errors).toEqual([]);
});
