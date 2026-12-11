// Renders the film frame by frame on the GPU, encodes it with NVENC and lays the page's own soundtrack under it.
//   node tools/record.mjs                        the whole film -> media/bottle-sea-film.mp4, -x.mp4 and -master.mp4
//   node tools/record.mjs --from 10 --to 13      a short test -> .record/test.mp4
//   node tools/record.mjs --stills 0.45,11.2     stills through the same pipeline -> .record/still-*.png
//   options: --samples 4  --scale 2  --nobuild  --fresh
// Frames are drawn at --scale times 1920x1080. ffmpeg shrinks them with lanczos and then sharpens: the page's own
// sharpening works one drawn pixel wide, which is too fine to survive the shrink.
// The film is encoded in 10 s segments under .record/. Finished segments are kept, so if the run is cut off,
// running it again carries on from where it stopped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { build } from 'vite';
import { serve, launch, assertGPU, watchPage, onExit, bye } from './lib/browser.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const W = 1920, H = 1080, FPS = 60, SEGMENT = 600;
const samples = Number(opt('samples', 4));
const scale = Number(opt('scale', 2));
const RW = W * scale, RH = H * scale; // the size frames come out of the page
const shrink = `scale=${W}:${H}:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp:out_color_matrix=bt709:out_range=tv`;
const sharpen = 'unsharp=3:3:0.9:3:3:0'; // brightness only, so edges get crisper without colour fringes
const stills = opt('stills') ? String(opt('stills')).split(',').map(Number) : null;
const isTest = opt('from') !== undefined || opt('to') !== undefined;
const work = path.resolve('.record');
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync('media', { recursive: true });
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}

if (!opt('nobuild', false)) await build({ logLevel: 'error' });

// the encoder the incoming frames are being written to
let encoder = null;
onExit(() => { encoder?.proc.kill(); });
function encode(outArgs) {
  const proc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${RW}x${RH}`, '-r', String(FPS), '-i', '-', ...outArgs], {
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  const done = new Promise((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`))));
  });
  proc.stdin.on('error', () => {});
  return { proc, done };
}

const receive = (req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const buf = Buffer.concat(chunks);
    if (buf.length !== RW * RH * 4 || !encoder) { res.writeHead(400); return res.end(`bad frame: ${buf.length} bytes`); }
    // answer only once the encoder has taken it, so frames never pile up in memory
    encoder.proc.stdin.write(buf, (err) => { res.writeHead(err ? 500 : 200); res.end(err ? String(err) : 'ok'); });
  });
};

const base = await serve(path.resolve('dist'), { '/frame': receive });
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = watchPage(page);
await page.goto(`${base}/?hud=0&q=film&t=0`);
await assertGPU(page);
await page.waitForFunction(() => window.__bs?.ready || window.__bsError, null, { timeout: 600000 });
const failed = await page.evaluate(() => window.__bsError);
if (failed) await bye(1, failed);
const length = await page.evaluate(() => window.__bs.length);

const render = (frames, warm) => page.evaluate(async ({ frames, warm, o, fps }) => {
  // the first draw after a jump in time can still hold the previous moment's shadows
  if (warm) await window.__bs.record(frames[0] / fps, o);
  for (const i of frames) {
    const pixels = await window.__bs.record(i / fps, o);
    const r = await fetch('/frame', { method: 'POST', body: pixels });
    if (!r.ok) throw new Error(`frame ${i}: ${await r.text()}`);
  }
}, { frames, warm, o: { width: RW, height: RH, scale: 1, samples }, fps: FPS });

const check = async () => { if (errors.length) await bye(1, errors.join('\n')); };

// BT.709 on the way to YUV, and tagged as such, or players shift the colours
const tag = 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709';
const bt709 = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'];
const toYUV = ['-vf', `${shrink},format=yuv420p,${sharpen},${tag}`, ...bt709];
const master = ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-cq', '16', '-b:v', '0', '-maxrate', '90M', '-bufsize', '180M'];

async function renderRange(first, last, file) {
  const part = `${file}.part.mp4`;
  encoder = encode([...toYUV, ...master, part]);
  for (let i = first; i < last; i += 60) {
    const frames = Array.from({ length: Math.min(60, last - i) }, (_, k) => i + k);
    const started = Date.now();
    await render(frames, i === first);
    await check();
    const per = (Date.now() - started) / frames.length;
    console.log(`[record] frame ${i + frames.length}/${last}  ${per.toFixed(0)} ms/frame`);
  }
  encoder.proc.stdin.end();
  await encoder.done;
  encoder = null;
  fs.renameSync(part, file);
}

