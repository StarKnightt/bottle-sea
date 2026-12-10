// Build, serve, and run world-check against the reference photos.   node tools/check.mjs
import path from 'node:path';
import { build } from 'vite';
import { serve } from './lib/browser.mjs';

await build({ logLevel: 'error' });
const base = await serve(path.resolve('dist'));
process.argv.push('--url', `${base}/?hud=0&cam=hero`, '--refs', 'refs', '--out', '.world-check', '--wait', '90000');
await import('./world-check.mjs');
