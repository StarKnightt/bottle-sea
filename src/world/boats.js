// Wooden fishing boats in the harbour, one heading out, and a sailboat out in the evening swell.
import * as THREE from 'three/webgpu';
import { Mesher, MAT } from './mesher.js';
import { rng } from '../core/math.js';
import { SEA_SHIFT } from '../film/script.js';

const WHITE = [0.84, 0.82, 0.76];
const DARK = [0.03, 0.025, 0.02];
const WOOD = [0.38, 0.22, 0.1];

/** Hull with the bow toward +x; waterline at y = 0. */
function hull(m, L, W, paint, stripe) {
  const N = 18;
  const station = (i) => {
    const s = i / N;
    const x = (s - 0.5) * L;
    const beam = (W / 2) * (s > 0.45 ? Math.sqrt(Math.max(0.004, 1 - ((s - 0.45) / 0.55) ** 2)) : 0.8 + 0.2 * Math.sin((s / 0.45) * Math.PI * 0.5));
    const sheer = 0.55 + 0.35 * (2 * s - 1) ** 2 + 0.5 * s * s * s;
    return [
      [x * 0.86, -0.42, beam * 0.08],
      [x * 0.94, -0.18, beam * 0.72],
      [x, 0.16, beam * 0.95],
      [x * 1.015, sheer - 0.22, beam * 1.02],
      [x * 1.03, sheer, beam * 1.03],
    ];
  };
  const colors = [[0.28, 0.04, 0.025], paint, paint, stripe];
  const planks = (points, color) => m.face(points, color, MAT.hull).lastUVs(points.map((p) => [p[0], p[1]]));
  for (let i = 0; i < N; i++) {
    const a = station(i), b = station(i + 1);
    for (let k = 0; k < 4; k++) {
      planks([a[k], b[k], b[k + 1], a[k + 1]], colors[k]);
      const f = (p) => [p[0], p[1], -p[2]];
      planks([f(b[k]), f(a[k]), f(a[k + 1]), f(b[k + 1])], colors[k]);
    }
    // the rubbing strake, bare timber where it has been scraped along the quay
    for (const side of [1, -1]) m.rod([a[3][0], a[3][1], a[3][2] * side * 1.015], [b[3][0], b[3][1], b[3][2] * side * 1.015], 0.09, [0.16, 0.09, 0.045], MAT.wood);
    // deck and gunwale rail
    const da = [a[4][0], a[4][1] - 0.2, a[4][2] * 0.94], db = [b[4][0], b[4][1] - 0.2, b[4][2] * 0.94];
    m.face([da, db, [db[0], db[1], -db[2]], [da[0], da[1], -da[2]]], WOOD, MAT.wood);
    for (const side of [1, -1]) m.rod([a[4][0], a[4][1], a[4][2] * side], [b[4][0], b[4][1], b[4][2] * side], 0.11, WHITE, MAT.paint);
  }
  const s = station(0);
  planks([[s[4][0], s[4][1], -s[4][2]], [s[1][0], s[1][1], -s[1][2]], s[1], s[4]], paint);
}

function fishingBoat(rand, paint, stripe, L = 8.5) {
  const m = new Mesher();
  m.setWear(0.85, 2);
  hull(m, L, L * 0.34, paint, stripe);
  // old tyres hung over the side as fenders
  for (const [fx, side] of [[-0.24, 1], [0.04, 1], [-0.12, -1], [0.17, -1]]) {
    const z = side * (L * 0.17 + 0.12), y = 0.16 + rand() * 0.16;
    m.lathe(fx * L, z, [[0.08, y], [0.24, y + 0.07], [0.24, y + 0.2], [0.08, y + 0.27]], 9, [0.018, 0.018, 0.02], MAT.cloth);
    m.rod([fx * L, y + 0.27, z], [fx * L, 0.75, z - side * 0.14], 0.03, [0.3, 0.24, 0.14], MAT.cloth);
  }
  const cab = -L * 0.22;
  m.box(cab, 0.5, 0, L * 0.22, 1.45, L * 0.2, WHITE, MAT.paint);
  m.box(cab, 1.25, 0, L * 0.225, 0.5, L * 0.205, [0.04, 0.06, 0.08], MAT.glass, { top: false });
  m.box(cab, 1.95, 0, L * 0.27, 0.12, L * 0.25, stripe, MAT.paint);
  const mast = L * 0.12, h = 4.2 + rand() * 2.6;
  m.rod([mast, 0.4, 0], [mast, h, 0], 0.13, WOOD, MAT.wood);
  m.rod([mast, 2.1, 0], [mast + L * 0.28, 2.5, 0], 0.09, WOOD, MAT.wood);
  m.rod([mast, h, 0], [L * 0.52, 1.4, 0], 0.035, DARK, MAT.metal);
  m.rod([mast, h, 0], [-L * 0.47, 1.2, 0], 0.035, DARK, MAT.metal);
  m.box(mast, h - 0.35, 0.28, 0.02, 0.35, 0.5, [0.7, 0.1, 0.05], MAT.cloth);
  // floats, a coil of net, crates
  for (let i = 0; i < 3; i++) {
    const bx = L * 0.08 - i * 0.7;
    m.lathe(bx, L * 0.15, [[0.02, 0.45], [0.2, 0.65], [0.2, 0.8], [0.02, 1.0]], 8, [0.85, 0.28, 0.03], MAT.paint);
  }
  m.lathe(L * 0.27, 0, [[0.75, 0.55], [0.55, 0.85], [0.05, 1.0]], 10, [0.05, 0.22, 0.2], MAT.cloth);
  m.box(-L * 0.4, 0.62, 0, 0.7, 0.4, 0.9, WOOD, MAT.wood);
  return m.build();
}

