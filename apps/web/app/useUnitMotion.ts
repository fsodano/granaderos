'use client';

import type {
  BattleSnapshot,
  BattleBody,
  TacticalRoutePoint,
} from '../../../packages/game/public/compatibility-types.ts';
import { useEffect, useRef, useState, useMemo } from 'react';
import {
  getReachable,
  teamCanSee,
  sameCell,
  sameSurface,
  spaceKey,
  tacticalLevel,
  surfacesAtLevel,
  ladderGeometry,
  sampleLadderClimb,
} from '../../../packages/game/public/game-runtime-api.ts';
import { surfaceMotionPoint, type SurfaceRenderOffset } from '../lib/tactical-elevation';
import { movementStepDuration } from '../lib/three/movement-timing';
import { easedTravel } from './unit-motion-easing';
import { TILE_METRES } from '../lib/three/projection';
import type { ClimbGeometry } from '../lib/three/climb-contact-fit';

type Point = {
  x: number;
  y: number;
  tacticalLevel?: number;
  kind?: string;
  linkId?: string;
  climbKind?: string | undefined;
  renderedHeight?: number;
  renderedOffset?: SurfaceRenderOffset;
};
export type Motion = Point & {
  direction: number;
  frame: number;
  moving: boolean;
  settled?: boolean;
  elapsedMs?: number;
  speed?: number;
  segmentFraction?: number;
  climbDirection?: number;
  climbGeometry?: ClimbGeometry;
  travelX?: number;
  travelY?: number;
  elapsedDistance?: number;
  elapsedTravelX?: number;
  elapsedTravelY?: number;
};
type Track = {
  points: Point[];
  start: number;
  animationOffset: number;
  distanceOffset: number;
  travelOffsetX: number;
  travelOffsetY: number;
  steps: number[];
  duration: number;
  direction: number;
  preservedDirection?: number | undefined;
  /** A continuous move restarts tracks per cell: only the first gets the
   * start ramp, only the last gets the end ramp. */
  rampIn: boolean;
  /** Cleared when a successor track arrives, so the end ramp belongs to the
   * final track of the move by position, not to a moving-id flag. */
  final: boolean;
};
function routePoint(points: readonly Point[], index: number): Point {
  const point = points[index];
  if (!point) {
    throw new RangeError('Movement route is missing an endpoint');
  }
  return point;
}
function stepDuration(steps: readonly number[], index: number): number {
  const duration = steps[index];
  if (duration === undefined || duration <= 0) {
    throw new RangeError('Movement step requires a positive duration');
  }
  return duration;
}
const MOTION_FRAME_MS = 1000 / 60,
  MOTION_FRAME_TOLERANCE_MS = 1;
export type MovementFacingOverride = {
  battle: BattleSnapshot;
  unitId: string;
  direction: number;
};
type OverrideHolder = { current: MovementFacingOverride | null };
export const actorMotionKey = (kind: 'unit' | 'npc', id: string) => `${kind}:${id}`;
const actors = (battle: BattleSnapshot) => [
  ...battle.units.map((unit) => ({
    unit,
    key: actorMotionKey('unit', unit.id),
    kind: 'unit',
  })),
  ...(battle.npcs ?? []).map((unit) => ({
    unit,
    key: actorMotionKey('npc', unit.id),
    kind: 'npc',
  })),
];
const admitted = (set: ReadonlySet<string> | undefined, key: string, id: string) =>
  !set || set.has(key) || set.has(id);
