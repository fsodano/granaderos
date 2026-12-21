import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quaternion as QuaternionType, Vector3 as Vector3Type } from 'three';
import { characterLOD, CHARACTER_LOD_PIXEL_THRESHOLDS } from '../apps/web/lib/three/projection.ts';

const { actorMotionHash, actorPhaseFraction } =
  await import('../apps/web/lib/three/actor-motion-variation.ts');
const {
  idleBreathingClip,
  idleBreathingTiming,
  idleGlanceRadians,
  idleSwayMetres,
  IDLE_MAX_HEAD_YAW,
  IDLE_SWAY_METRES,
  neutralIdlePhase,
} = await import('../apps/web/lib/three/idle-breathing.ts');
const { AnimationClip, Object3D, Quaternion, Vector3 } = await import('three');
const {
  MOTION_BRIDGE_ARM_SHARE,
  MOTION_BRIDGE_HEAD_SHARE,
  MOTION_BRIDGE_LEG_SHARE,
  MOTION_BRIDGE_SPINE_SHARE,
  cachedMotionBridgeClip,
  motionBridgeClip,
  motionBridgeEnvelope,
  motionBridgeGroup,
} = await import('../apps/web/lib/three/motion-bridge.ts');
const { locomotionClockSeconds, sampleAnimationTime } =
  await import('../apps/web/lib/three/animation-clock.ts');
const {
  ATTACK_ENTER_CROSS_FADE_SECONDS,
  ATTACK_EXIT_CROSS_FADE_SECONDS,
  DEFAULT_CROSS_FADE_SECONDS,
  GAIT_CHANGE_CROSS_FADE_SECONDS,
  GAIT_TO_REST_CROSS_FADE_SECONDS,
  GaitPhase,
  REST_TO_GAIT_CROSS_FADE_SECONDS,
  actorCrossFadeSeconds,
  isAttack,
  isGait,
  phaseFraction,
} = await import('../apps/web/lib/three/gait-continuity.ts');
const { SmoothedYaw, shortestAngleDelta, YAW_MAX_RADIANS_PER_SECOND } =
  await import('../apps/web/lib/three/angular-motion.ts');
const { easedTravel, TRAVEL_EASE_MAX_SHARE, TRAVEL_EASE_SECONDS } =
  await import('../apps/web/app/unit-motion-easing.ts');

