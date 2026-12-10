// Build, open the page on the 4060, and save frames of the film at given times.
//   node tools/shot.mjs --t 0.5,8,17 [--name look] [--size 1280x720] [--q high] [--nobuild] [--bench]
//   [--shutter 0]  freeze motion blur     [--cams "x,y,z,lx,ly,lz,fov;..."]  inspect from free viewpoints at the first --t
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { build } from 'vite';
import { serve, launch, assertGPU, watchPage, bye } from './lib/browser.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const times = String(arg('t', '0.5')).split(',').map(Number);
const name = arg('name', 'shot');
const [width, height] = String(arg('size', '1280x720')).split('x').map(Number);
const q = arg('q', 'high');
const out = path.resolve('.shots');
fs.mkdirSync(out, { recursive: true });

if (!arg('nobuild', false)) await build({ logLevel: 'error' });
const base = await serve(path.resolve('dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = watchPage(page, { echo: !!arg('log', false) });
await page.goto(`${base}/?hud=0&q=${q}&t=${times[0]}`);
await assertGPU(page);
const started = Date.now();
await page.waitForFunction(() => window.__bs?.ready || window.__bsError, null, { timeout: 180000 });
const fail = await page.evaluate(() => window.__bsError);
if (fail) await bye(1, fail);
console.log(`[load] ${((Date.now() - started) / 1000).toFixed(1)} s`);

const files = [];
const shutter = arg('shutter', null);
const cams = arg('cams', null);
const jobs = cams
  ? String(cams).split(';').map((c, i) => ({ t: times[0], cam: c.split(',').map(Number), tag: `cam${i}` }))
  : times.map((t) => ({ t, cam: null, tag: String(t).replace('.', '_') }));
for (const { t, cam, tag } of jobs) {
  await page.evaluate(([t, o]) => window.__bs.frame(t, o), [t, {
    ...(cam ? { cam, shutter: 0 } : {}), ...(shutter === null ? {} : { shutter: Number(shutter) }),
  }]);
  const file = path.join(out, `${name}-${tag}.png`);
  await page.screenshot({ path: file });
  files.push(file);
  console.log('saved', path.relative(process.cwd(), file));
  if (errors.length) break;
}
if (arg('bench', false)) {
  for (const t of times) {
    const ms = await page.evaluate((t) => window.__bs.bench(t, 60), t);
    console.log(`[bench] t=${t}: ${ms.toFixed(1)} ms/frame at ${width}x${height} (${q})`);
  }
}
if (files.length > 1) {
  const cols = files.length <= 4 ? 2 : 3;
  const sheet = path.join(out, `${name}-sheet.jpg`);
  const inputs = files.flatMap((f) => ['-i', f]);
  const w = 640, h = Math.round((640 * height) / width);
  const scaled = files.map((_, i) => `[${i}:v]scale=${w}:${h}[v${i}]`).join(';');
  const layout = files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join('|');
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex',
    `${scaled};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${layout}:fill=black`,
    '-frames:v', '1', '-q:v', '3', sheet]);
  console.log('sheet', path.relative(process.cwd(), sheet));
}
if (errors.length) {
  console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 6).join('\n---\n').slice(0, 6000));
  await bye(1);
}
await bye(0);
