// The set pieces carved into the island: a waterfall off the south face, a sea cave through the cliff, and the
// fallen cavern it leads to. Plain numbers, shared by the terrain workers, the shaders and the camera's world.
import { smoothstep } from '../core/math.js';

export const FALLS = { x: 149, lipY: 59, width: 6 };

export const CAVE = {
  // centre line from the sea to the lagoon, as (x, z)
  path: [[108, 52], [103, 32], [97, 12], [90, -5], [81, -17], [66, -30]],
  half: 9.5,
  height: 14,
};

export const LAGOON = { x: 48, z: -40, r: 33, lean: 8, beach: { x: 55, z: -66, rx: 20, ry: 3.3, rz: 12 } };

/** Toward the sun while we are below ground (azimuth 235°, elevation 56°). */
export const SUN_BELOW = [-0.458, 0.829, 0.321];

/** Holes in the cave roof, bored along the sun so it comes straight down them. */
export const SKYLIGHTS = [
  { x: 91.5, y: 11, z: 11, r: 4.4 },
  { x: 79.5, y: 11, z: -6, r: 3.5 },
];

/** How far under the rock a point is: 1 deep in the cave, 0 outside. */
export function caveness(p) {
  return smoothstep(40, 18, p.z) * smoothstep(-34, -16, p.z) * smoothstep(20, 11, p.y) * smoothstep(20, 9, caveLine(p.x, p.z)[0]);
}

/** Horizontal distance to the cave's centre line, and how far along it (0 at the sea). */
export function caveLine(x, z) {
  let best = 1e9, along = 0;
  const p = CAVE.path;
  for (let i = 0; i < p.length - 1; i++) {
    const ex = p[i + 1][0] - p[i][0], ez = p[i + 1][1] - p[i][1];
    const t = Math.max(0, Math.min(1, ((x - p[i][0]) * ex + (z - p[i][1]) * ez) / (ex * ex + ez * ez)));
    const d = Math.hypot(x - p[i][0] - ex * t, z - p[i][1] - ez * t);
    if (d < best) {
      best = d;
      along = i + t;
    }
  }
  return [best, along];
}