/** A sail as a curved surface: surface(across, up) -> point, with smooth normals and its own coordinates. */
function sail(m, surface, color) {
  const across = 12, up = 22;
  const normal = (c, f) => {
    const e = 0.01;
    const at = (a, b) => new THREE.Vector3(...surface(Math.min(1, Math.max(0, a)), Math.min(0.995, Math.max(0, b))));
    const dc = at(c + e, f).sub(at(c - e, f)), df = at(c, f + e).sub(at(c, f - e));
    return dc.cross(df).normalize().toArray();
  };
  for (let i = 0; i < up; i++) {
    for (let j = 0; j < across; j++) {
      const uv = [[j / across, i / up], [(j + 1) / across, i / up], [(j + 1) / across, (i + 1) / up], [j / across, (i + 1) / up]];
      m.face(uv.map(([c, f]) => surface(c, f)), color, MAT.sail, uv.map(([c, f]) => normal(c, f))).lastUVs(uv);
    }
  }
}

function sailboat() {
  const m = new Mesher();
  m.setWear(0.6, 2);
  hull(m, 11, 3.1, WHITE, [0.04, 0.1, 0.3]);
  m.box(-0.6, 0.45, 0, 3.6, 0.75, 1.7, WHITE, MAT.paint);
  m.rod([0.8, 0.5, 0], [0.8, 14, 0], 0.17, [0.7, 0.7, 0.68], MAT.metal);
  m.rod([0.8, 2.0, 0], [-4.4, 2.0, 0.5], 0.12, [0.7, 0.7, 0.68], MAT.metal);
  const cloth = [0.86, 0.8, 0.66];
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // mainsail: full of wind, the foot sagging off the boom, soft creases running from the mast
  sail(m, (c, f) => {
    const luff = [0.75, 2.15 + f * 11.65, 0.02];
    const leech = [0.75 - 4.9 * (1 - f) - Math.sin(f * Math.PI) * 0.45, 2.15 + f * 11.5, 0.5 * (1 - f)];
    const p = mix(luff, leech, c);
    const full = Math.sin(Math.PI * c ** 0.82);
    p[2] += full * (1 - f * 0.65) * 0.95 + Math.sin(f * 23 + c * 9) * 0.045 * full * (1 - c);
    p[1] -= full * (1 - f) ** 5 * 0.34;
    return p;
  }, cloth);
  sail(m, (c, f) => {
    const stay = [5.4 - 4.4 * f, 1.3 + f * 10.6, 0];
    const clew = [1.0 - 0.2 * (1 - f), 1.75 + f * 10.15, 0.55 * (1 - f)];
    const p = mix(stay, clew, c);
    const full = Math.sin(Math.PI * c ** 0.8);
    p[2] += full * (1 - f * 0.7) * 0.8 + Math.sin(f * 19 - c * 7) * 0.035 * full;
    p[1] -= full * (1 - f) ** 4 * 0.28;
    return p;
  }, cloth);
  m.rod([5.6, 1.4, 0], [0.8, 13.6, 0], 0.03, DARK, MAT.metal);
  m.rod([-5.4, 1.1, 0], [0.8, 14, 0], 0.03, DARK, MAT.metal);
  return m.build();
}

