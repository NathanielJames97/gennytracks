// A disposable owner and member use the real Pages handlers through Chromium.
// No remote endpoints, credentials or deployed D1 database are used.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { btn, checkWidth, field, launchBrowser, screenshot, serveBuild } from './test-support/browser.mjs';
import { newAccountDatabase, SQLiteD1 } from './test-support/sqlite-d1.mjs';

const db = newAccountDatabase();
const env = { DB: new SQLiteD1(db), OWNER_SETUP_TOKEN: randomUUID(), AUTH_RATE_LIMIT_SECRET: randomUUID() };
const endpoints = new Set(['auth/me', 'auth/owner/invite', 'auth/invites/accept', 'auth/password/login',
  'auth/logout', 'admin/accounts', 'admin/invites', 'admin/entitlements', 'pilot/workspace',
  'account/passkeys/index', 'private/scenarios', 'private/scenarios/[id]']);

async function localApi(req, res) {
  const url = new URL(req.url, base);
  const id = /^\/api\/private\/scenarios\/([^/]+)$/.exec(url.pathname)?.[1];
  const route = id ? 'private/scenarios/[id]' : url.pathname.slice(5).replace(/account\/passkeys$/, 'account/passkeys/index');
  if (!endpoints.has(route)) return res.writeHead(404).end();
  const handlers = await import('../functions/api/' + route + '.js');
  const handler = handlers['onRequest' + req.method[0] + req.method.slice(1).toLowerCase()];
  if (!handler) return res.writeHead(405).end();
  const buffers = [];
  for await (const buffer of req) buffers.push(buffer);
  const request = new Request(url, { headers: req.headers, method: req.method,
    ...(buffers.length && { body: Buffer.concat(buffers) }) });
  const response = await handler({ request, env, params: { id } });
  const headers = Object.fromEntries(response.headers);
  if (headers['set-cookie']) headers['set-cookie'] = response.headers.getSetCookie();
  res.writeHead(response.status, headers).end(Buffer.from(await response.arrayBuffer()));
}

