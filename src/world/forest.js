// The forest: a closed canopy of evergreen crowns over the tops and slopes, with darker and brighter groves.
// Each patch of ground keeps two versions of its trees, one leafy for close up and one plain for far off.
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wgslFn, texture, sampler, samplerComparison, attribute, uv, positionWorld, normalWorldGeometry, varying } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { rng, fbm2, clamp } from '../core/math.js';
import { skyLib, shadowLib } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';
import { villageWeight } from './island.js';
import { LIGHTHOUSE } from './lighthouse.js';
import { FALLS } from './places.js';
import { cameraAt } from '../film/camera.js';
import { PULL_START } from '../film/script.js';

const PATCH = 70;
const CENTRE_Y = 2.7, RADIUS = 2.7;

/** A spray of small leaves, thick enough in the middle that a crown built from them reads as solid. */
function crownTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rng(611);
  const greens = [[84, 112, 40], [104, 132, 46], [68, 94, 34], [126, 146, 54], [58, 82, 32]];
  const clumps = Array.from({ length: 22 }, (_, i) => {
    const a = i * 2.39996, d = Math.sqrt((i + 0.5) / 22) * 98;
    return [128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 21 + r() * 17];
  });
  for (let i = 0; i < 1300; i++) {
    const [cx, cy, cr] = clumps[i % clumps.length];
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * cr;
    const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
    const base = greens[(r() * greens.length) | 0];
    // lit from above within each clump, which is what gives a crown its grain
    const shade = 0.82 + ((cy - y) / cr) * 0.42 + (r() - 0.5) * 0.34 + (i / 1300 - 0.5) * 0.3;
    g.fillStyle = `rgb(${base.map((v) => Math.max(0, Math.min(255, v * shade)) | 0).join(',')})`;
    g.save();
    g.translate(x, y);
    g.rotate(r() * Math.PI * 2);
    g.beginPath();
    g.ellipse(0, 0, 5.5 + r() * 5, 2.6 + r() * 2.6, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = false;
  return t;
}

/** One crown: leaf cards over a handful of overlapping lobes. `deep` is each card's place within the crown. */
function crownGeometry(seed, cards, size) {
  const r = rng(seed);
  const lobes = [[0, 3.15, 0, 1.0], [1.45, 2.4, 0.5, 0.7], [-1.35, 2.35, -0.75, 0.72], [-0.45, 2.15, 1.45, 0.64], [0.65, 2.2, -1.45, 0.6]];
  const total = lobes.reduce((a, l) => a + l[3], 0);
  const parts = [];
  const q = new THREE.Quaternion(), spin = new THREE.Quaternion();
  const front = new THREE.Vector3(0, 0, 1);
  for (const [lx, ly, lz, s] of lobes) {
    const n = Math.max(1, Math.round((cards * s) / total));
    for (let i = 0; i < n; i++) {
      // spread evenly over the upper side of the lobe, so there are no bald patches
      const up = 1 - ((i + 0.5) / n) * 1.45;
      const a = i * 2.39996 + r() * 0.9;
      const flat = Math.sqrt(Math.max(0, 1 - up * up));
      const dir = new THREE.Vector3(Math.cos(a) * flat, up, Math.sin(a) * flat);
      const d = 0.62 + r() * 0.42;
      const c = new THREE.Vector3(lx + dir.x * 1.75 * s * d, ly + dir.y * 1.45 * s * d, lz + dir.z * 1.75 * s * d);
      const out = dir.clone().add(new THREE.Vector3((r() - 0.5) * 0.9, 0.35 + (r() - 0.5) * 0.7, (r() - 0.5) * 0.9)).normalize();
      q.setFromUnitVectors(front, out).multiply(spin.setFromAxisAngle(front, r() * Math.PI * 2));
      const w = size * (0.8 + r() * 0.45) * (0.75 + 0.25 * s);
      const g = new THREE.PlaneGeometry(w, w);
      g.applyQuaternion(q);
      g.translate(c.x, c.y, c.z);
      const deep = new THREE.Vector3(c.x, c.y - CENTRE_Y, c.z).divideScalar(RADIUS);
      const normal = deep.clone().multiplyScalar(0.8).add(dir.clone().multiplyScalar(0.7)).add(new THREE.Vector3(0, 0.35, 0)).normalize();
      const count = g.attributes.position.count;
      const nrm = g.attributes.normal;
      const place = new Float32Array(count * 3);
      for (let k = 0; k < count; k++) {
        nrm.setXYZ(k, normal.x, normal.y, normal.z);
        place.set([deep.x, deep.y, deep.z], k * 3);
      }
      g.setAttribute('deep', new THREE.BufferAttribute(place, 3));
      parts.push(g);
    }
  }
  return mergeGeometries(parts);
}

const canopyShade = wgslFn(/* wgsl */`
fn canopyShade(wp: vec3f, nrm: vec3f, uvv: vec2f, deep: vec3f, tone: f32, cam: vec3f,
  sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, fog: f32, skyAmb: vec3f, gndAmb: vec3f, clip: f32,
  leaves: texture_2d<f32>, s: sampler, smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f) -> vec4f {
  let tex = textureSample(leaves, s, uvv);
  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;
  // far off, the mip levels thin the leaves out, so cut less
  if (tex.a < mix(0.5, 0.16, smoothstep(25.0, 260.0, dist))) { discard; }
  if (bottleOutside(wp, clip)) { discard; }
  let n = normalize(nrm);
  // pine dark through olive to the yellow-green of new growth
  var hue = mix(vec3f(0.5, 0.68, 0.66), vec3f(0.86, 0.96, 0.8), smoothstep(0.0, 0.42, tone));
  hue = mix(hue, vec3f(1.22, 1.14, 0.78), smoothstep(0.42, 0.72, tone));
  hue = mix(hue, vec3f(1.75, 1.46, 0.62), smoothstep(0.76, 1.0, tone));
  var albedo = tex.rgb / max(tex.a, 0.35) * hue * 0.9;
  // the inside and the underside of a crown get very little sky
  let depth = clamp(length(deep), 0.0, 1.0);
  let open = clamp(0.12 + 0.88 * smoothstep(-0.45, 0.75, deep.y), 0.0, 1.0) * (0.45 + 0.55 * smoothstep(0.3, 0.9, depth));
  // far off, one tap of the shadow map is as good as eight
  let lifted = wp + n * 1.1 + sun * 1.3;
  var shadow = 1.0;
  if (dist < 170.0) {
    shadow = sunShadow(lifted, smat, smap, sh, 2.2);
  } else {
    let sc = smat * vec4f(lifted, 1.0);
    let q = sc.xyz / sc.w;
    shadow = textureSampleCompareLevel(smap, sh, vec2f(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5), q.z - 0.0007);
  }
  let wrap = clamp((dot(n, sun) + 0.3) / 1.3, 0.0, 1.0);
  // leaves with the sun behind them light up from inside
  let through = pow(max(dot(-V, sun), 0.0), 4.0) * 1.5 * smoothstep(0.35, 0.95, depth);
  let amb = mix(gndAmb * 0.7, skyAmb, n.y * 0.5 + 0.5);
  var col = albedo * (sunCol * wrap * 1.05 * shadow * (0.35 + 0.65 * open) + amb * (0.2 + 0.95 * open));
  col += albedo * vec3f(1.25, 1.3, 0.45) * sunCol * through * (0.25 + 0.75 * shadow);
  col = aerial(col, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(col, 2.0 + log(max(dist, 1.0)));
}
`, [skyLib, shadowLib, bottleLib]);

function canopyMaterial(tex, shadow) {
  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  const t = texture(tex);
  const smap = texture(shadow.map);
  m.fragmentNode = canopyShade({
    wp: positionWorld, nrm: normalWorldGeometry, uvv: uv(), deep: attribute('deep', 'vec3'), tone: varying(attribute('tone', 'float'), 'vTone'),
    cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon, glow: U.glow, fog: U.fog,
    skyAmb: U.skyAmb, gndAmb: U.gndAmb, clip: U.clip,
    leaves: t, s: sampler(t), smap, sh: samplerComparison(smap), smat: U.shadowMat,
  });
  return m;
}

/** Points on the island mesh flat enough for a tree to stand, in random order. */
function ground(geometries, r) {
  const out = [];
  for (const g of geometries) {
    const p = g.attributes.position.array, n = g.attributes.normal.array, sky = g.attributes.sky.array;
    for (let i = 0; i < p.length; i += 3) {
      if (n[i + 1] > 0.6 && p[i + 1] > 5.5 && sky[i / 3] > 0.7) out.push([p[i], p[i + 1], p[i + 2], n[i + 1]]);
    }
  }
  for (let i = out.length - 1; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Where every tree goes: even spacing, clearings, and nothing in the way of the drone, the town or the light. */
function plant(geometries, blocked) {
  const r = rng(1907);
  const path = [];
  for (let t = 0; t < PULL_START + 2.5; t += 0.12) path.push(cameraAt(t).pos);
  const limit = Math.round(7600 * Math.min(1.15, config.bushes));
  // fewer trees on weaker machines, so each is a bit broader
  const swell = config.bushes < 0.6 ? 1.35 : 1;
  const gap = 3.0 * swell;
  const taken = new Map();
  const crowded = (x, z, reach) => {
    const cx = Math.floor(x / gap), cz = Math.floor(z / gap);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const q of taken.get(i * 4096 + j) ?? []) if (Math.hypot(q[0] - x, q[1] - z) < reach) return true;
      }
    }
    return false;
  };
  const trees = [];
  for (const [x, y, z, up] of ground(geometries, r)) {
    if (trees.length >= limit) break;
    const edge = fbm2(x * 0.034 + 3, z * 0.034 + 17, 3);
    if (edge < 0.4) continue; // clearings
    const light = Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z);
    if (light < 30 + (edge - 0.5) * 30) continue;
    if (villageWeight(x, z) > 0.28 || blocked(x, z)) continue;
    // the stream above the waterfall, and the water itself
    if (Math.abs(x - FALLS.x) < 8.5 && z > 6 && z < 72) continue;
    // smaller on slopes, toward clearings, and in a scatter of saplings
    let s = (0.62 + r() * 0.62) * (0.72 + 0.28 * clamp((edge - 0.4) * 8)) * (up < 0.74 ? 0.7 : 1) * swell;
    if (r() < 0.16) s *= 0.65;
    if (crowded(x, z, gap * (0.55 + 0.45 * Math.min(1, s)))) continue;
    // keep the drone clear of the branches, and low growth where it skims the grass
    let hit = false, near = false;
    for (const c of path) {
      const dx = c.x - x, dz = c.z - z, flat = dx * dx + dz * dz;
      if (flat > 500) continue;
      const above = c.y - y;
      if (above < -12) continue;
      if (flat < (RADIUS * s + 3.5) ** 2 && above < 5.6 * s + 3.5) hit = true;
      else if (above < 5.6 * s + 6) near = true;
      if (hit) break;
    }
    if (hit) continue;
    if (near) s *= 0.78;
    const grove = fbm2(x * 0.022 + 71, z * 0.022 + 5, 3);
    const tone = clamp((grove - 0.5) * 2.6 + 0.48 + (r() - 0.5) * 0.42);
    const key = Math.floor(x / gap) * 4096 + Math.floor(z / gap);
    if (!taken.has(key)) taken.set(key, []);
    taken.get(key).push([x, z]);
    trees.push({ x, y: y - 0.75 * s, z, s, a: r() * Math.PI * 2, sy: 0.82 + r() * 0.5, tone, kind: r() < 0.5 ? 0 : 1 });
  }
  return trees;
}

