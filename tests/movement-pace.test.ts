import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MovementPace,
  atMovementPace,
  fasterActionCost,
  fasterSeconds,
} from '../packages/game/domain/shared/movement-pace.ts';
import { createBattle, actBattle, getReachable } from '../packages/game/tactical.js';
import { movementGroupCandidates } from '../packages/game/ja2-hud.ts';
import {
  executeGroupMove,
  groupMovementStep,
  planGroupMove,
} from '../packages/game/group-movement.ts';
import { travelLegHours } from '../packages/game/squad-travel.js';
import { initialCampaign } from '../packages/game/campaign.js';
import { present } from './assert-present.ts';

const flat = () =>
  Array.from({ length: 80 }, (_, i) => ({
    x: i % 10,
    y: Math.floor(i / 10),
    type: 'grass',
    blocked: false,
    cover: 0,
  }));
const battle = () =>
  createBattle(
    [
      { id: 0, name: 'Cabral', x: 1, y: 1 },
      { id: 1, name: 'Azurduy', x: 1, y: 2 },
    ],
    {
      width: 10,
      height: 8,
      tiles: flat(),
      enemies: [{ id: 'e', x: 6, y: 1 }],
      seed: 45,
    },
  );

void test('one pace states the 1.5x speed as two thirds of a former cost', () => {
  assert.equal(MovementPace.SpeedMultiplier, 1.5);
  assert.equal(atMovementPace(12), 8);
  assert.equal(fasterActionCost(8), 5);
  assert.equal(fasterSeconds(3), 2);
  assert.equal(fasterSeconds(1), 1);
});

void test('a tactical step costs two thirds of its former AP and exploration time', () => {
  const state = battle();
  const step = getReachable(state, '0').find((cell) => cell.x === 2 && cell.y === 1);
  assert.equal(present(step).cost, 5);

  state.mode = 'exploration';
  const before = state.elapsedSeconds ?? 0;
  const moved = actBattle(state, { type: 'move', unitId: 0, x: 2, y: 1 });
  assert.equal(present(moved.units[0]).x, 2);
  assert.equal((moved.elapsedSeconds ?? 0) - before, 2);
});

void test('one group order moves several combatants outside combat and is refused in combat', () => {
  const state = battle();
  state.mode = 'exploration';
  const enemy = state.units.find((unit) => unit.side === 'enemy');
  if (enemy) {
    enemy.energy = 0;
  }
  const request = { unitIds: ['0', '1'], anchorId: '0', x: 4, y: 6 };
  const plan = planGroupMove(state, request);
  assert.equal(plan.ok, true, plan.reason);
  const result = executeGroupMove(state, request);
  assert.equal(result.members.length, 2);
  assert.deepEqual(
    result.members.map((member) => [member.unitId, member.status, member.moved]),
    [
      ['0', 'arrived', true],
      ['1', 'arrived', true],
    ],
  );

  state.mode = 'combat';
  const refused = planGroupMove(state, request);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /exploración/);
});

void test('a group march alternates members instead of finishing one first', () => {
  const state = battle();
  state.mode = 'exploration';
  const enemy = state.units.find((unit) => unit.side === 'enemy');
  if (enemy) {
    enemy.energy = 0;
  }
  const request = { unitIds: ['0', '1'], anchorId: '0', x: 4, y: 6 };
  let next = state,
    continuation = null;
  const moved: string[] = [];
  for (let index = 0; index < 100; index++) {
    const result = groupMovementStep(next, request, continuation);
    next = result.state;
    continuation = result.continuation;
    if (moved.length < 4) {
      moved.push(String(result.unitId));
    }
    if (result.status !== 'moving') {
      break;
    }
  }
  assert.deepEqual(moved, ['0', '1', '0', '1']);
  const marchLines = next.log.filter((text) => /^.+ avanza \d+ casillas?\.$/.test(text));
  assert.equal(marchLines.length, 2, 'one consolidated line per member');
  assert.equal(next.publicJournal?.entries.filter((entry) => /avanza/.test(entry.text)).length, 2);
});

void test('group candidates exclude combatants who cannot march', () => {
  const state = battle();
  state.mode = 'exploration';
  const enemy = state.units.find((unit) => unit.side === 'enemy');
  if (enemy) {
    enemy.energy = 0;
  }
  assert.deepEqual(movementGroupCandidates(state), ['0', '1']);
  present(state.units.find((unit) => unit.id === '1')).knockedDown = true;
  assert.deepEqual(movementGroupCandidates(state), ['0']);
});

void test('a strategic town leg takes two thirds of its former hours', () => {
  const campaign = initialCampaign();
  assert.equal(travelLegHours('retiro', 'mendoza', 'march', campaign), 8);
});