const wrapPhase = (value: number) => ((value % 1) + 1) % 1;
const clampNear = (actual: number, expected: number, epsilon = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
const velocity = (elapsed: number, duration: number, h = 1e-5) => {
  const low = Math.max(0, elapsed - h),
    high = Math.min(duration, elapsed + h);
  return (easedTravel(high, duration) - easedTravel(low, duration)) / (high - low);
};

void test('actor motion phases are deterministic and distinct per stable identity', () => {
  assert.equal(actorMotionHash('unit:1'), actorMotionHash('unit:1'));
  assert.notEqual(actorMotionHash('unit:1'), actorMotionHash('unit:2'));
  for (const key of ['unit:1', 'unit:2', 'npc:7', '']) {
    const phase = actorPhaseFraction(key);
    assert.ok(phase >= 0 && phase < 1, key);
    assert.equal(phase, actorPhaseFraction(key));
  }
  assert.notEqual(actorPhaseFraction('unit:1'), actorPhaseFraction('unit:2'));
});

void test('idle breathing keeps a slow per-actor period and the shared phase seed', () => {
  const key = 'unit:9',
    timing = idleBreathingTiming(key);
  assert.equal(timing.phase, actorPhaseFraction(key));
  assert.ok(timing.period >= 10.8 && timing.period < 13.2, String(timing.period));
  assert.deepEqual(idleBreathingTiming(key), timing);
  assert.notEqual(idleBreathingTiming('unit:10').period, timing.period);
});

void test('idle weight shift stays within a few centimetres and returns to neutral', () => {
  let peak = 0;
  for (let index = 0; index <= 2000; index++) {
    const sway = idleSwayMetres(index / 2000);
    assert.ok(Number.isFinite(sway));
    peak = Math.max(peak, Math.abs(sway));
  }
  assert.ok(peak <= IDLE_SWAY_METRES + 1e-12, String(peak));
  assert.ok(peak > IDLE_SWAY_METRES * 0.6, String(peak));
  assert.equal(idleSwayMetres(0), 0);
  clampNear(idleSwayMetres(0.5), 0, 1e-12);
  clampNear(idleSwayMetres(1), 0, 1e-12);
  assert.equal(idleSwayMetres(0.37), idleSwayMetres(0.37));
});

void test('idle glances stay under the head-yaw bound and return to neutral', () => {
  let peak = 0;
  for (let index = 0; index <= 2000; index++) {
    const glance = idleGlanceRadians(index / 2000);
    assert.ok(glance >= 0);
    peak = Math.max(peak, glance);
  }
  assert.ok(peak <= IDLE_MAX_HEAD_YAW + 1e-12, String(peak));
  assert.equal(peak, IDLE_MAX_HEAD_YAW);
  assert.equal(idleGlanceRadians(0), 0);
  assert.equal(idleGlanceRadians(0.2), 0);
  assert.equal(idleGlanceRadians(1), 0);
  assert.equal(idleGlanceRadians(0.67), IDLE_MAX_HEAD_YAW);
  assert.equal(idleGlanceRadians(0.67), idleGlanceRadians(0.67));
});

void test('idle micro-motion only touches standing idle clips', () => {
  const source = new AnimationClip('stand.walk.unarmed', 1, []);
  assert.equal(idleBreathingClip(source, new Object3D(), {}, 'stand.walk.unarmed'), source);
  assert.equal(neutralIdlePhase, 0);
});

void test('locomotion clock follows distance, signed direction and the elapsed fallback', () => {
  const clip = { duration: 2, loop: true, locomotionSpeed: 1 };
  assert.equal(locomotionClockSeconds(clip, { moving: true, elapsedDistance: 0.5 }), 0.5);
  assert.equal(
    locomotionClockSeconds(clip, { moving: true, elapsedDistance: 0.5, signedDistance: -0.25 }),
    -0.25,
  );
  assert.equal(
    locomotionClockSeconds(clip, {
      moving: true,
      elapsedDistance: 0.5,
      signedForwardSpeed: -1,
    }),
    -0.5,
  );
  assert.equal(locomotionClockSeconds(clip, { moving: true, elapsedMs: 500, speed: 2 }), 1);
  assert.equal(
    locomotionClockSeconds(clip, {
      moving: true,
      elapsedMs: 500,
      speed: 2,
      signedForwardSpeed: -2,
    }),
    -1,
  );
  assert.equal(locomotionClockSeconds(clip, { moving: true }), undefined);
  assert.equal(locomotionClockSeconds(clip, { moving: false, elapsedDistance: 1 }), undefined);
  assert.equal(
    locomotionClockSeconds({ ...clip, locomotionSpeed: 0 }, { moving: true, elapsedDistance: 1 }),
    undefined,
  );
});

void test('gait phase offset shifts the loop without changing the rate', () => {
  const clip = { duration: 2, loop: true, locomotionSpeed: 1 },
    sample = (
      motion: { moving?: boolean; elapsedDistance?: number },
      phaseOffsetSeconds?: number,
    ) =>
      sampleAnimationTime({
        clip,
        action: 'walk',
        motion,
        ...(phaseOffsetSeconds === undefined ? {} : { phaseOffsetSeconds }),
        now: 0,
      });
  assert.equal(sample({ moving: true, elapsedDistance: 0.5 }).time, 0.5);
  assert.equal(sample({ moving: true, elapsedDistance: 0.5 }, 0.75).time, 1.25);
  clampNear(sample({ moving: true, elapsedDistance: 1.5 }, 0.75).time ?? Number.NaN, 0.25);
  assert.equal(sample({ moving: true, elapsedDistance: 0.5 }).rate, 0);
  const oneShot = sampleAnimationTime({
    clip: { ...clip, loop: false },
    action: 'walk',
    motion: { moving: true, elapsedDistance: 5 },
    phaseOffsetSeconds: 0.5,
    now: 0,
  });
  assert.equal(oneShot.time, 2);
  const idle = sampleAnimationTime({
    clip: { duration: 2, loop: true },
    action: 'idle',
    phaseOffsetSeconds: 1,
    now: 0,
  });
  assert.equal(idle.time, undefined);
});

void test('gait phase rebase resumes the previous stride phase exactly', () => {
  const phase = new GaitPhase();
  phase.seed('unit:4');
  assert.equal(phase.value, actorPhaseFraction('unit:4'));
  const duration = 1.2,
    rawSeconds = 0.37,
    previousPhase = 0.81;
  assert.equal(phase.continueFrom(previousPhase, rawSeconds, duration), true);
  clampNear(wrapPhase((rawSeconds + phase.offsetSeconds(duration)) / duration), previousPhase);
});

void test('gait phase refuses unusable clocks and keeps its seeded value', () => {
  const phase = new GaitPhase();
  assert.equal(phase.offsetSeconds(0), 0);
  assert.equal(phase.continueFrom(0.5, Number.NaN, 1), false);
  assert.equal(phase.continueFrom(0.5, 1, 0), false);
  phase.seed('a');
  const seeded = phase.value;
  assert.equal(phase.continueFrom(Number.POSITIVE_INFINITY, 1, 1), false);
  assert.equal(phase.value, seeded);
});

void test('crossfade selection keeps rest and gait fades while attacks enter fast and leave slow', () => {
  assert.equal(actorCrossFadeSeconds(undefined, { gesture: 'idle' }), DEFAULT_CROSS_FADE_SECONDS);
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'idle' }, { gesture: 'walk' }),
    REST_TO_GAIT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'walk' }, { gesture: 'run' }),
    GAIT_CHANGE_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'run' }, { gesture: 'idle' }),
    GAIT_TO_REST_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'walk' }, { gesture: 'aim' }),
    DEFAULT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'aim' }, { gesture: 'walk' }),
    DEFAULT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'idle' }, { gesture: 'aim' }),
    DEFAULT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'idle' }, { gesture: 'fire' }),
    ATTACK_ENTER_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'walk' }, { gesture: 'bayonet' }),
    ATTACK_ENTER_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'aim' }, { gesture: 'slash' }),
    ATTACK_ENTER_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'fire' }, { gesture: 'idle' }),
    ATTACK_EXIT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'slash' }, { gesture: 'aim' }),
    ATTACK_EXIT_CROSS_FADE_SECONDS,
  );
  assert.equal(
    actorCrossFadeSeconds({ gesture: 'fire' }, { gesture: 'slash' }),
    DEFAULT_CROSS_FADE_SECONDS,
  );
  assert.equal(isAttack({ gesture: 'fire' }), true);
  assert.equal(isAttack({ gesture: 'aim' }), false);
  assert.equal(isAttack({ gesture: 'walk' }), false);
  assert.equal(isAttack(undefined), false);
  assert.equal(isGait({ gesture: 'strafeLeft' }), true);
  assert.equal(isGait({ gesture: 'idle' }), false);
  assert.equal(isGait(undefined), false);
});