const { base, close } = await serveBuild(localApi);
const ownerEmail = 'owner@example.test';
const memberEmail = 'researcher@example.test';
const password = randomUUID();
const search = (page) => field(page, 'Search constituencies, candidates or codes');
async function accept(page, url, email) {
  assert.ok(url.startsWith(base + '/?view=access#invite='));
  await page.goto(url);
  await field(page, 'Invited email address').fill(email);
  assert.equal(new URL(page.url()).hash, '');
  await field(page, 'Your name').fill(email === ownerEmail ? 'Test owner' : 'Test researcher');
  await field(page, 'Choose a password').fill(password);
  await field(page, 'Confirm password').fill(password);
  await btn(page, 'Accept invitation and sign in').click();
  await btn(page, 'Sign out').waitFor();
  await checkWidth(page);
}
async function access(owner, member) {
  await owner.goto(base);
  await btn(owner, 'Account').click();
  await owner.getByText('Initial owner setup').click();
  await field(owner, 'Owner email address').fill(ownerEmail);
  await field(owner, 'Temporary owner setup token').fill(env.OWNER_SETUP_TOKEN);
  await btn(owner, 'Create one-time owner invite').click();
  await accept(owner, await owner.locator('input[readonly]').inputValue(), ownerEmail);
  await btn(owner, 'Open owner admin').click();
  await field(owner, 'Invitee email address').fill(memberEmail);
  await btn(owner, 'Create seven-day invite').click();
  await accept(member, await owner.locator('input[readonly]').inputValue(), memberEmail);
  await btn(member, 'Check pilot workspace').click();
  await member.getByText(/does not currently have pilot access/).waitFor();
  await field(owner, 'Search by name, email, or account ID').fill(memberEmail);
  await btn(owner, 'Search accounts').click();
  const row = owner.getByRole('row').filter({ hasText: memberEmail });
  await btn(row, 'Grant').click();
  await row.getByText('Active', { exact: true }).waitFor();
  await member.reload();
  await btn(member, 'Open saved research').waitFor();
  await screenshot(member, 'member-account');
  await checkWidth(owner);
  console.log('PASS owner setup, acceptance, independent member, invitation without access, pilot grant');
  return row;
}
async function study(member) {
  await btn(member, 'Open saved research').click();
  await btn(member, 'Start private session').click();
  await search(member).fill('Hull');
  await search(member).press('Escape');
  await btn(member, 'Filters').click();
  await field(member, 'Maximum majority in votes').fill('9000');
  await btn(member, 'Show 2 seats').click();
  await btn(member, 'Table').click();
  await btn(member, /^Kingston upon Hull East/).waitFor();
  assert.equal(await btn(member, 'Share link').count(), 0);
  await btn(member, 'Save research').click();
  assert.equal(await btn(member, 'This device').count(), 0);
  await field(member, 'Name').fill('Hull research');
  await member.getByRole('textbox', { name: 'Notes (optional)' }).fill('Private annotation');
  await btn(member, 'Save privately').click();
  await btn(member, 'View saved work').click();
  await btn(member, 'Hull research').waitFor();
  const privateData = () => member.evaluate(() => [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage)]);
  for (const text of await privateData()) assert.doesNotMatch(text, /Hull|9000|Private annotation/i);
  await screenshot(member, 'member-work');
  await btn(member, 'Leave private session').click();
  await member.reload();
  await field(member, 'Search private work').fill('annotation');
  await btn(member, 'Hull research').click();
  await btn(member, /^Kingston upon Hull East/).waitFor();
  assert.equal(await search(member).inputValue(), 'Hull');
  const saved = db.prepare('SELECT state_json FROM private_scenarios').get();
  assert.ok(Object.values(JSON.parse(saved.state_json).filters).includes('9000'));
  await btn(member, 'Save research').click();
  assert.equal(await member.getByRole('textbox', { name: 'Notes (optional)' }).inputValue(), 'Private annotation');
  await field(member, 'Name').fill('Two Hull seats');
  await btn(member, 'Save changes').click();
  await btn(member, 'Done').click();
  await btn(member, 'Save research').click();
  await field(member, 'Name').fill('Second study');
  await btn(member, 'Save a copy').click();
  await btn(member, 'View saved work').click();
  await btn(member, 'Delete private item Second study').click();
  await btn(member, 'Delete permanently').click();
  await member.getByText('Private item deleted.').waitFor();
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM private_scenarios').get().n, 1);
  await btn(member, 'Two Hull seats').waitFor();
  for (const text of await privateData()) assert.doesNotMatch(text, /Hull|9000|Private annotation/i);
  console.log('PASS filtered private study, redaction, notes, reload, update, copy, delete');
}
async function revocation(member, row) {
  await btn(member, 'Account').click();
  await btn(member, 'Sign out').click();
  await field(member, 'Email address').fill(memberEmail);
  await field(member, 'Password').fill(password);
  await btn(member, 'Sign in with email and password').click();
  await btn(member, 'Open saved research').click();
  await btn(member, 'Two Hull seats').waitFor();
  await btn(row, 'Revoke').click();
  await row.getByText('No access', { exact: true }).waitFor();
  await member.reload();
  await member.getByText(/needs a pilot access grant/).waitFor();
  assert.equal(await btn(member, 'Two Hull seats').count(), 0);
  await btn(member, 'Explore elections').click();
  await member.getByText('28,809,340').waitFor();
  console.log('PASS logout, password sign-in, revocation, public results after revocation');
}

const errors = [];
let browser;
try {
  browser = await launchBrowser();
  const pages = await Promise.all([1440, 1280].map((width) =>
    browser.newPage({ viewport: { width, height: 950 }, reducedMotion: 'reduce' })));
  for (const page of pages) {
    page.setDefaultTimeout(9000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && ![401, 403].includes(res.status())) errors.push(res.status() + ' ' + new URL(res.url()).pathname);
    });
  }
  const [owner, member] = pages;
  try {
    const row = await access(owner, member);
    await study(member);
    await revocation(member, row);
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(errors);
    throw error;
  }
} finally {
  await browser?.close();
  await close();
  db.close();
}