export function motionActivity(battle: BattleSnapshot, positions: Record<string, Motion>) {
  const moving = ({ unit, key }: ReturnType<typeof actors>[number]) =>
    !unit.departure &&
    !unit.fled &&
    !(unit.hp <= 0) &&
    !unit.unconscious &&
    Boolean((positions[key] ?? positions[unit.id])?.moving);
  const combat = battle.mode !== 'exploration',
    entries = actors(battle);
  return {
    moving: entries.some(moving),
    blocking: entries.some(
      (actor) =>
        moving(actor) && (combat || (actor.kind === 'unit' && actor.unit.side === 'player')),
    ),
  };
}
export function takeMovementFacingOverride(
  holder: OverrideHolder | undefined,
  battle: BattleSnapshot,
) {
  const command = holder?.current;
  if (holder) {
    holder.current = null;
  }
  return command?.battle === battle ? command : null;
}
// Screen compass after the map's isometric projection, clockwise from north.
export function motionDirection(a: Point, b: Point, preservedDirection?: number) {
  const climbing = b.kind === 'climb',
    descending = climbing && (b.renderedHeight ?? 0) < (a.renderedHeight ?? 0);
  if (preservedDirection !== undefined && !climbing) {
    return preservedDirection;
  }
  if (climbing && Math.abs(b.x - a.x) + Math.abs(b.y - a.y) < 0.000001) {
    return 5;
  }
  const x = (b.x - a.x) * (descending ? -1 : 1),
    y = (b.y - a.y) * (descending ? -1 : 1),
    dx = x - y,
    dy = x + y;
  return (Math.round(Math.atan2(dx, -dy) / (Math.PI / 4)) + 8) % 8;
}
export function movementRoute(
  previous: BattleSnapshot,
  unit: BattleBody,
  target: Point & { lastMovePath?: TacticalRoutePoint[] },
  charge = false,
  preserveFacing = false,
): Point[] {
  const recorded = target.lastMovePath,
    firstRecorded = recorded?.[0],
    lastRecorded = recorded?.at(-1);
  if (
    recorded &&
    firstRecorded &&
    lastRecorded &&
    sameCell(lastRecorded, target) &&
    (firstRecorded.kind === 'climb' ||
      (sameSurface(unit, firstRecorded) &&
        Math.max(Math.abs(firstRecorded.x - unit.x), Math.abs(firstRecorded.y - unit.y)) === 1))
  ) {
    return [unit, ...recorded];
  }
  const dx = target.x - unit.x,
    dy = target.y - unit.y;
  if (
    charge &&
    sameSurface(unit, target) &&
    (dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy))
  ) {
    const points: Point[] = [unit];
    for (let i = 1; i <= Math.max(Math.abs(dx), Math.abs(dy)); i++) {
      points.push({
        x: unit.x + Math.sign(dx) * i,
        y: unit.y + Math.sign(dy) * i,
        tacticalLevel: tacticalLevel(unit),
      });
    }
    if (
      points.every((p) =>
        surfacesAtLevel(previous, tacticalLevel(p)).some((t) => sameCell(t, p) && !t.blocked),
      )
    ) {
      return points;
    }
  }
  // Animation needs one destination, not a full-map movement overlay. Stop when
  // the same pathfinder settles that cell, preserving its route and tie order.
  const combatant = previous.units.find((candidate) => candidate.id === unit.id);
  const reachable = combatant
    ? getReachable({ ...previous, status: 'active', mode: 'exploration' }, combatant, {
        stopAt: (point: Point) => sameCell(point, target),
        ...(preserveFacing ? { movementIntent: 'preserveFacing' } : {}),
      }).find((p) => sameCell(p, target))
    : undefined;
  if (reachable?.path) {
    return [unit, ...reachable.path];
  }
  // A charge may be diagonal; a resolved turn can end on a previously occupied
  // cell. Traverse terrain, allowing the authoritative destination to be reached.
  if (!sameSurface(unit, target)) {
    return [unit, target];
  }
  const queue: Point[][] = [[unit]],
    seen = new Set([spaceKey(unit)]),
    tiles = surfacesAtLevel(previous, tacticalLevel(unit));
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i];
    const p = path?.at(-1);
    if (!path || !p) {
      continue;
    }
    if (sameCell(p, target)) {
      return path;
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const x = p.x + dx,
        y = p.y + dy,
        next = { x, y, tacticalLevel: tacticalLevel(unit) },
        key = spaceKey(next);
      if (seen.has(key) || !tiles.some((t) => sameCell(t, next) && !t.blocked)) {
        continue;
      }
      seen.add(key);
      queue.push([...path, next]);
    }
  }
  return [unit, target];
}
export function sampleMovementSegment(a: Point, b: Point, fraction: number) {
  const offsetA = a.renderedOffset ?? { x: 0, y: 0, height: 0 },
    offsetB = b.renderedOffset ?? { x: 0, y: 0, height: 0 };
  if (b.kind === 'climb' && !/stair/.test(b.climbKind ?? '')) {
    const descending = (b.renderedHeight ?? 0) < (a.renderedHeight ?? 0),
      lower = descending ? b : a,
      upper = descending ? a : b;
    const upFraction = descending ? 1 - fraction : fraction,
      geometry = ladderGeometry(
        [lower.x * TILE_METRES, lower.renderedHeight ?? 0, lower.y * TILE_METRES],
        [upper.x * TILE_METRES, upper.renderedHeight ?? 0, upper.y * TILE_METRES],
        TILE_METRES,
      ),
      plan = sampleLadderClimb(geometry, upFraction);
    const [forwardX, , forwardZ] = geometry.forward;
    if (forwardX === undefined || forwardZ === undefined) {
      throw new RangeError('Ladder geometry requires a three-dimensional forward vector');
    }
    return {
      kind: b.kind,
      ...(b.linkId === undefined ? {} : { linkId: b.linkId }),
      ...(b.climbKind === undefined ? {} : { climbKind: b.climbKind }),
      climbGeometry: {
        height: geometry.height,
        span: geometry.span,
        baseSpan: geometry.baseSpan,
        edgeSpan: geometry.edgeSpan,
        ladderSpan: geometry.ladderSpan,
        steps: geometry.steps,
        ...(b.climbKind === undefined ? {} : { kind: b.climbKind }),
      },
      travelX: b.x - a.x,
      travelY: b.y - a.y,
      segmentFraction: fraction,
      climbDirection: descending ? -1 : 1,
      x: lower.x + (forwardX * plan.root.forward) / TILE_METRES,
      y: lower.y + (forwardZ * plan.root.forward) / TILE_METRES,
      tacticalLevel: tacticalLevel(upFraction >= 0.76 ? upper : lower),
      renderedHeight: (lower.renderedHeight ?? 0) + plan.root.height,
      renderedOffset: {
        x: offsetA.x + (offsetB.x - offsetA.x) * fraction,
        y: offsetA.y + (offsetB.y - offsetA.y) * fraction,
        height: offsetA.height + (offsetB.height - offsetA.height) * fraction,
      },
    };
  }
  return {
    ...(b.kind === undefined ? {} : { kind: b.kind }),
    ...(b.linkId === undefined ? {} : { linkId: b.linkId }),
    travelX: b.x - a.x,
    travelY: b.y - a.y,
    segmentFraction: fraction,
    climbDirection: Math.sign((b.renderedHeight ?? 0) - (a.renderedHeight ?? 0)),
    x: a.x + (b.x - a.x) * fraction,
    y: a.y + (b.y - a.y) * fraction,
    tacticalLevel: tacticalLevel(b),
    renderedHeight:
      (a.renderedHeight ?? 0) + ((b.renderedHeight ?? 0) - (a.renderedHeight ?? 0)) * fraction,
    renderedOffset: {
      x: offsetA.x + (offsetB.x - offsetA.x) * fraction,
      y: offsetA.y + (offsetB.y - offsetA.y) * fraction,
      height: offsetA.height + (offsetB.height - offsetA.height) * fraction,
    },
  };
}
export function presentationMovementEndpoint(unit: BattleBody): Point {
  const recorded = unit.lastMovePath?.at(-1);
  return recorded && sameCell(recorded, unit) ? { ...unit, ...recorded } : unit;
}
export function motionTransitions(
  before: BattleSnapshot,
  battle: BattleSnapshot,
  previousVisible?: ReadonlySet<string>,
  visible?: ReadonlySet<string>,
) {
  const oldActors = new Map(
    actors(before)
      .filter(({ unit, key }) => admitted(previousVisible, key, unit.id))
      .map(({ unit, key }) => [key, unit]),
  );
  return actors(battle)
    .filter(({ unit, key }) => !unit.departure && !unit.fled && admitted(visible, key, unit.id))
    .map(({ unit, key, kind }) => ({
      unit,
      key,
      kind,
      old: oldActors.get(key),
    }));
}
export function useUnitMotion(
  battle: BattleSnapshot,
  override?: OverrideHolder,
  visibleIds?: ReadonlySet<string>,
  continuingIds?: ReadonlySet<string>,
) {
  // Retain presentation-state callers while the live scene supplies explicit sets.
  const presentedVisible = useMemo(
    () =>
      battle.presentationVisibleIds ? new Set<string>(battle.presentationVisibleIds) : undefined,
    [battle.presentationVisibleIds],
  );
  const presentedContinuing = useMemo(
    () =>
      battle.presentationMovingUnitId
        ? new Set<string>([battle.presentationMovingUnitId])
        : undefined,
    [battle.presentationMovingUnitId],
  );
  visibleIds ??= presentedVisible;
  continuingIds ??= presentedContinuing;
  const previous = useRef(battle),
    tracks = useRef(new Map<string, Track>()),
    moveCounts = useRef(new Map<string, number>()),
    positions = useRef<Record<string, Motion>>({});
  const previousVisible = useRef(visibleIds);
  const [snapshot, setSnapshot] = useState<Record<string, Motion>>({});
  useEffect(() => {
    const before = previous.current,
      command = takeMovementFacingOverride(override, battle),
      started: Track[] = [];
    const beforeVisible =
      previousVisible.current ??
      (visibleIds
        ? new Set(
            [...before.units, ...(before.npcs ?? [])]
              .filter((actor) => actor.side === 'player' || teamCanSee(before, 'player', actor))
              .map((actor) => actor.id),
          )
        : undefined);
    const transitions = motionTransitions(before, battle, beforeVisible, visibleIds);
    const ids = new Set(transitions.map(({ key }) => key));
    for (const id of Object.keys(positions.current)) {
      if (!ids.has(id)) {
        delete positions.current[id];
        tracks.current.delete(id);
      }
    }
    for (const { unit, old, key } of transitions) {
      if (unit.hp <= 0 || unit.unconscious) {
        tracks.current.delete(key);
        positions.current[key] = {
          ...surfaceMotionPoint(battle, {
            x: unit.x,
            y: unit.y,
            tacticalLevel: tacticalLevel(unit),
          }),
          direction: positions.current[key]?.direction ?? (unit.side === 'enemy' ? 7 : 3),
          frame: 0,
          moving: false,
          settled: true,
        };
        continue;
      }
      if (old && !sameCell(old, unit)) {
        const preservedDirection =
          command && command.unitId === unit.id ? command.direction : undefined;
        const points = (
            battle.presentationStepMs
              ? [old, presentationMovementEndpoint(unit)]
              : movementRoute(
                  before,
                  old,
                  unit,
                  battle.log
                    ?.slice(before.log.length)
                    .some((text: string) => text.startsWith(`${unit.name} ejecuta una carga`)),
                  preservedDirection !== undefined,
                )
          ).map((point) => ({
            ...surfaceMotionPoint(before, point, battle),
            ...(point.kind === 'climb'
              ? {
                  climbKind: (before.climbLinks ?? battle.climbLinks ?? []).find(
                    (link) => link.id === point.linkId,
                  )?.kind,
                }
              : {}),
          })),
          track = {
            points,
            start: 0,
            animationOffset: 0,
            distanceOffset: 0,
            travelOffsetX: 0,
            travelOffsetY: 0,
            steps: points
              .slice(1)
              .map((point, index) =>
                movementStepDuration(
                  unit,
                  routePoint(points, index),
                  point,
                  battle.presentationStepMs,
                  preservedDirection !== undefined,
                ),
              ),
            duration: 0,
            direction: preservedDirection ?? positions.current[key]?.direction ?? 3,
            preservedDirection,
            rampIn: (moveCounts.current.get(key) ?? 0) === 0,
            final: true,
          };
        moveCounts.current.set(key, (moveCounts.current.get(key) ?? 0) + 1);
        const predecessor = tracks.current.get(key);
        if (predecessor) {
          predecessor.final = false;
        }
        track.duration = track.steps.reduce((sum, step) => sum + step, 0);
        tracks.current.set(key, track);
        started.push(track);
      } else if (
        !tracks.current.has(key) &&
        !(
          (continuingIds?.has(key) || continuingIds?.has(unit.id)) &&
          positions.current[key]?.moving
        )
      ) {
        positions.current[key] = {
          ...surfaceMotionPoint(battle, {
            x: unit.x,
            y: unit.y,
            tacticalLevel: tacticalLevel(unit),
          }),
          direction: positions.current[key]?.direction ?? (unit.side === 'player' ? 3 : 7),
          frame: 0,
          moving: false,
          settled: true,
        };
      }
    }
    // Route preparation must not consume animation frames. Carry only time
    // spent moving so a wait between cells cannot jump over walking poses.
    const now = performance.now();
    for (const [id, track] of tracks.current) {
      if (started.includes(track)) {
        track.start = now;
        const continuing =
          continuingIds?.has(id) || continuingIds?.has(id.slice(id.indexOf(':') + 1));
        track.animationOffset = continuing ? (positions.current[id]?.elapsedMs ?? 0) : 0;
        track.distanceOffset = continuing ? (positions.current[id]?.elapsedDistance ?? 0) : 0;
        track.travelOffsetX = continuing ? (positions.current[id]?.elapsedTravelX ?? 0) : 0;
        track.travelOffsetY = continuing ? (positions.current[id]?.elapsedTravelY ?? 0) : 0;
      }
    }
    previous.current = battle;
    previousVisible.current = visibleIds;
    let request = 0,
      nextPublication = now,
      lastPublication = -Infinity,
      nextFinish = Infinity;
    const tick = (time: number) => {
      // High-refresh displays still use the real rAF clock, but target
      // 60 position snapshots per second. Keep the deadline on its phase and
      // allow small timestamp jitter without waiting a third 120 Hz frame.
      const due =
        time + MOTION_FRAME_TOLERANCE_MS >= nextPublication &&
        time - lastPublication + MOTION_FRAME_TOLERANCE_MS >= MOTION_FRAME_MS;
      if (!due && time < nextFinish) {
        request = requestAnimationFrame(tick);
        return;
      }
      if (time + MOTION_FRAME_TOLERANCE_MS >= nextPublication) {
        nextPublication +=
          Math.max(
            1,
            Math.floor((time - nextPublication + MOTION_FRAME_TOLERANCE_MS) / MOTION_FRAME_MS) + 1,
          ) * MOTION_FRAME_MS;
      }
      lastPublication = time;
      nextFinish = Infinity;
      for (const [id, track] of tracks.current) {
        const elapsed = Math.max(0, time - track.start),
          last = track.points.length - 1,
          animationElapsed = track.animationOffset + Math.min(elapsed, track.duration),
          // One global warp keeps waypoint boundaries smooth: the ramp exists
          // only at the start and end of the continuous move.
          // The end ramp belongs to the track that ends the move; middle
          // tracks cruise.
          easedElapsed = easedTravel(elapsed, track.duration, track.rampIn, track.final);
        let index = 0,
          segmentStart = 0;
        while (
          index < last &&
          easedElapsed + 0.000001 >= segmentStart + stepDuration(track.steps, index)
        ) {
          segmentStart += stepDuration(track.steps, index);
          index++;
        }
        const segment = Math.min(index, last - 1),
          fraction =
            index >= last
              ? 1
              : Math.min(
                  1,
                  Math.max(0, (easedElapsed - segmentStart) / stepDuration(track.steps, segment)),
                );
        let travelled = 0;
        for (let i = 0; i < segment; i++) {
          travelled += Math.hypot(
            routePoint(track.points, i + 1).x - routePoint(track.points, i).x,
            routePoint(track.points, i + 1).y - routePoint(track.points, i).y,
          );
        }
        const from = routePoint(track.points, segment),
          to = routePoint(track.points, segment + 1);
        travelled += Math.hypot(to.x - from.x, to.y - from.y) * fraction;
        const distanceFields = {
          elapsedDistance: track.distanceOffset + travelled,
          elapsedTravelX:
            track.travelOffsetX +
            from.x +
            (to.x - from.x) * fraction -
            routePoint(track.points, 0).x,
          elapsedTravelY:
            track.travelOffsetY +
            from.y +
            (to.y - from.y) * fraction -
            routePoint(track.points, 0).y,
          travelX: to.x - from.x,
          travelY: to.y - from.y,
        };
        if (index >= last) {
          const continuing = Boolean(
            continuingIds?.has(id) || continuingIds?.has(id.slice(id.indexOf(':') + 1)),
          );
          positions.current[id] = {
            ...routePoint(track.points, last),
            segmentFraction: 1,
            climbDirection: Math.sign((to.renderedHeight ?? 0) - (from.renderedHeight ?? 0)),
            direction: track.direction,
            frame: continuing ? Math.floor(animationElapsed / 100) % 8 : 0,
            moving: continuing,
            settled: true,
            ...distanceFields,
            ...(continuing ? { elapsedMs: animationElapsed } : {}),
          };
          tracks.current.delete(id);
          if (!continuing) {
            // The move is over: the next one starts with its own start ramp.
            moveCounts.current.delete(id);
          }
          continue;
        }
        nextFinish = Math.min(nextFinish, track.start + track.duration);
        const a = routePoint(track.points, index),
          b = routePoint(track.points, index + 1);
        if (a.x !== b.x || a.y !== b.y || b.kind === 'climb') {
          track.direction = motionDirection(a, b, track.preservedDirection);
        }
        positions.current[id] = {
          ...sampleMovementSegment(a, b, fraction),
          ...distanceFields,
          direction: track.direction,
          frame: Math.floor(animationElapsed / 100) % 8,
          elapsedMs: animationElapsed,
          speed: (Math.hypot(b.x - a.x, b.y - a.y) * 1000) / stepDuration(track.steps, index),
          moving: true,
          settled: false,
        };
      }
      setSnapshot({ ...positions.current });
      if (tracks.current.size) {
        request = requestAnimationFrame(tick);
      }
    };
    tick(now);
    return () => cancelAnimationFrame(request);
  }, [battle, visibleIds, continuingIds, override]);
  const aliases = useMemo(() => {
    const result: Record<string, Motion> = {};
    for (const { unit, key } of actors(battle)) {
      const position = snapshot[key];
      if (position && !Object.hasOwn(result, unit.id)) {
        result[unit.id] = position;
      }
    }
    return result;
  }, [battle, snapshot]);
  return {
    positions: aliases,
    actorPositions: snapshot,
    ...motionActivity(battle, snapshot),
  };
}
