import { actorPhaseFraction } from './actor-motion-variation';
/** Presentation continuity between gait clips. Nothing here changes gameplay
 * timing, markers or the actor's authoritative cell. */
export const DEFAULT_CROSS_FADE_SECONDS = 0.12;
export const REST_TO_GAIT_CROSS_FADE_SECONDS = 0.2;
export const GAIT_TO_REST_CROSS_FADE_SECONDS = 0.22;
export const GAIT_CHANGE_CROSS_FADE_SECONDS = 0.16;
export const ATTACK_ENTER_CROSS_FADE_SECONDS = 0.08;
export const ATTACK_EXIT_CROSS_FADE_SECONDS = 0.22;
export type GaitState = { gesture?: string | undefined };
const gaitGestures = new Set([
  'walk',
  'run',
  'crawl',
  'strafeLeft',
  'strafeRight',
  'artilleryMove',
]);
// The strike/shot gestures. Aiming and bracing are ready stances, not attacks.
const attackGestures = new Set([
  'artilleryFire',
  'bayonet',
  'bolas',
  'butt',
  'fire',
  'punch',
  'slash',
  'thrust',
  'throw',
  'throwKnife',
]);
const UNIT_PHASE = 1;
function positiveModulo(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}
export function isGait(state: GaitState | undefined): boolean {
  return state?.gesture !== undefined && gaitGestures.has(state.gesture);
}
export function isAttack(state: GaitState | undefined): boolean {
  return state?.gesture !== undefined && attackGestures.has(state.gesture);
}
const resting = (state: GaitState | undefined) => state?.gesture === 'idle';
/** Attack entries are snappy so the strike reads at once; leaving an attack
 * settles slowly. Rest and gait boundaries keep their weight-settling blends. */
export function actorCrossFadeSeconds(previous: GaitState | undefined, next: GaitState): number {
  const wasAttack = isAttack(previous),
    nowAttack = isAttack(next);
  if (nowAttack && !wasAttack) {
    return ATTACK_ENTER_CROSS_FADE_SECONDS;
  }
  if (wasAttack && !nowAttack) {
    return ATTACK_EXIT_CROSS_FADE_SECONDS;
  }
  const wasGait = isGait(previous),
    nowGait = isGait(next);
  if (wasGait && nowGait) {
    return GAIT_CHANGE_CROSS_FADE_SECONDS;
  }
  if (!wasGait && nowGait) {
    return resting(previous) ? REST_TO_GAIT_CROSS_FADE_SECONDS : DEFAULT_CROSS_FADE_SECONDS;
  }
  if (wasGait && !nowGait) {
    return resting(next) ? GAIT_TO_REST_CROSS_FADE_SECONDS : DEFAULT_CROSS_FADE_SECONDS;
  }
  return DEFAULT_CROSS_FADE_SECONDS;
}
/** Normalized position inside a looping clip, in [0, 1). */
export function phaseFraction(time: number, duration: number): number {
  if (!(duration > 0) || !Number.isFinite(time)) {
    return 0;
  }
  return positiveModulo(time / duration, UNIT_PHASE);
}
/** A per-actor offset that resumes an interrupted gait where it stopped and
 * keeps walk/run changes phase-continuous. Seeded from stable actor identity. */
export class GaitPhase {
  private offset = 0;
  private seeded = false;
  seed(key: string): void {
    if (!this.seeded) {
      this.offset = actorPhaseFraction(key);
      this.seeded = true;
    }
  }
  get value(): number {
    return this.offset;
  }
  offsetSeconds(duration: number): number {
    return duration > 0 && Number.isFinite(duration) ? this.offset * duration : 0;
  }
  /** Rebase the offset so the next distance clock continues `previousPhase`.
   * Returns false when the next clip has no usable clock yet. */
  continueFrom(previousPhase: number, rawSeconds: number, nextDuration: number): boolean {
    if (
      !(nextDuration > 0) ||
      !Number.isFinite(nextDuration) ||
      !Number.isFinite(rawSeconds) ||
      !Number.isFinite(previousPhase)
    ) {
      return false;
    }
    this.offset = positiveModulo(
      previousPhase - positiveModulo(rawSeconds / nextDuration, UNIT_PHASE),
      UNIT_PHASE,
    );
    return true;
  }
}
