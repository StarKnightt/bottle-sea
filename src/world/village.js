// The fishing village: houses crowded up the slope of the cove with lanes and terrace walls between them, a
// church tower, a working stone quay, and the breakwater with its little red beacon.
import { MAT } from './mesher.js';
import { house } from './house.js';
import { groundHeight } from './island.js';
import { lerp, rng } from '../core/math.js';
import {
  BLOOMS, GREEN, pick, tone, leaves, pot, laundry, person, netHeap, creels, barrel, crates, ropeCoil, skiff, cafe,
  lampPost, stall, bunting, gardenTree,
} from './clutter.js';

const SHORE = [[-338, 6], [-330, -8], [-292, -34], [-240, -43], [-182, -44], [-132, -36], [-92, -10], [-80, 8]];

export function shoreZ(x) {
  if (x <= SHORE[0][0]) return SHORE[0][1];
  for (let i = 1; i < SHORE.length; i++) {
    if (x <= SHORE[i][0]) {
      const f = (x - SHORE[i - 1][0]) / (SHORE[i][0] - SHORE[i - 1][0]);
      return lerp(SHORE[i - 1][1], SHORE[i][1], f);
    }
  }
  return SHORE[SHORE.length - 1][1];
}

const WALLS = [
  [0.82, 0.79, 0.71], [0.82, 0.79, 0.71], [0.8, 0.77, 0.7], [0.76, 0.7, 0.56], [0.82, 0.68, 0.45], [0.77, 0.52, 0.24],
  [0.68, 0.34, 0.19], [0.74, 0.46, 0.36], [0.83, 0.81, 0.76], [0.55, 0.62, 0.62], [0.74, 0.6, 0.38],
];
const ROOFS = [[0.48, 0.15, 0.06], [0.54, 0.2, 0.075], [0.38, 0.11, 0.048], [0.55, 0.27, 0.12], [0.33, 0.13, 0.07], [0.45, 0.21, 0.12]];

const CHURCH = { x: -204, z: -96 };
const stone = [0.53, 0.43, 0.29];
const paving = [0.55, 0.46, 0.32];

