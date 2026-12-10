// What grows in the hidden lagoon and who has been there: ivy hanging off the lip, bushes on every ledge,
// figs along the rim, a rowing boat at anchor and another pulled up on the sand.
import { rng } from '../core/math.js';
import { LAGOON } from './places.js';
import { leaves, gardenTree, skiff, person, tone, GREEN } from './clutter.js';
import { MAT } from './mesher.js';

/** `geometries` are the terrain chunks; plants are hung on their real surfaces. */
export function buildLagoon(m, geometries) {
  const rand = rng(515);
  const walls = [], ledges = [], rim = [];
  for (const g of geometries) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, sky = g.attributes.sky.array;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      const dx = x - LAGOON.x, dz = z - LAGOON.z;
      const r = Math.hypot(dx, dz);
      if (r > LAGOON.r + 15 || y < 1.5) continue;
      const inward = -(n[i] * dx + n[i + 2] * dz) / (r || 1);
      const v = [x, y, z, n[i], n[i + 1], n[i + 2]];
      if (n[i + 1] > 0.75 && y > 36 && sky[i / 3] > 0.8) rim.push(v);
      else if (r < LAGOON.r + 9 && n[i + 1] > 0.42 && sky[i / 3] > 0.1) ledges.push(v);
      else if (r < LAGOON.r + 9 && inward > 0.3 && y > 15) walls.push(v);
    }
  }
  const choose = (list, count, apart) => {
    const out = [];
    for (let tries = 0; out.length < count && tries < count * 30 && list.length; tries++) {
      const c = list[(rand() * list.length) | 0];
      if (out.every((o) => Math.hypot(o[0] - c[0], o[1] - c[1], o[2] - c[2]) > apart)) out.push(c);
    }
    return out;
  };
  const green = () => tone(GREEN, 0.55 + rand() * rand() * 1.25);
  console.log(`[lagoon] ${walls.length} wall spots, ${ledges.length} ledges, ${rim.length} on the rim`);
  m.setWear(0, 100);

  // curtains of ivy, longest from the top
  for (const [x, y, z, nx, , nz] of choose(walls, 150, 2.5)) {
    const high = Math.min(1, Math.max(0, (y - 14) / 24));
    const len = 2 + rand() * rand() * 17 * high;
    const colour = green();
    const sx = x + nx * 0.8, sz = z + nz * 0.8;
    leaves(m, rand, sx, y + 0.3, sz, 1.5 + high, 1.0 + high * 0.6, 1.5 + high, Math.round(34 + 30 * high), 0.95, colour);
    let ox = 0;
    for (let d = 0.8; d < len; d += 0.7) {
      const k = 1 - d / len;
      ox += (rand() - 0.5) * 0.55;
      leaves(m, rand, sx + nx * 0.25 + ox * Math.abs(nz), y - d, sz + nz * 0.25 + ox * Math.abs(nx), 0.35 + k * 0.75, 0.6, 0.35 + k * 0.75, Math.round(6 + k * 12), 0.72, tone(colour, 0.8 + rand() * 0.45));
    }
  }
  // bushes wherever there is a foothold
  for (const [x, y, z] of choose(ledges, 110, 2.3)) {
    const s = 0.6 + rand() * rand() * 2;
    leaves(m, rand, x, y + s * 0.4, z, s, s * 0.7, s, Math.round(32 * s), 0.8, green());
  }
  // figs and olives crowding the edge, some leaning out over the drop
  for (const [x, y, z] of choose(rim, 80, 3.2)) {
    if (rand() < 0.6) gardenTree(m, rand, x, y, z);
    else leaves(m, rand, x, y + 0.8, z, 2.3, 1.4, 2.3, 74, 0.9, green());
  }

  // a boat lying at anchor in the middle of the clear water, its owner sitting in the stern
  m.push([43, 0.0, -45], 0.7);
  skiff(m, rand, 0, 0.02, 0, 0, false);
  person(m, rand, -1.0, 0.42, 0, true);
  m.rod([1.7, 0.55, 0], [5.2, -1.2, 0.8], 0.03, [0.3, 0.26, 0.18], MAT.wood);
  m.pop();
  skiff(m, rand, 61.5, 1.15, -65, 2.4, true);
}
