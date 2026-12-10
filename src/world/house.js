// One house, never quite like the next: tiled or flat roof, sagging ridges, odd-sized windows with shutters
// hanging as they were left, and whatever the people inside have put out.
import { MAT } from './mesher.js';
import { BLOOMS, GREEN, pick, tone, leaves, pot, laundry } from './clutter.js';

const GLASS = [0.03, 0.04, 0.05];
const FRAMES = [[0.8, 0.77, 0.7], [0.64, 0.55, 0.4], [0.78, 0.7, 0.55], [0.55, 0.45, 0.32]];
const SHUTTERS = [[0.05, 0.19, 0.22], [0.08, 0.18, 0.08], [0.2, 0.065, 0.03], [0.05, 0.11, 0.3], [0.38, 0.38, 0.32], [0.1, 0.28, 0.33], [0.27, 0.16, 0.065]];
const IRON = [0.035, 0.032, 0.03];
const STONE = [0.5, 0.4, 0.26];

function window_(m, rand, x, y, s) {
  // drawn on the plane z = 0, facing +z
  const { w, h, shutter, frame } = s;
  m.box(x, y - 0.09, 0, w + 0.2, h + 0.19, 0.09, frame, MAT.stone);
  m.box(x, y, 0.05, w, h, 0.04, GLASS, MAT.glass);
  m.box(x, y + h * s.bar, 0.08, w, 0.05, 0.02, frame, MAT.wood);
  m.box(x, y, 0.08, 0.05, h, 0.02, frame, MAT.wood);
  m.box(x, y - 0.17, 0.12, w + 0.34, 0.11, 0.26, frame, MAT.stone);
  if (s.lintel) m.box(x, y + h + 0.08, 0.1, w + 0.36, 0.17, 0.18, frame, MAT.stone);
  if (shutter) {
    const mode = rand();
    const c = tone(shutter, 0.65 + rand() * 0.7);
    for (const side of [-1, 1]) {
      if (mode > 0.93 && side > 0) continue;
      if (mode < 0.5) m.box(x + side * w * 0.77, y, 0.1, w * 0.5, h, 0.06, c, MAT.wood);
      else if (mode < 0.68) m.box(x + side * w * 0.25, y, 0.13, w * 0.49, h, 0.06, c, MAT.wood);
      else {
        // left ajar on its hinge
        m.push([x + side * w * 0.52, y, 0.12], -side * (0.5 + rand() * 1.1));
        m.box(side * w * 0.24, 0, 0, w * 0.48, h, 0.055, c, MAT.wood);
        m.pop();
      }
    }
  }
  if (rand() < s.flowers) {
    m.box(x, y - 0.44, 0.26, w + 0.12, 0.22, 0.26, tone([0.36, 0.17, 0.075], 0.7 + rand() * 0.6), MAT.wood);
    leaves(m, rand, x, y - 0.14, 0.34, w * 0.68, 0.24, 0.2, 16, 0.27, s.bloom);
  }
}

function chimney(m, rand, x, z, base, top, wall) {
  const cw = 0.42 + rand() * 0.34;
  m.box(x, base, z, cw, top - base, cw * 0.85, tone(wall, 0.85), MAT.plaster);
  m.box(x, top, z, cw + 0.18, 0.1, cw * 0.85 + 0.18, [0.4, 0.17, 0.08], MAT.tile);
  if (rand() < 0.6) m.lathe(x, z, [[0.14, top + 0.1], [0.1, top + 0.5], [0.15, top + 0.52], [0.01, top + 0.5]], 7, [0.45, 0.18, 0.08], MAT.stone);
}

