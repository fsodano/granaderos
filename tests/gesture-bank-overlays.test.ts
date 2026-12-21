import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, LoopRepeat, Quaternion, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import type { ActorVisual } from '../apps/web/lib/three/presentation.ts';
import { publishedActor } from './published-actor-fixture.ts';

const { ActorRuntime } = await import('../apps/web/lib/three/actor-runtime.ts');
const {
  FIRE_RECOIL_ATTACK_SECONDS,
  FIRE_RECOIL_MAX_CHEST_RADIANS,
  FIRE_RECOIL_WINDOW_SECONDS,
  fireRecoilMarker,
} = await import('../apps/web/lib/three/fire-recoil.ts');
const { MELEE_IMPACT_MAX_CHEST_RADIANS, MELEE_IMPACT_WINDOW_SECONDS, meleeImpactMarker } =
  await import('../apps/web/lib/three/melee-impact.ts');

const { selectActorClipVariant } = await import('../packages/game/public/game-runtime-api.ts');

const asset = await publishedActor('granadero');
const bones = asset.manifest.bones;
const clipSpec = (name: string) => asset.clips.find((clip) => clip.name === name);

/** The runtime picks strike variants from the cue id; find one that does. */
function cueForVariant(base: string, target: string, duration: number, action: string) {
  for (let index = 0; index < 500; index++) {
    const id = `bank-variant-${index}`;
    if (selectActorClipVariant(base, id) === target) {
      return { id, action, startedAt: 0, durationMs: duration * 1000 };
    }
  }
  throw Error(`No cue selects ${target}`);
}

function visual(overrides: Partial<ActorVisual> = {}): ActorVisual {
  return {
    key: 'unit:bank',
    id: 'bank',
    kind: 'unit',
    appearance: 'granadero',
    skin: 'light',
    side: 'player',
    tacticalLevel: 0,
    position: [0, 0, 0],
    yaw: 0,
    posture: 'standing',
    mounted: false,
    action: 'idle',
    idleAction: 'idle',
    relaxedIdle: false,
    equipment: 'unarmed',
    items: [],
    garments: { headwear: null, outfit: null, legwear: null },
    selected: false,
    bodyHeights: { head: 1.7, torso: 1.2, legs: 0.6 },
    ...overrides,
  };
}

function skeletonCopy(node: Object3D): Object3D {
  const hasBone = (part: Object3D): boolean =>
    Boolean((part as Object3D & { isBone?: boolean }).isBone) || part.children.some(hasBone);
  const copy = node.clone(false);
  for (const child of node.children) {
    if (hasBone(child) || child.children.length) {
      copy.add(skeletonCopy(child));
    }
  }
  return copy;
}

function boneIn(root: Object3D, role: string): Object3D {
  const found = root.getObjectByName(bones[role] ?? role);
  if (!found) {
    throw Error(`Missing bone: ${role}`);
  }
  return found;
}

type Pose = {
  time: number;
  chest: number;
  gaze: Vector3;
  footLeft: Vector3;
  footRight: Vector3;
  handLeft: Vector3;
  handRight: Vector3;
};
const forward = (node: Object3D) =>
  new Vector3(0, 0, 1).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
const pitch = (value: Vector3) => Math.asin(Math.max(-1, Math.min(1, -value.y)));

function poseOf(root: Object3D, time: number): Pose {
  root.updateMatrixWorld(true);
  return {
    time,
    chest: pitch(forward(boneIn(root, 'chest'))),
    gaze: forward(boneIn(root, 'head')),
    footLeft: boneIn(root, 'footLeft').getWorldPosition(new Vector3()),
    footRight: boneIn(root, 'footRight').getWorldPosition(new Vector3()),
    handLeft: boneIn(root, 'handLeft').getWorldPosition(new Vector3()),
    handRight: boneIn(root, 'handRight').getWorldPosition(new Vector3()),
  };
}

