import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import type { SkinnedMesh } from 'three';
import { publishedActor } from './published-actor-fixture.ts';
import { isSkinnedMesh } from '../apps/web/lib/three/scene-node-types.ts';

const {
  PIVOT_FLOOR_TOLERANCE_METRES,
  PIVOT_MAX_FOOT_LIFT_METRES,
  PIVOT_MAX_PELVIS_DROP_METRES,
  PIVOT_MAX_PELVIS_SHIFT_METRES,
  PIVOT_MIN_TURN_RADIANS,
  PIVOT_SUPPORT_TOLERANCE_METRES,
  pivotLiftEnvelope,
  pivotPinWeight,
  pivotShiftEnvelope,
} = await import('../apps/web/lib/three/turn-pivot-fit.ts');
const { ActorRuntime } = await import('../apps/web/lib/three/actor-runtime.ts');
const { shortestAngleDelta } = await import('../apps/web/lib/three/angular-motion.ts');

const asset = await publishedActor('granadero');
type Runtime = InstanceType<typeof ActorRuntime>;
type Visual = ConstructorParameters<typeof ActorRuntime>[1];
function visual(overrides: Partial<Visual> = {}): Visual {
  return {
    key: 'unit:pivot',
    id: '1',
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
type PivotMetrics = {
  pivoting: boolean;
  pivotCount: number;
  supportFoot: 'left' | 'right' | undefined;
  pelvisShift: number;
  pelvisDrop: number;
  swingLift: number;
  supportError: number;
  pinWeight: number;
};
function isPivotMetrics(value: unknown): value is PivotMetrics {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const support: unknown = Reflect.get(value, 'supportFoot');
  return (
    typeof Reflect.get(value, 'pivoting') === 'boolean' &&
    typeof Reflect.get(value, 'pivotCount') === 'number' &&
    (support === undefined || support === 'left' || support === 'right') &&
    ['pelvisShift', 'pelvisDrop', 'swingLift', 'supportError', 'pinWeight'].every(
      (field) => typeof Reflect.get(value, field) === 'number',
    )
  );
}
function pivotOf(runtime: Runtime): PivotMetrics {
  const value: unknown = Reflect.get(runtime, 'turnPivot');
  assert.ok(isPivotMetrics(value));
  return {
    pivoting: value.pivoting,
    pivotCount: value.pivotCount,
    supportFoot: value.supportFoot,
    pelvisShift: value.pelvisShift,
    pelvisDrop: value.pelvisDrop,
    swingLift: value.swingLift,
    supportError: value.supportError,
    pinWeight: value.pinWeight,
  };
}
/** Lowest skinned footwear vertex in world space, computed from the real bind
 * data so a lifted or pinned foot is checked at the sole, not the bone. */
function soleHeight(mesh: SkinnedMesh): number {
  const position = mesh.geometry.getAttribute('position'),
    skinIndex = mesh.geometry.getAttribute('skinIndex'),
    skinWeight = mesh.geometry.getAttribute('skinWeight');
  assert.ok(position && skinIndex && skinWeight);
  const { bones, boneInverses } = mesh.skeleton,
    bindMatrix = mesh.bindMatrix,
    bindMatrixInverse = mesh.bindMatrixInverse,
    vertex = new Vector3(),
    skinned = new Vector3(),
    weighted = new Vector3();
  let lowest = Infinity;
  for (let index = 0; index < position.count; index++) {
    vertex.fromBufferAttribute(position, index).applyMatrix4(bindMatrix);
    weighted.set(0, 0, 0);
    for (let slot = 0; slot < 4; slot++) {
      const weight = skinWeight.getComponent(index, slot);
      if (weight <= 0) {
        continue;
      }
      const boneIndex = skinIndex.getComponent(index, slot),
        bone = bones[boneIndex],
        inverse = boneInverses[boneIndex];
      assert.ok(bone && inverse);
      skinned.copy(vertex).applyMatrix4(inverse).applyMatrix4(bone.matrixWorld);
      weighted.addScaledVector(skinned, weight);
    }
    weighted.applyMatrix4(bindMatrixInverse).applyMatrix4(mesh.matrixWorld);
    lowest = Math.min(lowest, weighted.y);
  }
  return lowest;
}
type Frame = PivotMetrics & { yaw: number; sole: number };
function runTurn(degrees: number, moving = false): Frame[] {
  const key = 'unit:pivot',
    motion = {
      x: 0,
      y: 0,
      direction: 3,
      frame: 0,
      moving: true,
      elapsedDistance: 0.5,
      speed: 1,
    },
    overrides = (yaw: number): Partial<Visual> => ({
      key,
      yaw,
      ...(moving ? { action: 'walk', motion } : {}),
    }),
    runtime = new ActorRuntime(asset, visual(overrides(0)));
  try {
    runtime.tick(1 / 60, 100);
    runtime.update(visual(overrides((degrees * Math.PI) / 180)), 116);
    let footwear: SkinnedMesh | undefined;
    runtime.model.traverse((node) => {
      if (isSkinnedMesh(node) && node.name.startsWith('Human_footwear')) {
        footwear = node;
      }
    });
    assert.ok(footwear);
    const frames: Frame[] = [];
    for (let index = 0; index < 90; index++) {
      runtime.tick(1 / 60, 132 + index * 16);
      runtime.model.updateMatrixWorld(true);
      frames.push({
        ...pivotOf(runtime),
        yaw: runtime.root.rotation.y,
        sole: soleHeight(footwear),
      });
    }
    return frames;
  } finally {
    runtime.dispose();
  }
}
const targetYaw = (degrees: number) => (degrees * Math.PI) / 180;
const pivotFrames = (frames: Frame[]) => frames.filter((frame) => frame.pivoting);
const at = <Value>(values: readonly Value[], index: number): Value => {
  const value = values[index];
  if (value === undefined) {
    throw new RangeError(`Missing value ${index}`);
  }
  return value;
};
const walkPivot = runTurn(90),
  halfPivot = runTurn(180),
  quarterPivot = runTurn(45),
  movingPivot = runTurn(90, true),
  tinyPivot = runTurn(5);

void test('the pivot envelopes are bounded and neutral at both ends', () => {
  assert.equal(pivotLiftEnvelope(0), 0);
  assert.equal(pivotLiftEnvelope(1), 0);
  assert.equal(pivotPinWeight(0), 1);
  assert.equal(pivotPinWeight(1), 0);
  assert.equal(pivotShiftEnvelope(0), 0);
  assert.equal(pivotShiftEnvelope(1), 0);
  let previous = 1;
  for (let index = 0; index <= 100; index++) {
    const pin = pivotPinWeight(index / 100);
    assert.ok(pin >= 0 && pin <= 1 && pin <= previous + 1e-12);
    previous = pin;
  }
});

void test('the support foot stays pinned while its phase is held', () => {
  for (const frames of [walkPivot, halfPivot, quarterPivot]) {
    let pinned = 0;
    for (const frame of frames) {
      if (frame.pinWeight !== 1) {
        continue;
      }
      pinned++;
      assert.ok(
        frame.supportError < PIVOT_SUPPORT_TOLERANCE_METRES,
        `pin error ${frame.supportError}`,
      );
    }
    assert.ok(pinned > 0);
  }
});

void test('no sole vertex penetrates the floor during the pivot', () => {
  let lowest = Infinity;
  for (const frames of [walkPivot, halfPivot, quarterPivot]) {
    for (const frame of frames) {
      lowest = Math.min(lowest, frame.sole);
      assert.ok(frame.sole >= -PIVOT_FLOOR_TOLERANCE_METRES, `sole ${frame.sole}`);
    }
  }
  const restSole = Math.min(...runTurn(0).map((frame) => frame.sole));
  assert.ok(lowest < 0.05, `rest sole ${restSole} pivot sole ${lowest}`);
});

void test('pelvis shift, pelvis drop and swing lift stay within their bounds', () => {
  for (const frames of [walkPivot, halfPivot, quarterPivot]) {
    for (const frame of frames) {
      assert.ok(frame.pelvisShift <= PIVOT_MAX_PELVIS_SHIFT_METRES + 1e-9);
      assert.ok(frame.pelvisDrop <= PIVOT_MAX_PELVIS_DROP_METRES + 1e-9);
      assert.ok(frame.swingLift <= PIVOT_MAX_FOOT_LIFT_METRES + 1e-9);
    }
  }
});

void test('the swing foot lifts before the support releases and plants before it', () => {
  const frames = pivotFrames(walkPivot),
    peak = frames.findIndex((frame) => frame.swingLift > PIVOT_MAX_FOOT_LIFT_METRES * 0.9),
    release = frames.findIndex((frame) => frame.pinWeight < 1),
    lastLift = frames.map((frame) => frame.swingLift > 1e-9).lastIndexOf(true);
  assert.ok(peak >= 0, `no lift peak (release ${release})`);
  assert.ok(release > peak, `peak ${peak} release ${release}`);
  assert.ok(lastLift < release, `last lift ${lastLift} release ${release}`);
  const hold = frames.filter((frame) => frame.swingLift > PIVOT_MAX_FOOT_LIFT_METRES * 0.9),
    span =
      Math.max(...hold.map((frame) => frame.yaw)) - Math.min(...hold.map((frame) => frame.yaw));
  assert.ok(span > 0.3, `rotation while lifted ${span}`);
});

void test('large turns split into pivots and exchange the support foot', () => {
  assert.equal(Math.max(...pivotFrames(quarterPivot).map((frame) => frame.pivotCount)), 1, '45');
  assert.equal(Math.max(...pivotFrames(walkPivot).map((frame) => frame.pivotCount)), 1, '90');
  assert.equal(Math.max(...pivotFrames(halfPivot).map((frame) => frame.pivotCount)), 2, '180');
  const supports = new Set(pivotFrames(halfPivot).map((frame) => frame.supportFoot));
  assert.deepEqual(
    [...supports].sort((a, b) => (String(a) < String(b) ? -1 : 1)),
    ['left', 'right'],
  );
});

void test('the pivot ends with the final yaw reached and both feet down', () => {
  for (const [frames, degrees] of [
    [walkPivot, 90],
    [halfPivot, 180],
  ] as const) {
    const last = at(frames, frames.length - 1),
      remaining = shortestAngleDelta(last.yaw, targetYaw(degrees));
    assert.equal(last.pivoting, false, `${degrees}: still pivoting`);
    assert.ok(Math.abs(remaining) < 0.01, `${degrees}: ${remaining}`);
    assert.ok(last.sole >= -PIVOT_FLOOR_TOLERANCE_METRES, `${degrees}: sole ${last.sole}`);
  }
});

void test('there is no pivot while moving or for a tiny facing change', () => {
  assert.equal(pivotFrames(movingPivot).length, 0);
  assert.equal(pivotFrames(tinyPivot).length, 0);
  assert.ok(targetYaw(5) < PIVOT_MIN_TURN_RADIANS);
});

void test('the pivot plan is deterministic for the same actor and turn', () => {
  const key = (frames: Frame[]) =>
    frames.map((frame) =>
      [
        frame.pivoting,
        frame.pivotCount,
        frame.supportFoot,
        frame.pelvisShift,
        frame.pelvisDrop,
        frame.swingLift,
        frame.pinWeight,
      ].join(':'),
    );
  assert.deepEqual(key(runTurn(90)), key(walkPivot));
});
