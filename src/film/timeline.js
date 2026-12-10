// What the bottle and the camera's shutter are doing at film time t.
import { smoothstep, smoother, clamp, track } from '../core/math.js';
import { seaClock, PULL_START } from './script.js';

/** Motion blur length in 60 fps frames: long and smeared on the fast low runs, short where we want to look. */
export function shutterAt(t) {
  if (t >= PULL_START) return track([[40, 1.35], [42, 0.9], [45.5, 0.4]], seaClock(t));
  return track([[0, 1.35], [9, 1.2], [11, 0.8], [15, 0.8], [18, 1.35], [22, 1.15], [28, 1.0], [32, 0.8], [38, 1.0], [42, 1.2], [45, 1.0], [50, 0.9], [55, 1.0], [57, 0.75], [61, 1.1], [64, 1.35]], t);
}

export function revealAt(t) {
  return revealFrom(seaClock(t));
}

/** The bottle and the room at point `r` of the pull-back (40 where it starts, about 46 when it has settled). */
export function revealFrom(r) {
  const x = clamp((r - 40.25) / 3.7);
  return {
    active: r > 40.3,
    // size of the bottle around the sea: huge (invisible) down to its real size
    clip: r <= 40.3 ? 60 : Math.exp(Math.log(16) * (1 - smoother(x))),
    appear: smoothstep(40.7, 42.3, r),
    skyAlpha: 1 - smoothstep(42.1, 45.6, r) * 0.8,
  };
}