void test('phase fraction wraps looping clip time into [0, 1)', () => {
  clampNear(phaseFraction(0.5, 2), 0.25);
  clampNear(phaseFraction(-0.5, 2), 0.75);
  clampNear(phaseFraction(4.5, 2), 0.25);
  assert.equal(phaseFraction(1, 0), 0);
  assert.equal(phaseFraction(Number.NaN, 2), 0);
});

void test('smoothed yaw turns by the shortest arc and settles on the target', () => {
  const yaw = new SmoothedYaw(),
    target = Math.PI / 2;
  assert.equal(yaw.approach(0, 1 / 60), 0);
  assert.equal(yaw.initialized, true);
  let value = yaw.approach(target, 1 / 60),
    remaining = Math.abs(shortestAngleDelta(value, target));
  assert.ok(value > 0 && value < target);
  for (let frame = 0; frame < 120; frame++) {
    value = yaw.approach(target, 1 / 60);
    const next = Math.abs(shortestAngleDelta(value, target));
    assert.ok(next <= remaining + 1e-12);
    remaining = next;
  }
  assert.ok(remaining < 1e-3, String(remaining));
});

void test('smoothed yaw snaps a reversal and holds on a zero-length frame', () => {
  const yaw = new SmoothedYaw();
  yaw.reset(0);
  assert.equal(yaw.approach(0, 0), 0);
  assert.equal(yaw.approach(Math.PI, 1 / 60), Math.PI);
});

void test('smoothed yaw limits its turn rate on a tiny frame', () => {
  const yaw = new SmoothedYaw(),
    start = 0,
    target = Math.PI * 0.7,
    delta = 0.001;
  yaw.reset(start);
  const step = yaw.approach(target, delta) - start;
  assert.ok(step > 0 && step <= YAW_MAX_RADIANS_PER_SECOND * delta + 1e-12);
});

void test('shortest angle delta crosses the wrap boundary', () => {
  clampNear(shortestAngleDelta(Math.PI * 0.9, -Math.PI * 0.9), Math.PI * 0.2, 1e-12);
  clampNear(shortestAngleDelta(0, Math.PI), Math.PI, 1e-12);
  clampNear(shortestAngleDelta(0, -Math.PI), -Math.PI, 1e-12);
});

void test('play zoom selects the detailed character LOD', () => {
  // One 1.76 m body at ACTOR_VISUAL_SCALE projects 30.88 px per zoom step.
  const pixelHeight = (zoom: number) => 30.88 * zoom;
  assert.equal(characterLOD(pixelHeight(1)), 2);
  assert.equal(characterLOD(pixelHeight(2)), 1);
  assert.equal(characterLOD(pixelHeight(3)), 1);
  assert.equal(CHARACTER_LOD_PIXEL_THRESHOLDS[1], 55);
});

