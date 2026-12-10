// A quiet room in the morning, ray-traced: an old oak sill, a casement window set back in a limewashed wall with
// the garden and the sea soft beyond it, a linen curtain stirring, a brass and walnut clock, dust turning in the
// light. Same units as the sea, so the bottle simply sits on the sill.
import { wgslFn } from 'three/tsl';
import { bottleLib } from './shape.js';

export const roomLib = wgslFn(/* wgsl */`
fn roomAnchor() -> f32 { return 0.0; }

const SILL_Y: f32 = -226.0;
const SILL_BACK: f32 = -620.0;               // the face of the wall
const SILL_FRONT: f32 = 640.0;
const ROOM_SUN: vec3f = vec3f(-0.482, 0.723, -0.494);
const ROOM_KEY: vec3f = vec3f(-0.52, 0.56, 0.645);  // daylight from the room's other window, on what faces us
const WIN_LO: vec2f = vec2f(-1750.0, -222.0);       // the opening in the wall
const WIN_HI: vec2f = vec2f(702.0, 1724.0);
const SASH_Z: f32 = -772.0;                   // the casements stand this far back in it
const CLOCK: vec3f = vec3f(1086.0, 366.0, -552.0);  // centre of the dial, proud of the wall
const CLOCK_R: f32 = 188.0;

fn hash21(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}
fn sq(x: f32) -> f32 { return x * x; }

// soft rectangle: 1 inside, falls off over 'blur'
fn softBox(p: vec2f, lo: vec2f, hi: vec2f, blur: f32) -> f32 {
  let a = smoothstep(lo - blur, lo + blur, p);
  let b = vec2f(1.0) - smoothstep(hi - blur, hi + blur, p);
  return a.x * a.y * b.x * b.y;
}
fn segD(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

// a thin cloud goes over, and then the morning brightens while we watch
fn roomSun(time: f32) -> f32 {
  return 1.0 - 0.24 * exp(-sq((time - 79.3) / 0.9)) + 0.22 * smoothstep(79.9, 82.8, time);
}

// distance to the painted timber of the casements, negative on the wood
fn sashWood(q: vec2f) -> f32 {
  var d = min(min(q.x - WIN_LO.x, WIN_HI.x - q.x), min(q.y - WIN_LO.y, WIN_HI.y - q.y)) - 62.0;
  d = min(d, abs(q.x + 486.0) - 52.0);        // where the two casements meet
  d = min(d, abs(q.x - 108.0) - 14.0);
  d = min(d, abs(q.x + 1118.0) - 14.0);
  d = min(d, abs(q.y - (SILL_Y + 338.0)) - 12.0);
  d = min(d, abs(q.y - (SILL_Y + 778.0)) - 15.0);
  d = min(d, abs(q.y - (SILL_Y + 1340.0)) - 15.0);
  return d;
}

// 1 where the morning sun reaches this point through the panes
fn windowLight(p: vec3f, blur: f32) -> f32 {
  let t = (SASH_Z - p.z) / ROOM_SUN.z;
  let q = p + ROOM_SUN * t;
  var lit = softBox(q.xy, WIN_LO + 62.0, WIN_HI - 62.0, blur);
  lit *= smoothstep(-blur, blur, sashWood(q.xy));
  // the curtain takes the edge off whatever comes through it
  return lit * mix(0.45, 1.0, smoothstep(-1220.0 - blur, -1000.0 + blur, q.x));
}

// out-of-focus points of light: soft discs, one to a cell, a little brighter at the rim
fn bokeh(q: vec2f, keep: f32, time: f32) -> f32 {
  let cell = floor(q);
  let r = hash21(cell);
  if (r <= keep) { return 0.0; }
  let c = cell + 0.5 + (vec2f(hash21(cell + 1.7), hash21(cell + 8.1)) - 0.5) * 0.3;
  let d = length(q - c);
  let rad = 0.2 + 0.14 * hash21(cell + 3.3);
  let twinkle = 0.72 + 0.28 * sin(time * 2.6 + r * 80.0);
  return (1.0 - smoothstep(rad - 0.09, rad, d)) * (0.72 + 0.28 * smoothstep(rad - 0.17, rad - 0.07, d)) * twinkle * (r - keep) / (1.0 - keep);
}

// beyond the glass: sky, the sea far below, and the garden, all well out of focus
fn outdoors(ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  let el = rd.y + 0.075;
  let az = rd.x / max(-rd.z, 0.2);
  var col = mix(vec3f(1.5, 1.58, 1.62), vec3f(0.62, 0.94, 1.5), smoothstep(0.0, 0.24, el));
  let cl = textureSampleLevel(nz, s, vec2f(az * 0.62 + time * 0.0016, el * 2.1), 3.0).r;
  col = mix(col, vec3f(1.95, 1.9, 1.82), smoothstep(0.47, 0.68, cl) * smoothstep(0.02, 0.1, el));
  if (el < 0.004) {
    var sea = mix(vec3f(0.74, 1.02, 1.16), vec3f(0.13, 0.4, 0.55), smoothstep(0.0, 0.085, -el));
    sea *= 0.9 + 0.2 * textureSampleLevel(nz, s, vec2f(az * 0.7, el * 14.0), 2.0).r;
    let path = exp(-sq((az + 0.34) / 0.17)) * smoothstep(0.004, 0.03, -el);
    sea += vec3f(0.5, 0.44, 0.32) * path;
    sea += vec3f(0.85, 0.76, 0.58) * bokeh(vec2f(az, el * 2.2) * 128.0, 0.76, time) * path;
    col = mix(col, sea, smoothstep(0.004, -0.003, el));
  }
  // a headland across the bay
  let hill = 0.004 + 0.036 * smoothstep(0.02, 0.3, az) + 0.014 * (textureSampleLevel(nz, s, vec2f(az * 2.3, 0.31), 2.0).r - 0.5);
  col = mix(col, vec3f(0.4, 0.57, 0.62), smoothstep(0.004, -0.004, el - hill) * smoothstep(0.03, 0.12, az) * smoothstep(-0.02, -0.006, el));
  // the garden, a few paces out
  let t = (-2300.0 - ro.z) / rd.z;
  let g = (ro + rd * t).xy;
  let h = g.y - SILL_Y;
  let n1 = textureSampleLevel(nz, s, vec2f(g.x * 0.00029, 0.27), 3.0).r;
  let n2 = textureSampleLevel(nz, s, g * 0.00105, 3.2).r;
  // low bushes across the foot of the view with gaps down to the sea, a tree standing up at the left, another
  // at the right
  let n4 = textureSampleLevel(nz, s, vec2f(g.x * 0.00083 + 0.4, 0.61), 3.0).r;
  let top = -520.0 + n1 * 340.0 + (n4 - 0.5) * 760.0 + 900.0 * exp(-sq((g.x + 1900.0) / 560.0)) + 560.0 * exp(-sq((g.x - 1300.0) / 340.0))
          - 220.0 * exp(-sq((g.x + 380.0) / 420.0));
  let clump = textureSampleLevel(nz, s, g * 0.0043 + vec2f(0.6, 0.2), 2.2).r;
  let bush = smoothstep(-95.0, 95.0, top - h + (n2 - 0.5) * 380.0 + (clump - 0.5) * 260.0);
  if (bush > 0.0) {
    let n3 = textureSampleLevel(nz, s, g * 0.0031 + vec2f(0.3, 0.8), 2.4).r;
    var leaf = mix(vec3f(0.028, 0.062, 0.018), vec3f(0.2, 0.33, 0.065), smoothstep(0.36, 0.64, n3));
    leaf = mix(leaf, vec3f(0.78, 0.92, 0.28), smoothstep(0.55, 0.7, n2 * 0.45 + n3 * 0.55) * smoothstep(top - 420.0, top - 30.0, h));
    // an olive among them, silver-grey, and a dark fig
    leaf = mix(leaf, leaf * vec3f(1.25, 1.12, 1.7) + vec3f(0.07, 0.08, 0.08), smoothstep(0.52, 0.66, n4));
    leaf *= 1.0 - 0.45 * smoothstep(0.54, 0.66, textureSampleLevel(nz, s, vec2f(g.x * 0.0014, 0.13), 3.0).r);
    let sunny = smoothstep(0.42, 0.68, n3);
    leaf += vec3f(0.75, 0.9, 0.45) * (bokeh(g / 64.0, 0.82, time * 0.35) + bokeh(g / 118.0 + vec2f(3.1, 9.7), 0.8, time * 0.27) * 0.6) * sunny * 0.6;
    // oleander in flower, a clump here and there
    let clumps = exp(-sq((g.x - 720.0) / 210.0)) + exp(-sq((g.x + 1250.0) / 160.0));
    leaf = mix(leaf, vec3f(1.15, 0.4, 0.42), bokeh(g / 47.0 + vec2f(7.3, 1.1), 0.55, 0.0) * clumps * smoothstep(top - 40.0, top - 190.0, h) * 0.9);
    col = mix(col, leaf, bush);
  }
  return col;
}

// paint that has been on a window for forty summers
fn oldPaint(p: vec2f, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let a = textureSampleLevel(nz, s, p * 0.00085, 0.0);
  let b = textureSampleLevel(nz, s, p * vec2f(0.012, 0.0026), 0.0);
  var col = vec3f(0.82, 0.8, 0.735) * (0.92 + 0.16 * a.r) * (0.95 + 0.1 * b.a);
  // brush marks, and grime settled into them
  col *= 1.0 - smoothstep(0.6, 0.85, a.g) * 0.09;
  // flaked in places to the grey wood underneath, each flake with a lifted pale edge
  let flake = textureSampleLevel(nz, s, p * 0.0029 + vec2f(0.27, 0.61), 0.0).r + (b.a - 0.5) * 0.22;
  col = mix(col, vec3f(0.92, 0.9, 0.84), smoothstep(0.7, 0.715, flake) * 0.5);
  col = mix(col, vec3f(0.46, 0.39, 0.29) * (0.8 + 0.5 * b.r), smoothstep(0.72, 0.73, flake) * 0.8);
  return col;
}

// brass: it shows the bright window up and to the left, and the warm dim room everywhere else
fn brass(n: vec3f, rd: vec3f, tarnish: f32) -> vec3f {
  let r = reflect(rd, n);
  var env = vec3f(0.17, 0.13, 0.085) + vec3f(0.5, 0.45, 0.36) * smoothstep(-0.4, 0.8, r.y);
  env += vec3f(1.9, 1.9, 1.8) * pow(max(dot(r, vec3f(-0.7, 0.45, 0.555)), 0.0), 7.0);
  env += vec3f(1.4, 1.35, 1.2) * pow(max(dot(r, vec3f(0.5, 0.2, 0.843)), 0.0), 40.0);
  return vec3f(0.84, 0.6, 0.27) * env * (0.62 + 0.62 * tarnish);
}

// what the room's other window looks like in anything shiny: rgb, and how much of it is there
fn behindWindow(rd: vec3f) -> vec4f {
  let v = vec2f(atan2(rd.x, rd.z), rd.y);
  let w = softBox(v, vec2f(-1.3, -0.08), vec2f(-0.74, 0.66), 0.01);
  if (w <= 0.0) { return vec4f(0.0); }
  let bars = smoothstep(0.007, 0.016, abs(v.x + 1.02)) * smoothstep(0.006, 0.013, abs(v.y - 0.17)) * smoothstep(0.006, 0.013, abs(v.y - 0.42));
  let view = mix(vec3f(0.75, 1.05, 0.55), vec3f(2.6, 2.85, 3.15), smoothstep(0.02, 0.16, v.y + sin(v.x * 19.0) * 0.028 + sin(v.x * 47.0) * 0.011));
  return vec4f(mix(vec3f(0.5, 0.49, 0.45), view, bars), w);
}

// the side of the room behind the viewer, seen only in reflections
fn roomBehind(rd: vec3f) -> vec3f {
  var col = mix(vec3f(0.15, 0.095, 0.055), vec3f(0.46, 0.39, 0.3), smoothstep(-0.55, 0.12, rd.y));
  col = mix(col, vec3f(0.74, 0.7, 0.63), smoothstep(0.58, 0.8, rd.y));
  let v = vec2f(atan2(rd.x, rd.z), rd.y);
  let w = behindWindow(rd);
  col = mix(col, w.rgb, w.a);
  col = mix(col, vec3f(0.95, 0.86, 0.68) * (0.74 + 0.26 * sin(v.x * 96.0)), softBox(v, vec2f(-1.52, -0.3), vec2f(-1.34, 0.72), 0.014));
  // a dresser, a picture over it, a door standing half open
  col = mix(col, vec3f(0.075, 0.046, 0.028), softBox(v, vec2f(0.5, -0.52), vec2f(1.24, -0.06), 0.016));
  col = mix(col, vec3f(0.13, 0.085, 0.05), softBox(v, vec2f(0.66, 0.1), vec2f(1.04, 0.37), 0.006));
  col = mix(col, vec3f(0.3, 0.42, 0.48), softBox(v, vec2f(0.7, 0.13), vec2f(1.0, 0.34), 0.006));
  col = mix(col, vec3f(0.36, 0.31, 0.25), softBox(v, vec2f(1.75, -0.5), vec2f(2.2, 0.44), 0.01));
  col = mix(col, vec3f(0.06, 0.045, 0.035), softBox(v, vec2f(2.2, -0.5), vec2f(2.36, 0.44), 0.008));
  return col;
}

// through the opening: the sides of the recess, the casements, and the day outside
fn windowView(ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  let q = ro + rd * ((SASH_Z - ro.z) / rd.z);
  // does the ray strike a side of the recess first?
  var tj = 1e9;
  var face = 0;
  if (q.x < WIN_LO.x) { tj = (WIN_LO.x - ro.x) / rd.x; face = 1; }
  if (q.x > WIN_HI.x) { tj = (WIN_HI.x - ro.x) / rd.x; face = 2; }
  if (q.y < WIN_LO.y) { let ty = (WIN_LO.y - ro.y) / rd.y; if (ty < tj) { tj = ty; face = 3; } }
  if (q.y > WIN_HI.y) { let ty = (WIN_HI.y - ro.y) / rd.y; if (ty < tj) { tj = ty; face = 4; } }
  if (face > 0) {
    let p = ro + rd * tj;
    // brighter toward the glass, where the sky reaches it
    let deep = clamp((SILL_BACK - p.z) / (SILL_BACK - SASH_Z), 0.0, 1.0);
    var base = 0.46;
    var sun = 0.0;
    if (face == 2) { base = 0.6; sun = windowLight(p, 9.0); }
    if (face == 3) { base = 0.78; sun = windowLight(p, 9.0) * 0.75; }
    if (face == 4) { base = 0.36; }
    var c = oldPaint(select(p.zy, p.xz, face > 2), nz, s) * (vec3f(base * (0.72 + 0.6 * deep)) + vec3f(1.15, 0.94, 0.68) * sun * roomSun(time));
    // dirt gathered in the corner against the frame
    c *= 1.0 - 0.3 * smoothstep(0.86, 1.0, deep);
    return c;
  }
  let d = sashWood(q.xy);
  var view = vec3f(0.0);
  if (d > -5.0) {
    view = outdoors(q, rd, nz, s, time);
    // old glass: a little uneven, a little dusty toward the corners
    let dirt = textureSampleLevel(nz, s, q.xy * 0.0017, 0.0).r;
    view = mix(view, vec3f(1.25, 1.2, 1.05), (1.0 - smoothstep(0.0, 70.0, d)) * smoothstep(0.4, 0.75, dirt) * 0.35);
    // light spilling round the edges of the timber
    view += vec3f(0.3, 0.29, 0.25) * exp(-max(d, 0.0) / 14.0);
  }
  let wood = 1.0 - smoothstep(-4.0, 3.0, d);
  if (wood > 0.0) {
    // paint seen against the light: dim on the face, bright along each edge, a moulded step inside that
    var c = oldPaint(q.xy, nz, s) * vec3f(0.5, 0.515, 0.52);
    c *= 1.0 - 0.3 * exp(-sq((d + 11.0) / 2.6));
    c += vec3f(0.16, 0.16, 0.15) * exp(-sq((d + 17.0) / 3.0));
    c += vec3f(0.95, 0.91, 0.8) * exp(-sq((d + 3.0) / 3.4)) * 0.6;
    // the joint between the two casements
    c *= 1.0 - 0.55 * (1.0 - smoothstep(1.2, 3.6, abs(q.x + 486.0))) ;
    view = mix(view, c, wood);
  }
  // the brass fastener
  let l = q.xy - vec2f(-462.0, SILL_Y + 520.0);
  let plate = length(vec2f(l.x, max(abs(l.y) - 34.0, 0.0))) - 13.0;
  let lever = segD(l, vec2f(0.0, 4.0), vec2f(-8.0, -66.0)) - 7.5;
  let part = min(plate, lever);
  if (part < 14.0) {
    view *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 14.0, min(plate, lever) ));
    if (part < 1.5) {
      var n = normalize(vec3f(l.x / 15.0, 0.1, 1.0));
      if (lever < plate) { n = normalize(vec3f((l.x + (l.y - 4.0) * -0.11) / 8.0, 0.15, 0.8)); }
      var c = brass(n, rd, textureSampleLevel(nz, s, l * 0.01, 0.0).r) * 0.8;
      c *= 1.0 - 0.7 * (1.0 - smoothstep(2.0, 4.0, length(vec2f(l.x, abs(l.y) - 30.0))));
      view = mix(view, c, 1.0 - smoothstep(-1.0, 1.5, part));
    }
  }
  return view;
}

// ---------- the clock ----------

// Roman numerals, two bits to a stroke group: 1 = I, 2 = V, 3 = X, first one in the lowest bits
fn numeral(p: vec2f, code: u32) -> f32 {
  var c = code;
  var width = 0.0;
  for (var i = 0; i < 4; i++) {
    let g = c & 3u;
    if (g == 0u) { break; }
    width += select(14.0, 7.6, g == 1u);
    c = c >> 2u;
  }
  var x = -width * 0.5;
  var d = 1e9;
  c = code;
  for (var i = 0; i < 4; i++) {
    let g = c & 3u;
    if (g == 0u) { break; }
    let w = select(14.0, 7.6, g == 1u);
    let q = p - vec2f(x + w * 0.5, 0.0);
    if (g == 1u) { d = min(d, segD(q, vec2f(0.0, -13.0), vec2f(0.0, 13.0)) - 2.0); }
    if (g == 2u) { d = min(d, min(segD(q, vec2f(-5.0, 13.0), vec2f(0.0, -13.0)) - 2.1, segD(q, vec2f(5.0, 13.0), vec2f(0.0, -13.0)) - 0.9)); }
    if (g == 3u) { d = min(d, min(segD(q, vec2f(-5.0, 13.0), vec2f(5.0, -13.0)) - 2.1, segD(q, vec2f(5.0, 13.0), vec2f(-5.0, -13.0)) - 0.9)); }
    x += w;
    c = c >> 2u;
  }
  // the fine serifs ruled across top and bottom
  return min(d, max(abs(p.x) - width * 0.5, abs(abs(p.y) - 14.2) - 0.9));
}

// a tapered hand reaching 'len' from the middle with a short tail behind it
fn hand(c: vec2f, a: f32, len: f32, w0: f32, w1: f32, tail: f32) -> f32 {
  let dir = vec2f(sin(a), cos(a));
  let along = dot(c, dir);
  let off = abs(c.x * dir.y - c.y * dir.x);
  return max(off - mix(w0, w1, clamp(along / len, 0.0, 1.0)), max(-along - tail, along - len));
}

fn hands(c: vec2f, ha: f32, ma: f32) -> f32 {
  var d = min(hand(c, ha, 82.0, 5.2, 2.2, 20.0), hand(c, ma, 124.0, 3.8, 0.7, 24.0));
  // the pierced spade near the tip of the hour hand
  let dir = vec2f(sin(ha), cos(ha));
  let e = vec2f(c.x * dir.y - c.y * dir.x, dot(c, dir) - 62.0);
  let spade = (abs(e.x) / 12.0 + abs(e.y) / 15.0 - 1.0) * 8.0;
  d = min(d, max(spade, 3.4 - length(e)));
  return d;
}

fn clockFront(c: vec2f, rd: vec3f, time: f32, nz: texture_2d<f32>, s: sampler) -> vec3f {
  let r = length(c);
  let radial = c / max(r, 1.0);
  let ang = atan2(c.x, c.y);
  let age = textureSampleLevel(nz, s, c * 0.0028 + vec2f(0.41, 0.13), 0.0);
  if (r > 162.0) {
    // the walnut case, turned to a round section and polished
    let u = clamp((r - 174.5) / 13.5, -1.0, 1.0);
    let n = normalize(vec3f(radial * u, sqrt(max(1.0 - u * u, 0.03))));
    let grain = textureSampleLevel(nz, s, vec2f(c.x * 0.0021 + (age.r - 0.5) * 0.12, c.y * 0.016), 0.0).r;
    var col = mix(vec3f(0.19, 0.083, 0.032), vec3f(0.058, 0.025, 0.012), smoothstep(0.4, 0.62, grain));
    col *= 0.45 + 1.5 * max(dot(n, ROOM_KEY), 0.0);
    let w = behindWindow(reflect(rd, n));
    col += w.rgb * w.a * 0.16;
    col += vec3f(0.9, 0.85, 0.75) * pow(max(dot(reflect(rd, n), ROOM_KEY), 0.0), 26.0) * 0.45;
    return col;
  }
  if (r > 146.0) {
    let u = clamp((r - 154.0) / 8.0, -1.0, 1.0);
    let n = normalize(vec3f(radial * u * 0.95, sqrt(max(1.0 - u * u * 0.9, 0.05))));
    var col = brass(n, rd, age.g);
    col *= 1.0 - 0.6 * smoothstep(0.82, 1.0, abs(u));
    return col;
  }
  // the dial: cream enamel gone yellow at the edge, with a few specks
  var dial = vec3f(0.84, 0.8, 0.69) * (0.94 + 0.1 * age.r);
  dial = mix(dial, vec3f(0.7, 0.57, 0.36), smoothstep(75.0, 148.0, r) * 0.34 + smoothstep(0.68, 0.8, age.a) * 0.14);
  var mark = max(1.0 - smoothstep(0.4, 1.7, abs(r - 133.0)), 1.0 - smoothstep(0.3, 1.5, abs(r - 123.0)));
  if (r > 123.0 && r < 133.0) {
    let m = ang / 6.2831853 * 60.0;
    let off = abs(fract(m + 0.5) - 0.5) * r * 0.10472;
    let wide = select(0.45, 2.1, abs(fract(m / 5.0 + 0.5) - 0.5) < 0.05);
    mark = max(mark, 1.0 - smoothstep(wide, wide + 1.2, off));
  }
  let hour = floor(ang / 6.2831853 * 12.0 + 0.5);
  let a = hour * 0.5235988;
  let local = vec2f(c.x * cos(a) - c.y * sin(a), c.x * sin(a) + c.y * cos(a));
  var codes = array<u32, 12>(23u, 1u, 5u, 21u, 85u, 2u, 6u, 22u, 86u, 13u, 3u, 7u);
  mark = max(mark, 1.0 - smoothstep(-0.7, 0.8, numeral(local - vec2f(0.0, 101.0), codes[u32(hour + 12.0) % 12u])));
  // the maker's name, too small to read
  let word = vec2f(c.x, c.y - 42.0);
  mark = max(mark, 0.7 * softBox(word, vec2f(-27.0, -3.0), vec2f(27.0, 3.0), 1.0) * smoothstep(0.42, 0.5, textureSampleLevel(nz, s, word * vec2f(0.031, 0.011), 0.0).a));
  dial = mix(dial, vec3f(0.03, 0.026, 0.024), mark * 0.96);
  // seven twenty in the morning, and the seconds going by
  let ha = 3.84 + time * 0.00015;
  let ma = 2.094 + time * 0.00175;
  let f = fract(time);
  let sa = (floor(time) - exp(-f * 17.0) * cos(f * 33.0)) * 0.10472;
  let cs = c - vec2f(6.0, -9.0);
  let thrown = min(hands(cs, ha, ma), hand(cs, sa, 130.0, 1.2, 0.8, 34.0));
  dial *= 1.0 - 0.28 * (1.0 - smoothstep(-2.0, 7.0, thrown));
  let h = hands(c, ha, ma);
  // blued steel: nearly black, with a blue gleam down one side
  let steel = vec3f(0.012, 0.018, 0.045) + vec3f(0.05, 0.09, 0.2) * smoothstep(-0.2, 1.0, sin((c.x + c.y) * 0.045));
  dial = mix(dial, steel, 1.0 - smoothstep(-0.7, 0.7, h));
  let sec = min(hand(c, sa, 130.0, 1.2, 0.7, 34.0), length(c + vec2f(sin(sa), cos(sa)) * 28.0) - 4.6);
  dial = mix(dial, vec3f(0.34, 0.032, 0.018), 1.0 - smoothstep(-0.5, 0.8, sec));
  // the bezel shades the dial on the side the light comes from
  let lip = smoothstep(124.0, 146.0, r) * clamp(dot(radial, vec2f(-0.68, 0.73)), 0.0, 1.0);
  var col = dial * (0.84 - 0.34 * lip);
  if (r < 10.0) {
    let n = normalize(vec3f(c / 11.0, sqrt(max(1.0 - r * r / 121.0, 0.05))));
    col = mix(brass(n, rd, 0.6), col, smoothstep(8.2, 10.0, r));
  }
  return col;
}

// the glass over the dial, domed: it keeps a window and one bright arc
fn clockGlass(col: vec3f, c: vec2f, rd: vec3f) -> vec3f {
  let r = length(c);
  if (r > 147.0) { return col; }
  let n = normalize(vec3f(c / 300.0, 1.0));
  let w = behindWindow(reflect(rd, n));
  var out = col * 0.95 + w.rgb * w.a * 0.085;
  let arc = exp(-sq((length(c - vec2f(40.0, -52.0)) - 158.0) / 5.5)) * smoothstep(0.35, 0.95, dot(c / max(r, 1.0), vec2f(-0.66, 0.75)));
  out += vec3f(0.5, 0.52, 0.55) * arc * 0.5;
  out += vec3f(0.07, 0.075, 0.08) * smoothstep(0.0, 1.0, (c.y - c.x) / 200.0 - 0.18);
  return out;
}

// ---------- the wall ----------

fn moulding(d: f32) -> f32 {
  let bead = sqrt(max(1.0 - sq((d - 9.0) / 9.0), 0.0)) * 9.0;
  let flat = smoothstep(19.0, 30.0, d) * (1.0 - smoothstep(94.0, 108.0, d)) * 13.0;
  let outer = sqrt(max(1.0 - sq((d - 86.0) / 11.0), 0.0)) * 8.0;
  return bead + flat + outer;
}

fn wallColor(ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  // the clock stands off the wall: its face, then the side of its case
  let tf = (CLOCK.z - ro.z) / rd.z;
  if (tf > 0.0) {
    let c = (ro + rd * tf).xy - CLOCK.xy;
    if (length(c) < CLOCK_R) { return clockGlass(clockFront(c, rd, time, nz, s), c, rd); }
    let oc = ro.xy - CLOCK.xy;
    let a = dot(rd.xy, rd.xy);
    let b = dot(oc, rd.xy);
    let disc = b * b - a * (dot(oc, oc) - CLOCK_R * CLOCK_R);
    if (disc > 0.0) {
      let t = (-b - sqrt(disc)) / a;
      let z = ro.z + rd.z * t;
      if (t > 0.0 && z < CLOCK.z && z > SILL_BACK) {
        let n = vec3f(normalize(oc + rd.xy * t), 0.0);
        let grain = textureSampleLevel(nz, s, vec2f(z * 0.012, atan2(n.y, n.x) * 0.7), 0.0).r;
        var col = mix(vec3f(0.17, 0.075, 0.03), vec3f(0.06, 0.027, 0.013), smoothstep(0.4, 0.62, grain));
        col *= 0.3 + 1.2 * max(dot(n, ROOM_KEY), 0.0);
        col += vec3f(0.5, 0.45, 0.35) * pow(max(dot(reflect(rd, n), ROOM_KEY), 0.0), 18.0) * 0.4;
        return col;
      }
    }
  }
  let t = (SILL_BACK - ro.z) / rd.z;
  let p = ro + rd * t;
  let q = p.xy;
  if (q.x > WIN_LO.x && q.x < WIN_HI.x && q.y > WIN_LO.y && q.y < WIN_HI.y) { return windowView(ro, rd, nz, s, time); }

  let h = q.y - SILL_Y;
  // limewash over old plaster: slow blotches, trowel ripples, grit
  let a = textureSampleLevel(nz, s, q * 0.00039, 0.0);
  let b0 = textureSampleLevel(nz, s, q * 0.00155, 0.0);
  let bx = textureSampleLevel(nz, s, (q + vec2f(9.0, 0.0)) * 0.00155, 0.0).r - b0.r;
  let by = textureSampleLevel(nz, s, (q + vec2f(0.0, 9.0)) * 0.00155, 0.0).r - b0.r;
  let grit = textureSampleLevel(nz, s, q * 0.0043, 0.0).a;
  var col = vec3f(0.74, 0.665, 0.545) * (0.965 + 0.07 * a.r) * (0.965 + 0.07 * grit);
  // light slides in from the window side and picks out every ripple
  var light = 0.5 + 0.24 * exp(-max(q.x - WIN_HI.x, 0.0) / 620.0);
  light += clamp((bx * 0.9 - by * 0.7) * 1.1, -0.028, 0.028);
  light *= 1.0 - smoothstep(600.0, 2400.0, h) * 0.34;
  light *= 0.6 + 0.4 * smoothstep(0.0, 85.0, h);
  col *= light * vec3f(1.05, 1.0, 0.94);
  // a hairline crack wandering up from the sill
  let cx = 1345.0 + (textureSampleLevel(nz, s, vec2f(h * 0.0017, 0.77), 0.0).r - 0.5) * 210.0 + h * 0.24;
  col *= 1.0 - (1.0 - smoothstep(0.5, 3.0, abs(q.x - cx))) * 0.34 * (1.0 - smoothstep(90.0, 470.0, h));

  // timber architrave round the opening, painted to match the window
  let side = max(WIN_LO.x - q.x, q.x - WIN_HI.x);
  let over = max(WIN_LO.y - q.y, q.y - WIN_HI.y);
  let out = max(side, over);
  if (out >= 0.0 && out < 108.0 && q.y > WIN_LO.y - 6.0) {
    var dir = vec2f(0.0, sign(q.y - WIN_HI.y));
    if (side > over) { dir = vec2f(sign(q.x - WIN_HI.x), 0.0); }
    let slope = (moulding(out + 2.5) - moulding(out - 2.5)) / 5.0;
    let n = normalize(vec3f(-dir * slope * 1.3, 1.0));
    var c = oldPaint(q * 1.13, nz, s) * (0.34 + 0.62 * max(dot(n, ROOM_KEY), 0.0));
    c *= 1.0 - 0.28 * exp(-sq((out - 20.0) / 2.5));
    c *= 0.66 + 0.34 * smoothstep(0.0, 70.0, h);
    col = mix(c, col, smoothstep(104.0, 108.0, out));
  } else if (out >= 108.0 && out < 140.0) {
    col *= 1.0 - 0.26 * (1.0 - smoothstep(108.0, 134.0, out)) * step(0.0, q.x - WIN_HI.x);
  }
  // the clock's soft shadow
  let cd = length(q - CLOCK.xy - vec2f(58.0, -56.0));
  col *= 1.0 - 0.44 * (1.0 - smoothstep(150.0, 232.0, cd));
  col *= 1.0 - 0.2 * (1.0 - smoothstep(180.0, 220.0, length(q - CLOCK.xy)));
  // and the nail it hangs from
  col *= 1.0 - 0.6 * (1.0 - smoothstep(5.0, 8.0, length(q - CLOCK.xy - vec2f(0.0, 206.0))));
  return col;
}

// ---------- the curtain ----------

fn curtainSway(h: f32, time: f32) -> f32 {
  let free = 1.0 - smoothstep(0.0, 1400.0, h) * 0.65;
  return (sin(h * 0.0023 + time * 0.8) * 26.0 + sin(time * 0.47 + 1.7) * 14.0) * free;
}
fn curtainZ(x: f32, y: f32, time: f32) -> f32 {
  let h = y - SILL_Y;
  let u = x - curtainSway(h, time) - 110.0 * smoothstep(60.0, 620.0, h) * (1.0 - smoothstep(620.0, 1500.0, h)) * smoothstep(-1200.0, -800.0, x);
  let phase = u * 0.052 + sin(u * 0.0127 + h * 0.0011) * 2.4 + sin(h * 0.0049) * 0.35;
  let deep = 27.0 + 13.0 * sin(u * 0.0067 + 2.0);
  return -538.0 + sin(phase) * deep + sin(phase * 2.2 + 1.3) * 4.5;
}
// where its free edge hangs: caught back a little half way up
fn curtainEdge(y: f32, time: f32) -> f32 {
  let h = y - SILL_Y;
  return -775.0 - 165.0 * smoothstep(40.0, 520.0, h) * (1.0 - smoothstep(520.0, 1300.0, h)) + sin(h * 0.0061) * 16.0 + curtainSway(h, time) * 1.3;
}
fn curtainHit(ro: vec3f, rd: vec3f, time: f32) -> f32 {
  let t0 = (-490.0 - ro.z) / rd.z;
  let t1 = (-590.0 - ro.z) / rd.z;
  if (t0 <= 0.0 || min(ro.x + rd.x * t0, ro.x + rd.x * t1) > -640.0) { return -1.0; }
  var prev = t0;
  for (var i = 1; i <= 16; i++) {
    let t = mix(t0, t1, f32(i) / 16.0);
    let p = ro + rd * t;
    if (p.z < curtainZ(p.x, p.y, time) && p.x < curtainEdge(p.y, time)) {
      var lo = prev;
      var hi = t;
      for (var k = 0; k < 4; k++) {
        let mid = (lo + hi) * 0.5;
        let m = ro + rd * mid;
        if (m.z < curtainZ(m.x, m.y, time)) { hi = mid; } else { lo = mid; }
      }
      if (ro.y + rd.y * hi < SILL_Y + 2.0) { return -1.0; }
      return hi;
    }
    prev = t;
  }
  return -1.0;
}
fn curtainColor(p: vec3f, time: f32, nz: texture_2d<f32>, s: sampler) -> vec4f {
  let e = 3.0;
  let dx = (curtainZ(p.x + e, p.y, time) - curtainZ(p.x - e, p.y, time)) / (2.0 * e);
  let dy = (curtainZ(p.x, p.y + e, time) - curtainZ(p.x, p.y - e, time)) / (2.0 * e);
  let n = normalize(vec3f(-dx, -dy, 1.0));
  let h = p.y - SILL_Y;
  let u = p.x - curtainSway(h, time);
  // coarse linen: uneven threads both ways
  let warp = textureSampleLevel(nz, s, vec2f(u * 0.011, h * 0.0007), 0.0).a;
  let weft = textureSampleLevel(nz, s, vec2f(u * 0.0008, h * 0.012), 0.0).a;
  let weave = (warp + weft - 1.0) * 0.5;
  // daylight through the cloth: most where we look straight through one layer, with the window bars faint in it
  let behind = vec2f(p.x, p.y);
  let lit = softBox(behind, WIN_LO - 40.0, WIN_HI, 150.0);
  let bars = smoothstep(-46.0, 52.0, sashWood(behind + vec2f(14.0, 0.0)));
  let straight = pow(abs(n.z), 2.6);
  var col = vec3f(0.84, 0.77, 0.63) * (0.13 + 0.42 * max(dot(n, ROOM_KEY), 0.0));
  col += vec3f(1.2, 0.96, 0.64) * lit * (0.34 + 0.66 * bars) * (0.1 + 0.66 * straight) * roomSun(time);
  col *= 1.0 + weave * 0.5;
  let inside = curtainEdge(p.y, time) - p.x;
  // the turned hem along the edge and the foot, two thicknesses of cloth
  let hem = max(1.0 - smoothstep(20.0, 24.0, inside), 1.0 - smoothstep(44.0, 50.0, h));
  col *= 1.0 - 0.2 * hem;
  col *= 1.0 - 0.18 * max(exp(-sq((inside - 22.0) / 1.8)), exp(-sq((h - 47.0) / 2.0)));
  return vec4f(col, smoothstep(0.0, 5.0, inside + weave * 7.0));
}

// ---------- the sill ----------

// short thin scratches, one to a cell, all leaning the same way
fn scratches(p: vec2f, ang: f32, seed: f32) -> f32 {
  let q = vec2f(p.x * cos(ang) + p.y * sin(ang), p.y * cos(ang) - p.x * sin(ang));
  let size = vec2f(230.0, 52.0);
  let cell = floor(q / size + seed);
  let h = hash21(cell);
  if (h < 0.7) { return 0.0; }
  let l = q - (cell - seed + 0.5) * size;
  let len = 28.0 + 78.0 * hash21(cell + 3.0);
  let y = l.y - (hash21(cell + 5.0) - 0.5) * 24.0 - l.x * (hash21(cell + 9.0) - 0.5) * 0.08;
  return (1.0 - smoothstep(0.5, 1.8, abs(y))) * (1.0 - smoothstep(len * 0.5, len, abs(l.x))) * (h - 0.7) / 0.3;
}

fn sillTop(p: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32, fine: f32) -> vec3f {
  if (fine < 0.25) {
    // glimpsed in a reflection: the colour and the patch of sun are all that shows
    let g = textureSampleLevel(nz, s, vec2f(p.x * 0.0004, p.z * 0.006), 1.0).r;
    return mix(vec3f(0.36, 0.215, 0.1), vec3f(0.16, 0.088, 0.04), smoothstep(0.38, 0.62, g))
         * (vec3f(0.52, 0.56, 0.64) + vec3f(2.0, 1.6, 1.1) * windowLight(p, 40.0) * roomSun(time));
  }
  // three old boards
  let wide = 372.0;
  let v = p.z - SILL_BACK + 130.0;
  let board = floor(v / wide);
  let across = v - board * wide;
  let off = hash21(vec2f(board, 3.0));
  let slow = textureSampleLevel(nz, s, vec2f(p.x * 0.00021 + off, across * 0.0009 + off), 0.0);
  // a knot in each, with the grain parting round it
  let kx = -1250.0 + hash21(vec2f(board, 11.0)) * 2500.0;
  let kz = 90.0 + hash21(vec2f(board, 17.0)) * 190.0;
  let kd = vec2f((p.x - kx) * 0.4, across - kz);
  let kr = length(kd);
  var g = across + clamp(kd.y / 14.0, -1.0, 1.0) * 30.0 * exp(-sq(kr / 56.0));
  g += (slow.r - 0.5) * 170.0 + (textureSampleLevel(nz, s, vec2f(p.x * 0.0009 + off * 3.0, across * 0.0035), 0.0).r - 0.5) * 24.0;
  // growth rings: pale spring wood closing on a hard dark line, never evenly spaced
  let rings = g / 24.0 + textureSampleLevel(nz, s, vec2f(g * 0.0017 + off, off), 0.0).r * 7.0;
  let f = fract(rings);
  let late = smoothstep(0.42, 0.86, f) * (1.0 - smoothstep(0.88, 1.0, f));
  var wood = mix(vec3f(0.33, 0.19, 0.085), vec3f(0.125, 0.065, 0.028), late * (0.45 + 0.55 * smoothstep(0.3, 0.7, slow.a)));
  wood *= 0.84 + 0.3 * hash21(vec2f(board, 5.0));
  // broad figure, fine fibre, open pores
  wood *= 0.8 + 0.42 * textureSampleLevel(nz, s, vec2f(p.x * 0.00033 + off, g * 0.0046), 0.0).r;
  wood *= 0.86 + 0.28 * textureSampleLevel(nz, s, vec2f(p.x * 0.0008, g * 0.0135), 0.0).a;
  let pores = textureSampleLevel(nz, s, vec2f(p.x * 0.0021, g * 0.0125), 0.0).b;
  wood *= 1.0 - (1.0 - smoothstep(0.08, 0.24, pores)) * 0.3 * (0.35 + late);
  let knot = 1.0 - smoothstep(10.0, 19.0, kr + (slow.a - 0.5) * 9.0);
  wood = mix(wood, vec3f(0.05, 0.025, 0.011), knot);
  wood *= 1.0 - exp(-sq((kr - 25.0) / 4.5)) * 0.4;
  // the sun has bleached it grey near the window, and sleeves have rubbed the front pale
  let tone = textureSampleLevel(nz, s, p.xz * 0.00058 + vec2f(0.31, 0.77), 0.0);
  let bleach = smoothstep(0.42, 0.7, tone.r + (tone.a - 0.5) * 0.3) * smoothstep(330.0, -380.0, p.z);
  wood = mix(wood, vec3f(dot(wood, vec3f(0.33))) * vec3f(1.62, 1.45, 1.17) + vec3f(0.02), bleach * 0.62);
  let rubbed = smoothstep(380.0, 640.0, p.z + (tone.g - 0.5) * 260.0);
  wood = mix(wood, wood * 1.55 + vec3f(0.045, 0.03, 0.014), rubbed * 0.55);
  let grime = textureSampleLevel(nz, s, p.xz * 0.00097 + vec2f(0.57, 0.21), 0.0).r;
  wood *= 0.76 + 0.48 * grime;
  // splits at the ends of the grain, rings where a cup was set down, scratches
  let split = abs(across - 190.0 - (textureSampleLevel(nz, s, vec2f(p.x * 0.004, off), 0.0).r - 0.5) * 34.0);
  wood *= 1.0 - (1.0 - smoothstep(0.8, 3.2, split)) * 0.7 * smoothstep(0.56, 0.68, textureSampleLevel(nz, s, vec2f(p.x * 0.00061 + off * 7.0, 0.5), 0.0).r);
  let cup = abs(length(p.xz - vec2f(-905.0, 335.0)) - 112.0);
  wood *= 1.0 - (1.0 - smoothstep(2.0, 10.0, cup)) * 0.24 * smoothstep(0.34, 0.58, tone.g);
  let cup2 = abs(length(p.xz - vec2f(-862.0, 372.0)) - 112.0);
  wood *= 1.0 - (1.0 - smoothstep(1.5, 7.0, cup2)) * 0.14 * smoothstep(0.42, 0.6, tone.a);
  let marks = max(scratches(p.xz, 0.17, 0.0), max(scratches(p.xz, -0.42, 0.37), scratches(p.xz, 1.05, 0.71) * 0.7));
  wood = mix(wood, wood * 1.9 + vec3f(0.055, 0.045, 0.03), marks * 0.7);
  // gaps between the boards, with the edge beside each catching light
  let gap = min(across, wide - across) + (textureSampleLevel(nz, s, vec2f(p.x * 0.0033, off), 0.0).r - 0.5) * 3.0;
  wood *= mix(0.14, 1.0, smoothstep(1.2, 5.0, gap));
  wood *= 1.0 + 0.4 * exp(-sq((across - 9.0) / 3.2));
  // square nail heads with the rust crept out round them
  let nx = (floor((p.x + off * 900.0) / 860.0) + 0.5) * 860.0 - off * 900.0;
  let nail = vec2f(p.x - nx, across - 46.0);
  wood *= mix(vec3f(1.0), vec3f(0.62, 0.48, 0.38), exp(-dot(nail, nail) / 260.0));
  wood = mix(wood, vec3f(0.06, 0.042, 0.03), 1.0 - smoothstep(5.5, 7.5, max(abs(nail.x), abs(nail.y))));

  var sun = windowLight(p, 17.0) * roomSun(time);
  // the bottle's shadow: glass lets most of the light by, but gathers it into bright lines
  var shade = 0.0;
  var t = 30.0;
  for (var i = 0; i < 12; i++) {
    let d = bottleSDF(p + ROOM_SUN * t);
    shade = max(shade, clamp(1.0 - d / (12.0 + t * 0.1), 0.0, 1.0));
    t += max(d * 0.7, 28.0);
  }
  let web = textureSampleLevel(nz, s, vec2f(p.x * 0.0017 + sin(p.z * 0.02) * 0.012, p.z * 0.0052), 0.0).g;
  let fz = (p.z - 122.0 - sin(p.x * 0.0061) * 20.0) / 40.0;
  let along = smoothstep(-740.0, -560.0, p.x) * (1.0 - smoothstep(380.0, 540.0, p.x));
  let caustic = along * (exp(-fz * fz) * (0.5 + 1.9 * pow(web, 5.0)) + exp(-sq((p.z - 58.0 - sin(p.x * 0.011) * 9.0) / 7.0)) * 0.6);
  // where it rests
  let rest = exp(-sq(p.z / 140.0)) * smoothstep(-800.0, -690.0, p.x) * (1.0 - smoothstep(470.0, 600.0, p.x));
  let neck = exp(-sq(p.z / 190.0)) * smoothstep(470.0, 600.0, p.x) * (1.0 - smoothstep(900.0, 1010.0, p.x));
  let tight = exp(-sq(p.z / 52.0)) * smoothstep(-745.0, -690.0, p.x) * (1.0 - smoothstep(470.0, 540.0, p.x));
  let open = (1.0 - rest * 0.58 - neck * 0.24) * (1.0 - tight * 0.55)
           * (1.0 - 0.4 * (1.0 - smoothstep(0.0, 60.0, p.z - SILL_BACK)))
           * (1.0 - 0.35 * (1.0 - smoothstep(-950.0, -680.0, p.x)) * (1.0 - smoothstep(-560.0, -300.0, p.z)));
  let amb = vec3f(0.5, 0.54, 0.62) * (0.82 + 0.34 * smoothstep(300.0, -560.0, p.z)) * open;
  var col = wood * (amb + vec3f(2.75, 2.2, 1.52) * sun * ROOM_SUN.y * (1.0 - shade * 0.6));
  col += vec3f(2.2, 1.95, 1.35) * caustic * sun * (wood + vec3f(0.05));
  col += vec3f(0.01, 0.1, 0.085) * caustic * 0.45;

  // old varnish: the window shows in it, and the bottle stands mirrored in it
  let nrm = normalize(vec3f((tone.a - 0.5) * 0.012, 1.0, (late - 0.5) * 0.012 + (slow.a - 0.5) * 0.02));
  let rf = reflect(rd, nrm);
  let fres = 0.03 + 0.62 * pow(1.0 - clamp(-rd.y, 0.0, 1.0), 5.0);
  var env = vec3f(0.26, 0.22, 0.17);
  if (rf.z < -0.02) {
    let q = p + rf * ((SASH_Z - p.z) / rf.z);
    let see = softBox(q.xy, WIN_LO + 62.0, WIN_HI - 62.0, 36.0) * smoothstep(-22.0, 22.0, sashWood(q.xy));
    env = mix(env, vec3f(1.45, 1.62, 1.8), see);
  }
  var polish = (1.0 - bleach * 0.75) * (1.0 - rubbed * 0.45) * (0.55 + 0.9 * grime) * (1.0 - marks) * smoothstep(1.0, 6.0, gap);
  if (fine > 0.5 && rd.z < 0.0) {
    var tr = 3.0;
    for (var i = 0; i < 18; i++) {
      let hp = p + rf * tr;
      let d = bottleSDF(hp);
      if (d < 1.2) {
        var seen = mix(vec3f(0.12, 0.34, 0.33), vec3f(0.62, 0.8, 0.8), smoothstep(-210.0, 120.0, hp.y));
        if (hp.x > 865.0) { seen = vec3f(0.4, 0.26, 0.14); }
        // clear glass: most of what it mirrors still comes through, and the edge of the image is soft
        let e = 1.6;
        let n = normalize(vec3f(bottleSDF(hp + vec3f(e, 0.0, 0.0)) - d, bottleSDF(hp + vec3f(0.0, e, 0.0)) - d, bottleSDF(hp + vec3f(0.0, 0.0, e)) - d));
        let facing = abs(dot(n, rf));
        env = mix(env, seen, (0.75 - 0.5 * facing) * smoothstep(0.0, 0.4, facing) * exp(-tr / 420.0));
        break;
      }
      tr += max(d, 4.0);
      if (tr > 700.0) { break; }
    }
  }
  col += env * fres * polish;
  // the rounded front edge
  col *= 1.0 + smoothstep(SILL_FRONT - 28.0, SILL_FRONT - 6.0, p.z) * 0.55;
  return col;
}

// what hangs below the front of the sill: the board's edge, then the wall under it, set back, with the two
// painted brackets that carry the board. Mostly out of frame, except on an upright phone.
fn underSill(p: vec3f, ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32) -> vec3f {
  let d = SILL_Y - p.y;
  if (d < 130.0) {
    let g = textureSampleLevel(nz, s, vec2f(p.x * 0.00031, p.y * 0.0085 + sin(p.x * 0.002) * 0.07), 0.0).r;
    var col = mix(vec3f(0.3, 0.17, 0.075), vec3f(0.1, 0.05, 0.022), smoothstep(0.42, 0.62, g));
    col *= 0.85 + 0.3 * textureSampleLevel(nz, s, p.xy * vec2f(0.0013, 0.011), 0.0).a;
    col *= 0.95 - 0.6 * smoothstep(0.0, 130.0, d);
    col += vec3f(0.35, 0.24, 0.12) * exp(-sq((d - 5.0) / 4.0)) * (0.5 + textureSampleLevel(nz, s, vec2f(p.x * 0.004, 0.2), 0.0).r);
    return col;
  }
  let q = (ro + rd * ((430.0 - ro.z) / rd.z)).xy;
  let h = max(SILL_Y - 130.0 - q.y, 0.0);
  let a = textureSampleLevel(nz, s, q * 0.00039 + vec2f(0.31, 0.57), 0.0);
  let b0 = textureSampleLevel(nz, s, q * 0.00155, 0.0).r;
  let bx = textureSampleLevel(nz, s, (q + vec2f(9.0, 0.0)) * 0.00155, 0.0).r - b0;
  let by = textureSampleLevel(nz, s, (q + vec2f(0.0, 9.0)) * 0.00155, 0.0).r - b0;
  let grit = textureSampleLevel(nz, s, q * 0.0043, 0.0).a;
  let plaster = vec3f(0.74, 0.665, 0.545) * (0.94 + 0.12 * a.r) * (0.955 + 0.09 * grit);
  var light = 0.44 + clamp((bx * 0.9 - by * 0.7) * 0.9, -0.024, 0.024);
  light *= 1.0 - 0.34 * smoothstep(500.0, 1900.0, h);
  // the board keeps the light off whatever is right under it
  let shade = 0.34 + 0.66 * smoothstep(0.0, 250.0, h);
  var col = plaster * light * shade * vec3f(1.04, 1.0, 0.95);
  // sun from a window across the room, lying aslant with the shadow of its bars
  let w = vec2f(q.x + (q.y + 900.0) * 0.5, q.y);
  let patchOf = softBox(w, vec2f(-330.0, -1520.0), vec2f(620.0, -660.0), 55.0)
              * smoothstep(14.0, 55.0, abs(w.x - 145.0)) * smoothstep(14.0, 55.0, abs(w.y + 1060.0));
  col += plaster * vec3f(0.44, 0.33, 0.19) * patchOf * roomSun(time);
  // a hairline crack
  let cx = -560.0 + (textureSampleLevel(nz, s, vec2f(q.y * 0.0019, 0.23), 0.0).r - 0.5) * 240.0 - h * 0.17;
  col *= 1.0 - (1.0 - smoothstep(0.6, 3.4, abs(q.x - cx))) * 0.26 * (1.0 - smoothstep(180.0, 760.0, h));
  for (var i = 0; i < 2; i++) {
    let at = select(-860.0, 960.0, i == 1);
    // a scrolled bracket seen from the front: broad under the board, narrowing to a rounded foot
    let half = mix(52.0, 27.0, smoothstep(10.0, 250.0, h)) + 7.0 * exp(-sq((h - 245.0) / 24.0));
    let x = q.x - at;
    let body = max(abs(x) - half, h - 290.0 + sq(x / half) * 26.0);
    let thrown = max(abs(x - 34.0 - h * 0.16) - half, h - 335.0);
    col *= 1.0 - 0.34 * (1.0 - smoothstep(-12.0, 30.0, thrown)) * smoothstep(-2.0, 6.0, body);
    if (body < 1.5) {
      let round = clamp(x / half, -1.0, 1.0);
      var paint = oldPaint(q * 1.4, nz, s) * (0.5 - 0.2 * round) * (0.55 + 0.45 * smoothstep(0.0, 130.0, h));
      paint *= 1.0 - 0.3 * exp(-sq((abs(x) - half * 0.52) / 3.0));
      paint *= 1.0 - 0.24 * exp(-sq((h - 222.0) / 4.0));
      col = mix(paint, col, smoothstep(-1.5, 1.5, body));
    }
  }
  return col;
}

/** What a ray from 'ro' sees of the room. 'fine' = 1 for the eye's own rays, 0.5 through glass, 0 in reflections. */
fn roomColor(ro: vec3f, rd: vec3f, nz: texture_2d<f32>, s: sampler, time: f32, fine: f32) -> vec3f {
  var col = vec3f(0.0);
  var far = 1e9;
  if (rd.y < -0.0004) {
    let t = (SILL_Y - ro.y) / rd.y;
    let p = ro + rd * t;
    if (t > 0.0 && p.z > SILL_BACK && p.z < SILL_FRONT && abs(p.x) < 5200.0) {
      far = t;
      col = sillTop(p, rd, nz, s, time, fine);
    }
  }
  if (far > 1e8) {
    var done = false;
    if (rd.z < -0.0004) {
      let tf = (SILL_FRONT - ro.z) / rd.z;
      if (tf > 0.0 && ro.y + rd.y * tf < SILL_Y) {
        col = underSill(ro + rd * tf, ro, rd, nz, s, time);
        far = tf;
        done = true;
      } else if ((SILL_BACK - ro.z) / rd.z > 0.0) {
        col = wallColor(ro, rd, nz, s, time);
        far = (SILL_BACK - ro.z) / rd.z;
        done = true;
      }
    }
    if (!done) { col = roomBehind(rd); }
  }
  if (rd.z < -0.05 && fine > 0.25) {
    let t = curtainHit(ro, rd, time);
    if (t > 0.0 && t < far + 40.0) {
      let c = curtainColor(ro + rd * t, time, nz, s);
      col = mix(col, c.rgb, c.a);
    }
  }
  return col;
}

// dust: the air glows faintly where the sun comes through, and single motes turn in it
fn dust(ro: vec3f, rd: vec3f, maxT: f32, time: f32) -> vec3f {
  var sum = vec3f(0.0);
  if (rd.z < -0.05) {
    let t0 = max((560.0 - ro.z) / rd.z, 0.0);
    let t1 = min((SILL_BACK + 20.0 - ro.z) / rd.z, maxT);
    if (t1 > t0) {
      let j = fract(52.9829189 * fract(dot(rd.xy * 4000.0, vec2f(0.06711056, 0.00583715))));
      var lit = 0.0;
      for (var i = 0; i < 9; i++) {
        let p = ro + rd * mix(t0, t1, (f32(i) + j) / 9.0);
        if (p.y > SILL_Y) {
          let thick = 0.72 + 0.28 * sin(p.x * 0.011 + p.y * 0.007 + time * 0.31) * sin(p.y * 0.013 - p.z * 0.006 - time * 0.23);
          lit += windowLight(p, 70.0) * thick;
        }
      }
      sum += vec3f(1.0, 0.82, 0.55) * lit / 9.0 * 0.075 * roomSun(time);
    }
  }
  var planes = array<f32, 7>(1450.0, 1050.0, 720.0, 430.0, 190.0, -230.0, -430.0);
  var motes = 0.0;
  for (var i = 0; i < 7; i++) {
    let t = (planes[i] - ro.z) / rd.z;
    if (t <= 0.0 || t > maxT) { continue; }
    let p = ro + rd * t;
    let drift = vec2f(time * (7.0 + f32(i) * 1.8) + sin(time * 0.5 + f32(i)) * 14.0, time * (3.4 - f32(i) * 1.15));
    let grid = 96.0;
    let q = (p.xy + drift) / grid;
    let cell = floor(q);
    let r = hash21(cell + f32(i) * 13.1);
    if (r < 0.62) { continue; }
    let c = cell + 0.2 + 0.6 * vec2f(hash21(cell + 4.2), hash21(cell + 9.7))
          + 0.12 * vec2f(sin(time * 0.9 + r * 40.0), cos(time * 0.7 + r * 63.0));
    let d = length(q - c) * grid;
    // nearer than the bottle they swell into soft discs
    let soft = max(planes[i] - 250.0, 0.0) * 0.0062;
    let size = 1.1 + 2.6 * sq(hash21(cell + 2.2)) + soft;
    let beam = windowLight(p, 110.0) * smoothstep(SILL_Y, SILL_Y + 60.0, p.y);
    let turn = 0.5 + 0.5 * sin(time * 2.1 + r * 90.0) * sin(time * 1.1 + r * 31.0);
    motes += (1.0 - smoothstep(size * 0.45, size, d)) * (0.12 + 0.88 * beam) * turn * (r - 0.62) * 3.6 / (1.0 + soft * 0.55);
  }
  return sum + vec3f(1.55, 1.3, 0.9) * motes * roomSun(time);
}
`, [bottleLib]);
