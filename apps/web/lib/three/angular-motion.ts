/** Facing changes as a damped, rate-limited turn instead of a one-frame snap.
 * Yaw is presentation only; the actor's cell and gameplay facing stay exact. */
export const YAW_RESPONSE_SECONDS = 0.08;
export const YAW_MAX_RADIANS_PER_SECOND = Math.PI * 3;
/** Reversals are not turns: a walking body cannot rotate 144 degrees in place
 * without a dedicated turn clip, so a larger change keeps the old snap. */
export const YAW_SNAP_RADIANS = Math.PI * 0.8;
/** Shortest signed rotation from one yaw to another, in (-pi, pi]. */
export function shortestAngleDelta(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}
export class SmoothedYaw {
  private shown = Number.NaN;
  get initialized(): boolean {
    return Number.isFinite(this.shown);
  }
  get value(): number {
    return this.shown;
  }
  reset(target: number): void {
    this.shown = target;
  }
  /** Advance one frame toward the target. Deterministic for a given delta.
   * `snap` keeps the old one-frame behavior for large turns; a pivot turn
   * passes false so the turn takes its smoothed duration. */
  approach(target: number, deltaSeconds: number, snap = true): number {
    if (!Number.isFinite(this.shown)) {
      this.shown = target;
      return this.shown;
    }
    const difference = shortestAngleDelta(this.shown, target);
    if (snap && Math.abs(difference) >= YAW_SNAP_RADIANS) {
      this.shown = target;
      return this.shown;
    }
    if (!(deltaSeconds > 0) || !Number.isFinite(deltaSeconds)) {
      return this.shown;
    }
    const response = 1 - Math.exp(-deltaSeconds / YAW_RESPONSE_SECONDS),
      limit = YAW_MAX_RADIANS_PER_SECOND * deltaSeconds,
      step = Math.max(-limit, Math.min(limit, difference * response));
    this.shown += step;
    return this.shown;
  }
}
