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

/** Impact accent: a short compression at contact, a small overshoot, a settle. */
export const MELEE_IMPACT_WINDOW_SECONDS = 0.24;
export const MELEE_IMPACT_ATTACK_SECONDS = 0.043;
export const MELEE_IMPACT_HEAVY_CHEST_RADIANS = 0.08;
export const MELEE_IMPACT_LIGHT_CHEST_RADIANS = 0.045;
export const MELEE_IMPACT_MAX_CHEST_RADIANS = MELEE_IMPACT_HEAVY_CHEST_RADIANS;
export const MELEE_IMPACT_SPINE_SHARE = 0.4;
export const MELEE_IMPACT_HEAD_COUNTER_SHARE = 0.9;
const meleeGestures = new Set(['slash', 'thrust', 'punch', 'butt', 'bayonet']);
const cache = new WeakMap<Object3D, WeakMap<AnimationClip, Map<string, AnimationClip>>>();
// Envelope keys as [cycle fraction, signed amplitude]: compression, release,
// overshoot, settle. The last key is zero so the accent cannot leak.
const impactKeys: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.18, 1],
  [0.42, 0.1],
  [0.6, -0.3],
  [1, 0],
];
const smoothstep = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
/** Signed impulse after contact: positive compresses into the strike, the
 * negative lobe is the follow-through overshoot, then it settles to zero. */
export function meleeImpactEnvelope(elapsed: number): number {
  if (!(elapsed > 0) || elapsed >= MELEE_IMPACT_WINDOW_SECONDS) {
    return 0;
  }
  const u = elapsed / MELEE_IMPACT_WINDOW_SECONDS;
  for (let index = 1; index < impactKeys.length; index++) {
    const end = impactKeys[index];
    const start = impactKeys[index - 1];
    if (end && start && u <= end[0]) {
      return start[1] + (end[1] - start[1]) * smoothstep((u - start[0]) / (end[0] - start[0]));
    }
  }
  return 0;
}
/** A real contact marker is required; no marker means no accent. */
export function meleeImpactMarker(
  markers: Readonly<Record<string, number>> | undefined,
): number | undefined {
  const contact = markers?.['contact'];
  return typeof contact === 'number' && Number.isFinite(contact) && contact >= 0
    ? contact
    : undefined;
}
/** Sabre, hilt, butt, bayonet and lance hits carry more mass than knife or fist. */
export function meleeImpactChestRadians(gesture: string | undefined, equipment: string): number {
  const heavy =
    equipment === 'blade' || equipment === 'lance' || gesture === 'butt' || gesture === 'bayonet';
  return heavy ? MELEE_IMPACT_HEAVY_CHEST_RADIANS : MELEE_IMPACT_LIGHT_CHEST_RADIANS;
}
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
const rotation = (node: Object3D) => node.getWorldQuaternion(new Quaternion());
function worldRotation(node: Object3D, value: Quaternion) {
  node.quaternion.copy(rotation(required(node.parent)).invert().multiply(value));
  node.updateWorldMatrix(false, true);
}

/** Layer a bounded impact accent onto a melee attack clip at its contact
 * marker. Only the torso and head are modified, so the arms keep their
 * authored relative pose and the later contact fit still owns the hands.
 * Cached per body, source clip and weapon class. */
export function meleeImpactClip(
  source: AnimationClip,
  body: Object3D,
  bones: Record<string, string>,
  semantic: string,
  markers: Readonly<Record<string, number>> | undefined,
): AnimationClip {
  const [posture, action, equipment = ''] = semantic.split('.');
  const marker = meleeImpactMarker(markers);
  if (!posture || action === undefined || !meleeGestures.has(action) || marker === undefined) {
    return source;
  }
  const chestRadians = meleeImpactChestRadians(action, equipment),
    heavy = chestRadians === MELEE_IMPACT_HEAVY_CHEST_RADIANS;
  let clips = cache.get(body);
  if (!clips) {
    cache.set(body, (clips = new WeakMap()));
  }
  let variants = clips.get(source);
  if (!variants) {
    clips.set(source, (variants = new Map<string, AnimationClip>()));
  }
  const key = heavy ? 'heavy' : 'light',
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
  if (!spine || !chest || !neck || !head) {
    variants.set(key, source);
    return source;
  }
  const modified = [...new Set([spine, chest, neck, head])];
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
          marker,
          marker + MELEE_IMPACT_ATTACK_SECONDS,
          marker + MELEE_IMPACT_WINDOW_SECONDS,
        ]
          .filter((time) => time >= 0 && time <= source.duration)
          .map(Math.fround),
      ),
    ].sort((left, right) => left - right);
  const pairs: [Object3D, Object3D][] = [];
  model.traverse((node) => {
    const twin = sampler.getObjectByName(node.name);
    if (twin) {
      pairs.push([node, twin]);
    }
  });
  const values = new Map(modified.map((node) => [node, [] as number[]]));
  // Sample on a pristine skeleton: the mixer skips unchanged tracks, which
  // would otherwise leave a bone at its previous pose.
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
    const impulse = meleeImpactEnvelope(time - marker);
    if (impulse !== 0) {
      const headBefore = rotation(head),
        pitch = chestRadians * impulse;
      // Positive is forward pitch, so a positive impulse compresses into the hit.
      worldRotation(
        spine,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), pitch * MELEE_IMPACT_SPINE_SHARE)
          .multiply(rotation(spine)),
      );
      worldRotation(
        chest,
        new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), pitch * (1 - MELEE_IMPACT_SPINE_SHARE))
          .multiply(rotation(chest)),
      );
      // Counter the torso so the gaze keeps its target.
      const headDriven = rotation(head),
        correction = headBefore.clone().multiply(headDriven.clone().invert());
      worldRotation(
        neck,
        new Quaternion()
          .identity()
          .slerp(correction, MELEE_IMPACT_HEAD_COUNTER_SHARE)
          .multiply(rotation(neck)),
      );
      worldRotation(head, headBefore);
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
