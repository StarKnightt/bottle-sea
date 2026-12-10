// A quiet room in the morning, ray-traced: worn wooden sill, painted window with the garden soft behind it,
// linen curtain, a wall clock, dust turning in the light. Same units as the sea, so the bottle sits on the sill.
import { wgslFn } from 'three/tsl';
import { bottleLib } from './shape.js';

export const roomLib = wgslFn(/* wgsl */`
fn roomAnchor() -> f32 { return 0.0; }

const SILL_Y: f32 = -226.0;
const SILL_BACK: f32 = -620.0;
const SILL_FRONT: f32 = 640.0;
const ROOM_SUN: vec3f = vec3f(-0.482, 0.723, -0.494);

fn hash21(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

// soft rectangle: 1 inside, falls off over 'blur'
fn softBox(p: vec2f, lo: vec2f, hi: vec2f, blur: f32) -> f32 {
  let a = smoothstep(lo - blur, lo + blur, p);
  let b = vec2f(1.0) - smoothstep(hi - blur, hi + blur, p);
  return a.x * a.y * b.x * b.y;
}

// the garden and sea beyond the window, far out of focus
fn outdoors(p: vec2f, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let h = p.y - SILL_Y;
  var col = mix(vec3f(2.3, 2.45, 2.6), vec3f(1.25, 1.65, 2.25), smoothstep(500.0, 1700.0, h));
  // a band of sea
  col = mix(col, vec3f(0.55, 0.9, 1.15), 1.0 - smoothstep(380.0, 470.0, h + sin(p.x * 0.002) * 8.0));
  // hedges and trees
  let t = textureSampleLevel(nz, s, p * vec2f(0.00034, 0.0005), 3.5).r;
  let t2 = textureSampleLevel(nz, s, p * 0.0014 + vec2f(0.4), 3.0).r;
  let tree = smoothstep(0.0, 130.0, (t - 0.45) * 900.0 + 260.0 - h + (t2 - 0.5) * 300.0);
  let leaf = mix(vec3f(0.12, 0.2, 0.055), vec3f(0.58, 0.68, 0.22), smoothstep(0.35, 0.68, t2));
  col = mix(col, leaf, tree);
  // bokeh: discs of light through the leaves
  for (var i = 0; i < 2; i++) {
    let size = select(190.0, 120.0, i == 1);
    let q = p / size + f32(i) * 7.3;
    let cell = floor(q);
    let r = hash21(cell);
    if (r > 0.55) {
      let c = cell + 0.5 + (vec2f(hash21(cell + 1.7), hash21(cell + 8.1)) - 0.5) * 0.5;
      let d = length(q - c);
      let rad = 0.2 + 0.18 * hash21(cell + 3.3);
      let disc = (1.0 - smoothstep(rad - 0.07, rad, d)) * (0.75 + 0.25 * smoothstep(rad - 0.14, rad - 0.05, d));
      col += mix(vec3f(0.5, 0.62, 0.24), vec3f(1.0, 0.92, 0.72), hash21(cell + 5.9)) * disc * (r - 0.55) * 1.8 * (0.25 + tree * 0.75);
    }
  }
  return col;
}

// 1 where morning sun reaches this point through the window panes
fn windowLight(p: vec3f, blur: f32) -> f32 {
  let t = (SILL_BACK - p.z) / ROOM_SUN.z;
  let q = p + ROOM_SUN * t;
  var lit = softBox(q.xy, vec2f(-1760.0, SILL_Y + 90.0), vec2f(820.0, SILL_Y + 1950.0), blur);
  for (var i = 0; i < 2; i++) {
    let mx = select(-900.0, -40.0, i == 1);
    lit *= 1.0 - softBox(q.xy, vec2f(mx - 42.0, -9000.0), vec2f(mx + 42.0, 9000.0), blur);
  }
  lit *= 1.0 - softBox(q.xy, vec2f(-9000.0, SILL_Y + 760.0), vec2f(9000.0, SILL_Y + 830.0), blur);
  return lit;
}

fn sillTop(p: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let plank = floor((p.z - SILL_BACK) / 318.0);
  let off = hash21(vec2f(plank, 3.0));
  let uv = vec2f(p.x * 0.00019 + off, (p.z + plank * 71.0) * 0.00125);
  let warp = textureSampleLevel(nz, s, uv * vec2f(1.6, 0.35), 1.0).r;
  let grain = textureSampleLevel(nz, s, vec2f(p.x * 0.00026 + off, p.z * 0.0044 + warp * 0.55), 0.5);
  let ring = 0.5 + 0.5 * sin((p.z * 0.06 + warp * 34.0 + off * 20.0));
  var wood = mix(vec3f(0.21, 0.108, 0.043), vec3f(0.47, 0.285, 0.13), smoothstep(0.3, 0.72, grain.r));
  wood *= 0.8 + 0.28 * ring;
  wood *= 0.8 + 0.42 * textureSampleLevel(nz, s, vec2f(p.x * 0.0011, p.z * 0.021), 0.0).a;
  // old pale paint, worn through where hands and sun have been
  let wear = textureSampleLevel(nz, s, vec2f(p.x * 0.00031, p.z * 0.0011) + vec2f(0.13, 0.71), 0.0).r
           + (textureSampleLevel(nz, s, vec2f(p.x * 0.0013, p.z * 0.006), 0.0).a - 0.5) * 0.16;
  let paint = smoothstep(0.6, 0.7, wear) * smoothstep(0.25, 0.55, grain.g);
  wood = mix(wood, vec3f(0.5, 0.45, 0.35) * (0.85 + 0.3 * grain.a), paint * 0.6);
  // years of handling: darker rubbed patches and a ring left by a cup
  wood *= 0.86 + 0.28 * textureSampleLevel(nz, s, p.xz * 0.00055 + vec2f(0.57, 0.21), 2.0).r;
  let ringD = abs(length(p.xz - vec2f(-1180.0, 250.0)) - 150.0);
  wood *= 1.0 - (1.0 - smoothstep(4.0, 14.0, ringD)) * 0.18;
  // scratches and the gaps between boards
  let scratch = textureSampleLevel(nz, s, vec2f(p.x * 0.0007 + p.z * 0.0011, p.z * 0.014 - p.x * 0.002), 0.0).b;
  wood *= 1.0 - (1.0 - smoothstep(0.0, 0.035, scratch)) * 0.22;
  let gap = abs(fract((p.z - SILL_BACK) / 318.0) - 0.5) * 318.0;
  wood *= 1.0 - smoothstep(150.0, 158.0, gap) * 0.72;

  var sun = windowLight(p, 26.0);
  // the bottle's own shadow: glass lets most light by, but gathers it into bright lines
  var shade = 0.0;
  var t = 30.0;
  for (var i = 0; i < 12; i++) {
    let d = bottleSDF(p + ROOM_SUN * t);
    shade = max(shade, clamp(1.0 - d / (14.0 + t * 0.12), 0.0, 1.0));
    t += max(d * 0.7, 28.0);
  }
  let rip = textureSampleLevel(nz, s, vec2f(p.x * 0.0021, p.z * 0.009), 0.0).b;
  let fz = (p.z - 128.0 - sin(p.x * 0.006) * 22.0) / 38.0;
  let focus = exp(-fz * fz) * smoothstep(-720.0, -560.0, p.x) * (1.0 - smoothstep(380.0, 520.0, p.x));
  let caustic = focus * (0.55 + 1.6 * (1.0 - smoothstep(0.0, 0.3, rip)));
  // contact shadow where it rests
  let dz = p.z / 150.0;
  let rest = exp(-dz * dz) * smoothstep(-800.0, -690.0, p.x) * (1.0 - smoothstep(470.0, 600.0, p.x));
  let nk = p.z / 200.0;
  let neck = exp(-nk * nk) * smoothstep(470.0, 600.0, p.x) * (1.0 - smoothstep(900.0, 1000.0, p.x));
  let sky = vec3f(0.5, 0.56, 0.68) * (1.0 - rest * 0.62 - neck * 0.25);
  var col = wood * (sky + vec3f(2.5, 2.05, 1.45) * sun * ROOM_SUN.y * (1.0 - shade * 0.58));
  col += vec3f(1.5, 1.35, 0.95) * caustic * sun * wood * 1.6;
  col += vec3f(0.02, 0.09, 0.09) * caustic * 0.35;
  // waxed sheen toward the window
  let r = reflect(rd, vec3f(0.0, 1.0, 0.0));
  if (r.z < -0.02) {
    let q = p + r * ((SILL_BACK - p.z) / r.z);
    let see = softBox(q.xy, vec2f(-1760.0, SILL_Y + 90.0), vec2f(820.0, SILL_Y + 1950.0), 160.0);
    col += vec3f(0.9, 0.97, 1.05) * see * (0.035 + 0.4 * pow(1.0 - max(-rd.y, 0.0), 6.0)) * (1.0 - paint * 0.5) * (1.0 - rest);
  }
  return col;
}

fn paintedWood(p: vec2f, light: f32, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let chip = textureSampleLevel(nz, s, p * 0.0019, 1.0).r;
  var col = mix(vec3f(0.78, 0.76, 0.7), vec3f(0.5, 0.4, 0.27), smoothstep(0.68, 0.74, chip));
  return col * light;
}

fn clockFace(p: vec2f, time: f32, blur: f32) -> vec4f {
  let c = p - vec2f(1390.0, SILL_Y + 640.0);
  let r = length(c);
  let body = 1.0 - smoothstep(228.0 - blur, 228.0 + blur, r);
  if (body <= 0.0) {
    // its shadow on the wall
    let sh = 1.0 - smoothstep(190.0, 290.0, length(c - vec2f(55.0, -48.0)));
    return vec4f(0.0, 0.0, 0.0, sh * 0.35);
  }
  var col = vec3f(0.17, 0.075, 0.028) * (0.8 + 0.5 * clamp((c.y - c.x) / 400.0 + 0.5, 0.0, 1.0));
  if (r < 188.0 + blur) {
    var face = vec3f(0.78, 0.74, 0.62) * (1.0 - smoothstep(150.0, 190.0, r) * 0.18);
    let ang = atan2(c.x, c.y);
    let tick = abs(fract(ang / 6.2831853 * 12.0 + 0.5) - 0.5) * r / 12.0 * 6.2831853;
    face = mix(face, vec3f(0.06), (1.0 - smoothstep(4.0, 4.0 + blur, tick)) * smoothstep(138.0, 146.0, r) * (1.0 - smoothstep(170.0, 178.0, r)));
    // hands: twenty past seven, and a second hand that ticks
    var hands = array<vec3f, 3>(vec3f(3.84, 95.0, 9.0), vec3f(2.094, 145.0, 6.0), vec3f(floor(time) * 0.10472, 158.0, 2.5));
    for (var i = 0; i < 3; i++) {
      let h = hands[i];
      let dir = vec2f(sin(h.x), cos(h.x));
      let along = clamp(dot(c, dir), -18.0, h.y);
      let d = length(c - dir * along);
      face = mix(face, select(vec3f(0.05), vec3f(0.35, 0.03, 0.02), i == 2), 1.0 - smoothstep(h.z, h.z + blur, d));
    }
    col = mix(col, face, 1.0 - smoothstep(188.0 - blur, 188.0 + blur, r));
  }
  return vec4f(col, body);
}

fn backWall(p: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  let q = p.xy;
  let h = q.y - SILL_Y;
  let blur = 11.0;
  // plaster, brightest beside the window
  let grain = textureSampleLevel(nz, s, q * 0.00115, 1.5);
  let nearWin = exp(-max(q.x - 860.0, 0.0) / 800.0);
  var wall = vec3f(0.62, 0.54, 0.43) * (0.92 + 0.16 * grain.r) * (0.5 + 0.42 * nearWin);
  wall *= 1.0 - smoothstep(900.0, 2600.0, h) * 0.3;
  // a warm patch of sun thrown on the plaster
  let patchq = vec2f(q.x - 1150.0 + h * 0.5, h);
  wall += vec3f(0.34, 0.24, 0.12) * softBox(patchq, vec2f(0.0, 120.0), vec2f(330.0, 1500.0), 90.0);
  let clock = clockFace(q, time, blur);
  wall = mix(wall, clock.rgb, clock.a);

  var col = wall;
  // the window: casing, mullions, panes
  let casing = softBox(q, vec2f(-1860.0, SILL_Y - 40.0), vec2f(920.0, SILL_Y + 2050.0), blur);
  if (casing > 0.0) {
    let bevel = 1.0 - softBox(q, vec2f(-1825.0, SILL_Y - 60.0), vec2f(885.0, SILL_Y + 2015.0), blur) * 0.22;
    col = mix(col, paintedWood(q, 0.78 * bevel, nz, s), casing);
    var pane = softBox(q, vec2f(-1760.0, SILL_Y + 90.0), vec2f(820.0, SILL_Y + 1950.0), blur);
    for (var i = 0; i < 2; i++) {
      let mx = select(-900.0, -40.0, i == 1);
      pane *= 1.0 - softBox(q, vec2f(mx - 42.0, -9000.0), vec2f(mx + 42.0, 9000.0), blur);
    }
    pane *= 1.0 - softBox(q, vec2f(-9000.0, SILL_Y + 760.0), vec2f(9000.0, SILL_Y + 830.0), blur);
    // reveal shadow around the glass
    let recess = 1.0 - softBox(q, vec2f(-1735.0, SILL_Y + 115.0), vec2f(795.0, SILL_Y + 1925.0), 30.0);
    var view = outdoors(q, nz, s);
    view = mix(view, view * 0.72, recess);
    col = mix(col, view, pane);
    // light bleeding round the mullions
    col += vec3f(0.12, 0.13, 0.13) * (1.0 - pane) * casing;
  }
  // linen curtain, gathered at the left
  let sway = sin(h * 0.0019 + time * 0.45) * 38.0 * (1.0 - smoothstep(0.0, 1500.0, h) * 0.5);
  let edge = -1300.0 + sway + sin(h * 0.0061) * 22.0 - smoothstep(150.0, 700.0, h) * 120.0 + smoothstep(900.0, 1900.0, h) * 120.0;
  let cur = 1.0 - smoothstep(edge - 14.0, edge + 14.0, q.x);
  if (cur > 0.0) {
    let f = (q.x - sway) * 0.026 + sin(q.x * 0.0071 + h * 0.0012) * 2.6;
    let fold = 0.55 + 0.45 * sin(f);
    let weave = textureSampleLevel(nz, s, q * 0.0072, 0.0).a;
    let glowThrough = softBox(q, vec2f(-1760.0, SILL_Y + 60.0), vec2f(900.0, SILL_Y + 1950.0), 140.0);
    var linen = vec3f(0.86, 0.78, 0.62) * (0.32 + 0.4 * fold) * (0.9 + 0.2 * weave);
    linen += vec3f(0.85, 0.7, 0.45) * glowThrough * (0.25 + 0.6 * (1.0 - fold));
    col = mix(col, linen, cur);
  }
  return col;
}

// everything that is not the window wall or the sill: the dim side of the room behind the viewer
fn roomBehind(rd: vec3f) -> vec3f {
  var col = mix(vec3f(0.2, 0.14, 0.09), vec3f(0.42, 0.37, 0.31), clamp(rd.y * 0.8 + 0.5, 0.0, 1.0));
  // a second tall window off to the left, and the white ceiling
  let a = atan2(rd.x, rd.z);
  col += vec3f(2.2, 2.35, 2.5) * softBox(vec2f(a, rd.y), vec2f(-1.25, -0.02), vec2f(-0.82, 0.62), 0.03)
       * (1.0 - softBox(vec2f(a, rd.y), vec2f(-1.05, -1.0), vec2f(-1.02, 1.0), 0.006));
  col += vec3f(0.55, 0.52, 0.47) * smoothstep(0.62, 0.9, rd.y);
  return col;
}

fn roomColor(ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  if (rd.y < -0.0004) {
    let t = (SILL_Y - ro.y) / rd.y;
    let p = ro + rd * t;
    if (t > 0.0 && p.z > SILL_BACK && p.z < SILL_FRONT && abs(p.x) < 5200.0) {
      var c = sillTop(p, rd, nz, s);
      // worn, rounded front edge
      c *= 1.0 + smoothstep(SILL_FRONT - 22.0, SILL_FRONT - 4.0, p.z) * 0.5;
      return c;
    }
  }
  if (rd.z < -0.0004) {
    let tf = (SILL_FRONT - ro.z) / rd.z;
    if (tf > 0.0) {
      let p = ro + rd * tf;
      if (p.y < SILL_Y) {
        let d = SILL_Y - p.y;
        if (d < 150.0) {
          let g = textureSampleLevel(nz, s, vec2f(p.x * 0.00026, p.y * 0.006), 0.5).r;
          return mix(vec3f(0.2, 0.1, 0.04), vec3f(0.4, 0.24, 0.11), g) * (0.75 - d / 400.0);
        }
        let grain = textureSampleLevel(nz, s, p.xy * 0.00115, 1.5).r;
        return vec3f(0.5, 0.43, 0.34) * (0.9 + 0.2 * grain) * (0.12 + 0.55 * smoothstep(150.0, 420.0, d));
      }
    }
    let t = (SILL_BACK - ro.z) / rd.z;
    if (t > 0.0) { return backWall(ro + rd * t, nz, s, time); }
  }
  return roomBehind(rd);
}

// motes drifting in the shaft of sunlight
fn dust(ro: vec3f, rd: vec3f, maxT: f32, time: f32) -> vec3f {
  var sum = 0.0;
  var planes = array<f32, 5>(1250.0, 760.0, 420.0, -240.0, -470.0);
  for (var i = 0; i < 5; i++) {
    let t = (planes[i] - ro.z) / rd.z;
    if (t <= 0.0 || t > maxT) { continue; }
    let p = ro + rd * t;
    let drift = vec2f(time * (9.0 + f32(i) * 2.0), time * (4.0 - f32(i) * 1.7));
    let q = (p.xy + drift) / 110.0;
    let cell = floor(q);
    let r = hash21(cell + f32(i) * 13.1);
    if (r < 0.62) { continue; }
    let c = cell + 0.2 + 0.6 * vec2f(hash21(cell + 4.2), hash21(cell + 9.7))
          + 0.13 * vec2f(sin(time * 0.8 + r * 40.0), cos(time * 0.6 + r * 63.0));
    let d = length(q - c) * 110.0;
    let size = 1.6 + 3.4 * hash21(cell + 2.2) + abs(planes[i] - 100.0) * 0.003;
    let beam = windowLight(p, 120.0) * smoothstep(SILL_Y, SILL_Y + 60.0, p.y);
    sum += (1.0 - smoothstep(size * 0.4, size, d)) * beam * (0.45 + 0.55 * sin(time * 1.7 + r * 90.0) * sin(time * 0.9 + r * 31.0)) * (r - 0.62) * 3.2;
  }
  return vec3f(1.5, 1.28, 0.92) * max(sum, 0.0);
}
`, [bottleLib]);
