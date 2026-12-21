import { required } from './required';
import type { Object3D } from 'three';
import { Quaternion, Vector3 } from 'three';

/** The pivot only runs for turns worth animating; smaller facing changes keep
 * the ordinary smoothed yaw. */
export const PIVOT_MIN_TURN_RADIANS = Math.PI / 18;
/** Below this remaining angle the plan is complete and the fit releases. */
export const PIVOT_END_RADIANS = 0.01;
/** One pivot covers at most a quarter turn; 180 degrees becomes two. */
export const PIVOT_MAX_SEGMENT_RADIANS = Math.PI / 2;
export const PIVOT_MAX_PELVIS_SHIFT_METRES = 0.025;
export const PIVOT_MAX_PELVIS_DROP_METRES = 0.03;
export const PIVOT_MAX_FOOT_LIFT_METRES = 0.05;
export const PIVOT_SUPPORT_TOLERANCE_METRES = 0.003;
export const PIVOT_FLOOR_TOLERANCE_METRES = 0.001;
// Within one pivot: lift, carry the turn, plant, then let the old support catch up.
export const PIVOT_LIFT_RISE = 0.2;
export const PIVOT_LIFT_FALL = 0.7;
export const PIVOT_PLANT_END = 0.9;
export const PIVOT_PIN_END = 0.92;
export const PIVOT_SHIFT_RAMP = 0.3;
export const PIVOT_SHIFT_TAPER = 0.85;
type Leg = { upper: Object3D; joint: Object3D; end: Object3D };
type Side = 'left' | 'right';
type Scratch = {
  start: Vector3;
  middle: Vector3;
  end: Vector3;
  direction: Vector3;
  bend: Vector3;
  before: Vector3;
  after: Vector3;
  rotation: Quaternion;
  world: Quaternion;
  parent: Quaternion;
};
const scratchOf = (): Scratch => ({
  start: new Vector3(),
  middle: new Vector3(),
  end: new Vector3(),
  direction: new Vector3(),
  bend: new Vector3(),
  before: new Vector3(),
  after: new Vector3(),
  rotation: new Quaternion(),
  world: new Quaternion(),
  parent: new Quaternion(),
});
const smoothstep = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
/** Lift is a raised hold: up quickly, carried through the turn, lowered before
 * the old support is released. */
export function pivotLiftEnvelope(u: number): number {
  if (u <= 0 || u >= PIVOT_PLANT_END) {
    return 0;
  }
  if (u < PIVOT_LIFT_RISE) {
    return smoothstep(u / PIVOT_LIFT_RISE);
  }
  if (u < PIVOT_LIFT_FALL) {
    return 1;
  }
  return 1 - smoothstep((u - PIVOT_LIFT_FALL) / (PIVOT_PLANT_END - PIVOT_LIFT_FALL));
}
/** The support pin holds until the swing foot is planted, then releases. */
export function pivotPinWeight(u: number): number {
  return 1 - smoothstep((u - PIVOT_PIN_END) / (1 - PIVOT_PIN_END));
}
export function pivotShiftEnvelope(u: number): number {
  return (
    smoothstep(u / PIVOT_SHIFT_RAMP) *
    (1 - smoothstep((u - PIVOT_SHIFT_TAPER) / (1 - PIVOT_SHIFT_TAPER)))
  );
}
function rotateToward(bone: Object3D, before: Vector3, after: Vector3, scratch: Scratch): void {
  bone.getWorldQuaternion(scratch.world);
  scratch.rotation
    .setFromUnitVectors(before.normalize(), after.normalize())
    .multiply(scratch.world);
  required(bone.parent).getWorldQuaternion(scratch.parent);
  bone.quaternion.copy(scratch.parent.invert().multiply(scratch.rotation));
  bone.updateWorldMatrix(false, true);
}
/** Allocation-free two-bone leg solve with a fixed end orientation. */
function solveLeg(
  leg: Leg,
  target: Vector3,
  pole: Vector3,
  endRotation: Quaternion,
  scratch: Scratch,
): boolean {
  const start = leg.upper.getWorldPosition(scratch.start),
    middle = leg.joint.getWorldPosition(scratch.middle),
    end = leg.end.getWorldPosition(scratch.end),
    a = start.distanceTo(middle),
    b = middle.distanceTo(end),
    direction = scratch.direction.subVectors(target, start),
    distance = direction.length();
  if (
    !Number.isFinite(distance) ||
    distance >= a + b - 1e-6 ||
    distance <= Math.abs(a - b) + 1e-6
  ) {
    return false;
  }
  direction.normalize();
  pole.sub(start);
  pole.addScaledVector(direction, -pole.dot(direction));
  if (pole.lengthSq() < 1e-10) {
    return false;
  }
  const along = (a * a - b * b + distance * distance) / (2 * distance),
    rise = Math.sqrt(Math.max(0, a * a - along * along)),
    bend = scratch.bend
      .copy(start)
      .addScaledVector(direction, along)
      .addScaledVector(pole.normalize(), rise);
  rotateToward(
    leg.upper,
    scratch.before.subVectors(middle, start),
    scratch.after.subVectors(bend, start),
    scratch,
  );
  leg.joint.getWorldPosition(scratch.middle);
  leg.end.getWorldPosition(scratch.end);
  rotateToward(
    leg.joint,
    scratch.before.subVectors(scratch.end, scratch.middle),
    scratch.after.subVectors(target, scratch.middle),
    scratch,
  );
  required(leg.end.parent).getWorldQuaternion(scratch.parent);
  leg.end.quaternion.copy(scratch.parent.invert().multiply(endRotation));
  leg.end.updateWorldMatrix(false, true);
  return true;
}
/** Post-mixer procedural pivot for a stationary actor. The root yaw keeps its
 * existing smoothing; this fit pins the support foot against that rotation,
 * shifts the pelvis toward it, lifts and plants the other foot, and splits
 * large turns into one pivot per quarter turn. All modified bones are restored
 * before the next mixer update. */
