// Water on the lens: a map of drops painted once, and when they are on the glass during the film.
import * as THREE from 'three/webgpu';
import { rng, smoothstep } from '../core/math.js';
import { SEA_SHIFT } from '../film/script.js';

/** rg = surface slope of the drop, b = glint on its edge, a = where there is water. */
export function dropTexture() {
  const w = 960, h = 540;
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([128, 128, 0, 0], i * 4);
  const r = rng(1203);
  const drop = (cx, cy, rx, ry, strength) => {
    for (let y = Math.max(0, Math.floor(cy - ry * 1.2)); y < Math.min(h, cy + ry * 1.2); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx * 1.2)); x < Math.min(w, cx + rx * 1.2); x++) {
        const nx = (x - cx) / rx, ny = (y - cy) / ry;
        const wob = 1 + Math.sin(Math.atan2(ny, nx) * 3 + cx) * 0.08;
        const d = Math.hypot(nx, ny) * wob;
        if (d >= 1) continue;
        const o = (y * w + x) * 4;
        const a = Math.min(1, (1 - d) * 3.5) * strength;
        if (a * 255 < data[o + 3]) continue;
        data[o] = 128 + nx * 127 * Math.min(1, d * 1.3);
        data[o + 1] = 128 + ny * 127 * Math.min(1, d * 1.3);
        data[o + 2] = Math.max(0, 1 - Math.abs(d - 0.72) * 7) * Math.max(0, ny) * 255;
        data[o + 3] = a * 255;
      }
    }
  };
  // a few larger ones toward the edges, many fine beads
  for (let i = 0; i < 11; i++) {
    const side = r() < 0.5 ? r() * 0.28 : 0.72 + r() * 0.28;
    const x = side * w, y = r() * h, size = 8 + r() * r() * 15;
    drop(x, y, size, size * (1 + r() * 0.35), 0.7 + r() * 0.2);
    if (r() < 0.55) for (let k = 1; k < 7; k++) drop(x + (r() - 0.5) * 4, y - size - k * size * 0.42, size * (0.34 - k * 0.032), size * 0.4, 0.45);
  }
  for (let i = 0; i < 130; i++) {
    const size = 1.4 + r() * r() * 5.5;
    drop(r() * w, r() * h, size, size * (0.9 + r() * 0.4), 0.45 + r() * 0.4);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// [hit time, strength, seconds to clear]
// a rock burst, the edge of the waterfall, the wave crest
const HITS = [[4.28, 1, 2.1], [17.3, 1, 3.2], [35.85 + SEA_SHIFT, 1, 2.6]];

export function dropsAt(t) {
  for (const [at, strength, life] of HITS) {
    const x = t - at;
    if (x >= 0 && x < life) {
      return { amount: strength * smoothstep(0, 0.06, x) * (1 - smoothstep(life * 0.4, life, x)), slide: x * x * 0.012 };
    }
  }
  return { amount: 0, slide: 0 };
}
