import { test, expect } from '@playwright/test';
import fs from 'node:fs';

// Partner Skill & Certification and NCC Academy on the real screens. Set
// SKILL_SHOTS to a folder to also save screenshots (made-up data only).

const API = 'http://localhost:4111/api/v1';
const SHOTS = process.env.SKILL_SHOTS || '';
const tag = () => String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
let shots = 0;
async function shot(page, name, fullPage = false) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  shots += 1;
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/${String(shots).padStart(2, '0')}-${name}.png`, fullPage });
}
async function call(request, method, path, token, data) {
  const res = await request[method](`${API}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, ...(data ? { data } : {}) });
  const body = await res.json();
  if (!res.ok()) throw new Error(`${path}: ${JSON.stringify(body.error)}`);
  return body.data;
}
async function openAs(browser, portal, session, viewport, errors) {
  const page = await (await browser.newContext({ viewport, acceptDownloads: true })).newPage();
  page.on('pageerror', (e) => errors.push(`${portal}: ${e.message}`));
  // No real YouTube pages or pictures are loaded.
  await page.route(/youtube-nocookie\.com|i\.ytimg\.com/, (route) => (route.request().url().includes('ytimg')
    ? route.abort()
    : route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:#111;color:#fff;font:20px Arial;display:grid;place-items:center;height:100vh">YouTube player (sample)</body>' })));
  await page.addInitScript(([p, s]) => {
    localStorage.setItem(`ncc_access_token_${p}`, s.accessToken);
    localStorage.setItem(`ncc_refresh_token_${p}`, s.refreshToken);
    localStorage.setItem(`ncc_user_${p}`, JSON.stringify(s.user));
  }, [portal, session]);
  return page;
}
async function setup(browser, request, errors) {
  const id = tag();
  const email = `skills-${id}@sample.test`, phone = `91${id}`;
  await request.post(`${API}/_dev/test-user`, { data: { role: 'super_admin', email, password: 'password123' } });
  await request.post(`${API}/auth/otp/send`, { data: { role: 'super_admin', identifier: email } });
  const code = (await (await request.get(`${API}/_dev/last-otp/${encodeURIComponent(email)}`)).json()).data.code;
  const adminSession = await call(request, 'post', '/auth/otp/verify', '', { role: 'super_admin', identifier: email, code });
  await call(request, 'patch', '/auth/me', adminSession.accessToken, { name: 'NCC Admin' });
  await request.post(`${API}/_dev/test-serviceProvider`, { data: { phone, password: 'password123', specs: ['AC'] } });
  const partnerSession = await call(request, 'post', '/auth/login', '', { role: 'service_provider', identifier: phone, password: 'password123' });
  await call(request, 'put', '/service-provider/profile/profile', partnerSession.accessToken, { name: 'Ramesh Kumar' });
  const admin = await openAs(browser, 'super_admin', { ...adminSession, user: { ...adminSession.user, name: 'NCC Admin' } }, { width: 1440, height: 900 }, errors);
  const partner = await openAs(browser, 'service_provider', partnerSession, { width: 390, height: 844 }, errors);
  admin.on('dialog', (d) => d.accept());
  return { id, admin, partner, adminToken: adminSession.accessToken, partnerToken: partnerSession.accessToken };
}

const QUESTIONS = [
  ['What should you do first before opening an AC unit?', ['Switch off and isolate the power', 'Remove the fan', 'Release the gas'], 0],
  ['Which tool checks the running current of a compressor?', ['Thermometer', 'Clamp meter', 'Spirit level'], 1],
  ['What is the likely result of a dirty air filter?', ['Better cooling', 'Lower power use', 'Low airflow and weak cooling'], 2],
  ['Why is vacuuming done before charging gas?', ['To remove air and moisture', 'To clean the outside', 'To test the remote'], 0],
];

test('a partner passes a category test, NCC approves it and the certificate can be downloaded', async ({ browser, request }) => {
  test.setTimeout(180_000);
  const errors = [];
  const { id, admin, partner, adminToken, partnerToken } = await setup(browser, request, errors);
  const skill = SHOTS ? 'Air Conditioner' : `Air Conditioner ${id}`;

  // ── Super admin: category, questions and test rules ──
  await admin.goto('/super-admin/service-provider-app-customization?tab=skills');
  await admin.getByRole('button', { name: 'New category' }).click();
  let form = admin.getByRole('dialog');
  await form.getByLabel('Category name').fill(skill);
  await form.getByLabel('Short code').fill(`AC-${id}`);
  await form.getByLabel('Group (optional)').fill('Cooling');
  await form.getByRole('button', { name: 'Save category' }).click();
  const row = admin.getByRole('table', { name: 'Skill categories' }).getByRole('row').filter({ hasText: `AC-${id}` });
  await expect(row).toContainText('85%');

  // A test cannot open without enough questions.
  await row.getByRole('button', { name: 'Test settings' }).click();
  form = admin.getByRole('dialog');
  await form.getByRole('switch', { name: 'Test open to partners' }).click();
  await form.getByRole('button', { name: 'Save test' }).click();
  await expect(form).toContainText('Add 10 more active question(s)');
  await form.getByRole('button', { name: 'Cancel' }).click();

  await row.getByRole('button', { name: /manage/ }).click();
  for (const [text, options, correct] of QUESTIONS) {
    await admin.getByRole('button', { name: 'New question' }).click();
    form = admin.getByRole('dialog');
    await form.getByLabel('Question', { exact: true }).fill(text);
    await form.getByRole('button', { name: 'Remove option 4' }).click();
    for (const [i, option] of options.entries()) await form.getByLabel(`Option ${i + 1}`, { exact: true }).fill(option);
    await form.getByRole('radio', { name: `Option ${correct + 1} is correct` }).check();
    if (text === QUESTIONS[1][0]) await shot(admin, 'admin-question');
    await form.getByRole('button', { name: 'Save question' }).click();
    await expect(form).toHaveCount(0);
  }
  await expect(admin.getByText('4 active. Each test uses 10.')).toBeVisible();
  await shot(admin, 'admin-questions');
  await admin.getByRole('button', { name: 'Categories', exact: true }).click();
  await row.getByRole('button', { name: 'Test settings' }).click();
  form = admin.getByRole('dialog');
  await form.getByLabel('Questions in the test').fill('4');
  await form.getByLabel('Marks per question').fill('5');
  await form.getByLabel('Wait before a retake (hours)').fill('0');
  await expect(form).toContainText('Needs 4 of 4 correct');
  await form.getByRole('switch', { name: 'Test open to partners' }).click();
  await shot(admin, 'admin-test-settings');
  await form.getByRole('button', { name: 'Save test' }).click();
  await expect(row).toContainText('Open');
  await shot(admin, 'admin-categories');

  // ── Partner: takes the test ──
  const answerWith = async (correctCount, { pauseAt } = {}) => {
    for (let i = 0; i < QUESTIONS.length; i += 1) {
      await expect(partner.getByText(`Question ${i + 1} of 4`, { exact: true })).toBeVisible();
      const text = await partner.getByRole('heading', { level: 2 }).innerText();
      const [, options, correct] = QUESTIONS.find((q) => q[0] === text);
      await partner.getByRole('radio', { name: options[i < correctCount ? correct : (correct + 1) % 3] }).check();
      if (pauseAt === i) {
        await shot(partner, 'partner-question');
        // A reload keeps the same test and the answers chosen so far.
        await partner.reload();
        await expect(partner.getByText(`${i + 1} answered`)).toBeVisible();
      } else if (i < QUESTIONS.length - 1) await partner.getByRole('button', { name: 'Next', exact: true }).click();
    }
    await partner.getByRole('button', { name: 'Finish test' }).click();
    if (pauseAt !== undefined) await shot(partner, 'partner-submit');
    await partner.getByRole('dialog').getByRole('button', { name: 'Submit', exact: true }).click();
  };
  await partner.goto('/service-provider/skills-certifications');
  const card = partner.getByRole('article', { name: skill, exact: true });
  await expect(card).toContainText('4 questions · 85% to pass (4 of 4 correct)');
  await shot(partner, 'partner-categories');
  await card.getByRole('button', { name: 'Start test' }).click();
  await answerWith(3, { pauseAt: 1 });
  const result = partner.getByRole('region', { name: 'Test result' });
  await expect(result).toContainText('75%');
  await expect(result).toContainText('Fail');
  await shot(partner, 'partner-failed');
  await result.getByRole('button', { name: /Back to Skills/ }).click();
  await card.getByRole('button', { name: 'Retake test' }).click();
  await answerWith(4);
  await expect(result).toContainText('You passed!');
  await expect(result).toContainText('100%');
  await expect(result).toContainText('20 of 20 marks');
  await shot(partner, 'partner-passed');
  await result.getByRole('button', { name: /Back to Skills/ }).click();
  await expect(card).toContainText('Waiting for NCC approval');
  await expect(card.getByRole('button')).toHaveCount(0);
  const attempt = (await call(request, 'get', '/service-provider/certifications', partnerToken)).attempts.find((a) => a.status === 'Pending Approval');
  await partner.goto(`/service-provider/certificates/${attempt.id}`);
  await expect(partner.getByRole('alert')).toContainText('not available');

  // ── Super admin: approves ──
  const partnerCode = (await call(request, 'get', '/service-provider/profile/profile', partnerToken)).humanId;
  await admin.getByRole('tab', { name: /Results & approvals/ }).click();
  await admin.getByLabel('Search results').fill(partnerCode);
  const results = admin.getByRole('table', { name: 'Assessment results' });
  await expect(results.getByRole('row')).toHaveCount(2); // the header and one result waiting
  const waiting = results.getByRole('row').filter({ hasText: partnerCode });
  await expect(waiting).toContainText('Ramesh Kumar');
  await expect(waiting).toContainText('100%');
  await expect(waiting).toContainText('20 / 20 marks');
  await shot(admin, 'admin-results');
  await waiting.getByRole('button', { name: 'Approve' }).click();
  await admin.getByRole('dialog').getByRole('button', { name: 'Approve and issue' }).click();
  await admin.getByLabel('Result status').selectOption('');
  await expect(results).toContainText(/NCC-CERT-\d{4}-\d{6}/);
  await expect(results).toContainText('Not eligible'); // the failed try
  await shot(admin, 'admin-approved');

  // ── Partner: certificate ──
  await partner.goto('/service-provider/skills-certifications');
  await expect(card).toContainText('Certified');
  await shot(partner, 'partner-certified', true);
  await card.getByRole('button', { name: 'View certificate' }).click();
  await expect(partner.getByRole('img', { name: /Awarded to Ramesh Kumar/ })).toBeVisible();
  await expect(partner.getByText(partnerCode, { exact: true })).toBeVisible();
  await shot(partner, 'partner-certificate', true);
  const [pdf] = await Promise.all([partner.waitForEvent('download'), partner.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/^NCC-CERT-\d{4}-\d{6}\.pdf$/);
  const bytes = fs.readFileSync(await pdf.path());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBeGreaterThan(50_000);
  if (SHOTS) fs.writeFileSync(`${SHOTS}/sample-certificate.pdf`, bytes);
  // This browser cannot share files, so Share saves the picture instead.
  await partner.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true }); });
  const [picture] = await Promise.all([partner.waitForEvent('download'), partner.getByRole('button', { name: 'Share' }).click()]);
  expect(picture.suggestedFilename()).toMatch(/\.png$/);

  for (const c of (await call(request, 'get', '/super-admin/certifications/categories', adminToken)).categories.filter((x) => x.code === `AC-${id}`)) {
    if (!SHOTS) await call(request, 'put', `/cms/skills/${c.id}`, adminToken, { isActive: false });
  }
  expect(errors).toEqual([]);
});