export class NativeTurnPivotFit {
  private hips: Object3D;
  private legs: Record<Side, Leg>;
  private ready = true;
  private native = new Map<Object3D, Quaternion>();
  private nativeHips = new Vector3();
  private adjusted = false;
  private active = false;
  private initialRemaining = 0;
  private direction = 1;
  private segments = 1;
  private segment = -1;
  private support: Side = 'left';
  private pinPosition = new Vector3();
  private pinRotation = new Quaternion();
  private target = new Vector3();
  private targetRotation = new Quaternion();
  private pole = new Vector3();
  private scratch = scratchOf();
  pelvisShift = 0;
  pelvisDrop = 0;
  swingLift = 0;
  supportError = 0;
  pinWeight = 0;
  constructor(model: Object3D, bones: Record<string, string>) {
    const hips = model.getObjectByName(required(bones['hips'])),
      leg = (side: Side): Leg | undefined => {
        const end = model.getObjectByName(
            required(bones[`foot${side === 'left' ? 'Left' : 'Right'}`]),
          ),
          joint = end?.parent,
          upper = joint?.parent;
        return end && joint && upper ? { upper, joint, end } : undefined;
      },
      left = leg('left'),
      right = leg('right');
    if (!hips || !left || !right) {
      this.ready = false;
      this.hips = model;
      this.legs = {
        left: { upper: model, joint: model, end: model },
        right: { upper: model, joint: model, end: model },
      };
      return;
    }
    this.hips = hips;
    this.legs = { left, right };
    for (const side of ['left', 'right'] as const) {
      const { upper, joint, end } = this.legs[side];
      for (const node of [upper, joint, end]) {
        this.native.set(node, new Quaternion());
      }
    }
  }
  get pivoting(): boolean {
    return this.active;
  }
  get pivotCount(): number {
    return this.active ? this.segments : 0;
  }
  get supportFoot(): Side | undefined {
    return this.active ? this.support : undefined;
  }
  begin(remaining: number): void {
    this.end();
    if (!this.ready || !(Math.abs(remaining) >= PIVOT_MIN_TURN_RADIANS)) {
      return;
    }
    this.active = true;
    this.initialRemaining = remaining;
    this.direction = Math.sign(remaining);
    this.segments = Math.max(1, Math.ceil(Math.abs(remaining) / PIVOT_MAX_SEGMENT_RADIANS));
    this.segment = -1;
  }
  apply(remaining: number): void {
    if (!this.active) {
      return;
    }
    if (
      Math.abs(remaining) > Math.abs(this.initialRemaining) + 1e-6 ||
      Math.sign(remaining) !== this.direction
    ) {
      this.begin(remaining);
      if (!this.active) {
        return;
      }
    }
    this.restore();
    const progress = Math.max(
        0,
        Math.min(1, 1 - Math.abs(remaining) / Math.abs(this.initialRemaining)),
      ),
      exact = progress * this.segments,
      segment = Math.min(this.segments - 1, Math.floor(exact)),
      u = Math.max(0, Math.min(1, exact - segment));
    if (segment !== this.segment) {
      this.segment = segment;
      this.support = this.direction > 0 === (segment % 2 === 0) ? 'left' : 'right';
      const end = this.legs[this.support].end;
      this.pinPosition.copy(end.getWorldPosition(this.scratch.start));
      this.pinRotation.copy(end.getWorldQuaternion(this.scratch.rotation));
    }
    for (const [node, value] of this.native) {
      value.copy(node.quaternion);
    }
    this.nativeHips.copy(this.hips.position);
    this.adjusted = true;
    const supportLeg = this.legs[this.support],
      swingSide: Side = this.support === 'left' ? 'right' : 'left',
      swingLeg = this.legs[swingSide],
      swingStartY = swingLeg.end.getWorldPosition(this.scratch.end).y,
      pin = (this.pinWeight = pivotPinWeight(u)),
      shift = pivotShiftEnvelope(u) * pin;
    const hipsWorld = this.hips.getWorldPosition(this.scratch.start),
      toward = this.scratch.direction.copy(this.pinPosition).sub(hipsWorld);
    toward.y = 0;
    if (toward.lengthSq() > 1e-10) {
      toward.normalize();
    }
    this.pelvisShift = PIVOT_MAX_PELVIS_SHIFT_METRES * shift;
    this.pelvisDrop = PIVOT_MAX_PELVIS_DROP_METRES * shift;
    this.hips.position.copy(
      required(this.hips.parent).worldToLocal(
        this.scratch.middle
          .copy(hipsWorld)
          .addScaledVector(toward, this.pelvisShift)
          .setY(hipsWorld.y - this.pelvisDrop),
      ),
    );
    this.hips.updateWorldMatrix(false, true);
    const supportNatural = supportLeg.end.getWorldPosition(this.scratch.end),
      supportNaturalRotation = supportLeg.end.getWorldQuaternion(this.scratch.rotation);
    this.target.copy(this.pinPosition).lerp(supportNatural, 1 - pin);
    this.targetRotation.copy(this.pinRotation).slerp(supportNaturalRotation, 1 - pin);
    this.pole.copy(supportLeg.joint.getWorldPosition(this.scratch.middle));
    solveLeg(supportLeg, this.target, this.pole, this.targetRotation, this.scratch);
    this.supportError = supportLeg.end.getWorldPosition(this.scratch.after).distanceTo(this.target);
    this.swingLift = PIVOT_MAX_FOOT_LIFT_METRES * pivotLiftEnvelope(u);
    this.target.copy(swingLeg.end.getWorldPosition(this.scratch.end));
    // Never let the pelvis drop carry the swing sole through the floor: its
    // height is held from the pre-shift pose, plus the arc.
    this.target.y = swingStartY + this.swingLift;
    this.targetRotation.copy(swingLeg.end.getWorldQuaternion(this.scratch.rotation));
    this.pole.copy(swingLeg.joint.getWorldPosition(this.scratch.middle));
    solveLeg(swingLeg, this.target, this.pole, this.targetRotation, this.scratch);
  }
  restore(): void {
    if (!this.adjusted) {
      return;
    }
    for (const [node, value] of this.native) {
      node.quaternion.copy(value);
    }
    this.hips.position.copy(this.nativeHips);
    this.adjusted = false;
  }
  end(): void {
    this.restore();
    this.active = false;
    this.segment = -1;
    this.pelvisShift = 0;
    this.pelvisDrop = 0;
    this.swingLift = 0;
    this.supportError = 0;
    this.pinWeight = 0;
  }
  dispose(): void {
    this.end();
  }
}
