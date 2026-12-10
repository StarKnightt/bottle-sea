// Scrub, umbrella pines and cypresses, and a thick pelt of wind-bent grass and wildflowers: leaf cards painted
// in code and instanced across the tops and ledges.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wgslFn, texture, sampler, samplerComparison, attribute, uv, positionWorld, positionLocal, normalWorldGeometry, screenCoordinate, vec3, vec4, sin, cos } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { rng, fbm2 } from '../core/math.js';
import { skyLib, shadowLib } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';
import { column, groundHeight, villageWeight } from './island.js';
import { cameraAt } from '../film/camera.js';
import { FALLS } from './places.js';

function leafTexture(seed, { count, length, width, colors, spread = 1 }) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(seed);
  // a few twigs
  g.strokeStyle = 'rgb(70,52,32)';
  g.lineWidth = 3;
  for (let i = 0; i < 9; i++) {
    g.beginPath();
    g.moveTo(128, 190);
    g.quadraticCurveTo(128 + (r() - 0.5) * 90, 150, 128 + (r() - 0.5) * 190, 40 + r() * 130);
    g.stroke();
  }
  // leaves in clumps, darker underneath and in the middle
  const clumps = Array.from({ length: 16 }, () => {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 78 * spread;
    return [128 + Math.cos(a) * d, 128 + Math.sin(a) * d * 0.82, 20 + r() * 24];
  });
  for (let i = 0; i < count; i++) {
    const [cx, cy, cr] = clumps[i % clumps.length];
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * cr;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const base = colors[(r() * colors.length) | 0];
    const shade = 0.62 + (1 - y / size) * 0.6 + (r() - 0.5) * 0.3 + (i / count - 0.5) * 0.3;
    g.fillStyle = `rgb(${base.map((v) => Math.min(255, v * shade) | 0).join(',')})`;
    g.save();
    g.translate(x, y);
    g.rotate(r() * Math.PI * 2);
    g.beginPath();
    g.ellipse(0, 0, length * (0.6 + r() * 0.8), width * (0.6 + r() * 0.8), 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = false;
  return t;
}

/** Blades rising from the bottom edge of the card, with a few flower heads if asked. */
function grassTexture(seed, flowers) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(seed);
  const blades = flowers ? [[82, 100, 46], [112, 112, 62]] : [[142, 132, 70], [96, 108, 48], [68, 92, 38], [168, 152, 94], [84, 108, 44]];
  for (let i = 0; i < (flowers ? 90 : 190); i++) {
    const x = 128 + (r() - 0.5) * 170 * (0.4 + r() * 0.6), w = 1.6 + r() * 2.6;
    const tall = (flowers ? 60 : 90) + r() * (flowers ? 90 : 160);
    const tx = x + (r() - 0.5) * 130, ty = size - tall;
    const cx = x + (tx - x) * 0.25, cy = size - tall * 0.72;
    const base = blades[(r() * blades.length) | 0];
    const shade = 0.75 + r() * 0.5;
    g.fillStyle = `rgb(${base.map((v) => Math.min(255, v * shade) | 0).join(',')})`;
    g.beginPath();
    g.moveTo(x - w, size);
    g.quadraticCurveTo(cx - w * 0.7, cy, tx, ty);
    g.quadraticCurveTo(cx + w * 0.7, cy, x + w, size);
    g.fill();
  }
  if (flowers) {
    const heads = [[246, 198, 28], [246, 198, 28], [240, 236, 222], [214, 66, 130], [148, 100, 196], [232, 92, 34]];
    const color = heads[seed % heads.length];
    for (let i = 0; i < 34; i++) {
      const x = 128 + (r() - 0.5) * 200, y = 46 + r() * 140, s = 5 + r() * 6;
      g.strokeStyle = 'rgb(92,116,40)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(128 + (x - 128) * 0.35, size);
      g.quadraticCurveTo(x, y + 60, x, y);
      g.stroke();
      const k = 0.85 + r() * 0.3;
      g.fillStyle = `rgb(${color.map((v) => Math.min(255, v * k) | 0).join(',')})`;
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * 6.283 + i;
        g.beginPath();
        g.ellipse(x + Math.cos(a) * s * 0.6, y + Math.sin(a) * s * 0.45, s * 0.62, s * 0.4, a, 0, 6.283);
        g.fill();
      }
      g.fillStyle = 'rgb(250,176,20)';
      g.beginPath();
      g.arc(x, y, s * 0.28, 0, 6.283);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = false;
  return t;
}

/** Three crossed cards standing on the ground. */
function tuftGeometry(w, h) {
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.PlaneGeometry(w, h);
    g.translate((k - 1) * 0.18, h / 2 - 0.08, (k - 1) * 0.14);
    g.rotateY((k * Math.PI) / 3);
    const uvs = g.attributes.uv, n = g.attributes.normal;
    for (let i = 0; i < uvs.count; i++) {
      uvs.setY(i, 1 - uvs.getY(i));
      const a = (k * Math.PI) / 3;
      n.setXYZ(i, Math.sin(a) * 0.35, 0.94, Math.cos(a) * 0.35);
    }
    g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(uvs.count).fill(2), 1));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

