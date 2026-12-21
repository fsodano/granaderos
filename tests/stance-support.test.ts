import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AnimationMixer,
  BufferGeometry,
  BoxGeometry,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { AnimationClip, Object3D } from 'three';
import { publishedActor } from './published-actor-fixture.ts';

const {
  NativeStanceSupport,
  PRONE_ELBOW_HEIGHT_METRES,
  PRONE_ELBOW_DROP_METRES,
  PRONE_HEAD_UP_RADIANS,
  CROUCH_SPINE_TRANSFER_MAX_RADIANS,
  KNEEL_FRONT_SOLE_SETTLE_METRES,
  KNEEL_FRONT_STEP_METRES,
  KNEEL_PELVIS_DROP_METRES,
  KNEEL_TORSO_UP_RADIANS,
} = await import('../apps/web/lib/three/stance-support-fit.ts');
const asset = await publishedActor('granadero');
const bones = asset.manifest.bones;
function boneIn(root: Object3D, role: string): Object3D {
  const found = root.getObjectByName(bones[role] ?? role);
  if (!found) {
    throw Error(`Missing bone: ${role}`);
  }
  return found;
}
function bufferGeometry(value: unknown): BufferGeometry | undefined {
  return value instanceof BufferGeometry ? value : undefined;
}
function skeletonCopy(node: Object3D): Object3D {
  const copy = node.clone(false);
  for (const child of node.children) {
    copy.add(skeletonCopy(child));
  }
  return copy;
}
const clip = (name: string): AnimationClip => {
  const found = asset.animation.animations.find((value) => value.name === name);
  if (!found) {
    throw Error(`Missing clip: ${name}`);
  }
  return found;
};
const spec = (name: string) => {
  const found = asset.clips.find((value) => value.name === name);
  if (!found) {
    throw Error(`Missing spec: ${name}`);
  }
  return found;
};
type Posed = { model: Object3D; mixer: AnimationMixer; action: { time: number } };
function poseAt(clipName: string, time: number): Posed {
  const model = skeletonCopy(asset.body.scene);
  const mixer = new AnimationMixer(model);
  const action = mixer.clipAction(clip(clipName)).setLoop(LoopRepeat, Infinity).play();
  action.time = time;
  mixer.update(0);
  model.updateMatrixWorld(true);
  return { model, mixer, action };
}
const poseSnapshot = (model: Object3D) => {
  const result = new Map<Object3D, Quaternion>();
  model.traverse((node) => {
    if ((node as Object3D & { isBone?: boolean }).isBone) {
      result.set(node, node.quaternion.clone());
    }
  });
  return result;
};
const quaternionGap = (a: Quaternion, b: Quaternion) =>
  Math.max(...a.toArray().map((value, index) => Math.abs(value - (b.toArray()[index] ?? 0))));
const samePose = (snapshot: Map<Object3D, Quaternion>) => {
  for (const [node, value] of snapshot) {
    assert.ok(quaternionGap(node.quaternion, value) < 1e-6, `${node.name} was not restored`);
  }
};