void test('travel easing keeps both endpoints and the arrival time', () => {
  for (const duration of [0.05, 0.6, 5]) {
    assert.equal(easedTravel(0, duration), 0);
    assert.equal(easedTravel(duration, duration), duration);
    assert.equal(easedTravel(duration * 3, duration), duration);
  }
});

void test('travel easing accelerates from rest, cruises, and decelerates into rest', () => {
  const duration = 0.6,
    ramp = Math.min(TRAVEL_EASE_SECONDS, duration * TRAVEL_EASE_MAX_SHARE) / duration,
    cruise = 1 / (1 - ramp),
    startVelocity = easedTravel(1e-4, duration) / 1e-4,
    endVelocity = (duration - easedTravel(duration - 1e-4, duration)) / 1e-4;
  assert.ok(startVelocity < 0.05, String(startVelocity));
  assert.ok(endVelocity < 0.05, String(endVelocity));
  assert.ok(cruise > 1);
  clampNear(velocity(duration / 2, duration), cruise, 1e-3);
});

void test('travel easing has no mid-route pulse on a multi-waypoint move', () => {
  const duration = 3,
    ramp = Math.min(TRAVEL_EASE_SECONDS, duration * TRAVEL_EASE_MAX_SHARE) / duration,
    cruise = 1 / (1 - ramp);
  for (const fraction of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    clampNear(velocity(duration * fraction, duration), cruise, 1e-3);
  }
});

void test('travel easing is monotonic and never passes the path end', () => {
  const duration = 0.6;
  let previous = 0;
  for (let index = 1; index <= 2000; index++) {
    const value = easedTravel((duration * index) / 2000, duration);
    assert.ok(value >= previous - 1e-12);
    assert.ok(value <= duration + 1e-12);
    previous = value;
  }
  assert.equal(previous, duration);
});

void test('travel easing handles short, zero-length and non-finite moves', () => {
  assert.equal(easedTravel(0.1, 0), 0);
  assert.equal(easedTravel(Number.NaN, 0.5), 0);
  assert.equal(easedTravel(0.1, Number.POSITIVE_INFINITY), 0);
  const duration = 0.01;
  let previous = 0;
  for (let index = 1; index <= 100; index++) {
    const value = easedTravel((duration * index) / 100, duration);
    assert.ok(Number.isFinite(value));
    assert.ok(value >= previous);
    assert.ok(value <= duration);
    previous = value;
  }
  assert.equal(easedTravel(duration, duration), duration);
  assert.equal(easedTravel(5, duration), duration);
});

type TestPose = Map<
  string,
  { quaternion: QuaternionType; position: Vector3Type; scale: Vector3Type }
>;
const bridgePose = (
  rotations: Record<string, [number, number, number, number]>,
  positions: Record<string, [number, number, number]> = {},
): TestPose =>
  new Map(
    Object.entries(rotations).map(([name, value]) => [
      name,
      {
        quaternion: new Quaternion(...value),
        position: new Vector3().fromArray(positions[name] ?? [0, 0, 0]),
        scale: new Vector3(1, 1, 1),
      },
    ]),
  );
const bridgePoses = () => ({
  outgoing: bridgePose(
    {
      thigh_l: [0.2, 0, 0, 0.9799],
      upperarm_r: [0.3, 0.1, 0, 0.9487],
      spine_02: [0.1, 0, 0, 0.995],
      head: [0, 0.12, 0, 0.9928],
    },
    { thigh_l: [0.01, 0.02, 0.03] },
  ),
  incoming: bridgePose({
    thigh_l: [-0.1, 0, 0, 0.995],
    upperarm_r: [0.1, -0.1, 0, 0.99],
    spine_02: [0.02, 0, 0, 0.9998],
    head: [0, 0.02, 0, 0.9998],
  }),
});

