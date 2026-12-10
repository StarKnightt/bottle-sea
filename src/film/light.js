// The light of the film as a function of time: clear late afternoon, sinking to golden hour, then the
// softer morning light of the room once we are outside the bottle.
import * as THREE from 'three/webgpu';
import { track, smoothstep, lerp } from '../core/math.js';
import { seaClock } from './script.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const mix3 = (a, b, t) => a.clone().lerp(b, t);

export function sunDirection(azimuthDeg, elevationDeg, out = new THREE.Vector3()) {
  const a = (azimuthDeg * Math.PI) / 180, e = (elevationDeg * Math.PI) / 180;
  return out.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

const DAY = {
  sun: v(3.9, 3.45, 2.8), zen: v(0.062, 0.2, 0.56), hor: v(0.56, 0.72, 0.9), glow: v(0.42, 0.36, 0.26),
  amb: v(0.3, 0.45, 0.74), gnd: v(0.34, 0.27, 0.18),
};
const GOLD = {
  sun: v(4.6, 2.55, 1.12), zen: v(0.12, 0.2, 0.42), hor: v(0.86, 0.6, 0.42), glow: v(1.25, 0.66, 0.24),
  amb: v(0.3, 0.33, 0.5), gnd: v(0.3, 0.19, 0.11),
};
// out past the breakwater the sun is almost down and everything it touches turns amber
const SUNSET = {
  sun: v(5.5, 2.3, 0.62), zen: v(0.13, 0.17, 0.33), hor: v(1.08, 0.5, 0.19), glow: v(1.9, 0.76, 0.15),
  amb: v(0.4, 0.3, 0.34), gnd: v(0.34, 0.18, 0.08),
};
const MORNING = {
  sun: v(3.9, 3.2, 2.35), zen: v(0.12, 0.28, 0.6), hor: v(0.74, 0.74, 0.76), glow: v(0.6, 0.48, 0.3),
  amb: v(0.38, 0.48, 0.68), gnd: v(0.36, 0.28, 0.18),
};

export function lightingAt(t) {
  const golden = smoothstep(42, 63, t);
  const r = seaClock(t);
  const morning = smoothstep(40.2, 44.5, r);
  // The sun swings behind us for the waterfall (so its spray throws a rainbow), and stands high while we are
  // in the cave and the lagoon (so it reaches the water down there). The change happens inside the rock.
  let el = track([[0, 28], [5, 29], [9, 28], [19, 29], [23, 56], [37, 56], [44, 30], [50, 19], [57, 13], [63, 7.5], [68, 4.8], [75, 4.8]], t);
  let az = track([[0, 258], [4, 238], [9, 194], [19, 196], [23, 235], [38, 236], [48, 248], [62, 256], [75, 256]], t);
  const back = smoothstep(40, 45, r);
  el = lerp(el, 27, back);
  az = lerp(az, 222, back);
  const dusk = smoothstep(59.5, 66, t);
  const pick = (k) => mix3(mix3(mix3(DAY[k], GOLD[k], golden), SUNSET[k], dusk), MORNING[k], morning);
  return {
    golden: golden * (1 - morning * 0.8),
    sunDir: sunDirection(az, el),
    sunColor: pick('sun'),
    zenith: pick('zen'),
    horizon: pick('hor'),
    glow: pick('glow'),
    skyAmb: pick('amb'),
    gndAmb: pick('gnd'),
    // stop down a little for the sunlit rock round the waterfall
    exposure: lerp(lerp(lerp(0.92, 0.9, golden), 0.93, dusk) * (1 - 0.1 * smoothstep(6, 10, t) * (1 - smoothstep(19, 22, t))), 0.85, morning),
    fog: lerp(lerp(0.00022, 0.00032, golden), 0.00002, morning),
  };
}

export function blendLighting(a, b, k) {
  const out = {};
  for (const key of Object.keys(a)) {
    out[key] = typeof a[key] === 'number' ? lerp(a[key], b[key], k) : a[key].clone().lerp(b[key], k);
  }
  out.sunDir.normalize();
  return out;
}

// In free flight every place keeps the light it was filmed in: [x, z, radius, film time].
const PLACES = [
  [48, -40, 75, 31], // lagoon and cave: high sun
  [150, 60, 110, 12], // waterfall: sun behind you, rainbow
  [-215, -55, 190, 53], // village: golden hour
  [-560, 160, 230, 68], // open sea to the west: sunset
];

export function freeLighting(pos) {
  let L = lightingAt(3);
  for (const [x, z, radius, t] of PLACES) {
    const k = 1 - smoothstep(radius * 0.6, radius * 1.25, Math.hypot(pos.x - x, pos.z - z));
    if (k > 0.001) L = blendLighting(L, lightingAt(t), k);
  }
  return L;
}

export function applyLighting(U, L) {
  U.golden.value = L.golden;
  U.sunDir.value.copy(L.sunDir);
  U.sunColor.value.copy(L.sunColor);
  U.zenith.value.copy(L.zenith);
  U.horizon.value.copy(L.horizon);
  U.glow.value.copy(L.glow);
  U.skyAmb.value.copy(L.skyAmb);
  U.gndAmb.value.copy(L.gndAmb);
  U.fog.value = L.fog;
}
