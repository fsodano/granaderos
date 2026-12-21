import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, LoopRepeat, Quaternion, Vector3 } from 'three';
import { publishedActor } from './published-actor-fixture.ts';

const {
  LOCOMOTION_CROUCH_WALK_LEAN_RADIANS,
  LOCOMOTION_HEAD_LEAD_RADIANS,
  LOCOMOTION_MAX_ARM_SWING_METRES,
  LOCOMOTION_MAX_INTENSITY,
  LOCOMOTION_MAX_LEAN_RADIANS,
  LOCOMOTION_MOUNTED_LEAN_RADIANS,
  LOCOMOTION_RUN_LEAN_RADIANS,
  LOCOMOTION_STRAFE_LEAN_RADIANS,
  LOCOMOTION_WALK_LEAN_RADIANS,
  locomotionCrouchLeanRadians,
  locomotionDriveClip,
  locomotionDriveIntensity,
  locomotionLeanRadians,
  locomotionMountedLeanRadians,
  locomotionStrafeLeanRadians,
} = await import('../apps/web/lib/three/locomotion-drive.ts');

const asset = await publishedActor('granadero');
const bones = asset.manifest.bones;
const bone = (role: string) => {
  const found = asset.body.scene.getObjectByName(bones[role] ?? role);
  if (!found) {
    throw Error(`Missing bone: ${role}`);
  }
  return found;
};
const hips = bone('hips'),
  chest = bone('chest'),
  head = bone('head'),
  handLeft = bone('handLeft'),
  handRight = bone('handRight'),
  footLeft = bone('footLeft'),
  footRight = bone('footRight');
const source = (name: string) => {
  const clip = asset.animation.animations.find((value) => value.name === name);
  if (!clip) {
    throw Error(`Missing clip: ${name}`);
  }
  return clip;
};
const bothHands = { handLeft: true, handRight: true },
  noHands = { handLeft: false, handRight: false },
  walk = source('stand.walk.unarmed'),
  run = source('stand.run.unarmed'),
  strafeLeft = source('stand.strafeLeft.unarmed'),
  strafeRight = source('stand.strafeRight.unarmed'),
  crouchWalk = source('crouch.walk.unarmed'),
  mountedWalk = source('mounted.walk.unarmed'),
  mountedRun = source('mounted.run.unarmed'),
  aim = source('stand.aim.long-gun'),
  walkFree = locomotionDriveClip(walk, asset.body.scene, bones, 'stand.walk.unarmed', {
    speed: 2,
    freeHands: bothHands,
  }),
  walkHeld = locomotionDriveClip(walk, asset.body.scene, bones, 'stand.walk.unarmed', {
    speed: 2,
    freeHands: noHands,
  }),
  runFree = locomotionDriveClip(run, asset.body.scene, bones, 'stand.run.unarmed', {
    speed: 4,
    freeHands: bothHands,
  }),
  strafeFree = locomotionDriveClip(
    strafeLeft,
    asset.body.scene,
    bones,
    'stand.strafeLeft.unarmed',
    { speed: 1.11, freeHands: bothHands },
  ),
  strafeHeld = locomotionDriveClip(
    strafeLeft,
    asset.body.scene,
    bones,
    'stand.strafeLeft.unarmed',
    { speed: 1.11, freeHands: noHands },
  ),
  strafeRightFree = locomotionDriveClip(
    strafeRight,
    asset.body.scene,
    bones,
    'stand.strafeRight.unarmed',
    { speed: 1.11, freeHands: bothHands },
  ),
  crouchFree = locomotionDriveClip(crouchWalk, asset.body.scene, bones, 'crouch.walk.unarmed', {
    speed: 2,
    freeHands: bothHands,
  }),
  mountedWalkFree = locomotionDriveClip(
    mountedWalk,
    asset.body.scene,
    bones,
    'mounted.walk.unarmed',
    { speed: 4, freeHands: bothHands },
  ),
  mountedRunFree = locomotionDriveClip(mountedRun, asset.body.scene, bones, 'mounted.run.unarmed', {
    speed: 4,
    freeHands: bothHands,
  }),
  mountedWalkHeld = locomotionDriveClip(
    mountedWalk,
    asset.body.scene,
    bones,
    'mounted.walk.unarmed',
    { speed: 4, freeHands: noHands },
  );

