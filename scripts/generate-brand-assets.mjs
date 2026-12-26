// Draw the app icons and the social image from the same local mark, type,
// party colours and 650 boundary features as the explorer. No external tiles.
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { launchBrowser } from './test-support/browser.mjs';
import { partyInk } from '../src/lib/explorer.js';

const read = (file) => readFile('public/' + file, 'utf8');
const mark = (await read('parliament.svg')).trim();
const icon = mark.replace('0 0 42 26">', '-5 -13 52 52"><rect x="-5" y="-13" width="52" height="52" rx="10" fill="#ffffff"/>');
const font = await readFile('node_modules/@fontsource-variable/public-sans/files/public-sans-latin-wght-normal.woff2');
const features = JSON.parse(await read('data/boundaries/2024.geojson')).features;
const results = JSON.parse(await read('data/elections/2024.json')).results;
const colours = Object.fromEntries(results.map((seat) => [seat.id, partyInk(seat.partyGroup, seat.colour)]));
if (features.length !== 650 || new Set(features.map((f) => f.id)).size !== 650 ||
    features.some((f) => !colours[f.id])) throw new Error('The social card requires all 650 declared results and boundaries.');

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const capture = async (selector, path) => {
    const bytes = await page.locator(selector).screenshot({ path: 'public/' + path });
    console.log(path, createHash('sha256').update(bytes).digest('hex').slice(0, 16));
  };
  await writeFile('public/favicon.svg', icon + '\n');
  for (const [name, size, width] of [['icon-512', 512, 80], ['icon-192', 192, 80],
    ['icon-maskable-512', 512, 64], ['apple-touch-icon', 180, 75]]) {
    await page.setContent('<body style="margin:0"><div style="display:grid;place-items:center;width:' + size +
      'px;aspect-ratio:1"><main style="width:' + width + '%">' + mark + '</main></div>');
    await capture('div', 'icons/' + name + '.png');
  }
  await page.setContent(`<style>
    @font-face{font-family:Public;src:url(data:font/woff2;base64,${font.toString('base64')}) format('woff2');font-weight:100 900}
    body{margin:0;height:630px;overflow:hidden;display:flow-root;color:#162635;font-family:Public}
    canvas{position:absolute;right:0;top:0;width:535px;height:630px;background:#e4f0f4}
    main{margin:70px 62px} header{font-size:46px;letter-spacing:-2px;font-weight:820;display:flex;gap:16px;align-items:center}
    header svg{width:69px} h1{font-size:80px;letter-spacing:-4px;line-height:1.04;margin:80px 0 20px}
    h2{font-size:50px;letter-spacing:-2px;font-weight:600;margin:0;color:#096b64}
    p{font-size:22px;font-weight:500;color:#536475;position:absolute;bottom:45px}
    aside{position:absolute;bottom:26px;right:28px;color:#334859;font-size:16px;font-weight:570}
  </style><main><header>${mark}GennyTracks</header><h1>UK general<br>elections</h1><h2>2001–2024</h2>
    <p>Constituency results, maps and comparisons</p></main>
    <canvas width="1605" height="1890"></canvas><aside>2024 results</aside>`);
  await page.evaluate(async ({ features, colours }) => {
    await document.fonts.ready;
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.scale(3, 3);
    const project = ([lon, lat]) => [lon, 180 / Math.PI * Math.asinh(Math.tan(lat * Math.PI / 180))];
    const seats = features.map(({ id, geometry: { type, coordinates } }) => ({
      id, rings: (type === 'Polygon' ? coordinates : coordinates.flat()).map((ring) => ring.map(project)),
    }));
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const { rings } of seats) for (const ring of rings) for (const [x, y] of ring) {
      l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y);
    }
    const scale = Math.min(490 / (r - l), 570 / (t - b));
    ctx.lineWidth = 0.45; ctx.strokeStyle = 'white'; ctx.lineJoin = 'round';
    for (const { id, rings } of seats) {
      ctx.beginPath();
      for (const ring of rings) {
        ring.forEach(([x, y], n) => ctx[n ? 'lineTo' : 'moveTo'](
          267 + (x - (l + r) / 2) * scale, 311 - (y - (t + b) / 2) * scale));
        ctx.closePath();
      }
      ctx.fillStyle = colours[id];
      ctx.fill('evenodd'); ctx.stroke();
    }
  }, { features, colours });
  await capture('body', 'og-card.png');
} finally {
  await browser.close();
}