function sampleAuthored(clip: AnimationClip, times: number[]): Pose[] {
  const sampler = skeletonCopy(asset.body.scene);
  const working = skeletonCopy(asset.body.scene);
  const pairs: [Object3D, Object3D][] = [];
  working.traverse((node) => {
    const twin = sampler.getObjectByName(node.name);
    if (twin) {
      pairs.push([node, twin]);
    }
  });
  const mixer = new AnimationMixer(sampler);
  const action = mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();
  const result: Pose[] = [];
  try {
    for (const time of times) {
      action.time = Math.min(time, clip.duration);
      mixer.update(0);
      for (const [target, twin] of pairs) {
        target.quaternion.copy(twin.quaternion);
        target.position.copy(twin.position);
        target.scale.copy(twin.scale);
      }
      result.push(poseOf(working, time));
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(sampler);
  }
  return result;
}

type PlayingAction = { time: number; timeScale: number; getClip(): AnimationClip };
function isPlayingAction(value: unknown): value is PlayingAction {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return (
    typeof Reflect.get(value, 'time') === 'number' &&
    typeof Reflect.get(value, 'getClip') === 'function'
  );
}

function sampleRuntime(actor: ActorVisual, times: number[]): { poses: Pose[]; clip: string } {
  const runtime = new ActorRuntime(asset, actor);
  try {
    runtime.update(actor, 0);
    const action: unknown = Reflect.get(runtime, 'action');
    assert.ok(isPlayingAction(action));
    const poses: Pose[] = [];
    for (const time of times) {
      action.time = Math.min(time, action.getClip().duration);
      action.timeScale = 0;
      runtime.tick(0, time * 1000);
      poses.push(poseOf(runtime.model, time));
    }
    return { poses, clip: action.getClip().name };
  } finally {
    runtime.dispose();
  }
}

function timesFor(duration: number, hz = 60): number[] {
  const count = Math.max(2, Math.ceil(duration * hz));
  return Array.from({ length: count + 1 }, (_, index) => (duration * index) / count);
}

/** A uniform grid plus exact marker-relative instants used by assertions. */
function timesWith(duration: number, extras: number[], hz = 60): number[] {
  return [
    ...new Set([
      ...timesFor(duration, hz),
      ...extras.filter((time) => time >= 0 && time <= duration),
    ]),
  ].sort((left, right) => left - right);
}

function at(poses: Pose[], time: number): Pose {
  const found = poses.find((pose) => Math.abs(pose.time - time) < 1e-9);
  assert.ok(found, `Missing sample at ${time}`);
  return found;
}

const source = (name: string): AnimationClip => {
  const clip = asset.animation.animations.find((value) => value.name === name);
  if (!clip) {
    throw Error(`Missing clip: ${name}`);
  }
  return clip;
};

function weaponItem(equipment: string | undefined): string | undefined {
  return equipment === 'long-gun'
    ? '1800'
    : equipment === 'short-gun'
      ? '1805'
      : equipment === 'blade'
        ? '1809'
        : undefined;
}

function fireVisual(name: string): ActorVisual {
  const spec = clipSpec(name);
  assert.ok(spec, name);
  const equipment = name.includes('long-gun') ? 'long-gun' : 'short-gun';
  return visual({
    action: 'fire',
    posture: spec.posture ?? 'standing',
    mounted: spec.posture === 'mounted',
    equipment,
    items: [{ id: weaponItem(equipment) ?? '1800', reference: 'primary', socket: 'handRight' }],
  });
}

function meleeVisual(name: string): ActorVisual {
  const spec = clipSpec(name);
  assert.ok(spec, name);
  const knife = name.includes('.knife');
  const lance = name.includes('.lance');
  const equipment =
    knife || lance
      ? 'blade'
      : name.includes('long-gun')
        ? 'long-gun'
        : name.includes('short-gun')
          ? 'short-gun'
          : name.includes('blade')
            ? 'blade'
            : 'unarmed';
  const id = knife ? '1813' : lance ? '1812' : equipment === 'blade' ? '1809' : undefined;
  return visual({
    action: spec.gesture === 'bayonet' ? 'bayonet' : 'strike',
    posture: spec.posture ?? 'standing',
    mounted: spec.posture === 'mounted',
    equipment,
    ...(id ? { items: [{ id, reference: 'blade', socket: 'handRight' }] } : {}),
  });
}

const fireClips = asset.clips.filter((clip) => clip.gesture === 'fire');
const meleeClips = asset.clips.filter((clip) =>
  ['slash', 'thrust', 'punch', 'butt', 'bayonet'].includes(clip.gesture ?? ''),
);
assert.ok(fireClips.length >= 8, `${fireClips.length}`);
assert.ok(meleeClips.length >= 20, `${meleeClips.length}`);

void test('every fire clip recoils after its shot, stays bounded and settles', () => {
  for (const spec of fireClips) {
    const clip = source(spec.name);
    const marker = fireRecoilMarker(clip.duration, spec.markers);
    const times = timesWith(clip.duration, [
      marker - 0.05,
      marker,
      marker + FIRE_RECOIL_ATTACK_SECONDS,
      marker + FIRE_RECOIL_WINDOW_SECONDS,
    ]);
    const runtime = sampleRuntime(fireVisual(spec.name), times);
    const authored = sampleAuthored(clip, times);
    assert.equal(runtime.clip, spec.name);
    const delta = (time: number) => at(runtime.poses, time).chest - at(authored, time).chest;
    assert.ok(Math.abs(delta(marker - 0.05)) < 1e-4, `${spec.name} before`);
    assert.ok(Math.abs(delta(marker)) < 1e-4, `${spec.name} marker`);
    assert.ok(
      Math.abs(delta(marker + FIRE_RECOIL_WINDOW_SECONDS)) < 1e-4,
      `${spec.name} window end`,
    );
    const peak = delta(marker + FIRE_RECOIL_ATTACK_SECONDS);
    assert.ok(peak < 0, `${spec.name} pitches back`);
    assert.ok(-peak <= FIRE_RECOIL_MAX_CHEST_RADIANS + 0.005, `${spec.name} ${-peak}`);
    assert.ok(-peak >= FIRE_RECOIL_MAX_CHEST_RADIANS * 0.5, `${spec.name} too small`);
    for (const [index, pose] of runtime.poses.entries()) {
      const before = authored[index];
      assert.ok(before);
      // The recoil itself holds the gaze; the prone and crouch stance
      // support own the head there and are bounded by their own fit test.
      if (spec.posture !== 'prone' && spec.posture !== 'crouched') {
        assert.ok(pose.gaze.angleTo(before.gaze) < 1e-3, `${spec.name} gaze`);
      }
      // Crouch keeps the foot as its exact solve target; prone extends the
      // leg but keeps the ankle height and orientation, so ground contact is
      // unchanged there.
      if (spec.posture === 'prone') {
        assert.ok(
          Math.abs(pose.footLeft.y - before.footLeft.y) < 1e-5,
          `${spec.name} foot left at ${pose.time}: ${pose.footLeft.y} vs ${before.footLeft.y}`,
        );
        assert.ok(
          Math.abs(pose.footRight.y - before.footRight.y) < 1e-5,
          `${spec.name} foot right at ${pose.time}: ${pose.footRight.y} vs ${before.footRight.y}`,
        );
      } else {
        const footTolerance = spec.posture === 'crouched' ? 1e-6 : 1e-9;
        assert.ok(
          pose.footLeft.distanceTo(before.footLeft) < footTolerance,
          `${spec.name} foot left`,
        );
        assert.ok(
          pose.footRight.distanceTo(before.footRight) < footTolerance,
          `${spec.name} foot right`,
        );
      }
    }
  }
});

void test('a two-hand fire grip keeps the support hand fixed through the shot', () => {
  // Crouch and prone have their own support-hand solve (stance-support.test.ts);
  // here the authored grip must survive untouched.
  for (const spec of fireClips.filter(
    (clip) =>
      clip.name.includes('long-gun') &&
      !clip.name.startsWith('crouch.') &&
      !clip.name.startsWith('prone.'),
  )) {
    const clip = source(spec.name);
    const times = timesFor(clip.duration);
    const runtime = sampleRuntime(fireVisual(spec.name), times);
    const authored = sampleAuthored(clip, times);
    for (const [index, pose] of runtime.poses.entries()) {
      const before = authored[index];
      assert.ok(before);
      // Both hands ride the same rigid torso chain, so their separation is
      // exactly the authored one.
      assert.ok(
        Math.abs(
          pose.handLeft.distanceTo(pose.handRight) - before.handLeft.distanceTo(before.handRight),
        ) < 1e-6,
        `${spec.name} support grip`,
      );
    }
  }
});

void test('every melee contact carries a bounded accent with an overshoot', () => {
  for (const spec of meleeClips) {
    const clip = source(spec.name);
    const marker = meleeImpactMarker(spec.markers);
    const actor = meleeVisual(spec.name);
    if (spec.variant) {
      const base = spec.name.slice(0, -(spec.variant.length + 1));
      actor.cue = cueForVariant(base, spec.name, clip.duration, actor.action);
    }
    const extras =
      marker === undefined ? [] : [marker - 0.05, marker, marker + MELEE_IMPACT_WINDOW_SECONDS];
    const times = timesWith(clip.duration, extras).filter(
      (time) => !actor.cue || time < clip.duration - 1e-3,
    );
    const runtime = sampleRuntime(actor, times);
    const authored = sampleAuthored(clip, times);
    assert.equal(runtime.clip, spec.name);
    const delta = (time: number) => at(runtime.poses, time).chest - at(authored, time).chest;
    if (marker === undefined) {
      for (const [index, pose] of runtime.poses.entries()) {
        const before = authored[index];
        assert.ok(before);
        assert.ok(Math.abs(pose.chest - before.chest) < 1e-9, `${spec.name} untouched`);
      }
      continue;
    }
    assert.ok(Math.abs(delta(marker - 0.05)) < 1e-4, `${spec.name} before`);
    assert.ok(Math.abs(delta(marker)) < 1e-4, `${spec.name} marker`);
    assert.ok(
      Math.abs(delta(marker + MELEE_IMPACT_WINDOW_SECONDS)) < 1e-4,
      `${spec.name} window end`,
    );
    const values = times.map((time) => delta(time));
    const peak = Math.max(...values);
    assert.ok(peak > 0, `${spec.name} compresses`);
    assert.ok(peak <= MELEE_IMPACT_MAX_CHEST_RADIANS + 0.02, `${spec.name} ${peak}`);
    assert.ok(
      values.every((value) => Math.abs(value) <= MELEE_IMPACT_MAX_CHEST_RADIANS + 0.02),
      `${spec.name} bounded`,
    );
    assert.ok(
      values.some((value) => value < -0.001),
      `${spec.name} overshoots`,
    );
    for (const [index, pose] of runtime.poses.entries()) {
      const before = authored[index];
      assert.ok(before);
      // Crouch keeps the foot as its exact solve target; prone extends the
      // leg but keeps the ankle height and orientation, so ground contact is
      // unchanged there.
      if (spec.posture === 'prone') {
        assert.ok(
          Math.abs(pose.footLeft.y - before.footLeft.y) < 1e-5,
          `${spec.name} foot left at ${pose.time}: ${pose.footLeft.y} vs ${before.footLeft.y}`,
        );
        assert.ok(
          Math.abs(pose.footRight.y - before.footRight.y) < 1e-5,
          `${spec.name} foot right at ${pose.time}: ${pose.footRight.y} vs ${before.footRight.y}`,
        );
      } else {
        const footTolerance = spec.posture === 'crouched' ? 1e-6 : 1e-9;
        assert.ok(
          pose.footLeft.distanceTo(before.footLeft) < footTolerance,
          `${spec.name} foot left`,
        );
        assert.ok(
          pose.footRight.distanceTo(before.footRight) < footTolerance,
          `${spec.name} foot right`,
        );
      }
    }
  }
});

void test('non-combat gestures play exactly the authored clip', () => {
  const cases: { name: string; actor: ActorVisual }[] = [
    { name: 'stand.reload.long-gun', actor: visual({ action: 'reload', equipment: 'long-gun' }) },
    { name: 'stand.gesture.heal', actor: visual({ action: 'heal', equipment: 'unarmed' }) },
    {
      name: 'stand.gesture.throw',
      actor: visual({ action: 'throwGrenade', equipment: 'unarmed' }),
    },
    { name: 'life.climbUp', actor: visual({ action: 'climbUp', equipment: 'unarmed' }) },
    { name: 'life.mount', actor: visual({ action: 'mount', equipment: 'unarmed' }) },
    {
      name: 'transition.stand.prone',
      actor: visual({ action: 'stance:standing:prone', posture: 'standing', equipment: 'unarmed' }),
    },
  ];
  for (const testCase of cases) {
    const clip = source(testCase.name);
    const times = timesFor(clip.duration, 30);
    const runtime = sampleRuntime(testCase.actor, times);
    const authored = sampleAuthored(clip, times);
    assert.equal(runtime.clip, testCase.name);
    for (const [index, pose] of runtime.poses.entries()) {
      const before = authored[index];
      assert.ok(before);
      assert.ok(Math.abs(pose.chest - before.chest) < 1e-9, `${testCase.name} chest`);
      assert.ok(pose.gaze.angleTo(before.gaze) < 1e-9, `${testCase.name} gaze`);
      assert.ok(pose.handLeft.distanceTo(before.handLeft) < 1e-9, `${testCase.name} left hand`);
      assert.ok(pose.handRight.distanceTo(before.handRight) < 1e-9, `${testCase.name} right hand`);
    }
  }
});