const leafShade = wgslFn(/* wgsl */`
fn leafShade(frag: vec4f, wp: vec3f, nrm: vec3f, uvv: vec2f, kind: f32, cam: vec3f,
  sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, fog: f32, skyAmb: vec3f, gndAmb: vec3f, clip: f32,
  leaves: texture_2d<f32>, s: sampler, smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f) -> vec4f {
  let tex = textureSample(leaves, s, uvv);
  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;
  let cut = mix(0.45, 0.2, smoothstep(30.0, 250.0, dist));
  if (kind > 0.5 && tex.a < cut) { discard; }
  // grass thins out into the ground colour with distance
  if (kind > 1.5 && fract(52.9829189 * fract(dot(frag.xy, vec2f(0.06711056, 0.00583715)))) < smoothstep(150.0, 290.0, dist)) { discard; }
  if (bottleOutside(wp, clip)) { discard; }
  let n = normalize(nrm);
  let shadow = sunShadow(wp + n * select(1.4, 0.7, kind > 1.5), smat, smap, sh, 2.0);
  // each plant a slightly different green
  let tint = fract(sin(dot(floor(wp.xz * 0.23), vec2f(12.9898, 78.233))) * 43758.5453);
  var albedo = tex.rgb / max(tex.a, 0.35) * mix(vec3f(0.7, 0.76, 0.68), vec3f(1.12, 0.98, 0.8), tint);
  if (kind < 0.5) { albedo = vec3f(0.11, 0.065, 0.036) * (0.8 + 0.4 * tint); }
  let wrap = clamp((dot(n, sun) + 0.45) / 1.45, 0.0, 1.0);
  let through = pow(max(dot(-V, sun), 0.0), 3.0) * 0.9 * min(kind, 1.0);
  let amb = mix(gndAmb, skyAmb, n.y * 0.5 + 0.5);
  var col = albedo * (sunCol * (wrap * 0.85 + through) * shadow + amb * 0.9);
  col = aerial(col, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(col, 2.0 + log(max(dist, 1.0)));
}
`, [skyLib, shadowLib, bottleLib]);

function card(w, h, center, quaternion, normal) {
  const g = new THREE.PlaneGeometry(w, h);
  g.applyQuaternion(quaternion);
  g.translate(center.x, center.y, center.z);
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, normal.x, normal.y, normal.z);
  g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(n.count).fill(1), 1));
  return g;
}

/** Cards scattered inside an ellipsoid, lit as if they were its surface. */
function cluster(r, count, rx, ry, rz, cy, size) {
  const parts = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const dir = new THREE.Vector3(r() - 0.5, (r() - 0.35) * 0.9, r() - 0.5).normalize();
    const d = 0.35 + r() * 0.65;
    const c = new THREE.Vector3(dir.x * rx * d, cy + dir.y * ry * d, dir.z * rz * d);
    e.set((r() - 0.5) * 1.5, r() * Math.PI * 2, (r() - 0.5) * 1.5);
    q.setFromEuler(e);
    const n = new THREE.Vector3(dir.x, dir.y + 0.45, dir.z).normalize();
    const s = size * (0.75 + r() * 0.5);
    parts.push(card(s, s * 0.9, c, q, n));
  }
  return parts;
}

function trunk(r0, r1, height, lean = 0) {
  const g = new THREE.CylinderGeometry(r1, r0, height, 6, 3);
  g.translate(0, height / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = p.getY(i) / height;
    p.setX(i, p.getX(i) + lean * f * f);
  }
  g.setAttribute('kind', new THREE.BufferAttribute(new Float32Array(p.count).fill(0), 1));
  return g;
}

function bushGeometry() {
  const r = rng(7);
  return mergeGeometries(cluster(r, 16, 1.0, 0.75, 1.0, 0.45, 1.25));
}

