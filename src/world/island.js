// The island as a signed distance function. Used by the terrain workers, the seabed map and anything that
// needs to stand on the ground. No three.js in here.
import { noise2, noise3, fbm2, clamp, lerp, smoothstep, hash1, rng } from '../core/math.js';
import { FALLS, CAVE, LAGOON, SKYLIGHTS, SUN_BELOW, caveLine } from './places.js';

/** Coastline (x, z). +Z is south, toward the open sea. */
export const COAST = [
  [452, -78], [420, -24], [388, 22], [340, 44], [298, 14], [254, 6], [224, 38], [184, 46], [146, 20], [106, 26],
  [74, 48], [44, 56], [22, 96], [-2, 130], [-34, 136], [-54, 112], [-50, 72], [-66, 28], [-92, -10],
  [-132, -36], [-182, -44], [-240, -43], [-292, -34], [-330, -8], [-356, 26], [-390, 46], [-430, 26],
  [-458, -42], [-440, -118], [-372, -182], [-254, -226], [-96, -248], [60, -234], [190, -248], [318, -194], [412, -142],
];

// [x, z, top height]
const HEIGHTS = [
  [410, -60, 34], [340, -10, 52], [262, -34, 66], [196, -4, 74], [128, -16, 60], [70, 10, 50], [40, -50, 46],
  [200, -130, 84], [70, -150, 66], [310, -150, 54], [-10, 112, 28], [-22, 70, 33], [-24, 10, 30], [-66, -70, 34],
  [-130, -120, 38], [-215, -130, 46], [-300, -110, 36], [-392, -20, 20], [-394, -124, 42], [-160, -200, 58],
  [-20, -200, 50], [30, 40, 42],
];

/** Sea stacks and rocks: [x, z, radius, height]. */
export const STACKS = [
  [303, 217, 5.5, 5], [236, 188, 3.6, 6.5], [260, 140, 8.5, 22], [208, 154, 3.4, 4.2], [283, 168, 2.6, 2.4],
  [345, 240, 4.4, 3.2], [140, 100, 5.5, 15], [124, 112, 3, 6], [356, 92, 12, 36], [376, 112, 5, 11],
  [58, 112, 6.5, 19], [74, 124, 3.2, 6], [-70, 150, 4.2, 6], [-398, 88, 8, 17], [-424, 66, 5, 8],
  [440, 20, 9, 24], [-470, -10, 7, 12],
];

export const ARCH = { x: 196, z: 113, hx: -0.86, hz: -0.51, half: 27, thick: 6.5, height: 25, holeW: 10.5, holeH: 16 };

/** Where the village stands: a gentle slope down to the water, between the headland and the west point. */
export function villageWeight(x, z) {
  return smoothstep(-360, -318, x) * (1 - smoothstep(-96, -66, x)) * smoothstep(-175, -135, z) * (1 - smoothstep(20, 40, z));
}

function polygonDistance(x, z) {
  let best = 1e12, inside = false;
  for (let i = 0, j = COAST.length - 1; i < COAST.length; j = i++) {
    const ax = COAST[j][0], az = COAST[j][1], bx = COAST[i][0], bz = COAST[i][1];
    const ex = bx - ax, ez = bz - az, px = x - ax, pz = z - az;
    const t = clamp((px * ex + pz * ez) / (ex * ex + ez * ez));
    const dx = px - ex * t, dz = pz - ez * t;
    const d = dx * dx + dz * dz;
    if (d < best) best = d;
    if ((az > z) !== (bz > z) && x < ax + ((z - az) / (bz - az)) * ex) inside = !inside;
  }
  return Math.sqrt(best) * (inside ? -1 : 1);
}