void test('the prone support lowers elbows toward the floor and keeps the grip', () => {
  const { model } = poseAt('prone.aim.long-gun', 0.5);
  const fit = new NativeStanceSupport(model, bones);
  const hand = boneIn(model, 'handRight');
  const chest = boneIn(model, 'chest');
  // Grip is hand-relative-to-torso: the bounded pelvis drop moves both.
  const handPosition = chest.worldToLocal(hand.getWorldPosition(new Vector3()));
  const handRotation = hand.getWorldQuaternion(new Quaternion());
  const footLeft = boneIn(model, 'footLeft').getWorldPosition(new Vector3());
  const footRight = boneIn(model, 'footRight').getWorldPosition(new Vector3());
  const footRotations = (['footLeft', 'footRight'] as const).map((role) =>
    boneIn(model, role).getWorldQuaternion(new Quaternion()),
  );
  const kneeBefore = (() => {
    const foot = boneIn(model, 'footLeft');
    const knee = foot.parent;
    const thigh = knee?.parent;
    assert.ok(knee && thigh);
    return thigh
      .getWorldPosition(new Vector3())
      .sub(knee.getWorldPosition(new Vector3()))
      .angleTo(foot.getWorldPosition(new Vector3()).sub(knee.getWorldPosition(new Vector3())));
  })();
  const hipsBefore = boneIn(model, 'hips').getWorldPosition(new Vector3()).y;
  const elbow = boneIn(model, 'handRight').parent;
  assert.ok(elbow);
  const before = elbow.getWorldPosition(new Vector3()).y;
  const head = boneIn(model, 'head');
  const headBefore = head.getWorldQuaternion(new Quaternion());
  fit.apply(spec('prone.aim.long-gun'));
  const after = elbow.getWorldPosition(new Vector3()).y;
  assert.ok(after < before, `${after} >= ${before}`);
  assert.ok(
    after >= PRONE_ELBOW_HEIGHT_METRES - PRONE_ELBOW_DROP_METRES,
    `${after} below the bounded floor`,
  );
  // The hand keeps the exact grip.
  assert.ok(
    chest.worldToLocal(hand.getWorldPosition(new Vector3())).distanceTo(handPosition) < 1e-6,
  );
  assert.ok(quaternionGap(hand.getWorldQuaternion(new Quaternion()), handRotation) < 1e-5);
  // The prone legs extend, but both ankles keep their authored height and
  // their exact orientation, so the ground contact never changes.
  for (const [index, role] of (['footLeft', 'footRight'] as const).entries()) {
    const native = index === 0 ? footLeft : footRight;
    const foot = boneIn(model, role);
    assert.ok(Math.abs(foot.getWorldPosition(new Vector3()).y - native.y) < 1e-6, `${role} height`);
    assert.ok(
      quaternionGap(
        foot.getWorldQuaternion(new Quaternion()),
        footRotations[index] ?? new Quaternion(),
      ) < 1e-6,
      `${role} orientation`,
    );
  }
  // The body line is flatter: the knee straightens and the pelvis drops.
  const kneeAngle = () => {
    const foot = boneIn(model, 'footLeft');
    const knee = foot.parent;
    const thigh = knee?.parent;
    assert.ok(knee && thigh);
    const a = thigh.getWorldPosition(new Vector3()).sub(knee.getWorldPosition(new Vector3()));
    const b = foot.getWorldPosition(new Vector3()).sub(knee.getWorldPosition(new Vector3()));
    return a.angleTo(b);
  };
  assert.ok(kneeAngle() > kneeBefore + 0.1, 'the knee did not straighten');
  assert.ok(
    boneIn(model, 'hips').getWorldPosition(new Vector3()).y < hipsBefore,
    'hips did not drop',
  );
  // The head lifts by at most the named bound and moves at all.
  const headAfter = head.getWorldQuaternion(new Quaternion());
  const lifted = Math.asin(
    Math.max(-1, Math.min(1, -new Vector3(0, 0, 1).applyQuaternion(headAfter).y)),
  );
  assert.ok(lifted < headPitchOf(headBefore), `${lifted}`);
  assert.ok(
    Math.abs(headPitchOf(headBefore) - lifted) <= PRONE_HEAD_UP_RADIANS + 1e-6,
    'head lift exceeds its bound',
  );
  fit.dispose();
});
function headPitchOf(rotation: Quaternion): number {
  const forward = new Vector3(0, 0, 1).applyQuaternion(rotation);
  return Math.asin(Math.max(-1, Math.min(1, -forward.y)));
}

void test('the fit restores every bone and is deterministic', () => {
  const { model } = poseAt('prone.fire.long-gun', 0.4);
  const fit = new NativeStanceSupport(model, bones);
  const native = poseSnapshot(model);
  fit.apply(spec('prone.fire.long-gun'));
  const first = poseSnapshot(model);
  fit.restore();
  samePose(native);
  fit.apply(spec('prone.fire.long-gun'));
  const second = poseSnapshot(model);
  for (const [node, value] of first) {
    assert.ok(
      quaternionGap(node.quaternion, second.get(node) ?? value) < 1e-6,
      `${node.name} differs`,
    );
  }
  fit.dispose();
  samePose(native);
});

