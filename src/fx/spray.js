// Waves bursting on rock: each burst is a few hundred soft, ragged puffs thrown up and falling back, which
// gives the white water the volume a flat foam texture cannot. Plus a low mist that hangs at the cliff foot.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, uniform, attribute, varying, cameraViewMatrix, cameraProjectionMatrix } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { rng } from '../core/math.js';
import { SEA_SHIFT } from '../film/script.js';
import { column } from '../world/island.js';
import { FALLS } from '../world/places.js';
import { fallsPath, fallsHalfWidth } from './falls.js';
import { homeBoat } from '../world/boats.js';
import { bottleLib } from '../reveal/shape.js';
import { skyLib } from '../sky/lib.js';

// [x, z, radius of the rock, strength, period s, first burst s]
export const ROCKS = [
  [303, 217, 6, 1.25, 4.6, 0.85], [236, 188, 4.2, 1.15, 3.9, 2.3], [260, 140, 10, 1.45, 4.2, 3.35],
  [208, 154, 4, 1.0, 3.4, 4.0], [283, 168, 3, 0.75, 3.1, 1.1], [345, 240, 4.5, 0.85, 4.4, 0.2],
  [205, 134, 4, 1.1, 3.7, 5.2], [187, 92, 4, 1.15, 4.1, 5.9], [140, 100, 6, 1.25, 4.3, 7.6], [124, 112, 3, 0.8, 3.6, 6.4],
  [356, 92, 12, 1.3, 5.0, 1.8], [58, 112, 7, 1.2, 4.5, 13.2], [74, 124, 3, 0.8, 3.3, 12.4], [-70, 150, 4, 0.9, 3.8, 16.2],
  [-36, 142, 3, 1.2, 4.0, 14.9], [-296, 41, 2, 0.5, 3.6, 24.6], [-398, 88, 8, 1.3, 4.7, 26.6], [-424, 66, 5, 0.9, 4.1, 28.0],
];
// stretches of cliff foot the drone runs along: [x0, z0, x1, z1]
const FEET = [[182, 46, 146, 20], [146, 20, 106, 26], [106, 26, 74, 48], [74, 48, 44, 56], [298, 14, 224, 38], [22, 96, -2, 130]];

const sprayVertex = wgslFn(/* wgsl */`
fn sprayVertex(corner: vec3f, origin: vec3f, vel: vec3f, tm: vec4f, time: f32, view: mat4x4f, proj: mat4x4f) -> vec4f {
  var tau = time - tm.x;
  tau = tau - floor(tau / tm.y) * tm.y;
  if (tau > tm.z) { return vec4f(3.0, 3.0, 3.0, 1.0); }
  let a = tau / tm.z;
  let k = (1.0 - exp(-1.1 * tau)) / 1.1;
  let p = origin + vel * k + vec3f(0.0, -3.9 * tau * tau, 0.0);
  let size = tm.w * (0.4 + 1.25 * sqrt(a));
  var vp = view * vec4f(p, 1.0);
  vp.x += corner.x * size;
  vp.y += corner.y * size;
  return proj * vp;
}
`);

// age 0..1, random seed, size, and the puff's centre
const sprayInfo = wgslFn(/* wgsl */`
fn sprayInfo(origin: vec3f, vel: vec3f, tm: vec4f, time: f32) -> vec4f {
  var tau = time - tm.x;
  tau = tau - floor(tau / tm.y) * tm.y;
  let k = (1.0 - exp(-1.1 * tau)) / 1.1;
  let p = origin + vel * k + vec3f(0.0, -3.9 * tau * tau, 0.0);
  return vec4f(p, clamp(tau / tm.z, 0.0, 1.0));
}
`);