/** The parts of the shape that only depend on (x, z). d: distance to coast (negative inland). */
export function column(x, z) {
  const v = villageWeight(x, z);
  const warp = 1 - v;
  const wx = x + ((fbm2(x * 0.028 + 11, z * 0.028, 3) - 0.5) * 26) * warp;
  const wz = z + ((fbm2(x * 0.028, z * 0.028 + 23, 3) - 0.5) * 26) * warp;
  let d = polygonDistance(wx, wz);
  // buttresses and gullies cut into the cliff line
  const b = noise2(x * 0.062 + 5.3, z * 0.062 + 1.9);
  d += (Math.abs(b - 0.5) * 17 - 3.2) * warp;

  let sum = 0, weight = 0;
  for (const [hx, hz, h] of HEIGHTS) {
    const q = (x - hx) * (x - hx) + (z - hz) * (z - hz) + 260;
    const w = 1 / (q * q);
    sum += h * w;
    weight += w;
  }
  let H = sum / weight + (fbm2(x * 0.022, z * 0.022, 4) - 0.5) * 15 + (noise2(x * 0.085, z * 0.085) - 0.5) * 3.2;
  const inland = Math.max(0, -d);
  // the land rises a little back from the edge
  H += smoothstep(0, 45, inland) * 5 - 3;
  if (v > 0) {
    const slope = 1.65 + Math.max(0, inland - 11) * 0.375 + (fbm2(x * 0.05, z * 0.05, 3) - 0.5) * 2.2 * smoothstep(13, 34, inland);
    H = lerp(H, Math.min(H + 4, slope), v);
  }
  return { d, H, v };
}

const smax = (a, b, k) => {
  const h = clamp(0.5 - (0.5 * (b - a)) / k);
  return lerp(b, a, h) + k * h * (1 - h);
};
const smin = (a, b, k) => -smax(-a, -b, k);

/** Horizontal push of the cliff face at height y: layered limestone with hard ledges and a wave-cut notch. */
function strata(x, y, z) {
  const warp = noise2(x * 0.016 + 3.1, z * 0.016 + 7.7) * 11;
  const s = (y + warp) / 5.6;
  const i = Math.floor(s), f = s - i;
  const ledge = lerp(hash1(i), hash1(i + 1), smoothstep(0.8, 0.97, f));
  const s2 = (y + warp * 0.6) / 1.9;
  const j = Math.floor(s2), g = s2 - j;
  const thin = lerp(hash1(j + 57), hash1(j + 58), smoothstep(0.7, 0.95, g));
  return (ledge - 0.5) * 5.2 + (thin - 0.5) * 1.3;
}

function cliffs(x, y, z, c) {
  const notch = (y - 0.7) / 1.5;
  let off = strata(x, y, z) - 2.6 * Math.exp(-notch * notch);
  if (y < 9) off += (1 - clamp(y / 9)) * (noise2(x * 0.09, z * 0.09) - 0.42) * 7;
  if (y < 0) off += -y * 1.4;
  off -= Math.max(0, y) * 0.085;
  const side = c.d - off;
  const top = y - c.H;
  return smax(side, top, 3.2);
}

function mainIsland(x, y, z, c) {
  let s = c.v < 0.999 ? cliffs(x, y, z, c) : 0;
  if (c.v > 0.001) {
    // quay wall at the water, then the slope
    const t = smax(c.d - (y < 0 ? -y : 0), (y - c.H) * 0.92, 0.8);
    s = c.v >= 0.999 ? t : lerp(s, t, c.v);
  }
  return s;
}

function stacks(x, y, z) {
  let best = 1e9;
  for (let i = 0; i < STACKS.length; i++) {
    const [sx, sz, r, h] = STACKS[i];
    const dx = x - sx, dz = z - sz;
    const reach = r * 2.2 + 4;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) {
      best = Math.min(best, Math.max(Math.abs(dx), Math.abs(dz)) - r * 1.5);
      continue;
    }
    const t = clamp(y / h);
    // wide foot, waisted by the waves, ragged crown
    const rr = r * (1.3 - 0.55 * t - 0.2 * Math.exp(-(((y - 1) / 1.6) ** 2))) + strata(x + i * 31, y, z) * 0.22 * Math.min(1, r / 5);
    const radial = Math.hypot(dx + Math.sin(y * 0.19 + i) * r * 0.12, dz) - rr - Math.max(0, -y) * 0.8;
    const top = y - h * (0.86 + 0.28 * noise2(x * 0.28 + i, z * 0.28));
    best = Math.min(best, smax(radial, top, Math.min(2.2, r * 0.35)));
  }
  return best;
}

