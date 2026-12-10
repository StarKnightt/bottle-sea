// Tiling noise textures, made once at load: a 3D one for clouds and rock, a 2D one for foam, surfaces and wood.
import * as THREE from 'three/webgpu';
import { wgslFn, screenCoordinate } from 'three/tsl';
import { makePass, runPass, makeTarget } from './gpu.js';
import { rng } from './math.js';

/** RGBA: r = billowy perlin-worley, g = worley detail, b = soft fbm, a = finer fbm. CPU: tiny and one-off. */
export function makeNoise3D(size = 64) {
  const r = rng(91);
  const lattice = new Float32Array(32 * 32 * 32 * 3);
  for (let i = 0; i < lattice.length; i++) lattice[i] = r();
  const wrap = (i, p) => ((i % p) + p) % p;
  const idx = (x, y, z, p, c) => ((wrap(z, p) * 32 + wrap(y, p)) * 32 + wrap(x, p)) * 3 + c;

  const value = (x, y, z, p) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let u = x - xi, v = y - yi, w = z - zi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const g = (a, b, c) => lattice[idx(xi + a, yi + b, zi + c, p, 0)];
    const x1 = g(0, 0, 0) + (g(1, 0, 0) - g(0, 0, 0)) * u;
    const x2 = g(0, 1, 0) + (g(1, 1, 0) - g(0, 1, 0)) * u;
    const x3 = g(0, 0, 1) + (g(1, 0, 1) - g(0, 0, 1)) * u;
    const x4 = g(0, 1, 1) + (g(1, 1, 1) - g(0, 1, 1)) * u;
    const y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
    return y1 + (y2 - y1) * w;
  };

  const worley = (x, y, z, p) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let best = 9;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = idx(xi + a, yi + b, zi + c, p, 0);
      const dx = xi + a + lattice[k] - x, dy = yi + b + lattice[k + 1] - y, dz = zi + c + lattice[k + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };

  const data = new Uint8Array(size * size * size * 4);
  let o = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size, v = y / size, w = z / size;
        const fbm = value(u * 4, v * 4, w * 4, 4) * 0.55 + value(u * 8, v * 8, w * 8, 8) * 0.3
          + value(u * 16, v * 16, w * 16, 16) * 0.15;
        const w1 = worley(u * 4, v * 4, w * 4, 4), w2 = worley(u * 8, v * 8, w * 8, 8), w3 = worley(u * 16, v * 16, w * 16, 16);
        const wf = w1 * 0.6 + w2 * 0.28 + w3 * 0.12;
        const billow = Math.max(0, Math.min(1, (fbm - (1 - wf) * 0.75) / (1 - (1 - wf) * 0.75) * 1.25));
        const fine = value(u * 16 + 3.7, v * 16 + 1.1, w * 16 + 9.3, 16) * 0.6 + value(u * 32, v * 32, w * 32, 32) * 0.4;
        data[o++] = billow * 255;
        data[o++] = (w2 * 0.6 + w3 * 0.4) * 255;
        data[o++] = fbm * 255;
        data[o++] = fine * 255;
      }
    }
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const gen2D = wgslFn(/* wgsl */`
fn noise2Gen(p: vec2f, size: f32) -> vec4f {
  let uv = p / size;
  let r = pfbm(uv, 6.0, 6);
  let g = pridge(uv + vec2f(0.19, 0.53), 5.0, 5);
  let b = pworley(uv, 22.0);
  let a = pfbm(uv + vec2f(0.37, 0.11), 40.0, 4);
  return vec4f(r, g, b, a);
}
fn phash(c: vec2f, per: f32) -> vec2f {
  let w = c - floor(c / per) * per;
  var q = fract(vec3f(w.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
fn pvalue(uv: vec2f, per: f32) -> f32 {
  let p = uv * per;
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = phash(i, per).x;
  let b = phash(i + vec2f(1.0, 0.0), per).x;
  let c = phash(i + vec2f(0.0, 1.0), per).x;
  let d = phash(i + vec2f(1.0, 1.0), per).x;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn pfbm(uv: vec2f, per: f32, oct: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var f = per;
  var n = 0.0;
  for (var i = 0; i < oct; i++) {
    s += a * pvalue(uv, f);
    n += a;
    a *= 0.55;
    f *= 2.0;
  }
  return s / n;
}
fn pridge(uv: vec2f, per: f32, oct: i32) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var f = per;
  var n = 0.0;
  for (var i = 0; i < oct; i++) {
    let v = 1.0 - abs(pvalue(uv, f) * 2.0 - 1.0);
    s += a * v * v;
    n += a;
    a *= 0.55;
    f *= 2.0;
  }
  return s / n;
}
fn pworley(uv: vec2f, per: f32) -> f32 {
  let p = uv * per + vec2f(pvalue(uv, per * 2.0), pvalue(uv + vec2f(0.5), per * 2.0)) * 0.7;
  let i = floor(p);
  var f1 = 9.0;
  var f2 = 9.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = i + vec2f(f32(x), f32(y));
      let d = length(c + phash(c, per) - p);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return clamp(f2 - f1, 0.0, 1.0);
}
`);

