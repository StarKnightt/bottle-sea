// Herring gulls: flapping and gliding. Flocks wheel over the cliffs, village and lighthouse, and a few are
// staged to cross in front of the drone at moments in the flight. None is let near enough to fill the lens:
// seen that close, a gull is just a white shape.
import * as THREE from 'three/webgpu';
import { wgslFn, attribute, varying, positionWorld, uniform } from 'three/tsl';
import { U } from '../core/uniforms.js';
import { rng } from '../core/math.js';
import { SEA_SHIFT, FILM_LENGTH } from '../film/script.js';
import { homeBoat } from '../world/boats.js';
import { cameraAt, placeCamera } from '../film/camera.js';
import { bottleLib } from '../reveal/shape.js';
import { skyLib } from '../sky/lib.js';

function gullGeometry() {
  const pos = [], flap = [], color = [], index = [];
  const white = [0.86, 0.87, 0.86], grey = [0.42, 0.46, 0.5], black = [0.025, 0.025, 0.028], beak = [0.85, 0.5, 0.05];
  const v = (p, f, c) => {
    pos.push(...p);
    flap.push(f);
    color.push(...c);
    return pos.length / 3 - 1;
  };
  // body: a spindle along +x
  const rings = [[-0.34, 0.012], [-0.22, 0.05], [-0.05, 0.085], [0.12, 0.08], [0.22, 0.05], [0.27, 0.062], [0.33, 0.036], [0.4, 0.006]];
  const sides = 8;
  const ids = rings.map(([x, r], k) => Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return v([x, Math.sin(a) * r + (k > 4 ? 0.025 : 0), Math.cos(a) * r], 0, k === 7 ? beak : white);
  }));
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      index.push(ids[k][i], ids[k + 1][i], ids[k + 1][j], ids[k][i], ids[k + 1][j], ids[k][j]);
    }
  }
  // wings: [span, leading x, trailing x, colour]
  const wing = [[0.05, 0.15, -0.1, white], [0.2, 0.19, -0.08, grey], [0.36, 0.17, -0.07, grey], [0.52, 0.09, -0.085, grey], [0.64, 0.02, -0.11, grey], [0.7, -0.03, -0.125, black], [0.8, -0.16, -0.19, black]];
  for (const side of [-1, 1]) {
    const strip = wing.map(([s, lead, trail, c]) => {
      const f = side * (s / 0.8);
      return [v([lead, 0.02, side * s], f, c), v([(lead + trail) / 2, 0.034, side * s], f, c), v([trail, 0.018, side * s], f, c === black ? black : white)];
    });
    for (let i = 0; i < strip.length - 1; i++) {
      for (let k = 0; k < 2; k++) {
        const a = strip[i][k], b = strip[i + 1][k], c = strip[i + 1][k + 1], d = strip[i][k + 1];
        index.push(a, b, c, a, c, d);
      }
    }
  }
  // tail fan
  const t0 = v([-0.28, 0.01, 0], 0, white), t1 = v([-0.5, 0.0, 0.1], 0, white), t2 = v([-0.53, 0.0, 0], 0, white), t3 = v([-0.5, 0.0, -0.1], 0, white);
  index.push(t0, t1, t2, t0, t2, t3);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('flap', new THREE.Float32BufferAttribute(flap, 1));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

const gullVertex = wgslFn(/* wgsl */`
fn gullVertex(p: vec3f, flap: f32, at: vec4f, rot: vec4f, time: f32) -> vec3f {
  // at.w = wing phase; long glides between bursts of flapping
  let beat = time * 9.0 + at.w;
  let glide = smoothstep(0.45, 0.8, sin(time * 0.9 + at.w * 2.3) * 0.5 + 0.5);
  let amp = mix(0.78, 0.07, glide);
  let a1 = sin(beat) * amp + 0.12;
  let a2 = a1 + sin(beat - 1.1) * amp * 0.75 - 0.2;
  var q = p;
  let s = abs(p.z);
  if (abs(flap) > 0.001) {
    let inner = min(s, 0.36);
    let outer = max(s - 0.36, 0.0);
    q.y = p.y + sin(a1) * inner + sin(a2) * outer;
    q.z = sign(p.z) * (cos(a1) * inner + cos(a2) * outer);
  }
  q.y -= sin(beat) * amp * 0.03;
  // quaternion rotate, then place
  let t = 2.0 * cross(rot.xyz, q);
  q = q + rot.w * t + cross(rot.xyz, t);
  return q * 1.05 + at.xyz;
}
`);

