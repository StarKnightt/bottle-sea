// GitHub Pages serves the repository root, so the built single file is copied there. Fails if the page would load
// code from anywhere but itself.
import fs from 'node:fs';

const html = fs.readFileSync('dist/index.html', 'utf8');
const outside = html.match(/<(script|link)\b[^>]*\b(src|href)=["']https?:\/\/[^"']+/i);
if (outside) {
  console.error('the page references something outside itself:', outside[0]);
  process.exit(1);
}
fs.writeFileSync('index.html', html);
fs.writeFileSync('.nojekyll', '');
console.log(`index.html written, ${(Buffer.byteLength(html) / 1048576).toFixed(2)} MB, one self-contained file`);