function tiledRoof(m, rand, w, d, h, wall, roof, hip, age) {
  const rise = (Math.min(w, d) / 2) * (0.38 + rand() * 0.24);
  const e = 0.32 + rand() * 0.22;
  const a = -w / 2 - e, b = w / 2 + e, f = d / 2 + e, g = -d / 2 - e;
  const yy = h - 0.08;
  const sag = (0.05 + rand() * 0.24) * age;
  const inset = hip ? Math.min(w * 0.32, d * 0.5) : 0;
  const r0 = a + inset, r1 = b - inset;
  const SEG = 4;
  const dips = Array.from({ length: SEG + 1 }, (_, i) => Math.sin((i / SEG) * Math.PI) * sag + (i % SEG ? (rand() - 0.5) * 0.07 : 0));
  const eave = (i, z) => [a + ((b - a) * i) / SEG, yy - dips[i] * 0.35, z];
  const ridge = (i) => [r0 + ((r1 - r0) * i) / SEG, h + rise - dips[i], 0];
  for (let i = 0; i < SEG; i++) {
    m.face([eave(i, f), eave(i + 1, f), ridge(i + 1), ridge(i)], roof, MAT.tile);
    m.face([eave(i + 1, g), eave(i, g), ridge(i), ridge(i + 1)], roof, MAT.tile);
  }
  if (hip) {
    m.face([eave(SEG, f), eave(SEG, g), ridge(SEG)], roof, MAT.tile);
    m.face([eave(0, g), eave(0, f), ridge(0)], roof, MAT.tile);
  } else {
    m.face([[w / 2, h, d / 2], [w / 2, h, -d / 2], [w / 2, h + rise, 0]], wall, MAT.plaster);
    m.face([[-w / 2, h, -d / 2], [-w / 2, h, d / 2], [-w / 2, h + rise, 0]], wall, MAT.plaster);
  }
  // the scalloped edge of the lowest course
  for (const z of [f, g]) {
    for (let x = a + 0.15; x < b - 0.1; x += 0.31) {
      const i = Math.min(SEG - 1, Math.floor(((x - a) / (b - a)) * SEG));
      const y = eave(i, z)[1] + (eave(i + 1, z)[1] - eave(i, z)[1]) * (((x - a) / (b - a)) * SEG - i);
      if (rand() < 0.06) continue;
      m.box(x, y - 0.09 + (rand() - 0.5) * 0.04, z + (rand() - 0.5) * 0.09, 0.19, 0.11, 0.2, tone(roof, 0.6 + rand() * 0.7), MAT.stone);
    }
  }
  // ridge tiles, each bedded a little crooked
  const along = Math.max(1, Math.round((r1 - r0) / 0.42));
  for (let k = 0; k <= along; k++) {
    const s = (k / along) * SEG, i = Math.min(SEG - 1, Math.floor(s));
    const p = ridge(i), q = ridge(i + 1);
    m.box(p[0] + (q[0] - p[0]) * (s - i), p[1] + (q[1] - p[1]) * (s - i) - 0.05 + (rand() - 0.5) * 0.05, (rand() - 0.5) * 0.05, 0.4, 0.16, 0.28, tone(roof, 0.8 + rand() * 0.6), MAT.stone);
  }
  const count = rand() < 0.8 ? (rand() < 0.35 ? 2 : 1) : 0;
  for (let c = 0; c < count; c++) {
    const z = (rand() - 0.5) * d * 0.6;
    chimney(m, rand, (rand() - 0.5) * w * 0.65, z, h + rise * 0.15, h + rise * (1 - Math.abs(z) / (d / 2 + e)) + 0.55 + rand() * 0.5, wall);
  }
  if (rand() < 0.22) {
    const x = (rand() - 0.5) * w * 0.5, top = h + rise + 1.2 + rand();
    m.rod([x, h + rise * 0.7, 0], [x, top, 0], 0.05, IRON, MAT.metal);
    for (let k = 0; k < 3; k++) m.rod([x - 0.35 + k * 0.05, top - k * 0.22, 0], [x + 0.35 - k * 0.05, top - k * 0.22, 0], 0.035, IRON, MAT.metal);
  }
}