type Sample = {
  chestPitch: number;
  chestRoll: number;
  headForward: Vector3;
  swingLeft: number;
  swingRight: number;
  elbowLeft: number;
  elbowRight: number;
  handChest: Vector3;
  handChestRotation: Quaternion;
  footLeft: Vector3;
  footRight: Vector3;
  footLeftRotation: Quaternion;
  footRightRotation: Quaternion;
  hips: Vector3;
  hipsRotation: Quaternion;
};
const forward = (node: typeof hips, out = new Vector3()) =>
  out.set(0, 0, 1).applyQuaternion(node.getWorldQuaternion(new Quaternion()));
const pitch = (value: Vector3) => Math.asin(Math.max(-1, Math.min(1, -value.y)));
const elbow = (hand: typeof hips) => {
  const middle = hand.parent,
    shoulder = middle?.parent;
  if (!middle || !shoulder) {
    throw Error('Missing arm chain');
  }
  const a = shoulder
      .getWorldPosition(new Vector3())
      .distanceTo(middle.getWorldPosition(new Vector3())),
    b = middle.getWorldPosition(new Vector3()).distanceTo(hand.getWorldPosition(new Vector3())),
    c = shoulder.getWorldPosition(new Vector3()).distanceTo(hand.getWorldPosition(new Vector3()));
  return Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - c * c) / (2 * a * b))));
};
function sample(clip: typeof walk, count = 48): Sample[] {
  const mixer = new AnimationMixer(asset.body.scene),
    action = mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();
  const result: Sample[] = [];
  try {
    for (let index = 0; index <= count; index++) {
      action.time = (clip.duration * index) / count;
      mixer.update(0);
      asset.body.scene.updateMatrixWorld(true);
      const origin = hips.getWorldPosition(new Vector3()),
        facing = forward(hips);
      facing.y = 0;
      facing.normalize();
      const swing = (hand: typeof hips) => {
        const shoulder = hand.parent?.parent;
        if (!shoulder) {
          throw Error('Missing shoulder');
        }
        const start = shoulder.getWorldPosition(new Vector3()).sub(origin),
          end = hand.getWorldPosition(new Vector3()).sub(origin);
        return end.sub(start).dot(facing);
      };
      const chestRotation = chest.getWorldQuaternion(new Quaternion());
      result.push({
        chestPitch: pitch(forward(chest)),
        chestRoll: Math.asin(
          Math.max(-1, Math.min(1, new Vector3(0, 1, 0).applyQuaternion(chestRotation).x)),
        ),
        headForward: forward(head),
        swingLeft: swing(handLeft),
        swingRight: swing(handRight),
        elbowLeft: elbow(handLeft),
        elbowRight: elbow(handRight),
        handChest: chest.worldToLocal(handRight.getWorldPosition(new Vector3())),
        handChestRotation: chestRotation
          .invert()
          .multiply(handRight.getWorldQuaternion(new Quaternion())),
        footLeft: footLeft.getWorldPosition(new Vector3()),
        footRight: footRight.getWorldPosition(new Vector3()),
        footLeftRotation: footLeft.getWorldQuaternion(new Quaternion()),
        footRightRotation: footRight.getWorldQuaternion(new Quaternion()),
        hips: hips.getWorldPosition(new Vector3()),
        hipsRotation: hips.getWorldQuaternion(new Quaternion()),
      });
    }
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(asset.body.scene);
  }
  return result;
}
const walkNative = sample(walk),
  walkFreeSamples = sample(walkFree),
  walkHeldSamples = sample(walkHeld),
  runNative = sample(run),
  runFreeSamples = sample(runFree),
  strafeNative = sample(strafeLeft),
  strafeFreeSamples = sample(strafeFree),
  strafeHeldSamples = sample(strafeHeld),
  strafeRightNative = sample(strafeRight),
  strafeRightFreeSamples = sample(strafeRightFree),
  crouchNative = sample(crouchWalk),
  crouchFreeSamples = sample(crouchFree),
  mountedWalkNative = sample(mountedWalk),
  mountedWalkSamples = sample(mountedWalkFree),
  mountedRunNative = sample(mountedRun),
  mountedRunSamples = sample(mountedRunFree),
  mountedHeldSamples = sample(mountedWalkHeld);
const span = (values: number[]) => Math.max(...values) - Math.min(...values);
function at<Value>(values: readonly Value[], index: number): Value {
  const value = values[index];
  if (value === undefined) {
    throw new RangeError(`Missing sample ${index}`);
  }
  return value;
}

