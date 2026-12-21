import { Bone } from 'three';
import {
  AnimationClip,
  AnimationMixer,
  KeyframeTrack,
  LoopOnce,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';

/** Overlap shares of the transition fade: legs commit first, the spine follows,
 * the head stabilizes early and the arms arrive last. */
export const MOTION_BRIDGE_LEG_SHARE = 0.5;
export const MOTION_BRIDGE_SPINE_SHARE = 0.7;
export const MOTION_BRIDGE_HEAD_SHARE = 0.35;
export const MOTION_BRIDGE_ARM_SHARE = 1;
export const MOTION_BRIDGE_KEYFRAMES = 12;
export const MOTION_BRIDGE_CACHE_LIMIT = 24;
const MOTION_BRIDGE_MIN_OFFSET = 1e-6;
export type MotionBridgeGroup = 'legs' | 'spine' | 'head' | 'arms';
export type BonePose = { quaternion: Quaternion; position: Vector3; scale: Vector3 };
export type SkeletonPose = ReadonlyMap<string, BonePose>;

const groupShares: Record<MotionBridgeGroup, number> = {
  legs: MOTION_BRIDGE_LEG_SHARE,
  spine: MOTION_BRIDGE_SPINE_SHARE,
  head: MOTION_BRIDGE_HEAD_SHARE,
  arms: MOTION_BRIDGE_ARM_SHARE,
};
const legBones = /^(Root|pelvis|thigh_|calf_|foot_|ball_|toe_)/,
  headBones = /^(neck_|head|eye_|jaw)/,
  armBones = /^(clavicle_|upperarm_|lowerarm_|hand_|index_|middle_|pinky_|ring_|thumb_)/;
/** Sockets must ride their parent group or an attached weapon would lag the
 * hand that carries it. */
export function motionBridgeGroup(name: string): MotionBridgeGroup {
  if (name.startsWith('socket_hand')) {
    return 'arms';
  }
  if (name.startsWith('socket_hip')) {
    return 'legs';
  }
  if (legBones.test(name)) {
    return 'legs';
  }
  if (headBones.test(name)) {
    return 'head';
  }
  if (armBones.test(name)) {
    return 'arms';
  }
  return 'spine';
}
/** Remaining offset of a group at `elapsed`: one at the start, zero once that
 * group's share of the fade is spent. Smoothstep avoids a velocity step. */
export function motionBridgeEnvelope(
  group: MotionBridgeGroup,
  elapsed: number,
  fade: number,
): number {
  const span = fade * groupShares[group];
  if (!(span > 0) || !Number.isFinite(span)) {
    return 0;
  }
  const t = Math.max(0, Math.min(1, elapsed / span));
  return 1 - t * t * (3 - 2 * t);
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
export function captureSkeletonPose(root: Object3D): SkeletonPose {
  const pose = new Map<string, BonePose>();
  root.traverse((node) => {
    if (node instanceof Bone) {
      pose.set(node.name, {
        quaternion: node.quaternion.clone(),
        position: node.position.clone(),
        scale: node.scale.clone(),
      });
    }
  });
  return pose;
}
/** Sample one clip time on a pristine copy. A single evaluation cannot be
 * affected by the mixer's skipped writes for unchanged tracks. */
export function sampleClipPose(body: Object3D, clip: AnimationClip, time: number): SkeletonPose {
  const model = skeletonCopy(body),
    mixer = new AnimationMixer(model),
    action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  action.time = Math.max(0, Math.min(time, clip.duration));
  mixer.update(0);
  const pose = captureSkeletonPose(model);
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  return pose;
}
const rest = {
  quaternion: new Quaternion(),
  position: new Vector3(),
  scale: new Vector3(1, 1, 1),
};
const poseKey = (pose: SkeletonPose): string =>
  [...pose.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([name, value]) =>
      [
        name,
        value.quaternion.x,
        value.quaternion.y,
        value.quaternion.z,
        value.quaternion.w,
        value.position.x,
        value.position.y,
        value.position.z,
        value.scale.x,
        value.scale.y,
        value.scale.z,
      ].join(','),
    )
    .join(';');
const cache = new Map<string, AnimationClip>();
/** Blend clip for an outgoing pose and an incoming pose. It is an additive
 * offset: at the first key it reproduces `outgoing` on top of `incoming`, and
 * every group reaches identity by the end, so the handover is exact. */
export function motionBridgeClip(
  outgoing: SkeletonPose,
  incoming: SkeletonPose,
  fade: number,
): AnimationClip {
  if (!(fade > 0) || !Number.isFinite(fade)) {
    throw Error(`Invalid motion bridge duration: ${fade}`);
  }
  const times = Array.from({ length: MOTION_BRIDGE_KEYFRAMES }, (_, index) =>
      Math.fround((fade * index) / (MOTION_BRIDGE_KEYFRAMES - 1)),
    ),
    names = new Set([...outgoing.keys(), ...incoming.keys()]),
    tracks: KeyframeTrack[] = [],
    identity = new Quaternion();
  for (const name of names) {
    const from = outgoing.get(name) ?? rest,
      to = incoming.get(name) ?? rest,
      group = motionBridgeGroup(name),
      quaternionOffset = to.quaternion.clone().invert().multiply(from.quaternion),
      positionOffset = from.position.clone().sub(to.position),
      scaleOffset = from.scale.clone().sub(to.scale),
      quaternions: number[] = [],
      positions: number[] = [],
      scales: number[] = [];
    for (const time of times) {
      const remaining = motionBridgeEnvelope(group, time, fade),
        quaternion = identity.clone().slerp(quaternionOffset, remaining);
      quaternions.push(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
      positions.push(
        positionOffset.x * remaining,
        positionOffset.y * remaining,
        positionOffset.z * remaining,
      );
      scales.push(scaleOffset.x * remaining, scaleOffset.y * remaining, scaleOffset.z * remaining);
    }
    if (quaternionOffset.angleTo(identity) > MOTION_BRIDGE_MIN_OFFSET) {
      tracks.push(new QuaternionKeyframeTrack(`${name}.quaternion`, times, quaternions));
    }
    if (positionOffset.lengthSq() > MOTION_BRIDGE_MIN_OFFSET ** 2) {
      tracks.push(new VectorKeyframeTrack(`${name}.position`, times, positions));
    }
    if (scaleOffset.lengthSq() > MOTION_BRIDGE_MIN_OFFSET ** 2) {
      tracks.push(new VectorKeyframeTrack(`${name}.scale`, times, scales));
    }
  }
  return new AnimationClip(`motion-bridge:${fade.toFixed(3)}`, fade, tracks);
}
/** Deterministic, bounded cache for repeated identical transitions. */
export function cachedMotionBridgeClip(
  outgoing: SkeletonPose,
  incoming: SkeletonPose,
  fade: number,
): AnimationClip {
  const key = `${fade}:${poseKey(outgoing)}|${poseKey(incoming)}`,
    found = cache.get(key);
  if (found) {
    return found;
  }
  const clip = motionBridgeClip(outgoing, incoming, fade);
  if (cache.size >= MOTION_BRIDGE_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
  cache.set(key, clip);
  return clip;
}