const gullShade = wgslFn(/* wgsl */`
fn gullShade(wp: vec3f, tint: vec3f, cam: vec3f, sun: vec3f, sunCol: vec3f, zen: vec3f, hor: vec3f, glow: vec3f,
             fog: f32, skyAmb: vec3f, gndAmb: vec3f, clip: f32) -> vec4f {
  var n = normalize(cross(dpdx(wp), dpdy(wp)));
  let toEye = cam - wp;
  let dist = length(toEye);
  let V = toEye / dist;
  if (dot(n, V) < 0.0) { n = -n; }
  if (bottleOutside(wp, clip)) { discard; }
  let lit = max(dot(n, sun), 0.0);
  let through = max(dot(-n, sun), 0.0) * 0.35;
  let amb = mix(gndAmb * 1.3, skyAmb, n.y * 0.5 + 0.5);
  var col = tint * (sunCol * (lit * 0.75 + through + 0.12) + amb * 0.9);
  col = aerial(col, cam, wp, sun, zen, hor, glow, fog);
  return vec4f(col, 2.0 + log(max(dist, 1.0)));
}
`, [bottleLib, skyLib]);

/** Staged passes: time, offset from the lens (right, up, ahead), velocity in the camera's frame. */
export const PASSES = [
  // out on the shallows (none close in the first second: the opening frame stays clean)
  [0.9, -5, 2.8, 14, 2.5, 0.2, 2], [1.15, 7, 3.5, 22, -6, 0, 1],
  [1.9, -2.6, 0.6, 7, 5, 1.2, 2], [3.0, 5, 3, 18, -3, -0.5, 4], [5.0, -4, 4, 20, 4, 0.8, 3],
  // across the face of the waterfall
  [10.2, 6, 3, 22, -6, 0.5, 3], [12.1, -5, 4, 18, 5, 0.6, 2], [12.6, 8, 7, 28, -5, -0.5, 4], [14.7, -3, 1.2, 10, 4, 1.5, 3],
  // flushed off the ledges on the way to the cave
  [19.4, 4, 2, 12, -4, 2.5, 6], [19.8, -1, 4, 18, -2, 3, 8], [20.2, 7, 1, 22, -5, 3, 5], [20.6, 2, 5, 15, -3, 1.5, 9], [21.0, -5, 2, 19, 2, 2, 7],
  // rising out of the lagoon ahead of us
  [29.9, 3, 1, 14, -1.5, 3.5, 7], [30.3, -4, 0, 17, -1, 4, 6], [30.8, 5, 2, 22, -3, 3, 5], [36.9, -3, 1, 11, 2.5, 3, 4], [38.8, 3.5, 2.5, 13, -2, 4, 6],
  // grass tops and the lighthouse
  [42.1, 2.5, -1.5, 9, 3, 2.5, 5], [44.4, -10, 6.5, 34, 7, 0.3, 6], [46.3, 6, 2.5, 16, -5, 0.5, 0],
  // roofs and quay
  [49.6, -5, -2, 15, 3, 0, 5], [52.2, 9, 5.5, 30, -4.5, -0.3, 5], [55.6, -6, 3.5, 22, 4, 0.7, 5], [58.1, 4, 2.4, 14, -4, 0.8, 3],
  // skimming alongside over the golden swell
  ...[[26.4, 3, 1.2, 10, -3, 0.5, 8], [30.4, -4.5, -0.4, 13, 0.5, 0, 15], [31.1, -6.5, 0.2, 18, 0.8, 0.1, 15.5], [31.7, -3.5, -0.8, 22, 0.3, 0, 14], [37.9, 4, 2, 12, -3.5, 0.8, 6]]
    .map(([t, ...rest]) => [t + SEA_SHIFT, ...rest]),
  // a raft of them takes off in front of us as we come out of the wave
  [71.35, -5.5, -0.6, 12, -1.5, 2.2, 6], [71.5, 6.5, -1.0, 14, 1.2, 2.4, 7], [71.65, -9, -0.2, 18, 1.0, 2.0, 8],
  [71.8, 4.5, -2.2, 17, 2.6, 2.2, 10], [72.05, 10, -0.4, 22, -1.0, 2.2, 7], [72.2, -7, -1.6, 20, -0.8, 2.4, 11],
  [72.55, 11, 0.6, 20, -3.0, 1.0, 4], [73.0, -12, 2.0, 22, 3.0, 0.4, 2],
];