export function buildVillage(m, rand) {
  const footprints = [];
  const blockAt = (x, z, r) => footprints.push([x, z, r]);

  for (let row = 0; row < 8; row++) {
    let x = -322 + rand() * 6;
    while (x < -92) {
      const narrow = rand() < 0.22;
      const w = narrow ? 3.7 + rand() * 1.3 : 5.2 + rand() * 4.4;
      const d = 4.8 + rand() * 3;
      const cx = x + w / 2;
      // lower rows stand wall to wall
      x += w + (rand() < (row < 3 ? 0.62 : 0.35) ? 0.05 + rand() * 0.15 : 0.9 + rand() * (row < 3 ? 2.4 : 4.8));
      if (row > 3 && rand() < (row - 3) * 0.19) continue;
      if (row > 0 && rand() < 0.07) continue;
      const z = shoreZ(cx) - 11.6 - row * 10.2 + (rand() - 0.5) * (row === 0 ? 2.6 : 5);
      if (Math.hypot(cx - CHURCH.x, z - CHURCH.z) < 15) continue;
      const y = groundHeight(cx, z + d * 0.3);
      if (y < 0.5 || y > 40) continue;
      const slope = (shoreZ(cx + 5) - shoreZ(cx - 5)) / 10;
      const rot = -Math.atan(slope) + (rand() - 0.5) * (row === 0 ? 0.16 : 0.62);
      const floors = row === 0 ? (rand() < 0.12 ? 1 : rand() < 0.55 ? 2 : 3) : 1 + ((rand() * (narrow ? 2.7 : 2.1)) | 0);
      house(m, rand, {
        x: cx, y: Math.max(y - 0.25, 1.75), z, rot, w, d, floors,
        wall: pick(rand, WALLS), roof: pick(rand, ROOFS),
      });
      blockAt(cx, z, Math.max(w, d) * 0.66 + 0.7);
    }
  }

  // church and bell tower
  const cy = groundHeight(CHURCH.x, CHURCH.z) - 0.4;
  const white = [0.82, 0.76, 0.62];
  house(m, rand, { x: CHURCH.x + 6, y: cy, z: CHURCH.z - 1, rot: 0.05, w: 17, d: 9.5, floors: 2, wall: white, roof: ROOFS[1], style: 'gable', age: 0.6 });
  m.push([CHURCH.x - 5.5, cy, CHURCH.z + 1], 0.05);
  m.setWear(0.65, 19.5);
  m.box(0, -5, 0, 5.2, 23, 5.2, white, MAT.plaster);
  for (const dy of [12.2, 17.9]) m.box(0, dy, 0, 5.8, 0.35, 5.8, [0.7, 0.58, 0.4], MAT.stone);
  for (const sx of [-2.55, 2.55]) for (const sz of [-2.55, 2.55]) m.box(sx, -5, sz, 0.55, 17.2, 0.55, [0.62, 0.5, 0.33], MAT.stone);
  for (let k = 0; k < 4; k++) {
    m.push([0, 0, 0], (k * Math.PI) / 2);
    for (const s of [-0.95, 0.95]) {
      m.box(s, 13.4, 2.6, 1.4, 2.9, 0.07, [0.62, 0.5, 0.33], MAT.stone);
      m.box(s, 13.5, 2.65, 1.1, 2.65, 0.05, [0.03, 0.025, 0.02], MAT.metal);
      m.lathe(s, 2.65, [[0.56, 16.1], [0.4, 16.55], [0.01, 16.7]], 8, [0.03, 0.025, 0.02], MAT.metal);
    }
    // clock face
    m.box(0, 8.1, 2.63, 1.9, 1.9, 0.05, [0.62, 0.5, 0.33], MAT.stone);
    m.box(0, 8.3, 2.67, 1.5, 1.5, 0.04, [0.8, 0.76, 0.64], MAT.paint);
    m.box(0, 9.0, 2.71, 0.1, 0.6, 0.03, [0.03, 0.03, 0.03], MAT.metal);
    m.box(0.22, 9.0, 2.71, 0.45, 0.09, 0.03, [0.03, 0.03, 0.03], MAT.metal);
    m.pop();
  }
  m.box(0, 18.25, 0, 4.3, 1.3, 4.3, white, MAT.plaster);
  const apex = [0, 25.5, 0], e = 2.7, b = 19.55;
  const roof = [0.5, 0.16, 0.065];
  m.face([[-e, b, e], [e, b, e], apex], roof, MAT.tile);
  m.face([[e, b, e], [e, b, -e], apex], roof, MAT.tile);
  m.face([[e, b, -e], [-e, b, -e], apex], roof, MAT.tile);
  m.face([[-e, b, -e], [-e, b, e], apex], roof, MAT.tile);
  m.rod([0, 25.3, 0], [0, 27.2, 0], 0.14, [0.05, 0.05, 0.05], MAT.metal);
  m.rod([-0.55, 26.55, 0], [0.55, 26.55, 0], 0.14, [0.05, 0.05, 0.05], MAT.metal);
  m.pop();
  m.setWear(0.4, 8);
  blockAt(CHURCH.x, CHURCH.z, 15);

  const free = (x, z, r = 0.8) => !footprints.some(([fx, fz, fr]) => (x - fx) ** 2 + (z - fz) ** 2 < (fr * 0.8 + r) ** 2);
  lanes(m, rand);
  gardens(m, rand, free);
  quay(m, rand);
  breakwater(m, rand);

  /** Keep wild plants out of buildings and off the quay. */
  const blocked = (x, z) => {
    if (x > -330 && x < -95 && z > shoreZ(x) - 9.5) return true;
    return footprints.some(([fx, fz, r]) => (x - fx) ** 2 + (z - fz) ** 2 < r * r);
  };
  return { blocked };
}

/** Cobbled lanes running between the rows, each held up by a rough stone wall. */
function lanes(m, rand) {
  for (let k = 1; k <= 6; k++) {
    const step = 3.2;
    for (let x = -318 + rand() * 8; x < -102 - k * 4; x += step) {
      const x1 = x + step;
      const z0 = shoreZ(x) - 11.6 - k * 10.2 + 5.4, z1 = shoreZ(x1) - 11.6 - k * 10.2 + 5.4;
      const y0 = groundHeight(x, z0), y1 = groundHeight(x1, z1);
      if (y0 < 1 || y1 < 1 || y0 > 38 || Math.abs(y1 - y0) > 3) continue;
      const mid = [(x + x1) / 2, (z0 + z1) / 2];
      if (Math.hypot(mid[0] - CHURCH.x, mid[1] - CHURCH.z) < 13) continue;
      const lift = 0.22;
      m.face([[x, y0 + lift, z0 + 1.1], [x1, y1 + lift, z1 + 1.1], [x1, y1 + lift + 0.12, z1 - 1.1], [x, y0 + lift + 0.12, z0 - 1.1]], tone(paving, 0.8 + rand() * 0.3), MAT.cobble);
      if (rand() < 0.82) {
        const top = Math.max(y0, y1) + 0.35 + rand() * 0.5;
        m.push([mid[0], 0, mid[1] + 1.3], -Math.atan2(z1 - z0, x1 - x));
        m.box(0, Math.min(y0, y1) - 2.6, 0, step + 0.15, top - Math.min(y0, y1) + 2.6, 0.45, tone(stone, 0.7 + rand() * 0.45), MAT.stone);
        if (rand() < 0.4) leaves(m, rand, (rand() - 0.5) * 2, top + 0.1, 0.1, 1.1, 0.35, 0.45, 26, 0.45, rand() < 0.4 ? pick(rand, BLOOMS) : GREEN);
        m.pop();
      }
      if (rand() < 0.09) person(m, rand, x + rand() * step, y0 + lift, z0 + (rand() - 0.5));
      if (rand() < 0.12) pot(m, rand, x + rand() * step, y0 + lift, z0 - 0.8, 1 + rand() * 0.6);
    }
  }
}