const genFoam = wgslFn(/* wgsl */`
fn foamGen(p: vec2f, size: f32) -> vec4f {
  let uv = p / size;
  let warp = vec2f(pfbm(uv, 7.0, 4), pfbm(uv + vec2f(0.43, 0.71), 7.0, 4)) - 0.5;
  // lace: nets of bubbles at three sizes, torn by finer noise
  let a = netLines(uv + warp * 0.13, 7.0, 0.42);
  let b = netLines(uv + warp * 0.09 + vec2f(0.31, 0.17), 17.0, 0.4);
  let c = netLines(uv + warp * 0.05 + vec2f(0.63, 0.55), 43.0, 0.45);
  let grit = pfbm(uv + warp * 0.05, 48.0, 3);
  let lace = clamp(a * 0.5 + b * 0.36 + c * 0.24 + (grit - 0.5) * 0.7, 0.0, 1.0);
  // long ragged drifts
  let drift = pfbm(uv + warp * 0.55, 5.0, 6);
  let bubbles = bubbleDots(uv + warp * 0.03, 95.0) * 0.65 + bubbleDots(uv + vec2f(0.4, 0.2), 58.0) * 0.35;
  return vec4f(lace, smoothstep(0.28, 0.72, drift), bubbles, grit);
}
fn cellPair(uv: vec2f, per: f32) -> vec2f {
  let p = uv * per;
  let i = floor(p);
  var f1 = 9.0;
  var f2 = 9.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let c = i + vec2f(f32(x), f32(y));
      let d = length(c + phash(c, per) - p);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return vec2f(f1, f2);
}
fn netLines(uv: vec2f, per: f32, width: f32) -> f32 {
  let d = cellPair(uv, per);
  return 1.0 - smoothstep(0.0, width, d.y - d.x);
}
fn bubbleDots(uv: vec2f, per: f32) -> f32 {
  let d = cellPair(uv, per);
  return 1.0 - smoothstep(0.18, 0.42, d.x);
}
`, [gen2D]);

/** RGBA: r = bubble lace, g = ragged drifts, b = round bubbles, a = grit. */
export function makeFoamTexture(renderer, size = 1024) {
  const rt = makeTarget(size, size, { type: THREE.UnsignedByteType, mips: true, wrap: THREE.RepeatWrapping, aniso: 8 });
  runPass(renderer, makePass(genFoam({ p: screenCoordinate.xy, size })), rt);
  renderer.setRenderTarget(null);
  return rt.texture;
}

/** RGBA: r = fbm, g = ridged, b = cell borders (low on the lines), a = fine fbm. */
export function makeNoise2D(renderer, size = 1024) {
  const rt = makeTarget(size, size, { type: THREE.UnsignedByteType, mips: true, wrap: THREE.RepeatWrapping, aniso: 8 });
  runPass(renderer, makePass(gen2D({ p: screenCoordinate.xy, size })), rt);
  renderer.setRenderTarget(null);
  return rt.texture;
}