const sprayFragment = wgslFn(/* wgsl */`
fn sprayFragment(corner: vec3f, info: vec4f, seed: f32, radius: f32, cam: vec3f, sun: vec3f, sunCol: vec3f, skyAmb: vec3f,
  zen: vec3f, hor: vec3f, glow: vec3f, fog: f32, clip: f32, nz: texture_2d<f32>, s: sampler) -> vec4f {
  let q = corner.xy;
  let thin = floor(seed);
  let sd = fract(seed);
  let rot = sd * 6.2831 + info.w * (sd - 0.5) * 2.5;
  let r = vec2f(q.x * cos(rot) - q.y * sin(rot), q.x * sin(rot) + q.y * cos(rot));
  let n1 = textureSample(nz, s, r * 0.21 + vec2f(sd * 7.3, sd * 3.1)).r;
  let n2 = textureSample(nz, s, r * 0.55 + vec2f(sd * 1.7, sd * 9.4)).a;
  let n3 = textureSample(nz, s, r * 1.3 + vec2f(sd * 5.1, sd * 2.2)).a;
  let age = info.w;
  let d = length(q) * 2.0;
  let toEye = cam - info.xyz;
  let dist = length(toEye);
  // up close a puff has to be thin soft mist. With the crisp torn edge it has further off it reads as a white
  // cut-out, and a fast pass smears that into hard blocks.
  let near = 1.0 - smoothstep(10.0, 44.0, dist);
  var a = 1.0 - smoothstep(0.2 - near * 0.2, 1.0, d + (n1 - 0.5) * mix(1.5, 0.8, near) + (n2 - 0.5) * mix(0.7, 0.35, near));
  // breaks up into separate drops as it falls
  let torn = 0.52 + age * 0.12;
  let drops = smoothstep(torn - near * 0.2, torn + 0.2 + near * 0.25, n2 * 0.55 + n3 * 0.6);
  a *= mix(0.75 + 0.5 * n3, drops * mix(1.7, 1.15, near), smoothstep(0.08, 0.65, age));
  a *= smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.55, 1.0, age));
  let V = toEye / dist;
  let back = pow(max(dot(-V, sun), 0.0), 3.0);
  // (spray with the sun behind it is what lights up the wave crest, so that stays)
  a *= smoothstep(1.5, 8.0, dist) * mix(1.0, mix(0.38, 1.0, back), near);
  // thins out toward the water instead of being cut off by it
  let size = radius * (0.4 + 1.25 * sqrt(age));
  a *= smoothstep(0.0, 0.25 + size * 0.45, info.y + q.y * size);
  if (bottleOutside(info.xyz, clip)) { a = 0.0; }
  // brighter on top, shaded underneath, glowing when the sun is behind it
  let top = clamp(0.62 + q.y * 0.75 + (n1 - 0.5) * 0.6, 0.15, 1.15);
  var col = vec3f(0.93, 0.95, 0.96) * (sunCol * (0.2 * top + back * 0.55) + skyAmb * (0.45 + 0.4 * top));
  col = aerial(col, cam, info.xyz, sun, zen, hor, glow, fog);
  let alpha = clamp(a * 1.25, 0.0, 1.0) * mix(0.93, 0.34, thin);
  return vec4f(col * alpha, alpha);
}
`, [bottleLib, skyLib]);