void test('bridge groups order legs before spine before arms with the head early', () => {
  assert.equal(motionBridgeGroup('thigh_l'), 'legs');
  assert.equal(motionBridgeGroup('pelvis'), 'legs');
  assert.equal(motionBridgeGroup('spine_02'), 'spine');
  assert.equal(motionBridgeGroup('neck_01'), 'head');
  assert.equal(motionBridgeGroup('head'), 'head');
  assert.equal(motionBridgeGroup('upperarm_r'), 'arms');
  assert.equal(motionBridgeGroup('hand_l'), 'arms');
  assert.equal(motionBridgeGroup('socket_handRight_rifle'), 'arms');
  assert.equal(motionBridgeGroup('socket_hipLeft'), 'legs');
  assert.equal(motionBridgeGroup('socket_back'), 'spine');
  assert.equal(motionBridgeGroup('unknown_node'), 'spine');
  assert.ok(MOTION_BRIDGE_HEAD_SHARE < MOTION_BRIDGE_LEG_SHARE);
  assert.ok(MOTION_BRIDGE_LEG_SHARE < MOTION_BRIDGE_SPINE_SHARE);
  assert.ok(MOTION_BRIDGE_SPINE_SHARE < MOTION_BRIDGE_ARM_SHARE);
  const fade = 0.2,
    middle = fade / 2;
  assert.equal(motionBridgeEnvelope('legs', 0, fade), 1);
  assert.equal(motionBridgeEnvelope('arms', fade, fade), 0);
  const leg = motionBridgeEnvelope('legs', middle, fade),
    head = motionBridgeEnvelope('head', middle, fade),
    spine = motionBridgeEnvelope('spine', middle, fade),
    arm = motionBridgeEnvelope('arms', middle, fade);
  assert.equal(leg, 0);
  assert.equal(head, 0);
  assert.ok(spine > 0 && spine < arm);
  assert.ok(arm > 0.4);
  for (const group of ['legs', 'spine', 'head', 'arms'] as const) {
    let previous = 1;
    for (let index = 0; index <= 100; index++) {
      const value = motionBridgeEnvelope(group, (fade * index) / 100, fade);
      assert.ok(value <= previous + 1e-12);
      previous = value;
    }
    assert.equal(previous, 0);
  }
});

void test('the bridge reproduces the outgoing pose first and the incoming pose last', () => {
  const { outgoing, incoming } = bridgePoses(),
    fade = 0.24,
    clip = motionBridgeClip(outgoing, incoming, fade);
  assert.equal(clip.duration, fade);
  assert.ok(clip.tracks.length > 0);
  for (const track of clip.tracks) {
    const split = track.name.lastIndexOf('.'),
      name = track.name.slice(0, split),
      property = track.name.slice(split + 1),
      from = outgoing.get(name),
      to = incoming.get(name);
    assert.ok(from && to);
    const values = Array.from(track.values);
    if (property === 'quaternion') {
      const first = new Quaternion().fromArray(values, 0),
        last = new Quaternion().fromArray(values, values.length - 4);
      assert.ok(to.quaternion.clone().multiply(first).angleTo(from.quaternion) < 1e-6);
      assert.ok(last.angleTo(new Quaternion()) < 1e-12);
    } else if (property === 'position') {
      const first = new Vector3().fromArray(values, 0),
        last = new Vector3().fromArray(values, values.length - 3);
      assert.ok(first.distanceTo(from.position.clone().sub(to.position)) < 1e-6);
      assert.equal(last.length(), 0);
    } else {
      assert.fail(property);
    }
  }
  assert.throws(() => motionBridgeClip(outgoing, incoming, 0), /Invalid motion bridge duration/);
});

void test('the bridge overlaps bone groups at mid-fade', () => {
  const { outgoing, incoming } = bridgePoses(),
    clip = motionBridgeClip(outgoing, incoming, 0.2),
    offsetAngle = (bone: string) => {
      const track = clip.tracks.find((value) => value.name === `${bone}.quaternion`);
      assert.ok(track);
      const values = Array.from(track.values),
        key = Math.ceil((values.length / 4 - 1) / 2) * 4;
      return new Quaternion().fromArray(values, key).angleTo(new Quaternion());
    };
  const leg = offsetAngle('thigh_l'),
    head = offsetAngle('head'),
    spine = offsetAngle('spine_02'),
    arm = offsetAngle('upperarm_r');
  assert.equal(leg, 0);
  assert.equal(head, 0);
  assert.ok(spine > 0);
  assert.ok(arm > spine);
});

void test('bridge clips are cached by exact poses', () => {
  const { outgoing, incoming } = bridgePoses(),
    clone = (pose: TestPose): TestPose =>
      new Map(
        [...pose].map(([name, value]) => [
          name,
          {
            quaternion: value.quaternion.clone(),
            position: value.position.clone(),
            scale: value.scale.clone(),
          },
        ]),
      );
  assert.equal(
    cachedMotionBridgeClip(outgoing, incoming, 0.2),
    cachedMotionBridgeClip(clone(outgoing), clone(incoming), 0.2),
  );
  assert.notEqual(
    cachedMotionBridgeClip(outgoing, incoming, 0.2),
    cachedMotionBridgeClip(outgoing, incoming, 0.3),
  );
});