void test('locomotion drive is inert at rest and outside walk/run', () => {
  assert.equal(locomotionDriveIntensity('walk', 0), 0);
  assert.equal(locomotionDriveIntensity('run', Number.NaN), 0);
  for (const [clip, semantic] of [
    [walk, 'stand.walk.unarmed'],
    [strafeLeft, 'stand.strafeLeft.unarmed'],
    [crouchWalk, 'crouch.walk.unarmed'],
    [mountedWalk, 'mounted.walk.unarmed'],
  ] as const) {
    assert.equal(
      locomotionDriveClip(clip, asset.body.scene, bones, semantic, {
        speed: 0,
        freeHands: bothHands,
      }),
      clip,
    );
  }
  assert.equal(
    locomotionDriveClip(aim, asset.body.scene, bones, 'stand.aim.long-gun', {
      speed: 2,
      freeHands: bothHands,
    }),
    aim,
  );
  assert.equal(locomotionDriveIntensity('walk', 2), 1);
  assert.equal(locomotionDriveIntensity('run', 4), 1);
  assert.equal(locomotionDriveIntensity('run', 100), LOCOMOTION_MAX_INTENSITY);
  assert.equal(locomotionLeanRadians('run', 1), LOCOMOTION_RUN_LEAN_RADIANS);
  assert.equal(locomotionLeanRadians('walk', 1), LOCOMOTION_WALK_LEAN_RADIANS);
  assert.equal(locomotionLeanRadians('run', 0), 0);
  assert.equal(locomotionCrouchLeanRadians(1), LOCOMOTION_CROUCH_WALK_LEAN_RADIANS);
  assert.equal(locomotionStrafeLeanRadians(1), LOCOMOTION_STRAFE_LEAN_RADIANS);
  assert.equal(locomotionCrouchLeanRadians(0), 0);
  assert.equal(locomotionStrafeLeanRadians(0), 0);
  assert.ok(LOCOMOTION_CROUCH_WALK_LEAN_RADIANS < LOCOMOTION_WALK_LEAN_RADIANS);
  assert.equal(LOCOMOTION_MAX_LEAN_RADIANS, LOCOMOTION_RUN_LEAN_RADIANS * LOCOMOTION_MAX_INTENSITY);
});

void test('walk and run lean forward within the declared bound', () => {
  const delta = (native: Sample[], driven: Sample[]) =>
    native.map((sample, index) => at(driven, index).chestPitch - sample.chestPitch);
  const walkDelta = delta(walkNative, walkFreeSamples),
    runDelta = delta(runNative, runFreeSamples);
  for (const value of [...walkDelta, ...runDelta]) {
    assert.ok(value >= -1e-9, `lean regressed: ${value}`);
    assert.ok(value <= LOCOMOTION_MAX_LEAN_RADIANS + 0.02, `lean too large: ${value}`);
  }
  assert.ok(Math.max(...walkDelta) > 0.02);
  assert.ok(Math.max(...runDelta) > Math.max(...walkDelta) + 0.05);
});

void test('gaze stays forward while the torso pitches', () => {
  for (const [native, driven] of [
    [walkNative, walkFreeSamples],
    [runNative, runFreeSamples],
    [mountedWalkNative, mountedWalkSamples],
    [mountedRunNative, mountedRunSamples],
  ] as const) {
    native.forEach((sample, index) => {
      const angle = sample.headForward.angleTo(at(driven, index).headForward);
      assert.ok(angle <= LOCOMOTION_HEAD_LEAD_RADIANS + 1e-3, String(angle));
    });
  }
});

void test('free arms swing further and flex while held arms keep their grip', () => {
  for (const hand of ['Left', 'Right'] as const) {
    const swing = `swing${hand}` as const,
      elbowKey = `elbow${hand}` as const;
    const gained =
      span(walkFreeSamples.map((value) => value[swing])) -
      span(walkNative.map((value) => value[swing]));
    assert.ok(gained > 0.02, `${hand} swing gain ${gained}`);
    assert.ok(gained <= 2 * LOCOMOTION_MAX_ARM_SWING_METRES + 0.03, `${hand} swing ${gained}`);
    assert.ok(
      Math.min(...walkFreeSamples.map((value) => value[elbowKey])) <
        Math.min(...walkNative.map((value) => value[elbowKey])),
      `${hand} elbow flex`,
    );
  }
  walkNative.forEach((sample, index) => {
    const held = at(walkHeldSamples, index);
    assert.ok(sample.handChest.distanceTo(held.handChest) < 1e-6);
    assert.ok(sample.handChestRotation.angleTo(held.handChestRotation) < 1e-3);
    // Mixer accumulation noise alone is ~1e-3 rad on a repeated run.
    assert.ok(Math.abs(sample.elbowLeft - held.elbowLeft) < 1e-3);
    assert.ok(Math.abs(sample.elbowRight - held.elbowRight) < 1e-3);
  });
  mountedWalkNative.forEach((sample, index) => {
    const held = at(mountedHeldSamples, index);
    assert.ok(sample.handChest.distanceTo(held.handChest) < 1e-6);
    assert.ok(sample.handChestRotation.angleTo(held.handChestRotation) < 1e-3);
  });
});

