// The film's clock, in seconds. Everything animated is a function of it.
//
// The long golden run over the sea and the pull-back out of the bottle are written on their own clock
// (`seaClock`: 25.2 at the breakwater, 40 where the pull-back starts), so either part of the take can be retimed
// without rewriting the other.

export const SEA_SHIFT = 34.8;
/** The camera stops skimming and starts to leave, straight out of the wave. */
export const PULL_START = 72.4;
/** Seconds of film for each second of the pull-back's own clock. */
const STRETCH = 1.2;
export const PULL_END = PULL_START + 7.4 * STRETCH;
/** From here the bottle reads as arrived, and the camera is only breathing in toward it. */
export const SETTLE = PULL_END - 1.6;
export const FILM_LENGTH = 83;
// the sea's own clock runs ahead for this long, to reach 40 exactly as the pull-back starts
const RAMP = 1.0;

export function seaClock(t) {
  if (t >= PULL_START) return 40 + (t - PULL_START) / STRETCH;
  const from = PULL_START - RAMP;
  if (t <= from) return t - SEA_SHIFT;
  const u = (t - from) / RAMP, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * (from - SEA_SHIFT) + (u3 - 2 * u2 + u) * RAMP
    + (-2 * u3 + 3 * u2) * 40 + (u3 - u2) * (RAMP / STRETCH);
}
