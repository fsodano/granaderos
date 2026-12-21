import type {
  BattleSnapshot,
  BattleUnit,
  GroupMoveAction,
  GroupMovementMember,
  GroupMovementContinuation,
  GroupMovementReport,
  GroupMovementResult,
  MovementStepResult,
  MovementMode,
  MoveAction,
  TacticalPoint,
} from './public/compatibility-types.ts';
import type { ReachableCell } from './public/tactical-query-types.ts';
type PlannedMember = Omit<GroupMovementMember, 'status'> & {
  status: 'skipped' | 'blocked' | 'ready' | 'arrived';
};
type GroupPlan =
  | { ok: false; reason: string; request: null; members: [] }
  | { ok: true; reason: string; request: GroupMoveAction; members: PlannedMember[] };
import { sameCell, sameSurface, spaceKey, surfaceAt, tacticalLevel } from './tactical-space.js';
import { planningPoint, moveOrder } from './tactical-planning-space.ts';
import { actBattle, getReachable, teamCanSee, knownArtillery } from './tactical.js';
import { movementStance } from './tactical-condition.js';
import { movementStep, consolidateMarchJournal } from './movement-step.ts';
import { storedCombatJournal } from './combat-journal.js';

export const GROUP_FALLBACK_RADIUS = 2;
const finishedGroupStatuses = new Set(['arrived', 'skipped', 'blocked', 'partial', 'stopped']);
const unfinishedMember = (member: { status?: string } | undefined): boolean =>
  Boolean(member && !finishedGroupStatuses.has(member.status ?? ''));
/** Round-robin cursor: every unfinished member takes its next paid cell before
 * any member takes a second one, so the formation advances together. */
function nextMemberIndex(members: readonly { status?: string }[], from: number): number {
  for (let offset = 1; offset <= members.length; offset++) {
    const index = (from + offset) % members.length;
    if (unfinishedMember(members[index])) {
      return index;
    }
  }
  return members.length;
}
function requiredUnit(state: BattleSnapshot, id: string): BattleUnit {
  const unit = state.units.find((member) => String(member.id) === id);
  if (!unit) {
    throw new Error('La formación contiene un combatiente ausente.');
  }
  return unit;
}
const point = planningPoint;
const key = spaceKey;
const distance = (a: TacticalPoint, b: TacticalPoint) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const safe = (s: BattleSnapshot) =>
  s.status === 'active' &&
  s.mode === 'exploration' &&
  s.phase === 'player' &&
  !s.interrupt &&
  !s.enemyTurn &&
  !s.reactionStack?.length;
const invalid = (reason: string): GroupPlan => ({ ok: false, reason, request: null, members: [] });
/** Why this combatant cannot join a group march, or an empty string when able.
 * Shared with the roster so a group never selects a member the plan would refuse. */
export function groupMarchReason(u: BattleUnit, movement: MovementMode | undefined) {
  if (u.hp <= 0) {
    return 'El combatiente ha caído.';
  }
  if (u.hp < 15 || u.unconscious) {
    return 'El combatiente está inconsciente.';
  }
  if (u.energy <= 0) {
    return 'El combatiente está agotado.';
  }
  if (u.departure) {
    return 'El combatiente ya salió del sector.';
  }
  if (u.routed || u.surrendered) {
    return 'El combatiente se ha retirado.';
  }
  if (u.knockedDown) {
    return 'Debe ponerse de pie antes de marchar.';
  }
  if (u.entangled) {
    return 'Debe liberarse de las boleadoras antes de marchar.';
  }
  if (u.mounted && (movement === 'crouch' || movement === 'prone')) {
    return 'Debe desmontar antes de agacharse.';
  }
  return '';
}

