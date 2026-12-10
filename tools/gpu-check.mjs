// Prints the GPU headless Chromium gets. Fails if it is not the NVIDIA card.
import { serve, launch, assertGPU, bye } from './lib/browser.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpuchk-'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>gpu</title>');
const base = await serve(dir);
const browser = await launch();
const page = await browser.newPage();
await page.goto(base + '/');
await assertGPU(page);
const gl = await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); const d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
console.log('[webgl]', gl);
const lim = await page.evaluate(async () => { const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }); return { features: [...a.features], maxTex: a.limits.maxTextureDimension2D, maxBuf: a.limits.maxStorageBufferBindingSize, format: navigator.gpu.getPreferredCanvasFormat() }; });
console.log(JSON.stringify(lim));
fs.rmSync(dir, { recursive: true, force: true });
await bye(0);
