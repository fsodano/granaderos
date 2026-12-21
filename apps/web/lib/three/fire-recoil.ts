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

/** Recoil is a short impulse after the shot marker, never a stance change. */
export const FIRE_RECOIL_WINDOW_SECONDS = 0.28;
export const FIRE_RECOIL_ATTACK_SECONDS = 0.03;
export const FIRE_RECOIL_LONG_GUN_CHEST_RADIANS = 0.1;
export const FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS = 0.06;
export const FIRE_RECOIL_MAX_CHEST_RADIANS = FIRE_RECOIL_LONG_GUN_CHEST_RADIANS;
export const FIRE_RECOIL_SPINE_SHARE = 0.4;
export const FIRE_RECOIL_SHOULDER_RADIANS = 0.025;
export const FIRE_RECOIL_WRIST_RADIANS = 0.09;
export const FIRE_RECOIL_HEAD_COUNTER_SHARE = 0.9;
export const FIRE_RECOIL_FALLBACK_MARKER_FRACTION = 0.15;
export type FirearmKind = 'long-gun' | 'short-gun';

const cache = new WeakMap<Object3D, WeakMap<AnimationClip, Map<string, AnimationClip>>>();
/** The impulse envelope in clip time: zero before the marker and after the
 * window, one at the attack peak, smooth on both sides. */
export function fireRecoilEnvelope(time: number, marker: number): number {
  const local = time - marker;
  if (!(local > 0) || local >= FIRE_RECOIL_WINDOW_SECONDS || !Number.isFinite(local)) {
    return 0;
  }
  if (local < FIRE_RECOIL_ATTACK_SECONDS) {
    const t = local / FIRE_RECOIL_ATTACK_SECONDS;
    return t * t * (3 - 2 * t);
  }
  const t =
    (local - FIRE_RECOIL_ATTACK_SECONDS) /
    (FIRE_RECOIL_WINDOW_SECONDS - FIRE_RECOIL_ATTACK_SECONDS);
  return (1 - t) * (1 - t);
}
export function firearmChestRadians(kind: FirearmKind): number {
  return kind === 'long-gun'
    ? FIRE_RECOIL_LONG_GUN_CHEST_RADIANS
    : FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS;
}
export function fireRecoilMarker(
  duration: number,
  markers: Readonly<Record<string, number>> | undefined,
): number {
  for (const name of ['shot', 'contact', 'release']) {
    const value = markers?.[name];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= duration) {
      return value;
    }
  }
  return duration * FIRE_RECOIL_FALLBACK_MARKER_FRACTION;
}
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

/** Layer a bounded recoil impulse onto a firearm fire clip. Torso pitch and a
 * mirrored shoulder lift move both hands as one rigid unit, so a supporting
 * hand keeps its grip. The wrist kick applies only when one hand holds the
 * weapon: a primary-wrist rotation would swing the fore-end away from a
 * support hand. Head counter-rotation keeps the gaze on the target. Cached per
 * body, source clip and variant. */
