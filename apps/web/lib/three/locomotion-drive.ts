import { required } from './required';
import { Bone } from 'three';
import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three';

/** The authored walk/run cycles already carry the gait; this overlay only adds
 * bounded human drive on top of them. Every bound below is a hard cap. */
export const LOCOMOTION_WALK_REFERENCE_SPEED = 2;
export const LOCOMOTION_RUN_REFERENCE_SPEED = 4;
export const LOCOMOTION_MAX_INTENSITY = 1.25;
export const LOCOMOTION_SPEED_QUANTUM = 0.1;
export const LOCOMOTION_WALK_LEAN_RADIANS = 0.09;
export const LOCOMOTION_RUN_LEAN_RADIANS = 0.16;
export const LOCOMOTION_CROUCH_WALK_LEAN_RADIANS = 0.05;
export const LOCOMOTION_STRAFE_LEAN_RADIANS = 0.08;
/** A rider follows the horse instead of driving forward, so the lean is small. */
export const LOCOMOTION_MOUNTED_LEAN_RADIANS = 0.07;
export const LOCOMOTION_SPINE_LEAN_SHARE = 0.45;
export const LOCOMOTION_CHEST_COUNTER_RADIANS = 0.05;
export const LOCOMOTION_CHEST_COUNTER_GAIN = 0.5;
export const LOCOMOTION_HEAD_LEAD_RADIANS = 0.03;
export const LOCOMOTION_NECK_GAZE_SHARE = 0.5;
export const LOCOMOTION_ARM_SWING_GAIN = 0.5;
export const LOCOMOTION_MAX_ARM_SWING_METRES = 0.06;
export const LOCOMOTION_ARM_REFERENCE_SWING = 0.2;
export const LOCOMOTION_ELBOW_FLEXION_METRES = 0.03;
export const LOCOMOTION_MAX_LEAN_RADIANS = LOCOMOTION_RUN_LEAN_RADIANS * LOCOMOTION_MAX_INTENSITY;
export type LocomotionFreeHands = Readonly<Partial<Record<'handLeft' | 'handRight', boolean>>>;
export type LocomotionDrive = { speed: number; freeHands: LocomotionFreeHands };
type Arm = { upper: Object3D; elbow: Object3D; hand: Object3D };

const cache = new WeakMap<Object3D, WeakMap<AnimationClip, Map<string, AnimationClip>>>();
const fullTurn = Math.PI * 2;
/** Actual speed relative to the clip's own gait speed, capped so a slow clip
 * cannot be overdriven and a fast one still reads as a walk or a run. */
export function locomotionDriveIntensity(action: 'walk' | 'run', speed: number): number {
  if (!(speed > 0) || !Number.isFinite(speed)) {
    return 0;
  }
  const reference =
    action === 'run' ? LOCOMOTION_RUN_REFERENCE_SPEED : LOCOMOTION_WALK_REFERENCE_SPEED;
  return Math.min(LOCOMOTION_MAX_INTENSITY, speed / reference);
}
export function locomotionLeanRadians(action: 'walk' | 'run', intensity: number): number {
  const bounded = Math.max(0, Math.min(LOCOMOTION_MAX_INTENSITY, intensity));
  return (action === 'run' ? LOCOMOTION_RUN_LEAN_RADIANS : LOCOMOTION_WALK_LEAN_RADIANS) * bounded;
}
export function locomotionCrouchLeanRadians(intensity: number): number {
  const bounded = Math.max(0, Math.min(LOCOMOTION_MAX_INTENSITY, intensity));
  return LOCOMOTION_CROUCH_WALK_LEAN_RADIANS * bounded;
}
export function locomotionStrafeLeanRadians(intensity: number): number {
  const bounded = Math.max(0, Math.min(LOCOMOTION_MAX_INTENSITY, intensity));
  return LOCOMOTION_STRAFE_LEAN_RADIANS * bounded;
}
export function locomotionMountedLeanRadians(intensity: number): number {
  const bounded = Math.max(0, Math.min(LOCOMOTION_MAX_INTENSITY, intensity));
  return LOCOMOTION_MOUNTED_LEAN_RADIANS * bounded;
}
const point = (node: Object3D) => node.getWorldPosition(new Vector3());
const rotation = (node: Object3D) => node.getWorldQuaternion(new Quaternion());
function skeletonCopy(node: Object3D): Object3D {
  const hasBone = (part: Object3D): boolean =>
    Boolean(part instanceof Bone) || part.children.some(hasBone);
  const copy = node.clone(false);
  for (const child of node.children) {
    if (hasBone(child)) {
      copy.add(skeletonCopy(child));
    }
  }
  return copy;
}
function worldRotation(node: Object3D, value: Quaternion) {
  node.quaternion.copy(rotation(required(node.parent)).invert().multiply(value));
  node.updateWorldMatrix(false, true);
}
function turn(node: Object3D, before: Vector3, after: Vector3) {
  worldRotation(
    node,
    new Quaternion()
      .setFromUnitVectors(before.normalize(), after.normalize())
      .multiply(rotation(node)),
  );
}
function solve(arm: Arm, target: Vector3, pole: Vector3, handRotation: Quaternion) {
  const start = point(arm.upper),
    middle = point(arm.elbow),
    end = point(arm.hand),
    a = start.distanceTo(middle),
    b = middle.distanceTo(end),
    direction = target.clone().sub(start),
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
    bend = start.clone().addScaledVector(direction, along).addScaledVector(pole.normalize(), rise);
  turn(arm.upper, middle.sub(start), bend.clone().sub(start));
  turn(arm.elbow, point(arm.hand).sub(point(arm.elbow)), target.clone().sub(point(arm.elbow)));
  worldRotation(arm.hand, handRotation);
  return true;
}