/** A fishing boat running home past us as we come out of the wave: where it is, and where it points. */
export function homeBoat(t) {
  const vx = 4.7, vz = -3.3, d = t - 72;
  return { x: -573 + vx * d, z: 138.5 + vz * d, heading: Math.atan2(-vz, vx) };
}

// [x, z, heading, paint, stripe, length]
const MOORED = [
  [-152, -33, 0.15, [0.82, 0.8, 0.74], [0.55, 0.05, 0.03], 8.2],
  [-170, -35, 3.2, [0.05, 0.22, 0.42], [0.85, 0.82, 0.7], 9.0],
  [-196, -34, 0.05, [0.82, 0.8, 0.74], [0.04, 0.28, 0.22], 7.4],
  [-219, -32, -0.12, [0.62, 0.08, 0.04], [0.85, 0.82, 0.7], 8.6],
  [-254, -29, 2.9, [0.82, 0.8, 0.74], [0.05, 0.18, 0.45], 9.4],
  [-278, -17, -0.7, [0.05, 0.3, 0.3], [0.85, 0.65, 0.1], 7.8],
  [-228, 11, 1.9, [0.84, 0.82, 0.76], [0.6, 0.07, 0.03], 11.5],
  [-194, -9, 0.8, [0.07, 0.16, 0.36], [0.8, 0.78, 0.7], 7.0],
  [-292, 8, 1.1, [0.8, 0.55, 0.12], [0.05, 0.12, 0.25], 6.6],
];

export function buildBoats(material) {
  const rand = rng(88);
  const boats = [];
  const add = (geo, motion) => {
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    boats.push({ mesh, motion });
    return mesh;
  };
  MOORED.forEach(([x, z, heading, paint, stripe, L], i) => {
    add(fishingBoat(rand, paint, stripe, L), (t) => ({ x, z, heading: heading + Math.sin(t * 0.31 + i) * 0.06, calm: 0.35, phase: i * 1.7 }));
  });
  // heading out of the harbour as we arrive
  const runner = add(fishingBoat(rand, [0.84, 0.82, 0.76], [0.55, 0.05, 0.03], 9.6), (t) => ({
    x: -250 - 0.95 * 4.6 * (t - 57), z: 21 + 0.31 * 4.6 * (t - 57), heading: Math.atan2(-0.31, -0.95), calm: 0.4, phase: 0.4,
  }));
  // The yacht drops out of frame in the swell at 69.3 s. While nobody is looking it is moved well off, or the
  // camera climbs back over its masthead and the sail flashes up in the corner. (Flying by hand runs from 200 s.)
  add(sailboat(), (t) => {
    const away = t > 71 && t < 200 ? 1 : 0;
    return { x: -516 + 0.35 * 2.4 * (t - SEA_SHIFT - 33) - 150 * away, z: 99 - 0.94 * 2.4 * (t - SEA_SHIFT - 33) - 240 * away, heading: Math.atan2(0.94, 0.35), calm: 1, phase: 2.2, heel: 0.16 };
  });
  const home = add(fishingBoat(rand, [0.05, 0.2, 0.38], [0.86, 0.82, 0.68], 9.2), (t) => ({ ...homeBoat(t), calm: 0.75, phase: 3.1 }));

  const wake = new THREE.Vector4();
  return {
    meshes: boats.map((b) => b.mesh),
    runner,
    wake,
    update(t, runnerTime = t, homeTime = t) {
      // the boat that left the harbour is far astern by the time the one coming home appears
      const homing = homeTime > 62;
      home.visible = homing;
      for (const b of boats) {
        const s = b.motion(b.mesh === runner ? runnerTime : b.mesh === home ? homeTime : t);
        const bob = Math.sin(t * 1.5 + s.phase) * 0.16 + Math.sin(t * 2.3 + s.phase * 2) * 0.07;
        b.mesh.position.set(s.x, bob * s.calm * 1.6, s.z);
        b.mesh.rotation.set(
          Math.sin(t * 1.15 + s.phase) * 0.08 * s.calm + (s.heel || 0),
          s.heading,
          Math.sin(t * 0.9 + s.phase * 1.3) * 0.06 * s.calm,
          'YXZ',
        );
        b.mesh.updateMatrixWorld();
        if (b.mesh === (homing ? home : runner)) wake.set(s.x - Math.cos(s.heading) * 4, s.z + Math.sin(s.heading) * 4, Math.cos(s.heading), -Math.sin(s.heading));
      }
    },
  };
}
