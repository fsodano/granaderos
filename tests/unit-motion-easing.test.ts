import test from 'node:test';
import assert from 'node:assert/strict';

const { easedTravel, TRAVEL_EASE_SECONDS } = await import('../apps/web/app/unit-motion-easing.ts');

const duration = 1;
const h = 1e-4;
/** Warped-distance speed in real seconds at a point of one track. */
function speed(time: number, rampIn: boolean, rampOut: boolean): number {
  const before = Math.max(0, time - h);
  const after = Math.min(duration, time + h);
  return (
    (easedTravel(after, duration, rampIn, rampOut) -
      easedTravel(before, duration, rampIn, rampOut)) /
    (after - before)
  );
}

void test('every ramp combination keeps the endpoints and stays monotonic', () => {
  for (const rampIn of [true, false]) {
    for (const rampOut of [true, false]) {
      assert.equal(easedTravel(0, duration, rampIn, rampOut), 0);
      assert.equal(easedTravel(duration, duration, rampIn, rampOut), duration);
      let previous = -1;
      for (let index = 0; index <= 200; index++) {
        const value = easedTravel((duration * index) / 200, duration, rampIn, rampOut);
        assert.ok(value >= previous - 1e-12, `${rampIn}:${rampOut} at ${index}`);
        previous = value;
      }
      // Deterministic for the same input.
      assert.equal(
        easedTravel(0.4, duration, rampIn, rampOut),
        easedTravel(0.4, duration, rampIn, rampOut),
      );
    }
  }
});

void test('one standalone track accelerates out of rest and decelerates into it', () => {
  assert.ok(speed(0, true, true) < 0.05, String(speed(0, true, true)));
  assert.ok(speed(duration, true, true) < 0.05, String(speed(duration, true, true)));
  assert.ok(speed(duration / 2, true, true) > 0.9);
});

void test('a continuous move gets one start ramp, cruise, and one end ramp', () => {
  // Track A begins the move (start ramp only), track B ends it (end ramp only).
  const first = (time: number) => speed(time, true, false);
  const last = (time: number) => speed(time, false, true);
  assert.ok(first(0) < 0.05, `A starts moving: ${first(0)}`);
  assert.ok(last(0) > 0.9, `B restarts the ease: ${last(0)}`);
  // The boundary carries speed: no second acceleration.
  assert.ok(
    Math.abs(first(duration) - last(0)) < 0.02,
    `boundary ${first(duration)} -> ${last(0)}`,
  );
  // Cruise in the middle of both.
  assert.ok(first(duration / 2) > 0.9);
  assert.ok(last(duration / 2) > 0.9);
  assert.ok(last(duration) < 0.05, `B does not stop: ${last(duration)}`);
});

void test('a middle track cruises throughout', () => {
  for (const time of [0, 0.25, 0.5, 0.75, 1]) {
    assert.ok(Math.abs(speed(time, false, false) - 1) < 1e-9);
  }
});

void test('the ramp length is bounded by the move duration', () => {
  assert.ok(TRAVEL_EASE_SECONDS > 0);
  const short = 0.2;
  // At most 20 % of a short move goes on one ramp, so endpoints still hold.
  assert.equal(easedTravel(0, short), 0);
  assert.equal(easedTravel(short, short), short);
  // The warp is symmetric: the midpoint is exact, the quarter is still accelerating.
  assert.ok(Math.abs(easedTravel(short * 0.5, short) - short * 0.5) < 1e-9);
  assert.ok(easedTravel(short * 0.25, short) < short * 0.25);
});
