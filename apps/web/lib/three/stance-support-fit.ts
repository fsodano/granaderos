import { required } from './required';
import { Bone } from 'three';
import type { BufferAttribute, InterleavedBufferAttribute } from 'three';
import type { Object3D } from 'three';
import { Quaternion, Vector3 } from 'three';
import { isMesh } from './scene-node-types';
import type { ClipSpec } from './actor-assets';

/** Prone support: elbows stay near the ground while the hands keep their
 * exact grip, so the rifle rests on the arms instead of floating. */
export const PRONE_ELBOW_HEIGHT_METRES = 0.055;
export const PRONE_ELBOW_DROP_METRES = 0.22;
/** The elbow may never be solved below this clearance. */
export const PRONE_ELBOW_FLOOR_METRES = 0.012;
/** The propped prone shooter lifts the gaze to the horizon instead of the
 * floor. The authored head pitch is reduced by at most this much. */
export const PRONE_HEAD_UP_RADIANS = 0.22;
/** Prone body line: the pelvis settles toward the ground, the legs extend and
 * spread slightly, and the knee pole stays high so nothing enters the floor. */
export const PRONE_HIP_HEIGHT_METRES = 0.14;
export const PRONE_HIP_DROP_METRES = 0.09;
export const PRONE_LEG_EXTEND_METRES = 0.22;
export const PRONE_LEG_SPREAD_METRES = 0.03;
export const PRONE_KNEE_POLE_UP_METRES = 0.06;
export const PRONE_LEG_REACH_SHARE = 0.98;
/** The held weapon never sinks below this clearance. */
export const WEAPON_FLOOR_METRES = 0.01;
/** Crouch: the support hand sits this far off the weapon surface, so the
 * palm wraps the fore-end instead of intersecting it. */
export const CROUCH_SUPPORT_OFFSET_METRES = 0.01;
/** Bounded clavicle swing that lets the support arm reach the fore-end. */
export const CROUCH_SHOULDER_CONNECT_RADIANS = 0.22;
/** Kneel (stationary crouch): bounded pelvis drop and forward shift, with
 * both feet pinned and the rear knee driven toward the floor. */
export const KNEEL_PELVIS_DROP_METRES = 0.34;
export const KNEEL_PELVIS_FORWARD_METRES = 0.05;
export const KNEEL_REAR_KNEE_CLEARANCE_METRES = 0.035;
/** Rear-knee target sits just below floor level so the mesh surface contacts. */
export const KNEEL_REAR_KNEE_CONTACT_METRES = -0.015;
/** The rear thigh may swing out of the sagittal plane so the knee can land
 * beside the hip line, bounded. */
export const KNEEL_REAR_ABDUCTION_RADIANS = (12 * Math.PI) / 180;
/** The torso straightens out of the clip's hunch so the hat sits over the
 * hips, bounded. */
export const KNEEL_TORSO_UP_RADIANS = 0.65;
export const KNEEL_TORSO_SPINE_SHARE = 0.8;
/** A kneeling rifle is carried low while idle and level while aimed. */
export const KNEEL_LONG_GUN_IDLE_ELEVATION_RADIANS = (-15 * Math.PI) / 180;
export const KNEEL_LONG_GUN_AIM_ELEVATION_RADIANS = 0;
/** Largest pelvis correction per guard pass. */
export const KNEEL_GUARD_STEP_METRES = 0.04;
/** Largest pelvis motion the fit may apply in one frame. */
export const KNEEL_MAX_HIPS_STEP_METRES = 0.006;
export const KNEEL_REAR_POLE_DROP_METRES = 0.6;
/** Forward pole offset that keeps the lead shin close to vertical. */
export const KNEEL_FRONT_POLE_FORWARD_METRES = 0.75;
export const KNEEL_KNEE_POLE_OUTWARD_METRES = 0.08;
/** Rear foot target in the kneel: the shin lies along the ground behind the
 * knee, so the ankle sits behind and just above it. */
export const KNEEL_REAR_ANKLE_LIFT_METRES = 0.075;
export const KNEEL_REAR_ANKLE_MAX_SHIFT_METRES = 0.45;
export const KNEEL_REAR_FOOT_TOE_DOWN_RADIANS = 0.45;
/** The rear knee sits this far behind the hip before the pelvis is solved. */
export const KNEEL_REAR_KNEE_BACK_METRES = 0.02;
/** Front foot step into the kneel: the front shin can only stand vertical with
 * the foot ahead of the body. Bounded, sole kept on the floor. */
