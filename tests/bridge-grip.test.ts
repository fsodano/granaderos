import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { AnimationMixer, LoopRepeat, Quaternion, Vector3 } from 'three';
import { publishedActor } from './published-actor-fixture.ts';
import { required } from '../apps/web/lib/three/required.ts';

const { NativeBridgeGripFit, BRIDGE_GRIP_POSITION_TOLERANCE_METRES } =
  await import('../apps/web/lib/three/bridge-grip-fit.ts');

const asset = await publishedActor('granadero');
const bones = asset.manifest.bones;
const clip = asset.animation.animations.find((value) => value.name === 'stand.aim.long-gun');
assert.ok(clip);
const mixer = new AnimationMixer(asset.body.scene),
  action = mixer.clipAction(clip).setLoop(LoopRepeat, Infinity).play();
action.time = clip.duration * 0.3;
mixer.update(0);
asset.body.scene.updateMatrixWorld(true);
const primary = asset.body.scene.getObjectByName(required(bones['handRight'])),
  supportHand = asset.body.scene.getObjectByName(required(bones['handLeft']));
assert.ok(primary);
assert.ok(supportHand);
const elbow = supportHand.parent,
  upper = elbow?.parent;
assert.ok(elbow);
assert.ok(upper);
const supportArm = [upper, elbow, supportHand] as const,
  native = new Map(supportArm.map((node) => [node, node.quaternion.clone()]));
const grip = () => {
  primary.updateWorldMatrix(true, false);
  return {
    position: primary.worldToLocal(supportHand.getWorldPosition(new Vector3())),
    rotation: primary
      .getWorldQuaternion(new Quaternion())
      .invert()
      .multiply(supportHand.getWorldQuaternion(new Quaternion())),
  };
};
const before = grip(),
  primaryRotation = primary.quaternion.clone(),
  primaryPosition = primary.position.clone();

void test('the bridge grip fit holds the support hand on the primary grip', () => {
  const fit = new NativeBridgeGripFit(asset.body.scene, bones);
  try {
    fit.begin('handRight', 'handLeft');
    assert.equal(fit.active, true);
    fit.apply();
    const after = grip();
    assert.ok(
      before.position.distanceTo(after.position) < BRIDGE_GRIP_POSITION_TOLERANCE_METRES,
      `${before.position.distanceTo(after.position)}`,
    );
    assert.ok(
      before.rotation.angleTo(after.rotation) < 0.01,
      `${before.rotation.angleTo(after.rotation)}`,
    );
    assert.ok(
      primary.quaternion.angleTo(primaryRotation) < 1e-6,
      `primary rotation ${primary.quaternion.angleTo(primaryRotation)}`,
    );
    assert.ok(
      primary.position.distanceTo(primaryPosition) < 1e-6,
      `primary position ${primary.position.distanceTo(primaryPosition)}`,
    );
  } finally {
    fit.end();
    fit.dispose();
  }
});
void test('the bridge grip fit restores the native support arm', () => {
  const fit = new NativeBridgeGripFit(asset.body.scene, bones);
  try {
    fit.begin('handRight', 'handLeft');
    fit.apply();
    fit.restore();
    for (const [node, rotation] of native) {
      assert.ok(node.quaternion.angleTo(rotation) < 1e-12);
    }
    fit.end();
    assert.equal(fit.active, false);
  } finally {
    fit.dispose();
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(asset.body.scene);
});