function pineGeometry() {
  const r = rng(23);
  const parts = [trunk(0.34, 0.17, 6.4, 0.9)];
  for (const [dx, dy, dz, s] of [[0.9, 6.9, 0, 1], [-1.1, 6.2, 0.9, 0.62], [1.9, 6.0, -1.2, 0.55]]) {
    for (const c of cluster(r, Math.round(34 * s), 3.5 * s, 1.15 * s, 3.5 * s, 0, 2.0)) {
      c.translate(dx, dy, dz);
      parts.push(c);
    }
  }
  return mergeGeometries(parts);
}

function cypressGeometry() {
  const r = rng(31);
  const parts = [trunk(0.22, 0.1, 2.2)];
  for (let i = 0; i < 11; i++) {
    const f = i / 10;
    const rad = 0.95 * Math.sin(Math.PI * (0.18 + f * 0.82)) + 0.12;
    parts.push(...cluster(r, 5, rad, 0.7, rad, 1.2 + f * 7.4, 1.5 * (1 - f * 0.45)));
  }
  return mergeGeometries(parts);
}

function material(tex, shadow, windy = false) {
  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  const t = texture(tex);
  const smap = texture(shadow.map);
  if (windy) {
    const phase = positionLocal.x.mul(0.31).add(positionLocal.z.mul(0.23));
    const gust = vec3(sin(U.time.mul(2.7).add(phase)).mul(0.13).add(0.07), 0, cos(U.time.mul(2.1).add(phase.mul(1.7))).mul(0.08));
    m.positionNode = positionLocal.add(gust.mul(uv().y.oneMinus()));
  }
  m.fragmentNode = leafShade({
    frag: vec4(screenCoordinate.xy, 0, 1), wp: positionWorld, nrm: normalWorldGeometry, uvv: uv(), kind: attribute('kind', 'float'), cam: U.camPos,
    sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon, glow: U.glow, fog: U.fog,
    skyAmb: U.skyAmb, gndAmb: U.gndAmb, clip: U.clip,
    leaves: t, s: sampler(t), smap, sh: samplerComparison(smap), smat: U.shadowMat,
  });
  return m;
}

function instanced(geo, mat, places) {
  const mesh = new THREE.InstancedMesh(geo, mat, places.length);
  const d = new THREE.Object3D();
  places.forEach(([x, y, z, s, a, sy], i) => {
    d.position.set(x, y, z);
    d.rotation.set(0, a, 0);
    d.scale.set(s, s * sy, s);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  mesh.frustumCulled = false;
  return mesh;
}

/** Every spot on the island mesh that faces up enough to hold soil. */
function soil(geometries, minUp, minY) {
  const out = [];
  for (const g of geometries) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, sky = g.attributes.sky.array;
    for (let i = 0; i < p.length; i += 3) if (n[i + 1] > minUp && p[i + 1] > minY && sky[i / 3] > 0.75) out.push(p[i], p[i + 1], p[i + 2], n[i + 1]);
  }
  return out;
}

/** Random spots from `pool`, favouring those the drone will pass close to. */
function sow(r, pool, count, { accept, scale, sink = 0, near = 0.82 }) {
  const path = [];
  for (let t = 0; t < 62; t += 0.25) path.push(cameraAt(t).pos);
  const out = [];
  const n = pool.length / 4;
  for (let tries = 0; out.length < count && tries < count * 12; tries++) {
    const i = ((r() * n) | 0) * 4;
    const x = pool[i] + (r() - 0.5) * 1.3, y = pool[i + 1], z = pool[i + 2] + (r() - 0.5) * 1.3;
    if (r() < near && !path.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < 2300 && Math.abs(q.y - y) < 60)) continue;
    if (!accept(x, y, z, pool[i + 3])) continue;
    const s = scale[0] + r() * r() * (scale[1] - scale[0]);
    out.push([x, y - sink * s, z, s, r() * Math.PI * 2, 0.75 + r() * 0.55]);
  }
  return out;
}

