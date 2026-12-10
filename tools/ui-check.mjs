// Use the page the way a visitor does and save what they would see, desktop then phone.
//   node tools/ui-check.mjs [--nobuild]
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import { serve, launch, assertGPU, watchPage, bye } from './lib/browser.mjs';

const out = path.resolve('.shots');
fs.mkdirSync(out, { recursive: true });
if (!process.argv.includes('--nobuild')) await build({ logLevel: 'error' });
const base = await serve(path.resolve('dist'));
const browser = await launch();
const shot = (page, name) => page.screenshot({ path: path.join(out, `ui-${name}.png`) });
const wait = (page, ms) => page.waitForTimeout(ms);
let failed = false;

async function visit(label, context) {
  const page = await context.newPage();
  const errors = watchPage(page);
  await page.goto(`${base}/?nostar`);
  await assertGPU(page);
  await wait(page, 400);
  await shot(page, `${label}-1-loading`);
  await page.waitForSelector('#start:not([hidden])', { timeout: 180000 });
  await wait(page, 2500);
  await shot(page, `${label}-2-start`);
  await page.click('#play');
  await wait(page, 5000);
  await page.mouse.move(200, 200);
  await wait(page, 600);
  await shot(page, `${label}-3-film`);
  console.log(`[${label}] film clock`, await page.textContent('#clock'));
  await page.click('#tofree');
  await wait(page, 1500);
  await shot(page, `${label}-4-free`);
  await page.keyboard.down('KeyW');
  await wait(page, 2500);
  await page.keyboard.up('KeyW');
  await wait(page, 600);
  await shot(page, `${label}-5-flown`);
  const rate = await page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    const start = performance.now();
    const tick = () => (++n < 120 ? requestAnimationFrame(tick) : resolve((performance.now() - start) / n));
    requestAnimationFrame(tick);
  }));
  console.log(`[${label}] free flight ${rate.toFixed(1)} ms per frame, canvas`, await page.evaluate(() => `${document.getElementById('view').width}x${document.getElementById('view').height}`));
  await page.click('#pull');
  await wait(page, 12000);
  await shot(page, `${label}-6-windowsill`);
  await page.click('#pull');
  await wait(page, 12000);
  await shot(page, `${label}-7-dived`);
  if (errors.length) {
    failed = true;
    console.log(`[${label}] ERRORS:\n` + [...new Set(errors)].slice(0, 6).join('\n---\n').slice(0, 5000));
  }
  await context.close();
}

await visit('desk', await browser.newContext({ viewport: { width: 1280, height: 720 } }));
await visit('phone', await browser.newContext({
  viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
}));
await bye(failed ? 1 : 0);