void test('planted feet keep their world transform', () => {
  for (const [native, driven] of [
    [walkNative, walkFreeSamples],
    [walkNative, walkHeldSamples],
    [runNative, runFreeSamples],
    [strafeNative, strafeFreeSamples],
    [strafeNative, strafeHeldSamples],
    [crouchNative, crouchFreeSamples],
    [mountedWalkNative, mountedWalkSamples],
    [mountedRunNative, mountedRunSamples],
  ] as const) {
    let positionDrift = 0,
      rotationDrift = 0;
    native.forEach((sample, index) => {
      const other = at(driven, index);
      positionDrift = Math.max(
        positionDrift,
        sample.footLeft.distanceTo(other.footLeft),
        sample.footRight.distanceTo(other.footRight),
      );
      rotationDrift = Math.max(
        rotationDrift,
        sample.footLeftRotation.angleTo(other.footLeftRotation),
        sample.footRightRotation.angleTo(other.footRightRotation),
      );
    });
    assert.ok(positionDrift < 1e-6, `foot position ${positionDrift}`);
    // Replaying the same clip already differs by ~1.4e-3 rad at the mixer's
    // accumulation buffers, so the threshold is that noise floor.
    assert.ok(rotationDrift < 2e-3, `foot rotation ${rotationDrift}`);
  }
});

void test('the drive is cached per body, clip and variant', () => {
  assert.equal(
    locomotionDriveClip(walk, asset.body.scene, bones, 'stand.walk.unarmed', {
      speed: 2,
      freeHands: bothHands,
    }),
    walkFree,
  );
  assert.equal(
    locomotionDriveClip(strafeLeft, asset.body.scene, bones, 'stand.strafeLeft.unarmed', {
      speed: 1.11,
      freeHands: bothHands,
    }),
    strafeFree,
  );
  assert.equal(
    locomotionDriveClip(crouchWalk, asset.body.scene, bones, 'crouch.walk.unarmed', {
      speed: 2,
      freeHands: bothHands,
    }),
    crouchFree,
  );
  assert.equal(
    locomotionDriveClip(mountedWalk, asset.body.scene, bones, 'mounted.walk.unarmed', {
      speed: 4,
      freeHands: bothHands,
    }),
    mountedWalkFree,
  );
  assert.notEqual(walkFree, walkHeld);
  assert.notEqual(walkFree, runFree);
  assert.notEqual(strafeFree, strafeHeld);
  assert.notEqual(strafeFree, strafeRightFree);
  assert.notEqual(mountedWalkFree, mountedRunFree);
  assert.notEqual(mountedWalkFree, mountedWalkHeld);
  assert.notEqual(mountedWalkFree, walkFree);
  assert.notEqual(
    walkFree,
    locomotionDriveClip(walk, asset.body.scene, bones, 'stand.walk.unarmed', {
      speed: 1.5,
      freeHands: bothHands,
    }),
  );
});

void test('strafe leans laterally into the movement without adding forward pitch', () => {
  const rollDelta = (native: Sample[], driven: Sample[]) =>
    native.map((value, index) => at(driven, index).chestRoll - value.chestRoll);
  const left = rollDelta(strafeNative, strafeFreeSamples),
    right = rollDelta(strafeRightNative, strafeRightFreeSamples);
  assert.ok(Math.max(...left) > 0.01, `left ${Math.max(...left)}`);
  assert.ok(Math.min(...right) < -0.01, `right ${Math.min(...right)}`);
  for (const value of [...left, ...right]) {
    assert.ok(
      Math.abs(value) <= LOCOMOTION_STRAFE_LEAN_RADIANS * LOCOMOTION_MAX_INTENSITY + 0.02,
      String(value),
    );
  }
  strafeNative.forEach((value, index) => {
    const pitchDelta = at(strafeFreeSamples, index).chestPitch - value.chestPitch;
    // The roll is around the forward axis; the residual is mixer float noise.
    assert.ok(Math.abs(pitchDelta) < 0.01, `pitch ${pitchDelta}`);
  });
});