function arch(x, y, z) {
  const dx = x - ARCH.x, dz = z - ARCH.z;
  if (Math.abs(dx) > 50 || Math.abs(dz) > 50) return Math.max(Math.abs(dx), Math.abs(dz)) - 34;
  const u = dx * ARCH.hx + dz * ARCH.hz; // along the flight path
  const v = dx * -ARCH.hz + dz * ARCH.hx; // across it
  const ledge = strata(x, y, z);
  const thick = ARCH.thick * (1 + 0.5 * smoothstep(8, 26, Math.abs(v))) + ledge * 0.35 + Math.max(0, 5 - y) * 0.3;
  const top = ARCH.height * (1 - 0.35 * smoothstep(9, 27, v) - 0.18 * smoothstep(12, 27, -v)) + (noise2(v * 0.16, u * 0.16) - 0.5) * 5;
  let s = smax(Math.abs(u) - thick, Math.abs(v) - ARCH.half - ledge * 0.6, 4);
  s = smax(s, y - top, 3);
  if (y < 0) s -= -y * 0.6;
  const hole = (Math.hypot(v / ARCH.holeW, Math.max(0, y - 1) / ARCH.holeH) - 1) * Math.min(ARCH.holeW, ARCH.holeH) - ledge * 0.28;
  return smax(s, -hole, 2);
}

/** The sea cave: a tall ragged tunnel, wide at both mouths. Negative in the open air of it. */
function caveAir(x, y, z) {
  if (x < 45 || x > 132 || z < -50 || z > 72) return 40;
  const [d, along] = caveLine(x, z);
  const widen = 1 + 0.45 * (1 - smoothstep(0.7, 1.8, along)) + 0.4 * smoothstep(3.7, 5, along);
  const rx = CAVE.half * widen + (noise2(along * 2.7 + 3, y * 0.13) - 0.5) * 4.5;
  const ry = CAVE.height * (0.82 + 0.2 * widen) + (noise2(x * 0.1, z * 0.1) - 0.5) * 5;
  const s = (Math.hypot(d / rx, Math.max(0, y - 1) / ry) - 1) * Math.min(rx, ry);
  return Math.max(s, -(y + 7));
}

/** The lagoon: a cavern whose roof fell in, its walls still leaning inward at the top. */
function lagoonAir(x, y, z) {
  const dx = x - LAGOON.x, dz = z - LAGOON.z;
  const r = Math.hypot(dx, dz);
  if (r > LAGOON.r + 22) return r - LAGOON.r - 12;
  const a = Math.atan2(dz, dx);
  const wobble = (noise2(Math.cos(a) * 2.6 + 4, Math.sin(a) * 2.6 + y * 0.05) - 0.5) * 13 + strata(x, y, z) * 0.75;
  const R = LAGOON.r + wobble - LAGOON.lean * smoothstep(14, 44, y);
  return Math.max(r - R, -(y + 8));
}

function skylightAir(x, y, z) {
  let best = 1e9;
  for (const s of SKYLIGHTS) {
    const px = x - s.x, py = y - s.y, pz = z - s.z;
    const t = clamp(px * SUN_BELOW[0] + py * SUN_BELOW[1] + pz * SUN_BELOW[2], 0, 75);
    const d = Math.hypot(px - SUN_BELOW[0] * t, py - SUN_BELOW[1] * t, pz - SUN_BELOW[2] * t);
    best = Math.min(best, d - s.r * (0.8 + 0.5 * noise2(t * 0.21 + s.x, px * 0.2)));
  }
  return best;
}

/** The notch the stream has worn into the top of the cliff before it falls. */
function streamAir(x, y, z) {
  const ax = FALLS.x, ay = FALLS.lipY + 2.4, az = 40;
  const ex = -5, ey = 4.6, ez = -38;
  const t = clamp(((x - ax) * ex + (y - ay) * ey + (z - az) * ez) / (ex * ex + ey * ey + ez * ez));
  const wide = FALLS.width * (0.62 + 0.25 * noise2(t * 9, 3.1));
  return Math.hypot((x - ax - ex * t) / 1.25, y - ay - ey * t, (z - az - ez * t) / 1.25) - wide * 0.8;
}