/** Whatever fills the gaps: garden trees, washing, sheds, vegetable beds. */
function gardens(m, rand, free) {
  let placed = 0;
  for (let i = 0; i < 1500 && placed < 260; i++) {
    const x = -324 + rand() * 234;
    const z = shoreZ(x) - 15 - Math.pow(rand(), 1.15) * 74;
    if (!free(x, z, 1.4)) continue;
    const y = groundHeight(x, z);
    if (y < 1.5 || y > 40) continue;
    placed++;
    const what = rand();
    if (what < 0.55) gardenTree(m, rand, x, y, z);
    else if (what < 0.68) {
      const len = 2.2 + rand() * 2;
      for (const s of [-len / 2, len / 2]) m.rod([x + s, y - 0.8, z], [x + s, y + 1.9, z], 0.09, [0.2, 0.12, 0.06], MAT.wood);
      laundry(m, rand, [x - len / 2, y + 1.85, z], [x + len / 2, y + 1.85, z]);
    } else if (what < 0.8) {
      const w = 1.6 + rand() * 1.6, d = 1.4 + rand() * 1.2;
      m.push([x, y, z], rand() * 3);
      m.setWear(0.9, 1.8);
      m.box(0, -1.5, 0, w, 3.3, d, tone(pick(rand, WALLS), 0.75), rand() < 0.5 ? MAT.wood : MAT.plaster);
      m.face([[-w / 2 - 0.2, 2.15, d / 2 + 0.2], [w / 2 + 0.2, 2.15, d / 2 + 0.2], [w / 2 + 0.2, 1.75, -d / 2 - 0.2], [-w / 2 - 0.2, 1.75, -d / 2 - 0.2]], pick(rand, [[0.28, 0.12, 0.06], [0.25, 0.27, 0.27], [0.45, 0.17, 0.07]]), MAT.tile);
      m.pop();
      m.setWear(0.4, 8);
    } else leaves(m, rand, x, y + 0.35, z, 1.4, 0.55, 1.4, 46, 0.55, rand() < 0.45 ? pick(rand, BLOOMS) : GREEN);
  }
}

