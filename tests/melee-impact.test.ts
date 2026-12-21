import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, LoopRepeat, Quaternion, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { publishedActor } from './published-actor-fixture.ts';

const {
  MELEE_IMPACT_ATTACK_SECONDS,
  MELEE_IMPACT_HEAVY_CHEST_RADIANS,
  MELEE_IMPACT_LIGHT_CHEST_RADIANS,
  MELEE_IMPACT_MAX_CHEST_RADIANS,
  MELEE_IMPACT_WINDOW_SECONDS,
  meleeImpactChestRadians,
  meleeImpactClip,
  meleeImpactEnvelope,
  meleeImpactMarker,
} = await import('../apps/web/lib/three/melee-impact.ts');

void test('the impact envelope is zero outside the window and overshoots once', () => {
  assert.equal(meleeImpactEnvelope(-0.01), 0);
  assert.equal(meleeImpactEnvelope(0), 0);
  assert.equal(meleeImpactEnvelope(MELEE_IMPACT_WINDOW_SECONDS), 0);
  assert.equal(meleeImpactEnvelope(MELEE_IMPACT_WINDOW_SECONDS + 0.01), 0);
  let peak = 0,
    trough = 0;
  for (let index = 0; index <= 1000; index++) {
    const value = meleeImpactEnvelope((MELEE_IMPACT_WINDOW_SECONDS * index) / 1000);
    assert.ok(value >= -0.3 - 1e-12 && value <= 1 + 1e-12, String(value));
    peak = Math.max(peak, value);
    trough = Math.min(trough, value);
  }
  assert.ok(peak > 0.99, String(peak));
  assert.ok(trough < -0.2, String(trough));
  assert.ok(
    meleeImpactEnvelope(MELEE_IMPACT_ATTACK_SECONDS) >
      meleeImpactEnvelope(MELEE_IMPACT_ATTACK_SECONDS + 0.08),
  );
});

void test('only a real contact marker selects the accent', () => {
  assert.equal(meleeImpactMarker({ contact: 0.42 }), 0.42);
  assert.equal(meleeImpactMarker({ shot: 0.1 }), undefined);
  assert.equal(meleeImpactMarker({ contact: Number.NaN }), undefined);
  assert.equal(meleeImpactMarker(undefined), undefined);
});