export function buildForest(shadow, blocked, geometries) {
  const trees = plant(geometries, blocked);
  const tex = crownTexture();
  const material = canopyMaterial(tex, shadow);
  const leafy = config.bushes < 0.6 ? 34 : 58;
  const shapes = [
    [crownGeometry(5, leafy, 1.55), crownGeometry(5, 15, 2.75)],
    [crownGeometry(29, leafy, 1.5), crownGeometry(29, 15, 2.7)],
  ];
  const nearAt = config.tier === 'film' ? 330 : config.tier === 'low' ? 80 : 125;

  const patches = new Map();
  for (const t of trees) {
    const key = `${Math.floor(t.x / PATCH)},${Math.floor(t.z / PATCH)},${t.kind}`;
    if (!patches.has(key)) patches.set(key, []);
    patches.get(key).push(t);
  }

  const dummy = new THREE.Object3D();
  const pose = (t, mesh, i) => {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.a, 0);
    dummy.scale.set(t.s, t.s * t.sy, t.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  };

  const meshes = [], groups = [];
  for (const list of patches.values()) {
    const tones = new THREE.InstancedBufferAttribute(new Float32Array(list.map((t) => t.tone)), 1);
    const pair = shapes[list[0].kind].map((shape) => {
      const g = new THREE.BufferGeometry();
      for (const name of Object.keys(shape.attributes)) g.setAttribute(name, shape.attributes[name]);
      g.setIndex(shape.index);
      g.setAttribute('tone', tones);
      const mesh = new THREE.InstancedMesh(g, material, list.length);
      list.forEach((t, i) => pose(t, mesh, i));
      mesh.computeBoundingSphere();
      meshes.push(mesh);
      return mesh;
    });
    groups.push({ near: pair[0], far: pair[1], sphere: pair[0].boundingSphere });
  }

  // what the sun sees: one rounded lump per crown, which shades the ground and its neighbours
  const lump = new THREE.IcosahedronGeometry(1.8, 1);
  lump.scale(1, 0.82, 1);
  lump.translate(0, CENTRE_Y, 0);
  const caster = new THREE.InstancedMesh(lump, material, trees.length);
  trees.forEach((t, i) => pose(t, caster, i));

  console.log(`[forest] ${trees.length} trees in ${groups.length} patches`);
  return {
    meshes,
    caster,
    update(camera) {
      for (const p of groups) {
        const close = camera.position.distanceTo(p.sphere.center) - p.sphere.radius < nearAt;
        p.near.visible = close;
        p.far.visible = !close;
      }
    },
  };
}