/** A short real WebM video, recorded in the browser. */
async function makeVideo(page) {
  const data = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
    const ctx = canvas.getContext('2d');
    let n = 0;
    const draw = setInterval(() => {
      n += 1;
      ctx.fillStyle = '#0A2F73'; ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#FFD400'; ctx.fillRect((n * 10) % 640, 250, 60, 20);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 34px Arial'; ctx.fillText('Sample training video', 140, 180);
    }, 40);
    const recorder = new MediaRecorder(canvas.captureStream(25), { mimeType: 'video/webm' });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start();
    await new Promise((resolve) => { setTimeout(resolve, 2500); });
    recorder.stop();
    await stopped;
    clearInterval(draw);
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
  });
  return Buffer.from(data);
}
async function makeThumbnail(browser, text, color) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.setContent(`<body style="margin:0;background:${color};color:white;font:bold 44px Arial;display:grid;place-items:center;height:100vh;text-align:center">${text}</body>`);
  const picture = await page.screenshot();
  await page.close();
  return picture;
}

test('Academy: NCC publishes a video upload and a YouTube link; a partner searches, browses and watches', async ({ browser, request }) => {
  test.setTimeout(150_000);
  const errors = [];
  const { id, admin, partner, adminToken } = await setup(browser, request, errors);
  const category = SHOTS ? 'AC Repair' : `AC Repair ${id}`;
  const suffix = SHOTS ? '' : ` ${id}`;
  const gas = SHOTS ? 'R32' : `R32${id}`;
  const uploaded = `Find a gas leak in a split AC${suffix}`, linked = `Clean an AC filter and coil${suffix}`;

  await admin.goto('/super-admin/service-provider-app-customization?tab=training');
  const table = admin.getByRole('table', { name: 'Academy videos' });
  const add = async ({ title, text, language, tags }) => {
    await admin.getByRole('button', { name: 'Add video' }).click();
    const form = admin.getByRole('dialog');
    await form.getByLabel('Video title').fill(title);
    await form.getByLabel('Explanation').fill(text);
    const known = await form.getByRole('combobox', { name: 'Category', exact: true }).locator('option').allInnerTexts();
    if (known.includes(category)) await form.getByRole('combobox', { name: 'Category', exact: true }).selectOption(category);
    else {
      await form.getByRole('combobox', { name: 'Category', exact: true }).selectOption({ label: 'Add a new category' });
      await form.getByLabel('New category name').fill(category);
    }
    await form.getByLabel('Language').selectOption(language);
    await form.getByLabel('Tags').fill(tags);
    return form;
  };
  // 1. An uploaded video with its own thumbnail, saved unpublished first.
  let form = await add({ title: uploaded, text: 'Check the joints, test with soap solution and confirm the pressure.\nWear gloves and switch off the power first.', language: 'Hindi', tags: `gas, leak, ${gas}` });
  await form.getByLabel(/^Or upload a video/).setInputFiles({ name: 'gas-leak.webm', mimeType: 'video/webm', buffer: await makeVideo(admin) });
  await expect(form.getByLabel('Video link')).toHaveValue(/\/uploads\//);
  await expect.poll(() => form.locator('video').evaluate((v) => v.readyState)).toBeGreaterThan(1);
  await form.getByLabel('Upload thumbnail', { exact: true }).setInputFiles({ name: 'gas.png', mimeType: 'image/png', buffer: await makeThumbnail(browser, 'AC GAS LEAK', '#0D47A1') });
  await expect(form.getByAltText('Thumbnail preview')).toBeVisible();
  await shot(admin, 'admin-add-video');
  await form.getByRole('button', { name: 'Save unpublished' }).click();
  const uploadedRow = table.getByRole('row').filter({ hasText: uploaded });
  await expect(uploadedRow).toContainText('Unpublished');

  // 2. A YouTube link.
  form = await add({ title: linked, text: 'Simple filter and coil cleaning steps.', language: 'English', tags: `filter, ${gas}` });
  await form.getByLabel('Video link').fill('https://youtu.be/abcdefghijk?t=5');
  await expect(form.locator('iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/abcdefghijk/);
  await form.getByLabel('Upload thumbnail', { exact: true }).setInputFiles({ name: 'filter.png', mimeType: 'image/png', buffer: await makeThumbnail(browser, 'FILTER CLEANING', '#0F766E') });
  await expect(form.getByAltText('Thumbnail preview')).toBeVisible();
  await form.getByRole('button', { name: 'Publish video' }).click();
  await expect(table.getByRole('row').filter({ hasText: linked })).toContainText('Published');

  // Only the published one is visible to the partner.
  await partner.goto('/service-provider/academy');
  await expect(partner.getByRole('button', { name: `Watch ${linked}` })).toBeVisible();
  await expect(partner.getByRole('button', { name: `Watch ${uploaded}` })).toHaveCount(0);
  await uploadedRow.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(uploadedRow).toContainText('Published');
  await uploadedRow.getByRole('button', { name: `Edit ${uploaded}` }).click();
  form = admin.getByRole('dialog');
  await expect(form.getByLabel('Tags')).toHaveValue(`gas, leak, ${gas}`);
  await form.getByLabel('Length (optional)').fill('8 mins');
  await form.getByRole('button', { name: 'Save changes' }).click();
  await expect(form).toHaveCount(0);
  await shot(admin, 'admin-videos');

  // Partner: browse, search, language and play.
  await partner.reload();
  await partner.getByRole('button', { name: category, exact: true }).click();
  await expect(partner.getByRole('button', { name: /^Watch / })).toHaveCount(2);
  await shot(partner, 'academy-library', true);
  await partner.getByLabel('Search videos').fill(`leak ${gas.toLowerCase()}`);
  await expect(partner.getByRole('button', { name: /^Watch / })).toHaveCount(1);
  await shot(partner, 'academy-search');
  await partner.getByLabel('Language').selectOption('English');
  await expect(partner.getByText('No videos match your search')).toBeVisible();
  await partner.getByLabel('Language').selectOption('All');
  await partner.getByRole('button', { name: `Watch ${uploaded}` }).click();
  const player = partner.locator('video');
  await expect.poll(() => player.evaluate((v) => v.readyState)).toBeGreaterThan(1);
  await expect(player).toHaveAttribute('controls', '');
  expect(await player.evaluate(async (v) => { v.muted = true; await v.play(); const playing = !v.paused; v.pause(); return playing && v.paused; })).toBe(true);
  expect(await player.evaluate((v) => typeof v.requestFullscreen)).toBe('function');
  await expect(partner.getByRole('region', { name: 'Video', exact: true })).toContainText('Wear gloves');
  await shot(partner, 'academy-player', true);
  await partner.getByRole('region', { name: 'Related videos' }).getByRole('button', { name: `Watch ${linked}` }).click();
  await expect(partner.locator('iframe')).toHaveAttribute('src', /embed\/abcdefghijk/);
  expect(await partner.locator('iframe').evaluate((f) => f.allowFullscreen)).toBe(true);
  await partner.getByRole('button', { name: 'Back', exact: true }).click();
  expect(await partner.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Archive hides it; restoring brings it back unpublished.
  await uploadedRow.getByRole('button', { name: `Archive ${uploaded}` }).click();
  await expect(uploadedRow).toHaveCount(0);
  await partner.reload();
  await expect(partner.getByRole('button', { name: `Watch ${linked}` })).toBeVisible();
  await expect(partner.getByRole('button', { name: `Watch ${uploaded}` })).toHaveCount(0);
  await admin.getByLabel('Video status').selectOption('Archived');
  await uploadedRow.getByRole('button', { name: 'Restore' }).click();
  await admin.getByLabel('Video status').selectOption('');
  await expect(uploadedRow).toContainText('Unpublished');

  for (const v of (await call(request, 'get', '/cms/videos/admin', adminToken)).filter((x) => [uploaded, linked].includes(x.title))) {
    await call(request, 'delete', `/cms/videos/${v.id}`, adminToken);
    // Remove the test files this run saved locally.
    for (const url of [v.url, v.thumbnailUrl]) {
      const name = /\/uploads\/([\w.-]+)$/.exec(url || '')?.[1];
      if (name) fs.rmSync(new URL(`../../backend/uploads/${name}`, import.meta.url), { force: true });
    }
  }
  expect(errors).toEqual([]);
});
