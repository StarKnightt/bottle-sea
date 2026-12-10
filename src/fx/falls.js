// The waterfall: a stream along the notch on top, then a few overlapping veils of white water that follow the
// rock down to the sea. The pattern is laid out in seconds-since-leaving-the-lip, so it speeds up and draws
// out as it falls, the way water does.
import * as THREE from 'three/webgpu';
import { wgslFn, texture, sampler, attribute, positionWorld } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { FALLS } from '../world/places.js';
import { column, islandSDF } from '../world/island.js';
import { skyLib } from '../sky/lib.js';
import { bottleLib } from '../reveal/shape.js';

const solid = (x, y, z) => islandSDF(x, y, z, column(x, z)) < 0;

/** Outermost rock at this height: the first solid point coming in from the sea. */
function face(x, y) {
  for (let z = 62; z > 6; z -= 0.4) if (solid(x, y, z)) return z;
  return 24;
}

let path = null;

/** z of the falling water at every metre below the lip: thrown clear, and pushed out by ledges. */
export function fallsPath() {
  if (path) return path;
  const top = face(FALLS.x, FALLS.lipY - 2.6);
  const zs = [];
  let z = top - 0.6;
  for (let h = 0; h <= FALLS.lipY + 1; h++) {
    const y = FALLS.lipY - h;
    const thrown = top + 3.4 * Math.sqrt((2 * h) / 9.8);
    let rock = -1e9;
    for (const dx of [-3, 0, 3]) rock = Math.max(rock, face(FALLS.x + dx, Math.max(0.5, y - 1)));
    z = Math.max(z, Math.min(rock + 1.1, z + 1.7), h < 2 ? z : thrown);
    zs.push(z);
  }
  // smooth out the kinks
  for (let k = 0; k < 3; k++) for (let i = 1; i < zs.length - 1; i++) zs[i] = Math.max(zs[i], (zs[i - 1] + zs[i + 1]) / 2);
  path = { zs, top, at: (h) => {
    const i = Math.max(0, Math.min(zs.length - 2, Math.floor(h)));
    const f = Math.max(0, Math.min(1, h - i));
    return zs[i] + (zs[i + 1] - zs[i]) * f;
  } };
  return path;
}

export const fallsHalfWidth = (h) => 2.2 + 4.6 * Math.min(1, Math.max(0, h) / FALLS.lipY) ** 1.1;

