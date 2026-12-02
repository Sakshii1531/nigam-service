import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { API, PNG, call, lastOtp, uniquePhone, startApplicant, completeApplicant, verifyAll } from '../helpers/partnerApplicant.js';

const PDF = { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%e2e\n') };
const SHOTS = process.env.SPM_SHOTS;
async function adminSession(request) {
  const email = `spm-admin-${randomUUID().slice(0, 8)}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123', name: 'NCC Admin' } });
  await call(request, 'post', '/auth/login', '', { role: 'super_admin', identifier: email, password: 'password123' });
  return call(request, 'post', '/auth/otp/verify', '', { role: 'super_admin', identifier: email, code: await lastOtp(request, email) });
}
async function signIn(page, value, portal) {
  await page.addInitScript(({ value, portal }) => { localStorage.setItem(`ncc_access_token_${portal}`, value.accessToken); localStorage.setItem(`ncc_refresh_token_${portal}`, value.refreshToken); localStorage.setItem(`ncc_user_${portal}`, JSON.stringify(value.user)); }, { value, portal });
}
async function world(request) {
  const admin = await adminSession(request), tag = randomUUID().slice(0, 6);
  const city = await call(request, 'post', '/super-admin/cities', admin.accessToken, { name: `Partner City ${tag}`, state: 'Madhya Pradesh', status: 'Active' });
  const categories = (await call(request, 'get', '/super-admin/catalogue/categories', admin.accessToken)).filter(c => c.isActive).slice(0, 2);
  return { admin, city, categories, tag };
}
const noSideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test('an applicant registers in 5 steps, saving progress, and lands in Pending Applications', async ({ page, request }) => {
  test.setTimeout(150_000);
  const w = await world(request), phone = uniquePhone(), email = `reg-${phone}@e2e.test`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/service-provider/apply');
  await expect(page.getByRole('heading', { name: 'Partner registration' })).toBeVisible();
  await page.getByLabel(/^Full name/).fill('Ravi Kumar');
  await page.getByLabel(/^Father's name/).fill('Mohan Kumar');
  await page.getByLabel(/^Date of birth/).fill('1992-04-10');
  await page.getByLabel(/^Gender/).selectOption('Male');
  await page.getByLabel(/^Mobile number/).fill(phone);
  await page.getByLabel(/^Email address/).fill(email);
  // Submitting before the OTPs are verified is refused.
  await page.getByRole('button', { name: /Save & continue to step 2/ }).click();
  await expect(page.getByText('Verify your mobile number with the OTP')).toBeVisible();
  for (const [channel, value] of [['Mobile', phone], ['Email', email]]) {
    await page.getByRole('button', { name: 'Send OTP' }).first().click();
    await expect(page.getByLabel(`${channel} OTP`)).toBeVisible();
    await page.getByLabel(`${channel} OTP`).fill(await lastOtp(request, value));
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await expect(page.getByLabel(`${channel} OTP`)).toHaveCount(0);
  }
  await expect(page.getByText('Verified', { exact: true })).toHaveCount(2);
  await page.locator('input[type=file][capture="user"]').setInputFiles({ name: 'selfie.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByAltText('Your selfie')).toBeVisible();
  await page.getByLabel(/^Password/).fill('password123');
  await page.getByLabel(/^Confirm password/).fill('password123');
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reg-step1.png`, fullPage: true });
  await page.getByRole('button', { name: /Save & continue to step 2/ }).click();

  await expect(page).toHaveURL(/\/service-provider\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Complete your application' })).toBeVisible();
  await expect(page.getByText('Step 2 of 5 · Address & location')).toBeVisible();
  await page.getByLabel(/^House \/ flat number/).fill('12');
  await page.getByLabel(/^Street \/ locality/).fill('MG Road');
  await page.getByLabel(/^District/).fill('Indore');
  await page.getByLabel(/^City/, { exact: false }).first().fill('Indore');
  await page.getByLabel(/^State/).fill('Madhya Pradesh');
  await page.getByLabel(/^PIN code/).fill('452001');
  await page.getByLabel(/^Operating city/).selectOption({ label: `${w.city.name}, Madhya Pradesh` });
  await page.getByLabel(/^Address proof type/).selectOption('Electricity bill');
  await page.getByLabel('Upload Address proof front').setInputFiles(PDF);
  await expect(page.getByText('Front · uploaded')).toBeVisible();
  // Stop here and come back later: the step is remembered.
  await page.getByRole('button', { name: /Save & continue later/ }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await page.reload();
  // Step 2 was saved, so the applicant comes back at step 3 and can go back to check it.
  await expect(page.getByText('Step 3 of 5 · Identity & documents')).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByLabel(/^PIN code/)).toHaveValue('452001');
  await page.getByRole('button', { name: /Save & next/ }).click();

  await expect(page.getByText('Step 3 of 5 · Identity & documents')).toBeVisible();
  await page.getByLabel(/^Last 4 digits of your Aadhaar/).fill('4321');
  await page.getByText('I consent to NCC verifying my Aadhaar').click();
  await page.getByLabel('Upload Aadhaar front').setInputFiles(PDF);
  await page.getByLabel('Upload Aadhaar back').setInputFiles(PDF);
  await page.getByLabel(/^PAN number/).fill('ABCDE1234F');
  await page.getByLabel('Upload PAN card front').setInputFiles(PDF);
  await page.getByLabel(/^Licence number/).fill(`MP09${phone}`);
  await page.getByLabel(/^Vehicle class/).selectOption({ index: 1 });
  await page.getByLabel(/^Valid till/).fill('2035-01-01');
  await page.getByLabel('Upload Driving licence front').setInputFiles(PDF);
  await page.getByLabel('Upload Driving licence back').setInputFiles(PDF);
  await expect(page.locator('text=Back · uploaded')).toHaveCount(2);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reg-step3.png`, fullPage: true });
  await page.getByRole('button', { name: /Save & next/ }).click();

  await expect(page.getByText('Step 4 of 5 · Professional & bank')).toBeVisible();
  await page.getByLabel(/^Total work experience/).fill('6');
  await page.getByLabel(/^Technical qualification/).selectOption('ITI');
  for (const c of w.categories) await page.getByLabel(c.name, { exact: true }).check();
  await page.getByRole('button', { name: 'Hindi', exact: true }).click();
  await page.getByLabel(/^Account holder name/).fill('Ravi Kumar');
  await page.getByLabel(/^Bank name/).fill('State Bank of India');
  await page.getByLabel(/^IFSC code/).fill('SBIN0001234');
  await page.getByLabel(/^Account number/).fill('123456789012');
  await page.getByLabel(/^Confirm account number/).fill('123456789012');
  await page.getByLabel('Upload Bank proof front').setInputFiles(PDF);
  await page.getByLabel(/^Emergency contact name/).fill('Sita Devi');
  await page.getByLabel(/^Relation/).fill('Mother');
  await page.getByLabel(/^Mobile number/).first().fill('9000000001');
  await page.getByLabel('Reference 1 name').fill('Anil Verma');
  await page.getByLabel('Mobile number').nth(1).fill('9000000002');
  await expect(page.getByText('Front · uploaded')).toHaveCount(1);
  await page.getByRole('button', { name: /Save & next/ }).click();

  await expect(page.getByText('Step 5 of 5 · Final submission')).toBeVisible();
  await expect(page.getByText('All details and documents are in.')).toBeVisible();
  for (const consent of ['Partner Agreement', 'Terms & Conditions', 'Privacy & data consent', 'Applicant declaration']) await page.getByText(consent, { exact: true }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reg-step5.png`, fullPage: true });
  await page.getByRole('button', { name: 'Submit for verification' }).click();
  await expect(page.getByRole('heading', { name: 'My application' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'NCC is verifying your application' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go Online', exact: true })).toHaveCount(0);
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/reg-submitted.png`, fullPage: true });

  const rows = await call(request, 'get', `/super-admin/service-partners?status=pending&search=${phone}`, w.admin.accessToken);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ partnerStatus: 'Pending', stage: 'Pending verification', partnerId: null, asm: null });
});

test('an officer verifies each document, approval waits for every check, and the export matches the filters', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const w = await world(request);
  const session = await startApplicant(request, { name: 'Suresh Patel' });
  const data = await completeApplicant(request, session, { city: w.city, categories: w.categories });
  const id = data.provider.id;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await signIn(page, w.admin, 'super_admin');

  // The three old pages lead into the one module.
  await page.goto('/super-admin/pending-service-providers');
  await expect(page).toHaveURL(/\/super-admin\/service-partners\?tab=pending$/);
  await expect(page.getByRole('heading', { name: 'Pending Applications', level: 2 })).toBeVisible();
  await page.getByLabel('Search partners').fill(session.phone);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const row = page.locator('tbody tr').filter({ hasText: 'Suresh Patel' });
  await expect(row).toContainText('Super Admin queue');
  await expect(row).toContainText('Pending verification');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-list.png` });
  await row.getByRole('link', { name: 'Suresh Patel' }).click();

  await expect(page).toHaveURL(new RegExp(`/super-admin/service-partners/${id}$`));
  await expect(page.getByRole('heading', { name: 'Suresh Patel' })).toBeVisible();
  await expect(page.getByText(/^\d+ of 11 done$/)).toBeVisible();
  // Approval is not offered while checks are open.
  await expect(page.getByRole('radio', { name: /Approve application/ })).toBeDisabled();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-profile-overview.png`, fullPage: true });

  await page.getByRole('tab', { name: '03 Identity & KYC' }).click();
  const aadhaar = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Aadhaar', exact: true }) });
  await aadhaar.getByRole('button', { name: 'View aadhaar front' }).click();
  await expect(aadhaar.locator('iframe[title="Document preview"]')).toHaveAttribute('src', /^blob:/);
  await aadhaar.getByLabel('Name on the document').fill('Suresh Patel');
  await aadhaar.getByLabel('Document authenticity').selectOption('Genuine');
  // A photo of the card is never enough: no official method chosen, so it is refused.
  await aadhaar.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(aadhaar.getByRole('alert')).toContainText('A photo of the card is not enough');
  await aadhaar.getByLabel('How it was verified').selectOption('UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)');
  await aadhaar.getByLabel('Date of birth on the document').fill('1992-04-10');
  await aadhaar.getByRole('button', { name: 'Verify', exact: true }).click();
  await expect(aadhaar.getByText(/^Verified by /)).toBeVisible();
  await expect(aadhaar.getByText('Name: Match')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-aadhaar-verified.png`, fullPage: true });

  // Ask for a clearer PAN copy: the applicant sees the message, not the internal remark.
  const pan = page.locator('section').filter({ has: page.getByRole('heading', { name: 'PAN card', exact: true }) });
  await pan.getByLabel('Internal remarks (not shown to the applicant)').fill('Edges cut off');
  await pan.getByLabel('Message to the applicant (for re-upload or rejection)').fill('Upload a full photo of your PAN card.');
  await pan.getByRole('button', { name: 'Request re-upload' }).click();
  await expect(pan.getByText('Re-upload Required').first()).toBeVisible();
  const own = await call(request, 'get', '/service-provider/application', session.accessToken);
  expect(own.application.documents.pan).toMatchObject({ status: 'Re-upload Required', partnerMessage: 'Upload a full photo of your PAN card.' });
  expect(JSON.stringify(own)).not.toContain('Edges cut off');

  // The rest of the checks through the API, then the PAN copy is replaced.
  const upload = await request.post(`${API}/service-provider/application/documents/pan`, { headers: { Authorization: `Bearer ${session.accessToken}` }, multipart: { front: PDF } });
  expect(upload.status()).toBe(409); // locked while under review until NCC asks for a correction
  await call(request, 'post', `/super-admin/service-partners/${id}/decision`, w.admin.accessToken, { action: 'request_correction', reason: 'Please upload a full PAN photo' });
  await request.post(`${API}/service-provider/application/documents/pan`, { headers: { Authorization: `Bearer ${session.accessToken}` }, multipart: { front: PDF } });
  await call(request, 'post', '/service-provider/application/submit', session.accessToken);
  await verifyAll(request, w.admin.accessToken, id, { approve: [w.categories[0].id] });

  await page.reload();
  await expect(page.getByText('11 of 11 done')).toBeVisible();
  await page.getByRole('radio', { name: /Approve application/ }).check();
  await page.getByLabel('Approval note (sent to the partner)').fill('Welcome to NCC');
  await page.getByRole('button', { name: /Confirm: Approve application/ }).click();
  await expect(page.getByText(/^Approved on/)).toBeVisible();
  await expect(page.getByText(/Partner ID PROV-/).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-approved.png`, fullPage: true });

  await page.getByRole('tab', { name: 'Kit & activation' }).click();
  await expect(page.getByText('Paid Kit Receipt Required')).toBeVisible();

  // Export: only this city, CSV, no Aadhaar digits or account number.
  await page.goto(`/super-admin/service-partners?tab=active&city=${encodeURIComponent(w.city.name)}`);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  const csv = await readFile(await download.path(), 'utf8');
  const lines = csv.replace(/^﻿/, '').trim().split('\r\n');
  expect(lines).toHaveLength(2);
  expect(lines[0].split(',')).toHaveLength(21);
  expect(lines[1]).toContain('Suresh Patel');
  expect(lines[1]).toContain('Active');
  expect(csv).not.toMatch(/4321|123456789012/);
  await expect(page.getByRole('status')).toContainText('Exported 1 record as CSV');
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export Excel' }).click()]);
  expect(xlsx.suggestedFilename()).toMatch(/^ncc-service-partners-active-\d{4}-\d{2}-\d{2}\.xlsx$/);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-export.png` });
  expect(errors).toEqual([]);
  await context.close();
});

test('the list and profile fit a phone screen and logging out from a profile does not crash', async ({ page, request }) => {
  const w = await world(request);
  const session = await startApplicant(request, { name: 'Mobile Applicant' });
  const data = await completeApplicant(request, session, { city: w.city, categories: w.categories });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, w.admin, 'super_admin');
  await page.goto('/super-admin/service-partners');
  await expect(page.getByRole('heading', { name: 'All Service Partners', level: 2 })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.goto(`/super-admin/service-partners/${data.provider.id}`);
  await expect(page.getByRole('heading', { name: 'Mobile Applicant' })).toBeVisible();
  expect(await noSideScroll(page)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  // Starting on a phone closed the sidebar (and it remembers that); open it to reach the account menu.
  await page.evaluate(() => localStorage.setItem('admin_sidebar_open', 'true'));
  await page.reload();
  await page.getByText(w.admin.user.email, { exact: true }).click();
  await page.getByRole('button', { name: 'Logout', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, Log Out', exact: true }).click();
  await expect(page).toHaveURL(/\/super-admin\/login$/);
  await expect(page.getByText('Application Error', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