function quay(m, rand) {
  for (let x = -326; x < -98; x += 6) {
    const x1 = Math.min(x + 6, -98);
    const z0 = shoreZ(x), z1 = shoreZ(x1);
    const len = Math.hypot(x1 - x, z1 - z0);
    m.push([(x + x1) / 2, 0, (z0 + z1) / 2], -Math.atan2(z1 - z0, x1 - x));
    m.setWear(0.8, 2);
    m.box(0, -4, -1.4, len + 0.5, 5.75 + (rand() - 0.5) * 0.12, 6.4, tone(stone, 0.85 + rand() * 0.3), MAT.stone);
    // cobbles back to the house fronts, and a worn kerb of big blocks
    m.box(0, -3, -8.1, len + 0.9, 4.74 + rand() * 0.04, 7.4, tone(paving, 0.85 + rand() * 0.25), MAT.cobble);
    for (let k = -2.5; k < 3; k += 1.15) m.box(k + (rand() - 0.5) * 0.1, 1.68, 1.62, 1.05, 0.22 + rand() * 0.1, 0.55 + rand() * 0.12, tone(paving, 0.8 + rand() * 0.4), MAT.stone);
    const g = 1.76;
    if (rand() < 0.8) m.lathe(rand() * 3 - 1.5, 1.2, [[0.2, g], [0.15, g + 0.4], [0.25, g + 0.52], [0.01, g + 0.58]], 8, [0.05, 0.045, 0.04], MAT.metal);
    // tyres and ropes hanging down the wall
    if (rand() < 0.5) {
      const tx = rand() * 4 - 2;
      for (let a = 0; a < 10; a++) {
        const p = (i) => [tx + Math.cos((i / 10) * 6.283) * 0.42, 0.75 + Math.sin((i / 10) * 6.283) * 0.42, 1.9];
        m.rod(p(a), p(a + 1), 0.2, [0.02, 0.02, 0.02], MAT.cloth);
      }
      m.rod([tx, 1.15, 1.9], [tx, 1.8, 1.75], 0.05, [0.35, 0.25, 0.12], MAT.cloth);
    }
    // three or four things along each stretch
    for (let slot = 0; slot < 3; slot++) {
      const ix = -2.2 + slot * 2.2 + (rand() - 0.5) * 0.9;
      const edge = rand() * 1.4 - 0.4, back = -4.2 - rand() * 2.6;
      const what = rand();
      if (what < 0.15) netHeap(m, rand, ix, g, edge);
      else if (what < 0.25) creels(m, rand, ix, g, edge - 0.2);
      else if (what < 0.34) crates(m, rand, ix, g, edge - 0.5);
      else if (what < 0.41) { for (let i = 0; i < 3; i++) barrel(m, rand, ix + i * 0.7 - 0.7, g, -1.8 - rand()); }
      else if (what < 0.47) ropeCoil(m, rand, ix, g, edge + 0.2);
      else if (what < 0.6) cafe(m, rand, ix, g - 0.03, back);
      else if (what < 0.66) stall(m, rand, ix, g - 0.03, -5.4);
      else if (what < 0.72) skiff(m, rand, ix, g + 0.02, -2.4, (rand() - 0.5) * 0.6, true);
      else if (what < 0.8) lampPost(m, ix, g, -0.2);
      else for (let i = 0, n = 1 + ((rand() * 3) | 0); i < n; i++) person(m, rand, ix + i * 0.65, g, -1 - rand() * 3);
      if (rand() < 0.55) person(m, rand, ix + (rand() - 0.5) * 2, g, -2.6 - rand() * 3.4);
      if (rand() < 0.3) pot(m, rand, ix + rand() - 0.5, g - 0.04, -7.9, 1.1 + rand() * 0.7);
    }
    if (rand() < 0.16) bunting(m, rand, [-3, 5.4, -0.2], [3, 5.2, -7.6]);
    m.pop();
    // small boats tied up under the wall
    if (rand() < 0.42) {
      const sx = x + rand() * 5, sz = shoreZ(sx) + 3.1 + rand() * 1.6;
      skiff(m, rand, sx, -0.14, sz, -Math.atan2(z1 - z0, x1 - x) + (rand() - 0.5) * 0.5, false);
      m.rod([sx + 1.6, 0.5, sz], [sx + 2.2, 1.85, shoreZ(sx + 2.2) + 1.5], 0.04, [0.4, 0.3, 0.15], MAT.cloth);
    }
  }
  m.setWear(0.4, 8);
}

function breakwater(m, rand) {
  const arm = [[-322, -14], [-318, 6], [-308, 22], [-292, 33], [-272, 38]];
  const r2 = rng(515);
  for (let i = 0; i < arm.length - 1; i++) {
    const [ax, az] = arm[i], [bx, bz] = arm[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    m.push([(ax + bx) / 2, 0, (az + bz) / 2], -Math.atan2(bz - az, bx - ax));
    m.box(0, -5, 0, len + 2.4, 6.7 + i * 0.01, 3.8, stone, MAT.stone);
    m.box(0, 1.7, -1.5, len + 2, 0.7, 0.6, paving, MAT.stone);
    for (let k = 0; k < len * 1.6; k++) {
      const s = 0.7 + r2() * 1.6;
      const side = r2() < 0.5 ? -1 : 1;
      m.push([(r2() - 0.5) * len, -0.9 + r2() * 0.9, side * (2.1 + r2() * 1.4)], r2() * 3);
      m.box(0, 0, 0, s, s * (0.55 + r2() * 0.45), s * (0.8 + r2() * 0.6), tone(stone, 0.55 + r2() * 0.45), MAT.stone);
      m.pop();
    }
    if (rand() < 0.7) netHeap(m, rand, (rand() - 0.5) * len * 0.6, 1.72, 0.5);
    if (rand() < 0.7) creels(m, rand, (rand() - 0.5) * len * 0.6, 1.72, 0.9);
    m.pop();
  }
  const [lx, lz] = arm[arm.length - 1];
  m.lathe(lx, lz, [[1.2, 1.6], [0.75, 5.2], [1.05, 5.4]], 12, [0.55, 0.035, 0.02], MAT.paint);
  m.lathe(lx, lz, [[0.55, 5.4], [0.55, 6.3]], 10, [0.1, 0.1, 0.1], MAT.lamp);
  m.lathe(lx, lz, [[0.8, 6.3], [0.05, 7.0]], 12, [0.55, 0.035, 0.02], MAT.paint);
}
