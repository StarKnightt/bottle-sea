// The film's clock, in seconds. Everything animated is a function of it.
//
// The long golden run over the sea and the pull-back out of the bottle are written on their own clock
// (`seaClock`: 25.2 at the breakwater, 40 where the pull-back starts), so the earlier part of the take can grow
// without retiming them.

export const SEA_SHIFT = 34.8;
/** The camera stops flying and starts to leave. */
export const PULL_START = 40 + SEA_SHIFT;
/** The pull-back runs this much slower than it was first written. */
const STRETCH = 1.35;
export const PULL_END = PULL_START + 7.4 * STRETCH;
export const FILM_LENGTH = 89;

export function seaClock(t) {
  return t < PULL_START ? t - SEA_SHIFT : 40 + (t - PULL_START) / STRETCH;
}
