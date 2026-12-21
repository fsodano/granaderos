import type {
  BattleSnapshot,
  BattleUnit,
  MoveAction,
  TacticalPoint,
  TacticalRoutePoint,
  MovementStepResult,
} from './public/compatibility-types.ts';
import {
  actBattle,
  getReachable,
  movementStepCost,
  stanceCost,
  teamCanSee,
  canSee,
  approachCompleted,
  knownArtillery,
} from './tactical.js';
import { movementStance } from './tactical-condition.js';
import { sameCell, sameSurface, tacticalLevel, surfaceAt } from './tactical-space.js';
import { dialogueAvailability } from './npc-dialogue.ts';
import { recordPublicCombatMessage, storedCombatJournal } from './combat-journal.js';

const point = (p: TacticalRoutePoint): TacticalRoutePoint => ({
  x: p.x,
  y: p.y,
  ...(p.tacticalLevel === undefined ? {} : { tacticalLevel: p.tacticalLevel }),
  ...(p.kind ? { kind: p.kind } : {}),
  ...(p.linkId ? { linkId: p.linkId } : {}),
});
const ready = (u: BattleUnit | undefined): u is BattleUnit =>
  u !== undefined &&
  u.side === 'player' &&
  !u.militia &&
  !u.departure &&
  !u.routed &&
  !u.surrendered &&
  !u.unconscious &&
  u.hp >= 15 &&
  u.energy > 0;
const stopped = (state: BattleSnapshot): MovementStepResult => ({
  state,
  continuation: null,
  status: 'stopped',
});
function reject(state: BattleSnapshot, reason: string): MovementStepResult {
  const next = structuredClone(state);
  next.lastError = reason;
  next.log = [...(next.log ?? []), reason].slice(-80);
  recordPublicCombatMessage(next, reason);
  return stopped(next);
}

const marchCount = (text: string | undefined, name: string): number | null => {
  const prefix = `${name} avanza `;
  if (!text?.startsWith(prefix)) {
    return null;
  }
  const match = /^(\d+) casillas?\.$/.exec(text.slice(prefix.length));
  return match ? Number(match[1]) : null;
};

/** Merge the newest one-cell march line into this unit's earlier march summary.
 * Solo movement only merges with the line immediately before it, as it always
 * did. A round-robin group march passes the log and public-journal lengths
 * recorded when its order began, so it merges only inside that order and never
 * into lines from an earlier one. The log merges only when the matching
 * public-journal entry does.
 */
export function consolidateMarchJournal(
  state: BattleSnapshot,
  unitName: string,
  {
    logStart,
    journalStart,
  }: { logStart?: number | undefined; journalStart?: number | undefined } = {},
): void {
  const bounded = logStart !== undefined,
    suffix = ' casillas.',
    line = state.log.at(-1);
  if (line !== `${unitName} avanza 1 casilla.`) {
    return;
  }
  for (
    let index = state.log.length - 2;
    index >= (bounded ? logStart : state.log.length - 2);
    index--
  ) {
    const previous = state.log[index];
    if (previous === undefined) {
      return;
    }
    const count = marchCount(previous, unitName);
    if (count === null) {
      // Inside one group order, another member's march line is part of the
      // same round; anything else ends the scan. Solo movement stops at once.
      if (bounded && /^.+ avanza \d+ casillas?\.$/.test(previous)) {
        continue;
      }
      return;
    }
    if (!Number.isInteger(count)) {
      return;
    }
    const merged = `${unitName} avanza ${count + 1}${suffix}`,
      entries = storedCombatJournal(state),
      latest = entries.at(-1);
    let journalIndex = -1;
    if (latest?.text === line) {
      const floor = bounded ? (journalStart ?? 0) : entries.length - 2;
      for (let position = entries.length - 2; position >= floor; position--) {
        const prior = entries[position];
        if (prior?.text === previous && prior.turn === latest.turn) {
          journalIndex = position;
          break;
        }
        if (!bounded) {
          break;
        }
      }
    }
    if (bounded && journalIndex < 0) {
      return;
    }
    state.log[index] = merged;
    state.log.splice(state.log.length - 1, 1);
    if (journalIndex >= 0 && latest) {
      entries[journalIndex] = { turn: latest.turn, text: merged };
      entries.splice(entries.length - 1, 1);
      state.publicJournal = { version: 1, entries };
    }
    return;
  }
}

/** Commit one reached cell. The remaining route is a plan, never paid state.
 * Every step still passes through the ordinary movement/visibility/clock rules.
 * Callers discard the continuation whenever the destination or gait changes.
 */
