// White tower with red bands on the headland, a glass lantern under a red dome, the keeper's house beside it.
import { MAT } from './mesher.js';
import { groundHeight } from './island.js';
import { house } from './house.js';

export const LIGHTHOUSE = { x: -18, z: 108 };

const WHITE = [0.84, 0.82, 0.76];
const RED = [0.55, 0.035, 0.02];
const IRON = [0.03, 0.03, 0.032];
const STONE = [0.55, 0.46, 0.33];

export function buildLighthouse(m, rand) {
  const { x, z } = LIGHTHOUSE;
  const ground = Math.max(groundHeight(x, z), groundHeight(x + 3, z), groundHeight(x - 3, z), groundHeight(x, z + 3));
  LIGHTHOUSE.base = ground;
  const y = ground - 0.4;

  // plinth, set deep enough to meet the rock all round
  m.lathe(x, z, [[7.2, y - 7], [7.0, y + 1.1], [6.2, y + 1.1]], 8, STONE, MAT.stone);
  m.lathe(x, z, [[6.2, y + 1.1], [0.01, y + 1.15]], 8, STONE, MAT.stone);

  // tower in five bands
  const h = 21;
  const rAt = (f) => 4.1 - 1.55 * f - 0.25 * Math.sin(f * Math.PI);
  const bands = 5, steps = 4;
  for (let b = 0; b < bands; b++) {
    const profile = [];
    for (let s = 0; s <= steps; s++) {
      const f = (b + s / steps) / bands;
      profile.push([rAt(f), y + 1.1 + f * h]);
    }
    // limewashed masonry, streaked by decades of rain off the gallery
    m.setWear(0.55, y + 1.1 + h);
    m.lathe(x, z, profile, 40, b % 2 ? RED : WHITE, MAT.plaster);
  }
  const top = y + 1.1 + h;
  // windows spiralling up the shaft, and the door
  for (let i = 0; i < 5; i++) {
    const f = 0.14 + i * 0.18;
    const a = 0.35 + i * 1.25;
    const r = rAt(f) + 0.04;
    m.push([x + Math.sin(a) * r, y + 1.1 + f * h, z + Math.cos(a) * r], a);
    m.box(0, -0.15, 0, 0.9, 1.4, 0.14, WHITE, MAT.plaster);
    m.box(0, 0, 0.07, 0.6, 1.1, 0.06, [0.03, 0.04, 0.05], MAT.glass);
    m.pop();
  }
  m.push([x, y + 1.1, z + rAt(0) - 0.05], 0);
  m.box(0, 0, 0, 1.9, 3.0, 0.45, STONE, MAT.stone);
  m.box(0, 0, 0.22, 1.2, 2.5, 0.1, [0.07, 0.12, 0.16], MAT.wood);
  m.pop();

  // gallery deck and railing
  m.lathe(x, z, [[2.55, top - 0.5], [3.75, top], [3.75, top + 0.35], [0.01, top + 0.36]], 40, WHITE, MAT.plaster);
  const posts = 28;
  for (let i = 0; i < posts; i++) {
    const a = (i / posts) * Math.PI * 2, b = ((i + 1) / posts) * Math.PI * 2;
    const p = (t, dy) => [x + Math.sin(t) * 3.55, top + 0.35 + dy, z + Math.cos(t) * 3.55];
    m.rod(p(a, 0), p(a, 1.15), 0.09, IRON, MAT.metal);
    m.rod(p(a, 1.15), p(b, 1.15), 0.12, IRON, MAT.metal);
    m.rod(p(a, 0.6), p(b, 0.6), 0.06, IRON, MAT.metal);
  }
  // lantern room
  m.lathe(x, z, [[2.35, top + 0.35], [2.35, top + 1.15]], 24, WHITE, MAT.paint);
  m.lathe(x, z, [[2.15, top + 1.15], [2.15, top + 3.7]], 24, [0.05, 0.08, 0.09], MAT.glass);
  m.lathe(x, z, [[0.6, top + 1.5], [0.85, top + 2.1], [0.85, top + 2.8], [0.5, top + 3.3]], 12, [0.6, 0.45, 0.2], MAT.lamp);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    m.rod([x + Math.sin(a) * 2.19, top + 1.1, z + Math.cos(a) * 2.19], [x + Math.sin(a) * 2.19, top + 3.75, z + Math.cos(a) * 2.19], 0.13, RED, MAT.paint);
  }
  m.lathe(x, z, [[2.2, top + 2.4], [2.22, top + 2.5]], 24, RED, MAT.paint);
  m.lathe(x, z, [[2.7, top + 3.7], [2.55, top + 4.0], [2.1, top + 4.75], [1.3, top + 5.35], [0.4, top + 5.65], [0.28, top + 6.2], [0.01, top + 6.4]], 28, RED, MAT.paint);
  m.rod([x, top + 6.3, z], [x, top + 8.2, z], 0.1, IRON, MAT.metal);
  LIGHTHOUSE.top = top + 2.4;

  // keeper's cottage and a low wall round the yard
  const hx = x - 3, hz = z - 15;
  house(m, rand, { x: hx, y: groundHeight(hx, hz) - 0.2, z: hz, rot: 0.12, w: 10, d: 6.5, floors: 1, wall: WHITE, roof: [0.5, 0.09, 0.045], style: 'gable', age: 0.3 });
  const ring = 18;
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2, b = ((i + 0.86) / ring) * Math.PI * 2;
    if (Math.abs(a - Math.PI) < 0.5) continue;
    const ax = x + Math.sin(a) * 11, az = z + Math.cos(a) * 11, bx = x + Math.sin(b) * 11, bz = z + Math.cos(b) * 11;
    const gy = Math.min(groundHeight(ax, az), groundHeight(bx, bz));
    if (gy < ground - 6) continue;
    m.push([(ax + bx) / 2, gy - 0.6, (az + bz) / 2], Math.atan2(bx - ax, bz - az));
    m.setWear(0.8, 1.6);
    m.box(0, 0, 0, 0.45, 1.6, Math.hypot(bx - ax, bz - az), WHITE, MAT.plaster);
    m.pop();
  }
}
