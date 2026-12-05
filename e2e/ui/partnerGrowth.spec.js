import { test, expect } from '@playwright/test';

// Partner Growth & Welfare on the real screens: an admin sets up and previews
// a benefit, the partner applies with a document, and the same super admin
// (who has no roles assigned) approves the claim and records its payout.

const API = `${process.env.UI_API_ORIGIN || 'http://localhost:4111'}/api/v1`;
const SHOTS = process.env.GROWTH_SHOTS || '';
const unique = () => String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0');
const shot = (page, name, fullPage = true) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage }) : null);

async function adminPage(browser, request, errors) {
  const email = `growth-${unique()}@e2e.test`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123' } });
  await request.post(`${API}/auth/login`, { data: { role: 'super_admin', identifier: email, password: 'password123' } });
  const code = (await (await request.get(`${API}/_dev/last-otp/${encodeURIComponent(email)}`)).json()).data.code;
  const session = (await (await request.post(`${API}/auth/otp/verify`, { data: { role: 'super_admin', identifier: email, code } })).json()).data;
  return openAs(browser, session, 'super_admin', { width: 1440, height: 1000 }, errors);
}

async function openAs(browser, session, portal, viewport, errors) {
  const page = await (await browser.newContext({ viewport })).newPage();
  page.on('pageerror', (e) => errors.push(`${portal}: ${e.message}`));
  await page.addInitScript(([p, s]) => {
    localStorage.setItem(`ncc_access_token_${p}`, s.accessToken);
    localStorage.setItem(`ncc_refresh_token_${p}`, s.refreshToken);
    localStorage.setItem(`ncc_user_${p}`, JSON.stringify(s.user));
  }, [portal, session]);
  return page;
}

