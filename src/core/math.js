// Small math kit shared by the page and the workers (no three.js here, so workers stay light).
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smoother = (t) => { t = clamp(t); return t * t * t * (t * (t * 6 - 15) + 10); };

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let v = Math.imul(s ^ (s >>> 15), s | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- value noise ----------
const PERM = new Uint8Array(512);
const VAL = new Float32Array(256);
{
  const r = rng(1337);
  for (let i = 0; i < 256; i++) { PERM[i] = i; VAL[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = PERM[i]; PERM[i] = PERM[j]; PERM[j] = t; }
  for (let i = 0; i < 256; i++) PERM[256 + i] = PERM[i];
}

/** 3D value noise in 0..1. `sharp` > 0 pushes it toward flat blocks with quick steps (jointed rock). */
export function noise3(x, y, z, sharp = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  if (sharp > 0) {
    const k = 1 / (1 - sharp);
    u = clamp((u - 0.5) * k + 0.5); v = clamp((v - 0.5) * k + 0.5); w = clamp((w - 0.5) * k + 0.5);
  }
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const AA = PERM[A] + Z, AB = PERM[A + 1] + Z, BA = PERM[B] + Z, BB = PERM[B + 1] + Z;
  const a = VAL[PERM[AA]], b = VAL[PERM[BA]], c = VAL[PERM[AB]], d = VAL[PERM[BB]];
  const e = VAL[PERM[AA + 1]], f = VAL[PERM[BA + 1]], g = VAL[PERM[AB + 1]], h = VAL[PERM[BB + 1]];
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u, x3 = e + (f - e) * u, x4 = g + (h - g) * u;
  const y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
  return y1 + (y2 - y1) * w;
}

export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const X = xi & 255, Y = yi & 255;
  const a = VAL[PERM[PERM[X] + Y]], b = VAL[PERM[PERM[X + 1] + Y]];
  const c = VAL[PERM[PERM[X] + Y + 1]], d = VAL[PERM[PERM[X + 1] + Y + 1]];
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u;
  return x1 + (x2 - x1) * v;
}

export function fbm2(x, y, oct = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}

export function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

/** Catmull-Rom style cubic Hermite through keys [[t, v...]], with tangents that respect uneven key spacing. */
export function spline(keys, t, width) {
  const n = keys.length;
  const out = new Array(width);
  if (t <= keys[0][0]) { for (let k = 0; k < width; k++) out[k] = keys[0][k + 1]; return out; }
  if (t >= keys[n - 1][0]) { for (let k = 0; k < width; k++) out[k] = keys[n - 1][k + 1]; return out; }
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const p1 = keys[i], p2 = keys[i + 1], p0 = keys[i - 1] || p1, p3 = keys[i + 2] || p2;
  const dt = p2[0] - p1[0];
  const s = (t - p1[0]) / dt, s2 = s * s, s3 = s2 * s;
  for (let k = 1; k <= width; k++) {
    const m1 = i > 0 ? (p2[k] - p0[k]) / (p2[0] - p0[0]) : (p2[k] - p1[k]) / dt;
    const m2 = i < n - 2 ? (p3[k] - p1[k]) / (p3[0] - p1[0]) : 0;
    out[k - 1] = (2 * s3 - 3 * s2 + 1) * p1[k] + (s3 - 2 * s2 + s) * dt * m1
      + (-2 * s3 + 3 * s2) * p2[k] + (s3 - s2) * dt * m2;
  }
  return out;
}

/** Piecewise smooth interpolation (no overshoot) for scalar tracks [[t, v], ...]. */
export function track(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], smoothstep(keys[i - 1][0], keys[i][0], t));
  }
  return keys[keys.length - 1][1];
}
