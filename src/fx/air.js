// Flecks in the air just off the lens: sea spray over the water, seeds and petals over the scrub. Each is
// stretched along its own motion across the frame, which is most of what sells the speed.
import * as THREE from 'three/webgpu';
import { wgslFn, attribute, varying, uniform, cameraViewMatrix, cameraProjectionMatrix } from 'three/tsl';
import { config } from '../config.js';
import { U } from '../core/uniforms.js';
import { rng, track } from '../core/math.js';
import { seaClock } from '../film/script.js';

const BOX = 34;

const fleckVertex = wgslFn(/* wgsl */`
fn fleckVertex(corner: vec3f, seed: vec4f, cam: vec3f, time: f32, view: mat4x4f, proj: mat4x4f, prevVP: mat4x4f,
               amount: f32, petals: f32, streak: f32) -> vec4f {
  let B = 34.0;
  let drift = vec3f(1.6 + seed.w, sin(time * 0.9 + seed.w * 40.0) * 0.5 - petals * 0.2, -1.1);
  let p = seed.xyz * B + drift * time;
  var rel = p - cam;
  rel = (fract(rel / B + 0.5) - 0.5) * B;
  let wp = cam + rel;
  // spray stays below eye level: against clean sky a streak reads as a scratch on the film
  if (seed.w > amount || wp.y < 0.4 || (petals < 0.5 && (wp.y > 5.0 + seed.y * 7.0 || rel.y > -0.03 * length(rel.xz)))) {
    return vec4f(3.0, 3.0, 3.0, 1.0);
  }
  let now = proj * view * vec4f(wp, 1.0);
  let was = prevVP * vec4f(wp - drift / 60.0, 1.0);
  if (now.w < 1.0 || was.w < 1.0) { return vec4f(3.0, 3.0, 3.0, 1.0); }
  let aspect = proj[1][1] / proj[0][0];
  let a = now.xy / now.w * vec2f(aspect, 1.0);
  let b = was.xy / was.w * vec2f(aspect, 1.0);
  var v = (a - b) * streak;
  let len = length(v);
  if (len > 0.09) { v *= 0.09 / len; }
  let size = min(mix(0.012, 0.022, petals) * (0.4 + fract(seed.w * 31.7)) * proj[1][1] / now.w, 0.014);
  var dir = vec2f(1.0, 0.0);
  if (len > 1e-5) { dir = normalize(v); }
  let side = vec2f(-dir.y, dir.x);
  let along = corner.x * (length(v) + size * 2.0);
  var q = a - v * 0.5 + dir * along + side * corner.y * size * 2.0;
  q.x /= aspect;
  return vec4f(q * now.w, now.z, now.w);
}
`);

const fleckFragment = wgslFn(/* wgsl */`
fn fleckFragment(corner: vec3f, seed: vec4f, sunCol: vec3f, skyAmb: vec3f, petals: f32, opacity: f32) -> vec4f {
  let d = length(vec2f(max(abs(corner.x) - 0.3, 0.0) * 2.4, corner.y * 2.0));
  let a = (1.0 - smoothstep(0.35, 1.0, d)) * opacity * (0.45 + 0.55 * fract(seed.w * 17.3));
  var albedo = vec3f(0.95, 0.97, 1.0);
  if (petals > 0.5) {
    let r = fract(seed.w * 57.1);
    albedo = mix(vec3f(0.95, 0.72, 0.08), vec3f(0.95, 0.9, 0.75), step(0.45, r));
    albedo = mix(albedo, vec3f(0.45, 0.5, 0.12), step(0.78, r));
  }
  let col = albedo * (sunCol * 0.36 + skyAmb * 0.55);
  return vec4f(col * a, a);
}
`);

export function buildAir() {
  const count = Math.round(1100 * Math.min(1.4, config.spray));
  const r = rng(5);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.index);
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  g.instanceCount = count;

  const u = { amount: uniform(0), petals: uniform(0), opacity: uniform(1), streak: uniform(0.9), prevVP: uniform(new THREE.Matrix4()) };
  const m = new THREE.NodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.side = THREE.DoubleSide;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  const corner = attribute('position', 'vec3');
  const seed = attribute('aSeed', 'vec4');
  m.vertexNode = fleckVertex({
    corner, seed, cam: U.camPos, time: U.time, view: cameraViewMatrix, proj: cameraProjectionMatrix, prevVP: u.prevVP,
    amount: u.amount, petals: u.petals, streak: u.streak,
  });
  m.fragmentNode = fleckFragment({
    corner: varying(corner, 'vC'), seed: varying(seed, 'vS'), sunCol: U.sunColor, skyAmb: U.skyAmb, petals: u.petals, opacity: u.opacity,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 30;

  const update = (t, prevCamera, free = false) => {
    // thick over the surf and the evening waves, petals while we skim the scrub
    const r = seaClock(t);
    const spray = t < 59
      ? track([[0, 0.55], [3.5, 0.9], [6, 0.7], [10, 0.45], [16, 0.8], [18, 1], [21, 0.6], [23.2, 0], [29, 0], [31, 0.06], [57, 0.12], [59, 0.2]], t)
      : track([[24, 0.2], [28, 0.45], [30, 0.75], [34.5, 1], [37, 0.75], [39.5, 0.35], [40.2, 0]], r);
    // petals and seed fluff while we skim the grass on top
    const petals = !free && t > 40.4 && t < 46;
    u.petals.value = petals ? 1 : 0;
    u.amount.value = free ? 0.12 : petals ? track([[40.4, 0], [41.4, 0.5], [44, 0.45], [46, 0]], t) : spray;
    u.opacity.value = petals ? 0.8 : 0.42;
    u.prevVP.value.multiplyMatrices(prevCamera.projectionMatrix, prevCamera.matrixWorldInverse);
    mesh.visible = u.amount.value > 0.01;
  };
  return { mesh, update };
}