const shade = wgslFn(/* wgsl */`
fn fallsShade(wp: vec3f, info: vec3f, cam: vec3f, sun: vec3f, sunCol: vec3f, skyAmb: vec3f,
  zen: vec3f, hor: vec3f, glow: vec3f, fog: f32, time: f32, clip: f32, nz: texture_2d<f32>, s: sampler) -> vec4f {
  let u = info.x;
  let h = info.y;
  let layer = info.z;
  let tau = sqrt(2.0 * max(h, 0.0) / 9.8) + min(h, 0.0) * 0.16;
  let flow = tau - time * (0.96 + layer * 0.035);
  let across = wp.x * 0.115 + layer * 0.37;
  let warp = textureSample(nz, s, vec2f(across * 0.6, flow * 0.5)).g - 0.5;
  let n1 = textureSample(nz, s, vec2f(across + warp * 0.12, flow * 0.34 + layer * 0.21)).r;
  let n2 = textureSample(nz, s, vec2f(across * 2.7 + warp * 0.2, flow * 0.95 + layer * 0.53)).a;
  let n3 = textureSample(nz, s, vec2f(across * 7.1, flow * 2.7 + layer * 0.11)).a;
  // shared by every veil, so their gaps line up: lanes that part the water into ribbons, and packets of it
  // that fall as clumps
  let swing = textureSample(nz, s, vec2f(h * 0.019 - time * 0.07, 0.31)).g - 0.5;
  let lanes = textureSample(nz, s, vec2f((wp.x + swing * 2.6) * 0.105, (tau - time) * 0.06 + 0.17)).r;
  let packets = textureSample(nz, s, vec2f((wp.x + swing * 1.5) * 0.062 + 0.53, (tau - time) * 0.58)).r;
  let drift = textureSample(nz, s, vec2f((wp.x - time * 2.3) * 0.034, (wp.y + time * 1.1) * 0.052));
  let torn = textureSample(nz, s, vec2f((wp.x - time * 3.1) * 0.13, (wp.y + time * 2.0) * 0.17)).a;

  var V = normalize(cam - wp);
  if (layer > 4.5) {
    // mist the wind pulls off the side of the fall: u runs from the water's edge outwards
    let outward = u * 0.5 + 0.5;
    var m = smoothstep(0.36, 0.78, drift.r + (torn - 0.5) * 0.3);
    m *= smoothstep(0.0, 0.3, outward) * pow(1.0 - outward, 1.4) * smoothstep(9.0, 38.0, h) * (1.0 - smoothstep(52.0, 60.0, h));
    m = clamp(m, 0.0, 0.55);
    if (bottleOutside(wp, clip)) { m = 0.0; }
    m *= smoothstep(4.0, 14.0, distance(cam, wp));
    var mc = vec3f(0.92, 0.95, 0.98) * (sunCol * (0.2 + 0.25 * pow(max(dot(-V, sun), 0.0), 3.0)) + skyAmb * 0.7);
    mc = aerial(mc, cam, wp, sun, zen, hor, glow, fog);
    return vec4f(mc * m, m);
  }

  // ragged edges, more torn the further it has fallen
  let tear = smoothstep(2.0, 34.0, h);
  let edge = abs(u) + (n1 - 0.5) * (0.5 + 0.9 * tear) + (n2 - 0.5) * (0.3 + 0.7 * tear);
  let shape = 1.0 - smoothstep(0.42, 1.0, edge);
  // ropes of dense water with thin lace between
  let rope = smoothstep(0.36, 0.68, n1 * 0.55 + n2 * 0.5);
  var a = shape * (0.26 + 0.9 * rope);
  a *= mix(1.0, smoothstep(0.34, 0.64, n3) * 1.7, smoothstep(0.15, 0.85, abs(u)) * tear);
  a *= smoothstep(-0.5, 1.6, h) * 0.72 + 0.28 * smoothstep(1.0, 6.0, h);
  let split = smoothstep(3.0, 17.0, h);
  let gap = (1.0 - smoothstep(0.38, 0.49, lanes + (n2 - 0.5) * 0.16)) * split;
  let clump = smoothstep(0.38, 0.64, packets);
  a *= 1.0 - gap * 0.8;
  a *= mix(1.0, 0.68 + 0.75 * clump, split * (1.0 - smoothstep(48.0, 58.0, h) * 0.6));
  // the main body in the middle stays heavy
  a *= 1.0 + 0.4 * (1.0 - smoothstep(0.1, 0.55, abs(u))) * (1.0 - gap);
  if (h < 0.0) { a = shape * (0.55 + 0.4 * rope); }
  a = clamp(a * (1.0 - abs(layer - 1.5) * 0.12), 0.0, 1.0);

  let n = normalize(vec3f(u * 0.9, 0.25 + (n2 - 0.5) * 0.8, 1.0));
  let lit = max(dot(n, sun), 0.0);
  var col = vec3f(0.9, 0.95, 0.98) * (sunCol * (0.075 + 0.17 * lit) * (0.55 + 0.75 * rope + 0.25 * n3) + skyAmb * (0.42 + 0.35 * n2));
  // the heart of each clump catches the light, the water thinning beside a gap falls into blue shade
  col *= mix(vec3f(0.7, 0.78, 0.86), vec3f(1.12), smoothstep(0.42, 0.62, lanes * 0.55 + packets * 0.45));
  // still glassy and green where it first slides over the lip
  let glassy = 1.0 - smoothstep(0.5, 7.0, h + (n1 - 0.5) * 6.0);
  col = mix(col, vec3f(0.12, 0.34, 0.3) * (sunCol * 0.2 + skyAmb) + vec3f(0.6) * sunCol * 0.12 * smoothstep(0.55, 0.75, n2), glassy * 0.75);

  col += sunCol * pow(max(dot(-V, sun), 0.0), 4.0) * 0.12 * (1.0 - shape * 0.5);
  if (bottleOutside(wp, clip)) { a = 0.0; }
  a *= smoothstep(1.5, 7.0, distance(cam, wp));
  col = aerial(col, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(col * a, a);
}
`, [skyLib, bottleLib]);

