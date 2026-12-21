import { required } from './required';
import { Bone } from 'three';
import type { Object3D } from 'three';
import { Quaternion, Vector3 } from 'three';

/** Small tolerance for the support-hand IK; the authored grip is exact but
 * the two-bone solve is limited by reach and float error. */
export const BRIDGE_GRIP_POSITION_TOLERANCE_METRES = 0.005;
type Arm = { upper: Object3D; elbow: Object3D; hand: Object3D };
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
/** Allocation-free two-bone solve; all vectors are owned scratch. */
function solveArm(
  arm: Arm,
  target: Vector3,
  pole: Vector3,
  handRotation: Quaternion,
  scratch: Scratch,
): boolean {
  const start = arm.upper.getWorldPosition(scratch.start),
    middle = arm.elbow.getWorldPosition(scratch.middle),
    end = arm.hand.getWorldPosition(scratch.end),
    a = start.distanceTo(middle),
    b = middle.distanceTo(end),
    direction = scratch.direction.subVectors(target, start),
    distance = direction.length();
  if (
    !Number.isFinite(distance) ||
    distance >= a + b - 1e-7 ||
    distance <= Math.abs(a - b) + 1e-7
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
    arm.upper,
    scratch.before.subVectors(middle, start),
    scratch.after.subVectors(bend, start),
    scratch,
  );
  arm.elbow.getWorldPosition(scratch.middle);
  arm.hand.getWorldPosition(scratch.end);
  rotateToward(
    arm.elbow,
    scratch.before.subVectors(scratch.end, scratch.middle),
    scratch.after.subVectors(target, scratch.middle),
    scratch,
  );
  required(arm.hand.parent).getWorldQuaternion(scratch.parent);
  arm.hand.quaternion.copy(scratch.parent.invert().multiply(handRotation));
  arm.hand.updateWorldMatrix(false, true);
  return true;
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
type HandRole = 'handLeft' | 'handRight';
/** Post-mixer fit for an active motion bridge. It keeps the support hand on
 * the grip the primary hand carries, then restores every touched bone before
 * the next mixer update, like the other contact fits. */
export class NativeBridgeGripFit {
  private model: Object3D;
  private bones: Record<string, string>;
  private primary: Object3D | undefined;
  private support: Arm | undefined;
  private native = new Map<Object3D, Quaternion>();
  private gripPosition = new Vector3();
  private gripRotation = new Quaternion();
  private target = new Vector3();
  private targetRotation = new Quaternion();
  private pole = new Vector3();
  private scratch = scratchOf();
  private adjusted = false;
  constructor(model: Object3D, bones: Record<string, string>) {
    this.model = model;
    this.bones = bones;
  }
  get active(): boolean {
    return this.support !== undefined;
  }
  /** Capture the primary-relative grip from the current pose and arm the fit. */
  begin(primaryRole: HandRole, supportRole: HandRole): void {
    this.end();
    const primary = this.model.getObjectByName(required(this.bones[primaryRole])),
      hand = this.model.getObjectByName(required(this.bones[supportRole])),
      elbow = hand?.parent,
      upper = elbow?.parent;
    if (
      !(primary instanceof Bone) ||
      !(hand instanceof Bone) ||
      !(elbow instanceof Bone) ||
      !(upper instanceof Bone)
    ) {
      return;
    }
    this.primary = primary;
    this.support = { upper, elbow, hand };
    for (const node of [upper, elbow, hand]) {
      if (!this.native.has(node)) {
        this.native.set(node, new Quaternion());
      }
    }
    primary.updateWorldMatrix(true, false);
    this.gripPosition.copy(primary.worldToLocal(hand.getWorldPosition(this.scratch.end)));
    this.gripRotation.copy(
      primary
        .getWorldQuaternion(this.scratch.world)
        .invert()
        .multiply(hand.getWorldQuaternion(this.scratch.rotation)),
    );
  }
  apply(): void {
    const support = this.support,
      primary = this.primary;
    if (!support || !primary) {
      return;
    }
    this.restore();
    for (const [node, value] of this.native) {
      value.copy(node.quaternion);
    }
    primary.updateWorldMatrix(true, false);
    this.target.copy(this.gripPosition).applyMatrix4(primary.matrixWorld);
    this.targetRotation
      .copy(primary.getWorldQuaternion(this.scratch.world))
      .multiply(this.gripRotation);
    this.pole.copy(support.elbow.getWorldPosition(this.scratch.middle));
    this.adjusted = true;
    solveArm(support, this.target, this.pole, this.targetRotation, this.scratch);
  }
  restore(): void {
    if (!this.adjusted) {
      return;
    }
    for (const [node, value] of this.native) {
      node.quaternion.copy(value);
    }
    this.adjusted = false;
  }
  end(): void {
    this.restore();
    this.primary = undefined;
    this.support = undefined;
  }
  dispose(): void {
    this.end();
  }
}
