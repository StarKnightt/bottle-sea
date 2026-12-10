// Initial wave spectrum: a JONSWAP wind sea plus a long swell from the southwest, split across three tile sizes
// so there is no visible repeat. Random phases are keyed by wavenumber, so every FFT size makes the same sea.
import * as THREE from 'three/webgpu';

export const CASCADES = [
  { size: 283, lo: 0.0001, hi: 0.55 },
  { size: 61, lo: 0.55, hi: 2.4 },
  { size: 13.7, lo: 2.4, hi: 80 },
];

const G = 9.81;
// direction of travel in xz (X east, Z south): toward the north-east, into the south cliffs
const WIND = { speed: 7.6, fetch: 90000, dir: Math.atan2(-0.62, 0.78), gain: 1.0 };
const SWELL = { wavelength: 78, height: 0.85, dir: Math.atan2(-0.88, 0.47), spread: 28 };

function hash(a, b, c) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function spreadNorm(s) {
  let sum = 0;
  const n = 64;
  for (let i = 0; i < n; i++) {
    const th = -Math.PI + ((i + 0.5) / n) * Math.PI * 2;
    sum += Math.pow(Math.abs(Math.cos(th / 2)), 2 * s);
  }
  return 1 / ((sum * Math.PI * 2) / n);
}

function makeSpectrum() {
  const U = WIND.speed, F = WIND.fetch;
  const alpha = 0.076 * Math.pow((U * U) / (F * G), 0.22);
  const wp = 22 * Math.pow((G * G) / (U * F), 1 / 3);
  const norms = new Map();
  const norm = (s) => {
    const key = Math.round(s * 4);
    if (!norms.has(key)) norms.set(key, spreadNorm(key / 4));
    return norms.get(key);
  };
  const ws = Math.sqrt(G * (2 * Math.PI) / SWELL.wavelength);
  const swellSigma = ws * 0.08;
  const swellM0 = (SWELL.height / 4) ** 2;
  const swellNorm = swellM0 / (swellSigma * Math.sqrt(2 * Math.PI));
  const swellD = spreadNorm(SWELL.spread);

  return (kx, kz) => {
    const k = Math.hypot(kx, kz);
    const w = Math.sqrt(G * k);
    const theta = Math.atan2(kz, kx);
    const dwdk = G / (2 * w);
    // wind sea
    const sigma = w <= wp ? 0.07 : 0.09;
    const r = Math.exp(-((w - wp) ** 2) / (2 * sigma * sigma * wp * wp));
    const S = ((alpha * G * G) / w ** 5) * Math.exp(-1.25 * (wp / w) ** 4) * Math.pow(3.3, r);
    const ratio = w / wp;
    const s = Math.max(0.7, Math.min(16, ratio < 1 ? 10 * ratio ** 4 : 10 * ratio ** -2.2));
    let d = theta - WIND.dir;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const D = norm(s) * Math.pow(Math.abs(Math.cos(d / 2)), 2 * s);
    // fade the very shortest waves so they do not sparkle
    const damp = Math.exp(-((k * 0.018) ** 2));
    let E = S * D * WIND.gain * damp;
    // swell
    let ds = theta - SWELL.dir;
    ds = Math.atan2(Math.sin(ds), Math.cos(ds));
    E += swellNorm * Math.exp(-((w - ws) ** 2) / (2 * swellSigma ** 2)) * swellD
      * Math.pow(Math.abs(Math.cos(ds / 2)), 2 * SWELL.spread);
    return (E * dwdk) / k;
  };
}

/** Texture of width 3N, height N: rg = h0(k), ba = conj(h0(-k)), one N x N tile per cascade. */
export function makeSpectrumTexture(N) {
  const spectrum = makeSpectrum();
  const data = new Float32Array(3 * N * N * 4);
  CASCADES.forEach((c, ci) => {
    const dk = (Math.PI * 2) / c.size;
    const re = new Float32Array(N * N), im = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const nx = x - N / 2, ny = y - N / 2;
        const kx = nx * dk, kz = ny * dk;
        const k = Math.hypot(kx, kz);
        if (k < c.lo || k >= c.hi || x === 0 || y === 0) continue;
        const u1 = Math.max(1e-7, hash(nx, ny, ci * 2 + 1)), u2 = hash(ny, nx, ci * 2 + 2);
        const mag = Math.sqrt(-2 * Math.log(u1));
        const amp = 0.5 * Math.sqrt(spectrum(kx, kz)) * dk;
        re[y * N + x] = mag * Math.cos(Math.PI * 2 * u2) * amp;
        im[y * N + x] = mag * Math.sin(Math.PI * 2 * u2) * amp;
      }
    }
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const j = ((N - y) % N) * N + ((N - x) % N);
        const o = (y * 3 * N + ci * N + x) * 4;
        data[o] = re[i];
        data[o + 1] = im[i];
        data[o + 2] = re[j];
        data[o + 3] = -im[j];
      }
    }
  });
  const t = new THREE.DataTexture(data, 3 * N, N, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