export const KNEEL_FRONT_STEP_MAX_METRES = 0.65;
/** Applied step: the measured optimum of the shin-vertical target. */
export const KNEEL_FRONT_STEP_METRES = 0.3;
/** Toe-down roll that flattens the front boot, bounded so the sole never sinks. */
export const KNEEL_FRONT_FLAT_RADIANS = 0.22;
/** The rolled boot's lowest point settles back onto the floor by this much. */
export const KNEEL_FRONT_SOLE_SETTLE_METRES = 0.005;
/** Blend time for entering or leaving the kneel; the rear foot travels with it. */
export const KNEEL_BLEND_SECONDS = 1.0;
/** Standing-to-kneel bridge stays live slightly longer than the fit blend so
 * the legs settle without inheriting the crouch clip's quick squat. */
export const KNEEL_ENTRY_BRIDGE_SECONDS = 1.2;
/** Leaving the kneel is faster than entering it. */
export const KNEEL_RELEASE_SECONDS = 0.12;
/** The same total forward lean is re-split between spine and chest by at
 * most this much, flattening a single-joint hunch. */
export const CROUCH_SPINE_TRANSFER_MAX_RADIANS = 0.1;
/** Crouch gaze: the authored downward head pitch is reduced by at most this
 * much, never above the horizon. */
export const CROUCH_HEAD_UP_RADIANS = 0.14;
const proneGestures = new Set(['idle', 'aim', 'fire', 'crawl']);
const crouchGestures = new Set(['idle', 'aim', 'fire', 'walk']);
type Arm = { upper: Object3D; elbow: Object3D; hand: Object3D };
type Scratch = {
  start: Vector3;
  middle: Vector3;
  end: Vector3;
  direction: Vector3;
  pole: Vector3;
  bend: Vector3;
  before: Vector3;
  after: Vector3;
  axis: Vector3;
  rotation: Quaternion;
  world: Quaternion;
  parent: Quaternion;
  target: Vector3;
  hand: Quaternion;
};
const scratchOf = (): Scratch => ({
  start: new Vector3(),
  middle: new Vector3(),
  end: new Vector3(),
  direction: new Vector3(),
  pole: new Vector3(),
  bend: new Vector3(),
  before: new Vector3(),
  after: new Vector3(),
  axis: new Vector3(),
  rotation: new Quaternion(),
  world: new Quaternion(),
  parent: new Quaternion(),
  target: new Vector3(),
  hand: new Quaternion(),
});
function rotateToward(bone: Object3D, before: Vector3, after: Vector3, scratch: Scratch): void {
  bone.getWorldQuaternion(scratch.world);
  scratch.rotation
    .setFromUnitVectors(before.normalize(), after.normalize())
    .multiply(scratch.world);
  required(bone.parent).getWorldQuaternion(scratch.parent);
  bone.quaternion.copy(scratch.parent.invert().multiply(scratch.rotation));
  bone.updateWorldMatrix(false, true);
}
/** Allocation-free two-bone solve that moves the elbow toward the pole while
 * keeping the hand at its target position and orientation. */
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
/** Post-mixer stance support for the prone firing poses: both elbows are
 * pulled toward the floor with the grip held exactly, and the head lifts its
 * authored downward gaze. Every touched bone is restored before the next
 * mixer update, like the other contact fits, and nothing runs outside the
 * prone gestures. */
