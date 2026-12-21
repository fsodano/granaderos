import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import type { ActorVisual } from '../apps/web/lib/three/presentation.ts';
import type { Motion } from '../apps/web/app/useUnitMotion.ts';
import { publishedActor } from './published-actor-fixture.ts';
import { required } from '../apps/web/lib/three/required.ts';

const { ActorRuntime } = await import('../apps/web/lib/three/actor-runtime.ts');
const { GaitPhase, GAIT_TO_REST_CROSS_FADE_SECONDS } =
  await import('../apps/web/lib/three/gait-continuity.ts');
const { BRIDGE_GRIP_POSITION_TOLERANCE_METRES } =
  await import('../apps/web/lib/three/bridge-grip-fit.ts');
const { idleBreathingTiming, neutralIdlePhase } =
  await import('../apps/web/lib/three/idle-breathing.ts');
const { TILE_METRES } = await import('../apps/web/lib/three/projection.ts');

const asset = await publishedActor('granadero');
type Runtime = InstanceType<typeof ActorRuntime>;

function visual(overrides: Partial<ActorVisual> = {}): ActorVisual {
  return {
    key: 'unit:1',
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
function runtimeFor(overrides: Partial<ActorVisual> = {}): Runtime {
  return new ActorRuntime(asset, visual(overrides));
}
type PlayingAction = { time: number; getClip(): { duration: number } };
function isPlayingAction(value: unknown): value is PlayingAction {
  if (!value || typeof value !== 'object') {
    return false;
  }
  return (
    typeof Reflect.get(value, 'time') === 'number' &&
    typeof Reflect.get(value, 'getClip') === 'function'
  );
}
function playing(runtime: Runtime): PlayingAction {
  const action: unknown = Reflect.get(runtime, 'action');
  assert.ok(isPlayingAction(action));
  return action;
}
type Bridge = { action: PlayingAction; clip: { duration: number } };
function isBridge(value: unknown): value is Bridge {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const clip: unknown = Reflect.get(value, 'clip');
  return (
    isPlayingAction(Reflect.get(value, 'action')) &&
    clip !== null &&
    typeof clip === 'object' &&
    typeof Reflect.get(clip, 'duration') === 'number'
  );
}
function bridge(runtime: Runtime): Bridge | undefined {
  const value: unknown = Reflect.get(runtime, 'bridge');
  if (value === undefined) {
    return undefined;
  }
  assert.ok(isBridge(value));
  return value;
}
function pendingBridge(runtime: Runtime): boolean {
  return Reflect.get(runtime, 'pendingBridge') !== undefined;
}
const walking = (elapsedDistance: number): Motion => ({
  x: 0,
  y: 0,
  direction: 3,
  frame: 0,
  moving: true,
  elapsedDistance,
  speed: 1,
});
const wrapPhase = (value: number) => ((value % 1) + 1) % 1;

void test('actor yaw turns smoothly at corners and snaps on a reposition', () => {
  const runtime = runtimeFor();
  try {
    const target = Math.PI / 2;
    runtime.update(visual({ yaw: target }), 100);
    runtime.tick(1 / 60, 116);
    const first = runtime.root.rotation.y;
    assert.ok(first > 0 && first < target, String(first));
    for (let frame = 0; frame < 120; frame++) {
      runtime.tick(1 / 60, 132 + frame * 16);
    }
    assert.ok(Math.abs(runtime.root.rotation.y - target) < 0.001);
    runtime.update(visual({ position: [10, 0, 10], yaw: 0 }), 2100);
    assert.equal(runtime.root.rotation.y, 0);
  } finally {
    runtime.dispose();
  }
});

void test('walking actors start at their own deterministic stride phase', () => {
  const keys = ['unit:phase-a', 'unit:phase-b'],
    clip = asset.animation.animations.find((value) => value.name === 'stand.walk.unarmed'),
    spec = asset.clips.find((value) => value.name === 'stand.walk.unarmed');
  assert.ok(clip);
  const stride = spec?.nativeStrideSpeed ?? spec?.locomotionSpeed;
  assert.ok(stride);
  const times = keys.map((key) => {
    const runtime = runtimeFor({ key, action: 'walk', motion: walking(0.5) });
    try {
      runtime.tick(1 / 60, 100);
      const phase = new GaitPhase();
      phase.seed(key);
      const raw = (0.5 * TILE_METRES) / stride;
      const expected = wrapPhase(raw / clip.duration + phase.value) * clip.duration;
      const actual = playing(runtime).time;
      assert.ok(Math.abs(actual - expected) < 1e-6, `${key}: ${actual} != ${expected}`);
      return actual;
    } finally {
      runtime.dispose();
    }
  });
  assert.notEqual(times[0], times[1]);
});

void test('walk-to-run keeps the normalized stride phase through the crossfade', () => {
  const key = 'unit:gait-change',
    runtime = runtimeFor({ key, action: 'walk', motion: walking(0.8) });
  try {
    runtime.tick(1 / 60, 100);
    const walk = playing(runtime),
      before = walk.time / walk.getClip().duration;
    runtime.update(visual({ key, action: 'run', motion: walking(0.8) }), 116);
    runtime.tick(1 / 60, 132);
    const run = playing(runtime),
      after = run.time / run.getClip().duration;
    assert.ok(Math.abs(wrapPhase(after) - wrapPhase(before)) < 1e-6, `${after} != ${before}`);
  } finally {
    runtime.dispose();
  }
});

void test('a gait-to-rest transition bridges with overlapping bones and releases', () => {
  const key = 'unit:settle',
    runtime = runtimeFor({ key, action: 'walk', motion: walking(0.5) });
  try {
    runtime.tick(1 / 60, 100);
    const chest = runtime.model.getObjectByName(required(asset.manifest.bones['chest']));
    assert.ok(chest);
    const outgoing = chest.quaternion.clone();
    runtime.update(visual({ key, action: 'idle' }), 116);
    const incoming = playing(runtime),
      start = incoming.time;
    assert.equal(pendingBridge(runtime), true);
    assert.equal(bridge(runtime), undefined);
    runtime.tick(0, 132);
    const active = bridge(runtime);
    assert.ok(active);
    assert.equal(active.clip.duration, GAIT_TO_REST_CROSS_FADE_SECONDS);
    assert.equal(active.action.time, 0);
    // The additive bridge reproduces the outgoing pose on its first frame.
    assert.ok(
      chest.quaternion.angleTo(outgoing) < 1e-3,
      String(chest.quaternion.angleTo(outgoing)),
    );
    for (let frame = 0; frame < 16; frame++) {
      runtime.tick(1 / 60, 148 + frame * 16);
    }
    assert.equal(bridge(runtime), undefined);
    assert.ok(playing(runtime).time > start, 'the incoming clock never paused');
  } finally {
    runtime.dispose();
  }
});

void test('a stopped gait enters the idle cycle at its neutral phase deterministically', () => {
  const key = 'unit:entry',
    entry = () => {
      const runtime = runtimeFor({ key, action: 'walk', motion: walking(0.5) });
      try {
        runtime.tick(1 / 60, 100);
        runtime.update(visual({ key, action: 'idle' }), 116);
        const action = playing(runtime);
        return { time: action.time, duration: action.getClip().duration };
      } finally {
        runtime.dispose();
      }
    },
    first = entry();
  assert.equal(first.time, neutralIdlePhase * first.duration);
  assert.equal(entry().time, first.time);
  const rest = runtimeFor({ key });
  try {
    const action = playing(rest),
      timing = idleBreathingTiming(key);
    assert.equal(action.time, timing.phase * action.getClip().duration);
    assert.equal(bridge(rest), undefined);
    rest.update(visual({ key, equipment: 'long-gun' }), 100);
    assert.equal(bridge(rest), undefined);
  } finally {
    rest.dispose();
  }
});

void test('no bridge is created without a previous action', () => {
  const runtime = runtimeFor();
  try {
    runtime.tick(1 / 60, 100);
    assert.equal(pendingBridge(runtime), false);
    assert.equal(bridge(runtime), undefined);
  } finally {
    runtime.dispose();
  }
});

void test('the fire shot keeps its immediate stop instead of a bridge', () => {
  const runtime = runtimeFor({ action: 'walk', motion: walking(0.5) });
  try {
    runtime.tick(1 / 60, 100);
    runtime.update(
      visual({
        action: 'fire',
        equipment: 'short-gun',
        cue: {
          id: 'shot',
          action: 'fire',
          startedAt: 0,
          phase: 'prepare',
          phaseStartedAt: 0,
          phaseDurationMs: 200,
          shotHand: 'primary',
        },
      }),
      116,
    );
    assert.equal(pendingBridge(runtime), false);
    runtime.tick(1 / 60, 132);
    assert.equal(bridge(runtime), undefined);
  } finally {
    runtime.dispose();
  }
});

function supportHandDrift(from: Partial<ActorVisual>, to: Partial<ActorVisual>): number {
  const key = 'unit:grip',
    runtime = runtimeFor({ key, ...from });
  try {
    runtime.tick(1 / 60, 100);
    const primary = runtime.model.getObjectByName(required(asset.manifest.bones['handRight'])),
      support = runtime.model.getObjectByName(required(asset.manifest.bones['handLeft']));
    assert.ok(primary);
    assert.ok(support);
    runtime.model.updateMatrixWorld(true);
    const grip = primary.worldToLocal(support.getWorldPosition(new Vector3()));
    runtime.update(visual({ key, ...to }), 116);
    let worst = 0,
      frames = 0;
    for (let frame = 0; frame < 8; frame++) {
      runtime.tick(1 / 60, 132 + frame * 16);
      if (!bridge(runtime)) {
        continue;
      }
      runtime.model.updateMatrixWorld(true);
      const expected = grip.clone().applyMatrix4(primary.matrixWorld),
        actual = support.getWorldPosition(new Vector3());
      worst = Math.max(worst, expected.distanceTo(actual));
      frames++;
    }
    assert.ok(frames > 0, 'no bridged frame was sampled');
    return worst;
  } finally {
    runtime.dispose();
  }
}

void test('a two-hand bridge keeps the support hand on its grip every frame', () => {
  for (const [from, to] of [
    [
      { action: 'idle', equipment: 'long-gun', relaxedIdle: true },
      { action: 'aim', equipment: 'long-gun' },
    ],
    [
      { action: 'aim', equipment: 'long-gun' },
      { action: 'idle', equipment: 'long-gun', relaxedIdle: true },
    ],
  ] as const) {
    const worst = supportHandDrift(from, to);
    assert.ok(worst < BRIDGE_GRIP_POSITION_TOLERANCE_METRES, `support hand drifted ${worst} m`);
  }
});