if (stills) {
  for (const t of stills) {
    const file = path.join(work, `still-${String(t).replace('.', '_')}.png`);
    encoder = encode(['-vf', `${shrink},format=yuv444p,${sharpen},scale=in_color_matrix=bt709:in_range=tv,format=rgb24`, '-frames:v', '1', file]);
    await render([Math.round(t * FPS)], true);
    await check();
    encoder.proc.stdin.end();
    await encoder.done;
    encoder = null;
    console.log('saved', path.relative('.', file));
  }
  await bye(0);
}

async function soundtrack() {
  const file = path.join(work, 'soundtrack.wav');
  const b64 = await page.evaluate(async () => {
    const bytes = await window.__bs.soundtrack();
    return new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.split(',')[1]);
      r.readAsDataURL(new Blob([bytes]));
    });
  });
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return file;
}

const run = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: 'inherit' });

if (isTest) {
  const from = Number(opt('from', 0)), to = Number(opt('to', from + 3));
  const video = path.join(work, 'test-video.mp4');
  await renderRange(Math.round(from * FPS), Math.round(to * FPS), video);
  const wav = await soundtrack();
  run(['-i', video, '-ss', String(from), '-t', String(to - from), '-i', wav, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', path.join(work, 'test.mp4')]);
  console.log('saved .record/test.mp4');
  await bye(0);
}

// segments are only good for the exact build and settings that made them
const stamp = crypto.createHash('sha1').update(fs.readFileSync('dist/index.html')).update(`${samples}/${scale}/${toYUV.join(' ')}`).digest('hex');
const stampFile = path.join(work, 'build.txt');
const segDir = path.join(work, 'segments');
if (opt('fresh', false) || !fs.existsSync(stampFile) || fs.readFileSync(stampFile, 'utf8') !== stamp) fs.rmSync(segDir, { recursive: true, force: true });
fs.mkdirSync(segDir, { recursive: true });
fs.writeFileSync(stampFile, stamp);

const total = Math.round(length * FPS);
const files = [];
const began = Date.now();
for (let first = 0; first < total; first += SEGMENT) {
  const file = path.join(segDir, `seg-${String(first / SEGMENT).padStart(2, '0')}.mp4`);
  files.push(file);
  if (fs.existsSync(file)) { console.log(`[record] keeping ${path.basename(file)}`); continue; }
  await renderRange(first, Math.min(total, first + SEGMENT), file);
  console.log(`[record] ${path.basename(file)} done, ${((Date.now() - began) / 60000).toFixed(1)} min so far`);
}

const list = path.join(work, 'segments.txt');
fs.writeFileSync(list, files.map((f) => `file '${f.replaceAll('\\', '/')}'`).join('\n'));
const joined = path.join(work, 'joined.mp4');
run(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', joined]);
const wav = await soundtrack();
const audio = ['-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart'];
// the copy for posting to X, which re-encodes whatever it is given, so it gets plenty of bits to start from. Held to
// a bitrate: asking for a quality level (-cq 17) ran to 51 Mbps, past X's 512 MB upload limit.
run(['-hwaccel', 'cuda', '-i', joined, '-i', wav, '-vf', tag, '-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-profile:v', 'high',
  '-rc', 'vbr', '-multipass', 'fullres', '-b:v', '38M', '-maxrate', '55M', '-bufsize', '110M', '-spatial-aq', '1', '-temporal-aq', '1',
  '-pix_fmt', 'yuv420p', ...bt709,
  '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', 'media/bottle-sea-film-x.mp4']);
// the full-quality master stays on this machine; the copy in the repo is sized to fit under GitHub's 100 MB
run(['-i', joined, '-i', wav, '-c:v', 'copy', ...audio, 'media/bottle-sea-film-master.mp4']);
const kbps = Math.floor((88 * 8192) / length) - 200;
run(['-hwaccel', 'cuda', '-i', joined, '-i', wav, '-vf', tag, '-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-multipass', 'fullres',
  '-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.7)}k`, '-bufsize', `${kbps * 3}k`, '-spatial-aq', '1', '-temporal-aq', '1',
  '-rc-lookahead', '32', '-bf', '3', '-pix_fmt', 'yuv420p', ...bt709,
  ...audio, 'media/bottle-sea-film.mp4']);
const mb = (f) => (fs.statSync(f).size / 1048576).toFixed(1);
console.log(`[record] done in ${((Date.now() - began) / 60000).toFixed(1)} min`);
console.log(`media/bottle-sea-film.mp4 ${mb('media/bottle-sea-film.mp4')} MB, x ${mb('media/bottle-sea-film-x.mp4')} MB, master ${mb('media/bottle-sea-film-master.mp4')} MB`);
await bye(0);