function movementView(state: BattleSnapshot, unit: BattleUnit, movement: MovementMode | undefined) {
  // Hostile positions that the squad cannot see do not influence formation
  // destinations or preview paths. The real reducer remains authoritative.
  const units = state.units.filter(
    (u) => !u.departure && (u.side === 'player' || teamCanSee(state, 'player', u)),
  );
  const record = movement
    ? { ...unit, movementMode: movement, stance: movementStance(movement) }
    : unit;
  const bodies = units
    .filter((u) => !u.departure && u.id !== unit.id && (u.unconscious || u.hp <= 0 || u.routed))
    .map((u) => ({ id: `formation-body-${u.id}`, ...point(u) }));
  return {
    ...state,
    units: units.map((u) => (u.id === unit.id ? record : u)),
    npcs: [...(state.npcs ?? []).filter((npc) => teamCanSee(state, 'player', npc)), ...bodies],
    artillery: knownArtillery(state, unit),
  };
}
function destinationFor(
  state: BattleSnapshot,
  unit: BattleUnit,
  desired: TacticalPoint,
  reserved: Set<string>,
  movement: MovementMode | undefined,
): ReachableCell | null {
  const view = movementView(state, unit, movement),
    occupied = new Set(view.units.filter((u) => u.id !== unit.id).map(key));
  const center = {
    ...point(desired),
    x: Math.max(0, Math.min(state.width - 1, desired.x)),
    y: Math.max(0, Math.min(state.height - 1, desired.y)),
  };
  const options = getReachable(view, String(unit.id)).filter(
    (p) =>
      sameSurface(p, center) &&
      distance(p, center) <= GROUP_FALLBACK_RADIUS &&
      !reserved.has(key(p)) &&
      !occupied.has(key(p)),
  );
  options.sort(
    (a, b) =>
      distance(a, desired) - distance(b, desired) || a.cost - b.cost || a.y - b.y || a.x - b.x,
  );
  return options[0] ?? null;
}

/** Pure preview. The anchor is first; the other members keep selection order.
 * Invalid input rejects the entire command. Unable members remain in the result
 * as skipped entries. A blocked formation slot searches within two map tiles.
 */
export function planGroupMove(state: BattleSnapshot, request: GroupMoveAction): GroupPlan {
  if (!state || !Array.isArray(state.units) || !Array.isArray(state.tiles)) {
    return invalid('El estado táctico no es válido.');
  }
  if (!safe(state)) {
    return invalid('El movimiento en grupo requiere exploración sin combate ni interrupciones.');
  }
  if (
    !request ||
    !Array.isArray(request.unitIds) ||
    !request.unitIds.length ||
    request.unitIds.length > 200
  ) {
    return invalid('Seleccioná uno o más combatientes.');
  }
  if (
    !request.unitIds.every(
      (id) =>
        (typeof id === 'string' && id.length > 0 && id.length <= 100) ||
        (typeof id === 'number' && Number.isSafeInteger(id)),
    )
  ) {
    return invalid('La selección contiene un identificador inválido.');
  }
  if (
    !(
      (typeof request.anchorId === 'string' &&
        request.anchorId.length > 0 &&
        request.anchorId.length <= 100) ||
      (typeof request.anchorId === 'number' && Number.isSafeInteger(request.anchorId))
    )
  ) {
    return invalid('Elegí un combatiente de referencia válido.');
  }
  const ids = request.unitIds.map(String),
    anchorId = String(request.anchorId),
    units = ids.map((id) => state.units.find((u) => String(u.id) === id));
  if (
    new Set(ids).size !== ids.length ||
    !units.every((u): u is BattleUnit => Boolean(u && u.side === 'player' && !u.militia)) ||
    !ids.includes(anchorId)
  ) {
    return invalid('La selección o el combatiente de referencia no es válido.');
  }
  const anchor = units.find((u) => String(u.id) === anchorId);
  if (!anchor) {
    return invalid('Elegí un combatiente de referencia válido.');
  }
  if (
    !Number.isInteger(request.x) ||
    !Number.isInteger(request.y) ||
    request.x < 0 ||
    request.y < 0 ||
    request.x >= state.width ||
    request.y >= state.height ||
    !surfaceAt(state, {
      ...request,
      tacticalLevel:
        request.tacticalLevel === undefined ? tacticalLevel(anchor) : request.tacticalLevel,
    })
  ) {
    return invalid('El destino está fuera del sector.');
  }
  if (
    request.movement !== undefined &&
    !['walk', 'run', 'crouch', 'prone'].includes(request.movement)
  ) {
    return invalid('La forma de desplazamiento no es válida.');
  }
  if (request.movementIntent !== undefined && request.movementIntent !== 'forward') {
    return invalid('Retroceder o avanzar de costado requiere una orden individual.');
  }
  const anchorReason = groupMarchReason(anchor, request.movement);
  if (anchorReason) {
    return invalid(`El combatiente de referencia no puede marchar. ${anchorReason}`);
  }
  const normalized = {
    unitIds: ids,
    anchorId,
    x: request.x,
    y: request.y,
    ...(state.upperSurfaces?.length || request.tacticalLevel !== undefined
      ? {
          tacticalLevel:
            request.tacticalLevel === undefined ? tacticalLevel(anchor) : request.tacticalLevel,
        }
      : {}),
    ...(request.movement !== undefined ? { movement: request.movement } : {}),
  };
  const ordered = [anchor, ...units.filter((u) => String(u.id) !== anchorId)],
    reserved = new Set<string>(),
    members: PlannedMember[] = [];
  for (const unit of ordered) {
    const from = point(unit, Boolean(state.upperSurfaces?.length)),
      desired = {
        ...point(normalized),
        x: request.x + unit.x - anchor.x,
        y: request.y + unit.y - anchor.y,
      },
      reason = groupMarchReason(unit, request.movement);
    const base: PlannedMember = {
      unitId: String(unit.id),
      from,
      desired,
      destination: null,
      path: [],
      cost: 0,
      status: 'skipped',
      reason,
    };
    if (reason) {
      members.push(base);
      continue;
    }
    const selected = destinationFor(state, unit, desired, reserved, request.movement);
    if (!selected) {
      members.push({
        ...base,
        status: 'blocked',
        reason: 'No hay una casilla accesible cerca de su puesto en la formación.',
      });
      continue;
    }
    reserved.add(key(selected));
    members.push({
      ...base,
      destination: point(selected, Boolean(state.upperSurfaces?.length)),
      path: selected.path.map((step) => ({ ...step })),
      cost: selected.cost,
      status: selected.path.length ? 'ready' : 'arrived',
      reason: distance(selected, desired) ? 'Puesto ajustado a una casilla accesible.' : '',
    });
  }
  return { ok: true, reason: '', request: normalized, members };
}

