/** Continuous-move time warp: the same route, traversed with a short
 * acceleration out of rest and a short deceleration into rest. The mapping is
 * the identity at both ends, so total distance, waypoints and arrival time do
 * not change; only how the route is distributed over that time does.
 * A continuous move is presented as one track per cell, so the ramps are
 * selected per track: the first gets the start ramp, the last the end ramp and
 * the middle ones cruise. */
export const TRAVEL_EASE_SECONDS = 0.12;
/** A short move spends at most this share of its duration on one ramp. */
export const TRAVEL_EASE_MAX_SHARE = 0.2;
/** Elapsed time at which the actor has travelled exactly the linear distance
 * for `elapsed`. Monotonic on [0, duration] with fixed endpoints. */
export function easedTravel(
  elapsed: number,
  duration: number,
  rampIn = true,
  rampOut = true,
): number {
  if (!(duration > 0) || !Number.isFinite(duration)) {
    return 0;
  }
  if (!Number.isFinite(elapsed) || elapsed <= 0) {
    return 0;
  }
  if (elapsed >= duration) {
    return duration;
  }
  const rampSeconds = Math.min(TRAVEL_EASE_SECONDS, duration * TRAVEL_EASE_MAX_SHARE);
  if (!(rampSeconds > 0) || (!rampIn && !rampOut)) {
    return elapsed;
  }
  const ramp = rampSeconds / duration,
    progress = elapsed / duration;
  let covered: number;
  if (rampIn && progress < ramp) {
    covered = (progress * progress) / (2 * ramp);
  } else if (rampOut && progress > 1 - ramp) {
    // Keep the integral exact: the out-ramp adds the mirror of the in-ramp.
    const base = rampIn ? 1 - 1.5 * ramp : 1 - ramp,
      start = 1 - ramp;
    covered = base + (progress - (progress * progress) / 2 - (start - (start * start) / 2)) / ramp;
  } else {
    covered = (rampIn ? ramp / 2 : 0) + progress - (rampIn ? ramp : 0);
  }
  // The ramps each average half speed, so the cruise is raised to keep the
  // integral over the whole track equal to its duration.
  const end = 1 - (rampIn ? ramp / 2 : 0) - (rampOut ? ramp / 2 : 0);
  return Math.min(duration, (duration * covered) / end);
}
