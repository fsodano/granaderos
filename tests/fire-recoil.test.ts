import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, LoopRepeat, Quaternion, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { publishedActor } from './published-actor-fixture.ts';

const {
  FIRE_RECOIL_ATTACK_SECONDS,
  FIRE_RECOIL_FALLBACK_MARKER_FRACTION,
  FIRE_RECOIL_HEAD_COUNTER_SHARE,
  FIRE_RECOIL_LONG_GUN_CHEST_RADIANS,
  FIRE_RECOIL_MAX_CHEST_RADIANS,
  FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS,
  FIRE_RECOIL_SHOULDER_RADIANS,
  FIRE_RECOIL_WINDOW_SECONDS,
  FIRE_RECOIL_WRIST_RADIANS,
  firearmChestRadians,
  fireRecoilClip,
  fireRecoilEnvelope,
  fireRecoilMarker,
} = await import('../apps/web/lib/three/fire-recoil.ts');

void test('the recoil envelope is zero outside the shot window and peaks after the marker', () => {
  const marker = 0.4;
  assert.equal(fireRecoilEnvelope(marker - 0.01, marker), 0);
  assert.equal(fireRecoilEnvelope(marker, marker), 0);
  assert.ok(Math.abs(fireRecoilEnvelope(marker + FIRE_RECOIL_WINDOW_SECONDS, marker)) < 1e-12);
  assert.equal(fireRecoilEnvelope(marker + FIRE_RECOIL_WINDOW_SECONDS + 0.01, marker), 0);
  assert.ok(Math.abs(fireRecoilEnvelope(marker + FIRE_RECOIL_ATTACK_SECONDS, marker) - 1) < 1e-12);
  let previous = 0,
    peak = 0;
  for (let index = 0; index <= 1000; index++) {
    const time = marker + (FIRE_RECOIL_WINDOW_SECONDS * index) / 1000,
      value = fireRecoilEnvelope(time, marker);
    assert.ok(value >= 0 && value <= 1);
    if (time <= marker + FIRE_RECOIL_ATTACK_SECONDS) {
      assert.ok(value >= previous - 1e-12);
    } else {
      assert.ok(value <= previous + 1e-12);
    }
    previous = value;
    peak = Math.max(peak, value);
  }
  assert.ok(peak > 0.9999, String(peak));
});

void test('the shot marker is preferred over the fallbacks', () => {
  assert.equal(fireRecoilMarker(1, { shot: 0.2, contact: 0.3, release: 0.4 }), 0.2);
  assert.equal(fireRecoilMarker(1, { contact: 0.3, release: 0.4 }), 0.3);
  assert.equal(fireRecoilMarker(1, { release: 0.4 }), 0.4);
  assert.equal(fireRecoilMarker(1, {}), FIRE_RECOIL_FALLBACK_MARKER_FRACTION);
  assert.equal(fireRecoilMarker(1, undefined), FIRE_RECOIL_FALLBACK_MARKER_FRACTION);
  assert.equal(fireRecoilMarker(1, { shot: Number.NaN }), FIRE_RECOIL_FALLBACK_MARKER_FRACTION);
});

void test('torso response bounds are explicit and the long gun is larger', () => {
  assert.equal(firearmChestRadians('long-gun'), FIRE_RECOIL_LONG_GUN_CHEST_RADIANS);
  assert.equal(firearmChestRadians('short-gun'), FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS);
  assert.ok(FIRE_RECOIL_LONG_GUN_CHEST_RADIANS > FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS);
  assert.equal(FIRE_RECOIL_MAX_CHEST_RADIANS, FIRE_RECOIL_LONG_GUN_CHEST_RADIANS);
  assert.ok(FIRE_RECOIL_HEAD_COUNTER_SHARE > 0 && FIRE_RECOIL_HEAD_COUNTER_SHARE <= 1);
});

const asset = await publishedActor('granadero');
const bones = asset.manifest.bones;
function boneIn(root: Object3D, role: string): Object3D {
  const found = root.getObjectByName(bones[role] ?? role);
  if (!found) {
    throw Error(`Missing bone: ${role}`);
  }
  return found;
}
function skeletonCopy(node: Object3D): Object3D {
  const copy = node.clone(false);
  for (const child of node.children) {
    copy.add(skeletonCopy(child));
  }
  return copy;
}
const forward = (node: Object3D) =>
  new Vector3(0, 0, 1).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