/** Members move sequentially through ordinary reducer orders. Elapsed time is
 * the sum of those legal orders; this does not simulate simultaneous movement.
 * Never accept a cached preview as authority: the executor plans again.
 */
export function executeGroupMove(
  state: BattleSnapshot,
  request: GroupMoveAction,
): GroupMovementResult & { plan: GroupPlan } {
  const plan = planGroupMove(state, request);
  if (!plan.ok) {
    return {
      state,
      plan,
      members: [],
      status: 'invalid',
      reason: plan.reason,
      elapsedSeconds: 0,
      actions: 0,
      orders: [],
    };
  }
  let next = state,
    stopped = false,
    contact = false,
    stopReason = '';
  const members: GroupMovementMember[] = [],
    orders: MoveAction[] = [];
  for (const entry of plan.members) {
    const unit = requiredUnit(next, entry.unitId),
      base = {
        ...entry,
        to: point(unit, Boolean(next.upperSurfaces?.length)),
        moved: false,
        energyBefore: unit.energy,
        energyAfter: unit.energy,
        elapsedSeconds: 0,
      };
    if (stopped) {
      members.push({ ...base, status: 'stopped', reason: stopReason });
      continue;
    }
    const reason = groupMarchReason(unit, plan.request.movement);
    if (reason) {
      members.push({ ...base, status: 'skipped', reason });
      continue;
    }
    // Earlier members may have changed access. Recheck only known occupancy and
    // preserve each other member's assigned destination.
    const reserved = new Set(
      plan.members.flatMap((m) =>
        m.unitId !== entry.unitId && m.destination ? [key(m.destination)] : [],
      ),
    );
    if (!entry.desired) {
      throw new Error('La formación necesita un destino para cada combatiente.');
    }
    const destination = destinationFor(next, unit, entry.desired, reserved, plan.request.movement);
    if (!destination) {
      members.push({
        ...base,
        status: 'blocked',
        reason: 'La ruta hacia su puesto está bloqueada.',
      });
      continue;
    }
    if (!destination.path.length) {
      members.push({
        ...base,
        destination: point(destination, Boolean(next.upperSurfaces?.length)),
        status: 'arrived',
      });
      continue;
    }
    const action = moveOrder(
      next,
      unit,
      destination,
      plan.request.movement !== undefined ? { movement: plan.request.movement } : {},
    );
    const moved = actBattle(next, action);
    if (moved.lastError) {
      members.push({
        ...base,
        destination: point(destination, Boolean(next.upperSurfaces?.length)),
        status: 'blocked',
        reason: moved.lastError,
      });
      continue;
    }
    const actual = requiredUnit(moved, entry.unitId),
      arrived = sameCell(actual, destination),
      elapsedSeconds = (moved.elapsedSeconds ?? 0) - (next.elapsedSeconds ?? 0);
    next = moved;
    orders.push(action);
    stopped = Boolean(next.pendingSectorOperation) || !safe(next);
    contact =
      stopped &&
      (next.mode !== 'exploration' ||
        next.phase !== 'player' ||
        Boolean(next.interrupt || next.enemyTurn || next.reactionStack?.length));
    stopReason = contact
      ? 'Contacto enemigo: el movimiento del grupo se detuvo.'
      : 'La exploración terminó: el movimiento del grupo se detuvo.';
    members.push({
      ...base,
      destination: point(destination, Boolean(next.upperSurfaces?.length)),
      to: point(actual),
      moved: !sameCell(base.from, actual),
      energyAfter: actual.energy,
      elapsedSeconds,
      status: stopped ? 'stopped' : arrived ? 'arrived' : 'partial',
      reason: stopped
        ? stopReason
        : arrived
          ? distance(destination, entry.desired)
            ? 'Puesto ajustado a una casilla accesible.'
            : ''
          : groupMarchReason(actual, plan.request.movement) ||
            'El combatiente no pudo completar la ruta.',
    });
    if (next.pendingSectorOperation) {
      const progress: GroupMovementContinuation = {
        request: plan.request,
        members: plan.members,
        index: members.length - 1,
        route: null,
        orders: [...orders],
        startSeconds: state.elapsedSeconds ?? 0,
        logStart: state.log.length,
        journalStart: storedCombatJournal(state).length,
      };
      for (const [index, member] of members.entries()) {
        progress.members[index] = { ...member };
      }
      next.pendingSectorOperation = {
        kind: 'groupMovement',
        request: structuredClone(request),
        continuation: structuredClone(progress),
        interruptedAtSecond: (next.startSeconds ?? 0) + (next.elapsedSeconds ?? 0),
      };
    }
  }
  const status = contact
    ? 'contact'
    : members.every((m) => m.status === 'arrived')
      ? 'completed'
      : 'partial';
  return {
    state: next,
    plan,
    members,
    status,
    reason: stopped
      ? stopReason
      : status === 'partial'
        ? 'Parte del grupo no pudo alcanzar su puesto.'
        : '',
    elapsedSeconds: (next.elapsedSeconds ?? 0) - (state.elapsedSeconds ?? 0),
    actions: orders.length,
    orders,
  };
}

