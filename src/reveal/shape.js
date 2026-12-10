// The bottle, in world units (the sea inside it is measured in metres). It lies on its side along X,
// thick base to the west, neck and cork to the east. Both the world (to clip itself) and the glass use this.
import { wgslFn } from 'three/tsl';

export const BOTTLE = {
  axisY: 100,
  radius: 322,
  baseX: -755,
  neckEnd: 922,
  neckRadius: 94,
  center: [80, 100, 0],
  /** Where the glass rests: the top of the sill. */
  floorY: 100 - 322 - 4,
};

export const bottleLib = wgslFn(/* wgsl */`
fn bottleAnchor() -> f32 { return 0.0; }

fn sdBox2r(q: vec2f, b: vec2f, rad: f32) -> f32 {
  let d = abs(q) - b + rad;
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - rad;
}
fn sminB(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// outer surface of the glass
fn bottleSDF(p: vec3f) -> f32 {
  let a = p.x;
  let r = length(vec2f(p.y - 100.0, p.z));
  let body = sdBox2r(vec2f(a + 130.0, r), vec2f(625.0, 322.0), 105.0);
  let neck = sdBox2r(vec2f(a - 640.0, r), vec2f(262.0, 88.0), 14.0);
  var d = sminB(body, neck, 170.0);
  let lip = sdBox2r(vec2f(a - 902.0, r), vec2f(20.0, 103.0), 15.0);
  d = sminB(d, lip, 10.0);
  return d;
}
// true when a point of the sea falls outside the bottle, scaled up by k about its centre
fn bottleOutside(p: vec3f, k: f32) -> bool {
  if (k > 40.0) { return false; }
  let c = vec3f(-110.0, 100.0, 0.0);
  let q = c + (p - c) / k;
  return bottleSDF(q) > -13.0;
}
`);