function flatRoof(m, rand, w, d, h, wall) {
  m.face([[-w / 2, h - 0.05, d / 2], [w / 2, h - 0.05, d / 2], [w / 2, h - 0.05, -d / 2], [-w / 2, h - 0.05, -d / 2]], [0.46, 0.25, 0.13], MAT.cobble);
  const ph = 0.45 + rand() * 0.4;
  for (const [x, z, bw, bd] of [[0, d / 2 - 0.1, w, 0.2], [0, -d / 2 + 0.1, w, 0.2], [w / 2 - 0.1, 0, 0.2, d], [-w / 2 + 0.1, 0, 0.2, d]]) {
    m.box(x, h - 0.1, z, bw, ph, bd, wall, MAT.plaster);
    m.box(x, h - 0.1 + ph, z, bw + 0.1, 0.08, bd + 0.1, STONE, MAT.stone);
  }
  if (rand() < 0.55) {
    // vine pergola
    const px = (rand() - 0.5) * w * 0.4, pw = w * 0.42, pd = d * 0.62;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) m.rod([px + (sx * pw) / 2, h, (sz * pd) / 2], [px + (sx * pw) / 2, h + 2.15, (sz * pd) / 2], 0.1, [0.25, 0.15, 0.07], MAT.wood);
    for (let k = 0; k <= 4; k++) m.rod([px - pw / 2 - 0.2, h + 2.15, -pd / 2 + (pd * k) / 4], [px + pw / 2 + 0.2, h + 2.15, -pd / 2 + (pd * k) / 4], 0.08, [0.25, 0.15, 0.07], MAT.wood);
    leaves(m, rand, px, h + 2.3, 0, pw * 0.65, 0.22, pd * 0.65, 60, 0.55, rand() < 0.5 ? BLOOMS[0] : GREEN);
  }
  if (rand() < 0.55) laundry(m, rand, [-w / 2 + 0.35, h + 1.7, -d / 2 + 0.6], [w / 2 - 0.35, h + 1.7, -d / 2 + 0.6]);
  for (const sx of [-w / 2 + 0.35, w / 2 - 0.35]) m.rod([sx, h, -d / 2 + 0.6], [sx, h + 1.75, -d / 2 + 0.6], 0.07, IRON, MAT.metal);
  for (let i = 0; i < 4; i++) if (rand() < 0.6) pot(m, rand, (rand() - 0.5) * (w - 1), h, d / 2 - 0.5, 0.8 + rand() * 0.5);
  if (rand() < 0.45) {
    const x = w / 2 - 1, z = -d / 2 + 1.4;
    m.lathe(x, z, [[0.5, h + 0.35], [0.55, h + 1.45], [0.4, h + 1.6], [0.01, h + 1.62]], 10, [0.55, 0.57, 0.58], MAT.paint);
    for (const s of [-0.35, 0.35]) m.rod([x + s, h, z], [x + s, h + 0.4, z], 0.07, IRON, MAT.metal);
  }
}

/** A climber up the wall that spills out along the top. */
function creeper(m, rand, x, top, z, tint) {
  m.rod([x, -0.3, z - 0.02], [x + (rand() - 0.5), top * 0.8, z - 0.02], 0.09, [0.13, 0.08, 0.04], MAT.wood);
  for (let k = 0; k < 16; k++) {
    const f = k / 15;
    const spread = 0.25 + Math.max(0, f - 0.6) * 3.4;
    leaves(m, rand, x + (rand() - 0.5) * spread * 1.6, f * top + (rand() - 0.5) * 0.5, z + 0.14, 0.3 + spread * 0.4, 0.42, 0.18, 13, 0.34, f > 0.35 || rand() < 0.3 ? tint : GREEN);
  }
}