/** Amplify the authored gait with a bounded forward lean (smaller when
 * crouched) or a lateral roll when strafing, chest counter-yaw, stabilized gaze
 * and a fuller free-arm swing along the travel axis. Planted feet, markers,
 * action semantics and the authoritative position are never touched. Cached
 * per body, source clip and variant. */
export function locomotionDriveClip(
  source: AnimationClip,
  body: Object3D,
  bones: Record<string, string>,
  semantic: string,
  drive: LocomotionDrive,
): AnimationClip {
  const [posture, action] = semantic.split('.');
  const forwardGait = posture === 'stand' && (action === 'walk' || action === 'run'),
    mountedGait = posture === 'mounted' && (action === 'walk' || action === 'run'),
    lateral = posture === 'stand' && (action === 'strafeLeft' || action === 'strafeRight'),
    crouched = posture === 'crouch' && action === 'walk';
  if (!forwardGait && !mountedGait && !lateral && !crouched) {
    return source;
  }
  const intensity =
    Math.round(
      locomotionDriveIntensity(action === 'run' ? 'run' : 'walk', drive.speed) /
        LOCOMOTION_SPEED_QUANTUM,
    ) * LOCOMOTION_SPEED_QUANTUM;
  if (!(intensity > 0)) {
    return source;
  }
  const freeRoles = (['handLeft', 'handRight'] as const).filter(
    (role) => drive.freeHands[role] === true,
  );
  let clips = cache.get(body);
  if (!clips) {
    cache.set(body, (clips = new WeakMap()));
  }
  let variants = clips.get(source);
  if (!variants) {
    clips.set(source, (variants = new Map<string, AnimationClip>()));
  }
  const key = `${posture}:${action}:${freeRoles.join(':')}:${intensity.toFixed(2)}`,
    cached = variants.get(key);
  if (cached) {
    return cached;
  }
  const model = skeletonCopy(body),
    spine = model.getObjectByName(required(bones['spine'])),
    chest = model.getObjectByName(required(bones['chest'])),
    neck = model.getObjectByName(required(bones['neck'])),
    head = model.getObjectByName(required(bones['head'])),
    hips = model.getObjectByName(required(bones['hips']));
  const arm = (role: string): Arm | undefined => {
    const hand = model.getObjectByName(required(bones[role])),
      elbow = hand?.parent,
      upper = elbow?.parent;
    return [hand, elbow, upper].every((node) => node instanceof Bone)
      ? { hand: required(hand), elbow: required(elbow), upper: required(upper) }
      : undefined;
  };
  const freeArms = freeRoles.map(arm).filter((value): value is Arm => value !== undefined);
  if (!spine || !chest || !neck || !head || !hips || freeArms.length !== freeRoles.length) {
    variants.set(key, source);
    return source;
  }
  const modified = [
    ...new Set([
      spine,
      chest,
      neck,
      head,
      ...freeArms.flatMap((value) => [value.upper, value.elbow, value.hand]),
    ]),
  ];
  if (modified.some((node) => !(node instanceof Bone))) {
    variants.set(key, source);
    return source;
  }
  const samples = Math.max(1, Math.ceil(source.duration * 60)),
    times = [
      ...new Set(
        [
          ...Array.from({ length: samples + 1 }, (_, index) => (source.duration * index) / samples),
          ...source.tracks.flatMap((track) => Array.from(track.times)),
        ].map(Math.fround),
      ),
    ].sort((left, right) => left - right);
  const rest = new Map(modified.map((node) => [node, node.quaternion.clone()])),
    values = new Map(modified.map((node) => [node, [] as number[]]));
  const mixer = new AnimationMixer(model),
    playing = mixer.clipAction(source).setLoop(LoopOnce, 1);
  playing.clampWhenFinished = true;
  playing.timeScale = 0;
  playing.play();
  const lean = lateral
      ? locomotionStrafeLeanRadians(intensity)
      : crouched
        ? locomotionCrouchLeanRadians(intensity)
        : mountedGait
          ? locomotionMountedLeanRadians(intensity)
          : locomotionLeanRadians(action === 'run' ? 'run' : 'walk', intensity),
    strafeRoll = lateral ? lean * (action === 'strafeLeft' ? -1 : 1) : 0,
    forward = new Vector3();
  for (const time of times) {
    for (const [node, value] of rest) {
      node.quaternion.copy(value);
    }
    playing.enabled = true;
    playing.paused = false;
    playing.time = Math.min(time, source.duration);
    mixer.update(0);
    model.updateMatrixWorld(true);
    const headBefore = rotation(head),
      phase = fullTurn * (time / source.duration);
    if (lateral) {
      // Roll into the sideways travel. A forward pitch here would fight the
      // sideways support the strafe clip is built around.
      worldRotation(
        spine,
        new Quaternion()
          .setFromAxisAngle(new Vector3(0, 0, 1), strafeRoll * LOCOMOTION_SPINE_LEAN_SHARE)
          .multiply(rotation(spine)),
      );
      worldRotation(
        chest,
        new Quaternion()
          .setFromAxisAngle(new Vector3(0, 0, 1), strafeRoll * (1 - LOCOMOTION_SPINE_LEAN_SHARE))
          .multiply(rotation(chest)),
      );
    } else {
      // Forward pitch: the torso carries the lean, the legs and feet do not.
      worldRotation(
        spine,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), lean * LOCOMOTION_SPINE_LEAN_SHARE)
          .multiply(rotation(spine)),
      );
      worldRotation(
        chest,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), lean * (1 - LOCOMOTION_SPINE_LEAN_SHARE))
          .multiply(rotation(chest)),
      );
    }
    // Opposing shoulder line: amplify the authored chest-vs-pelvis twist
    // instead of imposing a phase that could cancel it. A strafe keeps its
    // authored torso orientation.
    if (!lateral) {
      const hipsForward = new Vector3(0, 0, 1).applyQuaternion(rotation(hips));
      hipsForward.y = 0;
      const chestForward = new Vector3(0, 0, 1).applyQuaternion(rotation(chest));
      chestForward.y = 0;
      const separation = Math.atan2(
          chestForward.x * hipsForward.z - chestForward.z * hipsForward.x,
          chestForward.x * hipsForward.x + chestForward.z * hipsForward.z,
        ),
        counter = Math.max(
          -LOCOMOTION_CHEST_COUNTER_RADIANS,
          Math.min(LOCOMOTION_CHEST_COUNTER_RADIANS, -separation * LOCOMOTION_CHEST_COUNTER_GAIN),
        );
      worldRotation(
        chest,
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), counter).multiply(rotation(chest)),
      );
    }
    // Keep the authored gaze: counter the torso delta, then lead by a bounded
    // phase yaw so the head initiates the next step instead of trailing it.
    const lead = lateral
        ? new Quaternion()
        : new Quaternion().setFromAxisAngle(
            new Vector3(0, 1, 0),
            // The named bound is absolute, even when intensity is capped above 1.
            LOCOMOTION_HEAD_LEAD_RADIANS * Math.min(1, intensity) * Math.sin(phase),
          ),
      desiredHead = lead.multiply(headBefore),
      headDriven = rotation(head),
      correction = desiredHead.clone().multiply(headDriven.clone().invert());
    worldRotation(
      neck,
      new Quaternion()
        .identity()
        .slerp(correction, LOCOMOTION_NECK_GAZE_SHARE)
        .multiply(rotation(neck)),
    );
    worldRotation(head, desiredHead);
    // Free arms only: held or supporting hands keep their exact local grip.
    if (lateral) {
      forward.set(1, 0, 0).applyQuaternion(rotation(hips));
    } else {
      forward.set(0, 0, 1).applyQuaternion(rotation(hips));
    }
    forward.y = 0;
    if (forward.lengthSq() > 1e-8) {
      forward.normalize();
      for (const free of freeArms) {
        const start = point(free.upper),
          hand = point(free.hand),
          pole = point(free.elbow),
          handRotation = rotation(free.hand),
          swing = hand.clone().sub(start).dot(forward),
          extra = Math.max(
            -LOCOMOTION_MAX_ARM_SWING_METRES,
            Math.min(LOCOMOTION_MAX_ARM_SWING_METRES, swing * LOCOMOTION_ARM_SWING_GAIN),
          ),
          flexion =
            LOCOMOTION_ELBOW_FLEXION_METRES *
            intensity *
            Math.max(0, Math.min(1, swing / LOCOMOTION_ARM_REFERENCE_SWING + 0.5)),
          target = hand
            .clone()
            .addScaledVector(forward, extra)
            .addScaledVector(hand.clone().sub(start).normalize(), -flexion);
        solve(free, target, pole, handRotation);
      }
    }
    for (const node of modified) {
      const row = required(values.get(node)),
        q = node.quaternion,
        sign =
          row.length &&
          row
            .slice(-4)
            .reduce((sum, value, index) => sum + value * required(q.toArray()[index]), 0) < 0
            ? -1
            : 1;
      row.push(q.x * sign, q.y * sign, q.z * sign, q.w * sign);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  const replacements = new Map(
    modified.map((node) => [
      node.name + '.quaternion',
      new QuaternionKeyframeTrack(node.name + '.quaternion', times, required(values.get(node))),
    ]),
  );
  const result = new AnimationClip(
    source.name,
    source.duration,
    [...source.tracks.filter((track) => !replacements.has(track.name)), ...replacements.values()],
    source.blendMode,
  );
  variants.set(key, result);
  return result;
}