export function movementStep(
  state: BattleSnapshot,
  action: MoveAction,
  continuation: TacticalRoutePoint[] | null = null,
): MovementStepResult {
  if (action?.type !== 'move') {
    return reject(state, 'La marcha necesita una orden de movimiento.');
  }
  const unit = state.units.find((u) => u.id === String(action.unitId));
  if (
    !ready(unit) ||
    state.deployment ||
    state.status !== 'active' ||
    !['player', 'interrupt'].includes(state.phase) ||
    unit.equipmentCursor
  ) {
    return reject(state, 'El combatiente no puede marchar ahora.');
  }
  if (
    action.movement !== undefined &&
    !['walk', 'run', 'crouch', 'prone'].includes(action.movement)
  ) {
    return reject(state, 'Forma de desplazamiento inválida.');
  }
  const destination = {
    x: action.x,
    y: action.y,
    tacticalLevel: action.tacticalLevel ?? tacticalLevel(unit),
  };
  if (
    !Number.isInteger(destination.x) ||
    !Number.isInteger(destination.y) ||
    !surfaceAt(state, destination)
  ) {
    return reject(state, 'El destino está fuera del sector.');
  }
  let conversationTarget;
  if (action.conversationTargetId !== undefined) {
    conversationTarget = state.npcs?.find((n) => n.id === action.conversationTargetId);
    const availability = dialogueAvailability(state, unit, conversationTarget, {
      visible: Boolean(conversationTarget && canSee(state, unit, conversationTarget)),
    });
    if (!conversationTarget) {
      return reject(state, 'El interlocutor ya no está en el sector.');
    }
    if (availability.reason && !availability.canApproach) {
      return reject(state, availability.reason);
    }
    if (state.mode !== 'exploration') {
      return reject(state, 'Terminá el combate antes de acercarte para conversar.');
    }
    if (
      !sameSurface(destination, conversationTarget) ||
      Math.abs(destination.x - conversationTarget.x) +
        Math.abs(destination.y - conversationTarget.y) !==
        1
    ) {
      return reject(state, 'El interlocutor cambió de lugar. Acercate de nuevo para conversar.');
    }
  }
  if (sameCell(unit, destination)) {
    return { state, continuation: null, status: 'completed' };
  }
  const stance = action.movement ? movementStance(action.movement) : unit.stance;
  const plannedUnit = action.movement
    ? {
        ...unit,
        movementMode: action.movement,
        stance,
        ap:
          state.mode === 'exploration' ? unit.ap : Math.max(0, unit.ap - stanceCost(unit, stance)),
      }
    : unit;
  let route: TacticalRoutePoint[] | undefined;
  if (continuation !== undefined && continuation !== null) {
    const lastPoint = Array.isArray(continuation) ? continuation.at(-1) : undefined;
    if (
      !Array.isArray(continuation) ||
      !continuation.length ||
      continuation.length > state.tiles.length + (state.upperSurfaces?.length ?? 0) ||
      !continuation.every(
        (p) => p && Number.isInteger(p.x) && Number.isInteger(p.y) && surfaceAt(state, p),
      ) ||
      !lastPoint ||
      !sameCell(lastPoint, destination)
    ) {
      return reject(state, 'La ruta de marcha ya no corresponde al destino.');
    }
    route = continuation;
  } else {
    const observed = (p: TacticalPoint) => teamCanSee(state, unit.side, p);
    const planning = {
      ...state,
      units: state.units
        .filter((v) => v.side === unit.side || observed(v))
        .map((v) => (v.id === unit.id ? plannedUnit : v)),
      npcs: (state.npcs ?? []).filter(observed),
      artillery: knownArtillery(state, unit),
    };
    route = getReachable(planning, plannedUnit, {
      ...(action.movementIntent === undefined ? {} : { movementIntent: action.movementIntent }),
      stopAt: (p) => sameCell(p, destination),
    })[0]?.path;
  }
  if (!route?.[0]) {
    return reject(state, 'Destino inaccesible o puntos de acción insuficientes.');
  }
  const first = point(route[0]),
    cost = movementStepCost(
      state,
      plannedUnit,
      unit,
      first,
      action.movementIntent === undefined ? {} : { movementIntent: action.movementIntent },
    );
  if (!Number.isFinite(cost)) {
    return reject(state, 'La ruta de marcha está bloqueada.');
  }
  if (state.mode !== 'exploration' && cost > plannedUnit.ap) {
    return reject(state, 'Faltan puntos de acción para continuar la marcha.');
  }
  // The selected peaceful resident waits only while this paid step executes.
  // Never persist the hold in a snapshot: cancelling, failing or replacing the
  // intent must leave no civilian frozen after the movement controller stops.
  const input = conversationTarget
    ? { ...state, approachingNpcIds: [conversationTarget.id] }
    : state;
  const next = actBattle(input, { ...action, ...first, type: 'move' }, { cost, path: [first] });
  if (conversationTarget) {
    delete next.approachingNpcIds;
  }
  const actor = next.units.find((u) => u.id === unit.id);
  if (next.pendingSectorOperation) {
    next.pendingSectorOperation = { ...next.pendingSectorOperation, order: { ...action } };
    return { state: next, continuation: route.map(point), status: 'interrupted' };
  }
  if (next.lastError) {
    return stopped(next);
  }
  // Keep one readable line for an uninterrupted exploration march. Intervening
  // civilian, contact or other events retain their original journal entries.
  if (continuation && state.mode === 'exploration') {
    consolidateMarchJournal(next, unit.name);
  }
  if (
    !ready(actor) ||
    !approachCompleted(state, next, unit.id, { destination: first }) ||
    next.turn !== state.turn ||
    next.status !== 'active'
  ) {
    return stopped(next);
  }
  if (sameCell(actor, destination)) {
    return { state: next, continuation: null, status: 'completed' };
  }
  return { state: next, continuation: route.slice(1).map(point), status: 'moving' };
}
