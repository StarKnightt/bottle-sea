// Builds the man-made things (houses, tower, quay, boats) from simple faces into single meshes, and the one
// material that shades them all by surface kind, weathering included.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, samplerComparison, attribute, positionWorld, normalWorld } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { skyLib, shadowLib, skyWithClouds } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';

export const MAT = { plaster: 0, tile: 1, glass: 2, wood: 3, paint: 4, stone: 5, metal: 6, cloth: 7, lamp: 8, leaf: 9, cobble: 10, net: 11, hull: 12, sail: 13 };

const V = (a) => (a.isVector3 ? a : new THREE.Vector3(...a));

export class Mesher {
  constructor() {
    this.pos = [];
    this.nrm = [];
    this.tint = [];
    this.uvs = [];
    this.kind = [];
    this.wear = [];
    this.index = [];
    this.matrix = new THREE.Matrix4();
    this.stack = [];
    this.setWear(0.3, 8);
  }

  /** How old what follows looks (0..1), and the local height its walls reach (for run-off stains). */
  setWear(age, top) {
    this.age = age;
    this.top = top;
    return this;
  }

  push(position, rotY = 0, scale = 1) {
    this.stack.push(this.matrix.clone());
    const m = new THREE.Matrix4().compose(V(position), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY), new THREE.Vector3(scale, scale, scale));
    this.matrix.multiply(m);
    return this;
  }

  pop() {
    this.matrix.copy(this.stack.pop());
    return this;
  }

  vertex(p, n, color, mat, u, v) {
    const q = p.clone().applyMatrix4(this.matrix);
    const m = n.clone().transformDirection(this.matrix);
    this.pos.push(q.x, q.y, q.z);
    this.nrm.push(m.x, m.y, m.z);
    this.tint.push(color[0], color[1], color[2]);
    this.uvs.push(u, v);
    this.kind.push(mat);
    this.wear.push(this.age, this.top);
    return this.pos.length / 3 - 1;
  }

  /** Polygon with corners counter-clockwise seen from outside. UVs are in metres along the face. */
  face(points, color, mat, normals = null) {
    const p = points.map(V);
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0])).normalize();
    const uAxis = new THREE.Vector3(0, 1, 0).cross(n);
    if (uAxis.lengthSq() < 1e-4) uAxis.set(1, 0, 0);
    uAxis.normalize();
    const vAxis = n.clone().cross(uAxis);
    const ids = p.map((q, i) => this.vertex(q, normals ? V(normals[i]) : n, color, mat, q.dot(uAxis), q.dot(vAxis)));
    for (let i = 1; i < ids.length - 1; i++) this.index.push(ids[0], ids[i], ids[i + 1]);
    return this;
  }

  /** Replace the texture coordinates of the last face drawn (when a shader needs them to mean something). */
  lastUVs(uvs) {
    const start = this.uvs.length - uvs.length * 2;
    uvs.forEach(([u, v], i) => {
      this.uvs[start + i * 2] = u;
      this.uvs[start + i * 2 + 1] = v;
    });
    return this;
  }

  /** Box by centre of its base. */
  box(x, y, z, w, h, d, color, mat, { top = true, bottom = false } = {}) {
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, f = y, g = y + h;
    this.face([[a, f, e], [b, f, e], [b, g, e], [a, g, e]], color, mat);
    this.face([[b, f, c], [a, f, c], [a, g, c], [b, g, c]], color, mat);
    this.face([[b, f, e], [b, f, c], [b, g, c], [b, g, e]], color, mat);
    this.face([[a, f, c], [a, f, e], [a, g, e], [a, g, c]], color, mat);
    if (top) this.face([[a, g, e], [b, g, e], [b, g, c], [a, g, c]], color, mat);
    if (bottom) this.face([[a, f, c], [b, f, c], [b, f, e], [a, f, e]], color, mat);
    return this;
  }

  /** Surface of revolution. profile: [[radius, y], ...] from bottom to top. */
  lathe(x, z, profile, segments, color, mat) {
    const colorAt = typeof color === 'function' ? color : () => color;
    for (let k = 0; k < profile.length - 1; k++) {
      const [r0, y0] = profile[k], [r1, y1] = profile[k + 1];
      const slope = Math.atan2(r0 - r1, y1 - y0);
      const col = colorAt(k);
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2, a1 = ((i + 1) / segments) * Math.PI * 2;
        const p = (a, r, y) => new THREE.Vector3(x + Math.sin(a) * r, y, z + Math.cos(a) * r);
        const n = (a) => new THREE.Vector3(Math.sin(a) * Math.cos(slope), Math.sin(slope), Math.cos(a) * Math.cos(slope));
        const ids = [
          this.vertex(p(a0, r0, y0), n(a0), col, mat, a0 * r0, y0),
          this.vertex(p(a1, r0, y0), n(a1), col, mat, a1 * r0, y0),
          this.vertex(p(a1, r1, y1), n(a1), col, mat, a1 * r1, y1),
          this.vertex(p(a0, r1, y1), n(a0), col, mat, a0 * r1, y1),
        ];
        this.index.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]);
      }
    }
    return this;
  }

  /** Thin square rod between two points (masts, rails, rigging). */
  rod(from, to, thick, color, mat) {
    const a = V(from), b = V(to);
    const dir = new THREE.Vector3().subVectors(b, a).normalize();
    const s = new THREE.Vector3(0, 1, 0).cross(dir);
    if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
    s.normalize().multiplyScalar(thick / 2);
    const t = dir.clone().cross(s).normalize().multiplyScalar(thick / 2);
    const ring = (p) => [p.clone().add(s).add(t), p.clone().sub(s).add(t), p.clone().sub(s).sub(t), p.clone().add(s).sub(t)];
    const A = ring(a), B = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face([A[i], A[j], B[j], B[i]], color, mat);
    }
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('tint', new THREE.Float32BufferAttribute(this.tint, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute('kind', new THREE.Float32BufferAttribute(this.kind, 1));
    g.setAttribute('wear', new THREE.Float32BufferAttribute(this.wear, 2));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const builtShade = wgslFn(/* wgsl */`
fn builtShade(wp: vec3f, nrm: vec3f, tint: vec3f, kind: f32, uvv: vec2f, wear: vec2f, cam: vec3f,
  sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f, golden: f32, fog: f32, skyAmb: vec3f, gndAmb: vec3f, clip: f32,
  nz: texture_2d<f32>, sr: sampler, cA: texture_2d<f32>, cB: texture_2d<f32>, ssky: sampler,
  smap: texture_depth_2d, sh: sampler_comparison, smat: mat4x4f) -> vec4f {
  let shift = vec2f(wp.x, wp.z) * 0.0071;
  let n1 = textureSample(nz, sr, uvv * 0.105 + shift);
  let n2 = textureSample(nz, sr, uvv * 0.61 + shift * 3.0);
  // long vertical runs
  let n3 = textureSample(nz, sr, vec2f(uvv.x * 0.42, uvv.y * 0.032) + shift * 5.0);
  let n4 = textureSample(nz, sr, uvv * 0.23 + vec2f(0.37, 0.11) + shift * 2.0);
  let bx = textureSample(nz, sr, uvv * 0.61 + shift * 3.0 + vec2f(0.012, 0.0));
  let by = textureSample(nz, sr, uvv * 0.61 + shift * 3.0 + vec2f(0.0, 0.012));
  let leafN = textureSample(nz, sr, uvv * 1.7 + shift * 9.0);
  let cobN = textureSample(nz, sr, uvv * 0.34);

  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;
  if (bottleOutside(wp, clip)) { discard; }
  var n = normalize(nrm);
  if (dot(n, V) < 0.0) { n = -n; }
  let m = i32(kind + 0.5);
  var col = tint;
  var rough = 0.0;
  var ao = 1.0;
  let near = 1.0 - smoothstep(90.0, 320.0, dist);
  let age = wear.x;
  var T = cross(vec3f(0.0, 1.0, 0.0), n);
  T = T / max(length(T), 0.001);
  let B = cross(n, T);
  let grain = vec2f(bx.r - n2.r, by.r - n2.r);

  if (m == 0) {
    // limewash laid on in uneven coats, sun-bleached in places and grimy in others
    col *= 0.8 + 0.34 * n1.r;
    col = mix(col, col * vec3f(0.88, 0.76, 0.56), smoothstep(0.42, 0.72, n4.r) * (0.3 + age * 0.6));
    col = mix(col, col * vec3f(0.7, 0.72, 0.74), smoothstep(0.55, 0.8, n1.a) * age * 0.55);
    // rain runs down from the eaves
    let top = max(wear.y - uvv.y, 0.0);
    let streak = smoothstep(0.48, 0.74, n3.r) * (exp(-top * 0.38) + 0.22);
    col *= 1.0 - clamp(streak, 0.0, 1.0) * (0.14 + 0.4 * age);
    // plaster fallen away to the stone underneath
    let low = smoothstep(2.4, 0.0, uvv.y);
    let hole = n4.g * 0.5 + n1.g * 0.32 + n2.r * 0.22 + low * 0.17;
    let edge = 0.86 - age * 0.2;
    let peel = smoothstep(edge, edge + 0.025, hole);
    let rim = smoothstep(edge - 0.07, edge, hole) * (1.0 - peel);
    let course = floor(uvv.y * 3.3);
    let block = fract(uvv.x * 1.9 + course * 0.47);
    let mortar = max(1.0 - smoothstep(0.03, 0.14, block), 1.0 - smoothstep(0.05, 0.2, fract(uvv.y * 3.3)));
    var rubble = mix(vec3f(0.34, 0.21, 0.11), vec3f(0.5, 0.38, 0.22), n2.a) * (0.75 + 0.5 * n2.r);
    rubble = mix(rubble, vec3f(0.55, 0.48, 0.36), mortar * 0.7 * near);
    col *= 1.0 - rim * 0.22;
    col = mix(col, rubble, peel);
    // damp rising from the ground
    let damp = smoothstep(2.2, 0.0, uvv.y + (n2.r - 0.5) * 2.2);
    col *= mix(vec3f(1.0), vec3f(0.55, 0.54, 0.42), damp * (0.3 + 0.55 * age));
    // cracks
    let crack = (1.0 - smoothstep(0.0, 0.05, n4.b)) * smoothstep(0.5, 0.68, n1.r);
    col *= 1.0 - crack * (0.2 + 0.3 * age) * near;
    n = normalize(n - (T * grain.x + B * grain.y) * (0.9 + peel * 2.0) * near);
    ao = 1.0 - exp(-top * 2.4) * 0.28;
  } else if (m == 1) {
    // hand-laid curved clay tiles: no two the same, rows that wander
    let jx = uvv.x * 3.1 + (n4.r - 0.5) * 1.1;
    let jy = uvv.y * 2.35 + (n1.a - 0.5) * 1.0 + (n2.r - 0.5) * 0.25;
    let id = floor(vec2f(jx, jy));
    let lane = fract(jx);
    let row = fract(jy);
    let r = fract(sin(dot(id, vec2f(12.9898, 78.233))) * 43758.5453);
    let r2 = fract(sin(dot(id, vec2f(39.3468, 11.135))) * 24634.6345);
    var c = tint;
    c = mix(c, tint * vec3f(0.55, 0.45, 0.45), step(0.58, r));
    c = mix(c, vec3f(0.62, 0.38, 0.21), step(0.78, r));
    c = mix(c, vec3f(0.55, 0.43, 0.3), step(0.9, r));
    c = mix(c, vec3f(0.1, 0.065, 0.05), step(0.955, r));
    col = mix(tint * 0.9, c * (0.72 + 0.5 * r2), near);
    // whole patches replaced or sooted
    col *= mix(vec3f(1.0), vec3f(1.3, 1.05, 0.8), smoothstep(0.6, 0.64, n4.g) * 0.8);
    col *= 0.7 + 0.55 * n1.r;
    // lichen bloom and moss in the hollows
    col = mix(col, vec3f(0.4, 0.38, 0.24), smoothstep(0.55, 0.78, n1.g + (n2.a - 0.5) * 0.5) * (0.2 + age * 0.55));
    col = mix(col, vec3f(0.06, 0.085, 0.018), smoothstep(0.6, 0.76, n4.a + (1.0 - abs(lane - 0.5) * 2.0 - 0.5) * -0.25) * smoothstep(0.35, 0.9, age) * 0.85);
    let lip = 1.0 - smoothstep(0.0, 0.24, row);
    let gap = smoothstep(0.32, 0.5, abs(lane - 0.5));
    col *= 1.0 - lip * 0.5 * near - gap * 0.48 * near;
    n = normalize(n + T * sin((lane - 0.5) * 3.14159) * 0.75 * near + B * (row - 0.5) * 0.35 * near - (T * grain.x + B * grain.y) * 0.8 * near);
  } else if (m == 3) {
    // old paint on boards, scoured back to grey wood
    let plank = fract(uvv.x * 5.5);
    col *= 0.72 + 0.5 * n2.a;
    col = mix(col, vec3f(0.3, 0.25, 0.18) * (0.6 + n2.r), smoothstep(0.62 - age * 0.18, 0.72 - age * 0.18, n3.r * 0.6 + n2.g * 0.4));
    col *= 1.0 - (1.0 - smoothstep(0.02, 0.12, plank)) * 0.35 * near;
  } else if (m == 5) {
    let wob = uvv.y * 2.1 + (n4.r - 0.5) * 0.7;
    let course = floor(wob);
    let run = uvv.x * 1.15 + course * 0.43 + (n2.r - 0.5) * 0.4;
    let mortar = max(1.0 - smoothstep(0.02, 0.11, fract(run)), 1.0 - smoothstep(0.03, 0.17, fract(wob)));
    let r = fract(sin(dot(vec2f(floor(run), course), vec2f(12.9898, 78.233))) * 43758.5453);
    col *= (0.66 + 0.55 * r) * (0.72 + 0.55 * n2.r) * (1.0 - mortar * 0.38 * near);
    col = mix(col, col * vec3f(0.62, 0.68, 0.4), smoothstep(0.55, 0.75, n1.g) * 0.7);
    n = normalize(n - (T * grain.x + B * grain.y) * 2.2 * near);
  } else if (m == 4) {
    // painted metal and hull paint, chipped and rust-run
    col *= 0.86 + 0.24 * n1.r;
    col = mix(col, vec3f(0.22, 0.09, 0.03), smoothstep(0.66, 0.8, n3.r * 0.55 + n2.g * 0.45) * age * 0.8);
    col *= 1.0 - smoothstep(0.55, 0.8, n4.a) * 0.18;
    rough = 1.0;
  } else if (m == 12) {
    // a working boat's planking (uv: along the hull, height above the waterline). Paint gone chalky in the sun,
    // knocked through to the wood, rust weeping down from the fittings, weed and a salt tide-mark at the water
    col *= 0.72 + 0.5 * n1.r;
    col = mix(col, col * 0.62 + vec3f(0.16, 0.15, 0.13), smoothstep(0.45, 0.72, n4.g) * 0.75);
    col = mix(col, vec3f(0.23, 0.15, 0.085) * (0.6 + n2.r), smoothstep(0.6, 0.69, n2.g * 0.55 + n1.a * 0.45) * 0.9 * near);
    col = mix(col, vec3f(0.2, 0.075, 0.022), smoothstep(0.55, 0.74, n3.r) * 0.7);
    let strake = 1.0 - smoothstep(0.02, 0.13, fract(uvv.y * 5.4 + (n4.r - 0.5) * 0.18));
    col *= 1.0 - strake * 0.42 * near;
    let level = uvv.y + (n2.r - 0.5) * 0.2 + (n1.r - 0.5) * 0.08;
    col = mix(col, vec3f(0.52, 0.5, 0.41), smoothstep(0.17, 0.22, level) * (1.0 - smoothstep(0.24, 0.34, level)) * 0.65);
    col *= 1.0 - (1.0 - smoothstep(0.2, 0.3, level)) * 0.42;
    col = mix(col, vec3f(0.032, 0.052, 0.014) * (0.7 + n2.a), 1.0 - smoothstep(0.03, 0.16, level));
    n = normalize(n - (T * grain.x + B * grain.y) * 0.7 * near + B * strake * 0.25 * near);
  } else if (m == 13) {
    // sailcloth (uv: across the sail, up it, both 0..1): stitched panels, a grubby foot, a patch
    let panel = fract(uvv.y * 11.0 + uvv.x * 0.9);
    col *= 0.9 + 0.16 * n2.r;
    col *= 1.0 - (1.0 - smoothstep(0.0, 0.07, panel)) * 0.22;
    col = mix(col, col * vec3f(0.78, 0.68, 0.5), (1.0 - smoothstep(0.02, 0.3, uvv.y + (n1.r - 0.5) * 0.25)) * 0.7);
    col = mix(col, col * vec3f(0.82, 0.76, 0.66), smoothstep(0.56, 0.7, n4.r) * 0.6);
    if (abs(uvv.x - 0.46) < 0.13 && abs(uvv.y - 0.33) < 0.036) { col *= vec3f(0.84, 0.8, 0.7); }
  } else if (m == 7) {
    col *= 0.82 + 0.3 * n2.r;
    n = normalize(n - (T * grain.x + B * grain.y) * 1.2);
  } else if (m == 9) {
    // leaves and blossom: ragged cut-outs
    if (leafN.a + (leafN.r - 0.5) * 0.7 < 0.5 + 0.06 * near) { discard; }
    let r = fract(sin(dot(floor(uvv * 7.0 + wp.xz), vec2f(12.9898, 78.233))) * 43758.5453);
    let green = mix(vec3f(0.035, 0.085, 0.012), vec3f(0.14, 0.2, 0.035), leafN.r);
    col = mix(green, tint * (0.7 + 0.6 * leafN.g), step(0.52, r));
  } else if (m == 10) {
    // worn cobbles with weeds between
    let seam = 1.0 - smoothstep(0.0, 0.11, cobN.b);
    col *= (0.68 + 0.55 * n2.r) * (0.8 + 0.4 * n1.r);
    col = mix(col, vec3f(0.13, 0.12, 0.05), seam * 0.65 * near);
    col = mix(col, vec3f(0.07, 0.11, 0.025), smoothstep(0.6, 0.75, n4.g) * 0.7);
    n = normalize(n - (T * grain.x + B * grain.y) * 1.6 * near);
  } else if (m == 11) {
    // knotted mesh bunched in folds
    let k = (wp.xz + vec2f(wp.y * 0.7, -wp.y * 0.5)) * 11.0 + vec2f(n2.r, bx.a) * 5.0;
    let cord = max(smoothstep(0.55, 0.95, abs(sin(k.x + k.y * 0.4))), smoothstep(0.55, 0.95, abs(sin(k.y - k.x * 0.4))));
    col *= mix(1.0, mix(0.35, 2.1, cord), near) * (0.5 + 1.0 * n2.r);
    n = normalize(n - (T * grain.x + B * grain.y) * 3.0);
  }
  // wet and weedy just above the water
  let wet = 1.0 - smoothstep(0.25, 0.75, wp.y + (n2.r - 0.5) * 0.35);
  if (m == 5) { col = mix(col, vec3f(0.04, 0.05, 0.02), wet * 0.8); }

  let shadow = sunShadow(wp + normalize(nrm) * select(-0.45, 0.45, dot(nrm, V) > 0.0), smat, smap, sh, 1.2);
  let lit = max(dot(n, sun), 0.0);
  let hemi = n.y * 0.5 + 0.5;
  // light bounced up off sunlit stone and water
  let amb = mix(gndAmb * 1.15, skyAmb, hemi) * (0.66 + 0.34 * smoothstep(0.0, 6.0, wp.y));
  var out = col * (sunCol * lit * shadow * 0.9 + amb * 0.84 * ao);

  let R = reflect(-V, n);
  if (m == 2 || m == 8) {
    let up = vec3f(R.x, abs(R.y) + 0.02, R.z);
    let sky = skyWithClouds(normalize(up), sun, zen, hor, glow, golden, cA, cB, ssky, 2.0).rgb;
    let F = 0.1 + 0.9 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
    // some rooms have a curtain drawn, some are dark
    let pane = fract(sin(dot(floor(wp.xz * 0.9) + floor(wp.y * 0.7), vec2f(12.9898, 78.233))) * 43758.5453);
    let inside = mix(tint, vec3f(0.32, 0.27, 0.19), step(0.7, pane));
    out = inside * (amb * 0.55 + sunCol * lit * shadow * 0.22) + sky * F * 0.75;
    out += sunCol * pow(max(dot(R, sun), 0.0), 260.0) * shadow * 5.0;
    // the lamp itself, turning on as the sun sinks
    if (m == 8) { out += vec3f(3.4, 2.2, 0.9) * (0.25 + golden * 0.75); }
  }
  if (m == 4 || m == 6 || m == 12) {
    let F = 0.04 + 0.96 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
    out += sunCol * pow(max(dot(R, sun), 0.0), 55.0) * shadow * 0.45 + skyAmb * F * 0.45;
  }
  if (m == 7 || m == 9 || m == 13) {
    // cloth and leaves let the sun through
    out += col * sunCol * max(dot(-n, sun), 0.0) * 0.5 * shadow;
  }
  out = aerial(out, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(out, 2.0 + log(max(dist, 1.0)));
}
`, [skyLib, shadowLib, skyWithClouds, bottleLib]);

export function builtMaterial({ noise2D, shadow, sky }) {
  const mat = new THREE.NodeMaterial();
  mat.side = THREE.DoubleSide;
  const nz = texture(noise2D);
  const cA = texture(sky.cloudA);
  const smap = texture(shadow.map);
  mat.fragmentNode = builtShade({
    wp: positionWorld, nrm: normalWorld, tint: attribute('tint', 'vec3'), kind: attribute('kind', 'float'),
    uvv: attribute('uv', 'vec2'), wear: attribute('wear', 'vec2'), cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor, zen: U.zenith, hor: U.horizon,
    glow: U.glow, golden: U.golden, fog: U.fog, skyAmb: U.skyAmb, gndAmb: U.gndAmb, clip: U.clip,
    nz, sr: sampler(nz), cA, cB: texture(sky.cloudB), ssky: sampler(cA), smap, sh: samplerComparison(smap), smat: U.shadowMat,
  });
  return mat;
}