/** `blocked(x, z)` keeps plants out of houses and paths. */
export function buildVegetation(shadow, blocked = () => false, geometries = []) {
  const r = rng(404);
  const slopeOk = (x, z, y, limit) => Math.abs(groundHeight(x + 1.6, z, y + 6) - y) < limit && Math.abs(groundHeight(x, z + 1.6, y + 6) - y) < limit;

  const scatter = (count, { minInland, accept, scale, sink, limit }) => {
    const out = [];
    for (let tries = 0; out.length < count && tries < count * 14; tries++) {
      const x = -465 + r() * 920, z = -255 + r() * 395;
      const c = column(x, z);
      if (-c.d < minInland || blocked(x, z) || !accept(x, z, c)) continue;
      const y = groundHeight(x, z);
      if (y < 4 || !slopeOk(x, z, y, limit)) continue;
      const s = scale[0] + r() * (scale[1] - scale[0]);
      out.push([x, y - sink * s, z, s, r() * Math.PI * 2, 0.75 + r() * 0.5]);
    }
    return out;
  };

  const flats = soil(geometries, 0.74, 4);
  const ledges = soil(geometries, 0.46, 6);
  const open = (x, z) => !blocked(x, z) && villageWeight(x, z) < 0.45;
  const bushes = [
    // thickets, then the odd shrub clinging to a ledge on the cliff face
    ...sow(r, flats, Math.round(5600 * config.bushes), { accept: (x, y, z) => open(x, z) && fbm2(x * 0.045, z * 0.045, 3) > 0.49, scale: [0.5, 2.0], sink: 0.22, near: 0.45 }),
    ...sow(r, ledges, Math.round(3600 * config.bushes), { accept: (x, y, z, up) => open(x, z) && up < 0.74 && fbm2(x * 0.08 + y * 0.05, z * 0.08, 3) > 0.49, scale: [0.35, 1.25], sink: 0.4, near: 0.6 }),
    // thick green either side of the falls, where the spray keeps everything growing
    ...sow(r, ledges, Math.round(700 * config.bushes), { accept: (x, y, z) => Math.abs(x - FALLS.x) > 6.5 && Math.abs(x - FALLS.x) < 26 && z > 6 && z < 70, scale: [0.5, 1.7], sink: 0.35, near: 0 }),
    ...sow(r, flats, Math.round(500 * config.bushes), { accept: (x, y, z) => !blocked(x, z) && villageWeight(x, z) >= 0.45, scale: [0.45, 1.1], sink: 0.2, near: 0.3 }),
  ];
  const tufts = sow(r, flats, Math.round(34000 * config.bushes), {
    accept: (x, y, z) => open(x, z) && fbm2(x * 0.11 + 4, z * 0.11, 3) > 0.4, scale: [0.6, 1.7], sink: 0.05,
  });
  const blooms = [0, 1, 2].map((k) => sow(r, flats, Math.round(2300 * config.bushes), {
    accept: (x, y, z) => open(x, z) && fbm2(x * 0.06 + k * 31, z * 0.06 + k * 7, 3) > 0.6, scale: [0.6, 1.35], sink: 0.08,
  }));
  const pines = scatter(Math.round(240 * Math.min(1, config.bushes)), {
    minInland: 7,
    accept: (x, z) => fbm2(x * 0.017 + 9, z * 0.017, 3) > 0.54 && villageWeight(x, z) < 0.7,
    scale: [0.6, 1.15], sink: 0.15, limit: 1.4,
  });
  const cypresses = scatter(Math.round(80 * Math.min(1, config.bushes)), {
    minInland: 8,
    accept: (x, z) => villageWeight(x, z) > 0.45 || (Math.hypot(x + 20, z - 60) < 45 && r() < 0.3),
    scale: [0.65, 1.1], sink: 0.1, limit: 1.6,
  });

  const shrubTex = leafTexture(5, { count: 620, length: 8, width: 3.6, colors: [[82, 100, 38], [112, 122, 50], [138, 130, 62], [66, 84, 36]] });
  const pineTex = leafTexture(9, { count: 1100, length: 9, width: 1.5, colors: [[52, 78, 30], [72, 98, 38], [96, 108, 44]] });
  const cypressTex = leafTexture(13, { count: 900, length: 7, width: 2.2, colors: [[34, 58, 28], [48, 72, 32], [60, 76, 34]] });

  const meshes = [
    instanced(bushGeometry(), material(shrubTex, shadow), bushes),
    instanced(pineGeometry(), material(pineTex, shadow), pines),
    instanced(cypressGeometry(), material(cypressTex, shadow), cypresses),
  ];
  // grass and flowers: no shadows of their own
  const grass = [
    instanced(tuftGeometry(1.25, 0.8), material(grassTexture(3, false), shadow, true), tufts),
    ...blooms.map((places, k) => instanced(tuftGeometry(1.1, 0.72), material(grassTexture([6, 2, 3][k], true), shadow, true), places)),
  ];
  console.log(`[plants] ${bushes.length} shrubs, ${pines.length} pines, ${cypresses.length} cypresses, ${tufts.length} tufts, ${blooms.flat().length} flower clumps`);
  return { casters: meshes.slice(1), all: [...meshes, ...grass] };
}