// circling flocks: [centre x, y, z, radius, count]
const FLOCKS = [
  [255, 34, 135, 40, 14], [170, 55, 60, 45, 16], [128, 38, 62, 18, 9], [48, 40, -40, 17, 8], [-18, 62, 108, 24, 9],
  [-205, 36, -60, 55, 14], [-250, 14, 10, 26, 7], [-520, 18, 150, 60, 10],
];

/** A gull's wingspan in metres, and the most of the frame's width one may ever cover. */
export const WINGSPAN = 1.68;
export const WIDEST = 0.06;

// the film camera sixty times a second, to measure every bird's path against
function filmViews() {
  const probe = new THREE.PerspectiveCamera();
  return Array.from({ length: Math.round(FILM_LENGTH * 60) + 1 }, (_, i) => {
    placeCamera(probe, cameraAt(i / 60));
    return { matrix: probe.matrixWorldInverse.clone(), fy: 1 / Math.tan((probe.fov * Math.PI) / 360) };
  });
}

const seen = new THREE.Vector3();
/** The share of a 16:9 frame's width a gull at `p` covers, or 0 if no part of it is in the picture. */
export function widthInFrame(p, view) {
  seen.copy(p).applyMatrix4(view.matrix);
  const half = WINGSPAN / 2, fx = view.fy * (9 / 16);
  if (seen.z > half) return 0;
  const depth = Math.max(-seen.z, 0.1);
  if (Math.abs(seen.x) * fx > depth + half * fx || Math.abs(seen.y) * view.fy > depth + half * view.fy) return 0;
  return (half * fx) / depth;
}

/**
 * The first of a bird's possible paths that never brings it too close, in the seconds that path is on show
 * (`span` gives them). Null if they all do.
 */
function keepClear(views, paths, span) {
  const p = new THREE.Vector3();
  for (const path of paths) {
    const [from, to] = span(path);
    let clear = true;
    const last = Math.min(views.length - 1, Math.ceil(to * 60));
    for (let i = Math.max(0, Math.floor(from * 60)); clear && i <= last; i++) {
      clear = widthInFrame(path(i / 60, p), views[i]) < WIDEST * 0.92;
    }
    if (clear) return { path, span: [from, to] };
  }
  return null;
}