void test('heavy strikes use the larger named bound', () => {
  assert.ok(MELEE_IMPACT_HEAVY_CHEST_RADIANS > MELEE_IMPACT_LIGHT_CHEST_RADIANS);
  assert.equal(MELEE_IMPACT_MAX_CHEST_RADIANS, MELEE_IMPACT_HEAVY_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('slash', 'blade'), MELEE_IMPACT_HEAVY_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('butt', 'long-gun'), MELEE_IMPACT_HEAVY_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('bayonet', 'long-gun'), MELEE_IMPACT_HEAVY_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('thrust', 'lance'), MELEE_IMPACT_HEAVY_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('slash', 'knife'), MELEE_IMPACT_LIGHT_CHEST_RADIANS);
  assert.equal(meleeImpactChestRadians('punch', 'unarmed'), MELEE_IMPACT_LIGHT_CHEST_RADIANS);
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
const markersOf = (clip: AnimationClip) =>
  asset.clips.find((value) => value.name === clip.name)?.markers;
type Sample = {
  time: number;
  chestPitch: number;
  headForward: Vector3;
  supportInFiring: Vector3;
  supportRotationInFiring: Quaternion;
  footLeft: Vector3;
  footRight: Vector3;
};
function sample(clip: AnimationClip, times: number[]): Sample[] {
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
  MELEE_IMPACT_ATTACK_SECONDS,
  0.1,
  0.18,
  MELEE_IMPACT_WINDOW_SECONDS,
  0.3,
];
function timesFor(marker: number, duration: number) {
  return offsets.map((offset) => marker + offset).filter((time) => time >= 0 && time <= duration);
}
function atTime(samples: Sample[], time: number): Sample {
  const found = samples.find((sample) => Math.abs(sample.time - time) < 1e-9);
  assert.ok(found, `Missing sample at ${time}`);
  return found;
}
const cases = [
    ['stand.slash.blade', true],
    ['stand.punch.unarmed', false],
    ['stand.butt.long-gun', true],
  ] as const,
  measured = cases.map(([name, heavy]) => {
    const clip = source(name),
      markers = markersOf(clip),
      marker = meleeImpactMarker(markers);
    assert.ok(marker !== undefined, name);
    const driven = meleeImpactClip(clip, asset.body.scene, bones, name, markers),
      times = timesFor(marker, clip.duration);
    return {
      name,
      heavy,
      marker,
      clip,
      markers,
      driven,
      native: sample(clip, times),
      recoiled: sample(driven, times),
    };
  });

void test('melee clips compress at contact, settle inside the window and respect class bounds', () => {
  for (const { name, heavy, marker, native, recoiled } of measured) {
    const delta = (time: number) =>
      atTime(recoiled, time).chestPitch - atTime(native, time).chestPitch;
    assert.ok(Math.abs(delta(marker - 0.05)) < 1e-4, `${name} before`);
    assert.ok(Math.abs(delta(marker)) < 1e-4, `${name} marker`);
    assert.ok(Math.abs(delta(marker + MELEE_IMPACT_WINDOW_SECONDS)) < 1e-4, `${name} end`);
    assert.ok(Math.abs(delta(marker + 0.3)) < 1e-4, `${name} after`);
    const deltas = native.map((value) => delta(value.time)),
      peak = delta(marker + MELEE_IMPACT_ATTACK_SECONDS),
      bound = heavy ? MELEE_IMPACT_HEAVY_CHEST_RADIANS : MELEE_IMPACT_LIGHT_CHEST_RADIANS;
    assert.ok(peak > 0, `${name} compresses`);
    assert.ok(peak <= bound + 0.02, `${name} ${peak} > ${bound}`);
    assert.ok(peak >= bound * 0.5, `${name} ${peak} too small`);
    assert.ok(
      deltas.every((value) => Math.abs(value) <= bound + 0.02),
      `${name} bounded`,
    );
    assert.ok(
      deltas.some((value) => value < -0.001),
      `${name} overshoots`,
    );
    assert.ok(Math.max(...deltas) <= peak + 1e-9, `${name} peak is not the maximum`);
  }
  const peaks = measured.map(
    (value) =>
      atTime(value.recoiled, value.marker + MELEE_IMPACT_ATTACK_SECONDS).chestPitch -
      atTime(value.native, value.marker + MELEE_IMPACT_ATTACK_SECONDS).chestPitch,
  );
  const [sabre, punch] = peaks;
  assert.ok(sabre !== undefined && punch !== undefined);
  assert.ok(sabre > punch, 'sabre stronger than punch');
});

void test('the gaze stays on target and the feet stay planted', () => {
  for (const { native, recoiled } of measured) {
    for (const [index, value] of recoiled.entries()) {
      const before = native[index];
      assert.ok(before);
      assert.ok(value.headForward.angleTo(before.headForward) < 1e-3);
      assert.ok(value.footLeft.distanceTo(before.footLeft) < 1e-9);
      assert.ok(value.footRight.distanceTo(before.footRight) < 1e-9);
    }
  }
});

void test('a two-hand melee grip keeps the support hand on the primary hand', () => {
  const twoHanded = measured.find((value) => value.name === 'stand.butt.long-gun');
  assert.ok(twoHanded);
  for (const [index, value] of twoHanded.recoiled.entries()) {
    const before = twoHanded.native[index];
    assert.ok(before);
    assert.ok(value.supportInFiring.distanceTo(before.supportInFiring) < 1e-6);
    assert.ok(value.supportRotationInFiring.angleTo(before.supportRotationInFiring) < 1e-3);
  }
});

void test('the accent is cached per body, clip and class and never touches non-melee clips', () => {
  const first = measured[0];
  assert.ok(first);
  assert.equal(
    meleeImpactClip(first.clip, asset.body.scene, bones, first.name, first.markers),
    first.driven,
  );
  const aim = source('stand.aim.long-gun'),
    walk = source('stand.walk.unarmed'),
    fire = source('stand.fire.long-gun');
  assert.equal(
    meleeImpactClip(aim, asset.body.scene, bones, 'stand.aim.long-gun', markersOf(aim)),
    aim,
  );
  assert.equal(
    meleeImpactClip(walk, asset.body.scene, bones, 'stand.walk.unarmed', markersOf(walk)),
    walk,
  );
  assert.equal(
    meleeImpactClip(fire, asset.body.scene, bones, 'stand.fire.long-gun', markersOf(fire)),
    fire,
  );
});