export function buildFalls(noise2D) {
  const p = fallsPath();
  const position = [], info = [], index = [];
  const sheet = (rows, point) => {
    const cols = 18;
    const base = position.length / 3;
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        const { pos, h, layer } = point(i / rows, (j / cols) * 2 - 1);
        position.push(...pos);
        info.push((j / cols) * 2 - 1, h, layer);
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = base + i * (cols + 1) + j, b = a + cols + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  };

  // the stream coming down the notch from inland
  const floor = (x, z) => {
    for (let y = 78; y > 40; y -= 0.25) if (solid(x, y, z)) return y;
    return FALLS.lipY;
  };
  const back = [];
  for (let i = 0; i <= 24; i++) {
    const d = 24 - i;
    const z = p.top - 0.6 - d;
    const x = FALLS.x - d * 0.13;
    back.push({ x, z, y: d < 0.5 ? FALLS.lipY + 0.2 : floor(x, z) + 0.35, d });
  }
  for (let i = back.length - 2; i >= 0; i--) back[i].y = Math.max(back[i].y, back[i + 1].y);
  sheet(24, (f, u) => {
    const q = back[Math.round(f * 24)];
    return { pos: [q.x + u * 2.5, q.y - u * u * 0.2, q.z], h: -q.d, layer: 1 };
  });

  // four veils, back to front
  for (let layer = 0; layer < 4; layer++) {
    sheet(96, (f, u) => {
      const h = f * (FALLS.lipY + 0.8);
      const wide = fallsHalfWidth(h) * (0.72 + layer * 0.13);
      const sway = Math.sin(h * 0.11 + layer * 2.1) * 0.5 * (h / FALLS.lipY);
      return {
        pos: [
          FALLS.x + u * wide + sway + (layer - 1.5) * 0.35,
          FALLS.lipY - h + (1 - Math.min(1, h / 3)) * 0.25,
          p.at(h) + (1 - u * u) * (0.3 + h * 0.022) + (layer - 1.5) * (0.25 + h * 0.018),
        ],
        h,
        layer,
      };
    });
  }

  // two thin threads that have split off down the rock beside it
  for (const [off, from, width] of [[-7.4, 13, 0.75], [6.9, 27, 0.55]]) {
    const x0 = FALLS.x + off;
    let z = face(x0, FALLS.lipY - from) + 0.5;
    const zs = [];
    for (let h = from; h <= FALLS.lipY + 1; h++) {
      z = Math.max(z, Math.min(face(x0 + off * 0.04 * (h - from) * 0.3, Math.max(0.5, FALLS.lipY - h - 1)) + 0.7, z + 1.4));
      zs.push(z);
    }
    for (let k = 0; k < 4; k++) for (let i = 1; i < zs.length - 1; i++) zs[i] = Math.max(zs[i], (zs[i - 1] + zs[i + 1]) / 2);
    sheet(zs.length - 1, (f, u) => {
      const i = Math.round(f * (zs.length - 1));
      const h = from + i;
      const wide = width * (0.4 + 2.1 * f);
      return {
        pos: [x0 + u * wide + Math.sin(h * 0.23 + off) * 0.7 + off * 0.05 * f * 4, FALLS.lipY - h, zs[i] + (1 - u * u) * 0.3],
        h: (h - from) * 0.8 + 3,
        layer: 2.6,
      };
    });
  }

  // mist blown off both edges, further on the downwind (east) side
  for (const [dir, reach] of [[1, 17], [-1, 7]]) {
    sheet(64, (f, u) => {
      const h = f * (FALLS.lipY + 0.8);
      const out = u * 0.5 + 0.5;
      return {
        pos: [FALLS.x + dir * (fallsHalfWidth(h) * 0.55 + out * reach), FALLS.lipY - h - out * 1.5, p.at(h) + 1.6 + out * 3.2],
        h,
        layer: 5,
      };
    });
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 3));
  g.setIndex(index);

  const m = new THREE.NodeMaterial();
  m.transparent = true;
  m.depthWrite = false;
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  m.side = THREE.DoubleSide;
  const nz = texture(noise2D);
  m.fragmentNode = shade({
    wp: positionWorld, info: attribute('aInfo', 'vec3'), cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor, skyAmb: U.skyAmb,
    zen: U.zenith, hor: U.horizon, glow: U.glow, fog: U.fog, time: U.time, clip: U.clip, nz, s: sampler(nz),
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 18;
  console.log(`[falls] lip z ${p.top.toFixed(1)}, foot z ${p.at(FALLS.lipY).toFixed(1)}`);
  return mesh;
}
