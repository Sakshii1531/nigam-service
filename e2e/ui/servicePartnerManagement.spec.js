import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { API, PNG, call, lastOtp, uniquePhone, startApplicant, completeApplicant, verifyAll } from '../helpers/partnerApplicant.js';

const PDF = { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%e2e\n') };
const SHOTS = process.env.SPM_SHOTS;
// Guide screenshots: show the sticky action bar in place and hide passing toasts.
const SHOT_CSS = '.sticky { position: static !important; } [aria-label="Notifications"] { display: none !important; }';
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

test('a partner joins with mobile and OTP, completes the five E-KYC screens, and signs in again by OTP', async ({ page, request }) => {
  test.setTimeout(180_000);
  const w = await world(request), phone = uniquePhone();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });

  // 1–2. Mobile number, then OTP. No form and no password.
  await page.goto('/service-provider/apply');
  await expect(page.getByRole('heading', { name: /NCC Service Partner/ })).toBeVisible();
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter your 10-digit mobile number');
  await page.getByLabel('Mobile number').fill(phone);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-1-mobile.png`, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('heading', { name: 'Enter OTP' })).toBeVisible();
  await expect(page.getByText(/Resend OTP in 00:\d\d/)).toBeVisible();
  await page.getByLabel('OTP digit 1').fill('000000');
  await page.getByRole('button', { name: 'Verify & Continue' }).click();
  await expect(page.getByRole('alert')).toHaveText('Incorrect code');
  await page.getByLabel('OTP digit 1').fill(await lastOtp(request, phone));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-2-otp.png`, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Verify & Continue' }).click();

  // 3. Basic profile: straight into E-KYC. Father's name and email are optional.
  await expect(page).toHaveURL(/\/service-provider\/ekyc$/);
  await expect(page.getByText('1 of 5')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Basic Information' })).toBeVisible();
  await expect(page.getByLabel(/^Full Name/)).toHaveValue('');
  await expect(page.getByText(`Mobile ${phone} verified`)).toBeVisible();
  await page.getByLabel(/^Full Name/).fill('Ravi Kumar');
  await page.getByLabel(/^Date of Birth/).fill('1992-04-10');
  await page.getByLabel(/^Gender/).selectOption('Male');
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-3-basic.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Save & Continue' }).click();

  // 4. Address & location. House number is optional.
  await expect(page.getByText('2 of 5')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Detect My Location' })).toBeVisible();
  await page.getByLabel(/^Village \/ City/).first().fill('Indore');
  await page.getByLabel(/^District/).first().fill('Indore');
  await page.getByLabel(/^PIN Code/).first().fill('452001');
  await page.getByLabel(/^State/).first().selectOption('Madhya Pradesh');
  await expect(page.getByLabel('My permanent address is same as current address')).toBeChecked();
  await page.getByLabel(/^Working city/).selectOption({ label: `${w.city.name}, Madhya Pradesh` });
  await page.getByLabel(/^Proof type/).selectOption('Electricity bill');
  await page.getByLabel('Upload Address proof front').setInputFiles(PDF);
  await expect(page.getByText('Uploaded', { exact: true })).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-4-address.png`, fullPage: true, style: SHOT_CSS });
  // Stop and come back later: E-KYC reopens on the next screen.
  await page.getByRole('button', { name: 'Save & finish later' }).click();
  await expect(page.getByText(/^Saved. You can sign in any time/)).toBeVisible();
  await page.reload();
  await expect(page.getByText('3 of 5')).toBeVisible();

  // 5. Identity documents: upload tiles, licence yes/no, live selfie.
  await expect(page.getByRole('heading', { name: 'Identity Verification' })).toBeVisible();
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('Tick the Aadhaar verification consent');
  await page.getByLabel('Upload Aadhaar front').setInputFiles(PDF);
  await page.getByLabel('Upload Aadhaar back').setInputFiles(PDF);
  await page.getByLabel(/^Last 4 digits of Aadhaar/).fill('4321');
  await page.getByText('I consent to NCC verifying my Aadhaar').click();
  await page.getByLabel('Upload PAN card front').setInputFiles(PDF);
  await page.getByLabel(/^PAN number/).fill(`ABCDE${phone.slice(-4)}F`);
  await page.getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByLabel('Upload Driving licence front').setInputFiles(PDF);
  await page.getByLabel('Upload Driving licence back').setInputFiles(PDF);
  await page.getByLabel(/^Licence number/).fill(`MP09${phone}`);
  await page.getByLabel(/^Vehicle class/).selectOption({ index: 1 });
  await page.getByLabel(/^Valid till/).fill('2035-01-01');
  await page.locator('input[type=file][capture="user"]').first().setInputFiles({ name: 'selfie.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Selfie uploaded')).toBeVisible();
  await expect(page.getByText('Uploaded', { exact: true })).toHaveCount(5);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-5-identity.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Save & Continue' }).click();

  // 6. Professional & bank details.
  await expect(page.getByText('4 of 5')).toBeVisible();
  await page.getByLabel(/^Work Experience/).selectOption('6–10 years');
  await page.getByLabel(/^Educational Qualification/).selectOption('ITI');
  const more = page.getByRole('button', { name: /^Show all \d+ services$/ });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-6a-categories.png`, fullPage: true, style: SHOT_CSS });
  if (await more.count()) await more.click();
  for (const c of w.categories) await page.getByRole('button', { name: c.name, exact: true }).click();
  await page.getByRole('button', { name: 'Hindi', exact: true }).click();
  await page.getByLabel(/^Account Holder Name/).fill('Ravi Kumar');
  await page.getByLabel(/^Bank name/).fill('State Bank of India');
  await page.getByLabel(/^IFSC/).fill('SBIN0001234');
  await page.getByLabel(/^Account number/).fill('123456789012');
  await page.getByLabel(/^Confirm account number/).fill('123456789012');
  await page.getByLabel('Upload Bank proof front').setInputFiles(PDF);
  await expect(page.getByText('Uploaded', { exact: true })).toHaveCount(1);
  await page.getByLabel(/^Contact name/).fill('Sita Devi');
  await page.getByLabel(/^Relation/).fill('Mother');
  await page.getByLabel(/^Contact mobile/).fill('9000000001');
  await page.getByLabel('Name', { exact: true }).fill('Anil Verma');
  await page.getByLabel('Mobile', { exact: true }).fill('9000000002');
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-6-professional.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Save & Continue' }).click();

  // 7. Review & submit: every section complete, four consents, then Submit E-KYC.
  await expect(page.getByText('5 of 5')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Review Your Details' })).toBeVisible();
  await expect(page.getByText(/\d+ missing/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Edit' })).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Submit E-KYC' })).toBeDisabled();
  for (const consent of ['Partner Agreement', 'Terms & Conditions', 'Privacy & Data Consent', 'Applicant Declaration']) await page.getByLabel(consent, { exact: true }).check();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-7-review.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('button', { name: 'Submit E-KYC' }).click();

  // 8. Confirmation and what happens next.
  await expect(page.getByRole('heading', { name: /Submitted Successfully/ })).toBeVisible();
  await expect(page.getByText('Your application is now under NCC verification.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What happens next?' })).toBeVisible();
  for (const next of ['E-KYC check', 'Partner kit', 'Verification', 'Final approval & activation']) await expect(page.getByText(next, { exact: true })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/join-8-success.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('link', { name: 'Go to Dashboard' }).click();
  await expect(page).toHaveURL(/\/service-provider\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Hi, Ravi' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'NCC is verifying your E-KYC' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go Online', exact: true })).toHaveCount(0);
  await page.goto('/service-provider/earnings');
  await expect(page).toHaveURL(/\/service-provider\/onboarding$/);

  const rows = await call(request, 'get', `/super-admin/service-partners?status=pending&search=${phone}`, w.admin.accessToken);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ name: 'Ravi Kumar', partnerStatus: 'Pending', stage: 'Pending verification', partnerId: null, asm: null, ekycStatus: 'Submitted' });

  // Signing in later: the same mobile number and OTP, no password.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.goto('/service-provider/login');
  await expect(page.getByRole('heading', { name: 'Welcome back, Partner' })).toBeVisible();
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('heading', { name: 'Enter OTP' })).toBeVisible();
  await page.getByLabel('OTP digit 1').fill(await lastOtp(request, phone));
  await page.getByRole('button', { name: 'Verify & Continue' }).click();
  await expect(page).toHaveURL(/\/service-provider\/onboarding$/);
  await expect(page.getByRole('heading', { name: 'Hi, Ravi' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a partner outside NCC cities sees "coming soon", asks to be told, and Super Admin sees the request', async ({ browser, page, request }) => {
  test.setTimeout(120_000);
  const w = await world(request), phone = uniquePhone(), town = `Navgaon ${w.tag.replace(/[0-9]/g, d => 'abcdefghij'[d])}`;
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/service-provider/apply');
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.getByRole('heading', { name: 'Enter OTP' })).toBeVisible();
  await page.getByLabel('OTP digit 1').fill(await lastOtp(request, phone));
  await page.getByRole('button', { name: 'Verify & Continue' }).click();
  await expect(page.getByText('1 of 5')).toBeVisible();
  await page.getByLabel(/^Full Name/).fill('Kamal Singh');
  await page.getByLabel(/^Date of Birth/).fill('1993-05-05');
  await page.getByLabel(/^Gender/).selectOption('Male');
  await page.getByRole('button', { name: 'Save & Continue' }).click();

  // Screen 2: an address NCC does not serve.
  await expect(page.getByText('2 of 5')).toBeVisible();
  await page.getByLabel(/^Village \/ City/).first().fill(town);
  await page.getByLabel(/^District/).first().fill('Satna');
  await page.getByLabel(/^PIN Code/).first().fill('485001');
  await page.getByLabel(/^State/).first().selectOption('Madhya Pradesh');
  await expect(page.getByRole('heading', { name: `NCC is coming soon to ${town}!` })).toBeVisible();
  // Continuing without a city NCC serves is explained, not a dead end.
  await page.getByLabel(/^Working city/).selectOption('My city is not in this list');
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('NCC does not work in your city yet');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/coming-soon-1.png`, fullPage: true, style: SHOT_CSS });
  await page.getByRole('button', { name: `Notify me when NCC starts in ${town}` }).click();
  await expect(page.getByRole('heading', { name: `You are on the list for ${town}` })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/coming-soon-2.png`, fullPage: true, style: SHOT_CSS });
  await page.goto('/service-provider/onboarding');
  await expect(page.getByRole('heading', { name: `NCC is coming soon to ${town}` })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/coming-soon-3-dashboard.png`, fullPage: true, style: SHOT_CSS });

  // Super Admin: told in notifications, and the Cities page lists the request.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } }), admin = await ctx.newPage();
  admin.on('pageerror', e => errors.push(e.message));
  await signIn(admin, w.admin, 'super_admin');
  await admin.goto('/super-admin/cities');
  const panel = admin.locator('section').filter({ has: admin.getByRole('heading', { name: 'Requests from other cities' }) });
  const row = panel.getByRole('row').filter({ hasText: town });
  await expect(row).toContainText('Madhya Pradesh');
  await row.getByRole('button', { name: 'People' }).click();
  await expect(panel.getByText('Kamal Singh')).toBeVisible();
  await expect(panel.getByText(phone)).toBeVisible();
  if (SHOTS) await admin.screenshot({ path: `${SHOTS}/coming-soon-4-admin.png`, fullPage: true });
  const notes = await call(request, 'get', '/notifications', w.admin.accessToken);
  expect(JSON.stringify(notes)).toContain(`wants NCC in ${town}`);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('an onboarding executive follows up and fills in E-KYC for a partner', async ({ browser, request }) => {
  test.setTimeout(120_000);
  const w = await world(request);
  const email = `exec-${randomUUID().slice(0, 6)}@e2e.test`;
  await call(request, 'post', '/super-admin/onboarding-executives', w.admin.accessToken, { name: 'Priya Onboarding', email, password: 'password123' });
  const partner = await startApplicant(request, { name: 'Gopal Das', city: w.city, categories: w.categories });
  const id = (await call(request, 'get', '/service-provider/application', partner.accessToken)).provider.id;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } }), page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // First sign-in: password, OTP, then a new password.
  await page.goto('/super-admin/login');
  await page.getByPlaceholder('admin@system.com').fill(email);
  await page.locator('input[type="password"]').fill('password123');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/verify-otp/);
  await page.locator('input[inputmode="numeric"]').first().fill(await lastOtp(request, email));
  const verify = page.getByRole('button', { name: /verify/i }).first();
  if (await verify.isVisible().catch(() => false)) await verify.click().catch(() => {});
  await page.waitForURL(/change-password/);
  await page.getByPlaceholder('The password super-admin gave you').fill('password123');
  await page.getByPlaceholder('At least 6 characters').fill('Executive@2026');
  await page.getByPlaceholder('Re-enter the new password').fill('Executive@2026');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/login/);
  await page.getByPlaceholder('admin@system.com').fill(email);
  await page.locator('input[type="password"]').fill('Executive@2026');
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(/verify-otp/);
  await page.locator('input[inputmode="numeric"]').first().fill(await lastOtp(request, email));
  if (await verify.isVisible().catch(() => false)) await verify.click().catch(() => {});
  await page.waitForURL(/service-partners\?tab=incomplete&assignee=me/);
  await expect(page.getByRole('heading', { name: 'E-KYC Pending', level: 2 })).toBeVisible();
  // Executives see only the onboarding menu and cannot open other modules.
  await expect(page.getByRole('link', { name: 'My Partners' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export Excel' })).toHaveCount(0);
  await page.goto('/super-admin/dashboard');
  await expect(page).toHaveURL(/service-partners\?tab=incomplete&assignee=me/);

  await page.goto(`/super-admin/service-partners/${id}`);
  await expect(page.getByRole('heading', { name: 'Gopal Das' })).toBeVisible();
  const card = page.locator('section').filter({ has: page.getByRole('heading', { name: 'E-KYC and follow-up' }) });
  await card.getByLabel('Onboarding executive helping this partner').selectOption({ label: 'Priya Onboarding · Onboarding Executive' });
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card.getByText('Helper: Priya Onboarding')).toBeVisible();
  await card.getByLabel('What happened').selectOption('Call back later');
  await card.getByLabel('Note').fill('At a job site, call after 6 pm');
  await card.getByRole('button', { name: 'Save follow-up' }).click();
  await expect(card.getByText('At a job site, call after 6 pm')).toBeVisible();
  await card.getByRole('button', { name: 'Send E-KYC request' }).click();
  await expect(card.getByRole('status')).toContainText('E-KYC request sent');
  // Approval and verification controls are not offered.
  await expect(page.getByText('You have view-only access.')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/exec-profile.png`, fullPage: true });

  await card.getByRole('link', { name: 'Fill E-KYC for the partner' }).click();
  await expect(page).toHaveURL(new RegExp(`/super-admin/service-partners/${id}/ekyc$`));
  await expect(page.getByText('on behalf of Gopal Das')).toBeVisible();
  // Registration details carry over; the executive saves the first two screens and takes the selfie on screen 3.
  await expect(page.getByText('1 of 5')).toBeVisible();
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.getByText('2 of 5')).toBeVisible();
  await page.getByLabel(/^Proof type/).selectOption('Electricity bill');
  await page.getByRole('button', { name: 'Save & Continue' }).click();
  await expect(page.getByText('3 of 5')).toBeVisible();
  await page.locator('input[type=file][capture="user"]').first().setInputFiles({ name: 'selfie.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByText('Selfie uploaded')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/exec-assisted.png`, fullPage: true, style: SHOT_CSS });
  const app = await call(request, 'get', `/super-admin/service-partners/${id}`, w.admin.accessToken);
  expect(app.ekyc).toMatchObject({ status: 'In progress', assignedName: 'Priya Onboarding' });
  expect(app.application.events.some(e => e.action === 'ekyc.assisted' && /Priya Onboarding/.test(e.message))).toBe(true);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('an officer reviews an application one document at a time and approves it', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const w = await world(request);
  const session = await startApplicant(request, { name: 'Meera Joshi', city: w.city, categories: w.categories });
  const id = (await completeApplicant(request, session, { city: w.city, categories: w.categories })).provider.id;
  await request.post(`${API}/_dev/certify-partner/${id}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } }), page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await signIn(page, w.admin, 'super_admin');

  // From Pending Applications straight into the review.
  await page.goto(`/super-admin/service-partners?tab=pending&search=${session.phone}`);
  await page.locator('tbody tr').filter({ hasText: 'Meera Joshi' }).getByRole('link', { name: 'Review' }).click();
  await expect(page).toHaveURL(new RegExp(`/super-admin/service-partners/${id}/review$`));
  const steps = page.getByRole('navigation', { name: 'Review steps' });
  await expect(steps.getByRole('button')).toHaveText([/Live selfie/, /Aadhaar/, /PAN card/, /Address proof/, /Driving licence/, /Bank proof/, /Partner kit/, /Skills/, /Decision/]);

  // Each document: look, tick genuine, pick how it was checked, Verified → the next one opens.
  async function verify(title, method, { copy = false } = {}) {
    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
    await expect(page.locator('figure img, figure iframe').first()).toBeVisible();
    if (copy) await page.getByRole('button', { name: 'Copy what the partner entered' }).click();
    await page.getByRole('button', { name: 'Genuine', exact: true }).click();
    await page.getByRole('button', { name: method, exact: true }).click();
    if (SHOTS && title === 'Aadhaar') await page.screenshot({ path: `${SHOTS}/review-aadhaar.png` });
    await page.getByRole('button', { name: 'Verified, next' }).click();
  }
  await verify('Live selfie', 'Compared with ID photo');
  // Aadhaar: a photo alone is refused, the official check is accepted.
  await expect(page.getByRole('heading', { name: 'Aadhaar', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Copy what the partner entered' }).click();
  await expect(page.getByText('Name matches')).toBeVisible();
  await expect(page.getByText('Date of birth matches')).toBeVisible();
  await page.getByRole('button', { name: 'Genuine', exact: true }).click();
  await page.getByRole('button', { name: 'Verified, next' }).click();
  await expect(page.getByRole('alert')).toContainText('A photo of the card is not enough');
  await verify('Aadhaar', 'UIDAI Secure QR (scanned with the official Aadhaar QR Scanner app)');
  // The re-upload panel offers ready reasons; cancel and verify instead.
  await expect(page.getByRole('heading', { name: 'PAN card', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Ask to re-upload' }).click();
  await page.getByRole('button', { name: 'The photo is blurred' }).click();
  await expect(page.getByLabel('Message to the partner')).toHaveValue('The photo is blurred. Please upload a clear photo.');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await verify('PAN card', 'Income Tax e-filing PAN verification', { copy: true });
  await verify('Address proof', 'Original seen in person');
  await verify('Driving licence', 'Parivahan Sarathi DL status check', { copy: true });
  await verify('Bank proof', 'Penny drop (₹1 test transfer)', { copy: true });

  // The kit: the partner can order it now, and NCC waits for delivery.
  await expect(page.getByRole('heading', { name: 'Partner kit', level: 3 })).toBeVisible();
  await expect(page.getByText('No kit ordered yet. The partner can order it from their app.')).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-kit.png` });
  await request.post(`${API}/_dev/deliver-partner-kit/${id}`);
  await page.reload();

  // Skills, then the decision. Personal details and Address were ticked automatically.
  await expect(page.getByRole('heading', { name: 'Skills and service categories' })).toBeVisible();
  for (const c of w.categories) { await page.getByLabel(`${c.name} decision`).selectOption('Approved'); await page.getByLabel(`${c.name} reason`).fill('Practical test passed'); }
  // NCC can give a category the partner did not ask for, and take it back before saving.
  const extra = (await call(request, 'get', '/super-admin/catalogue/categories', w.admin.accessToken)).filter(c => c.isActive && !w.categories.some(x => x.id === c.id)).slice(0, 2);
  for (const c of extra) await page.getByLabel('Add another category for this partner').selectOption(c.id);
  await page.getByRole('button', { name: `Remove ${extra[1].name}`, exact: true }).click();
  await expect(page.getByText('Added by NCC', { exact: true })).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-skills-add.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save skill review' }).click();
  await expect(steps.getByRole('button', { name: /Skills/ }).locator('svg')).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByText('13 of 13 checks done')).toBeVisible();
  await expect(page.getByText(/Personal details and Address are verified automatically/)).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/review-decision.png` });
  await page.getByRole('radio', { name: /Approve application/ }).check();
  await page.getByLabel('Approval note (sent to the partner)').fill('Welcome to NCC');
  await page.getByRole('button', { name: /Confirm: Approve application/ }).click();
  await expect(page.getByText(/^Approved on/)).toBeVisible();
  const profile = await call(request, 'get', `/super-admin/service-partners/${id}`, w.admin.accessToken);
  expect(profile.application.checks.personal).toMatchObject({ status: 'Verified', auto: true });
  expect(profile.account.categories.map(c => c.name)).toEqual([...w.categories, extra[0]].map(c => c.name));

  // After activation a Super Admin adds one and removes one from the partner's account.
  await page.goto(`/super-admin/service-partners/${id}`);
  await page.getByRole('tab', { name: 'Account & activity' }).click();
  await page.getByRole('button', { name: 'Change categories' }).click();
  const group = page.getByRole('group', { name: 'Service categories' });
  await expect(page.getByRole('button', { name: 'Save categories' })).toBeDisabled();
  await group.getByLabel(extra[1].name, { exact: true }).check();
  await group.getByLabel(w.categories[0].name, { exact: true }).uncheck();
  await expect(page.getByText(`Adding: ${extra[1].name}`)).toBeVisible();
  await expect(page.getByText(new RegExp(`Removing: ${w.categories[0].name}`))).toBeVisible();
  await page.getByLabel('Note (optional, kept in history)').fill('Training done');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/account-categories.png`, fullPage: true });
  await page.getByRole('button', { name: 'Save categories' }).click();
  await expect(page.getByText(/^Saved. The partner has been told/)).toBeVisible();
  const after = await call(request, 'get', `/super-admin/service-partners/${id}`, w.admin.accessToken);
  expect(after.account.categories.map(c => c.name).sort()).toEqual([w.categories[1], ...extra].map(c => c.name).sort());
  expect((await call(request, 'get', '/service-provider/profile/profile', session.accessToken)).specs.sort()).toEqual([w.categories[1], ...extra].map(c => c.key).sort());
  expect(profile.application.checks.address).toMatchObject({ status: 'Verified', auto: true });
  expect(errors).toEqual([]);
  await context.close();
});

test('an officer verifies each document, approval waits for every check, and the export matches the filters', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const w = await world(request);
  const session = await startApplicant(request, { name: 'Suresh Patel', city: w.city, categories: w.categories });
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
  await expect(page.getByText(/^\d+ of 13 done$/)).toBeVisible();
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

  await request.post(`${API}/_dev/deliver-partner-kit/${id}`);
  await page.reload();
  await expect(page.getByText('13 of 13 done')).toBeVisible();
  await page.getByRole('radio', { name: /Approve application/ }).check();
  await page.getByLabel('Approval note (sent to the partner)').fill('Welcome to NCC');
  await page.getByRole('button', { name: /Confirm: Approve application/ }).click();
  await expect(page.getByText(/^Approved on/)).toBeVisible();
  await expect(page.getByText(/Partner ID PROV-/).first()).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin-approved.png`, fullPage: true });

  await page.getByRole('tab', { name: 'Kit & activation' }).click();
  await expect(page.getByText('Eligible for jobs')).toBeVisible();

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
  const session = await startApplicant(request, { name: 'Mobile Applicant', city: w.city, categories: w.categories });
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