function continueGroupMove(
  state: BattleSnapshot,
  request: GroupMoveAction,
  continuation: GroupMovementContinuation | null = null,
): MovementStepResult<GroupMovementContinuation> {
  let result;
  do {
    result = groupMovementStep(state, request, continuation);
    state = result.state;
    continuation = result.continuation;
  } while (result.status === 'moving');
  return result;
}

export function resumeGroupMove(state: BattleSnapshot): BattleSnapshot {
  const pending = state.pendingSectorOperation;
  if (pending?.kind !== 'groupMovement') {
    return state;
  }
  if (!pending.request) {
    throw new Error('La marcha suspendida necesita su orden original.');
  }
  return continueGroupMove(state, pending.request, pending.continuation).state;
}

/** Browser walking pays one actor's next cell, then waits for its animation.
 * The initial formation goals stay fixed until the user replaces the command.
 * Members take turns, one paid cell each, so the formation advances together;
 * elapsed time remains the sum of those legal cells. A continuation contains
 * planning/report data only; every paid cell still passes through movementStep
 * and the ordinary collision/contact rules.
 */
export function groupMovementStep(
  state: BattleSnapshot,
  request: GroupMoveAction,
  continuation: GroupMovementContinuation | null = null,
): MovementStepResult<GroupMovementContinuation> {
  const invalidResult = (reason: string): MovementStepResult<GroupMovementContinuation> => ({
    state,
    continuation: null,
    status: 'invalid',
    report: { members: [], status: 'invalid', reason, actions: 0, orders: [], elapsedSeconds: 0 },
  });
  let progress: GroupMovementContinuation;
  if (continuation) {
    if (!safe(state)) {
      return invalidResult(
        'El movimiento en grupo requiere exploración sin combate ni interrupciones.',
      );
    }
    const ids = Array.isArray(request?.unitIds) ? request.unitIds.map(String) : [],
      anchorId = String(request?.anchorId),
      ordered = [anchorId, ...ids.filter((id) => id !== anchorId)],
      saved = continuation.request;
    const requestedLevel =
      request?.tacticalLevel === undefined
        ? tacticalLevel(continuation.members?.[0]?.from)
        : request.tacticalLevel;
    const sameRequest =
      saved &&
      JSON.stringify(saved.unitIds) === JSON.stringify(ids) &&
      saved.anchorId === anchorId &&
      tacticalLevel(saved) === requestedLevel &&
      (['x', 'y', 'movement'] as const).every((key) => saved[key] === request[key]);
    const validPoint = (p: TacticalPoint | null | undefined) =>
      p && Number.isInteger(p.x) && Number.isInteger(p.y) && surfaceAt(state, p);
    const valid =
      sameRequest &&
      new Set(ids).size === ids.length &&
      ids.includes(anchorId) &&
      ids.every((id) =>
        state.units.some((u) => u.id === id && u.side === 'player' && !u.militia),
      ) &&
      Array.isArray(continuation.members) &&
      continuation.members.length === ids.length &&
      continuation.members.every(
        (member, index) =>
          member.unitId === ordered[index] &&
          validPoint(member.from) &&
          member.desired &&
          Number.isInteger(member.desired.x) &&
          Number.isInteger(member.desired.y) &&
          (!member.destination || validPoint(member.destination)),
      ) &&
      Number.isInteger(continuation.index) &&
      continuation.index >= 0 &&
      continuation.index <= ids.length &&
      Array.isArray(continuation.orders) &&
      Number.isFinite(continuation.startSeconds) &&
      continuation.startSeconds <= (state.elapsedSeconds ?? 0) &&
      (continuation.logStart === undefined ||
        (Number.isInteger(continuation.logStart) && continuation.logStart >= 0)) &&
      (continuation.journalStart === undefined ||
        (Number.isInteger(continuation.journalStart) && continuation.journalStart >= 0));
    if (!valid) {
      return invalidResult('La formación ya no corresponde a la orden de marcha.');
    }
    progress = structuredClone(continuation);
    // A continuation saved before the boundary existed merges nothing back.
    progress.logStart ??= state.log.length;
    progress.journalStart ??= storedCombatJournal(state).length;
  } else {
    const plan = planGroupMove(state, request);
    if (!plan.ok) {
      return invalidResult(plan.reason);
    }
    progress = {
      request: plan.request,
      members: plan.members,
      index: 0,
      route: null,
      orders: [],
      startSeconds: state.elapsedSeconds ?? 0,
      logStart: state.log.length,
      journalStart: storedCombatJournal(state).length,
    };
  }
  const report = (next: BattleSnapshot, status: string, reason = ''): GroupMovementReport => ({
    members: progress.members,
    status,
    reason,
    actions: progress.orders.length,
    orders: progress.orders,
    elapsedSeconds: (next.elapsedSeconds ?? 0) - progress.startSeconds,
  });
  while (progress.index < progress.members.length) {
    const entry = progress.members[progress.index];
    if (!entry?.desired) {
      return invalidResult('La formación necesita un destino para cada combatiente.');
    }
    const unit = requiredUnit(state, entry.unitId),
      base = {
        ...entry,
        to: point(unit, Boolean(state.upperSurfaces?.length)),
        energyBefore: entry.energyBefore ?? unit.energy,
        energyAfter: unit.energy,
      };
    const reason = groupMarchReason(unit, progress.request.movement);
    if (reason) {
      progress.members[progress.index] = { ...base, status: 'skipped', reason };
      progress.index = nextMemberIndex(progress.members, progress.index);
      progress.route = null;
      continue;
    }
    const reserved = new Set(
      progress.members.flatMap((m) =>
        m.unitId !== entry.unitId && m.destination ? [key(m.destination)] : [],
      ),
    );
    const destination =
      progress.route && entry.destination
        ? { ...entry.destination, path: progress.route }
        : destinationFor(state, unit, entry.desired, reserved, progress.request.movement);
    if (!destination) {
      progress.members[progress.index] = {
        ...base,
        status: 'blocked',
        reason: 'La ruta hacia su puesto está bloqueada.',
      };
      progress.index = nextMemberIndex(progress.members, progress.index);
      progress.route = null;
      continue;
    }
    if (!destination.path.length) {
      progress.members[progress.index] = {
        ...base,
        destination: point(destination, Boolean(state.upperSurfaces?.length)),
        status: 'arrived',
      };
      progress.index = nextMemberIndex(progress.members, progress.index);
      progress.route = null;
      continue;
    }
    const action: MoveAction = {
      type: 'move',
      unitId: entry.unitId,
      ...point(destination, Boolean(state.upperSurfaces?.length)),
      ...(progress.request.movement !== undefined ? { movement: progress.request.movement } : {}),
    };
    const result = movementStep(state, action, progress.route),
      next = result.state,
      actual = requiredUnit(next, entry.unitId);
    if (next.pendingSectorOperation) {
      progress.route = result.continuation;
      progress.members[progress.index] = {
        ...base,
        destination: point(destination, Boolean(next.upperSurfaces?.length)),
        status: 'interrupted',
      };
      next.pendingSectorOperation = {
        kind: 'groupMovement',
        request: structuredClone(request),
        continuation: structuredClone(progress),
        interruptedAtSecond: (next.startSeconds ?? 0) + (next.elapsedSeconds ?? 0),
      };
      return {
        state: next,
        unitId: entry.unitId,
        continuation: progress,
        status: 'interrupted',
        report: report(next, 'interrupted', 'El tiempo de campaña está en pausa.'),
      };
    }
    if (next.lastError || sameCell(unit, actual)) {
      progress.members[progress.index] = {
        ...base,
        destination: point(destination, Boolean(state.upperSurfaces?.length)),
        status: 'blocked',
        reason: next.lastError ?? 'La ruta hacia su puesto está bloqueada.',
      };
      progress.index = nextMemberIndex(progress.members, progress.index);
      progress.route = null;
      continue;
    }
    // Replay receipts name only the cell that was actually reached. A later
    // redirect must never charge for the discarded formation destination.
    progress.orders.push({ ...action, ...point(actual, Boolean(next.upperSurfaces?.length)) });
    consolidateMarchJournal(next, unit.name, {
      logStart: progress.logStart,
      journalStart: progress.journalStart,
    });
    const contact = !safe(next),
      arrived = sameCell(actual, destination);
    progress.members[progress.index] = {
      ...base,
      destination: point(destination, Boolean(next.upperSurfaces?.length)),
      to: point(actual, Boolean(next.upperSurfaces?.length)),
      moved: true,
      energyAfter: actual.energy,
      elapsedSeconds:
        (entry.elapsedSeconds ?? 0) + (next.elapsedSeconds ?? 0) - (state.elapsedSeconds ?? 0),
      status: contact
        ? 'stopped'
        : arrived
          ? 'arrived'
          : result.status === 'moving'
            ? 'moving'
            : 'partial',
      reason: contact
        ? 'Contacto enemigo: el movimiento del grupo se detuvo.'
        : result.status === 'stopped'
          ? groupMarchReason(actual, progress.request.movement)
          : '',
    };
    progress.route = result.continuation;
    if (contact) {
      for (const [index, member] of progress.members.entries()) {
        if (index === progress.index || !unfinishedMember(member)) {
          continue;
        }
        progress.members[index] = {
          ...member,
          status: 'stopped',
          reason: 'Contacto enemigo: el movimiento del grupo se detuvo.',
        };
      }
      progress.route = null;
      return {
        state: next,
        unitId: entry.unitId,
        continuation: null,
        status: 'contact',
        report: report(next, 'contact', 'Contacto enemigo: el movimiento del grupo se detuvo.'),
      };
    }
    // Rotate after every paid cell. The next member re-plans from the current
    // positions, so no member walks a second cell before the others move.
    progress.index = nextMemberIndex(progress.members, progress.index);
    progress.route = null;
    const complete = progress.index >= progress.members.length,
      status = complete
        ? progress.members.every((m) => m.status === 'arrived')
          ? 'completed'
          : 'partial'
        : 'moving';
    return {
      state: next,
      unitId: entry.unitId,
      continuation: complete ? null : progress,
      status,
      report: report(
        next,
        status,
        status === 'partial' ? 'Parte del grupo no pudo alcanzar su puesto.' : '',
      ),
    };
  }
  const status = progress.members.every((m) => m.status === 'arrived') ? 'completed' : 'partial';
  return {
    state,
    continuation: null,
    status,
    report: report(
      state,
      status,
      status === 'partial' ? 'Parte del grupo no pudo alcanzar su puesto.' : '',
    ),
  };
}