function beach(x, y, z) {
  const b = LAGOON.beach;
  const ripple = (noise2(x * 0.16, z * 0.16) - 0.5) * 0.7;
  return (Math.hypot((x - b.x) / b.rx, (y + 1.5 - ripple) / b.ry, (z - b.z) / b.rz) - 1) * Math.min(b.rx, b.ry * 2);
}

/** Signed distance (roughly, in metres) to rock or ground. Negative inside. */
export function islandSDF(x, y, z, c) {
  let s = mainIsland(x, y, z, c);
  s = smin(s, stacks(x, y, z), 2.5);
  s = smin(s, arch(x, y, z), 2.5);
  const hollow = x > 5 && x < 172 && z > -95 && z < 75;
  if (hollow) {
    const air = Math.min(caveAir(x, y, z), lagoonAir(x, y, z), skylightAir(x, y, z), streamAir(x, y, z));
    s = smax(s, -air, 2);
  }
  if (s < 14 && s > -14) s = roughen(s, x, y, z, c);
  // white sand left in the back of the lagoon
  if (hollow && z < -45 && y < 8) s = smin(s, beach(x, y, z), 1.2);
  return s;
}

function roughen(s, x, y, z, c) {
  const rough = 1 - c.v * 0.93;
  const top = smoothstep(-7, 0, y - c.H);
  const k = rough * (1 - top * 0.72);
  if (k > 0.02) {
    s += (noise3(x * 0.071, y * 0.036, z * 0.071, 0.3) - 0.5) * 6.4 * k;
    s += (noise3(x * 0.19, y * 0.075, z * 0.19, 0.55) - 0.5) * 3.1 * k;
    s += (noise3(x * 0.24, y * 0.46, z * 0.24, 0.68) - 0.5) * 1.5 * k;
    s += (noise3(x * 0.71, y * 0.8, z * 0.71, 0.3) - 0.5) * 0.62 * k;
  } else {
    s += (noise3(x * 0.2, y * 0.2, z * 0.2) - 0.5) * 0.3;
  }
  return s;
}

/** Height of the ground at (x, z), found by walking down from above. */
export function groundHeight(x, z, from = 105) {
  const c = column(x, z);
  let y = Math.min(from, 105);
  for (let i = 0; i < 160 && y > -3; i++) {
    const d = islandSDF(x, y, z, c);
    if (d < 0.06) return y;
    y -= Math.max(0.08, d * 0.45);
  }
  return -3;
}

/** Places for loose boulders along the waterline. */
export function boulderSites(count = 520) {
  const r = rng(515);
  const sites = [];
  const lengths = COAST.map((p, i) => Math.hypot(p[0] - COAST[(i + 1) % COAST.length][0], p[1] - COAST[(i + 1) % COAST.length][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (sites.length < count && guard++ < count * 8) {
    let t = r() * total, i = 0;
    while (t > lengths[i]) t -= lengths[i++];
    const a = COAST[i], b = COAST[(i + 1) % COAST.length];
    const f = t / lengths[i];
    const x0 = a[0] + (b[0] - a[0]) * f, z0 = a[1] + (b[1] - a[1]) * f;
    const x = x0 + (r() - 0.5) * 22, z = z0 + (r() - 0.5) * 22;
    if (villageWeight(x, z) > 0.1) continue;
    const c = column(x, z);
    if (c.d < -1 || c.d > 9) continue;
    if (Math.hypot(x - 105, z - 36) < 19 || Math.hypot(x - FALLS.x, z - 38) < 13) continue;
    const size = 0.5 + Math.pow(r(), 2.6) * 3.6;
    sites.push([x, -size * 0.25 + r() * 0.35, z, size, r() * 6.283, r() * 6.283]);
  }
  return sites;
}
