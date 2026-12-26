import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

// Pass an absolute Playwright module entry with GENNY_PLAYWRIGHT_MODULE when
// using a shared browser-test runtime; otherwise install Playwright locally.
const playwright = await import(process.env.GENNY_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.GENNY_PLAYWRIGHT_MODULE).href : 'playwright');
const { chromium } = playwright.default || playwright;
const root = resolve('dist');
const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.geojson': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

export async function launchBrowser() {
  if (process.env.GENNY_CHROMIUM_PATH) return chromium.launch({ executablePath: process.env.GENNY_CHROMIUM_PATH });
  try { return await chromium.launch({ headless: true }); }
  catch { return chromium.launch({ channel: 'msedge', headless: true }); }
}

export async function serveBuild(api) {
  const server = createServer(async (req, res) => {
    if (req.url.startsWith('/api/')) {
      if (api) {
        try { return await api(req, res); }
        catch (error) { console.error(error); res.writeHead(500).end(); return; }
      }
      res.writeHead(401, { 'Content-Type': 'application/json' }).end('{"authenticated":false}');
      return;
    }
    try {
      let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/^\/gennytracks(?=\/)/, '');
      if (pathname.endsWith('/')) pathname += 'index.html';
      const file = resolve(root, '.' + pathname);
      if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
      const data = await readFile(file);
      res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { base: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((done) => server.close(done)) };
}

export const btn = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
export const field = (page, name) => page.getByLabel(name, { exact: true });
export const checkWidth = async (page) => {
  const overflow = await page.evaluate(() => [...document.querySelectorAll('html,.app,.tool-shell,.tool-page,main')]
    .filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.nodeName));
  assert.deepEqual(overflow, [], 'page must not scroll horizontally');
};
export const screenshot = async (page, name) => {
  if (process.env.GENNY_SMOKE_SCREENSHOTS) {
    await page.screenshot({ path: resolve(process.env.GENNY_SMOKE_SCREENSHOTS, name + '.png') });
  }
};
