import assert from 'node:assert/strict';
import { copyFile, readFile } from 'node:fs/promises';
import { btn, checkWidth, field, launchBrowser, screenshot, serveBuild } from './test-support/browser.mjs';

const release = JSON.parse(await readFile('dist/data/research-release.json'));
const download = async (page, name) => {
  const [file] = await Promise.all([page.waitForEvent('download'), btn(page, name).click()]);
  return file.path();
};
async function readCsv(page, name) {
  const text = await readFile(await download(page, name), 'utf8');
  assert.ok(text.includes(release.releaseId), 'export must identify the release');
  return text.trim().split(/\r?\n/);
}
async function checkPng(page, output, maps, detailed = false) {
  const path = await download(page, 'Export comparison PNG');
  const png = await readFile(path);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.equal(width, 1600);
  if (detailed) assert.ok(height > 900, 'expected complete filtered table');
  else assert.equal(height, 900, 'expected a presentation slide');
  if (maps) assert.ok(png.length > 100_000, 'expected both boundary maps');
  if (output) await copyFile(path, output);
  console.log('PNG', width, height, png.length, 'bytes');
}
async function explore(page) {
  const search = field(page, 'Search constituencies, candidates or codes');
  await search.fill('Hull');
  await page.getByRole('heading', { name: '3 seats', exact: true }).waitFor();
  assert.equal(await page.getByRole('option', { name: /Kingston upon Hull/ }).count(), 3);
  await search.press('Escape');
  await field(page, 'Country or region').selectOption('Yorkshire and The Humber');
  await field(page, 'Winning party').selectOption('Labour');
  await btn(page, 'Filters').click();
  await field(page, 'Maximum majority in votes').fill('9000');
  await btn(page, 'Show 2 seats').click();
  await btn(page, 'Table').click();
  await btn(page, /^Kingston upon Hull East/).waitFor();
  await page.reload();
  await btn(page, /^Kingston upon Hull East/).waitFor();
  const csv = await readCsv(page, 'Export CSV');
  assert.equal(csv.length, 3);
  assert.match(csv.join(), /E14001313/);
  assert.match(csv.join(), /E14001315/);
  assert.doesNotMatch(csv.join(), /Solihull|E14001314/);
  await btn(page, /^Kingston upon Hull East/).click();
  await page.getByRole('heading', { name: 'Kingston upon Hull East', exact: true }).waitFor();
  const ballot = await readCsv(page, 'Download candidates CSV');
  assert.match(ballot.join(), /Karl Turner/);
  assert.match(ballot.join(), /E14001313/);
  await page.goBack();
  await btn(page, /^Kingston upon Hull East/).waitFor();
  assert.equal(await search.inputValue(), 'Hull');
  await btn(page, 'Clear all').click();
  await btn(page, 'Map').click();
  await field(page, 'Election').selectOption('2001');
  await page.getByText(/Party groups only/).waitFor();
  await field(page, 'Election').selectOption('2024');
  await page.getByText('28,809,340').waitFor();
}
async function compare(page, prefix) {
  await btn(page, 'Compare').click();
  const maps = () => page.waitForFunction(() =>
    document.querySelectorAll('.comparison-map-pair path.leaflet-interactive').length === 1300);
  await maps();
  await field(page, 'Area').selectOption('London');
  await btn(page, 'Vote share').click();
  assert.match(page.url(), /compareMeasure=votes/);
  await page.reload();
  await maps();
  assert.equal(await btn(page, 'Vote share').getAttribute('aria-pressed'), 'true');
  assert.equal(await field(page, 'Area').inputValue(), 'London');
  await btn(page, 'Seats').click();
  assert.doesNotMatch(page.url(), /compareMeasure=/);
  if (prefix === '/') await checkPng(page, process.env.GENNY_SMOKE_PNG_MATCHED_PATH, true);
  await btn(page, 'Matched seats').click();
  await field(page, 'Winner changes only').uncheck();
  await field(page, 'Search matched seats').fill('Hendon');
  await btn(page, 'Hendon').waitFor();
  assert.match(page.url(), /compareArea=London/);
  assert.match(page.url(), /compareQuery=Hendon/);
  if (prefix === '/') await checkPng(page, process.env.GENNY_SMOKE_PNG_DETAIL_PATH, true, true);
  const csv = await readCsv(page, 'Matched seats CSV');
  assert.equal(csv.length, 2);
  assert.match(csv[1], /Hendon/);
  assert.match(csv[0], /selected_source/);
  assert.match(csv[1], /"declared","notional"/);
  const shared = page.url();
  await page.reload();
  await btn(page, 'Hendon').waitFor();
  assert.equal(page.url(), shared);
  await field(page, 'Include Hendon in briefing').check();
  await btn(page, 'Briefing (1)').click();
  await field(page, 'Find a constituency').fill('Boston and Skegness');
  await btn(page, /Boston and Skegness.*Add/).click();
  await field(page, 'Research question').fill('How did the two results differ?');
  const pack = await readFile(await download(page, 'Download sourced brief'), 'utf8');
  for (const text of ['Hendon', 'Boston and Skegness', 'How did the two results differ?', release.releaseId]) {
    assert.ok(pack.includes(text), 'brief should include ' + text);
  }
  assert.ok(!decodeURIComponent(page.url()).includes('differ'), 'draft text stays out of the replay');
  assert.equal((await readCsv(page, 'Selected seats CSV')).length, 3);
  await btn(page, 'Save briefing').click();
  await field(page, 'Name').fill('London and Lincolnshire');
  await page.getByRole('textbox', { name: 'Notes (optional)' }).fill('Editorial note');
  await btn(page, 'Save on this device').click();
  await btn(page, 'View saved work').click();
  await btn(page, 'London and Lincolnshire').waitFor();
  await page.reload();
  await btn(page, 'London and Lincolnshire').click();
  const draft = page.getByRole('textbox', { name: 'Research question' });
  assert.equal(await draft.inputValue(), 'How did the two results differ?');
  const reopened = await readFile(await download(page, 'Download sourced brief'), 'utf8');
  assert.match(reopened, /How did the two results differ\?/);
  assert.doesNotMatch(reopened, /Editorial note/);
  assert.doesNotMatch(decodeURIComponent(page.url()), /differ|Editorial|Lincolnshire/);
  assert.match(page.url(), /compareArea=London/);
  await btn(page, 'Hendon').click();
  await page.getByRole('heading', { name: 'Hendon', exact: true }).waitFor();
  await page.goBack();
  await field(page, 'Compare with').selectOption('2001');
  await page.getByText(/Individual seats cannot be matched/).waitFor();
  assert.equal(await btn(page, 'Matched seats').count(), 0);
  const totals = await readCsv(page, 'Party totals CSV');
  assert.match(totals[0], /seat_delta/);
  assert.doesNotMatch(totals[0], /winner_changed/);
  if (prefix === '/') await checkPng(page, process.env.GENNY_SMOKE_PNG_CROSS_BOUNDARY_PATH);
  await page.setViewportSize({ width: 390, height: 844 });
  await field(page, 'Compare with').selectOption('2019-notional-2024');
  await btn(page, 'Briefing (2)').waitFor();
  await btn(page, 'Overview').click();
  await maps();
  await checkWidth(page);
  await screenshot(page, 'comparison-mobile');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await checkWidth(page);
  await screenshot(page, 'comparison-desktop');
}

// Optional public Pages deployment. Only browser-local saves and GET requests
// are used here. Account writes belong to the disposable SQLite journey.
const deployment = process.env.GENNY_SMOKE_ORIGIN;
const { base, close } = deployment
  ? { base: new URL(deployment).origin, close() {} }
  : await serveBuild();
let browser;
try {
  browser = await launchBrowser();
  for (const prefix of deployment ? ['/'] : ['/', '/gennytracks/']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(deployment ? 45000 : 16000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (res) => {
      if (res.status() >= 400 && !res.url().includes('/api/')) errors.push(res.status() + ' ' + res.url());
    });
    try {
      await page.goto(base + prefix);
      await page.getByText('28,809,340').waitFor();
      if (prefix === '/') await explore(page);
      await compare(page, prefix);
      assert.deepEqual(errors, []);
      console.log('PASS', prefix, 'maps, area/search filters, ballot, briefing, exports, replay, incompatible boundaries, mobile layout');
    } catch (error) {
      console.error(errors, page.url().slice(0, 250), (await page.locator('body').innerText()).slice(0, 750));
      await screenshot(page, 'smoke-failure').catch(() => {});
      throw error;
    } finally { await page.close(); }
  }
} finally {
  await browser?.close();
  await close();
}