export function house(m, rand, o) {
  const { x, y, z, rot, w, d, floors, wall, roof } = o;
  const age = o.age ?? 0.12 + Math.pow(rand(), 0.8) * 0.88;
  const style = o.style ?? (rand() < 0.15 ? 'flat' : rand() < 0.3 ? 'hip' : 'gable');
  const turned = style === 'gable' && w < 8 && rand() < 0.3;
  const fh = 2.7 + rand() * 0.4;
  const h = floors * fh + 0.2 + rand() * 0.45;
  const roofShade = tone(roof, 0.8 + rand() * 0.35);
  m.push([x, y, z], rot);
  m.setWear(age, h);
  // walls run down into the slope
  m.box(0, -5, 0, w, h + 5, d, wall, MAT.plaster, { top: false });
  if (rand() < 0.55) m.box(0, -5, 0, w + 0.16, 5.35 + rand() * 0.75, d + 0.16, tone(STONE, 0.75 + rand() * 0.4), MAT.stone);

  if (style === 'flat') flatRoof(m, rand, w, d, h, wall);
  else if (turned) {
    // gable end to the sea
    m.push([0, 0, 0], Math.PI / 2);
    tiledRoof(m, rand, d, w, h, wall, roofShade, false, age);
    m.pop();
  } else tiledRoof(m, rand, w, d, h, wall, roofShade, style === 'hip', age);

  const spec = {
    w: 0.66 + rand() * 0.42, h: 0.95 + rand() * 0.6, bar: 0.45 + rand() * 0.28, lintel: rand() < 0.3,
    frame: pick(rand, FRAMES), shutter: rand() < 0.8 ? pick(rand, SHUTTERS) : null,
    flowers: rand() < 0.45 ? 0.35 : 0.04, bloom: pick(rand, BLOOMS),
  };
  const faces = [
    { rot: 0, width: w, depth: d / 2, front: true },
    { rot: Math.PI / 2, width: d, depth: w / 2 },
    { rot: -Math.PI / 2, width: d, depth: w / 2 },
    { rot: Math.PI, width: w, depth: d / 2 },
  ];
  faces.forEach((face, fi) => {
    const cols = Math.max(1, Math.floor((face.width - 0.7) / (1.9 + rand() * 0.7)));
    m.push([Math.sin(face.rot) * (face.depth + 0.01), 0, Math.cos(face.rot) * (face.depth + 0.01)], face.rot);
    const door = face.front ? (rand() * cols) | 0 : -1;
    for (let floor = 0; floor < floors; floor++) {
      for (let c = 0; c < cols; c++) {
        const wx = (c - (cols - 1) / 2) * (face.width / (cols + 0.2)) + (rand() - 0.5) * 0.35;
        if (floor === 0 && c === door) {
          const dc = tone(spec.shutter || [0.2, 0.11, 0.05], 0.6 + rand() * 0.7);
          m.box(wx, 0, 0, 1.4, 2.35, 0.09, spec.frame, MAT.stone);
          if (rand() < 0.4) m.lathe(wx, 0, [[0.7, 2.3], [0.55, 2.7], [0.01, 2.9]], 10, spec.frame, MAT.stone);
          m.box(wx, 0, 0.04, 1.05, 2.15, 0.05, dc, MAT.wood);
          m.box(wx, -0.5, 0.35, 1.6, 0.55, 0.65, STONE, MAT.stone);
          m.box(wx, -0.8, 0.75, 1.9, 0.65, 0.5, STONE, MAT.stone);
          if (rand() < 0.75) pot(m, rand, wx - 1.05, 0, 0.35, 0.8 + rand() * 0.7);
          if (rand() < 0.5) pot(m, rand, wx + 1.05, 0, 0.35, 0.7 + rand() * 0.6);
          continue;
        }
        if (rand() < (face.front ? 0.12 : 0.48)) continue;
        const small = rand() < 0.14;
        window_(m, rand, wx, floor * fh + 1.0 + (small ? 0.3 : (rand() - 0.5) * 0.16), small ? { ...spec, w: spec.w * 0.65, h: spec.h * 0.55 } : spec);
      }
    }
    // downpipe at one corner
    if (fi < 2 && rand() < 0.5) m.rod([face.width / 2 - 0.15, -0.2, 0.09], [face.width / 2 - 0.15, h - 0.15, 0.09], 0.11, rand() < 0.5 ? [0.2, 0.1, 0.06] : [0.3, 0.31, 0.3], MAT.paint);
    m.pop();
  });

  const front = d / 2;
  // balcony, awning or a line of washing across the sea front
  const extra = rand();
  if (floors > 1 && extra < 0.34) {
    const bw = w * (0.4 + rand() * 0.45), by = fh + 0.7, bx = (rand() - 0.5) * (w - bw) * 0.8;
    m.box(bx, by, front + 0.5, bw, 0.14, 1.0, spec.frame, MAT.stone);
    for (const s of [-1, 1]) m.box(bx + (s * bw) / 3, by - 0.3, front + 0.25, 0.14, 0.3, 0.5, spec.frame, MAT.stone);
    const posts = Math.round(bw / 0.22);
    for (let i = 0; i <= posts; i++) m.rod([bx - bw / 2 + (i * bw) / posts, by + 0.1, front + 0.95], [bx - bw / 2 + (i * bw) / posts, by + 1.05, front + 0.95], 0.04, IRON, MAT.metal);
    m.rod([bx - bw / 2, by + 1.05, front + 0.95], [bx + bw / 2, by + 1.05, front + 0.95], 0.08, IRON, MAT.metal);
    for (let i = 0; i < 3; i++) if (rand() < 0.6) pot(m, rand, bx + (rand() - 0.5) * (bw - 0.5), by + 0.14, front + 0.6, 0.65);
    if (rand() < 0.4) laundry(m, rand, [bx - bw / 2 + 0.1, by + 1.03, front + 1.04], [bx + bw / 2 - 0.1, by + 1.03, front + 1.04]);
  } else if (extra < 0.52) {
    const c = pick(rand, [[0.62, 0.07, 0.035], [0.04, 0.19, 0.43], [0.8, 0.7, 0.46], [0.05, 0.28, 0.2], [0.8, 0.42, 0.03]]);
    const aw = w * (0.45 + rand() * 0.4), n = Math.round(aw / 0.42);
    for (let i = 0; i < n; i++) {
      const p = -aw / 2 + (aw * i) / n, q = -aw / 2 + (aw * (i + 1)) / n;
      const col = i % 2 ? c : [0.82, 0.78, 0.66];
      m.face([[p, 2.3, front + 1.4], [q, 2.3, front + 1.4], [q, 2.92, front + 0.03], [p, 2.92, front + 0.03]], col, MAT.cloth);
      m.face([[p, 2.08, front + 1.42], [q, 2.08, front + 1.42], [q, 2.3, front + 1.4], [p, 2.3, front + 1.4]], col, MAT.cloth);
    }
  } else if (extra < 0.66) {
    const ly = (floors > 1 ? fh : 0) + 2.45;
    laundry(m, rand, [-w / 2 + 0.2, ly, front + 0.55], [w / 2 - 0.2, ly, front + 0.55]);
  }
  if (rand() < 0.24) creeper(m, rand, (rand() < 0.5 ? -1 : 1) * (w / 2 - 0.5), h * (0.65 + rand() * 0.35), front, rand() < 0.65 ? BLOOMS[0] : GREEN);

  // a lean-to or a room added later
  if (rand() < 0.4) {
    const side = rand() < 0.5 ? -1 : 1;
    const aw = 1.8 + rand() * 2.2, ah = 2.3 + rand() * 1.3, ad = d * (0.5 + rand() * 0.42);
    const ax = side * (w / 2 + aw / 2 - 0.05), az = (rand() - 0.5) * (d - ad) + 0.1;
    const coat = rand() < 0.5 ? wall : tone(wall, 0.72 + rand() * 0.2);
    m.setWear(Math.min(1, age + 0.25), ah);
    m.box(ax, -5, az, aw, ah + 5, ad, coat, MAT.plaster);
    if (rand() < 0.65) {
      const inner = ax - (side * aw) / 2, outer = ax + side * (aw / 2 + 0.3);
      const pts = [[inner, ah + 0.85, az + ad / 2 + 0.2], [outer, ah + 0.05, az + ad / 2 + 0.2], [outer, ah + 0.05, az - ad / 2 - 0.2], [inner, ah + 0.85, az - ad / 2 - 0.2]];
      m.face(side > 0 ? pts : [pts[1], pts[0], pts[3], pts[2]], tone(roofShade, 0.75 + rand() * 0.4), MAT.tile);
      for (const s of [-1, 1]) m.face([[inner, ah, az + (s * ad) / 2], [outer - side * 0.3, ah, az + (s * ad) / 2], [inner, ah + 0.78, az + (s * ad) / 2]], coat, MAT.plaster);
    } else {
      for (let i = 0; i < 3; i++) pot(m, rand, ax + (rand() - 0.5) * aw * 0.7, ah, az + (rand() - 0.5) * ad * 0.7);
    }
    m.push([ax, 0, az + ad / 2 + 0.01], 0);
    window_(m, rand, 0, 0.95, { ...spec, w: 0.6, h: 0.75 });
    m.pop();
  }
  // stone steps up the front to the floor above
  if (floors > 1 && extra >= 0.66 && rand() < 0.45) {
    const dir = rand() < 0.5 ? 1 : -1;
    const steps = 11;
    for (let i = 0; i < steps; i++) m.box(-dir * (w / 2 - 0.3) + dir * i * 0.34, -1.2, front + 0.55, 0.36, 1.2 + ((i + 1) * fh) / steps, 1.05, tone(STONE, 0.9 + rand() * 0.2), MAT.stone);
    m.rod([-dir * (w / 2 - 0.3), 1.2, front + 1.05], [-dir * (w / 2 - 0.3) + dir * 3.4, fh + 1.0, front + 1.05], 0.07, IRON, MAT.metal);
  }
  m.pop();
  m.setWear(0.3, 8);
}