export function buildGulls() {
  const r = rng(77);
  const birds = [];
  const views = filmViews();
  const probe = new THREE.PerspectiveCamera(), at0 = new THREE.Vector3();
  const showing = (path, time) => {
    const view = views[Math.round(time * 60)];
    return view !== undefined && widthInFrame(path(time, at0), view) > 0.004;
  };
  const add = (found, extra) => {
    // a bird with no clear path anywhere is left out of the sky altogether
    birds.push({ phase: r() * 20, path: found ? found.path : (time, out) => out.set(time, -500, 0), gone: !found, ...extra });
  };

  for (const [t, right, up, ahead, vr, vu, va] of PASSES) {
    placeCamera(probe, cameraAt(t));
    const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(probe.quaternion);
    const ey = new THREE.Vector3(0, 1, 0);
    const ez = new THREE.Vector3(0, 0, -1).applyQuaternion(probe.quaternion);
    const eye = probe.position.clone();
    // the same pass seen from further off: k times as far out, and then, if that is not enough, higher
    const pass = (k, lift) => {
      const at = eye.clone().addScaledVector(ex, right * k).addScaledVector(ey, up * k + lift).addScaledVector(ez, ahead * k);
      const quick = Math.min(k, 2);
      const vel = new THREE.Vector3().addScaledVector(ex, vr * quick).addScaledVector(ey, vu * quick).addScaledVector(ez, va * quick);
      return (time, out) => out.copy(at).addScaledVector(vel, time - t);
    };
    const paths = [...Array.from({ length: 18 }, (_, i) => pass(1.15 ** i, 0)), ...[8, 16, 26, 40].map((lift) => pass(4, lift))];
    // on show for five seconds, and longer if need be, so that it never winks in or out inside the frame
    const found = keepClear(views, paths, (path) => {
      let from = t - 2.5, to = t + 2.5;
      while (from > t - 24 && showing(path, from)) from -= 0.1;
      while (to < t + 24 && showing(path, to)) to += 0.1;
      return [from, to];
    });
    add(found, { window: found ? found.span : [0, 0] });
  }

  for (const [cx, cy, cz, radius, count] of FLOCKS) {
    for (let i = 0; i < count; i++) {
      const rr = radius * (0.35 + r() * 0.75);
      const speed = ((7 + r() * 5) / rr) * (r() < 0.8 ? 1 : -1);
      const a0 = r() * Math.PI * 2, h = cy + (r() - 0.5) * 16, wob = r() * 9;
      const ox = (r() - 0.5) * radius * 0.7, oz = (r() - 0.5) * radius * 0.7;
      // round the same circle from another point on it, or round it higher up
      const circle = ([lift, turn]) => (time, out) => {
        const a = a0 + turn + time * speed;
        return out.set(cx + ox + Math.cos(a) * rr, h + lift + Math.sin(time * 0.7 + wob) * 3, cz + oz + Math.sin(a) * rr * 0.8);
      };
      const paths = [[0, 0], [0, 3.1], [0, 1.6], [0, -1.6], [9, 0], [9, 3.1], [18, 0], [18, 3.1], [30, 0], [30, 3.1], [45, 0]].map(circle);
      add(keepClear(views, paths, () => [0, FILM_LENGTH]));
    }
  }

  // the ones that follow the boat home, hoping
  for (let i = 0; i < 14; i++) {
    const a0 = r() * Math.PI * 2, speed = 0.9 + r() * 1.1, rr = 2 + r() * 5, h = 4 + r() * 9, back = 3 + r() * 16, off = (r() - 0.5) * 7;
    const follow = ([lift, behind]) => (time, out) => {
      const b = homeBoat(time), fx = Math.cos(b.heading), fz = -Math.sin(b.heading);
      const a = a0 + time * speed, aft = back + behind;
      return out.set(b.x - fx * aft - fz * off + Math.cos(a) * rr, h + lift + Math.sin(time * 1.3 + a0) * 1.2, b.z - fz * aft + fx * off + Math.sin(a) * rr);
    };
    const paths = [[0, 0], [4, 0], [0, 8], [8, 0], [8, 10], [14, 0], [14, 14], [22, 0], [22, 20]].map(follow);
    add(keepClear(views, paths, () => [62, FILM_LENGTH]), { boat: true });
  }

  const g = gullGeometry();
  const at = new THREE.InstancedBufferAttribute(new Float32Array(birds.length * 4), 4);
  const rot = new THREE.InstancedBufferAttribute(new Float32Array(birds.length * 4), 4);
  at.setUsage(THREE.DynamicDrawUsage);
  rot.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aAt', at);
  g.setAttribute('aRot', rot);
  g.instanceCount = birds.length;

  const m = new THREE.NodeMaterial();
  m.side = THREE.DoubleSide;
  m.positionNode = gullVertex({ p: attribute('position', 'vec3'), flap: attribute('flap', 'float'), at: attribute('aAt', 'vec4'), rot: attribute('aRot', 'vec4'), time: U.time });
  m.fragmentNode = gullShade({
    wp: positionWorld, tint: varying(attribute('tint', 'vec3'), 'vTint'), cam: U.camPos, sun: U.sunDir, sunCol: U.sunColor,
    zen: U.zenith, hor: U.horizon, glow: U.glow, fog: U.fog, skyAmb: U.skyAmb, gndAmb: U.gndAmb, clip: U.clip,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;

  const p = new THREE.Vector3(), p2 = new THREE.Vector3(), fwd = new THREE.Vector3();
  const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), side = new THREE.Vector3(), up = new THREE.Vector3();
  const update = (filmTime, boatTime = filmTime) => {
    birds.forEach((b, i) => {
      const time = b.boat ? boatTime : filmTime;
      const hidden = b.gone || (b.window && (time < b.window[0] || time > b.window[1])) || (b.boat && time < 62);
      b.path(time, p);
      b.path(time + 0.1, p2);
      fwd.subVectors(p2, p).normalize();
      side.crossVectors(fwd, up.set(0, 1, 0)).normalize();
      up.crossVectors(side, fwd);
      // bank into the turn
      b.path(time + 0.6, p2);
      const turn = p2.sub(p).normalize().dot(side);
      mat.makeBasis(fwd, up, side);
      q.setFromRotationMatrix(mat);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.clamp(turn * 1.4, -0.7, 0.7)));
      at.setXYZW(i, p.x, hidden ? -500 : p.y, p.z, b.phase);
      rot.setXYZW(i, q.x, q.y, q.z, q.w);
    });
    at.needsUpdate = true;
    rot.needsUpdate = true;
  };
  return { mesh, update };
}