const pitch = (value: Vector3) => Math.asin(Math.max(-1, Math.min(1, -value.y)));
const source = (name: string): AnimationClip => {
  const clip = asset.animation.animations.find((value) => value.name === name);
  if (!clip) {
    throw Error(`Missing clip: ${name}`);
  }
  return clip;
};
const walkFire = source('stand.fire.long-gun'),
  pistolFire = source('stand.fire.short-gun'),
  aim = source('stand.aim.long-gun'),
  longMarkers = asset.clips.find((clip) => clip.name === walkFire.name)?.markers,
  shortMarkers = asset.clips.find((clip) => clip.name === pistolFire.name)?.markers,
  longMarker = fireRecoilMarker(walkFire.duration, longMarkers),
  shortMarker = fireRecoilMarker(pistolFire.duration, shortMarkers);
type Sample = {
  time: number;
  chestPitch: number;
  headForward: Vector3;
  supportInFiring: Vector3;
  supportRotationInFiring: Quaternion;
  firingHandRotation: Quaternion;
  footLeft: Vector3;
  footRight: Vector3;
};
function sample(clip: AnimationClip, times: number[]): Sample[] {
  // Sample on a pristine skeleton, then copy into a working copy. A mixer
  // skips writing a bone whose value did not change, which would otherwise
  // leave an externally reset bone at rest instead of the authored pose.
  const sampler = skeletonCopy(asset.body.scene),
    working = skeletonCopy(asset.body.scene),
    pairs: [Object3D, Object3D][] = [];
  working.traverse((node) => {
    const twin = sampler.getObjectByName(node.name);
    if (twin) {
      pairs.push([node, twin]);
    }
  });
  const chest = boneIn(working, 'chest'),
    head = boneIn(working, 'head'),
    firingHand = boneIn(working, 'handRight'),
    supportHand = boneIn(working, 'handLeft'),
    footLeft = boneIn(working, 'footLeft'),
    footRight = boneIn(working, 'footRight'),
    mixer = new AnimationMixer(sampler),
    action = mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();
  const result: Sample[] = [];
  try {
    for (const time of times) {
      action.time = time;
      mixer.update(0);
      for (const [target, twin] of pairs) {
        target.quaternion.copy(twin.quaternion);
        target.position.copy(twin.position);
        target.scale.copy(twin.scale);
      }
      working.updateMatrixWorld(true);
      const firingRotation = firingHand.getWorldQuaternion(new Quaternion());
      result.push({
        time,
        chestPitch: pitch(forward(chest)),
        headForward: forward(head),
        supportInFiring: firingHand.worldToLocal(supportHand.getWorldPosition(new Vector3())),
        supportRotationInFiring: firingRotation
          .clone()
          .invert()
          .multiply(supportHand.getWorldQuaternion(new Quaternion())),
        firingHandRotation: firingRotation,
        footLeft: footLeft.getWorldPosition(new Vector3()),
        footRight: footRight.getWorldPosition(new Vector3()),
      });
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(sampler);
  }
  return result;
}
const offsets = [
    -0.05,
    0,
    FIRE_RECOIL_ATTACK_SECONDS,
    0.08,
    0.15,
    0.22,
    FIRE_RECOIL_WINDOW_SECONDS,
    0.35,
  ],
  times = (marker: number, duration: number) =>
    offsets.map((offset) => marker + offset).filter((time) => time >= 0 && time <= duration),
  longTimes = times(longMarker, walkFire.duration),
  shortTimes = times(shortMarker, pistolFire.duration),
  longDriven = fireRecoilClip(
    walkFire,
    asset.body.scene,
    bones,
    'stand.fire.long-gun',
    longMarkers,
    true,
    'handRight',
  ),
  shortDriven = fireRecoilClip(
    pistolFire,
    asset.body.scene,
    bones,
    'stand.fire.short-gun',
    shortMarkers,
    false,
    'handRight',
  ),
  longNative = sample(walkFire, longTimes),
  longRecoiled = sample(longDriven, longTimes),
  shortNative = sample(pistolFire, shortTimes),
  shortRecoiled = sample(shortDriven, shortTimes);
function atTime(samples: Sample[], time: number): Sample {
  const found = samples.find((sample) => Math.abs(sample.time - time) < 1e-9);
  assert.ok(found, `Missing sample at ${time}`);
  return found;
}
const chestDelta = (native: Sample[], driven: Sample[], time: number) =>
  atTime(driven, time).chestPitch - atTime(native, time).chestPitch;

void test('fire clips recoil after their marker and decay inside the window', () => {
  for (const [native, driven, marker, bound] of [
    [longNative, longRecoiled, longMarker, firearmChestRadians('long-gun')],
    [shortNative, shortRecoiled, shortMarker, firearmChestRadians('short-gun')],
  ] as const) {
    const before = chestDelta(native, driven, marker - 0.05),
      at = chestDelta(native, driven, marker),
      peak = chestDelta(native, driven, marker + FIRE_RECOIL_ATTACK_SECONDS),
      settled = chestDelta(native, driven, marker + FIRE_RECOIL_WINDOW_SECONDS),
      after = chestDelta(native, driven, marker + 0.35);
    assert.ok(Math.abs(before) < 1e-4, `before ${before}`);
    assert.ok(Math.abs(at) < 1e-4, `marker ${at}`);
    assert.ok(peak < 0, 'a shot pitches the torso back');
    assert.ok(-peak <= bound + 0.005, `${-peak} > ${bound}`);
    assert.ok(-peak >= bound * 0.9, `${-peak} too small`);
    assert.ok(Math.abs(settled) < 1e-4, `window end ${settled}`);
    assert.ok(Math.abs(after) < 1e-4, `after ${after}`);
    for (const [index, value] of driven.entries()) {
      const previous = native[index];
      assert.ok(previous);
      assert.ok(
        Math.abs(value.chestPitch - previous.chestPitch) <= bound + 0.005,
        `${value.chestPitch - previous.chestPitch}`,
      );
    }
  }
  assert.ok(
    -chestDelta(longNative, longRecoiled, longMarker + FIRE_RECOIL_ATTACK_SECONDS) >
      -chestDelta(shortNative, shortRecoiled, shortMarker + FIRE_RECOIL_ATTACK_SECONDS),
  );
});

void test('the gaze stays on target and the feet stay planted', () => {
  for (const [native, driven] of [
    [longNative, longRecoiled],
    [shortNative, shortRecoiled],
  ] as const) {
    for (const [index, value] of driven.entries()) {
      const before = native[index];
      assert.ok(before);
      assert.ok(
        value.headForward.angleTo(before.headForward) < 1e-3,
        `gaze ${value.headForward.angleTo(before.headForward)}`,
      );
      assert.ok(value.footLeft.distanceTo(before.footLeft) < 1e-9);
      assert.ok(value.footRight.distanceTo(before.footRight) < 1e-9);
    }
  }
});

void test('a two-hand grip keeps the support hand on the fore-end', () => {
  for (const [index, value] of longRecoiled.entries()) {
    const before = longNative[index];
    assert.ok(before);
    assert.ok(value.supportInFiring.distanceTo(before.supportInFiring) < 1e-6);
    assert.ok(value.supportRotationInFiring.angleTo(before.supportRotationInFiring) < 1e-3);
  }
});

void test('the wrist kick is bounded and only a one-hand shot gets it', () => {
  const wrist = (native: Sample[], driven: Sample[], time: number) =>
    atTime(native, time).firingHandRotation.angleTo(atTime(driven, time).firingHandRotation);
  const longWrist = wrist(longNative, longRecoiled, longMarker + FIRE_RECOIL_ATTACK_SECONDS),
    shortWrist = wrist(shortNative, shortRecoiled, shortMarker + FIRE_RECOIL_ATTACK_SECONDS);
  assert.ok(shortWrist > longWrist);
  assert.ok(
    shortWrist <=
      FIRE_RECOIL_SHORT_GUN_CHEST_RADIANS +
        FIRE_RECOIL_SHOULDER_RADIANS +
        FIRE_RECOIL_WRIST_RADIANS +
        0.01,
  );
  assert.ok(longWrist <= FIRE_RECOIL_LONG_GUN_CHEST_RADIANS + 0.01);
});

void test('the recoil is cached per body, clip and variant and never applies to aim', () => {
  assert.equal(
    fireRecoilClip(
      walkFire,
      asset.body.scene,
      bones,
      'stand.fire.long-gun',
      longMarkers,
      true,
      'handRight',
    ),
    longDriven,
  );
  assert.notEqual(longDriven, shortDriven);
  assert.equal(
    fireRecoilClip(
      aim,
      asset.body.scene,
      bones,
      'stand.aim.long-gun',
      undefined,
      true,
      'handRight',
    ),
    aim,
  );
  assert.equal(
    fireRecoilClip(
      walkFire,
      asset.body.scene,
      bones,
      'stand.walk.long-gun',
      undefined,
      true,
      'handRight',
    ),
    walkFire,
  );
});