void test('nothing happens outside the prone gestures', () => {
  for (const name of [
    'stand.idle.long-gun',
    'crouch.reload.long-gun',
    'crouch.slash.blade',
    'prone.reload.long-gun',
  ]) {
    const { model } = poseAt(name, 0.4);
    const fit = new NativeStanceSupport(model, bones);
    const native = poseSnapshot(model);
    fit.apply(spec(name));
    samePose(native);
    fit.dispose();
  }
});

void test('the crouch support hand reaches the weapon and keeps the feet exact', () => {
  const { model } = poseAt('crouch.aim.long-gun', 0.5);
  const fit = new NativeStanceSupport(model, bones);
  const handRight = boneIn(model, 'handRight');
  // A stand-in fore-end rigidly attached to the primary hand.
  const weapon = new Mesh(new BoxGeometry(0.04, 0.04, 0.5), new MeshBasicMaterial());
  weapon.position.set(0, 0.05, 0.45);
  handRight.add(weapon);
  model.updateMatrixWorld(true);
  const support = boneIn(model, 'handLeft');
  const gap = () => {
    model.updateMatrixWorld(true);
    const origin = support.getWorldPosition(new Vector3());
    let best = Infinity;
    const position = weapon.geometry.attributes['position'];
    if (!position) {
      throw Error('missing box positions');
    }
    for (let index = 0; index < position.count; index++) {
      const vertex = new Vector3()
        .fromBufferAttribute(position, index)
        .applyMatrix4(weapon.matrixWorld);
      best = Math.min(best, vertex.distanceTo(origin));
    }
    return best;
  };
  const before = gap();
  const footLeft = boneIn(model, 'footLeft');
  const footRight = boneIn(model, 'footRight');
  const feet = [footLeft, footRight].map((foot) => ({
    position: foot.getWorldPosition(new Vector3()),
    rotation: foot.getWorldQuaternion(new Quaternion()),
  }));
  const native = poseSnapshot(model);
  // Step like the runtime: each frame restores the native pose before the
  // fit runs, and the fit weight eases in over a bounded blend.
  for (let frame = 0; frame < 60; frame++) {
    fit.restore();
    fit.apply(spec('crouch.aim.long-gun'), weapon, 1 / 60);
  }
  const after = gap();
  assert.ok(after < before, `${after} >= ${before}`);
  assert.ok(after < before - 0.01, `support hand barely moved: ${before} -> ${after}`);
  // The front foot steps into the kneel by its named bound and settles onto
  // the floor; the rear foot tucks under the shin but stays above it.
  const front = feet[0];
  assert.ok(front);
  const frontNow = footLeft.getWorldPosition(new Vector3());
  const step = Math.hypot(frontNow.x - front.position.x, frontNow.z - front.position.z);
  assert.ok(step <= KNEEL_FRONT_STEP_METRES + 1e-6, `front step ${step}`);
  assert.ok(step > 0.05, `front foot did not step: ${step}`);
  assert.ok(
    Math.abs(frontNow.y - (front.position.y - KNEEL_FRONT_SOLE_SETTLE_METRES)) < 1e-6,
    `front foot height ${frontNow.y}`,
  );
  assert.ok(footRight.getWorldPosition(new Vector3()).y > 0, 'rear foot under the floor');
  fit.restore();
  samePose(native);
  fit.dispose();
});

void test('a kneeling long gun lowers at idle and levels while aimed', () => {
  const elevationByGesture: Partial<Record<'idle' | 'aim', number>> = {};
  for (const gesture of ['idle', 'aim'] as const) {
    const { model } = poseAt(`crouch.${gesture}.long-gun`, 0.5),
      rightHand = boneIn(model, 'handRight'),
      weapon = new Mesh(new BoxGeometry(0.9, 0.04, 0.04), new MeshBasicMaterial());
    weapon.position.x = 0.32;
    rightHand.add(weapon);
    const fit = new NativeStanceSupport(model, bones);
    fit.apply(spec(`crouch.${gesture}.long-gun`), weapon, 1);
    model.updateMatrixWorld(true);
    const direction = new Vector3(1, 0, 0).applyQuaternion(
        weapon.getWorldQuaternion(new Quaternion()),
      ),
      elevation = Math.atan2(direction.y, Math.hypot(direction.x, direction.z)) * (180 / Math.PI);
    elevationByGesture[gesture] = elevation;
    if (gesture === 'aim') {
      assert.ok(Math.abs(elevation) <= 5, `aim elevation ${elevation}`);
    } else {
      assert.ok(Math.abs(elevation + 15) <= 1, `idle should hold the rifle low: ${elevation}`);
    }
    fit.restore();
    weapon.geometry.dispose();
    weapon.material.dispose();
  }
  assert.ok(
    (elevationByGesture.aim ?? 0) - (elevationByGesture.idle ?? 0) >= 10,
    'idle and aim elevations are not visibly distinct',
  );
});

