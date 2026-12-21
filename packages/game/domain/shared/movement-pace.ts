// One pace for every distance-based movement cost: a tactical step, a climb, a
// sector boundary crossing and a strategic travel leg. Each caller keeps its own
// unit and rounding, so this module only owns the former-cost share.
export const MovementPace = Object.freeze({
  SpeedMultiplier: 1.5,
  FormerShareNumerator: 2,
  FormerShareDenominator: 3,
} as const);

/** The share of a former cost that the faster pace still pays, without rounding. */
export const atMovementPace = (formerCost: number): number =>
  (formerCost * MovementPace.FormerShareNumerator) / MovementPace.FormerShareDenominator;

/** Whole action-point units at the faster pace; AP are stored in quarter points. */
export const fasterActionCost = (formerCost: number): number =>
  Math.max(1, Math.round(atMovementPace(formerCost)));

/** Whole game seconds at the faster pace, never shorter than one second. */
export const fasterSeconds = (formerSeconds: number): number =>
  Math.max(1, Math.ceil(atMovementPace(formerSeconds)));