void test('mounted movement leans less than a standing run at equal speed', () => {
  const maxDelta = (native: Sample[], driven: Sample[]) =>
    Math.max(
      ...native.map((value, index) => Math.abs(at(driven, index).chestPitch - value.chestPitch)),
    );
  const walk = maxDelta(mountedWalkNative, mountedWalkSamples),
    run = maxDelta(mountedRunNative, mountedRunSamples),
    standingRun = maxDelta(runNative, runFreeSamples),
    bound = LOCOMOTION_MOUNTED_LEAN_RADIANS * LOCOMOTION_MAX_INTENSITY + 0.02;
  assert.ok(walk > 0.005, String(walk));
  assert.ok(run > 0.005, String(run));
  assert.ok(walk <= bound, `walk ${walk}`);
  assert.ok(run <= bound, `run ${run}`);
  assert.ok(run < standingRun, `${run} !< ${standingRun}`);
  assert.equal(locomotionMountedLeanRadians(0), 0);
});

void test('mounted movement keeps the seat, hips and feet untouched', () => {
  for (const [native, driven] of [
    [mountedWalkNative, mountedWalkSamples],
    [mountedRunNative, mountedRunSamples],
    [mountedWalkNative, mountedHeldSamples],
  ] as const) {
    native.forEach((value, index) => {
      const other = at(driven, index);
      assert.ok(value.hips.distanceTo(other.hips) < 1e-6);
      assert.ok(value.hipsRotation.angleTo(other.hipsRotation) < 2e-3);
      assert.ok(value.footLeft.distanceTo(other.footLeft) < 1e-6);
      assert.ok(value.footRight.distanceTo(other.footRight) < 1e-6);
      assert.ok(value.footLeftRotation.angleTo(other.footLeftRotation) < 2e-3);
      assert.ok(value.footRightRotation.angleTo(other.footRightRotation) < 2e-3);
    });
  }
});

void test('crouch walk leans less than standing walk at the same speed', () => {
  const maxDelta = (native: Sample[], driven: Sample[]) =>
    Math.max(
      ...native.map((value, index) => Math.abs(at(driven, index).chestPitch - value.chestPitch)),
    );
  const standing = maxDelta(walkNative, walkFreeSamples),
    crouched = maxDelta(crouchNative, crouchFreeSamples);
  assert.ok(crouched > 0.005, String(crouched));
  assert.ok(crouched < standing, `${crouched} !< ${standing}`);
  assert.ok(
    crouched <= LOCOMOTION_CROUCH_WALK_LEAN_RADIANS * LOCOMOTION_MAX_INTENSITY + 0.02,
    String(crouched),
  );
});

void test('strafe and crouch keep the gaze bounded and held hands exact', () => {
  for (const [native, driven] of [
    [strafeNative, strafeFreeSamples],
    [strafeRightNative, strafeRightFreeSamples],
    [crouchNative, crouchFreeSamples],
  ] as const) {
    native.forEach((value, index) => {
      const angle = value.headForward.angleTo(at(driven, index).headForward);
      assert.ok(angle <= LOCOMOTION_HEAD_LEAD_RADIANS + 1e-3, String(angle));
    });
  }
  strafeNative.forEach((value, index) => {
    const held = at(strafeHeldSamples, index);
    assert.ok(value.handChest.distanceTo(held.handChest) < 1e-6);
    assert.ok(value.handChestRotation.angleTo(held.handChestRotation) < 1e-3);
  });
});

function fingerprint(clip: typeof walk): string {
  const values: number[] = [];
  for (const track of [...clip.tracks].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  )) {
    for (const character of track.name) {
      values.push(character.charCodeAt(0));
    }
    values.push(...Array.from(track.times), ...Array.from(track.values));
  }
  let hash = 2166136261;
  const bytes = new Uint8Array(new Float32Array(values).buffer);
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
void test('standing walk and run stay byte-identical to the previous drive', () => {
  // Captured from the implementation before strafe and crouch support.
  assert.equal(fingerprint(walkFree), '87005f25');
  assert.equal(fingerprint(walkHeld), '2b98becd');
  assert.equal(fingerprint(runFree), 'a4a56c94');
  // Captured before mounted support was added.
  assert.equal(fingerprint(strafeFree), '33acd056');
  assert.equal(fingerprint(strafeRightFree), '58a24d41');
  assert.equal(fingerprint(crouchFree), 'bb20c1df');
});