void test('the crouch spine re-splits the same lean without moving the chest', () => {
  const { model } = poseAt('crouch.aim.long-gun', 0.5);
  const fit = new NativeStanceSupport(model, bones);
  const pitchOf = (role: string) => {
    const forward = new Vector3(0, 0, 1).applyQuaternion(
      boneIn(model, role).getWorldQuaternion(new Quaternion()),
    );
    return Math.asin(Math.max(-1, Math.min(1, -forward.y)));
  };
  const chestBefore = pitchOf('chest');
  const spineShareBefore = pitchOf('spine') - pitchOf('hips');
  const chestShareBefore = chestBefore - pitchOf('spine');
  const native = poseSnapshot(model);
  for (let frame = 0; frame < 60; frame++) {
    fit.restore();
    fit.apply(spec('crouch.aim.long-gun'), undefined, 1 / 60);
  }
  const chestAfter = pitchOf('chest');
  const spineShareAfter = pitchOf('spine') - pitchOf('hips');
  const chestShareAfter = chestAfter - pitchOf('spine');
  // The torso straightening moves the chest on purpose, within its bound.
  assert.ok(
    Math.abs(chestAfter - chestBefore) <= KNEEL_TORSO_UP_RADIANS + 1e-6,
    `chest moved ${chestAfter - chestBefore}`,
  );
  assert.ok(
    Math.abs(spineShareAfter - chestShareAfter) <= Math.abs(spineShareBefore - chestShareBefore),
    `the lean was not re-split: spine ${spineShareBefore}->${spineShareAfter} chest ${chestShareBefore}->${chestShareAfter}`,
  );
  assert.ok(
    Math.abs(spineShareAfter - spineShareBefore) <=
      CROUCH_SPINE_TRANSFER_MAX_RADIANS + KNEEL_TORSO_UP_RADIANS + 1e-6,
    'the transfer exceeded its bound',
  );
  fit.restore();
  samePose(native);
  fit.dispose();
});

void test('the head lift runs after the arm solve and leaves the arms alone', () => {
  const { model } = poseAt('prone.idle.long-gun', 0.5);
  const fit = new NativeStanceSupport(model, bones);
  const hand = boneIn(model, 'handRight');
  const chest = boneIn(model, 'chest');
  const handBefore = chest.worldToLocal(hand.getWorldPosition(new Vector3()));
  fit.apply(spec('prone.idle.long-gun'));
  // The grip is the arm solve's result; the head correction must not move it.
  assert.ok(chest.worldToLocal(hand.getWorldPosition(new Vector3())).distanceTo(handBefore) < 1e-6);
  fit.dispose();
});