export function buildSpray(noise2D) {
  const r = rng(61);
  const origin = [], vel = [], tm = [], seed = [];
  // `thin` puffs are the fine see-through kind that hang off the waterfall
  const add = (o, v, t, thin = false) => {
    origin.push(...o);
    vel.push(...v);
    tm.push(...t);
    seed.push(r() * 0.999 + (thin ? 1 : 0));
  };

  // waves arrive from the south-west
  const from = Math.atan2(0.62, -0.78);
  for (const [x, z, radius, power, period, first] of ROCKS) {
    const n = Math.round(760 * config.spray * power);
    for (let i = 0; i < n; i++) {
      // the wave runs round the rock: mostly on the weather side, some all the way round
      const a = from + (r() - 0.5) * (r() < 0.75 ? 3.2 : 6.28);
      const rr = radius * (0.9 + r() * 0.35);
      const ox = x + Math.cos(a) * rr, oz = z + Math.sin(a) * rr;
      // a few big see-through ones give the body of the burst, hundreds of small ones its torn edge
      const big = r() < 0.16;
      const up = (3.5 + Math.pow(r(), 1.5) * 14) * power * (big ? 0.66 : 1);
      add(
        [ox, 0.1 + r() * 1.2, oz],
        [Math.cos(a) * (0.4 + r() * 4.6) + (r() - 0.5) * 2.4, up, Math.sin(a) * (0.4 + r() * 4.6) + (r() - 0.5) * 2.4],
        [first + r() * 0.55 * power, period, 1.1 + r() * 1.2, big ? 1.5 + r() * 1.8 * power : 0.1 + r() * r() * 0.75],
        big,
      );
    }
  }
  // rolling wash and mist along the foot of the cliffs
  for (const [x0, z0, x1, z1] of FEET) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const groups = Math.round(len / 8);
    for (let g = 0; g < groups; g++) {
      const f = (g + r() * 0.7) / groups;
      let x = x0 + (x1 - x0) * f, z = z0 + (z1 - z0) * f;
      // walk out to where the rock meets the water
      for (let k = 0; k < 40 && column(x, z).d < 2.5; k++) z += 1;
      // none across the mouth of the cave, or under the waterfall, which has its own
      if (Math.hypot(x - 105, z - 40) < 17 || Math.abs(x - FALLS.x) < 12) continue;
      const first = r() * 6, period = 3.4 + r() * 2.6, power = 0.6 + r() * 0.7;
      const n = Math.round(70 * config.spray);
      for (let i = 0; i < n; i++) {
        const mist = r() < 0.25;
        add(
          [x + (r() - 0.5) * 8, 0.1 + r() * 0.6, z + (r() - 0.5) * 3],
          [(r() - 0.5) * 3, mist ? 0.8 + r() * 1.5 : (1.5 + r() * r() * 8) * power, 0.4 + r() * 2.6],
          [first + r() * 0.6, period, mist ? 2 + r() : 0.7 + r() * 0.9, mist ? 2 + r() * 2 : 0.25 + r() * 0.8],
        );
      }
    }
  }

  // where the waterfall hits: a boiling white mound that never stops, and drops torn off its sides
  const fall = fallsPath();
  const foot = fall.at(FALLS.lipY);
  for (let i = 0; i < Math.round(1100 * config.spray); i++) {
    const a = r() * Math.PI * 2;
    const rr = Math.sqrt(r()) * 6;
    add(
      [FALLS.x + Math.cos(a) * rr * 1.25, 0.2 + r() * 1.1, foot + Math.sin(a) * rr * 0.6 + 1],
      [Math.cos(a) * (1 + r() * 7), 1 + Math.pow(r(), 2.2) * 12, Math.sin(a) * (1 + r() * 4.5) + 2],
      [r() * 4, 1.8 + r() * 1.4, 0.8 + r() * 0.8, 0.1 + r() * r() * 0.7],
      true,
    );
  }
  for (let i = 0; i < Math.round(450 * config.spray); i++) {
    const h = 6 + Math.pow(r(), 0.7) * (FALLS.lipY - 6);
    const side = (r() < 0.5 ? -1 : 1) * (0.6 + r() * 0.55);
    add(
      [FALLS.x + side * fallsHalfWidth(h), FALLS.lipY - h, fall.at(h) + 0.4 + r() * 1.6],
      [side * r() * 1.8, -3 - r() * 5, r() * 1.6],
      [r() * 5, 1.2 + r() * 1.4, 0.7 + r() * 0.8, 0.12 + r() * r() * 0.75],
      true,
    );
  }
  // spray torn backward off the lip of the one big wave we fly through, lit from behind by the low sun
  const meet = 35.75 + SEA_SHIFT;
  for (let i = 0; i < Math.round(1100 * config.spray); i++) {
    const at = meet - 1.7 + r() * 2.3;
    const side = (r() < 0.5 ? -1 : 1) * (1.6 + Math.pow(r(), 1.4) * 13);
    const run = 8.5 * (at - meet) - 2;
    add(
      [-515 + 0.969 * run + 0.247 * side + (r() - 0.5), 2.1 + r() * 1.1 - Math.abs(side) * 0.05, 133 - 0.247 * run + 0.969 * side + (r() - 0.5)],
      [2.5 + r() * 5, 1.2 + r() * r() * 5.5, -1 + r() * 1.6 - 0.9],
      [at, 1000, 0.6 + r() * 0.9, 0.08 + r() * r() * 0.55],
    );
  }

  // the bow wave of the boat coming home, thrown out to both sides
  for (let i = 0; i < Math.round(900 * config.spray); i++) {
    const at = 69 + r() * 9;
    const b = homeBoat(at), fx = Math.cos(b.heading), fz = -Math.sin(b.heading);
    const side = r() < 0.5 ? -1 : 1, along = 4.3 - r() * r() * 4;
    const out = (0.5 + (4.4 - along) * 0.34) * side;
    add(
      [b.x + fx * along - fz * out + (r() - 0.5) * 0.4, 0.1 + r() * 0.4, b.z + fz * along + fx * out + (r() - 0.5) * 0.4],
      [fx * (3 + r() * 2) - fz * side * (0.8 + r() * 2.6), 0.8 + r() * r() * 3.4, fz * (3 + r() * 2) + fx * side * (0.8 + r() * 2.6)],
      [at, 1000, 0.45 + r() * 0.6, 0.07 + r() * r() * 0.42],
    );
  }

  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index);
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origin), 3));
  g.setAttribute('aVel', new THREE.InstancedBufferAttribute(new Float32Array(vel), 3));
  g.setAttribute('aTm', new THREE.InstancedBufferAttribute(new Float32Array(tm), 4));
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seed), 1));
  g.instanceCount = seed.length;

  const m = new THREE.NodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  // leave the depth stored in alpha alone
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.side = THREE.DoubleSide;
  const corner = attribute('position', 'vec3');
  const o = attribute('aOrigin', 'vec3'), v = attribute('aVel', 'vec3'), t = attribute('aTm', 'vec4');
  m.vertexNode = sprayVertex({ corner, origin: o, vel: v, tm: t, time: U.time, view: cameraViewMatrix, proj: cameraProjectionMatrix });
  const nz = texture(noise2D);
  m.fragmentNode = sprayFragment({
    corner: varying(corner, 'vCorner'),
    info: varying(sprayInfo({ origin: o, vel: v, tm: t, time: U.time }), 'vSpray'),
    seed: varying(attribute('aSeed', 'float'), 'vSeed'),
    radius: varying(t.w, 'vRadius'),
    cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor, skyAmb: U.skyAmb, zen: U.zenith, hor: U.horizon, glow: U.glow,
    fog: U.fog, clip: U.clip, nz, s: sampler(nz),
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  console.log(`[spray] ${seed.length} puffs`);
  return mesh;
}