test('a benefit goes from admin preview to a partner claim, approval and payout by one super admin', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const errors = [];
  const benefit = `Fuel Cost Support ${unique().slice(-4)}`;

  // ── Admin: ranks, then a new benefit ──
  const manager = await adminPage(browser, request, errors);
  manager.on('dialog', (d) => d.accept());
  // The test database keeps its settings between runs.
  await manager.goto('/super-admin/partner-growth?tab=settings');
  const twoPerson = manager.getByRole('switch', { name: /^Two-person rule/ });
  await expect(twoPerson).toBeEnabled();
  if ((await twoPerson.getAttribute('aria-checked')) === 'true') {
    await twoPerson.click();
    await manager.getByRole('button', { name: 'Save settings' }).click();
    await expect(manager.getByText('Settings saved.')).toBeVisible();
  }
  await expect(twoPerson).toHaveAttribute('aria-checked', 'false');
  await manager.goto('/super-admin/partner-growth');
  const ranks = manager.getByRole('table', { name: 'Career ranks' });
  for (const cells of [['TSP', '0 – 99'], ['SSP', '1,000 – 2,499'], ['NCP', '20,000+']]) {
    await expect(ranks.getByRole('row').filter({ hasText: cells[0] }).filter({ hasText: cells[1] })).toBeVisible();
  }
  await expect(manager.getByLabel('Selected rank details')).toContainText('Senior Service Partner');
  for (const tab of ['Career Ranks', 'Loyalty Milestones', 'Benefits Manager', 'Welfare Schemes', 'Claims & Approvals', 'Rewards & Incentives', 'Partner Recognition', 'Reports & Analytics', 'Settings']) {
    await expect(manager.getByRole('tab', { name: tab, exact: true })).toBeVisible();
  }
  await shot(manager, '01-admin-ranks', false);

  await manager.getByRole('tab', { name: 'Benefits Manager' }).click();
  await manager.getByRole('button', { name: 'New benefit' }).click();
  const form = manager.getByRole('dialog');
  await form.getByLabel('Name', { exact: true }).fill(benefit);
  await form.getByRole('combobox', { name: 'Category', exact: true }).selectOption('Fuel/Travel Support');
  await form.getByRole('combobox', { name: 'Icon', exact: true }).selectOption('fuel');
  await form.getByLabel('Description', { exact: true }).fill('Reimbursement of your fuel expenses for service visits.');
  await form.getByRole('combobox', { name: 'Benefit type', exact: true }).selectOption('amount');
  await form.getByLabel('Amount (INR)').fill('2000');
  await form.getByLabel('Value shown to partners').fill('₹2,000 / Month');
  await form.getByRole('combobox', { name: 'Frequency', exact: true }).selectOption('monthly');
  await form.getByRole('button', { name: 'Add condition group' }).click();
  await form.getByRole('combobox', { name: 'Group 1 condition 1', exact: true }).selectOption('min_rank');
  await form.getByRole('combobox', { name: 'Rank', exact: true }).selectOption('tsp');
  await form.getByLabel('Total budget (₹)').fill('50000');
  await form.getByRole('combobox', { name: 'Claim type', exact: true }).selectOption('reimbursement');
  await form.getByLabel('Required documents (one per line)').fill('Fuel bill');
  await form.getByRole('switch', { name: 'Send to Finance after approval' }).click();
  await form.getByLabel('Terms & Conditions').fill('Paid against valid fuel bills for NCC visits.');
  await shot(manager, '02-admin-benefit-form', false);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toHaveCount(0);

  // It cannot go live until this version has been previewed.
  await manager.getByRole('button', { name: `Activate ${benefit}` }).click();
  await expect(manager.getByText(/Check this version with "Preview as Partner"/).first()).toBeVisible();
  await manager.getByRole('button', { name: `Preview ${benefit}` }).click();
  await manager.getByRole('dialog').getByRole('button', { name: 'Preview', exact: true }).click();
  const result = manager.getByRole('list', { name: 'Preview result' });
  await expect(result.getByRole('listitem').first()).toContainText('Available');
  await shot(manager, '03-admin-preview', false);
  await manager.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await manager.getByRole('button', { name: `Activate ${benefit}` }).click();
  await expect(manager.getByRole('button', { name: `Pause ${benefit}` })).toBeVisible();

  // ── Partner: profile, rank, loyalty, then apply ──
  const phone = `9${unique()}`;
  await request.post(`${API}/_dev/test-serviceProvider`, { data: { phone, password: 'password123', specs: ['AC'], availability: 'Offline' } });
  const session = (await (await request.post(`${API}/auth/login`, { data: { role: 'service_provider', identifier: phone, password: 'password123' } })).json()).data;
  const partner = await openAs(browser, session, 'service_provider', { width: 390, height: 844 }, errors);
  await partner.goto('/service-provider/profile');
  const card = partner.getByRole('region', { name: 'NCC Partner Growth & Welfare' });
  await expect(card).toContainText('Your Career • Your Support • Your Future');
  await expect(card).toContainText('100 more jobs required');
  await card.scrollIntoViewIfNeeded();
  await shot(partner, '04-partner-profile');
  await card.getByRole('button', { name: 'View Career & Benefits' }).click();

  await expect(partner.getByRole('list', { name: 'Career ranks' }).getByRole('listitem')).toHaveCount(7);
  await shot(partner, '05-partner-ranks');
  await partner.getByRole('button', { name: /Senior Service Partner/ }).first().click();
  await expect(partner.getByRole('heading', { name: 'Rank Details' })).toBeVisible();
  await expect(partner.getByText('A future milestone in your career')).toBeVisible();
  await shot(partner, '06-partner-rank-details');
  await partner.goBack(); // the phone's own Back button returns to the list
  await partner.getByRole('button', { name: /Trainee Service Partner/ }).click();
  await expect(partner.getByText('100 more jobs required')).toBeVisible();
  await partner.getByRole('button', { name: 'View All Ranks' }).click();

  await partner.getByRole('tab', { name: 'Loyalty Journey' }).click();
  await expect(partner.getByRole('list', { name: 'Loyalty milestones' })).toContainText('Lifetime Legacy Partner');
  await shot(partner, '07-partner-loyalty');
  await partner.getByRole('tab', { name: 'My Benefits' }).click();
  await expect(partner.getByRole('button', { name: new RegExp(benefit) })).toContainText('Available');
  await shot(partner, '08-partner-benefits');
  await partner.getByRole('button', { name: new RegExp(benefit) }).click();
  await expect(partner.getByText('Rank TSP or above')).toBeVisible();
  await shot(partner, '09-partner-claim-benefit');
  await partner.getByRole('button', { name: 'Apply Now' }).click();
  const claimForm = partner.getByRole('form', { name: 'Claim form' });
  await claimForm.getByLabel(/Amount you are claiming/).fill('1500');
  const submit = claimForm.getByRole('button', { name: 'Submit claim' });
  await claimForm.getByRole('checkbox').check();
  await expect(submit).toBeDisabled(); // the required document is missing
  await claimForm.getByLabel('Add documents').setInputFiles({ name: 'fuel-bill.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fuel bill') });
  await submit.click();
  await expect(partner.getByRole('heading', { name: 'Claim Status' })).toBeVisible();
  const claimId = (await partner.getByText(/NCCB-\d{4}-\d{6}/).first().innerText()).match(/NCCB-\d{4}-\d{6}/)[0];

  // ── Admin: check, review and approve ──
  await manager.getByRole('tab', { name: 'Claims & Approvals' }).click();
  await manager.getByRole('button', { name: claimId }).click();
  const claim = manager.getByRole('dialog', { name: new RegExp(claimId) });
  await claim.getByRole('button', { name: 'Check eligibility' }).click();
  await expect(claim).toContainText('Eligibility check · met');
  await claim.getByRole('button', { name: 'Start review' }).click();
  await claim.getByRole('button', { name: 'fuel-bill.pdf' }).click();
  await manager.getByRole('button', { name: 'Close document' }).click();
  await claim.getByRole('button', { name: 'Approve', exact: true }).click();
  await claim.getByLabel('Amount to approve (₹)').fill('1200');
  await claim.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(claim.getByRole('button', { name: 'Record payout / fulfilment' })).toBeVisible();
  await shot(manager, '10-admin-claim', false);

  // ── The same admin records the payout ──
  const payout = claim;
  await payout.getByRole('button', { name: 'Record payout / fulfilment' }).click();
  await expect(payout.getByText(/does not send money/)).toBeVisible();
  await payout.getByLabel('Payment reference').fill('UTR-TEST-1');
  await payout.getByRole('button', { name: 'Record payout / fulfilment' }).click();
  await expect(payout).toContainText('ref UTR-TEST-1');
  await manager.goto('/super-admin/partner-growth?tab=reports');
  await expect(manager.getByRole('table', { name: 'Benefits, eligibility and fund use' }).getByRole('row').filter({ hasText: benefit })).toContainText('₹1,200');
  await shot(manager, '11-admin-reports');

  // ── Partner: sees it paid ──
  await partner.reload();
  await expect(partner.getByText(/Paid by Bank transfer/)).toBeVisible();
  await expect(partner.getByText(/Approved ₹1,200/)).toBeVisible();
  await shot(partner, '12-partner-claim-status');
  await partner.getByRole('button', { name: 'Back', exact: true }).click();
  await partner.getByRole('tab', { name: 'Achievements' }).click();
  await expect(partner.getByText(`${benefit}: Payment completed`)).toBeVisible();

  // Nothing on the partner screens scrolls sideways at phone width.
  expect(await partner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(errors).toEqual([]);

  // Leave the shared test database without a live benefit.
  await manager.goto('/super-admin/partner-growth?tab=benefits');
  await manager.getByRole('button', { name: `Pause ${benefit}` }).click();
  await expect(manager.getByRole('button', { name: `Activate ${benefit}` })).toBeVisible();
});

test('a super admin with no roles assigned can open Brand Billing', async ({ browser, request }) => {
  const errors = [];
  const page = await adminPage(browser, request, errors);
  await page.goto('/super-admin/partner-growth?tab=claims');
  await expect(page.getByRole('heading', { name: 'Claims & Approvals' })).toBeVisible();
  const loaded = page.waitForResponse((r) => r.url().includes('/super-admin/brand-billing/') && r.request().method() === 'GET');
  await page.getByRole('link', { name: 'Brand Billing' }).or(page.getByRole('button', { name: 'Brand Billing' })).first().click();
  expect((await loaded).status()).toBe(200);
  await expect(page).toHaveURL(/brand-billing/);
  expect(errors).toEqual([]);
});