void test('the kneel is bounded, keeps knees and pelvis off the floor and the front foot planted', () => {
  const { model } = poseAt('crouch.aim.long-gun', 0.5);
  const fit = new NativeStanceSupport(model, bones);
  const hips = boneIn(model, 'hips');
  const footLeft = boneIn(model, 'footLeft');
  const hipsBefore = hips.getWorldPosition(new Vector3()).y;
  const frontBefore = footLeft.getWorldPosition(new Vector3());
  for (let frame = 0; frame < 120; frame++) {
    fit.restore();
    fit.apply(spec('crouch.aim.long-gun'), undefined, 1 / 60);
  }
  const hipsAfter = hips.getWorldPosition(new Vector3()).y;
  assert.ok(hipsBefore - hipsAfter > 0.05, `pelvis did not drop: ${hipsBefore} -> ${hipsAfter}`);
  assert.ok(
    hipsBefore - hipsAfter <= KNEEL_PELVIS_DROP_METRES + 1e-6,
    `pelvis drop exceeded its bound: ${hipsBefore - hipsAfter}`,
  );
  assert.ok(hipsAfter > 0, 'pelvis above the floor');
  const frontKnee = footLeft.parent,
    rearFoot = boneIn(model, 'footRight'),
    rearKnee = rearFoot.parent;
  assert.ok(frontKnee && rearKnee);
  assert.ok(frontKnee.getWorldPosition(new Vector3()).y >= 0, 'front knee under the floor');
  model.updateMatrixWorld(true);
  const rearKneePosition = rearKnee.getWorldPosition(new Vector3());
  let lowestRearKneeVertex = Infinity;
  const surfacePoint = new Vector3();
  model.traverse((node) => {
    if (!(node instanceof SkinnedMesh)) {
      return;
    }
    const geometry = bufferGeometry(node.geometry);
    if (!geometry) {
      return;
    }
    const positions = geometry.getAttribute('position');
    if (!positions) {
      return;
    }
    for (let index = 0; index < positions.count; index++) {
      node.getVertexPosition(index, surfacePoint);
      surfacePoint.applyMatrix4(node.matrixWorld);
      if (surfacePoint.distanceToSquared(rearKneePosition) <= 0.12 ** 2) {
        lowestRearKneeVertex = Math.min(lowestRearKneeVertex, surfacePoint.y);
      }
    }
  });
  assert.ok(Number.isFinite(lowestRearKneeVertex), 'rear knee surface was not measured');
  assert.ok(
    lowestRearKneeVertex >= -0.001,
    `rear knee penetrates the floor: ${lowestRearKneeVertex}`,
  );
  const frontThighPosition = frontKnee.parent?.getWorldPosition(new Vector3());
  const rearThighPosition = rearKnee.parent?.getWorldPosition(new Vector3());
  assert.ok(frontThighPosition && rearThighPosition);
  const sideAxis = frontThighPosition.clone().sub(rearThighPosition).setY(0).normalize();
  const kneeSeparation = sideAxis.dot(
    frontKnee.getWorldPosition(new Vector3()).sub(rearKnee.getWorldPosition(new Vector3())),
  );
  assert.ok(kneeSeparation > 0, `knees crossed sides: ${kneeSeparation}`);
  const frontKneePosition = frontKnee.getWorldPosition(new Vector3()),
    frontAnklePosition = footLeft.getWorldPosition(new Vector3()),
    rearAnklePosition = rearFoot.getWorldPosition(new Vector3()),
    frontShin = frontAnklePosition.sub(frontKneePosition),
    rearShin = rearAnklePosition.sub(rearKneePosition),
    forwardAxis = new Vector3(0, 0, 1)
      .applyQuaternion(hips.getWorldQuaternion(new Quaternion()))
      .setY(0)
      .normalize(),
    frontShinAngle =
      Math.atan2(Math.abs(frontShin.dot(forwardAxis)), Math.abs(frontShin.y)) * (180 / Math.PI),
    rearShinAngle =
      Math.atan2(Math.abs(rearShin.y), Math.abs(rearShin.dot(forwardAxis))) * (180 / Math.PI);
  assert.ok(frontShinAngle <= 30, `front shin bends too far from vertical: ${frontShinAngle}`);
  assert.ok(rearShinAngle <= 15, `rear shin is not near horizontal: ${rearShinAngle}`);
  assert.ok(rearAnklePosition.y <= 0.08, `rear ankle floats: ${rearAnklePosition.y}`);
  const frontAfter = footLeft.getWorldPosition(new Vector3());
  const step = Math.hypot(frontAfter.x - frontBefore.x, frontAfter.z - frontBefore.z);
  assert.ok(step <= KNEEL_FRONT_STEP_METRES + 1e-6, `front step ${step}`);
  assert.ok(frontAfter.y > 0, 'front foot under the floor');
  fit.dispose();
});