export class NativeStanceSupport {
  private model: Object3D;
  private bones: Record<string, string>;
  private native = new Map<Object3D, Quaternion>();
  private savedThisFrame = new Set<Object3D>();
  private nativePositions = new Map<Object3D, Vector3>();
  private scratch = scratchOf();
  private longGunHandRotation = new Quaternion();
  private longGunTargetAxis = new Vector3();
  private grip = new Vector3();
  private weaponLow = new Vector3();
  private gripSocket: Object3D | undefined;
  private rearPin = new Vector3();
  private rearPinRotation = new Quaternion();
  private frontPin = new Vector3();
  private frontPinRotation = new Quaternion();
  private kneelIntensity = 0;
  private abductionAxis = new Vector3();
  private legSideAxis = new Vector3();
  private nativeRear = new Vector3();
  private nativeRearRotation = new Quaternion();
  /** Metres the pinned front foot was out of reach on the last solve. */
  frontShortfall = 0;
  /** Accumulated kneel pelvis drop: the per-frame cap ramps toward the
   * solved drop instead of resetting with the pose. */
  private appliedDrop = 0;
  /** Rear-foot placement used by the kneel (audited candidates). */
  rearLift = KNEEL_REAR_ANKLE_LIFT_METRES;
  rearToeDown = KNEEL_REAR_FOOT_TOE_DOWN_RADIANS;
  private pronePins = [new Vector3(), new Vector3()];
  private adjusted = false;
  constructor(model: Object3D, bones: Record<string, string>) {
    this.model = model;
    this.bones = bones;
  }
  private bone(role: string): Object3D | undefined {
    const node = this.model.getObjectByName(required(this.bones[role]));
    return node instanceof Bone ? node : undefined;
  }
  private save(node: Object3D): void {
    // The first save each frame is the native pose; a later correction must
    // not overwrite it with an already-modified value.
    if (this.savedThisFrame.has(node)) {
      return;
    }
    this.savedThisFrame.add(node);
    let value = this.native.get(node);
    if (!value) {
      this.native.set(node, (value = new Quaternion()));
    }
    value.copy(node.quaternion);
    let position = this.nativePositions.get(node);
    if (!position) {
      this.nativePositions.set(node, (position = new Vector3()));
    }
    position.copy(node.position);
  }
  apply(spec: ClipSpec | undefined, weapon?: Object3D, delta = 0): void {
    const gesture = spec?.gesture ?? '';
    const stationary = spec?.posture === 'crouched' && ['idle', 'aim', 'fire'].includes(gesture);
    // The drop is monotonic and capped per frame, so it can complete inside
    // the bridge window instead of popping at its release.
    {
      const target = stationary ? 1 : 0;
      const step =
        delta > 0
          ? delta / (target > this.kneelIntensity ? KNEEL_BLEND_SECONDS : KNEEL_RELEASE_SECONDS)
          : 0;
      this.kneelIntensity =
        this.kneelIntensity < target
          ? Math.min(target, this.kneelIntensity + step)
          : Math.max(target, this.kneelIntensity - step);
    }
    if (spec?.posture === 'prone' && proneGestures.has(gesture)) {
      // The ankles keep their authored place while the pelvis settles.
      const leftFoot = this.bone('footLeft'),
        rightFoot = this.bone('footRight'),
        leftPin = this.pronePins[0],
        rightPin = this.pronePins[1];
      if (leftFoot && rightFoot && leftPin && rightPin) {
        leftPin.copy(leftFoot.getWorldPosition(this.scratch.start));
        rightPin.copy(rightFoot.getWorldPosition(this.scratch.start));
        this.hipDrop();
        this.legExtend('footLeft', 1, leftPin);
        this.legExtend('footRight', -1, rightPin);
      }
      this.armSupport('handRight');
      this.armSupport('handLeft');
      this.headUp(PRONE_HEAD_UP_RADIANS);
    } else if (spec?.posture === 'crouched' && crouchGestures.has(gesture)) {
      this.redistributeSpine();
      // The kneel solves only while it has weight: a zero-weight solve still
      // changes the knee plane, and a bridge would replay that change.
      if (this.kneelIntensity > 1e-4) {
        this.kneel();
        this.torsoUp();
        if (
          weapon &&
          spec?.name.endsWith('.long-gun') &&
          (gesture === 'idle' || gesture === 'aim')
        ) {
          this.setLongGunElevation(
            weapon,
            gesture === 'aim'
              ? KNEEL_LONG_GUN_AIM_ELEVATION_RADIANS
              : KNEEL_LONG_GUN_IDLE_ELEVATION_RADIANS,
          );
        }
      }
      this.headUp(CROUCH_HEAD_UP_RADIANS * this.kneelIntensity);
      this.supportHand(weapon);
    } else if (this.kneelIntensity > 1e-3) {
      // Finish the fade-out while the next clip plays.
      this.kneel();
    }
  }
  /** Lower the pelvis toward the ground while the upper body stays propped.
   * The drop never pushes the lower elbow under its floor clearance. */
  private hipDrop(): void {
    const hips = this.bone('hips');
    if (!hips) {
      return;
    }
    const scratch = this.scratch;
    hips.getWorldPosition(scratch.start);
    const elbows = ['handRight', 'handLeft']
      .map((role) => this.bone(role)?.parent)
      .filter((node): node is Object3D => node !== undefined)
      .map((elbow) => elbow.getWorldPosition(scratch.middle).y);
    const elbowRoom = elbows.length
      ? Math.min(...elbows) - PRONE_ELBOW_FLOOR_METRES
      : PRONE_HIP_DROP_METRES;
    const weaponRoom = this.gripSocket
      ? scratch.before.copy(this.weaponLow).applyMatrix4(this.gripSocket.matrixWorld).y -
        WEAPON_FLOOR_METRES
      : PRONE_HIP_DROP_METRES;
    const drop = Math.min(
      PRONE_HIP_DROP_METRES,
      Math.max(0, scratch.start.y - PRONE_HIP_HEIGHT_METRES),
      Math.max(0, elbowRoom),
      Math.max(0, weaponRoom),
    );
    if (drop <= 1e-4) {
      return;
    }
    this.save(hips);
    this.adjusted = true;
    required(hips.parent).getWorldQuaternion(scratch.parent);
    scratch.direction.set(0, -drop, 0).applyQuaternion(scratch.parent.invert());
    hips.position.add(scratch.direction);
    hips.updateWorldMatrix(false, true);
  }
  /** Extend and slightly spread a prone leg while its ankle keeps its
   * authored position. */
  private legExtend(role: 'footLeft' | 'footRight', side: number, pin: Vector3): void {
    const foot = this.bone(role),
      knee = foot?.parent,
      thigh = knee?.parent;
    if (!foot || !knee || !thigh) {
      return;
    }
    const scratch = this.scratch,
      ankleY = pin.y;
    thigh.getWorldPosition(scratch.start);
    scratch.direction.subVectors(pin, scratch.start);
    scratch.direction.y = 0;
    if (scratch.direction.lengthSq() < 1e-8) {
      scratch.direction.set(0, 0, -1);
    }
    scratch.direction.normalize();
    scratch.target.copy(pin).addScaledVector(scratch.direction, PRONE_LEG_EXTEND_METRES);
    scratch.target.x += side * PRONE_LEG_SPREAD_METRES;
    scratch.target.y = ankleY;
    knee.getWorldPosition(scratch.pole);
    const reach =
      (scratch.start.distanceTo(scratch.pole) +
        scratch.pole.distanceTo(foot.getWorldPosition(scratch.end))) *
      PRONE_LEG_REACH_SHARE;
    // Clamp only the horizontal travel: the ankle keeps its authored height so
    // the boot stays on the ground.
    scratch.direction.subVectors(scratch.target, scratch.start);
    const vertical = scratch.target.y - scratch.start.y;
    const horizontal = Math.hypot(scratch.direction.x, scratch.direction.z);
    const maximumHorizontal = Math.sqrt(Math.max(0, reach * reach - vertical * vertical));
    if (horizontal > maximumHorizontal && horizontal > 1e-9) {
      const scale = maximumHorizontal / horizontal;
      scratch.target.x = scratch.start.x + scratch.direction.x * scale;
      scratch.target.z = scratch.start.z + scratch.direction.z * scale;
      scratch.target.y = ankleY;
    }
    knee.getWorldPosition(scratch.pole);
    scratch.pole.y += PRONE_KNEE_POLE_UP_METRES;
    scratch.pole.x += side * 0.05;
    foot.getWorldQuaternion(scratch.hand);
    for (const node of [thigh, knee, foot]) {
      this.save(node);
    }
    this.adjusted = true;
    solveArm(
      { upper: thigh, elbow: knee, hand: foot },
      scratch.target,
      scratch.pole,
      scratch.hand,
      scratch,
    );
  }
  /** Keep the grip exact and pull the elbow toward a plane just above the floor. */
  private armSupport(role: 'handLeft' | 'handRight'): void {
    const hand = this.bone(role),
      elbow = hand?.parent,
      upper = elbow?.parent;
    if (!hand || !elbow || !upper) {
      return;
    }
    const scratch = this.scratch;
    elbow.getWorldPosition(scratch.middle);
    if (scratch.middle.y <= PRONE_ELBOW_HEIGHT_METRES) {
      return;
    }
    hand.getWorldPosition(scratch.target);
    hand.getWorldQuaternion(scratch.hand);
    scratch.pole.set(scratch.middle.x, PRONE_ELBOW_HEIGHT_METRES, scratch.middle.z);
    scratch.pole.sub(scratch.middle).clampLength(0, PRONE_ELBOW_DROP_METRES).add(scratch.middle);
    for (const node of [upper, elbow, hand]) {
      this.save(node);
    }
    this.adjusted = true;
    const solved = solveArm(
      { upper, elbow, hand },
      scratch.target,
      scratch.pole,
      scratch.hand,
      scratch,
    );
    // Never leave the elbow under the floor: undo this arm's solve when the
    // circle's lowest point was below the clearance.
    if (solved && elbow.getWorldPosition(scratch.middle).y < PRONE_ELBOW_FLOOR_METRES) {
      for (const node of [upper, elbow, hand]) {
        const value = this.native.get(node);
        if (value) {
          node.quaternion.copy(value);
        }
      }
      upper.updateWorldMatrix(false, true);
    }
  }
  /** Reduce the authored downward head pitch, never past the horizon. */
  private headUp(limit: number): void {
    const head = this.bone('head');
    if (!head) {
      return;
    }
    const scratch = this.scratch;
    head.getWorldQuaternion(scratch.world);
    const forward = scratch.after.set(0, 0, 1).applyQuaternion(scratch.world),
      pitch = Math.asin(Math.max(-1, Math.min(1, -forward.y))),
      lift = Math.min(limit, Math.max(0, pitch));
    if (lift <= 1e-6) {
      return;
    }
    this.save(head);
    this.adjusted = true;
    required(head.parent).getWorldQuaternion(scratch.parent);
    head.quaternion.copy(
      scratch.parent
        .invert()
        .multiply(
          scratch.rotation
            .setFromAxisAngle(scratch.axis.set(1, 0, 0), -lift)
            .multiply(scratch.world),
        ),
    );
    head.updateWorldMatrix(false, true);
  }
  /** Re-split the same total forward lean between spine and chest, flattening
   * a single-joint hunch. The chest's world orientation is preserved. */
  private redistributeSpine(): void {
    const hips = this.bone('hips'),
      spine = this.bone('spine'),
      chest = this.bone('chest');
    if (!hips || !spine || !chest) {
      return;
    }
    const scratch = this.scratch;
    const pitchOf = (node: Object3D) => {
      node.getWorldQuaternion(scratch.world);
      const forward = scratch.after.set(0, 0, 1).applyQuaternion(scratch.world);
      return Math.asin(Math.max(-1, Math.min(1, -forward.y)));
    };
    const base = pitchOf(hips),
      spineShare = pitchOf(spine) - base,
      chestShare = pitchOf(chest) - pitchOf(spine),
      transfer =
        Math.max(
          -CROUCH_SPINE_TRANSFER_MAX_RADIANS,
          Math.min(CROUCH_SPINE_TRANSFER_MAX_RADIANS, (chestShare - spineShare) / 2),
        ) * this.kneelIntensity;
    if (Math.abs(transfer) < 1e-4) {
      return;
    }
    for (const node of [spine, chest]) {
      this.save(node);
    }
    this.adjusted = true;
    for (const [node, amount] of [
      [spine, transfer],
      [chest, -transfer],
    ] as const) {
      node.getWorldQuaternion(scratch.world);
      required(node.parent).getWorldQuaternion(scratch.parent);
      node.quaternion.copy(
        scratch.parent
          .invert()
          .multiply(
            scratch.rotation
              .setFromAxisAngle(scratch.axis.set(1, 0, 0), amount)
              .multiply(scratch.world),
          ),
      );
      node.updateWorldMatrix(false, true);
    }
  }
  /** The lowest point the knee can reach on its circle for a fixed hip and
   * ankle, used as the solve pole. */
  private lowestKneePole(thigh: Object3D, knee: Object3D, ankle: Vector3): boolean {
    const scratch = this.scratch,
      start = thigh.getWorldPosition(scratch.start),
      middle = knee.getWorldPosition(scratch.middle),
      end = ankle,
      a = start.distanceTo(middle),
      b = middle.distanceTo(end),
      axis = scratch.direction.subVectors(end, start),
      distance = axis.length();
    if (!(distance > 1e-4)) {
      return false;
    }
    axis.divideScalar(distance);
    const along = (a * a - b * b + distance * distance) / (2 * distance),
      rise = Math.sqrt(Math.max(0, a * a - along * along)),
      centre = scratch.bend.copy(start).addScaledVector(axis, along),
      down = scratch.before.set(0, -1, 0);
    down.addScaledVector(axis, -down.dot(axis));
    if (down.lengthSq() < 1e-8) {
      down.set(0, 0, 1);
    }
    scratch.pole.copy(centre).addScaledVector(down.normalize(), rise);
    return true;
  }
  /** Stationary crouch becomes a kneel: the pelvis drops and shifts forward,
   * both feet stay pinned, and the rear knee is driven to the floor. */
  private kneel(): void {
    const hips = this.bone('hips'),
      rearFoot = this.bone('footRight'),
      frontFoot = this.bone('footLeft'),
      rearKnee = rearFoot?.parent,
      rearThigh = rearKnee?.parent,
      frontKnee = frontFoot?.parent,
      frontThigh = frontKnee?.parent;
    if (!hips || !rearFoot || !frontFoot || !rearKnee || !rearThigh || !frontKnee || !frontThigh) {
      return;
    }
    const scratch = this.scratch,
      intensity = this.kneelIntensity,
      // Move the lead boot ahead before lowering the body; this keeps the
      // incoming legs separated instead of crossing during the drop.
      frontStepProgress = intensity * (2 - intensity),
      limit = KNEEL_MAX_HIPS_STEP_METRES;
    // Native references: the front foot is pinned exactly, the rear foot
    // tucks into the kneel.
    this.frontPin.copy(frontFoot.getWorldPosition(scratch.start));
    this.frontPinRotation.copy(frontFoot.getWorldQuaternion(scratch.world));
    if (intensity > 1e-4) {
      hips.getWorldQuaternion(scratch.parent);
      scratch.direction.set(0, 0, 1).applyQuaternion(scratch.parent).setY(0).normalize();
      this.frontPin.addScaledVector(scratch.direction, KNEEL_FRONT_STEP_METRES * frontStepProgress);
      this.frontPin.y -= KNEEL_FRONT_SOLE_SETTLE_METRES * intensity;
      // Flat sole: roll the toe down toward the floor by a bounded amount.
      scratch.rotation.setFromAxisAngle(
        scratch.axis.set(1, 0, 0),
        KNEEL_FRONT_FLAT_RADIANS * intensity,
      );
      this.frontPinRotation.premultiply(scratch.rotation);
    }
    this.nativeRear.copy(rearFoot.getWorldPosition(scratch.start));
    this.nativeRearRotation.copy(rearFoot.getWorldQuaternion(scratch.world));
    rearThigh.getWorldPosition(scratch.start);
    rearKnee.getWorldPosition(scratch.middle);
    rearFoot.getWorldPosition(scratch.end);
    const thigh = scratch.start.distanceTo(scratch.middle),
      shin = scratch.middle.distanceTo(scratch.end),
      nativeKneeY = scratch.middle.y;
    const solveRear = () => {
      rearThigh.getWorldPosition(scratch.start);
      rearKnee.getWorldPosition(scratch.middle);
      rearFoot.getWorldPosition(scratch.end);
      const reach =
        (scratch.start.distanceTo(scratch.middle) + scratch.middle.distanceTo(scratch.end)) * 0.998;
      scratch.direction.subVectors(this.rearPin, scratch.start);
      if (scratch.direction.length() > reach) {
        this.rearPin.copy(scratch.start).addScaledVector(scratch.direction.normalize(), reach);
      }
      if (this.lowestKneePole(rearThigh, rearKnee, this.rearPin)) {
        scratch.pole.addScaledVector(this.legSideAxis, -KNEEL_KNEE_POLE_OUTWARD_METRES * intensity);
        // Abduct about the hip's forward axis: the knee leaves the sagittal
        // plane toward the rear leg's own side.
        rearThigh.getWorldPosition(scratch.start);
        scratch.pole
          .sub(scratch.start)
          .applyAxisAngle(this.abductionAxis, -KNEEL_REAR_ABDUCTION_RADIANS * intensity)
          .add(scratch.start);
      } else {
        rearKnee.getWorldPosition(scratch.pole);
        scratch.pole.y -= KNEEL_REAR_POLE_DROP_METRES;
      }
      solveArm(
        { upper: rearThigh, elbow: rearKnee, hand: rearFoot },
        this.rearPin,
        scratch.pole,
        this.rearPinRotation,
        scratch,
      );
    };
    const solveFront = () => {
      frontThigh.getWorldPosition(scratch.start);
      frontFoot.getWorldPosition(scratch.end);
      const reach =
        scratch.start.distanceTo(frontKnee.getWorldPosition(scratch.middle)) +
        scratch.middle.distanceTo(scratch.end);
      this.frontShortfall = Math.max(0, scratch.start.distanceTo(this.frontPin) - reach * 0.998);
      frontKnee.getWorldPosition(scratch.pole);
      scratch.pole
        .addScaledVector(this.abductionAxis, KNEEL_FRONT_POLE_FORWARD_METRES * intensity)
        .addScaledVector(this.legSideAxis, KNEEL_KNEE_POLE_OUTWARD_METRES * intensity);
      solveArm(
        { upper: frontThigh, elbow: frontKnee, hand: frontFoot },
        this.frontPin,
        scratch.pole,
        this.frontPinRotation,
        scratch,
      );
    };
    const shift = (drop: number, forward: number) => {
      required(hips.parent).getWorldQuaternion(scratch.parent);
      scratch.direction.set(0, -drop, forward).applyQuaternion(scratch.parent.invert());
      hips.position.add(scratch.direction);
      hips.updateWorldMatrix(false, true);
    };
    for (const node of [hips, rearThigh, rearKnee, rearFoot, frontThigh, frontKnee, frontFoot]) {
      this.save(node);
    }
    this.adjusted = true;
    hips.getWorldQuaternion(scratch.parent);
    this.abductionAxis.set(0, 0, 1).applyQuaternion(scratch.parent);
    this.abductionAxis.y = 0;
    this.abductionAxis.normalize();
    rearThigh.getWorldPosition(scratch.start);
    frontThigh.getWorldPosition(scratch.middle);
    this.legSideAxis.subVectors(scratch.middle, scratch.start).setY(0);
    if (this.legSideAxis.lengthSq() < 1e-8) {
      this.legSideAxis.set(1, 0, 0).applyQuaternion(scratch.parent).setY(0);
    }
    this.legSideAxis.normalize();
    this.gripSocket?.updateWorldMatrix(true, false);
    const weaponRoom = this.gripSocket
      ? scratch.before.copy(this.weaponLow).applyMatrix4(this.gripSocket.matrixWorld).y -
        WEAPON_FLOOR_METRES
      : KNEEL_PELVIS_DROP_METRES;
    // The pelvis height is solved directly: the rear knee target defines the
    // hip height through the thigh length, with no per-pass accumulation.
    shift(0, KNEEL_PELVIS_FORWARD_METRES * intensity);
    rearThigh.getWorldPosition(scratch.start);
    // Blend compensation: the correction is scaled by the fit weight, so the
    // raw target is divided by that weight to land on the contact height
    // instead of a fraction of it. Clamped away from a near-zero weight.
    const weight = Math.max(intensity, 0.25),
      kneeTargetY = Math.max(
        -0.05,
        Math.min(
          nativeKneeY,
          (KNEEL_REAR_KNEE_CONTACT_METRES - (1 - intensity) * nativeKneeY) / weight,
        ),
      ),
      kneeBack = KNEEL_REAR_KNEE_BACK_METRES,
      desiredHipY = kneeTargetY + Math.sqrt(Math.max(0, thigh * thigh - kneeBack * kneeBack)),
      drop = Math.max(
        0,
        Math.min(KNEEL_PELVIS_DROP_METRES, scratch.start.y - desiredHipY, weaponRoom),
      );
    this.appliedDrop = Math.max(this.appliedDrop - limit, Math.min(drop, this.appliedDrop + limit));
    shift(this.appliedDrop, 0);
    // Rear ankle follows the knee target so the shin lies along the floor.
    rearThigh.getWorldPosition(scratch.start);
    this.rearPin
      .set(scratch.start.x, kneeTargetY, scratch.start.z - kneeBack)
      // Exactly one shin from the knee target, so the knee can sit on its
      // circle instead of being limited by an inconsistent ankle.
      .add(
        scratch.before.set(
          0,
          this.rearLift,
          -Math.sqrt(Math.max(0, shin * shin - this.rearLift ** 2)),
        ),
      )
      .sub(this.nativeRear)
      .multiplyScalar(intensity)
      .add(this.nativeRear);
    this.rearPinRotation
      .setFromAxisAngle(scratch.axis.set(1, 0, 0), this.rearToeDown)
      .multiply(this.nativeRearRotation)
      .slerp(this.nativeRearRotation, 1 - intensity);
    solveRear();
    solveFront();
  }
  /** Straighten the hunched torso so the head sits over the hips. */
  private torsoUp(): void {
    const spine = this.bone('spine'),
      chest = this.bone('chest');
    if (!spine || !chest) {
      return;
    }
    const total = KNEEL_TORSO_UP_RADIANS * this.kneelIntensity;
    if (total <= 1e-4) {
      return;
    }
    this.straightenTorsoBone(spine, total * KNEEL_TORSO_SPINE_SHARE);
    this.straightenTorsoBone(chest, total * (1 - KNEEL_TORSO_SPINE_SHARE));
  }
  private straightenTorsoBone(node: Object3D, amount: number): void {
    const scratch = this.scratch;
    this.save(node);
    this.adjusted = true;
    node.getWorldQuaternion(scratch.world);
    required(node.parent).getWorldQuaternion(scratch.parent);
    scratch.axis.set(1, 0, 0).applyQuaternion(scratch.world);
    node.quaternion.copy(
      scratch.parent
        .invert()
        .multiply(scratch.rotation.setFromAxisAngle(scratch.axis, -amount).multiply(scratch.world)),
    );
    node.updateWorldMatrix(false, true);
  }
  /** Keep a kneeling rifle at low ready while idle and level while aimed. */
  private setLongGunElevation(weapon: Object3D, elevation: number): void {
    const hand = this.bone('handRight'),
      elbow = hand?.parent,
      upper = elbow?.parent;
    if (!hand || !elbow || !upper) {
      return;
    }
    const scratch = this.scratch;
    weapon.updateWorldMatrix(true, false);
    weapon.getWorldQuaternion(scratch.world);
    scratch.before.set(1, 0, 0).applyQuaternion(scratch.world).normalize();
    this.longGunTargetAxis.copy(scratch.before).setY(0);
    if (this.longGunTargetAxis.lengthSq() < 1e-8) {
      return;
    }
    this.longGunTargetAxis
      .normalize()
      .multiplyScalar(Math.cos(elevation))
      .addScaledVector(scratch.axis.set(0, 1, 0), Math.sin(elevation));
    scratch.rotation.setFromUnitVectors(scratch.before, this.longGunTargetAxis);
    hand.getWorldQuaternion(scratch.hand);
    this.longGunHandRotation.copy(scratch.rotation.multiply(scratch.hand));
    hand.getWorldPosition(scratch.end);
    elbow.getWorldPosition(scratch.pole);
    for (const node of [upper, elbow, hand]) {
      this.save(node);
    }
    if (
      solveArm({ upper, elbow, hand }, scratch.end, scratch.pole, this.longGunHandRotation, scratch)
    ) {
      this.adjusted = true;
      return;
    }
    // At a straight-arm reach limit, preserve the hand position and apply the
    // orientation at the wrist rather than leaving the muzzle elevated.
    required(hand.parent).getWorldQuaternion(scratch.parent);
    hand.quaternion.copy(scratch.parent.invert().multiply(this.longGunHandRotation));
    hand.updateWorldMatrix(false, true);
    this.adjusted = true;
  }
  /** Bring the support hand onto the weapon fore-end. The weapon and the
   * primary hand are never modified: only the support arm chain is solved,
   * with a bounded clavicle connection when the arm cannot reach. */
  private supportHand(weapon: Object3D | undefined): void {
    if (!weapon) {
      return;
    }
    const socket = weapon.parent;
    const hand = this.bone('handLeft'),
      elbow = hand?.parent,
      upper = elbow?.parent,
      shoulder = upper?.parent;
    if (!socket || !hand || !elbow || !upper) {
      return;
    }
    socket.updateWorldMatrix(true, false);
    if (this.gripSocket !== socket) {
      this.gripSocket = socket;
      this.captureGrip(weapon, socket, hand);
    }
    const scratch = this.scratch,
      target = scratch.target.copy(this.grip).applyMatrix4(socket.matrixWorld);
    // 1. Bounded shoulder connection: swing the clavicle toward the fore-end.
    if (shoulder) {
      shoulder.getWorldPosition(scratch.start);
      upper.getWorldPosition(scratch.middle);
      const from = scratch.direction.subVectors(scratch.middle, scratch.start),
        to = scratch.before.subVectors(target, scratch.start),
        angle = Math.min(CROUCH_SHOULDER_CONNECT_RADIANS, from.angleTo(to)) * this.kneelIntensity,
        axis = scratch.axis.crossVectors(from, to);
      if (angle > 1e-4 && axis.lengthSq() > 1e-10) {
        this.save(shoulder);
        this.adjusted = true;
        axis.normalize();
        shoulder.getWorldQuaternion(scratch.world);
        required(shoulder.parent).getWorldQuaternion(scratch.parent);
        shoulder.quaternion.copy(
          scratch.parent
            .invert()
            .multiply(scratch.rotation.setFromAxisAngle(axis, angle).multiply(scratch.world)),
        );
        shoulder.updateWorldMatrix(false, true);
      }
    }
    // 2. Palm clearance, then the closest point the arm can actually reach.
    hand.getWorldPosition(scratch.end);
    scratch.after.subVectors(scratch.end, target);
    if (scratch.after.lengthSq() > 1e-10) {
      target.addScaledVector(scratch.after.normalize(), CROUCH_SUPPORT_OFFSET_METRES);
    }
    upper.getWorldPosition(scratch.start);
    elbow.getWorldPosition(scratch.middle);
    const reach =
      (scratch.start.distanceTo(scratch.middle) +
        scratch.middle.distanceTo(hand.getWorldPosition(scratch.end))) *
      0.998;
    scratch.direction.subVectors(target, scratch.start);
    if (scratch.direction.length() > reach) {
      target.copy(scratch.start).addScaledVector(scratch.direction.normalize(), reach);
    }
    // The fit weight blends the correction into the incoming pose instead of
    // snapping it in at a bridge release.
    target.lerpVectors(scratch.end, target, this.kneelIntensity);
    hand.getWorldQuaternion(scratch.hand);
    elbow.getWorldPosition(scratch.pole);
    for (const node of [upper, elbow, hand]) {
      this.save(node);
    }
    this.adjusted = true;
    solveArm({ upper, elbow, hand }, target, scratch.pole, scratch.hand, scratch);
  }
  /** Closest weapon surface point to the support hand, in socket space. */
  private captureGrip(weapon: Object3D, socket: Object3D, hand: Object3D): void {
    const scratch = this.scratch;
    hand.getWorldPosition(scratch.end);
    weapon.updateMatrixWorld(true);
    let best = Infinity;
    const lowest = this.weaponLow.set(0, Infinity, 0);
    weapon.traverse((node) => {
      if (!isMesh(node)) {
        return;
      }
      const position: BufferAttribute | InterleavedBufferAttribute =
        node.geometry.getAttribute('position');
      if (!position) {
        return;
      }
      for (let index = 0; index < position.count; index++) {
        scratch.before.set(position.getX(index), position.getY(index), position.getZ(index));
        scratch.before.applyMatrix4(node.matrixWorld);
        const distance = scratch.before.distanceTo(scratch.end);
        socket.worldToLocal(scratch.before);
        if (distance < best) {
          best = distance;
          this.grip.copy(scratch.before);
        }
        if (scratch.before.y < lowest.y) {
          lowest.copy(scratch.before);
        }
      }
    });
  }
  restore(): void {
    if (!this.adjusted) {
      return;
    }
    for (const [node, value] of this.native) {
      node.quaternion.copy(value);
      const position = this.nativePositions.get(node);
      if (position) {
        node.position.copy(position);
      }
    }
    this.savedThisFrame.clear();
    this.adjusted = false;
  }
  dispose(): void {
    this.restore();
    this.native.clear();
  }
}
