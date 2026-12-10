// Shared by every tool that drives the page: a static server, a headless Chromium on the RTX 4060, an assert that
// it really is the 4060 (a silent software fallback looks different and takes ten times as long), and teardown on
// every exit path so nothing is ever left running.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

export const GPU_ARGS = [
  '--use-angle=d3d11',
  '--use-gl=angle',
  '--enable-gpu',
  '--enable-gpu-rasterization',
  '--ignore-gpu-blocklist',
  '--force_high_performance_gpu',
  '--enable-unsafe-webgpu',
  '--autoplay-policy=no-user-gesture-required',
];

const closers = [];
let leaving = false;

export async function bye(code = 0, why) {
  if (leaving) return;
  leaving = true;
  if (why) console.error('[teardown]', why);
  for (const close of closers.splice(0).reverse()) {
    try { await Promise.race([close(), new Promise((r) => setTimeout(r, 5000))]); } catch {}
  }
  process.exit(code);
}
process.on('SIGINT', () => bye(130, 'interrupted'));
process.on('SIGTERM', () => bye(143, 'terminated'));
process.on('uncaughtException', (e) => bye(1, e));
process.on('unhandledRejection', (e) => bye(1, e));

export function onExit(fn) { closers.push(fn); }

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.wasm': 'application/wasm',
};

/** Static server for one folder. `routes` handles POSTs (used by the recorder to receive frames). */
export async function serve(root, routes = {}) {
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (routes[url.pathname]) return routes[url.pathname](req, res, url);
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (url.pathname.endsWith('/')) file = path.join(file, 'index.html');
    if (!path.resolve(file).startsWith(path.resolve(root))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  onExit(() => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }));
  return `http://127.0.0.1:${srv.address().port}`;
}

/** Launches headless Chromium. `channel: 'chromium'` is the new headless mode, which has the real GPU stack. */
export async function launch({ headless = true } = {}) {
  const browser = await chromium.launch({ headless, channel: 'chromium', args: GPU_ARGS });
  onExit(() => browser.close());
  return browser;
}

/** Prints the WebGPU adapter and refuses anything that is not the discrete GPU. */
export async function assertGPU(page) {
  const gpu = await page.evaluate(async () => {
    if (!navigator.gpu) return { error: 'navigator.gpu missing' };
    const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return { error: 'no adapter' };
    const i = a.info || {};
    return { vendor: i.vendor, architecture: i.architecture, description: i.description, fallback: !!(i.isFallbackAdapter ?? a.isFallbackAdapter) };
  });
  console.log('[gpu]', JSON.stringify(gpu));
  if (gpu.error || gpu.fallback || !/nvidia/i.test(gpu.vendor || '')) {
    throw new Error(`not running on the NVIDIA GPU: ${JSON.stringify(gpu)}`);
  }
  return gpu;
}

/** Collects console output; shader and WebGPU validation problems are fatal in captures. */
export function watchPage(page, { echo = false } = {}) {
  const errors = [];
  page.on('console', (m) => {
    const text = m.text();
    if (m.type() === 'error' || /WGSL|Invalid (ShaderModule|RenderPipeline|BindGroup|CommandBuffer|Texture|Buffer)|Error while parsing|GPUValidationError/i.test(text)) errors.push(text);
    if (echo || m.type() === 'error') console.log(`[page:${m.type()}]`, text.slice(0, 1600));
  });
  page.on('pageerror', (e) => { errors.push(String(e.stack || e)); console.log('[pageerror]', String(e.stack || e).slice(0, 2000)); });
  return errors;
}
