// Render the soundtrack exactly as the page does, save it, and report its loudness over the length of the film.
//   node tools/audio-check.mjs [--nobuild]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { build } from 'vite';
import { serve, launch, assertGPU, watchPage, bye } from './lib/browser.mjs';

const out = path.resolve('.shots');
fs.mkdirSync(out, { recursive: true });
if (!process.argv.includes('--nobuild')) await build({ logLevel: 'error' });
const base = await serve(path.resolve('dist'));
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const errors = watchPage(page);
await page.goto(`${base}/?hud=0&t=0&q=low`);
await assertGPU(page);
await page.waitForFunction(() => window.__bs?.ready || window.__bsError, null, { timeout: 180000 });
const started = Date.now();
const b64 = await page.evaluate(async () => {
  const bytes = await window.__bs.soundtrack();
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(',')[1]);
    r.readAsDataURL(new Blob([bytes]));
  });
});
const wav = path.join(out, 'soundtrack.wav');
fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
console.log(`[audio] rendered in ${((Date.now() - started) / 1000).toFixed(1)} s`);
if (errors.length) await bye(1, errors.join('\n'));

const whole = spawnSync('ffmpeg', ['-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
console.log(whole.slice(whole.lastIndexOf('Summary:')).trim());
for (let t = 0; t < 89; t += 5) {
  const r = spawnSync('ffmpeg', ['-ss', String(t), '-t', '5', '-i', wav, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const mean = r.match(/mean_volume: (\S+)/)?.[1], max = r.match(/max_volume: (\S+)/)?.[1];
  console.log(`${String(t).padStart(3)}-${t + 5} s  mean ${mean} dB  max ${max} dB`);
}
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-lavfi', 'showspectrumpic=s=1600x500:legend=1:scale=log:fscale=log', path.join(out, 'soundtrack.png')]);
await bye(0);