export function fireRecoilClip(
  source: AnimationClip,
  body: Object3D,
  bones: Record<string, string>,
  semantic: string,
  markers: Readonly<Record<string, number>> | undefined,
  twoHanded: boolean,
  firingHand: 'handLeft' | 'handRight' = 'handRight',
): AnimationClip {
  const [posture, action, equipment] = semantic.split('.');
  if (!posture || action !== 'fire' || (equipment !== 'long-gun' && equipment !== 'short-gun')) {
    return source;
  }
  const kind: FirearmKind = equipment;
  let clips = cache.get(body);
  if (!clips) {
    cache.set(body, (clips = new WeakMap()));
  }
  let variants = clips.get(source);
  if (!variants) {
    clips.set(source, (variants = new Map<string, AnimationClip>()));
  }
  const key = `${kind}:${twoHanded ? 'both' : 'one'}:${firingHand}`,
    cached = variants.get(key);
  if (cached) {
    return cached;
  }
  const model = skeletonCopy(body),
    sampler = skeletonCopy(body),
    spine = model.getObjectByName(required(bones['spine'])),
    chest = model.getObjectByName(required(bones['chest'])),
    neck = model.getObjectByName(required(bones['neck'])),
    head = model.getObjectByName(required(bones['head']));
  const arm = (role: string) => {
    const hand = model.getObjectByName(required(bones[role])),
      elbow = hand?.parent,
      upper = elbow?.parent,
      shoulder = upper?.parent;
    return [hand, elbow, upper, shoulder].every((node) => node instanceof Bone)
      ? {
          hand: required(hand),
          elbow: required(elbow),
          upper: required(upper),
          shoulder: required(shoulder),
        }
      : undefined;
  };
  const firing = arm(firingHand),
    offhand = arm(firingHand === 'handRight' ? 'handLeft' : 'handRight');
  if (!spine || !chest || !neck || !head || !firing || !offhand) {
    variants.set(key, source);
    return source;
  }
  const modified = [
    ...new Set([spine, chest, neck, head, ...(twoHanded ? [] : [firing.shoulder, firing.hand])]),
  ];
  if (modified.some((node) => !(node instanceof Bone))) {
    variants.set(key, source);
    return source;
  }
  const marker = fireRecoilMarker(source.duration, markers),
    chestRadians = firearmChestRadians(kind),
    samples = Math.max(1, Math.ceil(source.duration * 60)),
    times = [
      ...new Set(
        [
          ...Array.from({ length: samples + 1 }, (_, index) => (source.duration * index) / samples),
          ...source.tracks.flatMap((track) => Array.from(track.times)),
          marker,
          marker + FIRE_RECOIL_ATTACK_SECONDS,
          marker + FIRE_RECOIL_WINDOW_SECONDS,
        ]
          .filter((time) => time >= 0 && time <= source.duration)
          .map(Math.fround),
      ),
    ].sort((left, right) => left - right);
  const values = new Map(modified.map((node) => [node, [] as number[]]));
  // The mixer skips writing a bone whose track value did not change, so the
  // source is sampled on a pristine skeleton and copied over each frame.
  const pairs: [Object3D, Object3D][] = [];
  model.traverse((node) => {
    const twin = sampler.getObjectByName(node.name);
    if (twin) {
      pairs.push([node, twin]);
    }
  });
  const mixer = new AnimationMixer(sampler),
    playing = mixer.clipAction(source).setLoop(LoopOnce, 1);
  playing.clampWhenFinished = true;
  playing.timeScale = 0;
  playing.play();
  for (const time of times) {
    playing.enabled = true;
    playing.paused = false;
    playing.time = Math.min(time, source.duration);
    mixer.update(0);
    for (const [target, twin] of pairs) {
      target.quaternion.copy(twin.quaternion);
      target.position.copy(twin.position);
      target.scale.copy(twin.scale);
    }
    model.updateMatrixWorld(true);
    const impulse = fireRecoilEnvelope(time, marker);
    if (impulse > 0) {
      const headBefore = rotation(head),
        pitch = chestRadians * impulse;
      // Positive is forward pitch, so a shot pulls the torso back.
      worldRotation(
        spine,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), -pitch * FIRE_RECOIL_SPINE_SHARE)
          .multiply(rotation(spine)),
      );
      worldRotation(
        chest,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), -pitch * (1 - FIRE_RECOIL_SPINE_SHARE))
          .multiply(rotation(chest)),
      );
      // A two-hand grip is preserved exactly by moving only the torso: both
      // arms ride the chest as one rigid unit. A one-handed shot can also lift
      // its firing shoulder and kick its wrist.
      if (!twoHanded) {
        const lift = FIRE_RECOIL_SHOULDER_RADIANS * impulse;
        worldRotation(
          firing.shoulder,
          new Quaternion()
            .setFromAxisAngle(new Vector3(0, 0, 1), (firingHand === 'handRight' ? -1 : 1) * lift)
            .multiply(rotation(firing.shoulder)),
        );
        const hand = firing.hand;
        worldRotation(
          hand,
          new Quaternion()
            .setFromAxisAngle(new Vector3(1, 0, 0), -FIRE_RECOIL_WRIST_RADIANS * impulse)
            .multiply(rotation(hand)),
        );
      }
      const headDriven = rotation(head),
        desiredHead = headBefore.clone(),
        correction = desiredHead.clone().multiply(headDriven.clone().invert());
      worldRotation(
        neck,
        new Quaternion()
          .identity()
          .slerp(correction, FIRE_RECOIL_HEAD_COUNTER_SHARE)
          .multiply(rotation(neck)),
      );
      worldRotation(head, desiredHead);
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
  mixer.uncacheRoot(sampler);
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
