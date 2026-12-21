import { advanceSectorWorldEvents } from './military-remains.js';
import { residentPositionPoints } from './infrastructure/world/campaign-resident-positions.js';
import { MeleeExchange, MeleeRules } from './domain/combat/melee-exchange.ts';
import { CombatOutcomePolicy } from './domain/combat/combat-outcome-policy.ts';
import {
  SectorPerception,
  observerNightSightBonus as nightSightBonus,
} from './infrastructure/perception/sector-perception.js';
import { GetVisibleCharactersUseCase } from './application/perception/get-visible-characters/get-visible-characters.use-case.ts';
import { SectorGetVisibleCharactersRepository } from './infrastructure/perception/get-visible-characters.repository.js';
import { ReactionPolicy } from './domain/combat/reaction-policy.ts';
import { ReactionWindow, ReactionReturn } from './domain/combat/reaction-window.ts';
import { CombatInjury } from './domain/combat/combat-injury.ts';
import { Firearm, FirearmDischarge, IgnitionPolicy } from './domain/combat/firearm.ts';
import { FirearmAccuracy } from './domain/combat/firearm-accuracy.ts';
import { advanceMilitaryWoundClock } from './military-health.js';
import { SectorTimeBudget } from './domain/sector-sessions/sector-time-budget.ts';
import { fasterActionCost, fasterSeconds } from './domain/shared/movement-pace.ts';
import { SectorOperationKind } from './domain/sector-sessions/sector-operation.ts';
import { CombatPhase, CombatOutcome } from './domain/combat/combat-session.ts';
import {
  readSectorSession,
  writeSectorSession,
  changeCombat,
  setCombatPhase,
  participantOf,
  writeParticipant,
  spendParticipantActionPoints,
  loseParticipantActionPoints,
  readCombatTurn,
  writeCombatTurn,
  readReactionWindow,
  reactionWindowSnapshot,
  readReactionStack,
  writeReactionStack,
} from './infrastructure/sector-sessions/sector-session-mapper.js';
import {
  coordinateSectorOperation,
  checkpointSectorOperation,
  checkpointCompletedSectorOrder,
  remainingSectorRestSeconds,
} from './infrastructure/sector-sessions/sector-operation-coordinator.js';
import { recordPublicCombatMessage } from './combat-journal.js';
import {
  migrateWallGeometry,
  wallEdgeId,
  wallEdgeCenter,
  wallEdgeCells,
  wallMovementBlocked,
} from './wall-geometry.js';
import { formatAP } from './action-points.js';
import { hasProjectileEnergy } from './projectile-energy.js';
import { worldCell } from './world-cells.ts';
import { canonicalContent } from './content-identity.js';
import { fieldCapable } from './actor-condition.js';
import { medicalPatientPresent, medicalPatientAvailable } from './medical-patient.js';
import {
  issueGriefParticipants,
  captureCompanionGrief,
  applyCompanionGrief,
} from './companion-grief.js';
import {
  issueConductObservers,
  captureServiceObjection,
  applyServiceObjection,
} from './service-objections.js';
import { AMMUNITION_FAMILIES } from './ammunition-families.js';
import { AMMO_TYPES, ammoTypeFor, ammunitionChoiceReason } from './ammo-types.js';
import { migrateBattleAmmunition, initializeGroundAmmunition } from './physical-ammunition.js';
import { weaponSpecification, contentWeaponOf } from './weapon-definition.ts';
import { hasCharacterAbility } from './character-abilities.js';
import { speechFor } from './characters.js';
import { initializeCivilianHealth } from './civilian-health.js';
import { civilianSupplyLoot } from './civilian-supplies.js';
import { supplyRoom, POCKET_FULL } from './personal-pockets.ts';
import { militiaPatrolRules } from './militia-patrol-rules.js';
import { militiaPatrolOrder } from './militia-patrol.js';
import { holdsArtilleryPost } from './tactical-ai-artillery.js';
import { ARTILLERY, artilleryProfile } from './artillery-definitions.ts';
import { artilleryCellOccupied, initializeArtilleryOccupancy } from './artillery-occupancy.js';
import { WEAPONS } from './firearm-definitions.js';
import { BLADES } from './blade-definitions.js';
import { removeIgnitionSupplies } from './ignition-kit.js';
import {
  recordBattleFrame,
  captureBattlePresentation,
  withBattleShotHand,
} from './battle-presentation.js';
import { RouteQueue } from './route-queue.js';
import { crossPrisonerEscorts, prisonerCanExit } from './prisoner-escape.js';
import {
  PRISONER_RELEASE_AP,
  PRISONER_ESCORT_AP,
  recordPrisonerRelease,
  recordPrisonerEscort,
} from './prisoner-release.js';
import { availableAmmunition, weaponAmmoType } from './ammunition-types.js';
import {
  initializeUnitAmmunition,
  syncUnitAmmunition,
  consumeWeaponAmmunition,
} from './tactical-ammunition.js';
import { sectorDeploymentAction } from './sector-deployment.js';
import {
  pairedPistol,
  secondHeldPistol,
  pistolPairPenalty,
  secondaryPistolView,
} from './paired-fire.js';
import { firearmServiceable, BROKEN_FIREARM_REASON } from './firearm-serviceability.js';
import { pocketOrderFromSlots } from './inventory-pockets.ts';
import {
  planEquipmentUnload,
  planEquipmentAttachment,
  planEquipmentPickup,
  planEquipmentCursorPlacement,
  planEquipmentCursorReturn,
} from './equipment-cursor.js';
import { regionalWeatherAt, regionalWeatherSource } from './regional-weather.js';
import {
  heldThrowingKnife,
  knifeThrowCosts,
  knifeThrowRange,
  knifeThrowChance,
  knifeThrowDamage,
} from './thrown-knife.js';
import { knifeFlight } from './knife-flight.js';
import {
  heldGrenade,
  grenadeThrowCosts,
  grenadeThrowRange,
  grenadeThrowChance,
  grenadeScatterRadius,
  GRENADE_THROW,
} from './grenade-throw.js';
import { grenadeFlight, grenadeBlastExposure } from './grenade-flight.js';
import { itemFlight } from './item-flight.js';
import {
  elevationSightClear,
  absoluteBodyHeight,
  geometryCells,
  rayHeightIntersection,
  obstacleVolumesAt,
  volumeRayCell,
} from './sight-geometry.js';
import {
  tacticalLevel,
  spaceKey,
  sameSurface,
  sameCell,
  surfaceAt,
  surfaceHeight,
  accessStepsFrom,
} from './tactical-space.js';
import { questGiftPlan, questGiftDecision } from './quests.js';
import {
  commitQuestBeneficiary,
  questBeneficiaryDeliveryPreview,
  initializeQuestBeneficiaries,
} from './quest-beneficiaries.js';
import {
  BODY_SLOTS,
  wornBodyItems,
  OUTFIT_CHANGE_AP,
  normalizeOutfit,
  wornOutfit,
  hasPoncho,
  regionalGarmentWear,
} from './outfits.ts';
import { FIELD_DRESSINGS_AP, planFieldDressings } from './field-dressings.js';
import { handsRequired, selectMainHand, handLayout } from './hand-layout.ts';
import {
  firearmPreparation,
  lowerWeapon,
  lowersWeapon,
  turnLowersWeapon,
} from './weapon-readiness.js';
import { planReload, reloadRoundCost } from './weapon-reload.js';
import { planReprime, reprimeCost } from './weapon-reprime.js';
import { repairMaterialPoints, isRepairKit, validateRepairKit } from './repair-materials.js';
import { spendRepairMaterials } from './equipment-repair.js';
import { discoverInventory } from './inventory-discovery.js';
import { isInteriorVisible } from './tactical-visibility.ts';
import { automaticOrder } from './autonomous-orders.js';
import { shotRangeModifiers } from './shot-range.js';
import { limitEnergy, maximumEnergy, recoverEnergy, recoverFatigue } from './fatigue.js';
import { recordMilitiaHit } from './militia-experience.js';
import {
  projectilePath,
  projectileFlight,
  pointProjectileFlight,
  physicalBodies,
  concealmentAt,
} from './projectile-cover.js';
import { isShotLoad, shotLoadFlight, shotLoadForecast, shotLoadChance } from './shot-load.js';
import { applyCivilianHarm, civilianWoundedByPlayer } from './civilian-harm.js';
import { boundaryMatches, boundaryPassable } from './tactical-exits.js';
import { HELD_SUPPLIES, heldSupply, clearEmptySupply } from './held-supplies.js';
import {
  heldTool,
  breachableWall,
  environmentActionProfile,
  resolveEnvironmentInteraction,
  extractContainerItem,
} from './environment-interactions.ts';
import { revealFiniteArsenal } from './finite-artillery-arsenals.js';
import {
  SUPPLY_ITEMS,
  handMetadata,
  droppedWeaponStack,
  carriedObject,
  inventoryUsage,
  itemDescriptor,
  itemQuantity,
  extractItemQuantity,
  extractEquipmentSelection,
  applyItemQuantity,
  incomingItemRoom,
  transferItemQuantity,
  transferStoredItemQuantity,
  planFitBayonet,
  planRemoveBayonet,
  planPocketMove,
  planEquipOutfit,
  planStowOutfit,
  planHoldOffhand,
  equipmentEndpoint,
  equipmentFingerprint,
  planOutfitPlacement,
  pocketMergeCount,
} from './tactical-inventory.js';
import {
  FITTING_RULES_VERSION,
  FIT_BAYONET_AP,
  REMOVE_BAYONET_AP,
  LOOSE_BAYONET,
  fixedBayonetFor,
  fixedBayonetProfile,
  fittingWeight,
  weaponItemWeight,
  normalizeUnitFittings,
} from './weapon-fittings.js';
import {
  FISTS,
  BUTTSTOCK,
  unarmedChance,
  unarmedImpact,
  weaponStealChance,
  STEAL_MIN_AP,
} from './unarmed-combat.js';
import {
  directionTo,
  facingAllowsSight,
  turnAPCost,
  stealthAPMultiplier,
  noiseRadius,
  approximateHeardPosition,
} from './tactical-awareness.js';
import {
  HIT_LOCATIONS,
  shotLocationsFor,
  shotLocationPenalty,
  shotLocationEffects,
  getHitLocationProfile,
} from './targeted-combat.js';
import {
  hearNpcNoise,
  runCivilianPhase,
  advanceCivilianTime,
  advanceResidentWoundClock,
} from './npc-ai.js';
import { chooseEnemyAction, choosePatrolAction } from './tactical-ai.js';
import {
  AP_CARRY_LIMIT,
  CRITICAL_HEALTH,
  STANCES,
  isUnconscious,
  effectiveWounds,
  maxActionPoints,
  actionPointBudget,
  stanceCost,
  movementStance,
  refreshCondition,
} from './tactical-condition.js';
import { propBlocksAt, propCells } from './props.js';
import { applyStructureBlast, destroyStructure } from './structure-blast.js';
import {
  advanceBattleClock as advanceUncheckedBattleClock,
  COMBAT_ROUND_SECONDS,
  REST_SECONDS,
} from './time.js';
import { fieldPractice as practice } from './skill-training.js';
import { COMBAT_BALANCE, penetratingFirearmDamage } from './combat-balance.js';
import { practiceFirearmNearMiss } from './firearm-near-miss-practice.js';
import {
  captureFirearmNearMissFeedback,
  recordFirearmNearMissFeedback,
} from './firearm-near-miss-feedback.js';
import { firstAidPlan } from './first-aid.js';
import { careComposureRelief } from './care-composure.js';
import { applyEnclosedRoomFear } from './enclosed-room-fear.js';
import { applyNervousIsolation } from './nervous-isolation.js';

const combatOutcomePolicy = new CombatOutcomePolicy();
const reactionPolicy = new ReactionPolicy();
const ignitionPolicy = new IgnitionPolicy();
const accuracyPolicy = new FirearmAccuracy({
  woundPenalty: COMBAT_BALANCE.woundAccuracyPenaltyPerPoint,
  shockPenalty: COMBAT_BALANCE.shockAccuracyPenaltyPerPoint,
});
const LegacyFirearmFamily = Object.freeze({
  Charleville: 1801,
  Carbine: 1803,
  SaddlePistol: 1805,
  DuelingPistol: 1806,
  DoubleBarrelPistol: 1808,
});
function dischargeFirearm(state, record, risk) {
  const firearm = new Firearm({
    loaded: record.loaded,
    condition: record.condition ?? 100,
    jammed: record.jammed ?? false,
  });
  const outcome = firearm.tryDischarge(risk, random(state));
  Object.assign(record, firearm.snapshot());
  return outcome;
}

function advanceBattleClock(state, seconds, options) {
  SectorTimeBudget.restore(state).assertCanAdvance(seconds);
  advanceUncheckedBattleClock(state, seconds, options);
  if (state.mode === 'combat') {
    advanceAmbientTime(state, seconds);
  }
  return state;
}

function advanceSectorIdleTime(state, seconds) {
  advanceBattleClock(state, seconds);

  advanceAmbientTime(state, seconds);
  checkEnd(state);
  cleanActionTime(state);
}

export { fieldCapable };
export { completedTacticalVictory } from './battle-outcome.js';
export { ARTILLERY, WEAPONS, BLADES };
export { AP_CARRY_LIMIT, CRITICAL_HEALTH, maxActionPoints, actionPointBudget, stanceCost };
// Deterministic, serializable tactical simulation. The browser uses this module directly.
// Loose blades use the 1.13 usable threshold and condition impact scale. The
// period game keeps deterministic one-point contact wear above that threshold;
// fixed bayonets and thrown knives retain their separate existing rules.
const LOOSE_BLADE_USABLE = 10;
function looseBladeSlot(unit) {
  if (unit.activeSlot === 'blade') {
    return BLADES[unit.blade] ? 'blade' : null;
  }
  return !unit.weaponDropped && (unit.activeSlot ?? 'primary') === 'primary' && BLADES[unit.weapon]
    ? 'primary'
    : null;
}
function looseBladeProfile(unit, profile) {
  const slot = looseBladeSlot(unit);
  if (!slot) {
    return profile;
  }
  const condition = unit[slot === 'blade' ? 'bladeCondition' : 'condition'] ?? 100;
  const scale = condition >= 85 ? 100 : Math.floor((condition * 100) / 85);
  return {
    ...profile,
    damage: Math.max(1, (profile.damage * scale) / 100),
    ...(condition < LOOSE_BLADE_USABLE ? { usable: false } : {}),
  };
}
/** @returns {import('./public/tactical-query-types.ts').HeldBladeProfile} */
export function bladeFor(unit) {
  if (['unarmed', 'medical', 'tool', 'supply', 'item'].includes(unit.activeSlot)) {
    return FISTS;
  }
  if (unit.activeSlot === 'blade') {
    return looseBladeProfile(
      unit,
      contentWeaponOf(unit, 'blade')
        ? weaponSpecification(unit, 'blade')
        : unit.blade === 1811
          ? LOOSE_BAYONET
          : BLADES[unit.blade] || FISTS,
    );
  }
  if (unit.weaponDropped) {
    return FISTS;
  }
  const fixed = fixedBayonetProfile(unit);
  if (fixed) {
    return fixed;
  }
  if (BLADES[unit.weapon]) {
    return looseBladeProfile(
      unit,
      contentWeaponOf(unit)
        ? weaponSpecification(unit)
        : unit.weapon === 1811
          ? LOOSE_BAYONET
          : BLADES[unit.weapon],
    );
  }
  return hasFirearm(unit)
    ? {
        ...BUTTSTOCK,
        ap: contentWeaponOf(unit)?.stockAP ?? BUTTSTOCK.ap,
        damage: contentWeaponOf(unit)?.stockDamage ?? BUTTSTOCK.damage,
        reach: contentWeaponOf(unit)?.stockReach ?? BUTTSTOCK.reach,
      }
    : FISTS;
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const positionOf = (p) => ({
  x: p.x,
  y: p.y,
  ...(p.tacticalLevel === undefined ? {} : { tacticalLevel: p.tacticalLevel }),
});
const edgePoint = (p, s) => {
  if (!p?.axis || p.side || p.hp !== undefined || p.wallPoint) {
    return p;
  }
  const edge = s?.wallEdges?.find((edge) => wallEdgeId(edge) === (p.wallEdgeId ?? p.id)) ?? p;
  return { ...p, ...wallEdgeCenter(edge), wallEdgeId: wallEdgeId(edge), wallPoint: true };
};
const contactDistance = (a, b) => (sameSurface(a, b) ? dist(edgePoint(a), edgePoint(b)) : Infinity);
const spaceDistance = (s, a, b) =>
  Math.hypot(a.x - b.x, a.y - b.y, (surfaceHeight(s, a) ?? 0) - (surfaceHeight(s, b) ?? 0));
const onField = (u) => (u.hp ?? 100) > 0 && !u.departure && !u.fled;
const targetable = (u) => onField(u) && !u.surrendered;
const present = (u) => targetable(u) && !u.routed;
const alive = (u) => present(u) && !isUnconscious(u);
const clone = (s) => {
  const copy = removeIgnitionSupplies(structuredClone(s));
  copy.fittingRulesVersion ??= FITTING_RULES_VERSION;
  migrateBattleAmmunition(copy);
  copy.conditionVersion = 1;
  for (const u of copy.units) {
    if (u.side === 'enemy' && u.patrol !== false) {
      u.patrolOrigin ??= positionOf(u);
    }
    normalizeUnitFittings(u);
    u.activeSlot ??= 'primary';
    u.facing ??= u.side === 'enemy' ? 6 : 2;
    u.stealthMode ??= false;
    u.reactionSpent ??= 0;
    u.reactionTurn ??= 0;
    u.interceptTurn ??= 0;
    u.fatigue ??= 0;
    u.rations ??= 2;
    u.parryTurn ??= 0;
    u.counterTurn ??= 0;
    u.braceTurn ??= 0;
    u.knockedDown ??= false;
    u.braced ??= false;
    u.energy ??= 100;
    if (s.conditionVersion !== 1) {
      refreshCondition(u);
    }
    u.movementMode ??= 'walk';
    u.inventory ??= {};
    u.boleadoras ??= 1;
    u.torches ??= 2;
    u.strengthTraining ??= 0;
    u.bandaged ??= u.bleeding ? 0 : Math.max(0, u.maxHp - u.hp);
    u.shock ??= 0;
    u.experienceLevel ??= 4;
    u.carriedAP ??= 0;
  }
  copy.artillery ??= [];
  copy.mode ??= 'combat';
  copy.groundItems ??= [];
  copy.lights ??= [];
  copy.buildings ??= [];
  copy.revealedRooms ??= [];
  copy.sectorCleared ??= false;
  copy.enemyTurns ??= copy.mode === 'combat' ? Math.max(0, copy.turn - 1) : 0;
  copy.droppedWeapons ??= [];
  return copy;
};
function random(s) {
  s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0;
  return s.seed / 4294967296;
}
function say(s, text) {
  s.log.push(text);
  s.log = s.log.slice(-80);
}
function sayPublic(s, text) {
  say(s, text);
  recordPublicCombatMessage(s, text);
}
// Record names only while the squad can observe the event. Later contact must
// not reveal earlier hidden actions through the saved journal.
function journalVisible(s, unit) {
  return (
    unit.side !== 'enemy' ||
    (teamCanSee(s, 'player', unit) && isInteriorVisible(s, unit, new Set(s.revealedRooms ?? [])))
  );
}
function sayObserved(s, subjects, text, enemyText = null) {
  if (!subjects.every((unit) => journalVisible(s, unit))) {
    return;
  }
  say(s, text);
  // Owned actions can report costs and supplies. Other actors require a
  // separately reviewed message, admitted before later contact can reveal it.
  const publicText = subjects.every((unit) => unit.side === 'player') ? text : enemyText;
  if (publicText && subjects.every((unit) => playerObservedBody(s, unit))) {
    recordPublicCombatMessage(s, publicText);
  }
}
export function hasFirearm(unit) {
  if (unit.weaponDropped) {
    return false;
  }
  if (unit.activeSlot && unit.activeSlot !== 'primary') {
    return false;
  }
  return typeof unit.weapon === 'object' ? unit.weapon.capacity > 0 : Boolean(WEAPONS[unit.weapon]);
}
/** @returns {import('./public/tactical-query-types.ts').HeldWeaponProfile} */
export function weaponFor(unit) {
  if (unit.activeSlot === 'item') {
    return {
      id: 'item',
      name: carriedObject(unit)?.label ?? 'Objeto',
      damage: 0,
      fireAP: 0,
      aimAP: 0,
      reloadAP: 0,
      capacity: 0,
      range: 0,
    };
  }
  if (unit.activeSlot === 'supply') {
    const supply = heldSupply(unit);
    return {
      id: supply?.key ?? 'supply',
      name: supply?.name ?? 'Pertrecho',
      damage: 0,
      fireAP: 0,
      aimAP: 0,
      reloadAP: 0,
      capacity: 0,
      range: supply?.range ?? 0,
    };
  }
  if (unit.activeSlot === 'tool') {
    const tool = heldTool(unit);
    return {
      id: tool?.toolKey ?? 'tool',
      name: tool?.label ?? 'Herramienta',
      damage: 0,
      fireAP: 0,
      aimAP: 0,
      reloadAP: 0,
      capacity: 0,
      range: 1.5,
    };
  }
  if (unit.activeSlot === 'unarmed') {
    return { ...FISTS, fireAP: 0, aimAP: 0, reloadAP: 0, capacity: 0, range: FISTS.reach };
  }
  if (unit.activeSlot === 'medical') {
    return {
      id: 'medical',
      name: 'Equipo de curación',
      damage: 0,
      fireAP: 0,
      aimAP: 0,
      reloadAP: 0,
      capacity: 0,
      range: 1.5,
    };
  }
  if (unit.activeSlot === 'blade') {
    return {
      ...bladeFor(unit),
      fireAP: 0,
      aimAP: 0,
      reloadAP: 0,
      capacity: 0,
      range: bladeFor(unit).reach,
    };
  }
  if (unit.weaponDropped) {
    return { ...FISTS, fireAP: 0, aimAP: 0, reloadAP: 0, capacity: 0, range: FISTS.reach };
  }
  return typeof unit.weapon === 'object'
    ? (weaponSpecification(unit) ?? {
        ...unit.weapon,
        loadPattern: unit.weapon.loadPattern ?? 'single',
      })
    : WEAPONS[unit.weapon]
      ? weaponSpecification(unit)
      : {
          ...bladeFor(unit),
          fireAP: 0,
          aimAP: 0,
          reloadAP: 0,
          capacity: 0,
          range: bladeFor(unit).reach,
        };
}
export function misfireChance(condition = 100, rain = 0, humidity = 0) {
  return ignitionPolicy.baseRisk(condition, rain, humidity);
}
export function hasTrait(u, id) {
  return Array.isArray(u.traits) && u.traits.includes(id);
}
function nearbyTrait(s, u, id, radius = 4) {
  return s.units.some(
    (v) => v.side === u.side && alive(v) && hasTrait(v, id) && dist(u, v) <= radius,
  );
}
/** @returns {import('./public/tactical-preview-types.ts').HeldReprimePlan} */
export function reprimePlan(unit, state) {
  return planReprime(unit, { exploring: state.mode === 'exploration', firearm: hasFirearm(unit) });
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} s @param {import('./public/compatibility-types.ts').BattleUnit} u @param {import('./public/compatibility-types.ts').TacticalPoint | null} [point] @returns {import('./public/tactical-query-types.ts').ActionCosts} */
export function actionCosts(s, u, point) {
  const w = weaponFor(u),
    cavalry = u.mounted && hasTrait(u, 'cavalry_commander');
  const meleeStrike = Math.ceil(bladeFor(u).ap * (cavalry ? 0.8 : 1)),
    meleeStance = u.stance === 'prone' ? stanceCost(u, 'standing') : 0;
  const fire = Math.max(
    1,
    Math.ceil(w.fireAP * COMBAT_BALANCE.fireAPMultiplier * (cavalry ? 0.8 : 1)) -
      (hasCharacterAbility(u, 'quick_shot') && [1803, 1805, 1806, 1808].includes(w.id) ? 2 : 0),
  );
  const turn =
    hasFirearm(u) && Number.isFinite(point?.x) && Number.isFinite(point?.y)
      ? turnAPCost(u, directionTo(u, point))
      : 0;
  const preparation = hasFirearm(u)
    ? firearmPreparation(u, w, fire, turn)
    : { raise: 0, turn: 0, setup: 0, discharge: fire, total: fire };
  const second = pairedPistol(u),
    other = second ? actionCosts(s, secondaryPistolView(u, second), point) : null;
  const setup = Math.max(preparation.setup, other?.setup ?? 0),
    discharge = Math.max(preparation.discharge, other?.discharge ?? 0);
  return {
    fire: setup + discharge,
    ready: Math.max(preparation.raise, other?.ready ?? 0),
    turn: preparation.turn,
    setup,
    discharge,
    overwatch: setup + discharge,
    aim: Math.max(
      other?.aim ?? 0,
      Math.max(0, Math.ceil(w.aimAP * (hasTrait(u, 'line_marksman') ? 0.65 : 1))),
    ),
    stance: stanceCost(u, STANCES[(STANCES.indexOf(u.stance ?? 'standing') + 1) % 3]),
    weapon: 4,
    brace: 16,
    ration: 10,
    torch: 10,
    bolas: 12,
    free: 15,
    loot: 8,
    equipLoot: 6,
    fitBayonet: FIT_BAYONET_AP,
    removeBayonet: REMOVE_BAYONET_AP,
    heal: hasCharacterAbility(u, 'rapid_first_aid') ? 18 : hasTrait(u, 'field_rescuer') ? 20 : 25,
    breach: hasCharacterAbility(u, 'breaching') ? 25 : 45,
    mount: hasTrait(u, 'cavalry_commander') ? 8 : 12,
    reprime: reprimePlan(u, s).pa || reprimeCost(u),
    repair: hasTrait(u, 'gunsmith_artillerist') ? 18 : 25,
    reload: reloadCost(u, s),
    melee: meleeStrike + meleeStance,
    meleeStrike,
    meleeStance,
  };
}
// Only private live militia queues can mint this transient permission. It is
// never placed in an order or snapshot; manual previews keep their old guard.
const autonomousRepairContexts = new WeakMap();
function autonomousRepairContext(s, u) {
  if (
    s.mode !== 'combat' ||
    s.status !== 'active' ||
    !s.roundTimeCharged ||
    u?.side !== 'player' ||
    !u.militia ||
    !alive(u) ||
    u.routed ||
    u.knockedDown ||
    u.entangled ||
    u.ap < 3 ||
    s.units.find((v) => v.id === u.id) !== u ||
    !hasFirearm(u) ||
    u.condition !== 0 ||
    !(u.loaded > 0) ||
    u.jammed
  ) {
    return null;
  }
  try {
    if (
      !Object.values(u.inventory ?? {}).some((item) => isRepairKit(item) && validateRepairKit(item))
    ) {
      return null;
    }
  } catch {
    return null;
  }
  if (s.phase === 'player') {
    const queue = s.alliedTurn,
      count = queue?.actionsTaken;
    if (
      !queue ||
      queue.unitIds[queue.unitIndex] !== u.id ||
      !Number.isInteger(count) ||
      count < 0 ||
      count >= 12
    ) {
      return null;
    }
    const context = {};
    autonomousRepairContexts.set(context, {
      state: s,
      actor: u,
      queue,
      index: queue.unitIndex,
      count,
      kind: 'allied',
    });
    return context;
  }
  if (s.phase === 'interrupt') {
    const queue = s.interrupt;
    const selected = queue?.unitIds
      .map((id) => s.units.find((v) => v.id === id))
      .find((v) => v?.militia && alive(v) && v.ap >= 3 && (queue.militiaActions?.[v.id] ?? 0) < 12);
    const count = queue?.militiaActions?.[u.id] ?? 0;
    if (selected !== u || !Number.isInteger(count) || count < 0 || count >= 12) {
      return null;
    }
    const context = {};
    autonomousRepairContexts.set(context, { state: s, actor: u, queue, count, kind: 'interrupt' });
    return context;
  }
  return null;
}
function autonomousRepairAllowed(s, u, context) {
  const entry = autonomousRepairContexts.get(context);
  if (
    !entry ||
    entry.state !== s ||
    entry.actor !== u ||
    s.units.find((v) => v.id === u.id) !== u ||
    s.mode !== 'combat' ||
    s.status !== 'active' ||
    !s.roundTimeCharged ||
    u.side !== 'player' ||
    !u.militia ||
    !alive(u) ||
    u.routed ||
    u.knockedDown ||
    u.entangled
  ) {
    return false;
  }
  let count;
  if (entry.kind === 'allied') {
    const queue = s.alliedTurn;
    if (
      s.phase !== 'player' ||
      queue !== entry.queue ||
      queue.unitIndex !== entry.index ||
      queue.unitIds[queue.unitIndex] !== u.id
    ) {
      return false;
    }
    count = queue.actionsTaken;
  } else {
    const queue = s.interrupt;
    if (s.phase !== 'interrupt' || queue !== entry.queue || !queue.unitIds.includes(u.id)) {
      return false;
    }
    count = queue.militiaActions?.[u.id] ?? 0;
    const selected = queue.unitIds
      .map((id) => s.units.find((v) => v.id === id))
      .find(
        (v) =>
          v?.militia &&
          alive(v) &&
          v.ap >= 3 &&
          (v === u && count === entry.count + 1
            ? entry.count
            : (queue.militiaActions?.[v.id] ?? 0)) < 12,
      );
    if (selected !== u) {
      return false;
    }
  }
  // The queues increment after choosing and before applying. The twelfth
  // selected action remains paid and legal; a later selection gets no token.
  if (count !== entry.count && count !== entry.count + 1) {
    return false;
  }
  if (!hasFirearm(u) || u.condition !== 0 || !(u.loaded > 0) || u.jammed) {
    return false;
  }
  try {
    return Object.values(u.inventory ?? {}).some(
      (item) => isRepairKit(item) && validateRepairKit(item),
    );
  } catch {
    return false;
  }
}
/** @returns {import('./public/tactical-preview-types.ts').MaintenancePreview} */
export function firearmMaintenancePreview(s, u, autonomousContext = null) {
  const pa = u ? actionCosts(s, u).repair : 25,
    action = u ? { type: 'repair', unitId: u.id } : null;
  let reason = inventoryOrderReason(s, u, 0),
    materialsAvailable = 0;
  if (
    !reason &&
    (u.militia || (s.alliedTurn && s.phase !== 'interrupt')) &&
    !autonomousRepairAllowed(s, u, autonomousContext)
  ) {
    reason = 'La milicia actúa por su cuenta. Da órdenes a los combatientes de tu escuadra.';
  }
  if (!reason && !hasFirearm(u)) {
    reason = 'Prepara primero el arma de fuego que quieres mantener.';
  }
  if (!reason && (!Number.isFinite(u.condition) || u.condition < 0 || u.condition > 100)) {
    reason = 'El estado del mecanismo no es válido.';
  }
  if (!reason && u.condition >= 100) {
    reason = 'El mecanismo ya está en buen estado.';
  }
  if (!reason) {
    try {
      materialsAvailable = repairMaterialPoints(u);
    } catch (error) {
      reason = error.message;
    }
  }
  if (!reason && !materialsAvailable) {
    reason = 'No quedan materiales de reparación.';
  }
  if (!reason && s.mode !== 'exploration' && u.ap < pa) {
    reason = `Mantener el mecanismo requiere ${formatAP(pa)} PA.`;
  }
  const capacity =
    u && hasTrait(u, 'gunsmith_artillerist') ? 45 : u && hasTrait(u, 'workshop_training') ? 40 : 30;
  const gain = reason ? 0 : Math.min(capacity, 100 - u.condition, materialsAvailable);
  return {
    pa,
    valid: !reason,
    reason,
    gain,
    materialCost: Math.ceil(gain),
    materialsAvailable,
    action,
  };
}
// All ordinary hostile clicks, HUD previews and attack animations share this
// choice. Gun mode is explicit; distance never silently changes fire into melee.
/** @returns {import('./public/tactical-preview-types.ts').ContextualAttack} */
export function contextualAttack(s, u, target, options = {}) {
  if (heldGrenade(u) && !['fire', 'melee'].includes(options.type)) {
    return { type: 'throwGrenade', pa: grenadeThrowCosts(u, target).total, profile: GRENADE_THROW };
  }
  const explicit = ['fire', 'melee'].includes(options.type) ? options.type : null;
  const type = explicit ?? (hasFirearm(u) ? (u.weaponMode ?? 'fire') : 'melee');
  const costs = actionCosts(s, u, target),
    aim = clamp(Math.floor(Number.isFinite(options.aim) ? options.aim : 0), 0, 4);
  return {
    type,
    pa: type === 'fire' ? costs.fire + aim * costs.aim : costs.melee,
    profile: type === 'fire' ? weaponFor(u) : bladeFor(u),
  };
}
/** @returns {import('./public/tactical-query-types.ts').ArtilleryCosts} */
export function artilleryCosts(s, u, gun) {
  const powderFactor = 1 + (50 - clamp(u.explosives ?? 50, 0, 100)) / 500,
    spec = artilleryProfile(s, gun),
    assist =
      (nearby(s, u, 'loading_support', 2) ? 0.8 : 1) *
      (hasTrait(u, 'gunsmith_artillerist') ? 0.85 : 1);
  return {
    crew: spec.crew,
    fire: Math.ceil(spec.fireAP * assist * (hasCharacterAbility(u, 'artillery_fire') ? 0.85 : 1)),
    reload: Math.ceil(
      spec.reloadAP *
        assist *
        (hasCharacterAbility(u, 'artillery_loading') ? 0.8 : 1) *
        powderFactor,
    ),
    move: spec.moveAP,
    pivot: spec.pivotAP,
  };
}
export function artilleryContact(s, u, gun) {
  return Boolean(
    u &&
    gun &&
    !['water', 'cliff'].includes(tile(s, gun.x, gun.y)?.type) &&
    sameSurface(u, gun) &&
    contactDistance(u, gun) <= 1.5 &&
    hasLineOfSight(s, u, gun) &&
    (sameCell(u, gun) || Number.isFinite(movementStepCost(s, u, u, gun))),
  );
}
// Crew work is simultaneous: the least available assigned member limits one
// loading step. Prefer stronger available helpers without spending other units' AP.
/** @returns {import('./public/tactical-query-types.ts').ArtilleryCrewPlan} */
export function artilleryCrewPlan(s, u, gun, cost, partial = false) {
  const spec = artilleryProfile(s, gun);
  const eligible = (v) =>
    !sameCell(v, gun) &&
    v.side === u?.side &&
    Boolean(v.militia) === Boolean(u?.militia) &&
    !v.fled &&
    !v.mounted &&
    !v.entangled &&
    !v.unconscious &&
    !v.asleep &&
    v.stance !== 'prone' &&
    !(
      v.side === 'enemy' &&
      s.reactionStack?.length &&
      !s.reactionStack.at(-1).unitIds.includes(v.id)
    ) &&
    !inventoryOrderReason(s, v, cost) &&
    artilleryContact(s, v, gun);
  if (!u || !spec || gun.side !== u.side) {
    return { crew: [], reason: 'Debes estar junto a una pieza de artillería propia.' };
  }
  if (sameCell(u, gun)) {
    return { crew: [], reason: 'El artillero debe estar en una casilla al lado del cañón.' };
  }
  const helpers = s.units.filter((v) => v.id !== u.id && eligible(v));
  if (partial) {
    helpers.sort((a, b) => b.ap - a.ap || String(a.id).localeCompare(String(b.id)));
  }
  const assigned = eligible(u) ? [u, ...helpers].slice(0, spec.crew) : [];
  const reason =
    assigned.length < spec.crew
      ? `La pieza necesita ${spec.crew} artilleros de pie o agachados, próximos y disponibles${s.mode === 'exploration' ? '' : ` con ${formatAP(cost)} PA cada uno`}.`
      : null;
  return { crew: assigned.map((v) => v.id), reason };
}
/** @returns {import('./public/tactical-preview-types.ts').ArtilleryReloadPreview} */
export function artilleryReloadPreview(s, u, gun) {
  const spec = artilleryProfile(s, gun),
    rate = spec && u ? artilleryCosts(s, u, gun).reload : 0;
  const crew = artilleryCrewPlan(s, u, gun, 1, true);
  const ap = crew.crew.length
    ? Math.min(...crew.crew.map((id) => s.units.find((v) => v.id === id).ap))
    : 0;
  const plan = planReload(
    {
      loaded: Number(gun?.loaded ?? false),
      ammo: gun?.ammo ?? 0,
      reloadProgress: gun?.reloadProgress,
      ap,
    },
    rate,
    1,
    s.mode === 'exploration',
  );
  const reason = gun?.loaded
    ? 'La pieza ya está cargada.'
    : gun && gun.ammo < 1
      ? 'No quedan municiones para la pieza.'
      : crew.reason || (!plan.pa ? 'Faltan puntos de acción para recargar.' : null);
  return { ...plan, crew: crew.crew, rate, reason, valid: !reason };
}

// Read-only geometry shared by actual cannon fire and autonomous aiming.
// Callers may supply a perceived roster; execution always uses the full field.
export function artilleryCanisterContains(s, gun, point, body) {
  const spec = artilleryProfile(s, gun),
    length = dist(gun, point);
  if (!length || !sameSurface(gun, body)) {
    return false;
  }
  const dx = (point.x - gun.x) / length,
    dy = (point.y - gun.y) / length,
    vx = body.x - gun.x,
    vy = body.y - gun.y,
    forward = vx * dx + vy * dy,
    across = Math.abs(vx * dy - vy * dx);
  return (
    forward > 1 &&
    forward <= spec.radius * 2 &&
    across <= Math.max(1, forward * 0.5) &&
    hasLineOfSight(s, gun, body)
  );
}
export function artilleryShotTrace(s, u, gun, point, mode = 'solid') {
  const spec = artilleryProfile(s, gun),
    events = [],
    cells = [],
    bodies = physicalBodies(s);
  if (mode === 'canister') {
    const length = dist(gun, point),
      dx = (point.x - gun.x) / length,
      dy = (point.y - gun.y) / length;
    for (const { body, kind } of bodies) {
      if (artilleryCanisterContains(s, gun, point, body)) {
        const forward = (body.x - gun.x) * dx + (body.y - gun.y) * dy;
        events.push({
          type: 'impact',
          unitId: body.id,
          ...(kind === 'npc' ? { victimKind: 'npc' } : {}),
          damage:
            spec.damage *
            Math.max(0.35, 1 - forward / (spec.radius * 3)) *
            (hasCharacterAbility(u, 'artillery_fire') ? 1.15 : 1),
        });
      }
    }
  } else {
    let energy = spec.damage,
      penetration = spec.penetration + (hasCharacterAbility(u, 'artillery_loading') ? 1 : 0);
    const crossed = new Map(),
      sourceHeight = (surfaceHeight(s, gun) ?? 0) + 0.65,
      endHeight = (surfaceHeight(s, point) ?? 0) + 0.65;
    for (const cell of geometryCells(gun, point)) {
      for (const volume of obstacleVolumesAt(s, cell)) {
        if (volume.kind !== 'edge') {
          continue;
        }
        const clipped = volumeRayCell(gun, point, cell, volume),
          hit =
            clipped &&
            rayHeightIntersection(sourceHeight, endHeight, clipped, volume.bottom, volume.top);
        if (
          hit &&
          (!crossed.has(volume.edgeId) || hit.entry < crossed.get(volume.edgeId).fraction)
        ) {
          crossed.set(volume.edgeId, { edgeId: volume.edgeId, fraction: hit.entry });
        }
      }
    }
    const barriers = [...crossed.values()].sort(
      (a, b) => a.fraction - b.fraction || a.edgeId.localeCompare(b.edgeId),
    );
    let barrierIndex = 0,
      stopped = false;
    for (const p of line(gun, point)) {
      cells.push(p);
      const ground = tile(s, p.x, p.y);
      const dx = point.x - gun.x,
        dy = point.y - gun.y,
        progress = ((p.x - gun.x) * dx + (p.y - gun.y) * dy) / (dx * dx + dy * dy);
      while (
        barrierIndex < barriers.length &&
        barriers[barrierIndex].fraction <= progress + 1e-10
      ) {
        const barrier = barriers[barrierIndex++],
          edge = (s.wallEdges ?? []).find((edge) => wallEdgeId(edge) === barrier.edgeId),
          stone = edge.material === 'stone',
          resistance = stone ? 3 : 1;
        const contact = {
          x: gun.x + dx * barrier.fraction,
          y: gun.y + dy * barrier.fraction,
          height: sourceHeight + (endHeight - sourceHeight) * barrier.fraction,
          tacticalLevel: tacticalLevel(edge),
        };
        if (penetration < resistance) {
          events.push({ type: 'stop', edgeId: barrier.edgeId, ...contact });
          stopped = true;
          break;
        }
        penetration -= resistance;
        events.push({ type: 'breach', edgeId: barrier.edgeId, ...contact, stone });
      }
      if (stopped) {
        break;
      }
      if (ground?.blocked) {
        if (ground.type === 'water' || ground.type === 'cliff') {
          break;
        }
        const stone = ground.material === 'stone' || ground.type === 'stone',
          resistance = stone ? 3 : 1;
        if (penetration < resistance) {
          events.push({ type: 'stop' });
          break;
        }
        penetration -= resistance;
        events.push({ type: 'breach', ...p, stone });
      }
      for (const { body, kind } of bodies.filter(
        ({ body }) => sameSurface(body, gun) && sameCell(body, p),
      )) {
        events.push({
          type: 'impact',
          unitId: body.id,
          ...(kind === 'npc' ? { victimKind: 'npc' } : {}),
          damage: energy,
        });
        energy *= 0.75;
        penetration--;
      }
      if (penetration < 0 || energy < 20) {
        break;
      }
    }
  }
  return { events, cells };
}

export function interruptInitiative(s, u) {
  return reactionPolicy.initiative({
    agility: u.agility ?? 75,
    wisdom: u.wisdom ?? 50,
    experience: u.experienceLevel ?? 4,
    shock: u.shock ?? 0,
    running: u.movementMode === 'run',
    tacticalCommand: Boolean(nearby(s, u, 'tactical_command', 4)),
    strategicCommand: Boolean(nearby(s, u, 'strategic_command', 6)),
  });
}
export function ignitionRisk(s, u) {
  const weapon = weaponFor(u);
  return ignitionPolicy.risk(
    u.condition ?? 100,
    s.weather.rain,
    s.weather.humidity,
    weapon.id === LegacyFirearmFamily.Charleville ? 0.9 : 1,
    hasTrait(u, 'gunsmith_artillerist') ? 0.65 : 1,
    weapon.id === LegacyFirearmFamily.DuelingPistol ? 1 : 0,
  );
}
function nearby(s, u, ability, radius = 4) {
  return s?.units?.some(
    (v) => hasCharacterAbility(v, ability) && v.side === u.side && alive(v) && dist(u, v) <= radius,
  );
}

function holdMorale(s, u) {
  if (
    nearby(s, u, 'strategic_command', 6) ||
    (u.militia && nearby(s, u, 'militia_command', 4)) ||
    (u.mounted && nearbyTrait(s, u, 'cavalry_commander', 4)) ||
    (!u.mounted && nearby(s, u, 'foot_morale', 4))
  ) {
    u.morale = Math.max(20, u.morale);
    u.routed = false;
    return true;
  }
  return false;
}
// The v1.13 look cursor turns first; a second look along the same facing
// raises the held firearm. This never fires, identifies a target, or loads it.
/** @returns {import('./public/tactical-preview-types.ts').LookPreview} */
export function lookPreview(s, u, point) {
  let reason =
    !u || !alive(u)
      ? 'El combatiente no puede actuar.'
      : u.knockedDown
        ? 'Primero debés levantarte.'
        : !Number.isInteger(point?.x) ||
            !Number.isInteger(point?.y) ||
            !surfaceAt(s, point) ||
            sameCell(point, u)
          ? 'Seleccioná otra casilla del mapa.'
          : null;
  const facing = reason ? (u?.facing ?? 2) : directionTo(u, point),
    turn = reason ? 0 : turnAPCost(u, facing);
  const prepare = !reason && !turn && hasFirearm(u) && !u.weaponReady;
  const pa = reason ? 0 : prepare ? actionCosts(s, u).ready : turn;
  if (!reason && !pa) {
    reason = hasFirearm(u)
      ? 'El arma ya está en posición de tiro.'
      : 'El combatiente ya mira en esa dirección.';
  }
  if (!reason && s.mode !== 'exploration' && u.ap < pa) {
    reason = 'PA insuficientes.';
  }
  return {
    valid: !reason,
    reason,
    pa,
    facing,
    prepare,
    actionLabel: prepare ? 'Preparar el arma' : 'Mirar',
  };
}
function singleReloadPlan(unit, state, reserved = 0) {
  const w = weaponFor(unit),
    rate = reloadRoundCost(unit, w, Boolean(state && nearby(state, unit, 'loading_support', 2)));
  if (!firearmServiceable(unit)) {
    return {
      ...planReload({ ...unit, ammo: 0 }, rate, w.capacity, state?.mode === 'exploration'),
      reason: BROKEN_FIREARM_REASON,
    };
  }
  return planReload(
    { ...unit, ammo: Math.max(0, availableAmmunition(unit, unit) - reserved) },
    rate,
    w.capacity,
    state?.mode === 'exploration',
  );
}
/** @returns {import('./public/tactical-preview-types.ts').HeldReloadPlan} */
export function reloadPlan(unit, state) {
  const first = singleReloadPlan(unit, state),
    other = secondHeldPistol(unit);
  if (!other || other.jammed || !firearmServiceable(other)) {
    return first;
  }
  const second = secondaryPistolView(unit, other),
    hands = [];
  const step = (hand, view, plan) => ({
    hand,
    weapon: view.weapon,
    name: weaponFor(view).name,
    ...plan,
  });
  if (first.available) {
    hands.push(step('primary', unit, first));
  }
  // Reserve ammunition for the first gun before considering the second.
  const reserved = weaponAmmoType(unit) === weaponAmmoType(second) ? first.available : 0;
  second.ap = Math.max(0, unit.ap - first.totalPA);
  const last = singleReloadPlan(second, state, reserved);
  // Do not spend the AP left after a completed primary load on incomplete
  // secondary work. When only the secondary needs work, it may span turns.
  const include = last.available && (!first.available || (!first.partial && !last.partial));
  if (include) {
    hands.push(step('offhand', second, last));
  }
  if (!hands.length) {
    return first;
  }
  return {
    ...hands[0],
    hands,
    offhandPending: Boolean(last.available && !include),
    pa: hands.reduce((n, h) => n + h.pa, 0),
    totalPA: hands.reduce((n, h) => n + h.totalPA, 0),
    rounds: hands.reduce((n, h) => n + h.rounds, 0),
    available: hands.reduce((n, h) => n + h.available, 0),
    partial: hands.some((h) => h.partial),
    remainingPA: hands.reduce((n, h) => n + h.remainingPA, 0),
  };
}
export function reloadCost(unit, state) {
  return reloadPlan(unit, state).totalPA;
}
function applyReloadPlan(unit, plan) {
  for (const hand of plan.hands ?? [{ hand: 'primary', ...plan }]) {
    const gun = hand.hand === 'offhand' ? unit.offHand : unit;
    if (hand.rounds) {
      consumeWeaponAmmunition(unit, gun, hand.rounds);
    }
    gun.loaded += hand.rounds;
    if (hand.progress > 0) {
      gun.reloadProgress = hand.progress;
    } else {
      delete gun.reloadProgress;
    }
  }
  syncUnitAmmunition(unit);
}
function makeUnit(raw, side, index, x, y) {
  const stats = raw.stats || {};
  const weapon = raw.weapon ?? raw.primary ?? 1800;
  const w =
    typeof weapon === 'object' ? weapon : weaponSpecification({ ...raw, weapon }) || WEAPONS[1800];
  return initializeUnitAmmunition({
    ...raw,
    id: String(raw.id ?? `${side}-${index}`),
    name: raw.name || raw.nickname || (side === 'player' ? 'Granadero' : 'Realista'),
    side,
    facing: raw.facing ?? (side === 'enemy' ? 6 : 2),
    stealthMode: Boolean(raw.stealthMode),
    x: raw.x ?? x,
    y: raw.y ?? y,
    maxHp: raw.maxHp ?? raw.health ?? stats.health ?? 100,
    hp: raw.hp ?? raw.health ?? stats.health ?? 100,
    ap: 100,
    morale:
      raw.morale ??
      Math.min(
        100,
        (raw.personality === 'optimistic' ? 90 : raw.personality === 'pessimistic' ? 70 : 80) +
          ((raw.traits || []).includes('steadfast') ? 10 : 0),
      ),
    marksmanship: raw.marksmanship ?? stats.marksmanship ?? 70,
    agility: raw.agility ?? stats.agility ?? 75,
    strength: raw.strength ?? stats.strength ?? 75,
    medical: raw.medical ?? stats.medical ?? 30,
    mechanical: raw.mechanical ?? stats.mechanical ?? 0,
    stealth: raw.stealth ?? stats.stealth ?? 0,
    weapon,
    loaded: raw.loaded ?? (WEAPONS[weapon] || typeof weapon === 'object' ? w.capacity : 0),
    ammo: raw.ammo,
    condition: raw.condition ?? 100,
    stance: raw.stance ?? movementStance(raw.movementMode ?? 'walk'),
    mounted: Boolean(raw.mounted),
    horse: Boolean(raw.horse || raw.canMount || raw.mounted),
    jammed: raw.jammed ?? false,
    bleeding: raw.bleeding ?? 0,
    bandaged:
      raw.bandaged ??
      ((raw.bleeding ?? 0) > 0
        ? 0
        : Math.max(
            0,
            (raw.maxHp ?? raw.health ?? stats.health ?? 100) -
              (raw.hp ?? raw.health ?? stats.health ?? 100),
          )),
    shock: raw.shock ?? 0,
    experienceLevel:
      raw.experienceLevel ??
      stats.experienceLevel ??
      Math.min(10, 4 + Math.floor((raw.xp ?? 0) / 100)),
    dexterity: raw.dexterity ?? stats.dexterity ?? 75,
    wisdom: raw.wisdom ?? stats.wisdom ?? 50,
    carriedAP: 0,
    routed: raw.routed ?? false,
    medkits: raw.medkits ?? 2,
    momentum: 0,
    lastDirection: null,
    weaponMode: raw.weaponMode ?? 'fire',
    activeSlot: raw.activeSlot || 'primary',
    fatigue: raw.fatigue || 0,
    rations: raw.rations ?? 2,
    energy: raw.energy ?? 100,
    unconscious: isUnconscious({
      hp: raw.hp ?? raw.health ?? stats.health ?? 100,
      energy: raw.energy ?? 100,
    }),
    movementMode: raw.movementMode || 'walk',
    inventory: { ...raw.inventory },
    boleadoras: raw.boleadoras ?? 1,
    torches: raw.torches ?? 2,
    strengthTraining: raw.strengthTraining ?? 0,
    interceptTurn: 0,
    parryTurn: 0,
    counterTurn: 0,
    braceTurn: 0,
    braced: false,
    knockedDown: Boolean(raw.knockedDown),
    overwatch: raw.overwatch ?? side === 'enemy',
    reactionTurn: 0,
    reactionSpent: 0,
  });
}
export function createSectorParticipant(raw, state) {
  const unit = makeUnit(raw, 'player', state.units.length, 0, 0);
  normalizeOutfit(unit);
  lowerWeapon(unit);
  limitEnergy(unit);
  normalizeUnitFittings(unit);
  const participant = participantOf(unit);
  participant.beginEncounter(maxActionPoints(state, unit));
  writeParticipant(unit, participant);
  refreshCondition(unit);
  return unit;
}
/** @returns {import('./public/compatibility-types.ts').BattleSnapshot} */
export function createBattle(squad = [], sector = {}) {
  const width = sector.width || 16,
    height = sector.height || 12;
  const state = {
    version: 1,
    conditionVersion: 1,
    ...(sector.worldTimeLimitSecond === undefined
      ? {}
      : { worldTimeLimitSecond: sector.worldTimeLimitSecond }),
    ...(sector.sourceMapId
      ? { sourceMapId: sector.sourceMapId, sourceMapRevision: sector.sourceMapRevision }
      : {}),
    ...(sector.errandDefinitions !== undefined
      ? { errandDefinitions: structuredClone(sector.errandDefinitions) }
      : {}),
    ...(sector.roadsideDiscoveryDefinitions !== undefined
      ? { roadsideDiscoveryDefinitions: structuredClone(sector.roadsideDiscoveryDefinitions) }
      : {}),
    ...(sector.artilleryDefinitions !== undefined
      ? { artilleryDefinitions: structuredClone(sector.artilleryDefinitions) }
      : {}),
    ...(sector.militiaPatrol !== undefined
      ? { militiaPatrol: structuredClone(sector.militiaPatrol) }
      : {}),
    ammunitionVersion: 2,
    fittingRulesVersion: FITTING_RULES_VERSION,
    exits: structuredClone(sector.exits ?? []),
    exitRulesVersion: sector.exitRulesVersion ?? 1,
    enemyExits: ['N', 'E', 'S', 'W'].map((edge) => ({
      id: `enemy:${edge}`,
      edge,
      destination: '__offmap_enemy__',
    })),
    battleId: sector.id ?? null,
    startSeconds:
      (sector.hour ?? (sector.night || sector.weather?.night ? 0 : 12)) * 3600 +
      (sector.secondOfHour ?? 0),
    elapsedSeconds: 0,
    syncedSeconds: 0,
    roundTimeCharged: false,
    quietCombatTurns: sector.exploration ? 2 : 0,
    contactThisRound: false,
    sectorId: sector.sector || sector.id || 'san-lorenzo',
    sectorName: sector.name || 'San Lorenzo',
    width,
    height,
    biome: sector.biome || 'grassland',
    altitude: sector.altitude || 0,
    night: Boolean(
      sector.night ||
      sector.weather?.night ||
      (sector.hour !== undefined && (sector.hour % 24 >= 20 || sector.hour % 24 < 6)),
    ),
    enemyCommand: sector.enemyCommand || null,
    objective: sector.objective || null,
    npcs: structuredClone(sector.npcs || []).map(initializeCivilianHealth),
    props: structuredClone(sector.props ?? []),
    buildings: structuredClone(sector.buildings || []),
    revealedRooms: [],
    decor: sector.decor || [],
    turn: 1,
    enemyTurns: 0,
    roundFirstSide: sector.firstSide === 'enemy' ? 'enemy' : 'player',
    phase: 'player',
    mode: sector.exploration ? 'exploration' : 'combat',
    sectorCleared: false,
    status: 'active',
    seed: (sector.seed ?? 18130203) >>> 0,
    weather: { rain: 0, humidity: 0, ...sector.weather },
    tiles: [],
    units: [],
    droppedWeapons: [],
    groundItems: structuredClone(sector.groundItems ?? []),
    lights: (sector.lights || []).map((l, i) => ({
      id: `light-${i}`,
      type: 'campfire',
      radius: 4,
      intensity: 1,
      ...l,
    })),
    artillery: (sector.artillery || []).map((g, i) => ({
      id: `gun-${i}`,
      type: 'bronze4',
      side: 'player',
      loaded: artilleryProfile(sector, g.type ?? 'bronze4').initialLoaded,
      ammo: artilleryProfile(sector, g.type ?? 'bronze4').initialAmmo,
      ...g,
    })),
    smoke: [],
    log: [],
    lastError: null,
  };
  if (sector.questWithdrawals !== undefined) {
    state.questWithdrawals = structuredClone(sector.questWithdrawals);
  }
  const beneficiaryMap =
    sector.questBeneficiaries !== undefined
      ? sector.questBeneficiaries
      : initializeQuestBeneficiaries(state);
  if (beneficiaryMap !== undefined) {
    state.questBeneficiaries = structuredClone(beneficiaryMap);
  }
  if (sector.upperSurfaces !== undefined) {
    state.upperSurfaces = structuredClone(sector.upperSurfaces);
  }
  if (sector.climbLinks !== undefined) {
    state.climbLinks = structuredClone(sector.climbLinks);
  }
  if (sector.regionalWeather) {
    state.regionalWeather = true;
    state.regionalWeatherDefinition = structuredClone(
      sector.regionalWeatherDefinition ?? regionalWeatherSource(state.sectorId, sector),
    );
    state.weather = regionalWeatherAt(state.sectorId, state.startSeconds / 3600, state);
  }
  if (sector.localityIds !== undefined) {
    state.localityIds = structuredClone(sector.localityIds);
  }
  if (sector.adjacentExitIds !== undefined) {
    state.adjacentExitIds = structuredClone(sector.adjacentExitIds);
  }
  if (sector.sectorCode !== undefined) {
    state.sectorCode = sector.sectorCode;
  }
  state.weather.rain =
    typeof state.weather.rain === 'boolean' ? (state.weather.rain ? 40 : 0) : state.weather.rain;
  state.weather.humidity =
    state.weather.humidity > 0 && state.weather.humidity <= 1
      ? state.weather.humidity * 10
      : state.weather.humidity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const edge =
        x === Math.floor(width * 0.56) && y > 1 && y < height - 2 && y !== Math.floor(height / 2);
      state.tiles.push({
        x,
        y,
        type: edge
          ? 'wall'
          : sector.biome === 'wetland' && x > 3 && x < width - 3 && y % 3 === 0
            ? 'mud'
            : sector.biome === 'mountain' || sector.biome === 'foothills'
              ? 'stone'
              : 'grass',
        blocked: edge,
        cover: edge
          ? 40
          : sector.biome === 'forest' && x > 3 && x < width - 3 && y % 3 === 0
            ? 20
            : 0,
      });
    }
  }
  if (Array.isArray(sector.tiles)) {
    state.tiles = sector.tiles.map((t) => ({ blocked: false, cover: 0, ...t }));
  }
  if (Array.isArray(sector.wallEdges)) {
    state.wallEdges = structuredClone(sector.wallEdges);
  }
  migrateWallGeometry(state);
  state.units = squad.map((u, i) =>
    makeUnit(u, 'player', i, 1 + Math.floor(i / (height - 2)), 1 + (i % (height - 2))),
  );
  Object.assign(state, issueGriefParticipants(state.units));
  Object.assign(
    state,
    sector.conductObserverIds === undefined
      ? issueConductObservers(state.units)
      : { conductObserverIds: structuredClone(sector.conductObserverIds) },
  );
  const enemies = Array.isArray(sector.enemies)
    ? sector.enemies
    : Array.from(
        {
          length: sector.exploration
            ? 0
            : sector.enemyCount || Math.max(3, squad.length + (sector.difficulty || 1) - 1),
        },
        (_, i) => ({
          id: `enemy-${i}`,
          name: `Realista ${i + 1}`,
          weapon: i % 3 === 0 ? 1801 : 1800,
          marksmanship: 50 + (sector.difficulty || 1) * 5,
          morale: 60 + (sector.difficulty || 1) * 5,
        }),
      );
  state.units.push(
    ...enemies.map((u, i) =>
      makeUnit(u, 'enemy', i, width - 2 - Math.floor(i / (height - 2)), 1 + (i % (height - 2))),
    ),
  );
  if (!Array.isArray(sector.artillery) && sector.cannons > 0) {
    state.artillery = Array.from({ length: Math.min(sector.cannons, 3) }, (_, i) => ({
      id: `gun-${i}`,
      type: 'bronze4',
      side: 'player',
      x: 2,
      y: 2 + i * 3,
      loaded: artilleryProfile(sector, 'bronze4').initialLoaded,
      ammo: artilleryProfile(sector, 'bronze4').initialAmmo,
    }));
  }
  initializeArtilleryOccupancy(state);
  for (const u of state.units) {
    normalizeOutfit(u);
    lowerWeapon(u);
    limitEnergy(u);
    if (u.side === 'enemy' && u.patrol !== false) {
      u.patrolOrigin ??= positionOf(u);
    }
    normalizeUnitFittings(u);
    u.weaponFittings = structuredClone(u.weaponFittings);
    const participant = participantOf(u);
    participant.beginEncounter(maxActionPoints(state, u.routed ? { ...u, routed: false } : u));
    writeParticipant(u, participant);
    refreshCondition(u);
  }
  for (const item of state.groundItems) {
    initializeGroundAmmunition(item);
  }
  migrateBattleAmmunition(state);
  writeSectorSession(state, readSectorSession(state));
  const entered = sector.deferContact ? state : initializeBattlePerception(state, sector.firstSide);
  sayPublic(
    entered,
    entered.mode === 'exploration'
      ? `Exploración de ${entered.sectorName}.`
      : `Combate en ${entered.sectorName}. Puedes conservar hasta 5 PA entre turnos.`,
  );
  return removeIgnitionSupplies(entered);
}
export function initializeBattlePerception(state, firstSide) {
  if (state.deployment) {
    return state;
  }
  checkEnd(state);
  detectContact(state);
  rememberContacts(state);
  revealRooms(state);
  // Only the new encounter may declare an ambush. Reentry and deferred sight
  // initialization do not repeat an already spent enemy opening phase.
  if (firstSide === 'enemy' && state.mode === 'combat' && state.status === 'active') {
    state.roundFirstSide = 'enemy';
    state.contactInitiative = 'enemy';
  }
  return resolveFirstContact(state);
}
function tile(s, x, y, level = 0) {
  if (level) {
    return surfaceAt(s, { x, y, tacticalLevel: level });
  }
  const at = s.tiles[y * s.width + x];
  return at?.x === x && at?.y === y ? at : s.tiles.find((t) => t.x === x && t.y === y);
}
function occupied(s, x, y, except, level = 0) {
  const point = { x, y, tacticalLevel: level };
  return (
    artilleryCellOccupied(s, point) ||
    residentPositionPoints(s).some((position) => sameCell(position, point)) ||
    propBlocksAt(s, x, y, level) ||
    (s.npcs || []).some((n) => onField(n) && n.id !== except && sameCell(n, point)) ||
    s.units.some((u) => onField(u) && u.id !== except && sameCell(u, point))
  );
}
// Planning sees own and observed guns. Execution checks every physical piece.
/** @returns {import('./public/compatibility-types.ts').BattleArtillery[]} */
export function knownArtillery(s, u) {
  return (s.artillery ?? []).filter(
    (gun) => gun.side === u?.side || (u && teamCanSee(s, u.side, gun)),
  );
}
function artilleryStepBlocked(s, from, to) {
  if (artilleryCellOccupied(s, to)) {
    return true;
  }
  if (!sameSurface(from, to) || from.x === to.x || from.y === to.y) {
    return false;
  }
  return (
    artilleryCellOccupied(s, { x: to.x, y: from.y, tacticalLevel: tacticalLevel(from) }) ||
    artilleryCellOccupied(s, { x: from.x, y: to.y, tacticalLevel: tacticalLevel(from) })
  );
}
export function carryCapacity(u) {
  return Math.max(10, (u.strength || 50) * 0.5);
}
/** @returns {number} */
export function carriedWeight(u) {
  const inventory = Object.values(u.inventory || {}).reduce(
    (sum, item) =>
      sum +
      (item && typeof item === 'object'
        ? (item.count || 0) * ((item.weight || 0) + fittingWeight(item)) +
          (item.count || 0) * (item.loaded || 0) * 0.04
        : 0),
    0,
  );
  const cursor = u.equipmentCursor?.stack;
  return (
    (cursor
      ? cursor.count * ((cursor.weight ?? 0) + fittingWeight(cursor) + (cursor.loaded ?? 0) * 0.04)
      : 0) +
    Number(u.weight ?? u.carryWeight ?? 0) +
    BODY_SLOTS.reduce((sum, slot) => sum + (wornOutfit(u, slot)?.weight ?? 0), 0) +
    inventory +
    (u.loaded || 0) * 0.04 +
    Object.entries(SUPPLY_ITEMS).reduce(
      (sum, [key, item]) =>
        sum + (key === 'ammo' && u.ammunitionVersion === 2 ? 0 : (u[key] ?? 0) * item.weight),
      0,
    ) +
    (u.weaponDropped
      ? 0
      : (contentWeaponOf(u)?.weight ?? u.weaponMetadata?.weight ?? weaponItemWeight(u.weapon)) +
        fittingWeight(u)) +
    (contentWeaponOf(u, 'blade')?.weight ?? u.bladeMetadata?.weight ?? weaponItemWeight(u.blade)) +
    (u.offHand
      ? (u.offHand.weight ?? weaponItemWeight(u.offHand.weapon)) +
        fittingWeight(u.offHand) +
        (u.offHand.loaded ?? 0) * 0.04
      : 0)
  );
}
function weightPenalty(u) {
  return Math.max(1, carriedWeight(u) / carryCapacity(u));
}
// Scale only the additional effort of running above walking. Load, mud,
// riding, traits, diagonal steps and combat integer costs retain their rules.
// Hourly fatigue and the separate maximum-energy ceiling are unchanged.
export function movementEnergy(u, t, exploring = false) {
  const style = u.movementMode || 'walk',
    costs = exploring
      ? { walk: 0.05, run: 1.5, crouch: 0.25, prone: 1.5 }
      : { walk: 1, run: 3, crouch: 2, prone: 3 };
  const base =
    style === 'run'
      ? costs.walk + (costs.run - costs.walk) * COMBAT_BALANCE.runningExcessEnergyMultiplier
      : (costs[style] ?? 1);
  const cost =
    base *
    weightPenalty(u) *
    (u.mounted ? 1 - Math.min(100, u.ridingSkill || 0) * 0.005 : 1) *
    (t?.type === 'mud' ? 1.5 : 1) *
    (hasTrait(u, 'guerrilla_tactician') ? 0.75 : 1);
  return exploring ? Math.max(0.001, Math.round(cost * 1000) / 1000) : Math.max(1, Math.ceil(cost));
}
function movementStepEnergy(s, u, t, factor = 1) {
  const exploring = s.mode === 'exploration',
    cost = movementEnergy(u, t, exploring) * factor;
  return exploring ? cost : Math.ceil(cost);
}
function exhaust(s, u, cost) {
  limitEnergy(u);
  if (u.mounted && u.mount) {
    u.mount.stamina = Math.max(
      0,
      u.mount.stamina -
        Math.max(1, Math.ceil(cost * (1 - Math.min(100, u.ridingSkill || 0) * 0.005))),
    );
    if (u.mount.stamina === 0) {
      u.mounted = false;
      sayObserved(s, [u], `${u.name} desmonta: su caballo está agotado.`);
    }
  }
  u.energy = Math.max(0, Math.round(((u.energy ?? 100) - cost) * 1000) / 1000);
  if (u.energy === 0) {
    lowerWeapon(u);
    u.unconscious = true;
    spendParticipantActionPoints(u, u.ap);
    u.mounted = false;
    sayObserved(
      s,
      [u],
      `${u.name} cae inconsciente por agotamiento.`,
      `${u.name} cae inconsciente.`,
    );
  }
}
function sectorPerception(state) {
  return new SectorPerception(state, {
    edgePoint,
    observerAvailable: alive,
    hasLineOfSight,
    smokeBetween,
  });
}

export function tileIllumination(state, x, y, level = 0) {
  return sectorPerception(state).illuminationAt(x, y, level);
}

export function visibleDistance(state, observer, target) {
  return sectorPerception(state).visibleDistance(observer, target);
}

export function canSee(state, observer, target) {
  return sectorPerception(state).canObserve(observer, target);
}

/** @returns {boolean} */
export function teamCanSee(state, side, target) {
  return sectorPerception(state).teamCanObserve(side, target);
}

/** @returns {string[]} */
export function visibleRooms(state) {
  const perception = sectorPerception(state);
  const rooms = new Set();
  for (const surface of [...state.tiles, ...(state.upperSurfaces ?? [])]) {
    if (surface.roomId && perception.teamCanObserve('player', surface)) {
      rooms.add(surface.roomId);
    }
  }
  return [...rooms];
}
function revealRooms(s) {
  s.revealedRooms = [...new Set([...(s.revealedRooms || []), ...visibleRooms(s)])];
  discoverInventory(s);
  const pieces = revealFiniteArsenal(s);
  if (pieces.length) {
    sayPublic(
      s,
      `Se recuperan ${pieces.length} piezas del arsenal. Conservan su carga y su munición de reserva.`,
    );
  }
}
export function visibleTiles(state, observer) {
  const perception = sectorPerception(state);
  return [...state.tiles, ...(state.upperSurfaces ?? [])]
    .filter((surface) => perception.canObserve(observer, surface))
    .map((surface) => ({
      x: surface.x,
      y: surface.y,
      ...(surface.tacticalLevel !== undefined ? { tacticalLevel: surface.tacticalLevel } : {}),
      illumination: perception.illuminationAt(surface.x, surface.y, tacticalLevel(surface)),
    }));
}

function observedCharacters(characters, canObserve) {
  const repository = new SectorGetVisibleCharactersRepository(characters, canObserve);
  const response = new GetVisibleCharactersUseCase(repository).execute();
  const identifiers = new Set(response.characterIds);
  return characters.filter((character) => identifiers.has(String(character.id)));
}

export function visibleHostiles(state, observer) {
  const perception = sectorPerception(state);
  const targets = state.units.filter((target) => target.side !== observer.side && onField(target));
  return observedCharacters(targets, (target) => perception.canObserve(observer, target));
}

/** @returns {import('./public/compatibility-types.ts').BattleUnit[]} */
export function visibleEnemies(state) {
  const perception = sectorPerception(state);
  const targets = state.units.filter((target) => target.side === 'enemy' && onField(target));
  return observedCharacters(targets, (target) => perception.teamCanObserve('player', target));
}
function emitNoise(s, source, kind, position = source, { deferCivilians = false } = {}) {
  const radius = noiseRadius(kind, source, tile(s, position.x, position.y));
  // Soldiers hear the initiating sound before its damage can incapacitate
  // them. Civilian posture changes can wait until this impact is resolved.
  const notifyCivilians = () =>
    hearNpcNoise(
      s,
      position,
      kind,
      radius,
      (n) =>
        line(n, position)
          .slice(0, -1)
          .filter((p) => tile(s, p.x, p.y)?.blocksSight ?? tile(s, p.x, p.y)?.blocked).length,
    );
  if (!deferCivilians) {
    notifyCivilians();
  }
  for (const listener of s.units.filter((v) => v.side !== source.side && alive(v))) {
    if (canSee(s, listener, source)) {
      continue;
    }
    const obstructions = line(listener, position)
      .slice(0, -1)
      .filter((p) => tile(s, p.x, p.y)?.blocksSight ?? tile(s, p.x, p.y)?.blocked).length;
    const heard = approximateHeardPosition(listener, position, {
      kind,
      radius,
      turn: s.turn,
      width: s.width,
      height: s.height,
      obstructions,
      night: s.night,
    });
    if (!heard) {
      continue;
    }
    const previous = listener.lastHeardNoise;
    listener.lastHeardNoise = heard;
    if (
      listener.side === 'player' &&
      (!previous || previous.kind !== kind || previous.x !== heard.x || previous.y !== heard.y)
    ) {
      sayObserved(
        s,
        [listener],
        `${listener.name} oye ${kind === 'fire' ? 'un disparo' : kind === 'explosion' ? 'una detonación' : kind === 'alarm' ? 'una alarma' : 'un ruido'} cerca de ${heard.x + 1}, ${heard.y + 1}.`,
      );
    }
  }
  return notifyCivilians;
}
function forgetInvestigatedNoise(s) {
  for (const u of s.units) {
    if (u.lastHeardNoise && s.turn - u.lastHeardNoise.turn > 3) {
      delete u.lastHeardNoise;
    }
  }
}
function investigateNoise(s, u) {
  const heard = u.lastHeardNoise;
  if (
    heard &&
    dist(u, heard) <= Math.max(1, heard.uncertainty) &&
    facingAllowsSight(u, heard, { peripheralRange: 0 }) &&
    hasLineOfSight(s, u, heard)
  ) {
    delete u.lastHeardNoise;
    u.lastInvestigatedTurn = s.turn;
  }
}
function rememberContacts(s) {
  if (s.mode === 'combat' && hasVisualContact(s)) {
    changeCombat(s, (combat) => combat.recordVisualContact());
  }
  forgetInvestigatedNoise(s);
  for (const u of s.units.filter(alive)) {
    const seen = visibleHostiles(s, u)
      .filter(alive)
      .sort((a, b) => dist(u, a) - dist(u, b) || String(a.id).localeCompare(String(b.id)));
    if (seen.length) {
      u.lastKnownEnemy = { ...positionOf(seen[0]), turn: s.turn };
    } else if (
      u.lastKnownEnemy &&
      (s.turn - u.lastKnownEnemy.turn > 3 || contactDistance(u, u.lastKnownEnemy) <= 1)
    ) {
      delete u.lastKnownEnemy;
    }
  }
}
function hasVisualContact(s) {
  return s.units.some((u) => alive(u) && visibleHostiles(s, u).some(alive));
}
function explorationEligibility(state) {
  return {
    visualContact: hasVisualContact(state),
    automaticActionsPending: Boolean(
      state.alliedTurn || state.enemyTurn || state.interrupt || state.reactionStack?.length,
    ),
    routedParticipants: state.units.some((unit) => unit.routed && fieldCapable(unit)),
  };
}
export function canEndCombat(state) {
  if (state.status !== CombatOutcome.Active || state.mode !== 'combat') {
    return false;
  }
  return readSectorSession(state).combat?.allowsExploration(explorationEligibility(state)) ?? false;
}
function resumeExploration(state) {
  const session = readSectorSession(state);
  if (session.combat) {
    if (state.sectorCleared && session.combat.active) {
      session.combat.finish(CombatOutcome.Victory);
    }
    session.resumeExploration(explorationEligibility(state));
    writeSectorSession(state, session);
  }
  delete state.enemyFirstAwaitingPlayer;
  sayPublic(
    state,
    state.sectorCleared
      ? 'El sector está despejado. Puedes explorar y recoger equipo.'
      : 'Dos turnos sin contacto visual. La escuadra vuelve a explorar.',
  );
  return state;
}
function pauseAutonomousAtBoundary(state) {
  if (!SectorTimeBudget.restore(state).reached) {
    return false;
  }
  const continuationRequired =
    state.status === CombatOutcome.Active &&
    Boolean(
      state.contactInitiative === 'enemy' ||
      state.enemyTurn ||
      state.alliedTurn ||
      state.reactionStack?.length,
    );
  if (continuationRequired) {
    state.pendingSectorOperation = {
      kind: SectorOperationKind.Continue,
      interruptedAtSecond: (state.startSeconds ?? 0) + (state.elapsedSeconds ?? 0),
    };
  }
  return true;
}
function resolveFirstContact(state) {
  if (state.contactInitiative !== 'enemy' || pauseAutonomousAtBoundary(state)) {
    return state;
  }
  delete state.contactInitiative;
  return endTurn(state);
}
function detectContact(s) {
  if (s.mode !== 'exploration' || s.status !== 'active') {
    return false;
  }
  const observers = s.units.filter((u) => alive(u) && visibleHostiles(s, u).some(alive));
  if (!observers.length) {
    return false;
  }
  const playerAware = observers.some((u) => u.side === 'player');
  const session = readSectorSession(s);
  session.startCombat(playerAware ? 'player' : 'enemy', s.turn);
  writeSectorSession(s, session);
  s.enemyTurns = 0;
  for (const unit of s.units) {
    returnBattleEquipmentCursor(s, unit);
  }
  delete s.enemyFirstAwaitingPlayer;
  for (const unit of s.units.filter(alive)) {
    const participant = participantOf(unit);
    participant.beginEncounter(maxActionPoints(s, unit));
    writeParticipant(unit, participant);
  }
  if (!playerAware) {
    s.contactInitiative = 'enemy';
  }
  sayPublic(
    s,
    playerAware
      ? '¡Contacto visual con el enemigo! Comienza el combate por turnos.'
      : '¡El enemigo descubre a la escuadra y toma la iniciativa!',
  );
  return true;
}
function stepCost(u, t) {
  const rough = ['mud', 'forest', 'stone', 'scrub'].includes(t?.type),
    base =
      (u.mounted
        ? hasTrait(u, 'cavalry_commander')
          ? 3
          : 4
        : u.stance === 'prone'
          ? 16
          : hasCharacterAbility(u, 'quick_movement')
            ? 6
            : 8) *
      (t?.type === 'mud'
        ? u.mounted
          ? hasCharacterAbility(u, 'mud_rider')
            ? 1.25
            : 2
          : 1.5
        : 1);
  return fasterActionCost(
    Math.max(
      2,
      Math.ceil(
        base *
          (u.mounted ? 1 - Math.min(100, u.ridingSkill || 0) * 0.005 : 1) *
          (u.movementMode === 'run' ? 0.7 : u.movementMode === 'crouch' ? 1.25 : 1) *
          weightPenalty(u) *
          stealthAPMultiplier(u) *
          (rough && hasTrait(u, 'guerrilla_tactician') ? 0.75 : 1),
      ),
    ),
  );
}
function movementFactor(from, to) {
  return from.x !== to.x && from.y !== to.y ? 1.4 : 1;
}
export function movementIntentReason(u, intent = 'forward') {
  if (!['forward', 'preserveFacing'].includes(intent)) {
    return 'La intención de movimiento no es válida.';
  }
  if (intent === 'preserveFacing' && u?.mounted) {
    return 'Debes desmontar antes de retroceder o avanzar de costado.';
  }
  if (intent === 'preserveFacing' && u?.movementMode === 'run') {
    return 'Camina, agáchate o arrástrate para conservar la dirección.';
  }
  return null;
}
const intentFactor = (intent) => (intent === 'preserveFacing' ? 1.25 : 1);
function stepCostWithGeometry(
  s,
  u,
  from,
  to,
  lookup,
  propBlocked,
  intent = 'forward',
  costFor = null,
) {
  if (!sameSurface(from, to) || wallMovementBlocked(s, from, to)) {
    return Infinity;
  }
  const dx = Math.abs(to.x - from.x),
    dy = Math.abs(to.y - from.y),
    start = lookup(from.x, from.y),
    ground = lookup(to.x, to.y),
    elevated = Boolean(s.upperSurfaces?.length);
  if (
    !Number.isInteger(from.x) ||
    !Number.isInteger(from.y) ||
    !start ||
    !Number.isInteger(dx) ||
    !Number.isInteger(dy) ||
    Math.max(dx, dy) !== 1 ||
    !ground ||
    ground.blocked ||
    propBlocked(to.x, to.y)
  ) {
    return Infinity;
  }
  // The route already has a floor-specific index. Reuse these records instead
  // of repeating global surface lookup for every edge and diagonal corner.
  const elevation = start.elevation ?? 0;
  if (elevated && (start.blocked || (ground.elevation ?? 0) !== elevation)) {
    return Infinity;
  }
  if (dx && dy) {
    const horizontal = lookup(to.x, from.y),
      vertical = lookup(from.x, to.y);
    if (
      !horizontal ||
      !vertical ||
      horizontal.blocked ||
      vertical.blocked ||
      propBlocked(to.x, from.y) ||
      propBlocked(from.x, to.y)
    ) {
      return Infinity;
    }
    if (
      elevated &&
      ((horizontal.elevation ?? 0) !== elevation || (vertical.elevation ?? 0) !== elevation)
    ) {
      return Infinity;
    }
  }
  return Math.ceil(
    Math.ceil((costFor ? costFor(ground) : stepCost(u, ground)) * movementFactor(from, to)) *
      intentFactor(intent),
  );
}
export function movementStepCost(s, u, from, to, options = {}) {
  const intent = options?.movementIntent === undefined ? 'forward' : options.movementIntent;
  if (movementIntentReason(u, intent)) {
    return Infinity;
  }
  if (!sameSurface(from, to)) {
    return climbStep(s, u, from, to).pa;
  }
  const level = tacticalLevel(from);
  return stepCostWithGeometry(
    s,
    u,
    from,
    to,
    (x, y) => tile(s, x, y, level),
    (x, y) => propBlocksAt(s, x, y, level),
    intent,
  );
}
// Climbing uses authored access points. Standing first is an explicit action;
// path previews cannot grant a free posture change or a second AP budget.
function climbStep(s, u, from, to) {
  const access = accessStepsFrom(s, from).find(
    (step) => sameCell(step, to) && (!to.linkId || step.linkId === to.linkId),
  );
  const up = surfaceHeight(s, to) > surfaceHeight(s, from),
    pa = fasterActionCost(up ? 20 : 15);
  const reason = !access
    ? 'No hay un acceso entre esas alturas.'
    : u.mounted
      ? 'Debes desmontar antes de trepar.'
      : u.entangled
        ? 'Primero debés liberarte de las boleadoras.'
        : u.knockedDown || u.stance !== 'standing'
          ? 'Ponete de pie antes de trepar.'
          : !surfaceAt(s, to) ||
              surfaceAt(s, to).blocked ||
              occupied(s, to.x, to.y, u.id, tacticalLevel(to))
            ? 'El acceso está bloqueado.'
            : null;
  return {
    valid: !reason,
    reason,
    pa: reason ? Infinity : pa,
    energy: Math.ceil((up ? 12 : 8) * weightPenalty(u)),
    seconds: fasterSeconds(up ? 6 : 4),
    destination: access ?? null,
  };
}
/** @returns {{valid:boolean,reason:string|null,pa:number,destination:(import('./public/compatibility-types.ts').TacticalPoint & {kind:'climb',linkId:string,from:import('./public/compatibility-types.ts').TacticalPoint})|null,energy?:number,seconds?:number}} */
export function climbPreview(s, u, action = {}) {
  const destination = u && accessStepsFrom(s, u).find((step) => step.linkId === action.linkId),
    step = destination
      ? climbStep({ ...s, artillery: knownArtillery(s, u) }, u, u, destination)
      : null;
  const reason =
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
      ? 'El combatiente no puede actuar ahora.'
      : !step
        ? 'Acercate a un acceso para trepar.'
        : step.reason ||
          ((u.energy ?? 100) < step.energy
            ? 'Falta energía para trepar.'
            : s.mode !== 'exploration' && u.ap < step.pa
              ? 'PA insuficientes para trepar.'
              : null);
  return {
    ...step,
    valid: !reason,
    reason,
    pa: step && Number.isFinite(step.pa) ? step.pa : 0,
    destination: step?.destination ?? null,
  };
}
// Equipment, stance and traits do not change during one route search. The
// base step cost depends only on terrain type; do not weigh the same inventory
// again for every edge. Keep the cache local so equipment changes stay live.
function routeStepCosts(u) {
  const costs = new Map();
  return (ground) => {
    const type = ground?.type;
    if (!costs.has(type)) {
      costs.set(type, stepCost(u, ground));
    }
    return costs.get(type);
  };
}
function elevatedReachable(s, u, options, intent) {
  const costFor = routeStepCosts(u);
  const cells = new Map(
    [...s.tiles, ...(s.upperSurfaces ?? [])].map((cell) => [spaceKey(cell), cell]),
  );
  const props = new Set(
    [
      ...(s.props ?? []).filter((p) => p.blocksMovement !== false).flatMap(propCells),
      ...(s.artillery ?? []),
    ].map(spaceKey),
  );
  const occupants = new Set(
    [
      ...[...(s.npcs ?? []), ...s.units].filter((v) => onField(v) && v.id !== u.id),
      ...residentPositionPoints(s),
      ...(s.artillery ?? []),
    ].map(spaceKey),
  );
  const origin = { x: u.x, y: u.y, tacticalLevel: tacticalLevel(u) },
    start = spaceKey(origin),
    costs = new Map([[start, 0]]),
    paths = new Map([[start, []]]),
    queue = new RouteQueue({ ...origin, cost: 0 });
  while (queue.length) {
    const from = queue.shift(),
      fromKey = spaceKey(from);
    if (from.cost !== costs.get(fromKey)) {
      continue;
    }
    if (options.stopAt?.(from)) {
      return [{ ...from, path: paths.get(fromKey) }];
    }
    const level = tacticalLevel(from),
      lookup = (x, y) => cells.get(spaceKey({ x, y, tacticalLevel: level })),
      blocked = (x, y) => props.has(spaceKey({ x, y, tacticalLevel: level }));
    const adjacent = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ].map(([dx, dy]) => ({ x: from.x + dx, y: from.y + dy, tacticalLevel: level, kind: 'move' }));
    for (const to of [...adjacent, ...accessStepsFrom(s, from)]) {
      const key = spaceKey(to);
      if (occupants.has(key)) {
        continue;
      }
      const step =
          to.kind === 'climb'
            ? climbStep(s, u, from, to).pa
            : stepCostWithGeometry(s, u, from, to, lookup, blocked, intent, costFor),
        cost = from.cost + step;
      if (
        !Number.isFinite(cost) ||
        cost > (s.mode === 'exploration' || options.previewBudget ? Infinity : u.ap) ||
        cost >= (costs.get(key) ?? Infinity)
      ) {
        continue;
      }
      costs.set(key, cost);
      paths.set(key, [...paths.get(fromKey), to]);
      queue.push({ ...to, cost });
    }
  }
  return options.stopAt
    ? []
    : [...costs].map(([key, cost]) => ({
        ...cells.get(key),
        tacticalLevel: tacticalLevel(cells.get(key)),
        cost,
        path: paths.get(key),
      }));
}
/** @param {import('./public/tactical-query-types.ts').ReachabilityState} s @param {import('./public/compatibility-types.ts').BattleUnit | string | number} unitOrId @param {{movementIntent?: import('./public/compatibility-types.ts').MovementIntent, previewBudget?: boolean, stopAt?: (point: import('./public/tactical-query-types.ts').ReachableCell) => boolean}} [options] @returns {import('./public/tactical-query-types.ts').ReachableCell[]} */
export function getReachable(s, unitOrId, options = {}) {
  const u =
      typeof unitOrId === 'object' ? unitOrId : s.units.find((u) => u.id === String(unitOrId)),
    intent = options?.movementIntent === undefined ? 'forward' : options.movementIntent;
  if (!u || !alive(u) || s.status !== 'active' || movementIntentReason(u, intent)) {
    return [];
  }
  if (s.upperSurfaces?.length) {
    return elevatedReachable(s, u, options, intent);
  }
  const tiles = new Map(s.tiles.map((t) => [`${t.x},${t.y}`, t])),
    props = new Set(
      [
        ...(s.props ?? []).filter((p) => p.blocksMovement !== false).flatMap(propCells),
        ...(s.artillery ?? []).filter((gun) => tacticalLevel(gun) === 0),
      ].map((p) => `${p.x},${p.y}`),
    );
  const lookup = (x, y) => tiles.get(`${x},${y}`),
    propBlocked = (x, y) => props.has(`${x},${y}`),
    costFor = routeStepCosts(u);
  const occupants = new Set(
    [
      ...[...(s.npcs ?? []), ...s.units].filter((v) => onField(v) && v.id !== u.id),
      ...residentPositionPoints(s).filter((position) => tacticalLevel(position) === 0),
      ...(s.artillery ?? []).filter((gun) => tacticalLevel(gun) === 0),
    ].map((v) => `${v.x},${v.y}`),
  );
  const costs = new Map([[`${u.x},${u.y}`, 0]]),
    paths = new Map([[`${u.x},${u.y}`, []]]),
    queue = new RouteQueue({ x: u.x, y: u.y, cost: 0 });
  while (queue.length) {
    const p = queue.shift();
    if (p.cost !== costs.get(`${p.x},${p.y}`)) {
      continue;
    }
    if (options?.stopAt?.(p)) {
      return [{ ...p, path: paths.get(`${p.x},${p.y}`) }];
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const x = p.x + dx,
        y = p.y + dy,
        key = `${x},${y}`;
      if (occupants.has(key)) {
        continue;
      }
      const step = stepCostWithGeometry(s, u, p, { x, y }, lookup, propBlocked, intent, costFor),
        cost = p.cost + step;
      if (
        !Number.isFinite(cost) ||
        cost > (s.mode === 'exploration' || options.previewBudget ? Infinity : u.ap) ||
        cost >= (costs.get(key) ?? Infinity)
      ) {
        continue;
      }
      costs.set(key, cost);
      paths.set(key, [...paths.get(`${p.x},${p.y}`), { x, y }]);
      queue.push({ x, y, cost });
    }
  }
  return options?.stopAt
    ? []
    : [...costs].map(([key, cost]) => {
        const [x, y] = key.split(',').map(Number);
        return { x, y, cost, path: paths.get(key) };
      });
}
// Animation positions can lie between cells. Trace their grid cells so each
// integer step reaches the endpoint instead of growing an unbounded point list.
function line(a, b) {
  const points = [];
  let x = Math.round(a.x),
    y = Math.round(a.y);
  const endX = Math.round(b.x),
    endY = Math.round(b.y);
  if (![x, y, endX, endY].every(Number.isSafeInteger)) {
    throw new RangeError('Invalid sight coordinates');
  }
  const dx = Math.abs(endX - x),
    dy = Math.abs(endY - y),
    sx = x < endX ? 1 : -1,
    sy = y < endY ? 1 : -1;
  let err = dx - dy;
  while (x !== endX || y !== endY) {
    const e = 2 * err;
    if (e > -dy) {
      err -= dy;
      x += sx;
    }
    if (e < dx) {
      err += dx;
      y += sy;
    }
    points.push({ x, y });
  }
  return points;
}
// Every ray samples a local cloud's height above its supporting surface, so a
// downstairs shot does not cross roof smoke and distant roofs change no rule.
function smokeBetween(s, a, b) {
  if (!s.smoke?.length) {
    return 0;
  }
  const start = absoluteBodyHeight(s, a),
    end = absoluteBodyHeight(s, b);
  if (start === null || end === null) {
    return 0;
  }
  return geometryCells(a, b).filter(
    (cell) =>
      cell.entry !== cell.exit &&
      (cell.x !== Math.round(a.x) || cell.y !== Math.round(a.y)) &&
      s.smoke.some((cloud) => {
        const base = surfaceHeight(s, cloud);
        return (
          base !== null &&
          dist(cell, cloud) <= cloud.radius &&
          rayHeightIntersection(start, end, cell, base, base + 2)
        );
      }),
  ).length;
}
export function hasLineOfSight(s, a, b) {
  return elevationSightClear(s, edgePoint(a, s), edgePoint(b, s));
}
/** @returns {import('./public/tactical-preview-types.ts').FirearmPathPreview} */
export function firearmProjectilePath(s, attacker, target, hitLocation = 'torso') {
  return projectilePath(
    firearmPreviewScene(s, attacker, target),
    attacker,
    target,
    weaponFor(attacker),
    hitLocation,
  );
}
// Forecast only known bodies; actual flight below checks every body. Hypothetical
// target positions used by AI exposure replace that actor's old position.
function firearmPreviewScene(state, attacker, target) {
  const civilian = target.targetKind === 'npc' || isCivilianBody(state, target);
  const perception = sectorPerception(state);
  const candidates = state.units.filter((character) => civilian || character.id !== target.id);
  const units = perception.knownCharacters(attacker, candidates);
  if (!civilian && target.id !== undefined) {
    units.push(target);
  }
  const npcs = knownCivilianBodies(state, attacker).filter(
    (character) => !civilian || character.id !== target.id,
  );
  if (civilian && target.id !== undefined) {
    npcs.push(target);
  }
  return { ...state, ...perception.knownTerrain(attacker), units, npcs };
}
function firearmForecastPath(scene, attacker, target, hitLocation) {
  const weapon = weaponFor(attacker),
    targetKind = target.targetKind === 'npc' || isCivilianBody(scene, target) ? 'npc' : 'unit';
  return isShotLoad(weapon)
    ? shotLoadForecast(scene, attacker, target, weapon, hitLocation, { targetKind })
    : projectileFlight(scene, attacker, target, weapon, hitLocation, { targetKind });
}
/** @returns {import('./public/tactical-preview-types.ts').FirearmFlightPreview} */
export function firearmFlightPreview(s, attacker, target, hitLocation = 'torso') {
  return firearmForecastPath(
    firearmPreviewScene(s, attacker, target),
    attacker,
    target,
    hitLocation,
  );
}
function forecastTarget(s, attacker, target, path, accuracy, hitLocation = 'torso') {
  if (path.shotLoad) {
    const interveningFriendly = path.bodyImpacts.some(
      (entry) =>
        entry.victimKind === 'unit' &&
        entry.victimId !== attacker.id &&
        s.units.some((body) => body.id === entry.victimId && body.side === attacker.side),
    );
    return {
      ...shotLoadChance(path, accuracy),
      ...(interveningFriendly ? { interveningFriendly: true } : {}),
    };
  }
  const kind = target.targetKind === 'npc' || isCivilianBody(s, target) ? 'npc' : 'unit';
  const impact = path.bodyImpacts?.find(
    (entry) => entry.victimKind === kind && entry.victimId === target.id,
  );
  const missedBody = Array.isArray(path.bodyImpacts) && !impact;
  const rawChance = impact ? accuracy * impact.reachChance : 0,
    roundedChance = Math.round(rawChance);
  const chance =
    path.blocked || missedBody
      ? 0
      : impact
        ? roundedChance || rawChance
        : (path.victimId && (path.victimKind ?? 'unit') !== kind) ||
            (path.victimId && path.victimId !== target.id)
          ? 0
          : accuracy;
  const interveningFriendly =
    path.bodyImpacts?.some(
      (entry) =>
        entry.victimKind === 'unit' &&
        entry.victimId !== attacker.id &&
        s.units.some((body) => body.id === entry.victimId && body.side === attacker.side),
    ) ?? false;
  return {
    chance,
    damageFactor: missedBody ? 0 : (impact?.damageFactor ?? path.damageFactor),
    ...(impact && impact.hitLocation !== hitLocation
      ? { physicalHitLocation: impact.hitLocation }
      : {}),
    ...(impact && impact.reachChance < 1
      ? { conditional: true, reachChance: impact.reachChance }
      : {}),
    ...(interveningFriendly ? { interveningFriendly: true } : {}),
  };
}
/** @returns {number} */
export function shotChance(s, attacker, target, aim = 0, hitLocation = 'torso') {
  if (!hasFirearm(attacker) || !firearmServiceable(attacker)) {
    return 0;
  }
  const accuracy = shotAccuracy(s, attacker, target, aim, hitLocation);
  const path = firearmFlightPreview(s, attacker, target, hitLocation);
  return forecastTarget(s, attacker, target, path, accuracy, hitLocation).chance;
}
/** @returns {import('./public/tactical-preview-types.ts').FirearmVolleyPreview} */
export function firearmVolleyPreview(s, unit, target, aim = 0, hitLocation = 'torso') {
  if (!firearmServiceable(unit)) {
    const w = weaponFor(unit);
    return {
      paired: false,
      shots: [
        {
          hand: 'primary',
          weapon: w.id,
          name: w.name,
          chance: 0,
          damageFactor: 0,
          damage: w.damage,
        },
      ],
      reason: BROKEN_FIREARM_REASON,
    };
  }
  const second = pairedPistol(unit),
    penalty = second ? pistolPairPenalty(unit) : 0;
  const guns = [
    { hand: 'primary', view: unit },
    ...(second ? [{ hand: 'offhand', view: secondaryPistolView(unit, second) }] : []),
  ];
  return {
    paired: Boolean(second),
    shots: guns.map(({ hand, view }) => {
      const w = weaponFor(view),
        path = firearmFlightPreview(s, view, target, hitLocation);
      return {
        hand,
        weapon: w.id,
        name: w.name,
        ...forecastTarget(
          s,
          view,
          target,
          path,
          shotAccuracy(s, view, target, aim, hitLocation, false, penalty),
          hitLocation,
        ),
        damage: w.damage,
      };
    }),
  };
}
// One geometry trace per body region serves all affordable aim increments.
// This is a fresh read, not a cache that can outlive movement or a breached wall.
/** @returns {import('./public/tactical-preview-types.ts').FirearmShotOption[]} */
export function firearmShotOptions(s, attacker, target, maxAim = 4) {
  if (
    !hasFirearm(attacker) ||
    !firearmServiceable(attacker) ||
    !hasLineOfSight(s, attacker, target)
  ) {
    return [];
  }
  const options = [],
    limit = clamp(Number.isFinite(maxAim) ? Math.floor(maxAim) : 0, 0, 4);
  const second = pairedPistol(attacker),
    other = second ? secondaryPistolView(attacker, second) : null;
  // Body-region aiming cannot change which people the shooter can see. Build
  // that finite forecast once per hand, without caching across game actions.
  const scene = firearmPreviewScene(s, attacker, target),
    otherScene = other ? firearmPreviewScene(s, other, target) : null;
  for (const hitLocation of shotLocationsFor(target)) {
    const path = firearmForecastPath(scene, attacker, target, hitLocation);
    const otherPath = other ? firearmForecastPath(otherScene, other, target, hitLocation) : null;
    for (let aim = 0; aim <= limit; aim++) {
      const forecast = forecastTarget(
        s,
        attacker,
        target,
        path,
        shotAccuracy(
          s,
          attacker,
          target,
          aim,
          hitLocation,
          false,
          second ? pistolPairPenalty(attacker) : 0,
          true,
        ),
        hitLocation,
      );
      const shots = other
        ? [
            {
              hand: 'primary',
              weapon: weaponFor(attacker).id,
              name: weaponFor(attacker).name,
              ...forecast,
              damage: weaponFor(attacker).damage,
            },
            {
              hand: 'offhand',
              weapon: weaponFor(other).id,
              name: weaponFor(other).name,
              ...forecastTarget(
                s,
                other,
                target,
                otherPath,
                shotAccuracy(
                  s,
                  other,
                  target,
                  aim,
                  hitLocation,
                  false,
                  pistolPairPenalty(attacker),
                  true,
                ),
                hitLocation,
              ),
              damage: weaponFor(other).damage,
            },
          ]
        : undefined;
      options.push({ hitLocation, aim, ...forecast, ...(shots ? { shots } : {}) });
    }
  }
  return options;
}
export function firearmRangeProfile(s, attacker, target) {
  const distance = spaceDistance(s, attacker, target),
    w = weaponFor(attacker);
  const smoke = smokeBetween(s, attacker, target);
  // Preserve period-game obscuration weights, expressed as apparent distance.
  // Night training improves both detection reach and aiming in poor light.
  const concealment =
    concealmentAt(s, target) *
    (hasCharacterAbility(attacker, 'scatter_concealment') && isShotLoad(w) ? 0.5 : 1);
  const darkness = s.night
    ? (20 - nightSightBonus(attacker) * 7.5) *
      (1 - tileIllumination(s, target.x, target.y, tacticalLevel(target)))
    : 0;
  const apparentRange =
    distance +
    (concealment + darkness + smoke * (hasTrait(attacker, 'line_marksman') ? 6 : 12)) / 3;
  const base = shotRangeModifiers({
    distance,
    weaponRange: w.range,
    apparentRange,
    visibleRange: visibleDistance(s, attacker, target),
  });
  return {
    ...base,
    weaponPenalty: Math.round(base.weaponPenalty * COMBAT_BALANCE.rangePenaltyMultiplier),
    sightAdjustment:
      base.sightAdjustment < 0
        ? Math.round(base.sightAdjustment * COMBAT_BALANCE.sightPenaltyMultiplier)
        : base.sightAdjustment,
    weaponChanceFactor: COMBAT_BALANCE.outsideWeaponChanceFactor,
    sightChanceFactor: COMBAT_BALANCE.outsideSightChanceFactor,
    chanceFactor:
      (base.beyondSight ? COMBAT_BALANCE.outsideSightChanceFactor : 1) *
      (base.beyondWeapon ? COMBAT_BALANCE.outsideWeaponChanceFactor : 1),
  };
}
function shotAccuracy(
  s,
  attacker,
  target,
  aim = 0,
  hitLocation = 'torso',
  pointShot = false,
  pairPenalty = pairedPistol(attacker) ? pistolPairPenalty(attacker) : 0,
  knownSight = false,
) {
  if (
    attacker.departure ||
    target.departure ||
    !hasFirearm(attacker) ||
    !firearmServiceable(attacker) ||
    (!pointShot && !knownSight && !hasLineOfSight(s, attacker, target))
  ) {
    return 0;
  }
  const w = weaponFor(attacker),
    range = spaceDistance(s, attacker, target);
  if (w.loadPattern === 'cone' && range > w.range) {
    return 0;
  }
  const rangeProfile = firearmRangeProfile(s, attacker, target);
  return accuracyPolicy.chance({
    skill: attacker.marksmanship ?? 70,
    condition: attacker.condition ?? 100,
    distance: range,
    aim,
    attackerStance: attacker.stance,
    attackerMounted: Boolean(attacker.mounted),
    targetStance: target.stance,
    targetMounted: Boolean(target.mounted),
    repeatedTarget: Boolean(
      !pointShot &&
      attacker.lastTargetId === target.id &&
      attacker.lastShotPosition &&
      sameCell(attacker.lastShotPosition, attacker),
    ),
    strategicCommand: Boolean(nearby(s, attacker, 'strategic_command', 6)),
    tacticalCommand: Boolean(nearby(s, attacker, 'tactical_command', 4)),
    wounds: effectiveWounds(attacker),
    energy: attacker.energy ?? 100,
    shock: attacker.shock ?? 0,
    morale: attacker.morale ?? 80,
    weaponSuitedToMountedUse: [
      LegacyFirearmFamily.Carbine,
      LegacyFirearmFamily.SaddlePistol,
      LegacyFirearmFamily.DuelingPistol,
      LegacyFirearmFamily.DoubleBarrelPistol,
    ].includes(w.id),
    coveredAttacker: Boolean(
      hasTrait(attacker, 'guerrilla_tactician') &&
      !attacker.momentum &&
      ((surfaceAt(s, attacker)?.cover || 0) >= 20 ||
        ['forest', 'scrub'].includes(surfaceAt(s, attacker)?.type)),
    ),
    coveredTarget: Boolean(
      hasTrait(target, 'guerrilla_tactician') &&
      !target.mounted &&
      ((surfaceAt(s, target)?.cover || 0) >= 20 ||
        ['forest', 'scrub'].includes(surfaceAt(s, target)?.type)),
    ),
    pairPenalty,
    bodyRegionPenalty: shotLocationPenalty(hitLocation, rangeProfile.effectiveSightRange),
    sightAdjustment: rangeProfile.sightAdjustment,
    weaponRangePenalty: rangeProfile.weaponPenalty,
    rangeChanceFactor: rangeProfile.chanceFactor,
  });
}
const isCivilianBody = (s, body) => (s.npcs ?? []).includes(body);
const playerObservedBody = (s, body) =>
  body.side === 'player' ||
  (teamCanSee(s, 'player', body) && isInteriorVisible(s, body, new Set(s.revealedRooms ?? [])));
/** @returns {Pick<import('./public/compatibility-types.ts').BattleSnapshot,'tiles'|'wallEdges'|'upperSurfaces'|'props'>} */
export function firearmKnownTerrain(state, observer = { side: 'player' }) {
  return sectorPerception(state).knownTerrain(observer);
}
const observedProjectileObstacle = (s, obstacle) => {
  if (obstacle.kind === 'edge') {
    const edge = (s.wallEdges ?? []).find(
      (edge) => obstacle.sourceId === `edge:${wallEdgeId(edge)}`,
    );
    return Boolean(edge && teamCanSee(s, 'player', edge));
  }
  if (obstacle.kind === 'prop') {
    return (s.props ?? []).some(
      (prop) => obstacle.sourceId === `prop:${prop.id}` && playerObservedBody(s, prop),
    );
  }
  if (obstacle.material !== 'stone') {
    return true;
  }
  if (obstacle.kind === 'cover') {
    // A projectile receipt is a generic point, not the visible face of its
    // surface. Resolve only the matching physical source before testing sight.
    const surface = surfaceAt(s, obstacle);
    return Boolean(
      surface &&
      obstacle.sourceId === `surface:${tacticalLevel(surface)}:${surface.x},${surface.y}` &&
      teamCanSee(s, 'player', surface),
    );
  }
  return teamCanSee(s, 'player', obstacle);
};
const knownFirearmScene = (s) => ({
  ...s,
  ...firearmKnownTerrain(s),
  units: s.units.filter((body) => playerObservedBody(s, body)),
  npcs: (s.npcs ?? []).filter((body) => playerObservedBody(s, body)),
});
const observedBody = (s, body) =>
  body.side === 'player' ||
  ((isCivilianBody(s, body) ? teamCanSee(s, 'player', body) : journalVisible(s, body)) &&
    isInteriorVisible(s, body, new Set(s.revealedRooms ?? [])));
const knownCivilianBodies = (s, actor) =>
  (s.npcs ?? []).filter(
    (n) =>
      (n.hp ?? 100) > 0 &&
      !n.departure &&
      !n.fled &&
      (actor.side === 'player'
        ? teamCanSee(s, actor.side, n) && isInteriorVisible(s, n, new Set(s.revealedRooms ?? []))
        : canSee(s, actor, n)),
  );
const intendedCivilian = (s, actor, point) =>
  knownCivilianBodies(s, actor).find((n) => sameCell(n, point));
const flightVictim = (s, flight) =>
  (flight.victimKind === 'npc' ? (s.npcs ?? []) : s.units).find((v) => v.id === flight.victimId);
function physicalImpact(
  s,
  target,
  amount,
  source,
  {
    kind = 'firearm',
    projectile = true,
    hitLocation = 'torso',
    extraBreath = 0,
    report = true,
    intentional = false,
    excludedBodyguards = null,
    practiceImpact = true,
  } = {},
) {
  if (kind === 'firearm' && projectile) {
    amount *= COMBAT_BALANCE.firearmDamageMultiplier;
  }
  if (!isCivilianBody(s, target)) {
    const before = target.hp,
      eligible =
        fieldCapable(target) && !target.unconscious && !target.routed && !target.surrendered,
      result = damage(
        s,
        target,
        amount,
        source,
        projectile,
        hitLocation,
        extraBreath,
        report,
        excludedBodyguards,
      );
    if (
      practiceImpact &&
      eligible &&
      kind === 'firearm' &&
      projectile &&
      source?.side !== target.side &&
      target.hp < before
    ) {
      practice(source, 'marksmanship', 2);
    }
    return result;
  }
  // Civilian harm shares body effects but cannot enter soldier rewards, guards,
  // equipment handling or morale routs. Observe before the impact lowers them.
  const impact = shotLocationEffects(projectile ? hitLocation : 'torso', Math.max(0, amount), {
      ...target,
      hp: target.hp ?? 100,
    }),
    observed = report && observedBody(s, target);
  const objection = captureServiceObjection(s, target, source, {
    intentional,
    canObserve: (actor, body) =>
      (actor === body || canSee(s, actor, body)) &&
      isInteriorVisible(s, body, new Set(s.revealedRooms ?? [])),
  });
  applyCivilianHarm(s, target, {
    source,
    damage: impact.damage,
    breathLoss: impact.breathLoss + extraBreath,
    hitLocation,
    kind,
    observed,
    knockedDown: impact.knockedDown,
    intentional,
  });
  for (const reaction of applyServiceObjection(s, objection)) {
    sayPublic(s, reaction.text);
  }
  if (observed) {
    sayPublic(
      s,
      `${target.name} ${target.hp > 0 ? 'queda herido por el impacto.' : 'muere por el impacto.'}`,
    );
  }
  return target;
}
function scatteredShotDestination(s, u, target) {
  const radius = Math.min(4, Math.max(1, Math.ceil(dist(u, target) / 8))),
    dx = Math.floor(random(s) * (radius * 2 + 1)) - radius,
    dy = Math.floor(random(s) * (radius * 2 + 1)) - radius;
  return {
    x: target.x + (dx || dy ? dx : 1),
    y: target.y + dy,
    stance: target.unconscious || target.knockedDown ? 'prone' : (target.stance ?? 'standing'),
    mounted: !target.unconscious && !target.knockedDown && Boolean(target.mounted),
  };
}
// Reflected presentation follows only the admitted scene's legs. The actual
// hidden path can still cause a known injury, but cannot supply a bend or cue.
function presentReflectedFirearmFlight(
  s,
  actor,
  flight,
  known,
  source,
  { pointShot, aimHit, hidden },
) {
  const bodyFor = (entry) =>
    (entry.victimKind === 'npc' ? (s.npcs ?? []) : s.units).find(
      (body) => body.id === entry.victimId,
    );
  const samePoint = (a, b) =>
    a && b && ['x', 'y', 'height'].every((key) => Math.abs(a[key] - b[key]) < 1e-8);
  const observed = flight.bodyImpacts.filter(
    (entry) =>
      playerObservedBody(s, bodyFor(entry) ?? {}) &&
      known.bodyImpacts?.some(
        (candidate) =>
          candidate.victimId === entry.victimId &&
          candidate.victimKind === entry.victimKind &&
          samePoint(candidate.impact, entry.impact),
      ),
  );
  const knownHealth = [...s.units, ...(s.npcs ?? [])]
    .filter((body) => playerObservedBody(s, body))
    .map((body) => ({ body, hp: body.hp }));
  const muzzle = {
      ...positionOf(actor),
      tacticalLevel: tacticalLevel(actor),
      height: absoluteBodyHeight(s, actor, 'muzzle'),
    },
    terminal = known.terminal ?? {
      impact: known.impact ?? known.destination,
      termination: known.termination,
    };
  const segments = known.segments ?? [
    {
      source: muzzle,
      destination: terminal.impact,
      fromDistance: 0,
      toDistance: Math.hypot(terminal.impact.x - muzzle.x, terminal.impact.y - muzzle.y),
      trajectoryModel: known.trajectoryModel,
    },
  ];
  const distanceOf = (entry) =>
    entry.distance ?? Math.hypot(entry.impact.x - muzzle.x, entry.impact.y - muzzle.y);
  const stopped = known.obstacles?.find((entry) => entry.stopped),
    terminalOutcome = terminal.termination === 'body' ? null : stopped ? 'cover' : 'miss';
  let origin = muzzle,
    sourceBodyKey = null,
    progress = 0,
    index = 0,
    discharged = false,
    waiting = false,
    visual,
    sourceSurfaceContact = null;
  const surfaceContact = (bounce) => ({
    sourceId: bounce.sourceId,
    point: { ...bounce.impact },
    normal: { ...bounce.normal },
  });
  const frame = (type, shotVisual) =>
    recordBattleFrame(s, {
      unitId: source.id,
      action: pointShot ? 'firePoint' : 'fire',
      type,
      shotVisual,
    });
  const projectile = () => {
    const collision = observed[index];
    const projected =
      hidden && !collision
        ? known.bodyImpacts?.find((entry) => distanceOf(entry) > progress + 1e-8)
        : null;
    const impact = collision?.impact ?? projected?.impact ?? terminal.impact,
      goal =
        collision || projected ? distanceOf(collision ?? projected) : segments.at(-1).toDistance;
    if (!impact || (discharged && samePoint(origin, impact))) {
      waiting = false;
      return;
    }
    for (const segment of segments) {
      if (segment.toDistance <= progress + 1e-8 || segment.fromDistance > goal + 1e-8) {
        continue;
      }
      const end = segment.toDistance < goal - 1e-8 ? segment.destination : impact;
      const bounce =
        segment.toDistance < goal - 1e-8
          ? known.ricochets?.find((entry) => Math.abs(entry.distance - segment.toDistance) < 1e-8)
          : null;
      visual = {
        source: { ...origin },
        destination: { ...end },
        impact: { ...end },
        outcome: bounce ? 'cover' : collision || projected ? null : terminalOutcome,
        pointShot,
        spread: false,
        aimHit,
        ...(!bounce && (collision || projected)
          ? {
              bodyTargetKey: `${(collision ?? projected).victimKind ?? 'unit'}:${(collision ?? projected).victimId}`,
            }
          : {}),
        ...(sourceBodyKey ? { sourceBodyKey } : {}),
        ...(segment.trajectoryModel ? { trajectoryModel: segment.trajectoryModel } : {}),
        ...(bounce
          ? { material: 'stone', impactSurfaceContact: surfaceContact(bounce) }
          : !collision && !projected && terminalOutcome === 'cover' && stopped?.material
            ? { material: stopped.material }
            : {}),
        ...(sourceSurfaceContact ? { sourceSurfaceContact } : {}),
        ...(discharged ? { discharge: false } : {}),
      };
      frame('projectile', visual);
      discharged = true;
      if (bounce) {
        frame('impact', visual);
        origin = { ...end };
        sourceBodyKey = null;
        progress = segment.toDistance;
        sourceSurfaceContact = surfaceContact(bounce);
      } else {
        waiting = true;
        break;
      }
    }
  };
  projectile();
  return (collision) => {
    if (collision) {
      const entry = observed[index];
      if (entry !== collision) {
        if (knownHealth.some((record) => record.body.hp < record.hp)) {
          recordBattleFrame(s, {
            unitId: source.id,
            action: pointShot ? 'firePoint' : 'fire',
            type: 'impact',
          });
        }
        for (const record of knownHealth) {
          record.hp = record.body.hp;
        }
        return;
      }
      const body = bodyFor(entry),
        injury = knownHealth.some((record) => record.body === body && record.body.hp < record.hp),
        redirected =
          entry.actualVictimId !== undefined &&
          (entry.actualVictimId !== entry.victimId || entry.actualVictimKind !== entry.victimKind);
      recordBattleFrame(s, {
        unitId: source.id,
        action: pointShot ? 'firePoint' : 'fire',
        type: 'impact',
        ...(!redirected ? { shotVisual: { ...visual, outcome: injury ? 'hit' : null } } : {}),
      });
      for (const record of knownHealth) {
        record.hp = record.body.hp;
      }
      origin = { ...entry.impact };
      sourceBodyKey = visual.bodyTargetKey ?? null;
      progress = distanceOf(entry);
      index++;
      waiting = false;
      sourceSurfaceContact = null;
      if (entry.continued !== false) {
        projectile();
      }
      return;
    }
    if (waiting) {
      frame('impact', visual);
      waiting = false;
    }
  };
}
// The resolved ray supplies presentation only. No second accuracy/damage draw
// is made, and neither the flight nor its timing enters a saved battle.
function presentKineticFlight(
  s,
  actor,
  destination,
  hitLocation,
  source,
  { pointShot, aimHit, destinationHeight, flightState, targetKind },
) {
  // This trail projects the observed scene's possible flight. Private material
  // and seeded body passage must not schedule public extra legs or shorten them.
  // Actual known injuries are recorded separately after the physical effects.
  const known = projectileFlight(
    knownFirearmScene(flightState),
    actor,
    destination,
    weaponFor(actor),
    hitLocation,
    { destinationHeight, targetKind },
  );
  const health = physicalBodies(s)
    .filter(({ body }) => playerObservedBody(s, body))
    .map(({ body }) => ({ body, hp: body.hp ?? 100 }));
  const muzzle = {
      ...positionOf(actor),
      tacticalLevel: tacticalLevel(actor),
      height: absoluteBodyHeight(s, actor, 'muzzle'),
    },
    terminal = known.terminal ?? {
      impact: known.impact ?? known.destination,
      termination: known.termination,
    };
  const distanceOf = (entry) =>
    entry.distance ?? Math.hypot(entry.impact.x - muzzle.x, entry.impact.y - muzzle.y);
  const segments = known.segments ?? [
    {
      source: muzzle,
      destination: terminal.impact,
      fromDistance: 0,
      toDistance: Math.hypot(terminal.impact.x - muzzle.x, terminal.impact.y - muzzle.y),
      trajectoryModel: known.trajectoryModel,
    },
  ];
  const stopped = known.obstacles?.find((entry) => entry.stopped),
    schedule = [];
  let discharged = false;
  for (const segment of segments) {
    const bodies = (known.bodyImpacts ?? []).filter(
      (entry) =>
        distanceOf(entry) > segment.fromDistance + 1e-8 &&
        distanceOf(entry) <= segment.toDistance + 1e-8,
    );
    const endpoints = bodies.map((entry) => ({
      point: entry.impact,
      distance: distanceOf(entry),
      outcome: null,
      bodyKey: `${entry.victimKind}:${entry.victimId}`,
    }));
    const last = endpoints.at(-1),
      bounce = known.ricochets?.find(
        (entry) => Math.abs(entry.distance - segment.toDistance) < 1e-8,
      );
    if (!last || Math.abs(last.distance - segment.toDistance) > 1e-8) {
      endpoints.push({
        point: segment.destination,
        distance: segment.toDistance,
        outcome: bounce
          ? 'cover'
          : terminal.termination === 'body'
            ? null
            : stopped
              ? 'cover'
              : 'miss',
      });
    }
    const sourceBounce = known.ricochets?.find(
      (entry) => Math.abs(entry.distance - segment.fromDistance) < 1e-8,
    );
    const surfaceContact = (entry) => ({
      sourceId: entry.sourceId,
      point: { ...entry.impact },
      normal: { ...entry.normal },
    });
    let origin = segment.source,
      sourceBodyKey = null,
      sourceSurfaceContact = sourceBounce ? surfaceContact(sourceBounce) : null;
    for (const endpoint of endpoints) {
      if (Math.hypot(endpoint.point.x - origin.x, endpoint.point.y - origin.y) < 1e-8) {
        continue;
      }
      const impactBounce =
        bounce && Math.abs(endpoint.distance - segment.toDistance) < 1e-8 ? bounce : null;
      const visual = {
        source: { ...origin },
        destination: { ...endpoint.point },
        impact: { ...endpoint.point },
        outcome: endpoint.outcome,
        pointShot,
        spread: false,
        aimHit,
        ...(endpoint.bodyKey ? { bodyTargetKey: endpoint.bodyKey } : {}),
        ...(sourceBodyKey ? { sourceBodyKey } : {}),
        ...(endpoint.outcome === 'cover'
          ? { material: impactBounce ? 'stone' : stopped?.material }
          : {}),
        ...(impactBounce ? { impactSurfaceContact: surfaceContact(impactBounce) } : {}),
        ...(sourceSurfaceContact ? { sourceSurfaceContact } : {}),
        ...(segment.trajectoryModel ? { trajectoryModel: segment.trajectoryModel } : {}),
        ...(discharged ? { discharge: false } : {}),
      };
      schedule.push({ visual, bodyKey: endpoint.bodyKey });
      discharged = true;
      origin = endpoint.point;
      sourceBodyKey = endpoint.bodyKey;
      sourceSurfaceContact = null;
    }
  }
  let cursor = 0,
    waiting = null,
    displayed = structuredClone(s);
  const frame = (type, visual, state = displayed) =>
    recordBattleFrame(state, {
      unitId: source.id,
      action: pointShot ? 'firePoint' : 'fire',
      type,
      ...(visual ? { shotVisual: visual } : {}),
    });
  const updateHealth = () => {
    for (const record of health) {
      record.hp = record.body.hp ?? 100;
    }
    displayed = structuredClone(s);
  };
  const changedHealth = () => health.some((record) => (record.body.hp ?? 100) < record.hp);
  const drain = () => {
    while (cursor < schedule.length) {
      waiting = schedule[cursor++];
      frame('projectile', waiting.visual);
      if (waiting.bodyKey) {
        return;
      }
      frame('impact', waiting.visual);
      waiting = null;
    }
  };
  const matches = (entry, collision) =>
    entry?.bodyKey === `${collision.victimKind ?? 'unit'}:${collision.victimId}` &&
    collision.impact &&
    ['x', 'y', 'height'].every(
      (k) => Math.abs(collision.impact[k] - entry.visual.impact[k]) < 1e-8,
    );
  drain();
  return (collision) => {
    if (collision) {
      // If an earlier projected body was not actually reached, drain it neutrally
      // from the last displayed state before publishing this later real injury.
      // Current physical HP must never first appear in a projectile frame.
      if (
        !matches(waiting, collision) &&
        schedule.slice(cursor).some((entry) => matches(entry, collision))
      ) {
        while (waiting && !matches(waiting, collision)) {
          frame('impact', waiting.visual);
          waiting = null;
          drain();
        }
      }
      if (matches(waiting, collision)) {
        const redirected =
          collision.actualVictimId !== undefined &&
          (collision.actualVictimId !== collision.victimId ||
            collision.actualVictimKind !== collision.victimKind);
        frame(
          'impact',
          redirected ? null : { ...waiting.visual, outcome: changedHealth() ? 'hit' : null },
          s,
        );
        updateHealth();
        waiting = null;
        drain();
      } else if (changedHealth()) {
        frame('impact', null, s);
        updateHealth();
      }
      return;
    }
    // A private stop may prevent an expected physical callback. Complete its
    // public projection without inventing injury, then drain the same tail.
    while (waiting || cursor < schedule.length) {
      if (waiting) {
        frame('impact', waiting.visual);
        waiting = null;
      }
      drain();
    }
    if (changedHealth()) {
      frame('impact', null, s);
      updateHealth();
    }
  };
}
function presentFirearmFlight(
  s,
  actor,
  destination,
  flight = null,
  hitLocation = 'torso',
  source = actor,
  {
    pointShot = false,
    spread = false,
    destinationHeight,
    aimHit = false,
    flightState = s,
    targetKind,
  } = {},
) {
  if (Array.isArray(flight?.bodyImpacts) && hasProjectileEnergy(weaponFor(actor))) {
    return presentKineticFlight(s, actor, destination, hitLocation, source, {
      pointShot,
      aimHit,
      destinationHeight,
      flightState,
      targetKind,
    });
  }
  if (Array.isArray(flight?.bodyImpacts)) {
    const bodyFor = (collision) =>
      (collision.victimKind === 'npc' ? (s.npcs ?? []) : s.units).find(
        (body) => body.id === collision.victimId,
      );
    const bodies = flight.bodyImpacts.map((collision) => ({ collision, body: bodyFor(collision) }));
    const knownBody = (body) => body && playerObservedBody(s, body);
    const observed = bodies.filter(({ body }) => knownBody(body));
    const knownHealth = [...s.units, ...(s.npcs ?? [])]
      .filter(knownBody)
      .map((body) => ({ body, hp: body.hp }));
    // Hidden bodies cannot provide a display endpoint, segment origin, or cue.
    // Their real force loss can still change a later observed body's injury.
    const hidden =
      bodies.some(({ body }) => body && !knownBody(body)) ||
      flight.obstacles.some((obstacle) => !observedProjectileObstacle(flightState, obstacle));
    const known = hidden
      ? projectileFlight(
          knownFirearmScene(flightState),
          actor,
          destination,
          weaponFor(actor),
          hitLocation,
          { destinationHeight, targetKind },
        )
      : flight;
    if (flight.segments || known.segments) {
      return presentReflectedFirearmFlight(s, actor, flight, known, source, {
        pointShot,
        aimHit,
        hidden,
      });
    }
    const terminal = known.terminal ?? {
      impact: known.impact ?? known.destination,
      termination: known.termination,
    };
    const obstacle = known.obstacles?.find((item) => item.stopped);
    const terminalOutcome = terminal.termination === 'body' ? null : obstacle ? 'cover' : 'miss';
    let origin = {
        ...positionOf(actor),
        tacticalLevel: tacticalLevel(actor),
        height: absoluteBodyHeight(s, actor, 'muzzle'),
      },
      sourceBodyKey = null,
      index = 0,
      discharged = false,
      waiting = false,
      visual;
    const samePoint = (a, b) =>
      a && b && ['x', 'y', 'height'].every((key) => Math.abs(a[key] - b[key]) < 1e-8);
    const projectile = () => {
      const collision = observed[index]?.collision;
      // With a concealed interception, stop the display segment at its next
      // known possible body contact, just as the ordinary segment would. The
      // projected contact supplies no injury, passage roll or hit cue.
      const previous = observed[index - 1]?.collision.fraction ?? -1;
      const projected =
        known.trajectoryModel && hidden && !collision
          ? known.bodyImpacts?.find((entry) => entry.fraction > previous)
          : null;
      const impact = collision?.impact ?? projected?.impact ?? terminal.impact;
      if (!impact || (discharged && samePoint(origin, impact))) {
        waiting = false;
        return;
      }
      visual = {
        source: { ...origin },
        destination: { ...impact },
        impact: { ...impact },
        outcome: collision ? 'hit' : projected ? null : terminalOutcome,
        pointShot,
        spread: false,
        aimHit,
        ...(collision || projected
          ? {
              bodyTargetKey: `${(collision ?? projected).victimKind ?? 'unit'}:${(collision ?? projected).victimId}`,
            }
          : {}),
        ...(sourceBodyKey ? { sourceBodyKey } : {}),
        ...(known.trajectoryModel ? { trajectoryModel: known.trajectoryModel } : {}),
        ...(!collision && !projected && terminalOutcome === 'cover' && obstacle?.material
          ? { material: obstacle.material }
          : {}),
        ...(discharged ? { discharge: false } : {}),
      };
      waiting = true;
      recordBattleFrame(s, {
        unitId: source.id,
        action: pointShot ? 'firePoint' : 'fire',
        type: 'projectile',
        shotVisual: visual,
      });
      discharged = true;
    };
    projectile();
    return (collision) => {
      if (collision) {
        const entry = observed[index];
        if (!entry || entry.collision !== collision) {
          // An existing bodyguard can take real damage for an unseen commander.
          // Show only that known injury, without the concealed ray intersection.
          if (knownHealth.some((record) => record.body.hp < record.hp)) {
            recordBattleFrame(s, {
              unitId: source.id,
              action: pointShot ? 'firePoint' : 'fire',
              type: 'impact',
            });
          }
          for (const record of knownHealth) {
            record.hp = record.body.hp;
          }
          return;
        }
        // An actual body contact that causes no injury cannot invent blood or a
        // reaction. The recorder independently admits any real known HP loss.
        const redirected =
          collision.actualVictimId !== undefined &&
          (collision.actualVictimId !== collision.victimId ||
            collision.actualVictimKind !== collision.victimKind);
        const injury = knownHealth.some(
          (record) => record.body === entry.body && record.body.hp < record.hp,
        );
        recordBattleFrame(s, {
          unitId: source.id,
          action: pointShot ? 'firePoint' : 'fire',
          type: 'impact',
          ...(!redirected ? { shotVisual: { ...visual, outcome: injury ? 'hit' : null } } : {}),
        });
        for (const record of knownHealth) {
          record.hp = record.body.hp;
        }
        origin = { ...collision.impact };
        sourceBodyKey = visual.bodyTargetKey ?? null;
        index++;
        waiting = false;
        projectile();
        return;
      }
      if (waiting) {
        recordBattleFrame(s, {
          unitId: source.id,
          action: pointShot ? 'firePoint' : 'fire',
          type: 'impact',
          shotVisual: visual,
        });
        waiting = false;
      }
    };
  }
  const victim = flight && flightVictim(s, flight),
    physicalObstacle = flight?.obstacles?.find((item) => item.stopped);
  const origin = {
    ...positionOf(actor),
    tacticalLevel: tacticalLevel(actor),
    height: absoluteBodyHeight(s, actor, 'muzzle'),
  };
  // An unseen interception must not shorten the displayed path at that person.
  // Resolve its fallback using observed bodies only, retaining a miss's typed
  // selected-body exclusion. This does not roll accuracy or apply any damage.
  const victimObserved = victim && playerObservedBody(s, victim);
  const knownFlight =
    victim && !victimObserved
      ? projectileFlight(
          {
            ...flightState,
            units: flightState.units.filter((body) => playerObservedBody(flightState, body)),
            npcs: (flightState.npcs ?? []).filter((body) => playerObservedBody(flightState, body)),
          },
          actor,
          destination,
          weaponFor(actor),
          hitLocation,
          { destinationHeight, targetKind },
        )
      : null;
  // A concealed body cannot remove the cue at a known wall reached by this
  // observed fallback. A known body is different: never invent its injury.
  const knownObstacle =
    knownFlight?.blocked &&
    knownFlight.impact &&
    teamCanSee(s, 'player', {
      ...knownFlight.impact,
      x: Math.round(knownFlight.impact.x),
      y: Math.round(knownFlight.impact.y),
    })
      ? knownFlight.obstacles.find((item) => item.stopped)
      : null;
  const obstacle = knownObstacle ?? physicalObstacle;
  const end = knownFlight?.impact ??
    flight?.destination ?? {
      ...positionOf(destination),
      tacticalLevel: tacticalLevel(destination),
      height: destinationHeight ?? absoluteBodyHeight(s, destination, hitLocation),
    };
  const fraction = obstacle?.fraction ?? 1;
  const impact = knownObstacle
    ? knownFlight.impact
    : (flight?.impact ??
      (victim
        ? {
            ...positionOf(victim),
            tacticalLevel: tacticalLevel(victim),
            height: absoluteBodyHeight(s, victim, flight.hitLocation),
          }
        : obstacle
          ? {
              x: origin.x + (end.x - origin.x) * fraction,
              y: origin.y + (end.y - origin.y) * fraction,
              tacticalLevel: tacticalLevel(obstacle),
              height: origin.height + (end.height - origin.height) * fraction,
            }
          : { ...end }));
  const shotVisual = {
    source: origin,
    destination: end,
    impact,
    outcome: spread
      ? 'pellets'
      : knownObstacle
        ? 'cover'
        : victim
          ? 'hit'
          : obstacle
            ? 'cover'
            : 'miss',
    material: obstacle?.material,
    pointShot,
    spread,
    aimHit,
    ...(victim && !knownObstacle
      ? { victimId: victim.id, victimKind: flight.victimKind ?? 'unit', victimObserved }
      : {}),
  };
  const event = { unitId: source.id, action: pointShot ? 'firePoint' : 'fire', shotVisual };
  recordBattleFrame(s, { ...event, type: 'projectile' });
  return () => recordBattleFrame(s, { ...event, type: 'impact' });
}
function shotLoadFireImpact(
  s,
  attacker,
  target,
  aim,
  hitLocation,
  source = attacker,
  preparedAccuracy,
  preparedIntent,
  { pointShot = false } = {},
) {
  const weapon = weaponFor(attacker),
    point = preparedIntent?.point ?? { ...target },
    height = preparedIntent?.destinationHeight ?? absoluteBodyHeight(s, point, hitLocation);
  const intended = preparedIntent
    ? preparedIntent.intended
    : pointShot
      ? intendedCivilian(s, source, point)
      : target;
  const accuracy =
      preparedAccuracy ?? shotAccuracy(s, attacker, point, aim, hitLocation, pointShot),
    hit = random(s) * 100 < accuracy;
  const destination = hit ? point : { ...point, ...scatteredShotDestination(s, attacker, point) },
    amount = weapon.damage * (0.8 + random(s) * 0.4);
  // All pellets share this discharge's geometry. A body killed by the first
  // accumulated injury cannot disappear from other simultaneously fired rays.
  const flight = shotLoadFlight(s, attacker, destination, weapon, hitLocation, {
    destinationHeight: height,
    resolveBody: (entry) => random(s) * 100 < entry.penetrationChance,
  });
  const finishFlight = presentFirearmFlight(s, attacker, destination, null, hitLocation, source, {
    pointShot,
    spread: true,
    destinationHeight: height,
  });
  const groups = new Map(),
    eligible = new Set(
      s.units
        .filter(
          (u) =>
            fieldCapable(u) &&
            !u.unconscious &&
            !u.routed &&
            !u.surrendered &&
            u.side !== source.side,
        )
        .map((u) => u.id),
    );
  for (const entry of flight.bodyImpacts) {
    const key = `${entry.victimKind}:${entry.victimId}:${entry.hitLocation}`,
      force = penetratingFirearmDamage(
        amount * entry.weight,
        entry,
        undefined,
        weapon,
        entry.weight,
      );
    const group = groups.get(key) ?? { entry, amount: 0 };
    group.amount += force;
    groups.set(key, group);
  }
  const learned = new Set(),
    contacted = new Set(),
    beforeHealth = new Map(s.units.map((unit) => [unit.id, unit.hp]));
  for (const { entry, amount: force } of [...groups.values()].sort(
    (a, b) => a.entry.fraction - b.entry.fraction || a.entry.pelletIndex - b.entry.pelletIndex,
  )) {
    const victim = flightVictim(s, entry);
    if (!victim) {
      continue;
    }
    const key = `${entry.victimKind}:${entry.victimId}`;
    if (
      victim.hp <= 0 ||
      shotLocationEffects(entry.hitLocation, force * COMBAT_BALANCE.firearmDamageMultiplier, victim)
        .damage === 0
    ) {
      contacted.add(key);
      continue;
    }
    const before = new Map(s.units.map((u) => [u.id, u.hp]));
    const actual = physicalImpact(s, victim, force, source, {
      hitLocation: entry.hitLocation,
      report: observedBody(s, victim),
      intentional: victim === intended,
      excludedBodyguards: contacted,
      practiceImpact: false,
    });
    contacted.add(key);
    if (actual) {
      contacted.add(`${isCivilianBody(s, actual) ? 'npc' : 'unit'}:${actual.id}`);
    }
    if (
      actual &&
      !isCivilianBody(s, actual) &&
      eligible.has(actual.id) &&
      actual.hp < before.get(actual.id)
    ) {
      learned.add(actual.id);
    }
  }
  for (let practiceIndex = 0; practiceIndex < learned.size; practiceIndex++) {
    practice(source, 'marksmanship', 2);
  }
  sayObserved(
    s,
    [source],
    `${source.name} dispara una carga de perdigones con ${weapon.name}.`,
    `${source.name} dispara.`,
  );
  finishFlight();
  const damagedBodies = new Set(
    s.units.filter((unit) => unit.hp < beforeHealth.get(unit.id)).map((unit) => `unit:${unit.id}`),
  );
  firearmNearMissFeedback(s, { attacker, source, weapon, flight, damagedBodies });
}
function firearmNearMissFeedback(s, details) {
  recordFirearmNearMissFeedback(s, { ...details, discharged: true }, (nearMissIds) =>
    recordBattleFrame(s, { type: 'impact', nearMissIds }),
  );
}
function directedFireImpact(s, u, target, hitLocation, hit, source = u, preparedIntent = null) {
  const aimPoint = preparedIntent?.point ?? target,
    w = weaponFor(u),
    end = hit ? aimPoint : scatteredShotDestination(s, u, aimPoint);
  // A failed accuracy roll must remain a miss of the selected soldier. The
  // cell-wide approximation still checks every other body along that miss.
  const targetKind = isCivilianBody(s, target) ? 'npc' : 'unit';
  const flightState = hit
    ? s
    : {
        ...s,
        units: s.units.filter((v) => targetKind !== 'unit' || v.id !== target.id),
        npcs: (s.npcs ?? []).filter((v) => targetKind !== 'npc' || v.id !== target.id),
      };
  const destination = { ...end, tacticalLevel: tacticalLevel(aimPoint) },
    options = {
      destinationHeight: preparedIntent
        ? preparedIntent.destinationHeight
        : absoluteBodyHeight(s, target, hitLocation),
      targetKind,
    };
  const forecast = projectileFlight(flightState, u, destination, w, hitLocation, options),
    victim = flightVictim(s, forecast);
  // Keep the established damage draw for aimed hits, including blocked ones.
  const amount = hit || victim ? w.damage * (0.8 + random(s) * 0.4) : 0;
  const flight = victim
    ? projectileFlight(flightState, u, destination, w, hitLocation, {
        ...options,
        resolveBody: (entry) => random(s) * 100 < entry.penetrationChance,
      })
    : forecast;
  const finishFlight = presentFirearmFlight(s, u, destination, flight, hitLocation, source, {
    ...options,
    aimHit: hit,
    flightState,
  });
  if (
    flight.blocked &&
    flight.obstacles.some(
      (obstacle) => obstacle.stopped && observedProjectileObstacle(flightState, obstacle),
    )
  ) {
    if (journalVisible(s, target)) {
      say(s, 'La cobertura detiene el disparo.');
    }
  }
  const damagedBodies = applyFirearmBodyImpacts(s, flight, amount, source, finishFlight, {
    intended: target,
    weapon: w,
  });
  finishFlight();
  practiceFirearmNearMiss(s, {
    attacker: u,
    target,
    weapon: w,
    flight,
    hit,
    discharged: true,
    source,
    damagedBodies,
  });
  firearmNearMissFeedback(s, { attacker: u, source, weapon: w, flight, damagedBodies });
}
function applyFirearmBodyImpacts(
  s,
  flight,
  amount,
  source,
  finishFlight,
  { intended = null, observeOnly = false, weapon = null } = {},
) {
  const entries = flight.bodyImpacts ?? (!flight.blocked && flight.victimId ? [flight] : []),
    processed = new Set(),
    damagedBodies = new Set();
  const beforeHealth = new Map(
    physicalBodies(s).map(({ body, kind }) => [`${kind}:${body.id}`, body.hp ?? 100]),
  );
  const knownBodies = new Set(
    physicalBodies(s)
      .filter(({ body }) => observedBody(s, body))
      .map(({ body, kind }) => `${kind}:${body.id}`),
  );
  let knownPassage = false;
  for (const entry of entries) {
    const victim = flightVictim(s, entry),
      key = `${entry.victimKind ?? 'unit'}:${entry.victimId}`;
    if (!victim || processed.has(key)) {
      finishFlight(entry);
      continue;
    }
    if (
      entry.coverDamageFactor < 1 &&
      observedBody(s, victim) &&
      flight.obstacles.some(
        (obstacle) =>
          obstacle.fraction <= entry.fraction && observedProjectileObstacle(s, obstacle),
      )
    ) {
      say(s, 'El disparo atraviesa la cobertura y pierde fuerza.');
    }
    if (entry.bodyDamageReduction > 0 && knownPassage && knownBodies.has(key)) {
      sayPublic(s, 'La bala atraviesa un cuerpo y llega con menos fuerza.');
    }
    const injury = penetratingFirearmDamage(amount, entry, undefined, weapon);
    if (
      hasProjectileEnergy(weapon) &&
      shotLocationEffects(
        entry.hitLocation,
        injury * COMBAT_BALANCE.firearmDamageMultiplier,
        victim,
      ).damage === 0
    ) {
      processed.add(key);
      finishFlight(entry);
      continue;
    }
    const actual = physicalImpact(s, victim, injury, source, {
      hitLocation: entry.hitLocation,
      report: !observeOnly || observedBody(s, victim),
      intentional: victim === intended,
      excludedBodyguards: processed,
    });
    processed.add(key);
    if (actual) {
      const actualKind = isCivilianBody(s, actual) ? 'npc' : 'unit',
        actualKey = `${actualKind}:${actual.id}`;
      processed.add(actualKey);
      if (actual.hp < beforeHealth.get(actualKey)) {
        damagedBodies.add(actualKey);
      }
      if (actual !== victim) {
        entry.actualVictimId = actual.id;
        entry.actualVictimKind = actualKind;
      }
      if (entry.continued && (knownBodies.has(key) || knownBodies.has(actualKey))) {
        knownPassage = true;
      }
    }
    finishFlight(entry);
  }
  return damagedBodies;
}
function checkEnd(state) {
  for (const unit of state.units) {
    refreshCondition(unit);
  }
  const outcome = combatOutcomePolicy.evaluate(
    state.units.map((unit) => ({
      side: unit.side,
      health: unit.hp,
      departed: Boolean(unit.departure),
      fled: Boolean(unit.fled),
      surrendered: Boolean(unit.surrendered),
    })),
  );
  if (outcome === CombatOutcome.Active) {
    return;
  }
  if (outcome === CombatOutcome.Victory) {
    state.sectorCleared = true;
    if (state.mode === 'exploration') {
      return;
    }
    if (state.status !== CombatOutcome.Victory) {
      sayPublic(state, '¡Victoria! El enemigo quedó fuera de combate.');
    }
    changeCombat(state, (combat) => combat.finish(CombatOutcome.Victory));
  } else {
    if (state.status !== outcome) {
      sayPublic(
        state,
        outcome === CombatOutcome.Retreat
          ? 'La última fuerza capaz salió del sector.'
          : 'La escuadra quedó fuera de combate.',
      );
    }
    const session = readSectorSession(state);
    session.conclude(outcome);
    writeSectorSession(state, session);
  }
  delete state.interrupt;
  delete state.enemyTurn;
  delete state.reactionStack;
  delete state.alliedTurn;
}
function rout(s, u, report = true) {
  if (u.routed || !onField(u) || holdMorale(s, u)) {
    return;
  }
  lowerWeapon(u);
  u.routed = true;
  u.fled = false;
  u.fleePath = [];
  u.braced = false;
  u.overwatch = false;
  if (!u.weaponDropped && (WEAPONS[u.weapon] || BLADES[u.weapon] || typeof u.weapon === 'object')) {
    u.weaponDropped = true;
    u.droppedWeapon = typeof u.weapon === 'object' ? u.weapon.id : u.weapon;
    s.droppedWeapons ??= [];
    s.droppedWeapons.push({
      unitId: u.id,
      ...positionOf(u),
      weapon: u.droppedWeapon,
      ...(u.ammunitionChoice !== undefined ? { ammunitionChoice: u.ammunitionChoice } : {}),
      weight: contentWeaponOf(u)?.weight ?? u.weaponMetadata?.weight ?? weaponItemWeight(u.weapon),
      ...(u.weaponMetadata ? { weaponMetadata: structuredClone(u.weaponMetadata) } : {}),
      loaded: u.loaded,
      ...(u.reloadProgress ? { reloadProgress: u.reloadProgress } : {}),
      condition: u.condition,
      ...(u.jammed ? { jammed: true } : {}),
      ...(u.weaponInstanceId ? { instanceId: u.weaponInstanceId } : {}),
      ...(u.weaponFittings?.bayonet ? { fittings: structuredClone(u.weaponFittings) } : {}),
      ...(u.weaponFittingPattern != null ? { fittingPattern: u.weaponFittingPattern } : {}),
    });
    u.loaded = 0;
    delete u.reloadProgress;
    u.weaponFittings = {};
    u.weaponFittingPattern = null;
    delete u.weaponInstanceId;
    delete u.weaponMetadata;
    delete u.contentWeapon;
    delete u.ammunitionChoice;
  }
  if (report) {
    sayObserved(
      s,
      [u],
      `${u.name} pierde la disciplina y abandona su arma. Intentará alcanzar una salida en su turno.`,
      `${u.name} abandona su arma y huye.`,
    );
  }
}
function wearBayonet(unit) {
  const fitting = fixedBayonetFor(unit);
  if (fitting) {
    fitting.condition = Math.max(0, fitting.condition - 1);
    if (fitting.condition === 0) {
      unit.braced = false;
    }
  }
}
function wearMeleeBlade(unit) {
  const slot = looseBladeSlot(unit);
  if (slot) {
    const key = slot === 'blade' ? 'bladeCondition' : 'condition';
    if ((unit[key] ?? 100) > LOOSE_BLADE_USABLE) {
      unit[key] = Math.max(LOOSE_BLADE_USABLE, (unit[key] ?? 100) - 1);
    }
  } else {
    wearBayonet(unit);
  }
}
// Record the paid contact posture before the existing impact changes a body.
// The recorder admits only known actors/targets and does not resolve an attack.
function presentMeleeContact(s, attacker, target, action = 'melee') {
  const event = {
    unitId: attacker.id,
    action,
    meleeStyle: fixedBayonetFor(attacker) ? 'bayonet' : 'normal',
    ...(target
      ? { targetId: target.id, ...(isCivilianBody(s, target) ? { targetKind: 'npc' } : {}) }
      : {}),
  };
  recordBattleFrame(s, { ...event, type: 'contact' });
  return () => recordBattleFrame(s, { ...event, type: 'impact' });
}
function meleeStrike(s, attacker, target, amount, { counter = true, action = 'melee' } = {}) {
  const completed = meleeAttackResults.get(s) ?? new Set();
  completed.add(attacker.id);
  meleeAttackResults.set(s, completed);
  const finishContact = presentMeleeContact(s, attacker, target, action);
  const blade = bladeFor(attacker),
    defense = bladeFor(target);
  if (isCivilianBody(s, target)) {
    if (looseBladeSlot(attacker)) {
      wearMeleeBlade(attacker);
    }
    physicalImpact(s, target, amount, attacker, {
      projectile: false,
      kind: 'melee',
      intentional: true,
    });
    finishContact();
    return;
  }
  wearMeleeBlade(attacker);
  const exchange = new MeleeExchange(amount),
    defender = participantOf(target);
  const defenseResult = exchange.defend(defender, {
    canParry: defense.usable !== false && [1809, 1810].includes(defense.id),
    alreadyParried: target.parryTurn === s.turn,
    protectedFromBlow: (defense.usable !== false && defense.id === 1813) || hasPoncho(target),
  });
  writeParticipant(target, defender);
  if (defenseResult.parried) {
    target.parryTurn = s.turn;
    sayObserved(s, [target], `${target.name} desvía parte del golpe con su sable.`);
  }
  damage(s, target, defenseResult.damage, attacker);
  if (alive(target)) {
    if ([1809, 1810].includes(blade.id)) {
      target.bleeding = Math.min(10, target.bleeding + MeleeRules.SabreBleeding);
    }
    if (blade.id === 1812) {
      lowerWeapon(target);
      target.knockedDown = true;
      target.stance = 'prone';
      target.mounted = false;
      loseParticipantActionPoints(target, MeleeRules.LanceBalanceLoss);
      sayObserved(s, [target], `${target.name} cae derribado por la lanza.`);
    }
  }
  finishContact();
  const counterParticipant = participantOf(target),
    counterattack = exchange.counterattack(counterParticipant, {
      enabled: counter,
      defenderCapable: alive(target),
      attackerCapable: alive(attacker),
      usableWeapon: defense.usable !== false,
      upright: target.stance !== 'prone' && !target.knockedDown,
      trained: defense.id === 1813 || hasCharacterAbility(target, 'counterattack'),
      alreadyCountered: target.counterTurn === s.turn,
      withinReach: contactDistance(target, attacker) <= defense.reach,
      cost: defense.ap,
      damage: defense.damage,
    });
  if (counterattack) {
    writeParticipant(target, counterParticipant);
    lowerWeapon(target);
    target.counterTurn = s.turn;
    sayObserved(s, [target], `${target.name} responde con un contragolpe.`);
    const finishCounter = presentMeleeContact(s, target, attacker);
    wearMeleeBlade(target);
    damage(s, attacker, counterattack.damage, target);
    finishCounter();
  }
}
function interceptCharge(s, mover, target) {
  const blade = fixedBayonetProfile(target);
  if (
    !alive(target) ||
    target.stance === 'prone' ||
    target.knockedDown ||
    !target.braced ||
    target.braceTurn === s.turn ||
    !blade ||
    target.ap < 16 ||
    contactDistance(mover, target) > 2 ||
    !hasLineOfSight(s, target, mover)
  ) {
    return;
  }
  target.braceTurn = s.turn;
  spendParticipantActionPoints(target, 16);
  sayObserved(s, [target], `${target.name} recibe la carga con la bayoneta fijada.`);
  const finishContact = presentMeleeContact(s, target, mover);
  wearBayonet(target);
  damage(s, mover, blade.damage, target);
  finishContact();
}
function damage(
  s,
  target,
  amount,
  source,
  projectile = false,
  hitLocation = 'torso',
  extraBreath = 0,
  report = true,
  excludedBodyguards = null,
) {
  if (isCivilianBody(s, target)) {
    return physicalImpact(s, target, amount, source, {
      projectile,
      hitLocation,
      extraBreath,
      report,
      intentional: true,
    });
  }
  if (
    projectile &&
    (hasCharacterAbility(target, 'protected_commander') || (target.leadership || 0) >= 90)
  ) {
    const guard = s.units.find(
      (v) =>
        !excludedBodyguards?.has(`unit:${v.id}`) &&
        hasCharacterAbility(v, 'bodyguard') &&
        v.side === target.side &&
        v.id !== target.id &&
        alive(v) &&
        v.hp > 25 &&
        v.ap >= 8 &&
        v.interceptTurn !== s.turn &&
        contactDistance(v, target) <= 1.5 &&
        hasLineOfSight(s, v, target) &&
        (sameCell(v, target) || Number.isFinite(movementStepCost(s, v, v, target))),
    );
    if (guard) {
      spendParticipantActionPoints(guard, 8);
      guard.interceptTurn = s.turn;
      if (report) {
        sayObserved(
          s,
          [guard, target],
          `${guard.name} se interpone para proteger a ${target.name}.`,
        );
      }
      target = guard;
    }
  }
  const grief = captureObservedCompanionGrief(s, target);
  report = report && (projectile ? observedBody(s, target) : journalVisible(s, target));
  const sourceKnown = journalVisible(s, source);
  const creditEligible =
    target.hp >= CRITICAL_HEALTH &&
    !target.unconscious &&
    !target.routed &&
    !target.surrendered &&
    !target.departure;
  const impact = shotLocationEffects(
    projectile ? hitLocation : 'torso',
    Math.max(0, amount),
    target,
  );
  const injury = new CombatInjury(impact, extraBreath).inflict({
    health: {
      current: target.hp,
      maximum: target.maxHp ?? 100,
      bleeding: target.bleeding ?? 0,
      bandaged: Math.min(target.bandaged ?? 0, (target.maxHp ?? 100) - target.hp),
    },
    energy: target.energy ?? 100,
    shock: target.shock ?? 0,
    morale: target.morale,
  });
  const loss = injury.healthLost;
  target.hp = injury.condition.health.current;
  target.bleeding = injury.condition.health.bleeding;
  target.bandaged = injury.condition.health.bandaged;
  target.energy = injury.condition.energy;
  target.shock = injury.condition.shock;
  target.morale = injury.condition.morale;
  const garmentWear = regionalGarmentWear(target, projectile ? hitLocation : 'torso', loss);
  if (garmentWear) {
    target[garmentWear.slot] = garmentWear.garment;
  }
  recordMilitiaHit(s, source, target, creditEligible, loss);
  if (projectile) {
    target.lastHitLocation = hitLocation;
    if (impact.balanceLoss) {
      loseParticipantActionPoints(target, impact.balanceLoss);
    }
    if (impact.knockedDown) {
      target.knockedDown = true;
      target.stance = 'prone';
      target.movementMode = 'prone';
      target.mounted = false;
      if (report) {
        sayPublic(s, `${target.name} cae por el impacto en las piernas.`);
      }
    }
  }
  refreshCondition(target);
  if (report) {
    sayPublic(
      s,
      `${sourceKnown ? source.name + ' hiere a' : 'Un ataque alcanza a'} ${target.name}${projectile && hitLocation !== 'torso' ? ` (${getHitLocationProfile(hitLocation).label.toLowerCase()})` : ''}: ${impact.damage} de daño.`,
    );
  }
  if (target.hp === 0) {
    if (report) {
      sayPublic(s, `${target.name} cayó en combate.`);
    }
    for (const u of s.units.filter((u) => u.side === target.side && alive(u))) {
      u.morale = Math.max(0, u.morale - 18);
    }
  }
  reportCompanionGrief(s, grief);
  holdMorale(s, target);
  if (alive(target) && target.morale < 15) {
    rout(s, target, report);
  }
  return target;
}
// An interrupt grants control, not a new AP budget. Normal orders remain usable.
export function interruptAvailable(s, u) {
  if (s.deployment) {
    return false;
  }
  return Boolean(
    u &&
    u.side === 'player' &&
    alive(u) &&
    s.status === 'active' &&
    (s.phase === 'player' ||
      (s.phase === 'interrupt' && s.interrupt && readReactionWindow(s.interrupt).allows(u.id))),
  );
}
// Capture only what each opponent knew before this action. The snapshot is
// transient: save files retain anonymous noise reports, never sound source IDs.
function reactionObservation(s, actor) {
  return {
    mode: s.mode,
    x: actor.x,
    y: actor.y,
    tacticalLevel: tacticalLevel(actor),
    listeners: new Map(
      s.units
        .filter((u) => u.side !== actor.side && alive(u))
        .map((u) => [u.id, { seen: canSee(s, u, actor), noise: u.lastHeardNoise }]),
    ),
  };
}
function reactionFire(s, actor, before) {
  // Contact starts a new combat window. The exploration step that revealed
  // it is already paid in elapsed time; it must not also start a reaction turn.
  if (s.mode !== 'combat' || s.status !== 'active' || !alive(actor) || before?.mode !== 'combat') {
    return false;
  }
  const moved =
    before.crossing === true ||
    before.x !== actor.x ||
    before.y !== actor.y ||
    !sameSurface(before, actor);
  const observers = s.units
    .filter((unit) => unit.side !== actor.side)
    .map((unit) => {
      const prior = before.listeners.get(unit.id),
        noise = unit.lastHeardNoise;
      return {
        characterId: unit.id,
        capable: alive(unit),
        knockedDown: Boolean(unit.knockedDown),
        alreadyReacted: unit.reactionTurn === s.turn,
        actionPoints: unit.ap,
        overwatchEnabled: unit.overwatch !== false,
        playerControlled: unit.side === 'player',
        initiative: interruptInitiative(s, unit),
        seesActor: canSee(s, unit, actor),
        sawActorBefore: Boolean(prior?.seen),
        newSound: Boolean(
          noise &&
          noise !== prior?.noise &&
          (!prior?.noise ||
            ['x', 'y', 'kind', 'turn'].some((key) => noise[key] !== prior.noise[key])),
        ),
        distance: dist(unit, actor),
        tacticalCommand: Boolean(nearby(s, unit, 'tactical_command', 4)),
        strategicCommand: Boolean(nearby(s, unit, 'strategic_command', 6)),
      };
    });
  const qualified = reactionPolicy
    .qualifiedObservers(observers, { initiative: interruptInitiative(s, actor), moved })
    .map((id) => s.units.find((unit) => unit.id === id));
  if (!qualified.length) {
    return false;
  }
  if (actor.side === 'enemy') {
    if (s.phase !== 'enemy' || (!s.enemyTurn && !s.reactionStack?.length)) {
      return false;
    }
    for (const u of qualified) {
      u.reactionTurn = s.turn;
    }
    setCombatPhase(s, CombatPhase.Interrupt);
    s.interrupt = reactionWindowSnapshot(
      ReactionWindow.open(
        qualified.map((unit) => unit.id),
        actor.id,
        s.reactionStack?.length ? ReactionReturn.Reaction : ReactionReturn.EnemyTurn,
      ),
    );
    sayPublic(
      s,
      `¡Interrupción! ${qualified.map((u) => u.name).join(', ')} ${qualified.length === 1 ? 'puede' : 'pueden'} actuar con sus PA restantes.`,
    );
  } else {
    if (!['player', 'interrupt'].includes(s.phase)) {
      return false;
    }
    for (const u of qualified) {
      u.reactionTurn = s.turn;
    }
    const reactions = readReactionStack(s);
    reactions.suspend(
      qualified.map((unit) => unit.id),
      s.phase,
      s.interrupt ? readReactionWindow(s.interrupt) : undefined,
    );
    writeReactionStack(s, reactions);
    setCombatPhase(s, CombatPhase.Enemy);
    delete s.interrupt;
    const seen = qualified.filter((u) => journalVisible(s, u));
    say(
      s,
      seen.length
        ? `${seen.map((u) => u.name).join(', ')} ${seen.length === 1 ? 'interrumpe' : 'interrumpen'} con sus PA restantes.`
        : 'El enemigo interrumpe.',
    );
    recordPublicCombatMessage(s, 'El enemigo interrumpe.');
  }
  return true;
}

function replaceUnit(unit, next) {
  for (const key of Object.keys(unit)) {
    if (!Object.hasOwn(next, key)) {
      delete unit[key];
    }
  }
  Object.assign(unit, next);
}
function inventoryOrderReason(s, u, pa) {
  const window =
    u?.side === 'enemy'
      ? s.phase === 'enemy' && s.status === 'active' && alive(u)
      : interruptAvailable(s, u);
  if (!window || u.knockedDown) {
    return 'El soldado no puede manejar equipo ahora.';
  }
  if (s.mode !== 'exploration' && u.ap < pa) {
    return `Faltan ${formatAP(pa)} PA para manejar el equipo.`;
  }
  return null;
}
export function grenadeThrowPreview(s, u, target, options = {}) {
  const costs = u
    ? grenadeThrowCosts(u, target)
    : { total: 0, stance: 0, turn: 0, attack: 0, aim: 0, aimLevel: 0, energy: 0 };
  const grenade = heldGrenade(u),
    range = u ? grenadeThrowRange(u, grenade) : { maximum: 0 };
  let reason = inventoryOrderReason(s, u, costs.total),
    flight = null;
  if (!reason && !grenade) {
    reason = 'Prepará una granada en la mano principal.';
  }
  if (!reason && grenade.record.condition <= 0) {
    reason = 'Esta granada está inutilizada.';
  }
  if (!reason && grenade.record.condition < 100 && (s.groundItems?.length ?? 0) >= 2000) {
    reason = 'No queda espacio en el sector para conservar una granada fallida.';
  }
  if (!reason && u.mounted) {
    reason = 'Desmontá antes de lanzar la granada.';
  }
  if (
    !reason &&
    (!Number.isInteger(target?.x) || !Number.isInteger(target?.y) || !surfaceAt(s, target))
  ) {
    reason = 'Seleccioná una superficie del mapa.';
  }
  if (!reason && (options.targetId !== undefined || options.hitLocation !== undefined)) {
    reason = 'La granada se lanza a una casilla, sin elegir una zona del cuerpo.';
  }
  if (!reason && sameCell(u, target)) {
    reason = 'Seleccioná otra casilla para lanzar la granada.';
  }
  const distance = u && target && surfaceAt(s, target) ? spaceDistance(s, u, target) : Infinity;
  if (!reason && distance > range.maximum) {
    reason = 'Fuera del alcance de la granada.';
  }
  if (!reason) {
    flight = grenadeFlight(s, u, target);
    if (!flight.landing || flight.impact.kind === 'invalid') {
      reason = 'No hay una trayectoria válida para la granada.';
    }
  }
  // No enemy data or hidden civilian positions enter the public preview.
  const friendlyRisk = Boolean(
    flight?.landing &&
    [
      ...s.units.filter((v) => v.side === u.side && onField(v) && !v.fled),
      ...(s.npcs ?? []).filter(
        (v) => (v.hp ?? 100) > 0 && !v.departure && !v.fled && canSee(s, u, v),
      ),
    ].some((v) => grenadeBlastExposure(s, flight.landing, v, GRENADE_THROW.radius).multiplier > 0),
  );
  return {
    valid: !reason,
    reason,
    pa: costs.total,
    aim: 0,
    chance: reason ? 0 : grenadeThrowChance(u, distance, grenade),
    costs,
    range,
    flight,
    blastRadius: GRENADE_THROW.radius,
    friendlyRisk,
  };
}
const grenadeThrowVisuals = new WeakMap();
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} before
 * @param {import('./public/compatibility-types.ts').BattleSnapshot} after
 * @returns {import('./public/compatibility-types.ts').GrenadePresentation | null} */
export function getGrenadeThrowVisual(before, after) {
  const visual = grenadeThrowVisuals.get(after);
  return before !== after && visual ? structuredClone(visual) : null;
}
function grenadeScatter(s, u, point, range) {
  const radius = grenadeScatterRadius(dist(u, point)),
    candidates = [];
  for (let y = point.y - radius; y <= point.y + radius; y++) {
    for (let x = point.x - radius; x <= point.x + radius; x++) {
      const cell = { x, y, tacticalLevel: tacticalLevel(point) };
      if (
        !sameCell(cell, point) &&
        surfaceAt(s, cell) &&
        spaceDistance(s, u, cell) <= range.maximum
      ) {
        candidates.push(cell);
      }
    }
  }
  return candidates.length ? candidates[Math.floor(random(s) * candidates.length)] : point;
}
function grenadeBlast(s, source, origin, intended) {
  const notifyCivilians = emitNoise(s, source, 'explosion', origin, { deferCivilians: true });
  // Routed, surrendered and unconscious bodies remain physically exposed.
  // A departed or dead body cannot take another hit or earn combat credit.
  for (const victim of s.units.filter((v) => onField(v) && !v.fled)) {
    const { multiplier } = grenadeBlastExposure(s, origin, victim, GRENADE_THROW.radius);
    if (multiplier <= 0) {
      continue;
    }
    const amount = GRENADE_THROW.damage * multiplier,
      breath = GRENADE_THROW.energyDamage * multiplier;
    const automaticBreath = Math.ceil(Math.min(victim.hp, Math.round(amount)) * 0.5);
    damage(
      s,
      victim,
      amount,
      source,
      false,
      'torso',
      Math.max(0, Math.round(breath) - automaticBreath),
    );
  }
  for (const npc of (s.npcs ?? []).filter((n) => (n.hp ?? 100) > 0 && !n.departure && !n.fled)) {
    const { multiplier } = grenadeBlastExposure(s, origin, npc, GRENADE_THROW.radius);
    if (multiplier <= 0) {
      continue;
    }
    const visible = teamCanSee(s, 'player', npc),
      publiclyObserved = playerObservedBody(s, npc);
    const objection = captureServiceObjection(s, npc, source, {
      intentional: npc === intended,
      canObserve: (actor, body) =>
        (actor === body || canSee(s, actor, body)) &&
        isInteriorVisible(s, body, new Set(s.revealedRooms ?? [])),
    });
    applyCivilianHarm(s, npc, {
      source,
      damage: Math.round(GRENADE_THROW.damage * multiplier),
      breathLoss: Math.round(GRENADE_THROW.energyDamage * multiplier),
      hitLocation: 'torso',
      kind: 'grenade',
      observed: visible,
      intentional: npc === intended,
    });
    for (const reaction of applyServiceObjection(s, objection)) {
      sayPublic(s, reaction.text);
    }
    if (visible) {
      const message = `${npc.name} ${npc.hp > 0 ? 'queda herido por la explosión.' : 'muere por la explosión.'}`;
      say(s, message);
      if (publiclyObserved) {
        recordPublicCombatMessage(s, message);
      }
    }
  }
  // Sound can make survivors take cover only after this blast is resolved.
  applyStructureBlast(s, origin, GRENADE_THROW.radius);
  notifyCivilians();
}
// The attack cursor can inspect only bodies already known to this side. Actual
// flight checks the complete roster after confirmation. Ground throws never
// acquire an occupant or a selectable body region from private state.
function knownKnifeFlight(s, u, point, hitLocation, options = {}) {
  const units = s.units.filter(
    (v) => v.side === u.side || (u.side === 'player' ? teamCanSee(s, u.side, v) : canSee(s, u, v)),
  );
  return knifeFlight(
    { ...s, units, npcs: knownCivilianBodies(s, u) },
    u,
    point,
    hitLocation,
    options,
  );
}
export function knifeThrowPreview(s, u, target, options = {}) {
  const costs = u
    ? knifeThrowCosts(u, target, options.aim)
    : { total: 0, aimLevel: 0, stance: 0, turn: 0, attack: 0, aim: 0, energy: 6 };
  const knife = heldThrowingKnife(u),
    range = u ? knifeThrowRange(u, knife) : { nominal: 0, maximum: 0 };
  const hitLocation = options.hitLocation ?? 'torso',
    pointShot = target?.id === undefined;
  let reason = inventoryOrderReason(s, u, costs.total),
    flight = null;
  if (!reason && !knife) {
    reason = 'Prepará el facón que querés lanzar en la mano.';
  }
  if (!reason && u.mounted) {
    reason = 'Desmontá antes de lanzar el facón.';
  }
  if (
    !reason &&
    (!Number.isInteger(target?.x) || !Number.isInteger(target?.y) || !surfaceAt(s, target))
  ) {
    reason = 'Seleccioná una superficie del mapa.';
  }
  if (!reason && sameCell(u, target)) {
    reason = 'Seleccioná otra casilla para lanzar el facón.';
  }
  if (!reason && !HIT_LOCATIONS.includes(hitLocation)) {
    reason = 'Seleccioná torso, cabeza o piernas.';
  }
  if (!reason && pointShot && hitLocation !== 'torso') {
    reason = 'El lanzamiento a una casilla apunta a una altura fija.';
  }
  if (!reason && !pointShot) {
    const actual = s.units.find((v) => v.id === target.id);
    if (!actual || !sameCell(actual, target) || actual.side === u.side || !targetable(actual)) {
      reason = 'Seleccioná un enemigo activo.';
    } else if (!(u.side === 'player' ? teamCanSee(s, u.side, actual) : canSee(s, u, actual))) {
      reason = 'El objetivo no está a la vista.';
    } else if (!shotLocationsFor(actual).includes(hitLocation)) {
      reason = 'Un objetivo cuerpo a tierra tiene una sola zona de tiro.';
    }
  }
  if (!reason && (u.energy ?? 100) < costs.energy) {
    reason = 'Falta energía para lanzar el facón.';
  }
  const distance = target && u && surfaceAt(s, target) ? spaceDistance(s, u, target) : Infinity;
  if (!reason && distance > range.maximum) {
    reason = 'Fuera del alcance del facón.';
  }
  const prepared = u ? { ...u, stance: 'standing', facing: costs.facing } : u;
  const point =
    pointShot && target ? { ...positionOf(target), stance: 'standing', mounted: false } : target;
  if (!reason) {
    flight = knownKnifeFlight(s, prepared, point, hitLocation);
    if (!flight.landing || flight.impact.kind === 'invalid') {
      reason = 'No hay una trayectoria válida para el facón.';
    }
  }
  const chance = reason ? 0 : knifeThrowChance(u, distance, costs.aimLevel, knife);
  return {
    valid: !reason,
    reason,
    pa: costs.total,
    aim: costs.aimLevel,
    chance:
      flight?.blocked ||
      flight?.victimKind === 'npc' ||
      (flight?.victimId && flight.victimId !== target?.id)
        ? 0
        : chance,
    hitLocation,
    range,
    flight,
    costs,
    pointShot,
  };
}
// One transient visual per returned state; it never enters a save or public
// state payload. Unseen actors are excluded from the displayed trajectory.
const knifeThrowVisuals = new WeakMap();
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} before
 * @param {import('./public/compatibility-types.ts').BattleSnapshot} after
 * @returns {import('./public/hud-types.ts').KnifeThrowReceipt | null} */
export function getKnifeThrowVisual(before, after) {
  const visual = knifeThrowVisuals.get(after);
  return visual && before !== after ? structuredClone(visual) : null;
}
export function pointFirePreview(s, u, point, aim = 0) {
  const level = clamp(Number.isFinite(aim) ? Math.floor(aim) : 0, 0, 4),
    costs = u ? actionCosts(s, u, point) : { fire: 0, aim: 0 },
    pa = costs.fire + level * costs.aim;
  let reason =
    !u ||
    !(u.side === 'enemy'
      ? s.phase === 'enemy' && alive(u) && s.status === 'active'
      : interruptAvailable(s, u)) ||
    u.knockedDown
      ? 'El soldado no puede disparar ahora.'
      : null;
  if (!reason && !hasFirearm(u)) {
    reason = 'Equipá un arma de fuego.';
  }
  if (!reason && !firearmServiceable(u)) {
    reason = BROKEN_FIREARM_REASON;
  }
  if (
    !reason &&
    (!Number.isInteger(point?.x) ||
      !Number.isInteger(point?.y) ||
      point.x < 0 ||
      point.y < 0 ||
      point.x >= s.width ||
      point.y >= s.height)
  ) {
    reason = 'Seleccioná una casilla del mapa.';
  }
  if (!reason && !surfaceAt(s, point)) {
    reason = 'Seleccioná una superficie del mapa.';
  }
  if (!reason && sameCell(point, u)) {
    reason = 'Seleccioná otra casilla para disparar.';
  }
  if (!reason && u.jammed) {
    reason = 'Cebá el arma antes de disparar.';
  }
  if (!reason && !(u.loaded > 0)) {
    reason = 'Recargá el arma.';
  }
  if (!reason && s.mode !== 'exploration' && u.ap < pa) {
    reason = 'PA insuficientes.';
  }
  // No occupancy, enemy attributes, cover or sight query: empty and unobserved
  // occupied coordinates have exactly the same public preflight.
  return { valid: !reason, reason, pa, aim: level };
}
function pointFireImpact(s, u, point, aim, source = u, preparedAccuracy, preparedIntent = null) {
  const w = weaponFor(u),
    accuracy =
      preparedAccuracy ?? shotAccuracy(s, u, { ...point, stance: 'standing' }, aim, 'torso', true),
    intended = preparedIntent ? preparedIntent.intended : intendedCivilian(s, source, point);
  if (isShotLoad(w)) {
    shotLoadFireImpact(
      s,
      u,
      { ...point, stance: 'standing', mounted: false },
      aim,
      'torso',
      source,
      accuracy,
      preparedIntent,
      { pointShot: true },
    );
    return;
  }
  let end = positionOf(point);
  if (random(s) * 100 >= accuracy) {
    end = scatteredShotDestination(s, u, point);
  }
  const destination = { ...end, tacticalLevel: tacticalLevel(point) },
    options = {
      destinationHeight: preparedIntent
        ? preparedIntent.destinationHeight
        : absoluteBodyHeight(s, { ...point, stance: 'standing', mounted: false }, 'torso'),
    };
  const forecast = pointProjectileFlight(s, u, destination, w, options),
    victim = flightVictim(s, forecast);
  const amount = victim ? w.damage * (0.8 + random(s) * 0.4) : 0;
  const flight = victim
    ? pointProjectileFlight(s, u, destination, w, {
        ...options,
        resolveBody: (entry) => random(s) * 100 < entry.penetrationChance,
      })
    : forecast;
  const finishFlight = presentFirearmFlight(
    s,
    u,
    { ...destination, stance: 'standing' },
    flight,
    'torso',
    source,
    { ...options, pointShot: true },
  );
  const damagedBodies = applyFirearmBodyImpacts(s, flight, amount, source, finishFlight, {
    intended,
    observeOnly: true,
    weapon: w,
  });
  finishFlight();
  firearmNearMissFeedback(s, { attacker: u, source, weapon: w, flight, damagedBodies });
}
/** @returns {import('./public/tactical-preview-types.ts').DropPreview} */
export function dropPreview(s, u, item, count = 1) {
  const pa = 4;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason && s.groundItems.length >= 2000) {
    reason = 'No queda espacio para otro objeto en el sector.';
  }
  if (!reason) {
    try {
      extractItemQuantity(u, item, count);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, kind: 'drop', chance: 100, reason, valid: !reason };
}
// Older callers address personal supplies by family; ownership still lives in
// the same finite pockets and physical stacks used by the equipment cursor.
function legacyActorReason(s, u, pa) {
  if (!u || u.side !== 'player' || u.militia || !alive(u) || u.fled || u.departure) {
    return 'Seleccioná un integrante de la escuadra que pueda actuar.';
  }
  return inventoryOrderReason(s, u, pa);
}
function adjacentRecipientReason(s, u, target) {
  if (
    !target ||
    target.id === u.id ||
    target.side !== u.side ||
    target.militia ||
    !alive(target) ||
    target.fled ||
    target.departure ||
    target.knockedDown ||
    target.entangled
  ) {
    return 'Elegí otro integrante consciente de la escuadra.';
  }
  if (!artilleryContact(s, u, target)) {
    return 'El compañero debe estar al lado, sin obstáculos entre ambos.';
  }
  return null;
}
function legacySupplyPlan(u, item, count, target = null) {
  if (!Number.isSafeInteger(count) || count < 1) {
    throw Error('La cantidad debe ser un número entero positivo.');
  }
  const family = item === 'ammo' ? ammoTypeFor(u) : item;
  if (count > (item === 'medkits' ? 1000000 : 100000)) {
    throw Error('Esa cantidad supera el límite de un bulto.');
  }
  let selections;
  if (Object.hasOwn(AMMO_TYPES, family ?? '')) {
    const type = AMMUNITION_FAMILIES[family].type;
    let remaining = count;
    selections = Object.entries(u.inventory ?? {})
      .filter(([, r]) => r?.kind === 'ammunition' && r.ammoType === type)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, r]) => {
        const amount = Math.min(remaining, r.count);
        remaining -= amount;
        return amount ? [{ item: `inventory:${key}`, count: amount }] : [];
      });
    if (remaining) {
      throw Error('No quedan suficientes cartuchos de ese tipo.');
    }
  } else {
    if (!Object.hasOwn(SUPPLY_ITEMS, item) || item === 'ammo') {
      throw Error('Elegí un suministro personal disponible.');
    }
    selections = [{ item, count }];
  }
  let source = u,
    receiver = target;
  const stacks = [];
  for (const selection of selections) {
    const extraction = extractItemQuantity(source, selection.item, selection.count);
    source = extraction.unit;
    stacks.push(extraction.stack);
    if (receiver) {
      receiver = applyItemQuantity(receiver, extraction.stack);
    }
  }
  return { source, target: receiver, stacks };
}
export function supplyDropPreview(s, u, item, count) {
  let reason = legacyActorReason(s, u, 4),
    plan;
  if (!reason && item === 'ammo') {
    reason = 'Seleccioná una pila o un tipo de munición para dejar.';
  }
  if (!reason) {
    try {
      plan = legacySupplyPlan(u, item, count);
      if (s.groundItems.length + plan.stacks.length > 2000) {
        reason = 'No queda espacio para otro objeto en el sector.';
      }
    } catch (error) {
      reason = error.message;
    }
  }
  return { reason, valid: !reason, pa: 4, seconds: s.mode === 'exploration' ? 1 : undefined };
}
export function supplyTransferPreview(s, u, target, item, count) {
  let reason = legacyActorReason(s, u, 4);
  if (!reason) {
    reason = adjacentRecipientReason(s, u, target);
  }
  if (!reason) {
    try {
      legacySupplyPlan(u, item, count, target);
    } catch (error) {
      reason = error.message;
    }
  }
  return { reason, valid: !reason, pa: 4, seconds: s.mode === 'exploration' ? 1 : undefined };
}
export function weaponTransferPreview(s, u, target, inventoryKey, slot) {
  let reason = legacyActorReason(s, u, 4),
    item;
  if (!reason) {
    reason = adjacentRecipientReason(s, u, target);
  }
  if (
    !reason &&
    slot !== undefined &&
    (!['primary', 'blade'].includes(slot) || inventoryKey !== undefined)
  ) {
    reason = 'Elegí una sola mano o un arma de la mochila.';
  }
  if (!reason) {
    try {
      item = slot ?? `inventory:${inventoryKey}`;
      const plan = extractItemQuantity(u, item, 1);
      if (!WEAPONS[plan.stack.weapon] && !BLADES[plan.stack.weapon]) {
        throw Error('Elegí un arma disponible para entregar.');
      }
      applyItemQuantity(target, plan.stack);
    } catch (error) {
      reason = error.message;
    }
  }
  return { reason, valid: !reason, pa: 4, seconds: s.mode === 'exploration' ? 1 : undefined, item };
}
export function groundSupplyPickupPreview(s, u, groundId, count) {
  let reason = legacyActorReason(s, u, 8);
  const ground = s.groundItems.find((g) => g.id === groundId);
  if (
    !reason &&
    (!ground ||
      !Number.isSafeInteger(ground.count) ||
      ground.count < 1 ||
      ground.heldBy ||
      ground.containerId)
  ) {
    reason = 'Ese bulto no está disponible para recoger.';
  }
  if (!reason && !artilleryContact(s, u, ground)) {
    reason = 'Acercate al bulto, sin obstáculos entre ambos.';
  }
  if (!reason && (!Number.isSafeInteger(count) || count < 1)) {
    reason = 'La cantidad debe ser un número entero positivo.';
  }
  if (!reason) {
    reason = lootPreview(s, u, { groundId, count }).reason;
  }
  return {
    reason,
    valid: !reason,
    amount: reason ? 0 : count,
    pa: 8,
    seconds: s.mode === 'exploration' ? 1 : undefined,
  };
}
/** @param {import('./public/inventory-types.ts').InventoryContext} s
 * @param {import('./public/inventory-types.ts').InventoryActor} u
 * @param {import('./public/tactical-preview-types.ts').EquipmentHostAction} action
 * @returns {import('./public/inventory-types.ts').EquipmentPreview} */
export function equipmentUnloadPreview(s, u, action) {
  let reason = inventoryOrderReason(s, u, 12);
  if (!reason && (u.side !== 'player' || u.militia || u.departure)) {
    reason = 'Elegí un combatiente de tu escuadra.';
  }
  if (!reason) {
    try {
      planEquipmentUnload(u, action);
    } catch (error) {
      reason = error.message;
    }
  }
  return { valid: !reason, reason, pa: s.mode === 'exploration' ? 0 : 12 };
}
/** @param {import('./public/inventory-types.ts').InventoryContext} s
 * @param {import('./public/inventory-types.ts').InventoryActor} u
 * @param {import('./public/tactical-preview-types.ts').EquipmentHostAction} action
 * @returns {import('./public/inventory-types.ts').EquipmentPreview & {swapped:boolean}} */
export function equipmentAttachmentPreview(s, u, action) {
  let reason = inventoryOrderReason(s, u, 0),
    plan;
  if (!reason && (u.side !== 'player' || u.militia || u.departure)) {
    reason = 'Elegí un combatiente de tu escuadra.';
  }
  if (
    !reason &&
    action.operation === 'detach' &&
    s.units?.some((other) => other.id !== u.id && alive(other) && other.equipmentCursor)
  ) {
    reason = 'Colocá primero el objeto del otro combatiente.';
  }
  if (!reason) {
    try {
      plan = planEquipmentAttachment(u, action);
      reason = inventoryOrderReason(s, u, plan.pa);
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    valid: !reason,
    reason,
    pa:
      s.mode === 'exploration'
        ? 0
        : (plan?.pa ?? (action.operation === 'detach' ? REMOVE_BAYONET_AP : FIT_BAYONET_AP)),
    swapped: plan?.swapped ?? false,
  };
}
/** @returns {import('./public/tactical-preview-types.ts').BayonetPreview} */
export function fitBayonetPreview(s, u, item) {
  const pa = FIT_BAYONET_AP;
  let reason = inventoryOrderReason(s, u, pa),
    plan;
  if (!reason) {
    try {
      plan = planFitBayonet(u, item);
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    pa,
    source: item,
    destination: 'primary',
    host: u?.weapon,
    fitting: plan?.fitting ?? null,
    reason,
    valid: !reason,
  };
}
/** @returns {import('./public/tactical-preview-types.ts').BayonetPreview} */
export function removeBayonetPreview(s, u, destination = 'inventory') {
  const pa = REMOVE_BAYONET_AP;
  let reason = inventoryOrderReason(s, u, pa),
    plan;
  if (!reason) {
    try {
      plan = planRemoveBayonet(u, destination);
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    pa,
    source: 'primary',
    destination,
    host: u?.weapon,
    fitting: plan?.fitting ?? u?.weaponFittings?.bayonet ?? null,
    reason,
    valid: !reason,
  };
}
// A relay is one inventory transaction. Intermediate soldiers must be able to
// handle this exact stack, without swapping their own equipment into the chain.
function itemRelayRoute(s, u, target, stack) {
  const adjacent = (a, b) =>
    contactDistance(a, b) <= 1.5 &&
    hasLineOfSight(s, a, b) &&
    Number.isFinite(movementStepCost(s, a, a, b));
  if (adjacent(u, target)) {
    return [u, target];
  }
  const helpers = s.units
    .filter(
      (v) =>
        v.id !== u.id &&
        v.id !== target.id &&
        v.side === u.side &&
        !v.fled &&
        Boolean(v.militia) === Boolean(u.militia) &&
        !inventoryOrderReason(s, v, 4),
    )
    .filter((v) => {
      try {
        applyItemQuantity(v, stack);
        return true;
      } catch {
        return false;
      }
    })
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const queue = [[u]],
    seen = new Set([u.id]);
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i],
      last = path[path.length - 1];
    if (adjacent(last, target)) {
      return [...path, target];
    }
    for (const v of helpers) {
      if (!seen.has(v.id) && adjacent(last, v)) {
        seen.add(v.id);
        queue.push([...path, v]);
      }
    }
  }
  return null;
}
/** @returns {import('./public/tactical-preview-types.ts').TransferPreview} */
export function transferPreview(s, u, target, item, count = 1) {
  const distance = u && target ? contactDistance(u, target) : Infinity;
  let kind = distance <= 1.5 ? 'give' : 'throw',
    pa = kind === 'give' ? 4 : 8,
    route = null;
  let reason = inventoryOrderReason(s, u, 4),
    chance = kind === 'give' ? 100 : 0;
  if (!reason && (!target || target.id === u.id || target.side !== u.side || !alive(target))) {
    reason = 'Elige otro compañero consciente.';
  }
  if (!reason) {
    try {
      const transfer = transferItemQuantity(u, target, item, count);
      route = itemRelayRoute(s, u, target, transfer.stack);
    } catch (error) {
      reason = error.message;
    }
  }
  if (route) {
    kind = route.length > 2 ? 'relay' : 'give';
    pa = 4;
    chance = 100;
  } else if (!reason) {
    kind = 'throw';
    pa = 8;
    reason = inventoryOrderReason(s, u, pa);
  }
  if (!reason && !route && (distance > 6 || !hasLineOfSight(s, u, target))) {
    reason =
      'El compañero debe estar al alcance y sin obstáculos, o conectado por aliados contiguos.';
  }
  if (kind === 'throw' && target) {
    chance =
      target.knockedDown || (s.mode !== 'exploration' && target.ap < 2)
        ? 0
        : Math.round(
            clamp(
              ((u?.dexterity ?? 50) + (target.dexterity ?? 50)) / 2 +
                20 -
                distance * 5 -
                (100 - (target.energy ?? 100)) * 0.2,
              5,
              95,
            ),
          );
  }
  const participants =
    route?.map((v, i) => ({
      id: v.id,
      name: v.nickname || v.name,
      pa: i < route.length - 1 ? 4 : 0,
    })) ?? [];
  return {
    pa,
    kind,
    chance,
    route: participants,
    totalPA: route ? (route.length - 1) * 4 : pa,
    reason,
    valid: !reason,
  };
}
function planInventoryMap(s, u, action) {
  const need = (ok, message) => {
    if (!ok) {
      throw Error(message);
    }
  };
  const unavailable = inventoryOrderReason(s, u, 4);
  need(!unavailable, unavailable);
  need(
    u.side === 'player' && !u.militia && !(s.alliedTurn && s.phase !== 'interrupt'),
    'Elegí un combatiente de tu escuadra.',
  );
  const intent = action.intent ?? 'auto';
  need(['auto', 'ground'].includes(intent), 'Elegí entregar el objeto o dejarlo en el suelo.');
  const point = {
      x: action.x,
      y: action.y,
      tacticalLevel: action.tacticalLevel === undefined ? tacticalLevel(u) : action.tacticalLevel,
    },
    surface = surfaceAt(s, point);
  need(
    surface && !surface.blocked && !propBlocksAt(s, point.x, point.y, point.tacticalLevel),
    'Elegí una superficie libre para dejar el objeto.',
  );
  const extraction = extractEquipmentSelection(u, action);
  let target = null,
    received = null,
    route = null,
    flight = null,
    kind = 'drop',
    cost = 4,
    chance = 100;
  if (intent === 'auto' && action.targetId !== undefined && String(action.targetId) === u.id) {
    need(sameCell(u, point), 'El combatiente cambió de lugar. Volvé a seleccionar el destino.');
  }
  // A point order never resolves a private occupant into an inventory target.
  if (intent === 'auto' && action.targetId !== undefined && String(action.targetId) !== u.id) {
    target = s.units.find((other) => other.id === String(action.targetId));
    if (!target) {
      const npc = s.npcs?.find((other) => other.id === String(action.targetId));
      const visible =
        npc &&
        sameCell(npc, point) &&
        canSee(s, u, npc) &&
        isInteriorVisible(s, npc, new Set(s.revealedRooms ?? []));
      if (visible) {
        return planSelectedNpcGift(s, u, action, npc, extraction, point);
      }
    }
    need(
      target && target.side === u.side && target.id !== u.id && !target.fled && alive(target),
      'Elegí otro compañero consciente y presente.',
    );
    need(sameCell(target, point), 'El compañero cambió de lugar. Volvé a seleccionar el destino.');
    received = applyItemQuantity(target, extraction.stack);
    route = itemRelayRoute(s, u, target, extraction.stack);
    if (route) {
      kind = route.length > 2 ? 'relay' : 'give';
    } else {
      kind = 'throw';
      cost = 8;
      chance =
        target.knockedDown || (s.mode !== 'exploration' && target.ap < 2)
          ? 0
          : Math.round(
              clamp(
                ((u.dexterity ?? 50) + (target.dexterity ?? 50)) / 2 +
                  20 -
                  spaceDistance(s, u, target) * 5 -
                  (100 - (target.energy ?? 100)) * 0.2,
                5,
                95,
              ),
            );
    }
  } else if (contactDistance(u, point) <= 1.5) {
    need(
      sameCell(u, point) ||
        (hasLineOfSight(s, u, point) && Number.isFinite(movementStepCost(s, u, u, point))),
      'No podés dejar el objeto a través de un obstáculo.',
    );
  } else {
    kind = 'throw';
    cost = 8;
  }
  if (kind === 'throw') {
    need(spaceDistance(s, u, point) <= 6, 'El destino está fuera del alcance del lanzamiento.');
    flight = itemFlight(s, u, target ? { ...target, catch: true } : point);
    need(
      flight.valid && !flight.blocked && flight.landing,
      flight.reason ?? 'No hay una trayectoria libre para el objeto.',
    );
  }
  const reason = inventoryOrderReason(s, u, cost);
  need(!reason, reason);
  // Every toss needs room for a failed catch. Empty historical piles still
  // count toward the same collection bound used by save admission.
  if (!target || kind === 'throw') {
    need((s.groundItems ?? []).length < 2000, 'No queda espacio para más objetos en el sector.');
  }
  const participants =
    route?.map((v, i) => ({
      id: v.id,
      name: v.nickname || v.name,
      pa: s.mode === 'exploration' || i === route.length - 1 ? 0 : 4,
    })) ?? [];
  const routeIds = participants.map((v) => v.id),
    expectedRoute = JSON.stringify(
      (route ?? []).map((v) => ({ id: v.id, ...positionOf(v), tacticalLevel: tacticalLevel(v) })),
    );
  if (action.transferKind !== undefined) {
    need(action.transferKind === kind, 'Cambió la entrega. Volvé a revisar el destino.');
  }
  if (action.transferRoute !== undefined) {
    need(
      JSON.stringify(action.transferRoute) === JSON.stringify(routeIds),
      'Cambió la cadena de entrega. Volvé a revisar los compañeros.',
    );
  }
  if (action.expectedRoute !== undefined) {
    need(
      action.expectedRoute === expectedRoute,
      'Los compañeros cambiaron de lugar. Volvé a revisar la entrega.',
    );
  }
  const confirmed = {
    type: 'inventoryMap',
    unitId: u.id,
    sourceId: action.sourceId,
    expectedSource: action.expectedSource,
    count: action.count ?? 1,
    intent,
    ...point,
    ...(target ? { targetId: target.id } : {}),
    transferKind: kind,
    transferRoute: routeIds,
    expectedRoute,
  };
  const pa = s.mode === 'exploration' ? 0 : cost,
    totalPA = route ? participants.reduce((sum, v) => sum + v.pa, 0) : pa;
  return {
    extraction,
    target,
    received,
    cost,
    valid: true,
    reason: null,
    kind,
    pa,
    totalPA,
    chance,
    route: participants,
    landing: flight?.landing ?? point,
    flight,
    path: flight?.path ?? [],
    action: confirmed,
    name: itemDescriptor(u, extraction.source.item).label,
    actionLabel:
      kind === 'drop'
        ? 'Dejar en el suelo'
        : kind === 'give'
          ? 'Dar al compañero'
          : kind === 'relay'
            ? 'Pasar por aliados'
            : target
              ? 'Arrojar al compañero'
              : 'Arrojar al suelo',
  };
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state
 * @param {import('./public/compatibility-types.ts').BattleUnit} unit
 * @param {import('./public/inventory-types.ts').InventoryMapAction} action
 * @returns {import('./public/inventory-types.ts').InventoryMapPreview} */
export function inventoryMapPreview(s, u, action = {}) {
  try {
    const { extraction, target, received, cost, ...preview } = planInventoryMap(s, u, action);
    return preview;
  } catch (error) {
    return {
      valid: false,
      reason: error.message,
      kind: null,
      pa: 0,
      totalPA: 0,
      chance: 0,
      route: [],
      landing: null,
      flight: null,
      path: [],
      action: null,
    };
  }
}
// Gift responses are UI events, not additional item owners or save records.
const npcGiftResults = new WeakMap();
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} before
 * @param {import('./public/compatibility-types.ts').BattleSnapshot} after
 * @returns {import('./public/compatibility-types.ts').NpcGiftReceipt | null} */
export function getNpcGiftResult(before, after) {
  const result = npcGiftResults.get(after);
  return before !== after && result ? structuredClone(result) : null;
}
function recordNpcGiftResult(state, action, npc, status, text) {
  npcGiftResults.set(state, {
    unitId: String(action.unitId),
    npcId: npc.id,
    name: npc.name,
    x: action.x,
    y: action.y,
    tacticalLevel: action.tacticalLevel ?? tacticalLevel(npc),
    status,
    text,
    sourceId: action.sourceId,
    expectedSource: action.expectedSource,
    count: action.count ?? 1,
  });
}
function planSelectedNpcGift(s, u, action, npc, extraction, point) {
  const need = (ok, message) => {
    if (!ok) {
      throw Error(message);
    }
  };
  need(s.mode === 'exploration', 'Terminá el combate antes de entregar el objeto.');
  need(
    !npc.departure && !npc.fled && !npc.routed && (npc.hp ?? 100) > 0 && !npc.unconscious,
    'El interlocutor debe estar disponible y a la vista.',
  );
  need(!civilianWoundedByPlayer(npc), 'No quiere colaborar con quienes lo hirieron.');
  const inReach = (cell) =>
    sameSurface(cell, npc) &&
    Math.abs(cell.x - npc.x) + Math.abs(cell.y - npc.y) === 1 &&
    hasLineOfSight(s, cell, npc) &&
    Number.isFinite(movementStepCost(s, u, cell, npc));
  let approach = null;
  if (!inReach(u)) {
    need(!u.entangled, 'Primero debés liberarte de las boleadoras.');
    const revealed = new Set(s.revealedRooms ?? []),
      knownNpcs = s.npcs.filter(
        (other) => teamCanSee(s, u.side, other) && isInteriorVisible(s, other, revealed),
      );
    approach = knownApproachRoute({ ...s, npcs: knownNpcs }, u, inReach);
    need(approach, 'No hay un camino libre para acercarse y entregar el objeto.');
  }
  if (action.transferKind !== undefined) {
    need(action.transferKind === 'gift', 'Cambió el destinatario. Volvé a seleccionar el objeto.');
  }
  const confirmed = {
    type: 'inventoryMap',
    unitId: u.id,
    sourceId: action.sourceId,
    expectedSource: action.expectedSource,
    count: action.count ?? 1,
    intent: 'auto',
    ...point,
    targetId: npc.id,
    transferKind: 'gift',
  };
  return {
    extraction,
    target: npc,
    received: null,
    cost: 4,
    valid: true,
    reason: null,
    type: 'inventoryMap',
    kind: 'gift',
    pa: 0,
    totalPA: 0,
    actionPa: 4,
    movePa: approach?.cost ?? 0,
    chance: 100,
    route: [],
    destination: approach
      ? { ...positionOf(approach), tacticalLevel: tacticalLevel(approach) }
      : { ...positionOf(u), tacticalLevel: tacticalLevel(u) },
    landing: null,
    flight: null,
    path: approach?.path ?? [],
    action: confirmed,
    name: itemDescriptor(u, extraction.source.item).label,
    actionLabel: 'Entregar objeto',
    ...(questBeneficiaryDeliveryPreview(s, npc.id)
      ? { beneficiaryDelivery: questBeneficiaryDeliveryPreview(s, npc.id) }
      : {}),
  };
}
function groundStack(ground) {
  if (ground.type === 'money') {
    return { item: `inventory:${ground.id}`, name: 'Pesos', count: ground.count, weight: 0.01 };
  }
  if (Object.hasOwn(SUPPLY_ITEMS, ground.type) && ground.type !== 'ammo') {
    return { item: ground.type, count: ground.count, weight: SUPPLY_ITEMS[ground.type].weight };
  }
  const { id, type, x, y, tacticalLevel, heldBy, knownToPlayer, ...stack } = ground;
  return stack;
}
function addGroundStack(s, stack, position, prefix = 'item') {
  let index = s.groundItems.length,
    id;
  do {
    id = `${prefix}-${s.turn}-${index++}`;
  } while (s.groundItems.some((item) => item.id === id));
  s.groundItems.push({ ...stack, id, type: 'item', ...positionOf(position) });
}
function lootSource(s, a) {
  const source = a.targetId
      ? [...s.units, ...(s.npcs ?? [])].find((v) => v.id === String(a.targetId))
      : null,
    drop = a.dropIndex !== undefined ? s.droppedWeapons[a.dropIndex] : null,
    ground = a.groundId ? s.groundItems.find((g) => g.id === a.groundId) : null;
  return { source, drop, ground, position: source || drop || ground };
}
export function planLoot(s, u, a) {
  if (
    [a.targetId !== undefined, a.dropIndex !== undefined, a.groundId !== undefined].filter(Boolean)
      .length !== 1
  ) {
    throw Error('Seleccioná un solo cuerpo u objeto.');
  }
  if (a.count !== undefined && (!Number.isSafeInteger(a.count) || a.count < 1)) {
    throw Error('La cantidad debe ser un número entero positivo.');
  }
  const { source, drop, ground, position } = lootSource(s, a);
  if (ground && !artilleryContact(s, u, ground)) {
    throw Error('Acercate al bulto, sin obstáculos entre ambos.');
  }
  if (source?.departure || source?.fled) {
    throw Error('Esa persona ya salió del sector.');
  }
  if (!position || contactDistance(u, position) > 1.5 || !hasLineOfSight(s, u, position)) {
    throw Error('Acércate al cuerpo o equipo que quieres registrar.');
  }
  if (source && source.hp > 0 && !source.unconscious && !source.surrendered) {
    throw Error('Solo puedes registrar un cuerpo o una persona inconsciente.');
  }
  if (drop?.taken || ground?.count === 0 || ground?.heldBy || ground?.containerId) {
    throw Error('Ese objeto ya fue recogido o sigue enredado.');
  }
  let receiver = u,
    donor = source;
  if (source && isCivilianBody(s, source)) {
    donor = structuredClone(source);
    receiver = structuredClone(u);
    const wanted = a.item ?? 'all',
      gear = donor.civilianWeapons;
    if (a.count !== undefined && (!Number.isSafeInteger(a.count) || a.count < 1)) {
      throw Error('La cantidad debe ser un número entero positivo.');
    }
    const supplies = civilianSupplyLoot(donor, receiver, a),
      slots = ['primary', 'blade'].filter(
        (slot) =>
          (wanted === 'all' ||
            wanted === (slot === 'primary' ? 'weapon' : 'blade') ||
            wanted === slot) &&
          gear?.[slot],
      );
    if (!supplies.valid && !slots.length) {
      throw Error(supplies.reason);
    }
    if (slots.length && a.count !== undefined && a.count !== 1) {
      throw Error('No queda esa cantidad del arma.');
    }
    let collected = 0;
    for (const slot of slots) {
      try {
        receiver = applyItemQuantity(receiver, { item: 'weapon', ...gear[slot] });
        gear[slot] = null;
        collected++;
      } catch (error) {
        if (wanted !== 'all') {
          throw error;
        }
      }
    }
    for (const [key, wantedCount] of Object.entries(supplies.amounts)) {
      const count = supplyRoom(receiver, key, wantedCount);
      if (a.count !== undefined && count < wantedCount) {
        throw Error(POCKET_FULL);
      }
      if (count) {
        receiver = applyItemQuantity(receiver, {
          item: key,
          count,
          weight: SUPPLY_ITEMS[key].weight,
        });
        donor.civilianSupplies[key] -= count;
        collected += count;
      }
    }
    if (!collected) {
      throw Error(POCKET_FULL);
    }
    syncUnitAmmunition(receiver);
    return { receiver, source, donor };
  }
  if (source) {
    const wanted = a.item ?? 'all';
    const items =
      wanted === 'all'
        ? [
            ...Object.keys(SUPPLY_ITEMS).filter(
              (k) => (k !== 'ammo' || source.ammunitionVersion !== 2) && (source[k] ?? 0) > 0,
            ),
            ...(!source.weaponDropped && (WEAPONS[source.weapon] || BLADES[source.weapon])
              ? ['primary']
              : []),
            ...(BLADES[source.blade] ? ['blade'] : []),
            ...(source.offHand ? ['offhand'] : []),
            ...wornBodyItems(source),
            ...(source.equipmentCursor ? ['cursor'] : []),
            ...Object.entries(source.inventory ?? {})
              .filter(([, r]) => (typeof r === 'number' ? r : r?.count) > 0)
              .map(([key]) => `inventory:${key}`),
          ]
        : [wanted === 'weapon' ? 'primary' : wanted];
    if (!items.length) {
      throw Error('No queda equipo que recoger.');
    }
    let collected = 0;
    for (const item of items) {
      const available = itemQuantity(donor, item),
        stack = extractItemQuantity(donor, item, available).stack;
      const count = wanted === 'all' ? incomingItemRoom(receiver, stack) : (a.count ?? available);
      if (!count) {
        continue;
      }
      const transfer = transferItemQuantity(donor, receiver, item, count);
      donor = transfer.source;
      receiver = transfer.target;
      collected += count;
    }
    if (!collected) {
      throw Error(POCKET_FULL);
    }
  } else {
    const stack = drop ? droppedWeaponStack(drop) : groundStack(ground);
    const count = a.count ?? incomingItemRoom(receiver, stack);
    if (!count && a.count === undefined) {
      throw Error(POCKET_FULL);
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > stack.count) {
      throw Error('No queda esa cantidad del objeto.');
    }
    const transfer = transferStoredItemQuantity(
      stack,
      receiver,
      count,
      drop ? `dropped-weapon:${a.dropIndex}` : `ground:${ground.id}`,
    );
    receiver = transfer.target;
    return { receiver, drop, ground, remaining: transfer.remaining };
  }
  return { receiver, source, donor };
}
function commitLoot(u, plan) {
  replaceUnit(u, plan.receiver);
  if (plan.source) {
    replaceUnit(plan.source, plan.donor);
  }
  if (plan.drop) {
    plan.drop.taken = true;
  }
  if (plan.ground) {
    plan.ground.count = plan.remaining;
  }
}
function planLootBatch(s, u, items) {
  if (!Array.isArray(items) || !items.length || items.length > 1000) {
    throw Error('Seleccioná entre uno y mil objetos para recoger.');
  }
  // Work on private source/receiver copies. A later capacity or quantity failure
  // must not consume any earlier selection in the same pickup transaction.
  const view = {
    ...s,
    units: structuredClone(s.units),
    npcs: structuredClone(s.npcs ?? []),
    groundItems: structuredClone(s.groundItems),
    droppedWeapons: structuredClone(s.droppedWeapons),
  };
  const receiver = view.units.find((unit) => unit.id === u.id),
    seen = new Set();
  let point = null;
  for (const item of items) {
    if (
      !item ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      Object.keys(item).some(
        (key) => !['targetId', 'groundId', 'dropIndex', 'item', 'count'].includes(key),
      )
    ) {
      throw Error('La selección de equipo no es válida.');
    }
    const selectors = ['targetId', 'groundId', 'dropIndex'].filter((key) =>
      Object.hasOwn(item, key),
    );
    if (selectors.length !== 1 || !Number.isSafeInteger(item.count) || item.count < 1) {
      throw Error('Indicá un origen y una cantidad entera para cada objeto.');
    }
    const selector = selectors[0];
    if (
      selector === 'dropIndex'
        ? !Number.isSafeInteger(item.dropIndex) || item.dropIndex < 0
        : typeof item[selector] !== 'string' || !item[selector]
    ) {
      throw Error('El origen del objeto no es válido.');
    }
    if (
      selector === 'targetId'
        ? typeof item.item !== 'string' || !item.item || item.item === 'all'
        : item.item !== undefined
    ) {
      throw Error('Seleccioná cada objeto del cuerpo por separado.');
    }
    const key = JSON.stringify([
      selector,
      item[selector],
      item.item === 'weapon' ? 'primary' : (item.item ?? null),
    ]);
    if (seen.has(key)) {
      throw Error('El mismo objeto aparece más de una vez en la selección.');
    }
    seen.add(key);
    const { position } = lootSource(view, item);
    if (!position || !canSee(view, receiver, position)) {
      throw Error('El equipo seleccionado debe estar a la vista.');
    }
    if (point && !sameCell(position, point)) {
      throw Error('Recogé objetos de una sola casilla por vez.');
    }
    point = position;
    commitLoot(receiver, planLoot(view, receiver, item));
  }
  return view;
}
export function lootBatchPreview(s, u, items) {
  const pa = 8;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason) {
    try {
      planLootBatch(s, u, items);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, valid: !reason, reason };
}
export function planEquipLoot(u, key, slot = 'primary') {
  if (slot === 'offhandItem') {
    return planHoldOffhand(u, key);
  }
  if (BODY_SLOTS.includes(slot)) {
    return key === null ? planStowOutfit(u, slot) : planEquipOutfit(u, key, slot);
  }
  const record = u.inventory?.[key];
  if (
    !record ||
    typeof record !== 'object' ||
    record.count < 1 ||
    !['primary', 'blade', 'offhand'].includes(slot)
  ) {
    throw Error('Selecciona un arma recuperada disponible.');
  }
  if (
    !(WEAPONS[record.weapon] || BLADES[record.weapon]) ||
    (slot === 'blade' && !BLADES[record.weapon])
  ) {
    throw Error('Ese objeto no puede equiparse en esa mano.');
  }
  const extracted = extractItemQuantity(u, `inventory:${key}`, 1);
  return equipIncomingHand(extracted.unit, extracted.stack, slot);
}
function equipIncomingHand(unit, incoming, slot) {
  let next = structuredClone(unit);
  if (slot === 'offhand') {
    delete next.leftHandItem;
    if (handsRequired(incoming.weapon) > 1) {
      throw Error('La mano secundaria necesita un arma de una mano.');
    }
    if (
      !next.weaponDropped &&
      handsRequired(next.weapon) > 1 &&
      (next.activeSlot ?? 'primary') === 'primary'
    ) {
      throw Error('El arma principal ocupa las dos manos.');
    }
    for (const item of ['blade', 'offhand']) {
      if (itemQuantity(next, item)) {
        const stored = extractItemQuantity(next, item, 1, { keepOtherHand: false });
        next = applyItemQuantity(stored.unit, stored.stack, { deferCapacity: true });
      }
    }
    const { item, ...record } = incoming;
    next.offHand = structuredClone(record);
    next.offHand.count = 1;
    if (inventoryUsage(next).overloaded) {
      throw Error('No queda espacio para guardar el equipo desplazado.');
    }
    return next;
  }
  if (slot === 'blade' && next.offHand) {
    const stored = extractItemQuantity(next, 'offhand', 1, { keepOtherHand: false });
    next = applyItemQuantity(stored.unit, stored.stack, { deferCapacity: true });
  }
  const previous = slot === 'primary' ? next.weapon : next.blade;
  if (previous && !(slot === 'primary' && next.weaponDropped)) {
    const stored = extractItemQuantity(next, slot, 1, { keepOtherHand: false });
    next = applyItemQuantity(stored.unit, stored.stack, { deferCapacity: true });
  }
  if (slot === 'primary') {
    delete next.contentWeapon;
    delete next.ammunitionChoice;
    if (incoming.ammunitionChoice !== undefined) {
      next.ammunitionChoice = incoming.ammunitionChoice;
    }
    next.weapon = incoming.weapon;
    next.loaded = incoming.loaded ?? 0;
    delete next.reloadProgress;
    if (incoming.reloadProgress) {
      next.reloadProgress = incoming.reloadProgress;
    }
    next.condition = incoming.condition ?? 100;
    next.jammed = Boolean(incoming.jammed);
    next.weaponDropped = false;
    next.weaponFittings = structuredClone(incoming.fittings ?? {});
    next.weaponFittingPattern = incoming.fittingPattern ?? null;
    delete next.weaponInstanceId;
    if (incoming.instanceId) {
      next.weaponInstanceId = incoming.instanceId;
    }
  } else {
    next.blade = incoming.weapon;
    next.bladeCondition = incoming.condition ?? 100;
    next.bladeFittingPattern = incoming.fittingPattern ?? null;
    delete next.bladeInstanceId;
    if (incoming.instanceId) {
      next.bladeInstanceId = incoming.instanceId;
    }
  }
  const metadataKey = slot === 'primary' ? 'weaponMetadata' : 'bladeMetadata',
    metadata = handMetadata(incoming);
  delete next[metadataKey];
  if (metadata && Object.keys(metadata).length) {
    next[metadataKey] = metadata;
  }
  lowerWeapon(next);
  next = selectMainHand(next, { activeSlot: slot });
  delete next.activeTool;
  delete next.activeSupply;
  delete next.activeItem;
  next.braced = false;
  next.momentum = 0;
  delete next.lastTargetId;
  delete next.lastShotPosition;
  if (inventoryUsage(next).overloaded) {
    throw Error('No queda espacio para guardar el equipo desplazado.');
  }
  return next;
}
export function planSwapHands(unit) {
  if (!unit.offHand) {
    throw Error('La mano secundaria está vacía.');
  }
  let next = structuredClone(unit);
  const incoming = next.offHand;
  delete next.offHand;
  if (!next.weaponDropped && next.weapon) {
    const taken = extractItemQuantity(next, 'primary', 1, { keepOtherHand: false });
    next = taken.unit;
    if (handsRequired(taken.stack.weapon) === 1) {
      const { item, ...record } = taken.stack;
      next.offHand = record;
    } else {
      next = applyItemQuantity(next, taken.stack, { deferCapacity: true });
    }
  }
  return equipIncomingHand(next, { item: 'weapon', ...incoming }, 'primary');
}
function planStealWeapon(u, target) {
  const slot = target.activeSlot ?? 'primary';
  if (!['primary', 'blade'].includes(slot) || !itemQuantity(target, slot)) {
    throw Error('El enemigo no lleva un arma en la mano.');
  }
  const taken = extractItemQuantity(target, slot, 1);
  return { source: taken.unit, receiver: equipIncomingHand(u, taken.stack, 'primary') };
}
export function stealPreview(s, u, target) {
  const pa = s.mode === 'exploration' ? STEAL_MIN_AP : Math.max(STEAL_MIN_AP, u?.ap ?? 0);
  let reason =
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
      ? 'El soldado no puede actuar ahora.'
      : null;
  if (!reason && (u.activeSlot !== 'unarmed' || handLayout(u).held.length)) {
    reason = 'Prepará las manos libres antes de quitar un arma.';
  }
  if (!reason && (u.mounted || u.knockedDown || u.entangled || u.stance === 'prone')) {
    reason = 'Debés estar de pie o agachado, desmontado y libre para quitar un arma.';
  }
  if (
    !reason &&
    (!target || target.side === u.side || !alive(target) || target.routed || target.surrendered)
  ) {
    reason = 'Seleccioná un enemigo consciente; los cuerpos se registran con Recoger equipo.';
  }
  if (
    !reason &&
    (!teamCanSee(s, u.side, target) ||
      dist(u, target) > 1.5 ||
      !hasLineOfSight(s, u, target) ||
      !Number.isFinite(movementStepCost(s, u, u, target)))
  ) {
    reason = 'Acercate al enemigo visible para quitarle el arma.';
  }
  if (!reason && target.mounted) {
    reason = 'El arma de un jinete queda fuera del alcance de las manos.';
  }
  if (!reason && s.mode !== 'exploration' && u.ap < STEAL_MIN_AP) {
    reason = `Quitar el arma requiere al menos ${formatAP(STEAL_MIN_AP)} PA y consume todos los restantes.`;
  }
  if (!reason) {
    try {
      planStealWeapon(u, target);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, valid: !reason, reason };
}
function planMainHandEquipment(u, a) {
  if (!['primary', 'blade', 'medical', 'unarmed', 'tool', 'supply', 'item'].includes(a.slot)) {
    throw Error('Selecciona el objeto que quieres llevar en la mano.');
  }
  if (
    a.slot === 'primary' &&
    (u.weaponDropped || !(WEAPONS[u.weapon] || BLADES[u.weapon] || typeof u.weapon === 'object'))
  ) {
    throw Error('No lleva un arma principal disponible.');
  }
  if (a.slot === 'item' && !carriedObject(u, a.item)) {
    throw Error('No lleva ese objeto disponible.');
  }
  if (a.slot === 'medical' && u.medkits < 1) {
    throw Error('No quedan vendas en el equipo de curación.');
  }
  if (a.slot === 'blade' && !BLADES[u.blade]) {
    throw Error('No hay un arma blanca secundaria equipada.');
  }
  if (a.slot === 'tool' && !heldTool({ ...u, activeSlot: 'tool', activeTool: a.toolKey })) {
    throw Error('No lleva esa herramienta en el inventario.');
  }
  if (
    a.slot === 'supply' &&
    !heldSupply({ ...u, activeSlot: 'supply', activeSupply: a.supplyKey })
  ) {
    throw Error('No lleva ese pertrecho en el inventario.');
  }
  if (
    !(a.slot === 'unarmed' && handLayout(u).left) &&
    (u.activeSlot || 'primary') === a.slot &&
    (a.slot !== 'tool' || u.activeTool === a.toolKey) &&
    (a.slot !== 'supply' || u.activeSupply === a.supplyKey) &&
    (a.slot !== 'item' || u.activeItem === a.item)
  ) {
    throw Error('Ese objeto ya está en la mano.');
  }
  const next = selectMainHand(structuredClone(u), {
    activeSlot: a.slot,
    ...(a.slot === 'tool'
      ? { activeTool: a.toolKey }
      : a.slot === 'supply'
        ? { activeSupply: a.supplyKey }
        : a.slot === 'item'
          ? { activeItem: a.item }
          : {}),
  });
  if (a.slot !== 'tool') {
    delete next.activeTool;
  }
  if (a.slot !== 'supply') {
    delete next.activeSupply;
  }
  if (a.slot !== 'item') {
    delete next.activeItem;
  }
  if (inventoryUsage(next).overloaded) {
    throw Error('No queda espacio para guardar el objeto que tenés en la mano.');
  }
  lowerWeapon(next);
  next.momentum = 0;
  next.braced = false;
  delete next.lastTargetId;
  delete next.lastShotPosition;
  return next;
}
function readyReference(unit, item, side) {
  const descriptor = itemDescriptor(unit, item),
    weapon = descriptor.weapon;
  if (side === 'left') {
    if (weapon) {
      if (handsRequired(weapon) > 1) {
        throw Error('El arma necesita las dos manos.');
      }
      if (item.startsWith('inventory:')) {
        return { unit: planEquipLoot(unit, item.slice(10), 'offhand'), pa: 6 };
      }
      const next = structuredClone(unit);
      if (handLayout(next).right === item) {
        next.activeSlot = 'unarmed';
        delete next.activeTool;
        delete next.activeSupply;
        delete next.activeItem;
      }
      next.leftHandItem = item;
      lowerWeapon(next);
      if (inventoryUsage(next).overloaded) {
        throw Error('No queda espacio para guardar el objeto desplazado.');
      }
      return { unit: next, pa: 4 };
    }
    const next = structuredClone(unit);
    if (handLayout(next).right === item) {
      next.activeSlot = 'unarmed';
      delete next.activeTool;
      delete next.activeSupply;
      delete next.activeItem;
    }
    return { unit: planHoldOffhand(next, item), pa: 4 };
  }
  if (weapon) {
    if (item.startsWith('inventory:')) {
      return { unit: planEquipLoot(unit, item.slice(10), 'primary'), pa: 6 };
    }
    if (item === 'offhand') {
      return { unit: planSwapHands(unit), pa: 4 };
    }
    return { unit: planMainHandEquipment(unit, { slot: item }), pa: 4 };
  }
  const action =
    item === 'medkits'
      ? { slot: 'medical' }
      : HELD_SUPPLIES[item]
        ? { slot: 'supply', supplyKey: item }
        : heldTool({ ...unit, activeSlot: 'tool', activeTool: item })
          ? { slot: 'tool', toolKey: item }
          : carriedObject(unit, item)
            ? { slot: 'item', item }
            : null;
  if (!action) {
    throw Error('Este objeto no se puede llevar en la mano principal.');
  }
  return { unit: planMainHandEquipment(unit, action), pa: 4 };
}
// Campaign equipment uses the same item-to-mode and pocket checks as dragging.
export function planReadyMainHand(unit, item) {
  return readyReference(unit, item, 'right').unit;
}
function storeHandReference(unit, source) {
  let next = structuredClone(unit),
    item = source.item;
  const other = handLayout(unit)[source.side === 'right' ? 'left' : 'right'];
  if (['primary', 'blade', 'offhand'].includes(item)) {
    const oldKeys = new Set(Object.keys(next.inventory ?? {})),
      taken = extractItemQuantity(next, item, 1, { keepOtherHand: false });
    next = taken.unit;
    if (source.side === 'right') {
      next.activeSlot = 'unarmed';
      delete next.activeTool;
      delete next.activeSupply;
      delete next.activeItem;
      next.leftHandItem = other;
    } else {
      next.leftHandItem = null;
    }
    next = applyItemQuantity(next, taken.stack, { deferCapacity: true });
    item = 'inventory:' + Object.keys(next.inventory).find((key) => !oldKeys.has(key));
  } else if (source.side === 'right') {
    next.activeSlot = 'unarmed';
    delete next.activeTool;
    delete next.activeSupply;
    delete next.activeItem;
    next.leftHandItem = other;
  } else {
    next.leftHandItem = null;
  }
  lowerWeapon(next);
  return { unit: next, item };
}
export function planEquipmentPlacement(unit, action) {
  const { sourceId, destinationId, expectedSource, expectedDestination } = action;
  if (sourceId === destinationId) {
    throw Error('Elegí otra ranura.');
  }
  for (const [id, expected] of [
    [sourceId, expectedSource],
    [destinationId, expectedDestination],
  ]) {
    if (typeof expected !== 'string' || expected !== equipmentFingerprint(unit, id)) {
      throw Error('Cambió el equipo. Volvé a seleccionar el objeto.');
    }
  }
  const source = equipmentEndpoint(unit, sourceId),
    destination = equipmentEndpoint(unit, destinationId);
  if (!source.item) {
    throw Error('La ranura de origen está vacía.');
  }
  if (
    action.count !== undefined &&
    (!Number.isSafeInteger(action.count) || action.count < 1 || action.count > source.count)
  ) {
    throw Error('No queda esa cantidad en la ranura de origen.');
  }
  if (action.count > 1 && source.kind !== 'pocket') {
    throw Error('Las manos y la vestimenta admiten un objeto por ranura.');
  }
  if (source.kind === 'outfit' || destination.kind === 'outfit') {
    return { unit: planOutfitPlacement(unit, source, destination), pa: OUTFIT_CHANGE_AP };
  }
  if (source.kind === 'pocket' && destination.kind === 'pocket') {
    return {
      unit: planPocketMove(unit, sourceId, destinationId, undefined, undefined, action.count),
      pa: 0,
    };
  }
  if (destination.kind === 'hand') {
    if (destination.blocked) {
      throw Error('El arma principal ocupa las dos manos.');
    }
    const result = readyReference(unit, source.item, destination.side);
    if (source.kind === 'pocket') {
      const slots = structuredClone(inventoryUsage(unit).slots),
        from = slots.find((slot) => slot.id === sourceId);
      from.entry.count--;
      if (!from.entry.count) {
        from.entry = null;
      }
      result.unit.pocketOrder = pocketOrderFromSlots(slots);
      if (inventoryUsage(result.unit).overloaded) {
        throw Error('No queda espacio para guardar el objeto desplazado.');
      }
    }
    return result;
  }
  // A hand-to-pocket exchange first puts the held item away. If the target
  // was occupied, ready its item in that hand before fixing the pocket order.
  const stored = storeHandReference(unit, source);
  let next = stored.unit,
    pa = 4;
  if (destination.item && destination.item !== stored.item) {
    const ready = readyReference(next, destination.item, source.side);
    next = ready.unit;
    pa = Math.max(pa, ready.pa);
  }
  const descriptor = itemDescriptor(next, stored.item);
  if (descriptor.slotSize > 1 && destination.size !== 'large') {
    throw Error('Ese objeto necesita un bolsillo grande.');
  }
  const slots = structuredClone(inventoryUsage(unit).slots),
    to = slots.find((slot) => slot.id === destinationId);
  const count = destination.item === stored.item ? destination.count + 1 : 1;
  if (count > descriptor.stackLimit) {
    throw Error('Esa pila ya está completa.');
  }
  to.entry = { ...descriptor, count };
  next.pocketOrder = pocketOrderFromSlots(slots);
  if (inventoryUsage(next).overloaded) {
    throw Error('No queda espacio para guardar el objeto desplazado.');
  }
  return { unit: next, pa };
}
/** @returns {{pa:number;valid:boolean;reason:string|null;action:{type:'weapon';slot:'item';item:string}}} */
export function mainItemPreview(s, u, item) {
  let reason = inventoryOrderReason(s, u, 4);
  if (!reason) {
    try {
      planMainHandEquipment(u, { slot: 'item', item });
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    pa: s.mode === 'exploration' ? 0 : 4,
    valid: !reason,
    reason,
    action: { type: 'weapon', slot: 'item', item },
  };
}
export function equipmentPlacementPreview(s, u, action) {
  let pa = 0,
    reason = inventoryOrderReason(s, u, 0),
    remainingSelection;
  if (!reason) {
    try {
      const plan = planEquipmentPlacement(u, action);
      pa = plan.pa;
      reason = inventoryOrderReason(s, u, pa);
      if (!reason && action.count > 1) {
        const source = equipmentEndpoint(u, action.sourceId),
          destination = equipmentEndpoint(u, action.destinationId);
        if (source.kind === 'pocket') {
          const moved =
            destination.kind === 'hand'
              ? 1
              : destination.kind === 'pocket'
                ? pocketMergeCount(u, action.sourceId, action.destinationId)
                : 0;
          if (moved > 0 && moved < action.count) {
            const remaining = equipmentEndpoint(plan.unit, action.sourceId);
            remainingSelection = {
              sourceId: action.sourceId,
              expectedSource: equipmentFingerprint(plan.unit, action.sourceId),
              count: action.count - moved,
              maxCount: remaining.count,
            };
          }
        }
      }
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, reason, valid: !reason, ...(remainingSelection ? { remainingSelection } : {}) };
}

const cursorOrders = new Set([
  'pickupEquipment',
  'placeEquipment',
  'returnEquipmentCursor',
  'dragEquipment',
]);
export function planEquipmentCursorOrder(unit, action, state) {
  const loading = {
    exploring: !state || state.mode === 'exploration',
    assisted: Boolean(state && nearby(state, unit, 'loading_support', 2)),
  };
  if (action.type === 'pickupEquipment') {
    return planEquipmentPickup(unit, action);
  }
  if (action.type === 'placeEquipment') {
    return planEquipmentCursorPlacement(unit, action, loading);
  }
  if (action.type === 'returnEquipmentCursor') {
    if (action.expectedSource !== equipmentFingerprint(unit, 'cursor')) {
      throw Error('Cambió el objeto del cursor. Revisá el equipo.');
    }
    return planEquipmentCursorReturn(unit);
  }
  if (action.type === 'dragEquipment') {
    if (action.expectedDestination !== equipmentFingerprint(unit, action.destinationId)) {
      throw Error('Cambió el destino. Revisá el equipo.');
    }
    const picked = planEquipmentPickup(unit, action);
    return planEquipmentCursorPlacement(
      picked.unit,
      {
        ...action,
        expectedSource: equipmentFingerprint(picked.unit, 'cursor'),
        expectedDestination: equipmentFingerprint(picked.unit, action.destinationId),
      },
      loading,
    );
  }
  throw Error('La orden del cursor no es válida.');
}
/** @param {import('./public/inventory-types.ts').InventoryContext} state
 * @param {import('./public/inventory-types.ts').InventoryActor} actor
 * @param {import('./public/inventory-types.ts').EquipmentAction} action
 * @returns {import('./public/inventory-types.ts').EquipmentPreview} */
export function equipmentCursorPreview(s, u, action) {
  let reason = inventoryOrderReason(s, u, 0),
    plan;
  if (!reason && (u.side !== 'player' || u.militia || u.departure)) {
    reason = 'Elegí un combatiente de tu escuadra.';
  }
  if (
    !reason &&
    ['pickupEquipment', 'dragEquipment'].includes(action.type) &&
    s.units?.some((other) => other.id !== u.id && alive(other) && other.equipmentCursor)
  ) {
    reason = 'Colocá primero el objeto del otro combatiente.';
  }
  if (!reason) {
    try {
      if (
        action.type === 'dragEquipment' &&
        action.expectedDestination !== equipmentFingerprint(u, action.destinationId)
      ) {
        throw Error('Cambió el destino. Revisá el equipo.');
      }
      plan = planEquipmentCursorOrder(u, action, s);
      reason = inventoryOrderReason(s, u, plan.pa);
      if (plan.dropped && (s.groundItems?.length ?? 0) >= 2000) {
        throw Error('No queda espacio para dejar el objeto. Sigue en el cursor.');
      }
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    pa: s.mode === 'exploration' ? 0 : (plan?.pa ?? 0),
    valid: !reason,
    reason,
    ...(plan?.operation === 'reload'
      ? {
          operation: plan.operation,
          rounds: plan.rounds,
          partial: plan.partial,
          remainingPA: plan.remainingPA,
          actionLabel: plan.actionLabel,
          seconds: s.mode === 'exploration' && s.equipmentContext !== 'campaign' ? plan.seconds : 0,
        }
      : {}),
  };
}

function returnBattleEquipmentCursor(s, unit) {
  if (!unit.equipmentCursor) {
    return true;
  }
  const plan = planEquipmentCursorReturn(unit);
  if (plan.dropped && s.groundItems.length >= 2000) {
    return false;
  }
  replaceUnit(unit, plan.unit);
  if (plan.dropped) {
    addGroundStack(s, plan.dropped, unit);
  }
  return true;
}

export function swapHandsPreview(s, u) {
  const pa = s.mode === 'exploration' ? 0 : 4;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason) {
    try {
      planSwapHands(u);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, reason, valid: !reason };
}
export function equipLootPreview(s, u, inventoryKey, slot = 'primary') {
  const pa = BODY_SLOTS.includes(slot) ? OUTFIT_CHANGE_AP : slot === 'offhandItem' ? 4 : 6;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason) {
    try {
      planEquipLoot(u, inventoryKey, slot);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, reason, valid: !reason };
}
export function fieldDressingsPreview(s, u, inventoryKey, expectedSource) {
  const pa = FIELD_DRESSINGS_AP;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason) {
    try {
      planFieldDressings(u, inventoryKey, expectedSource);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, reason, valid: !reason };
}
export function lootPreview(s, u, action = {}) {
  const pa = 8;
  let reason = inventoryOrderReason(s, u, pa);
  if (!reason) {
    try {
      planLoot(s, u, action);
    } catch (error) {
      reason = error.message;
    }
  }
  return { pa, reason, valid: !reason };
}
/** @returns {import('./public/tactical-preview-types.ts').LootApproachPreview} */
export function lootApproachPreview(s, u, action = {}) {
  const local = lootPreview(s, u, action),
    { position } = lootSource(s, action);
  const result = (reason = local.reason, route = null) => ({
    ...local,
    type: 'loot',
    actionPa: local.pa,
    movePa: route?.cost ?? 0,
    pa: local.pa + (route?.cost ?? 0),
    destination: route ? positionOf(route) : null,
    path: route?.path ?? [],
    valid: !reason,
    reason,
  });
  if (!u || inventoryOrderReason({ ...s, mode: 'exploration' }, u, 0)) {
    return result();
  }
  if (!position || position.departure || !canSee(s, u, position)) {
    return result('El cuerpo o equipo debe estar a la vista del soldado.');
  }
  if (contactDistance(u, position) <= 1.5 && hasLineOfSight(s, u, position)) {
    return result();
  }
  // Capacity and exact source quantities must be valid before the approach.
  // This virtual preflight changes neither ownership nor position in the battle.
  const ready = lootPreview(
    { ...s, mode: 'exploration' },
    { ...u, ...positionOf(position), tacticalLevel: tacticalLevel(position) },
    action,
  );
  if (!ready.valid) {
    return result(ready.reason);
  }
  if (u.entangled) {
    return result('Primero debés liberarte de las boleadoras.');
  }
  const route = knownApproachRoute(
    s,
    u,
    (cell) => contactDistance(cell, position) <= 1.5 && hasLineOfSight(s, cell, position),
  );
  if (!route) {
    return result('No hay una ruta para acercarse y recoger el equipo.');
  }
  return result(
    s.mode !== 'exploration' && route.cost + local.pa > u.ap
      ? 'PA insuficientes para acercarse y recoger el equipo.'
      : null,
    route,
  );
}
/** @returns {import('./public/tactical-preview-types.ts').LootSearchPreview} */
export function lootSearchPreview(s, u, point) {
  let available = false;
  const result = (reason = null, route = null) => ({
    type: 'approachLoot',
    available,
    pa: route?.cost ?? 0,
    movePa: route?.cost ?? 0,
    actionPa: 0,
    destination: route ? positionOf(route) : u ? positionOf(u) : null,
    path: route?.path ?? [],
    valid: !reason,
    reason,
  });
  const reason = inventoryOrderReason({ ...s, mode: 'exploration' }, u, 0);
  if (reason) {
    return result(reason);
  }
  if (!point || !canSee(s, u, point)) {
    return result('El cuerpo o equipo debe estar a la vista del soldado.');
  }
  const at = (source) => sameCell(source, point);
  const found =
    [...s.units, ...(s.npcs ?? [])].some(
      (source) =>
        source.id !== u.id &&
        !source.departure &&
        !source.fled &&
        (source.hp <= 0 || source.unconscious || source.surrendered) &&
        at(source),
    ) ||
    s.droppedWeapons.some((source) => !source.taken && at(source)) ||
    s.groundItems.some(
      (source) => source.count > 0 && !source.heldBy && !source.containerId && at(source),
    );
  if (!found) {
    return result('No hay un cuerpo o equipo para registrar en esta casilla.');
  }
  available = true;
  if (contactDistance(u, point) <= 1.5 && hasLineOfSight(s, u, point)) {
    return result();
  }
  if (u.entangled) {
    return result('Primero debés liberarte de las boleadoras.');
  }
  const route = knownApproachRoute(
    s,
    u,
    (cell) => contactDistance(cell, point) <= 1.5 && hasLineOfSight(s, cell, point),
  );
  if (!route) {
    return result('No hay una ruta para acercarse al equipo.');
  }
  return result(
    s.mode !== 'exploration' && u.ap < route.cost
      ? 'PA insuficientes para acercarse al equipo.'
      : null,
    route,
  );
}
const wallEdgeReferenceMatches = (edge, ref) =>
  ['x', 'y', 'axis', 'tacticalLevel'].every(
    (key) =>
      ref[key] === undefined ||
      (key === 'tacticalLevel' ? tacticalLevel(edge) : edge[key]) === ref[key],
  ) &&
  (ref.wallEdgeId === undefined || ref.wallEdgeId === wallEdgeId(edge));
function environmentObject(s, ref) {
  const edge = (s.wallEdges ?? []).find(
    (edge) =>
      (ref?.kind === 'door' &&
        edge.type === 'door' &&
        (edge.doorId ?? wallEdgeId(edge)) === ref.id) ||
      (ref?.kind === 'wall' && wallEdgeId(edge) === ref.id),
  );
  if (edge) {
    return wallEdgeReferenceMatches(edge, ref) ? edge : null;
  }
  if (ref?.kind === 'door') {
    return s.tiles.find((t) => t.type === 'door' && (t.doorId ?? `door:${t.x}:${t.y}`) === ref.id);
  }
  if (ref?.kind === 'container') {
    return s.props.find((p) => p.type === 'chest' && p.id === ref.id);
  }
  if (ref?.kind === 'wall' && (ref.tacticalLevel ?? 0) === 0) {
    return s.tiles.find(
      (t) =>
        (t.tacticalLevel ?? 0) === 0 &&
        `wall:${t.x}:${t.y}` === ref.id &&
        (ref.x === undefined || ref.x === t.x) &&
        (ref.y === undefined || ref.y === t.y),
    );
  }
  return null;
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} s
 * @param {import('./public/compatibility-types.ts').TacticalPoint & {wallEdgeId?:string;axis?:'x'|'y';id?:string}} point
 * @returns {((import('./public/compatibility-types.ts').BattleTile|import('./public/compatibility-types.ts').BattleProp) & {id:string;kind:'door'|'wall'|'container';wallEdgeId?:string})|null} */
export function environmentTargetAt(s, point) {
  if (point?.wallEdgeId || point?.axis) {
    const edge = (s.wallEdges ?? []).find(
      (edge) => wallEdgeId(edge) === (point.wallEdgeId ?? point.id),
    );
    if (!edge || !wallEdgeReferenceMatches(edge, point)) {
      return null;
    }
    const kind = edge.type === 'door' ? 'door' : breachableWall(edge) ? 'wall' : null;
    return kind
      ? {
          ...edge,
          kind,
          id: kind === 'door' ? (edge.doorId ?? wallEdgeId(edge)) : wallEdgeId(edge),
          wallEdgeId: wallEdgeId(edge),
        }
      : null;
  }
  const door = s.tiles.find((t) => sameCell(t, point) && t.type === 'door');
  if (door) {
    return { ...door, kind: 'door', id: door.doorId ?? `door:${door.x}:${door.y}` };
  }
  const chest = s.props.find(
    (p) => p.type === 'chest' && propCells(p).some((t) => sameCell(t, point)),
  );
  if (chest) {
    return { ...chest, kind: 'container' };
  }
  const wall = s.tiles.find((t) => sameCell(t, point) && breachableWall(t));
  return wall ? { ...wall, kind: 'wall', id: `wall:${wall.x}:${wall.y}`, tacticalLevel: 0 } : null;
}
function observedContainerCells(s, u, object) {
  if (!u || object?.type !== 'chest') {
    return [];
  }
  const revealed = new Set(s.revealedRooms ?? []);
  return propCells(object)
    .map((point) => ({ ...object, ...point }))
    .filter((point) => isInteriorVisible(s, point, revealed) && canSee(s, u, point));
}
// A rendered footprint alone does not disclose an unopened room's contents.
export function environmentContainerVisible(s, u, object) {
  return observedContainerCells(s, u, object).length > 0;
}
function environmentReachReason(s, u, object) {
  if (!object) {
    return 'El objeto ya no está en el sector.';
  }
  if (!u || !alive(u) || !interruptAvailable(s, u) || u.knockedDown) {
    return 'El soldado no puede manejar el objeto ahora.';
  }
  const cells = object.type === 'chest' ? observedContainerCells(s, u, object) : [object];
  if (
    !cells.some(
      (p) =>
        (p.axis
          ? wallEdgeCells(p).some((cell) => sameCell(u, cell))
          : contactDistance(u, p) <= 1.5) && canSee(s, u, p),
    )
  ) {
    return 'Acércate al objeto y mira hacia él.';
  }
  return null;
}
/** @returns {import('./public/tactical-preview-types.ts').EnvironmentActionPreview} */
export function environmentPreview(s, u, ref, verb) {
  const target = environmentObject(s, ref),
    tool = u && heldTool(u);
  const unseenContainer = ref?.kind === 'container' && !environmentContainerVisible(s, u, target),
    knownTarget = unseenContainer ? null : target;
  verb ??=
    ref?.kind === 'wall'
      ? 'breach'
      : tool?.toolKey === 'pliers'
        ? 'disarm'
        : knownTarget?.locked
          ? (tool?.verb ?? 'inspect')
          : knownTarget?.open
            ? 'close'
            : 'open';
  const unseenWall = ref?.kind === 'wall' && (!target || !u || !canSee(s, u, target));
  const profile = environmentActionProfile(u ?? {}, unseenWall ? null : knownTarget, verb);
  let reason = unseenContainer
    ? 'El cofre debe estar a la vista del soldado.'
    : unseenWall
      ? 'La pared debe estar a la vista del soldado.'
      : (environmentReachReason(s, u, target) ?? profile.reason);
  if (
    !reason &&
    verb === 'close' &&
    target.type === 'door' &&
    !target.axis &&
    (s.units.some((v) => onField(v) && sameCell(v, target)) ||
      (s.npcs ?? []).some((v) => onField(v) && sameCell(v, target)) ||
      s.artillery.some((v) => sameCell(v, target)))
  ) {
    reason = 'Hay una persona o una pieza en el paso de la puerta.';
  }
  if (!reason && s.mode !== 'exploration' && u.ap < profile.pa) {
    reason = `Faltan ${formatAP(profile.pa)} PA para manejar el objeto.`;
  }
  return {
    ...profile,
    reason,
    valid: !reason,
    action: {
      type: 'environment',
      ...(u ? { unitId: u.id } : {}),
      ...(ref?.kind ? { kind: ref.kind } : {}),
      ...(ref?.id ? { id: ref.id } : {}),
      ...Object.fromEntries(
        ['wallEdgeId', 'x', 'y', 'axis', 'tacticalLevel']
          .filter((key) => ref?.[key] !== undefined)
          .map((key) => [key, ref[key]]),
      ),
      verb,
    },
  };
}
/** @returns {import('./public/tactical-preview-types.ts').EnvironmentUsePreview} */
export function environmentUsePreview(s, u, ref, verb) {
  const local = environmentPreview(s, u, ref, verb),
    target = environmentObject(s, ref);
  const result = (reason = local.reason, route = null) => ({
    ...local,
    type: 'environment',
    actionPa: local.pa,
    movePa: route?.cost ?? 0,
    pa: local.pa + (route?.cost ?? 0),
    label: route?.cost ? `Acercarse y ${local.label.toLowerCase()}` : local.label,
    destination: route ? positionOf(route) : null,
    path: route?.path ?? [],
    reason,
    valid: !reason,
  });
  if (!target || !u || !alive(u) || !interruptAvailable(s, u) || u.knockedDown) {
    return result();
  }
  const cells = target.type === 'chest' ? observedContainerCells(s, u, target) : [target];
  const visible = cells.find((point) => canSee(s, u, point));
  if (!visible) {
    return result(
      ref?.kind === 'wall' || ref?.kind === 'container'
        ? local.reason
        : 'El objeto debe estar a la vista del soldado.',
    );
  }
  if (!environmentReachReason(s, u, target)) {
    return result();
  }
  // Check the held tool, lock, known trap and occupied doorway before spending
  // movement. Only position and the AP cap are relaxed in this pure preflight.
  const readyCell = target.axis
    ? wallEdgeCells(target).find((cell) => surfaceAt(s, cell) && !surfaceAt(s, cell).blocked)
    : visible;
  const ready = environmentPreview(
    { ...s, mode: 'exploration' },
    { ...u, ...positionOf(readyCell), tacticalLevel: tacticalLevel(readyCell) },
    ref,
    local.action.verb,
  );
  if (!ready.valid) {
    return result(ready.reason);
  }
  if (u.entangled) {
    return result('Primero debés liberarte de las boleadoras.');
  }
  const route = knownApproachRoute(s, u, (cell) =>
    cells.some(
      (point) =>
        (point.axis
          ? wallEdgeCells(point).some((incident) => sameCell(cell, incident))
          : contactDistance(cell, point) <= 1.5) && canSee(s, { ...u, ...cell }, point),
    ),
  );
  if (!route) {
    return result('No hay una ruta para acercarse y usar el objeto.');
  }
  return result(
    s.mode !== 'exploration' && route.cost + local.pa > u.ap
      ? 'PA insuficientes para acercarse y usar el objeto.'
      : null,
    route,
  );
}
/** @param {string  } [expectedSource] */
/** @param {string} [expectedSource]
 * @returns {import('./public/tactical-preview-types.ts').ContainerLootPreview} */
export function containerLootPreview(s, u, ref, index, count = 1, expectedSource) {
  const target = environmentObject(s, { ...ref, kind: 'container' }),
    pa = 8;
  let reason = environmentContainerVisible(s, u, target)
      ? environmentReachReason(s, u, target)
      : 'El cofre debe estar a la vista del soldado.',
    source;
  if (!reason) {
    try {
      // Only an observed open container can disclose its selected stack. Keep
      // the full quantity/metadata so a shifted index cannot replace the item.
      extractContainerItem(target, index, 1);
      source = canonicalContent({ containerId: target.id, index, stack: target.contents[index] });
      if (
        expectedSource !== undefined &&
        (typeof expectedSource !== 'string' || expectedSource !== source)
      ) {
        throw Error('Cambió el objeto del cofre. Seleccioná el objeto de nuevo.');
      }
      if (s.mode !== 'exploration' && u.ap < pa) {
        throw Error(`Recoger el objeto requiere ${formatAP(pa)} PA.`);
      }
      const { stack } = extractContainerItem(target, index, count);
      applyItemQuantity(u, stack);
    } catch (error) {
      reason = error.message;
    }
  }
  return {
    pa,
    valid: !reason,
    reason,
    action: {
      type: 'containerLoot',
      ...(u ? { unitId: u.id } : {}),
      kind: 'container',
      ...(ref?.id ? { id: ref.id } : {}),
      index,
      count,
      ...(expectedSource !== undefined
        ? { expectedSource }
        : source
          ? { expectedSource: source }
          : {}),
    },
  };
}

/** @returns {import('./public/tactical-preview-types.ts').MedicalUsePreview} */
export function medicalUsePreview(s, u, target = u, { targetKind = 'unit' } = {}) {
  const baseCost = u ? actionCosts(s, u).heal : 0;
  let treatment = null;
  const civilian = targetKind === 'npc';
  let reason =
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
      ? 'El soldado no puede usar equipo ahora.'
      : null;
  if (!reason && !['unit', 'npc'].includes(targetKind)) {
    reason = 'El tipo de herido no es válido.';
  }
  if (!reason && u.activeSlot !== 'medical') {
    reason = 'Prepará las vendas en la mano antes de tratar una herida.';
  }
  if (
    !reason &&
    civilian &&
    (!target ||
      !s.npcs?.includes(target) ||
      target.departure ||
      target.fled ||
      (target.hp ?? 100) <= 0 ||
      !canSee(s, u, target))
  ) {
    reason = 'El habitante herido debe estar vivo y a la vista.';
  }
  if (
    !reason &&
    !civilian &&
    target?.side === u.side &&
    medicalPatientPresent(target) &&
    !medicalPatientAvailable(target)
  ) {
    reason = 'El herido está en pánico y rechaza la atención mientras está consciente.';
  }
  if (
    !reason &&
    (!target ||
      (!civilian && (target.side !== u.side || !medicalPatientAvailable(target))) ||
      contactDistance(u, target) > 1.5 ||
      !hasLineOfSight(s, u, target))
  ) {
    reason = 'El herido debe estar vivo, junto a ti y al alcance de las vendas.';
  }
  if (!reason && !u.medkits) {
    reason = 'No quedan vendas.';
  }
  if (!reason && !(u.medical > 0)) {
    reason = 'Este soldado no tiene conocimientos de primeros auxilios.';
  }
  if (!reason) {
    treatment = firstAidPlan(u, target, {
      baseCost,
      budgetAP: s.mode === 'exploration' ? Infinity : u.ap,
      targetKind,
    });
    if (!treatment.valid) {
      reason = treatment.reason;
    }
  }
  const observed =
    !reason &&
    (civilian
      ? s.npcs?.includes(target) && isInteriorVisible(s, target, new Set(s.revealedRooms ?? []))
      : s.units.includes(target)) &&
    canSee(s, u, target);
  const composureRelief = careComposureRelief(u, target, treatment, { targetKind, observed });
  return {
    allowed: !reason,
    reason,
    cost: treatment?.paCost ?? baseCost,
    treatment,
    ...(composureRelief > 0 ? { composureRelief } : {}),
  };
}

// Ordinary held-item targeting can include an approach. Explicit heal/melee
// aliases remain local actions; the composed command uses those same rules.
function knownApproachRoute(s, u, inReach) {
  const units = s.units.filter((other) => other.side === u.side || teamCanSee(s, u.side, other));
  const npcs = (s.npcs ?? []).filter((npc) => teamCanSee(s, u.side, npc));
  // Stop Dijkstra at the cheapest usable position. Ignoring the AP cap reports
  // the true combined cost even when this turn cannot afford the whole order.
  return getReachable(
    { ...s, units, npcs, artillery: knownArtillery(s, u), mode: 'exploration' },
    u,
    {
      stopAt: (cell) =>
        inReach(cell) &&
        !units.some(
          (other) => other.id !== u.id && !other.departure && other.hp > 0 && sameCell(other, cell),
        ),
    },
  )[0];
}
/** @returns {import('./public/tactical-preview-types.ts').NpcGiftPreview} */
export function npcGiftPreview(s, u, npc) {
  let beneficiaryDelivery = null;
  const actionPa = 4,
    result = (reason = null, route = null) => ({
      type: 'giveItem',
      label: 'Entregar poncho',
      actionPa,
      movePa: route?.cost ?? 0,
      pa: actionPa + (route?.cost ?? 0),
      destination: route ? positionOf(route) : null,
      path: route?.path ?? [],
      valid: !reason,
      reason,
      ...(beneficiaryDelivery ? { beneficiaryDelivery } : {}),
    });
  const unavailable = inventoryOrderReason(s, u, actionPa);
  if (unavailable) {
    return result(unavailable);
  }
  if (s.mode !== 'exploration') {
    return result('Terminá el combate antes de entregar el objeto.');
  }
  if (
    !npc ||
    !s.npcs.includes(npc) ||
    npc.departure ||
    npc.fled ||
    npc.routed ||
    (npc.hp ?? 100) <= 0 ||
    npc.unconscious ||
    !canSee(s, u, npc) ||
    !isInteriorVisible(s, npc, new Set(s.revealedRooms ?? []))
  ) {
    return result('El interlocutor debe estar disponible y a la vista.');
  }
  beneficiaryDelivery = questBeneficiaryDeliveryPreview(s, npc.id);
  if (civilianWoundedByPlayer(npc)) {
    return result('No quiere colaborar con quienes lo hirieron.');
  }
  try {
    questGiftPlan(u, npc, s);
  } catch (error) {
    return result(error.message);
  }
  const inReach = (cell) =>
    sameSurface(cell, npc) &&
    Math.abs(cell.x - npc.x) + Math.abs(cell.y - npc.y) === 1 &&
    hasLineOfSight(s, cell, npc);
  if (inReach(u)) {
    return result();
  }
  if (u.entangled) {
    return result('Primero debés liberarte de las boleadoras.');
  }
  const route = knownApproachRoute(s, u, inReach);
  return route ? result(null, route) : result('No hay una ruta para entregar el objeto.');
}
// Melee is prepared from the actual hand. Crawling remains the approach mode;
// only the final contact position is evaluated with the required upright body.
/** @returns {import('./public/tactical-preview-types.ts').MeleePreview} */
export function meleePreview(s, u, target, { approach = false } = {}) {
  const costs = u ? actionCosts(s, u) : {},
    stancePa = costs.meleeStance ?? 0,
    strikePa = costs.meleeStrike ?? 0,
    actionPa = stancePa + strikePa;
  const result = (reason = null, route = null) => ({
    type: 'melee',
    stancePa,
    strikePa,
    actionPa,
    movePa: route?.cost ?? 0,
    pa: actionPa + (route?.cost ?? 0),
    destination: route ? positionOf(route) : null,
    path: route?.path ?? [],
    valid: !reason,
    reason,
  });
  if (
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
  ) {
    return result('El combatiente no puede actuar ahora.');
  }
  if (u.knockedDown) {
    return result('El soldado está derribado: primero debés levantarte.');
  }
  if (['medical', 'tool', 'supply', 'item'].includes(u.activeSlot)) {
    return result('Prepará un arma o las manos libres antes de atacar.');
  }
  if (bladeFor(u).usable === false) {
    return result('El arma blanca necesita reparación antes de atacar.');
  }
  if (!target || !targetable(target) || target.fled || target.side === u.side) {
    return result('El objetivo no está disponible para atacar.');
  }
  if (!teamCanSee(s, u.side, target)) {
    return result('Ningún compañero puede ver ese objetivo.');
  }
  if (stancePa && u.mounted) {
    return result('Debes desmontar antes de cambiar de postura.');
  }
  const ready = (cell) => ({
      ...u,
      ...positionOf(cell),
      ...(stancePa ? { stance: 'standing', movementMode: 'walk' } : {}),
    }),
    reach = bladeFor(u).reach;
  const inReach = (cell) =>
    contactDistance(cell, target) <= reach && hasLineOfSight(s, ready(cell), target);
  let route = null;
  if (!inReach(u)) {
    if (!approach) {
      return result('Debes acercarte al enemigo para atacar.');
    }
    if (u.entangled) {
      return result('Primero debés liberarte de las boleadoras.');
    }
    route = knownApproachRoute(s, u, (cell) => contactDistance(cell, target) > 0 && inReach(cell));
    if (!route) {
      return result('No hay una ruta para acercarse y atacar.');
    }
  }
  return result(
    s.mode !== 'exploration' && u.ap < actionPa + (route?.cost ?? 0)
      ? 'PA insuficientes para completar el ataque.'
      : null,
    route,
  );
}
// A coordinate orders a deliberate swing, never an implicit attack on a body.
// Its preview depends on known geometry and approach routes, not on an unseen
// occupant. The ordinary targeted melee action remains the way to hit someone.
/** @returns {import('./public/tactical-preview-types.ts').MeleePointPreview} */
export function meleePointPreview(s, u, point, { approach = true } = {}) {
  const costs = u ? actionCosts(s, u) : {},
    stancePa = costs.meleeStance ?? 0,
    strikePa = costs.meleeStrike ?? 0,
    actionPa = stancePa + strikePa;
  const result = (reason = null, route = null) => ({
    type: 'meleePoint',
    stancePa,
    strikePa,
    actionPa,
    movePa: route?.cost ?? 0,
    pa: actionPa + (route?.cost ?? 0),
    destination: route ? positionOf(route) : null,
    path: route?.path ?? [],
    valid: !reason,
    reason,
  });
  if (
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
  ) {
    return result('El combatiente no puede actuar ahora.');
  }
  if (u.knockedDown) {
    return result('El soldado está derribado: primero debés levantarte.');
  }
  if (['medical', 'tool', 'supply', 'item'].includes(u.activeSlot)) {
    return result('Prepará un arma o las manos libres antes de atacar.');
  }
  if (bladeFor(u).usable === false) {
    return result('El arma blanca necesita reparación antes de atacar.');
  }
  if (point?.targetId !== undefined || point?.targetKind !== undefined) {
    return result('Elegí una casilla sin un objetivo personal.');
  }
  if (
    !Number.isInteger(point?.x) ||
    !Number.isInteger(point?.y) ||
    point.x < 0 ||
    point.y < 0 ||
    point.x >= s.width ||
    point.y >= s.height
  ) {
    return result('Seleccioná una casilla del mapa.');
  }
  const ground = surfaceAt(s, point);
  if (!ground) {
    return result('Seleccioná una superficie del mapa.');
  }
  if (sameCell(u, point)) {
    return result('Seleccioná otra casilla para golpear.');
  }
  if (ground.blocked || propBlocksAt(s, point.x, point.y, tacticalLevel(point))) {
    return result('La casilla está bloqueada: elegí terreno libre para golpear.');
  }
  if (stancePa && u.mounted) {
    return result('Debes desmontar antes de cambiar de postura.');
  }
  const destination = positionOf(point),
    ready = (cell) => ({
      ...u,
      ...positionOf(cell),
      ...(stancePa ? { stance: 'standing', movementMode: 'walk' } : {}),
    }),
    reach = bladeFor(u).reach;
  const inReach = (cell) =>
    contactDistance(cell, destination) > 0 &&
    contactDistance(cell, destination) <= reach &&
    hasLineOfSight(s, ready(cell), destination);
  let route = null;
  if (!inReach(u)) {
    if (!approach) {
      return result('Debes acercarte a la casilla para golpear.');
    }
    if (u.entangled) {
      return result('Primero debés liberarte de las boleadoras.');
    }
    route = knownApproachRoute(s, u, inReach);
    if (!route) {
      return result('No hay una ruta para acercarse y golpear.');
    }
  }
  return result(
    s.mode !== 'exploration' && u.ap < actionPa + (route?.cost ?? 0)
      ? 'PA insuficientes para completar el ataque.'
      : null,
    route,
  );
}
const meleeAttackResults = new WeakMap();
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} before
 * @param {import('./public/compatibility-types.ts').BattleSnapshot} after
 * @param {string} unitId
 * @returns {boolean} */
export function getMeleeAttackResult(before, after, unitId) {
  return before !== after && Boolean(meleeAttackResults.get(after)?.has(String(unitId)));
}
const careComposureResults = new WeakMap();
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} before
 * @param {import('./public/compatibility-types.ts').BattleSnapshot} after
 * @returns {import('./public/hud-types.ts').CareComposureReceipt | null} */
export function getCareComposureResult(before, after) {
  const result = careComposureResults.get(after);
  return before !== after && result ? structuredClone(result) : null;
}
function carryMeleeAttackResult(applied, resolved) {
  const completed = meleeAttackResults.get(applied);
  if (applied !== resolved && completed?.size) {
    meleeAttackResults.set(
      resolved,
      new Set([...completed, ...(meleeAttackResults.get(resolved) ?? [])]),
    );
  }
  const care = careComposureResults.get(applied);
  if (applied !== resolved && care) {
    careComposureResults.set(resolved, care);
  }
  return resolved;
}
/** @param {string|null} [escortOrder] */
export function prisonerReleasePreview(s, u, npc, escortOrder = null) {
  const escort = escortOrder !== null,
    cost = escort ? PRISONER_ESCORT_AP : PRISONER_RELEASE_AP;
  const reason =
    !u || u.side !== 'player' || !interruptAvailable(s, u) || u.energy <= 0
      ? 'El combatiente no puede actuar ahora.'
      : !npc?.detention ||
          !s.npcs?.includes(npc) ||
          npc.hp <= 0 ||
          npc.departure ||
          !canSee(s, u, npc)
        ? 'El prisionero debe estar vivo y a la vista.'
        : escort && !['follow', 'wait'].includes(escortOrder)
          ? 'La orden de escolta es inválida.'
          : escort && !npc.detention.freed
            ? 'Primero soltá las ataduras del prisionero.'
            : !escort && npc.detention.freed
              ? 'El prisionero ya está libre de ataduras.'
              : escort &&
                  npc.escort?.leaderId === u.id &&
                  npc.escort.waiting === (escortOrder === 'wait')
                ? 'El prisionero ya tiene esa orden.'
                : u.entangled ||
                    u.knockedDown ||
                    u.mounted ||
                    !['standing', 'crouched'].includes(u.stance)
                  ? 'Liberá al prisionero de pie o agachado, sin montura ni ataduras.'
                  : !sameSurface(u, npc) ||
                      dist(u, npc) > 1.5 ||
                      dist(u, npc) === 0 ||
                      !hasLineOfSight(s, u, npc)
                    ? 'Acercate a una casilla adyacente al prisionero.'
                    : s.mode !== 'exploration' && u.ap < cost
                      ? `La orden requiere ${formatAP(cost)} PA.`
                      : null;
  return { valid: !reason, reason, cost, seconds: 1 };
}
/** @returns {import('./public/tactical-preview-types.ts').ItemUsePreview | null} */
export function itemUsePreview(s, u, target, { targetKind = 'unit' } = {}) {
  if (!u || !['primary', 'blade', 'unarmed', 'medical'].includes(u.activeSlot ?? 'primary')) {
    return null;
  }
  const civilian = targetKind === 'npc',
    type = u.activeSlot === 'medical' || civilian ? 'heal' : contextualAttack(s, u, target).type;
  if (!['heal', 'melee'].includes(type)) {
    return null;
  }
  if (type === 'melee') {
    return meleePreview(s, u, target, { approach: true });
  }
  let actionPa = actionCosts(s, u).heal,
    treatment = null,
    composureRelief = 0;
  const reach = 1.5;
  const result = (reason = null, route = null) => ({
    type,
    actionPa,
    movePa: route?.cost ?? 0,
    pa: actionPa + (route?.cost ?? 0),
    destination: route ? positionOf(route) : null,
    path: route?.path ?? [],
    valid: !reason,
    reason,
    treatment,
    ...(!reason && composureRelief > 0 ? { composureRelief } : {}),
  });
  if (
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
  ) {
    return result('El combatiente no puede actuar ahora.');
  }
  if (!['unit', 'npc'].includes(targetKind)) {
    return result('El tipo de herido no es válido.');
  }
  if (
    civilian &&
    (!target ||
      !s.npcs?.includes(target) ||
      target.departure ||
      target.fled ||
      (target.hp ?? 100) <= 0 ||
      !canSee(s, u, target))
  ) {
    return result('El habitante herido debe estar vivo y a la vista.');
  }
  if (
    !civilian &&
    (!target ||
      !onField(target) ||
      (type === 'heal' && target.side !== u.side) ||
      (type === 'melee' && (target.side === u.side || target.surrendered)))
  ) {
    return result('El objetivo no está disponible para este objeto.');
  }
  if (type === 'melee' && !teamCanSee(s, u.side, target)) {
    return result('Ningún compañero puede ver ese objetivo.');
  }
  if (type === 'heal') {
    // Validate the actual supplies and patient before searching. The virtual
    // position removes only the reach check; it grants no AP, kit or treatment.
    const medical = medicalUsePreview(
      s,
      { ...u, ...positionOf(target), tacticalLevel: tacticalLevel(target) },
      target,
      { targetKind },
    );
    actionPa = medical.cost;
    treatment = medical.treatment;
    if (!medical.allowed) {
      return result(medical.reason);
    }
  }
  const inReach = contactDistance(u, target) <= reach && hasLineOfSight(s, u, target);
  if (u.knockedDown && (type !== 'heal' || !inReach)) {
    return result('El soldado está derribado: primero debés levantarte.');
  }
  if (s.mode !== 'exploration' && u.ap < actionPa) {
    return result('PA insuficientes para usar el objeto.');
  }
  if (inReach) {
    composureRelief = medicalUsePreview(s, u, target, { targetKind }).composureRelief ?? 0;
    return result();
  }
  if (u.entangled) {
    return result('Primero debés liberarte de las boleadoras.');
  }
  const route = knownApproachRoute(
    s,
    u,
    (cell) =>
      contactDistance(cell, target) > 0 &&
      contactDistance(cell, target) <= reach &&
      hasLineOfSight(s, cell, target),
  );
  if (!route) {
    return result('No hay una ruta para acercarse y usar el objeto.');
  }
  const arrived = medicalUsePreview(
    s,
    {
      ...u,
      ...positionOf(route),
      tacticalLevel: tacticalLevel(route),
      ap: Math.max(0, u.ap - route.cost),
    },
    target,
    { targetKind },
  );
  actionPa = arrived.cost;
  treatment = arrived.treatment;
  composureRelief = arrived.composureRelief ?? 0;
  return result(
    !arrived.allowed
      ? s.mode !== 'exploration' && route.cost + actionPa > u.ap
        ? 'PA insuficientes para acercarse y usar el objeto.'
        : arrived.reason
      : null,
    route,
  );
}

/** @returns {{allowed:boolean,reason:string|null,cost:number}} */
export function supplyUsePreview(s, u, target, key = u?.activeSupply) {
  const supply = Object.hasOwn(HELD_SUPPLIES, key) ? HELD_SUPPLIES[key] : null,
    cost = supply?.cost ?? 0;
  let reason =
    !u ||
    !alive(u) ||
    s.status !== 'active' ||
    (u.side === 'player' ? !interruptAvailable(s, u) : s.phase !== 'enemy')
      ? 'El soldado no puede usar equipo ahora.'
      : null;
  if (!reason && target?.departure) {
    reason = 'Esa persona ya salió del sector.';
  }
  if (!reason && !supply) {
    reason = 'Selecciona un pertrecho disponible.';
  }
  if (!reason && heldSupply(u)?.key !== key) {
    reason = 'Prepará ese pertrecho en la mano antes de usarlo.';
  }
  if (!reason && u.knockedDown && key !== 'rations') {
    reason = 'El soldado está derribado: debe ponerse de pie.';
  }
  if (!reason && !(u[key] > 0)) {
    reason = 'No queda ese pertrecho.';
  }
  if (!reason && ['torches', 'boleadoras'].includes(key) && target && !sameSurface(u, target)) {
    reason = 'El lanzamiento requiere un objetivo a la misma altura.';
  }
  if (!reason && key === 'torches') {
    if (
      !target ||
      !Number.isInteger(target.x) ||
      !Number.isInteger(target.y) ||
      !surfaceAt(s, target) ||
      surfaceAt(s, target).blocked ||
      propBlocksAt(s, target.x, target.y, tacticalLevel(target)) ||
      dist(u, target) > supply.range ||
      !hasLineOfSight(s, u, target)
    ) {
      reason = 'La antorcha debe caer en terreno accesible a ocho casillas o menos.';
    } else if (
      target.id !== undefined &&
      target.side !== u.side &&
      !teamCanSee(s, u.side, target)
    ) {
      reason = 'Ningún compañero puede ver ese objetivo.';
    }
  }
  if (!reason && key === 'boleadoras') {
    if (target?.id !== undefined) {
      const victim = s.units.find((v) => v.id === String(target.id));
      if (
        !victim ||
        victim.side === u.side ||
        !targetable(victim) ||
        dist(u, victim) > supply.range ||
        !hasLineOfSight(s, u, victim) ||
        !teamCanSee(s, u.side, victim)
      ) {
        reason = 'El blanco de las boleadoras debe estar visible y a ocho casillas o menos.';
      }
    } else if (
      !target ||
      !Number.isInteger(target.x) ||
      !Number.isInteger(target.y) ||
      !surfaceAt(s, target) ||
      surfaceAt(s, target).blocked ||
      propBlocksAt(s, target.x, target.y, tacticalLevel(target)) ||
      dist(u, target) > supply.range ||
      !hasLineOfSight(s, u, target)
    ) {
      reason = 'Las boleadoras deben caer en terreno accesible a ocho casillas o menos.';
    }
  }
  if (!reason && key === 'rations') {
    if (target?.id !== u.id) {
      reason = 'La ración se usa sobre el mismo soldado.';
    } else if (!(u.fatigue > 0) && (u.energy ?? 100) >= 100) {
      reason = 'El soldado ya está descansado.';
    }
  }
  if (!reason && s.mode !== 'exploration' && u.ap < cost) {
    reason = `Usar ${supply.name.toLowerCase()} requiere ${formatAP(cost)} PA.`;
  }
  return { allowed: !reason, reason, cost };
}

function grenadeUseOrder(s, a) {
  const actor = s.units.find((v) => v.id === String(a.unitId));
  const known =
    a.targetId === undefined
      ? null
      : [...s.units, ...(s.npcs ?? [])].find(
          (v) =>
            v.id === String(a.targetId) &&
            !v.departure &&
            (v.side === actor?.side || (actor && canSee(s, actor, v))),
        );
  const { targetId, environment, hitLocation, ...rest } = a;
  return {
    ...rest,
    type: 'throwGrenade',
    ...(targetId === undefined ? {} : known ? positionOf(known) : { x: undefined, y: undefined }),
  };
}
function apply(s, a, enemy = false, movementPath = null, maintenanceContext = null) {
  try {
    const movement = a.type === 'move' || a.type === 'climb' || a.type === 'charge';
    const actor = s.units.find((u) => u.id === String(a.unitId));
    const frameAction =
      a.type !== 'useItem'
        ? a.type
        : actor && heldGrenade(actor)
          ? 'throwGrenade'
          : actor?.activeSlot === 'medical'
            ? 'heal'
            : actor?.activeSlot === 'supply'
              ? (heldSupply(actor)?.action ?? 'useItem')
              : a.environment
                ? 'environment'
                : actor?.activeSlot === 'item' && s.npcs?.some((n) => n.id === String(a.targetId))
                  ? 'giveItem'
                  : actor
                    ? contextualAttack(
                        s,
                        actor,
                        s.units.find((u) => u.id === String(a.targetId)),
                        a,
                      ).type
                    : 'useItem';
    if (!movement) {
      recordBattleFrame(s, {
        type: 'prepare',
        unitId: String(a.unitId),
        targetId: a.targetId,
        targetKind: a.targetKind,
        action: frameAction,
      });
    }
    const accepted = applyOrder(s, a, enemy, movementPath, maintenanceContext);
    const closeCombat = ['melee', 'meleePoint', 'charge'].includes(frameAction),
      completedStrike = closeCombat && meleeAttackResults.get(s)?.has(String(a.unitId)),
      cancelledStrike = closeCombat && !completedStrike;
    if (accepted !== false) {
      recordBattleFrame(s, {
        type: 'result',
        unitId: String(a.unitId),
        targetId: a.targetId,
        targetKind: a.targetKind,
        action: frameAction,
        ...(cancelledStrike
          ? { performed: false }
          : completedStrike
            ? { contactComplete: true }
            : {}),
      });
    }
    return accepted;
  } finally {
    if (maintenanceContext) {
      autonomousRepairContexts.delete(maintenanceContext);
    }
  }
}
function applyOrder(s, a, enemy = false, movementPath = null, maintenanceContext = null) {
  if (a.type === 'useItem') {
    const user = s.units.find((v) => v.id === String(a.unitId));
    if (heldGrenade(user)) {
      a = grenadeUseOrder(s, a);
    } else if (user?.activeSlot === 'item' && s.npcs?.some((n) => n.id === String(a.targetId))) {
      a = { ...a, type: 'giveItem' };
    } else if (user?.activeSlot === 'supply') {
      const point = s.units.find((v) => v.id === String(a.targetId));
      a = {
        ...a,
        type: heldSupply(user)?.action ?? 'invalidSupply',
        ...(point ? positionOf(point) : {}),
        targetId: a.targetId ?? (user.activeSupply === 'rations' ? '' : undefined),
      };
    } else if (a.environment) {
      a = { ...a, ...a.environment, type: 'environment' };
    } else {
      a = {
        ...a,
        type:
          user?.activeSlot === 'medical'
            ? 'heal'
            : user
              ? contextualAttack(
                  s,
                  user,
                  s.units.find((v) => v.id === String(a.targetId)),
                  a,
                ).type
              : 'melee',
      };
    }
  }
  const fail = (text) => {
    if (!enemy || (u && journalVisible(s, u))) {
      s.lastError = text;
      say(s, text);
    }
    return false;
  };
  const u = s.units.find((u) => u.id === String(a.unitId));
  if (s.status !== 'active') {
    return fail('El combate ya terminó.');
  }
  if (!u || !alive(u)) {
    return fail('El soldado no puede actuar.');
  }
  if (u.side !== (enemy ? 'enemy' : 'player')) {
    return fail('No puedes dar órdenes a ese soldado.');
  }
  if (!enemy && !interruptAvailable(s, u)) {
    return fail('Ese soldado no puede actuar en esta interrupción.');
  }
  if (u.knockedDown && !['stance', 'heal', 'ration'].includes(a.type)) {
    return fail('El soldado está derribado: debe ponerse de pie.');
  }
  const observation = reactionObservation(s, u);
  if (
    a.targetKind === 'npc' &&
    a.targetId !== undefined &&
    !['heal', 'giveItem', 'free', 'prisonerEscort', 'loot', 'fire', 'melee'].includes(a.type)
  ) {
    return fail('Prepará las vendas para tratar al habitante.');
  }
  const target =
    a.type === 'giveItem' ||
    (['heal', 'free', 'prisonerEscort', 'loot', 'fire', 'melee'].includes(a.type) &&
      a.targetKind === 'npc')
      ? s.npcs?.find((n) => n.id === String(a.targetId))
      : s.units.find((u) => u.id === String(a.targetId) && !u.departure);
  if (a.type !== 'inventoryMap' && a.targetId !== undefined && !target) {
    return fail('El objetivo no está disponible en este sector.');
  }
  const pay = (n) => {
    if (!Number.isFinite(n) || n < 0 || (s.mode !== 'exploration' && u.ap < n)) {
      return false;
    }
    if (n > 0 && (lowersWeapon(a.type) || (a.type === 'look' && u.stance === 'prone'))) {
      lowerWeapon(u);
    }
    if (s.mode === 'exploration') {
      if (a.type !== 'move' && a.type !== 'climb') {
        s.actionDurationSeconds = Math.max(1, Math.ceil(n * 0.06));
      }
      return true;
    }
    spendParticipantActionPoints(u, n);
    return true;
  };
  if (a.type === 'unloadAmmunition') {
    if (!hasFirearm(u) || !u.loaded || u.reloadProgress) {
      return fail('El arma debe estar cargada y sin recarga pendiente.');
    }
    let plan;
    try {
      plan = planEquipmentUnload(u, {
        hostId: 'hand:right',
        expectedHost: equipmentFingerprint(u, 'hand:right'),
      });
    } catch (error) {
      return fail(error.message);
    }
    if (!pay(plan.pa)) {
      return fail(`Descargar requiere ${formatAP(plan.pa)} PA.`);
    }
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    sayObserved(s, [u], `${u.name} guarda la carga en sus bolsillos.`);
  } else if (a.type === 'selectAmmunitionLoad') {
    const reason = ammunitionChoiceReason(u, a.family);
    if (reason) {
      return fail(reason);
    }
    u.ammunitionChoice = a.family;
    syncUnitAmmunition(u);
    s.actionDurationSeconds = 0;
    sayObserved(s, [u], `${u.name} prepara ${AMMO_TYPES[a.family].name.toLowerCase()}.`);
  } else if (a.type === 'move' || a.type === 'climb') {
    if (u.entangled) {
      return fail('Las boleadoras inmovilizan al soldado: debe liberarse.');
    }
    let postureCost = 0;
    if (a.movement !== undefined) {
      if (!['walk', 'run', 'crouch', 'prone'].includes(a.movement)) {
        return fail('Forma de desplazamiento inválida.');
      }
      const stance = movementStance(a.movement);
      if (u.mounted && stance !== 'standing') {
        return fail('Debes desmontar antes de agacharte.');
      }
      postureCost = stanceCost(u, stance);
      if (!pay(postureCost)) {
        return fail('Faltan PA para cambiar de postura.');
      }
      u.movementMode = a.movement;
      u.stance = stance;
    }
    const movementIntent = a.movementIntent === undefined ? 'forward' : a.movementIntent,
      intentReason = movementIntentReason(u, movementIntent);
    if (intentReason) {
      return fail(intentReason);
    }
    const climbing = a.type === 'climb' ? climbPreview(s, u, a) : null;
    if (climbing && !climbing.valid) {
      return fail(climbing.reason);
    }
    const destination = { x: a.x, y: a.y, tacticalLevel: a.tacticalLevel ?? tacticalLevel(u) };
    // Plan from observed occupants; inspect the actual field one step at a time.
    // Hidden people must not reject a distant route or secretly divert it.
    const observed = (point) =>
      u.side === 'player' ? teamCanSee(s, u.side, point) : canSee(s, u, point);
    const planning = {
      ...s,
      units: s.units.filter((v) => v.side === u.side || observed(v)),
      npcs: (s.npcs ?? []).filter(observed),
      artillery: knownArtillery(s, u),
    };
    const path = climbing
      ? { cost: climbing.pa, path: [climbing.destination] }
      : (movementPath ??
        getReachable(planning, u, {
          movementIntent,
          stopAt: (point) => sameCell(point, destination),
        })[0]);
    if (!path || path.cost === 0) {
      return fail('Destino inaccesible o puntos de acción insuficientes.');
    }
    const exploring = s.mode === 'exploration',
      setupSeconds = postureCost > 0 ? Math.max(1, Math.ceil(postureCost * 0.06)) : 0;
    u.braced = false;
    u.overwatch = false;
    u.lastMovePath = [];
    s.actionDurationSeconds = setupSeconds;
    let spent = postureCost,
      steps = 0;
    if (exploring && setupSeconds) {
      advanceExplorationAction(s, setupSeconds);
      if (alive(u)) {
        detectContact(s);
      }
    }
    if (exploring && setupSeconds) {
      checkpointSectorOperation(s);
    }
    for (const p of path.path) {
      SectorTimeBudget.restore(s).assertCanStartOperation();
      if (!alive(u) || (exploring && s.mode !== 'exploration')) {
        break;
      }
      // A planned route uses known occupancy. An unseen obstruction can
      // stop that route, but cannot secretly select a different path around it.
      if (
        occupied(s, p.x, p.y, u.id, tacticalLevel(p)) ||
        artilleryStepBlocked(s, u, p) ||
        !Number.isFinite(movementStepCost(s, u, u, p, { movementIntent }))
      ) {
        if (!steps) {
          return fail('La ruta está bloqueada.');
        }
        sayObserved(s, [u], `${u.name} se detiene: la ruta está bloqueada.`);
        break;
      }
      const vertical = !sameSurface(u, p) ? climbStep(s, u, u, p) : null;
      if (vertical && (u.energy ?? 100) < vertical.energy) {
        if (!steps) {
          return fail('Falta energía para trepar.');
        }
        sayObserved(s, [u], `${u.name} se detiene: falta energía para trepar.`);
        break;
      }
      const stepObservation = reactionObservation(s, u);
      const factor = vertical ? 1 : movementFactor(u, p),
        step = movementStepCost(s, u, u, p, { movementIntent });
      if (!pay(step)) {
        break;
      }
      spent += step;
      steps++;
      const seconds = vertical
        ? vertical.seconds
        : fasterSeconds(
            Math.ceil(
              (u.movementMode === 'run' ? 1 : u.movementMode === 'prone' ? 5 : 3) *
                stealthAPMultiplier(u) *
                factor *
                intentFactor(movementIntent),
            ),
          );
      s.actionDurationSeconds += seconds;
      const dir = `${p.x - u.x},${p.y - u.y}`;
      u.momentum =
        movementIntent === 'preserveFacing' ? 0 : dir === u.lastDirection ? u.momentum + 1 : 1;
      u.lastDirection = dir;
      if (movementIntent !== 'preserveFacing' && (u.x !== p.x || u.y !== p.y)) {
        u.facing = directionTo(u, p);
      }
      u.x = p.x;
      u.y = p.y;
      if (p.tacticalLevel !== undefined || u.tacticalLevel !== undefined) {
        u.tacticalLevel = tacticalLevel(p);
      }
      if (vertical) {
        u.momentum = 0;
        lowerWeapon(u);
      }
      investigateNoise(s, u);
      // Save only reached cells, including authored climb identity. The browser
      // animates this route without planning the same order a second time.
      u.lastMovePath.push({ ...p });
      delete u.lastTargetId;
      delete u.lastShotPosition;
      if (u.mounted && u.mount && u.mount.stamina > 0) {
        u.ridingPracticeTiles ??= [];
        const key = `${u.x},${u.y}`;
        if (!u.ridingPracticeTiles.includes(key)) {
          u.ridingPracticeTiles.push(key);
          practice(u, 'ridingSkill');
        }
      }
      exhaust(
        s,
        u,
        vertical
          ? vertical.energy
          : movementStepEnergy(s, u, tile(s, p.x, p.y, tacticalLevel(p)), factor),
      );
      if (exploring) {
        advanceExplorationAction(s, seconds);
      }
      emitNoise(s, u, 'move');
      rememberContacts(s);
      recordBattleFrame(s, { type: 'step', unitId: u.id, action: a.type });
      if (
        u.stealthMode &&
        !u.mounted &&
        s.units.some((v) => v.side !== u.side && alive(v) && dist(v, u) <= 12) &&
        !s.units.some((v) => v.side !== u.side && alive(v) && canSee(s, v, u))
      ) {
        u.practiceTiles ??= [];
        const key = `${u.x},${u.y}`;
        if (!u.practiceTiles.includes(key)) {
          u.practiceTiles.push(key);
          practice(u, 'agility');
          practice(u, 'stealth');
        }
      }
      if (carriedWeight(u) > carryCapacity(u)) {
        u.strengthTraining++;
        if (u.strengthTraining >= 30) {
          practice(u, 'strength', 40);
          u.strengthTraining = 0;
        }
      }
      const contact = detectContact(s);
      if (exploring) {
        checkpointSectorOperation(s);
      }
      if (!alive(u) || contact) {
        break;
      }
      if (s.mode === 'combat' && reactionFire(s, u, stepObservation)) {
        break;
      }
      if (!alive(u) || s.status !== 'active') {
        break;
      }
    }

    sayObserved(
      s,
      [u],
      u.side === 'player'
        ? `${u.name} ${movementIntent === 'preserveFacing' ? 'se desplaza sin girar' : 'avanza'} ${steps} ${steps === 1 ? 'casilla' : 'casillas'}${exploring ? '' : ` (${formatAP(spent)} PA)`}.`
        : `${u.name} avanza.`,
      `${u.name} avanza.`,
    );
  } else if (a.type === 'throwGrenade') {
    const point = positionOf(a),
      preview = grenadeThrowPreview(s, u, point, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (u.stance !== 'standing') {
      return fail('Ponete de pie antes de lanzar la granada.');
    }
    const grenade = heldGrenade(u),
      source = { ...positionOf(u), height: absoluteBodyHeight(s, u, 'muzzle') },
      intended = intendedCivilian(s, u, point);
    const hit = random(s) * 100 < preview.chance,
      end = hit ? point : grenadeScatter(s, u, point, preview.range),
      flight = grenadeFlight(s, u, end);
    if (!flight.landing || flight.impact.kind === 'invalid') {
      return fail('No hay una trayectoria válida para la granada.');
    }
    const visible = journalVisible(s, u),
      extracted = extractItemQuantity(u, grenade.slot, 1);
    if (!pay(preview.pa)) {
      return fail('PA insuficientes.');
    }
    extracted.unit.ap = u.ap;
    replaceUnit(u, extracted.unit);
    lowerWeapon(u);
    u.facing = preview.costs.facing;
    u.momentum = 0;
    u.overwatch = false;
    u.braced = false;
    delete u.lastTargetId;
    delete u.lastShotPosition;
    // A failed period grenade becomes a finite, recoverable but unusable object.
    // Delayed malfunction fuses and physical bounces remain separate work.
    const detonated = grenade.record.condition >= 100 || random(s) * 100 < grenade.record.condition;
    if (visible) {
      recordBattleFrame(s, {
        type: 'effect',
        unitId: u.id,
        action: 'throwGrenade',
        grenadeVisual: {
          source,
          impact: flight.impact,
          landing: flight.landing,
          points: flight.points,
          radius: GRENADE_THROW.radius,
          detonated,
          visible: true,
        },
      });
    }
    if (detonated) {
      grenadeBlast(s, u, flight.landing, intended);
      if (visible) {
        say(s, `${u.name}: explosión de granada.`);
      }
    } else {
      addGroundStack(s, { ...extracted.stack, condition: 0 }, flight.landing);
      emitNoise(s, u, 'knife', flight.landing);
      if (visible) {
        say(s, `${u.name}: la granada no explota y queda inutilizada.`);
      }
    }
    if (visible) {
      grenadeThrowVisuals.set(s, {
        source,
        impact: flight.impact,
        landing: flight.landing,
        points: flight.points,
        radius: GRENADE_THROW.radius,
        detonated,
        visible: true,
      });
    }
  } else if (a.type === 'throwKnife') {
    const point = target ?? { ...positionOf(a), stance: 'standing', mounted: false },
      preview = knifeThrowPreview(s, u, point, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (u.stance !== 'standing' || preview.costs.turn) {
      return fail('Ponete de pie y mirá hacia el objetivo antes de lanzar.');
    }
    const knife = heldThrowingKnife(u),
      source = { ...positionOf(u), height: absoluteBodyHeight(s, u, 'muzzle') },
      height = absoluteBodyHeight(s, point, preview.hitLocation),
      intended = target ? null : intendedCivilian(s, u, point);
    const accuracy = knifeThrowChance(u, spaceDistance(s, u, point), preview.aim, knife),
      hit = random(s) * 100 < accuracy;
    const end = hit ? point : scatteredShotDestination(s, u, point),
      flightState = !hit && target ? { ...s, units: s.units.filter((v) => v.id !== target.id) } : s;
    const flight = knifeFlight(flightState, u, end, preview.hitLocation, {
      destinationHeight: height,
    });
    if (!flight.landing || flight.impact.kind === 'invalid') {
      return fail('No hay una trayectoria válida para el facón.');
    }
    const shown = knownKnifeFlight(flightState, u, end, preview.hitLocation, {
        destinationHeight: height,
      }),
      visible = journalVisible(s, u);
    const amount = knifeThrowDamage(u, knife),
      extracted = extractItemQuantity(u, knife.slot, 1);
    replaceUnit(u, extracted.unit);
    if (!pay(preview.pa)) {
      return fail('PA insuficientes.');
    }
    u.momentum = 0;
    u.overwatch = false;
    u.braced = false;
    delete u.lastTargetId;
    delete u.lastShotPosition;
    emitNoise(s, u, 'knife');
    if (visible) {
      recordBattleFrame(s, {
        type: 'effect',
        unitId: u.id,
        action: 'throwKnife',
        knifeVisual: {
          source,
          impact: shown.impact,
          landing: shown.landing,
          weapon: knife.record.weapon,
          visible: true,
        },
      });
    }
    let victim = flightVictim(s, flight),
      stored = false;
    if (victim) {
      victim = physicalImpact(s, victim, amount, u, {
        kind: 'knife',
        hitLocation: flight.hitLocation,
        intentional: victim === intended,
      });
      if (flight.victimKind !== 'npc') {
        if (victim.side !== u.side) {
          practice(u, 'marksmanship');
          practice(u, 'agility');
        }
        try {
          replaceUnit(victim, applyItemQuantity(victim, extracted.stack));
          stored = true;
        } catch {
          /* A full pack leaves the exact knife at the supported impact cell. */
        }
      }
    }
    if (!stored) {
      addGroundStack(s, extracted.stack, flight.landing);
    }
    exhaust(s, u, preview.costs.energy);
    sayObserved(s, [u], `${u.name} lanza el facón que llevaba en la mano.`);
    if (visible) {
      knifeThrowVisuals.set(s, {
        source,
        impact: shown.impact,
        landing: shown.landing,
        weapon: knife.record.weapon,
        visible: true,
      });
    }
  } else if (['fire', 'firePoint'].includes(a.type) && hasFirearm(u) && !firearmServiceable(u)) {
    return fail(BROKEN_FIREARM_REASON);
  } else if (['fire', 'firePoint'].includes(a.type) && pairedPistol(u)) {
    const pointShot = a.type === 'firePoint',
      hitLocation = a.hitLocation ?? 'torso';
    if (pointShot) {
      const preview = pointFirePreview(s, u, a, a.aim);
      if (!preview.valid) {
        return fail(preview.reason);
      }
      if (a.targetId !== undefined) {
        return fail('El disparo a una casilla usa coordenadas, no una persona.');
      }
      if (hitLocation !== 'torso') {
        return fail('El disparo a una casilla apunta a una altura fija.');
      }
    } else {
      if (!HIT_LOCATIONS.includes(hitLocation)) {
        return fail('Selecciona torso, cabeza o piernas.');
      }
      if (!target || target.side === u.side || !targetable(target)) {
        return fail('Selecciona un enemigo activo.');
      }
      if (!teamCanSee(s, u.side, target)) {
        return fail('Ningún compañero puede ver ese objetivo.');
      }
      if (!shotLocationsFor(target).includes(hitLocation)) {
        return fail('Un objetivo cuerpo a tierra tiene una sola zona de tiro.');
      }
      if (!hasLineOfSight(s, u, target)) {
        return fail('No hay línea de tiro.');
      }
    }
    const point = Object.freeze(
        pointShot ? { ...positionOf(a), stance: 'standing', mounted: false } : { ...target },
      ),
      aim = clamp(Math.floor(Number.isFinite(a.aim) ? a.aim : 0), 0, 4);
    // Geometry belongs to this order's admitted intent. The second discharge
    // still traces the current bodies, including a fallen or departed target.
    const intent = Object.freeze({
      point,
      destinationHeight: absoluteBodyHeight(s, point, hitLocation),
      intended: pointShot ? intendedCivilian(s, u, point) : target,
    });
    const costs = actionCosts(s, u, point),
      penalty = pistolPairPenalty(u),
      other = u.offHand;
    // Both shots commit to this aim before smoke, damage or repeat-target memory.
    const shots = [
      { record: u, view: { ...u }, hand: 'principal' },
      { record: other, view: secondaryPistolView(u, other), hand: 'secundaria' },
    ].map((shot) => ({
      ...shot,
      chance: shotAccuracy(s, shot.view, point, aim, hitLocation, pointShot, penalty),
      risk: ignitionRisk(s, shot.view),
    }));
    if (!pay(costs.fire + aim * costs.aim)) {
      return fail('Faltan puntos de acción para disparar ambas pistolas.');
    }
    u.weaponReady = true;
    u.momentum = 0;
    u.facing = directionTo(u, point);
    if (pointShot) {
      delete u.lastTargetId;
      delete u.lastShotPosition;
    } else {
      u.lastTargetId = target.id;
      u.lastShotPosition = positionOf(u);
    }
    sayObserved(s, [u], `${u.name} dispara ambas pistolas.`, `${u.name} dispara.`);
    for (const shot of shots) {
      if (dischargeFirearm(s, shot.record, shot.risk) === FirearmDischarge.Misfire) {
        sayObserved(
          s,
          [u],
          `${u.name}: fallo de chispa en la mano ${shot.hand}. La carga se conserva.`,
          `${u.name}: fallo de chispa.`,
        );
        continue;
      }

      const notifyCivilians = emitNoise(s, u, 'fire', u, { deferCivilians: true });
      withBattleShotHand(shot.hand === 'secundaria' ? 'offhand' : 'primary', () => {
        if (pointShot) {
          pointFireImpact(s, shot.view, point, aim, u, shot.chance, intent);
        } else {
          practice(u, 'marksmanship', 2);
          if (isShotLoad(weaponFor(shot.view))) {
            shotLoadFireImpact(s, shot.view, target, aim, hitLocation, u, shot.chance, intent);
          } else {
            const hit = random(s) * 100 < shot.chance;
            directedFireImpact(s, shot.view, target, hitLocation, hit, u, intent);
            if (!hit && !isCivilianBody(s, target)) {
              target.morale = Math.max(0, target.morale - 4);
              sayObserved(
                s,
                [u],
                `${u.name} falla con la mano ${shot.hand} (${shot.chance}%).`,
                `${u.name} dispara sin acertar al punto elegido.`,
              );
            }
          }
        }
      });
      // Hearing this shot cannot change the silhouette that it already struck.
      notifyCivilians();
      s.smoke.push({ ...positionOf(u), radius: 1, turns: 3 });
    }
  } else if (a.type === 'firePoint') {
    const preview = pointFirePreview(s, u, a, a.aim);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (a.targetId !== undefined) {
      return fail('El disparo a una casilla usa coordenadas, no una persona.');
    }
    if (a.hitLocation !== undefined && a.hitLocation !== 'torso') {
      return fail('El disparo a una casilla apunta a una altura fija.');
    }
    if (!pay(preview.pa)) {
      return fail('PA insuficientes.');
    }
    u.weaponReady = true;
    u.momentum = 0;
    u.facing = directionTo(u, a);
    delete u.lastTargetId;
    delete u.lastShotPosition;
    const preparedAccuracy = shotAccuracy(
      s,
      u,
      { ...a, stance: 'standing' },
      preview.aim,
      'torso',
      true,
    );
    if (dischargeFirearm(s, u, ignitionRisk(s, u)) === FirearmDischarge.Misfire) {
      sayObserved(
        s,
        [u],
        `${u.name}: fallo de chispa. La carga se conserva${s.mode === 'exploration' ? '. Volvé a cebar la cazoleta.' : `; cebar cuesta ${formatAP(actionCosts(s, u).reprime)} PA.`}`,
        `${u.name}: fallo de chispa.`,
      );
    } else {
      const notifyCivilians = emitNoise(s, u, 'fire', u, { deferCivilians: true });
      pointFireImpact(s, u, a, preview.aim, u, preparedAccuracy);
      notifyCivilians();
      s.smoke.push({ ...positionOf(u), radius: 1, turns: 3 });
      sayObserved(
        s,
        [u],
        `${u.name} dispara hacia ${a.x + 1}, ${a.y + 1}. El disparo puede alcanzar a cualquiera en su trayectoria.`,
      );
    }
  } else if (a.type === 'fire') {
    const hitLocation = a.hitLocation ?? 'torso';
    if (!HIT_LOCATIONS.includes(hitLocation)) {
      return fail('Selecciona torso, cabeza o piernas.');
    }
    if (!target || target.side === u.side || !targetable(target)) {
      return fail('Selecciona un enemigo activo.');
    }
    if (!hasFirearm(u)) {
      return fail('Este soldado lleva un arma blanca: acércate para atacar.');
    }
    if (!teamCanSee(s, u.side, target)) {
      return fail('Ningún compañero puede ver ese objetivo.');
    }
    if (!shotLocationsFor(target).includes(hitLocation)) {
      return fail('Un objetivo cuerpo a tierra tiene una sola zona de tiro.');
    }
    if (u.jammed) {
      return fail('La cazoleta falló: vuelve a cebar el arma.');
    }
    if (u.loaded < 1) {
      return fail('El arma está descargada.');
    }
    if (!hasLineOfSight(s, u, target)) {
      return fail('No hay línea de tiro.');
    }
    const aim = clamp(Math.floor(Number.isFinite(a.aim) ? a.aim : 0), 0, 4),
      w = weaponFor(u),
      chance = shotAccuracy(s, u, target, aim, hitLocation);
    if (!pay(actionCosts(s, u, target).fire + aim * actionCosts(s, u, target).aim)) {
      return fail('Faltan puntos de acción para disparar.');
    }
    u.weaponReady = true;
    u.momentum = 0;
    u.facing = directionTo(u, target);
    u.lastTargetId = target.id;
    u.lastShotPosition = positionOf(u);
    const risk = ignitionRisk(s, u);
    if (dischargeFirearm(s, u, risk) === FirearmDischarge.Misfire) {
      sayObserved(
        s,
        [u],
        `${u.name}: fallo de chispa. La carga se conserva${s.mode === 'exploration' ? '. Volvé a cebar la cazoleta.' : `; cebar cuesta ${formatAP(actionCosts(s, u).reprime)} PA.`}`,
        `${u.name}: fallo de chispa.`,
      );
    } else {
      const notifyCivilians = emitNoise(s, u, 'fire', u, { deferCivilians: true });
      practice(u, 'marksmanship', 2);
      s.smoke.push({ ...positionOf(u), radius: 1, turns: 3 });
      if (isShotLoad(w)) {
        shotLoadFireImpact(s, u, target, aim, hitLocation, u, chance);
      } else {
        const hit = random(s) * 100 < chance;
        directedFireImpact(s, u, target, hitLocation, hit);
        if (!hit && !isCivilianBody(s, target)) {
          target.morale = Math.max(0, target.morale - 4);
          sayObserved(
            s,
            [u],
            `${u.name} dispara sin acertar al punto elegido (${chance}%).`,
            `${u.name} dispara sin acertar al punto elegido.`,
          );
        }
      }
      notifyCivilians();
    }
  } else if (a.type === 'swapHands') {
    let next;
    try {
      next = planSwapHands(u);
    } catch (error) {
      return fail(error.message);
    }
    if (!pay(4)) {
      return fail('Cambiar de mano requiere 1 PA.');
    }
    next.ap = u.ap;
    replaceUnit(u, next);
    sayObserved(s, [u], `${u.name} prepara el arma de la otra mano.`);
  } else if (a.type === 'weaponMode') {
    if (!hasFirearm(u)) {
      return fail('Prepará un arma de fuego en la mano.');
    }
    if (!['fire', 'melee'].includes(a.mode)) {
      return fail('Elegí disparo o combate cercano.');
    }
    if (u.weaponMode === a.mode) {
      return fail('Ese modo ya está seleccionado.');
    }
    u.weaponMode = a.mode;
    sayObserved(
      s,
      [u],
      `${u.name}: ${a.mode === 'fire' ? 'disparo' : fixedBayonetFor(u) ? 'estocada de bayoneta' : 'culatazo'}.`,
    );
    return true;
  } else if (a.type === 'reload') {
    if (!hasFirearm(u)) {
      return fail('Las armas blancas no necesitan recarga.');
    }
    if (u.jammed && firearmServiceable(u)) {
      return fail('Primero debes volver a cebar el arma.');
    }
    const plan = reloadPlan(u, s);
    if (!plan.totalPA) {
      return fail(plan.reason ?? 'No falta carga o no quedan cartuchos compatibles.');
    }
    if (!plan.pa || !pay(plan.pa)) {
      return fail('Faltan puntos de acción para recargar.');
    }
    const exploring = s.mode === 'exploration';
    const completed = exploring ? advanceExplorationReload(s, u, plan) : plan;
    if (!exploring) {
      applyReloadPlan(u, plan);
    }
    emitNoise(s, u, 'reload');
    u.momentum = 0;
    const subject =
      plan.hands?.length === 2
        ? ' ambas pistolas'
        : plan.hands?.[0]?.hand === 'offhand'
          ? ' la pistola de la segunda mano'
          : '';
    if (exploring) {
      sayObserved(
        s,
        [u],
        `${u.name} ${completed.partial ? 'interrumpe la recarga' : 'recarga'}${subject} (${completed.seconds} s).${completed.partial ? ' Conserva el trabajo realizado.' : ''}`,
        `${u.name} recarga su arma.`,
      );
    } else {
      sayObserved(
        s,
        [u],
        plan.partial
          ? `${u.name} avanza la recarga${subject ? ' de' + subject : ''} (${formatAP(plan.pa)} PA). Carga ${plan.rounds} cartuchos; faltan ${formatAP(plan.remainingPA)} PA para completar la recarga.`
          : `${u.name} recarga${subject} (${formatAP(plan.pa)} PA).${plan.offhandPending ? ' La segunda pistola espera: faltan PA para completar su recarga.' : ''}`,
        `${u.name} recarga su arma.`,
      );
    }
  } else if (a.type === 'reprime') {
    const plan = reprimePlan(u, s);
    if (plan.reason) {
      return fail(plan.reason);
    }
    if (!pay(plan.pa)) {
      return fail(`Cebar requiere ${formatAP(plan.pa)} PA.`);
    }
    for (const hand of plan.hands) {
      const gun = hand === 'offhand' ? u.offHand : u;
      gun.jammed = false;
      practice(u, 'mechanical');
    }
    const subject =
      plan.hands.length === 2
        ? 'las cazoletas de ambas pistolas'
        : plan.hands[0] === 'offhand'
          ? 'la cazoleta de la segunda mano'
          : 'la cazoleta';
    sayObserved(
      s,
      [u],
      `${u.name} vuelve a cebar ${subject}.${plan.pending ? ' La segunda pistola todavía necesita cebado.' : ''}`,
    );
  } else if (a.type === 'melee' || a.type === 'meleePoint') {
    if (u.activeSlot === 'item') {
      return fail('Este objeto no sirve para atacar. Guardalo o elegí un arma.');
    }
    if (u.activeSlot === 'tool') {
      return fail('La herramienta se usa sobre un objeto del entorno.');
    }
    if (u.activeSlot === 'supply') {
      return fail('Usa el pertrecho que llevas en la mano.');
    }
    if (u.activeSlot === 'medical') {
      return fail('El equipo de curación se usa sobre un compañero herido.');
    }
    const pointStrike = a.type === 'meleePoint',
      destination = pointStrike ? positionOf(a) : target;
    const preview = () =>
      pointStrike ? meleePointPreview(s, u, a, { approach: false }) : meleePreview(s, u, target);
    const plan = preview();
    if (!plan.valid) {
      return fail(plan.reason);
    }
    let preparationSeconds = 0;
    if (plan.stancePa) {
      const before = {
          mode: s.mode,
          phase: s.phase,
          units: s.units.map((other) => ({ id: other.id, reactionTurn: other.reactionTurn })),
        },
        position = positionOf(u),
        exploring = s.mode === 'exploration';
      if (apply(s, { type: 'stance', unitId: u.id, stance: 'standing' }, enemy) === false) {
        return false;
      }
      if (exploring) {
        preparationSeconds = s.actionDurationSeconds;
        advanceExplorationAction(s, preparationSeconds);
        checkEnd(s);
        detectContact(s);
      }
      if (!approachCompleted(before, s, u.id, { destination: position }) || !preview().valid) {
        sayObserved(s, [u], `${u.name} se detiene antes de atacar. Revisá la situación.`);
        return true;
      }
    }
    const blade = bladeFor(u),
      meleeCost = actionCosts(s, u).meleeStrike;
    if (!pay(meleeCost)) {
      return fail(`El ataque requiere ${formatAP(meleeCost)} PA.`);
    }
    if (preparationSeconds) {
      s.actionDurationSeconds += preparationSeconds;
    }
    const completed = meleeAttackResults.get(s) ?? new Set();
    completed.add(u.id);
    meleeAttackResults.set(s, completed);
    const direction = `${Math.sign(destination.x - u.x)},${Math.sign(destination.y - u.y)}`,
      bonus = 1 + (direction === u.lastDirection ? Math.min(u.momentum, 5) * 0.1 : 0);
    u.facing = directionTo(u, destination);
    emitNoise(s, u, 'melee');
    if (pointStrike || blade.id === FISTS.id) {
      const finishContact = presentMeleeContact(s, u, pointStrike ? null : target, a.type);
      if (pointStrike) {
        sayObserved(s, [u], `${u.name} golpea hacia la casilla con ${blade.name.toLowerCase()}.`);
      } else {
        const chance = unarmedChance(u, target, { aware: canSee(s, target, u) });
        if (random(s) * 100 < chance) {
          const impact = unarmedImpact(u);
          damage(
            s,
            target,
            impact.damage,
            u,
            false,
            'torso',
            Math.max(0, impact.breathLoss - Math.ceil(impact.damage / 2)),
          );
          practice(u, 'agility');
          if (target.unconscious) {
            sayObserved(s, [target], `${target.name} queda inconsciente por el golpe.`);
          }
        } else {
          sayObserved(
            s,
            [u],
            `${u.name} falla el golpe (${chance}%).`,
            `${u.name} falla el golpe.`,
          );
        }
      }
      finishContact();
    } else {
      meleeStrike(s, u, target, blade.damage * bonus);
    }
    u.momentum = 0;
  } else if (a.type === 'charge') {
    if (u.stance === 'prone') {
      return fail('Primero debés levantarte para cargar.');
    }
    if (tacticalLevel(u) !== 0 || (target && tacticalLevel(target) !== 0)) {
      return fail('La carga requiere terreno al nivel del suelo.');
    }
    if (['medical', 'tool', 'supply', 'item'].includes(u.activeSlot)) {
      return fail('Prepara un arma antes de atacar.');
    }
    const blade = bladeFor(u);
    if (blade.usable === false) {
      return fail('El arma blanca necesita reparación antes de atacar.');
    }
    if (blade.id === -1) {
      return fail('Prepará una hoja o una bayoneta fijada para cargar.');
    }
    if (blade.id === 0) {
      return fail('Acércate al enemigo para golpear con las manos vacías.');
    }
    if (!target || !targetable(target) || target.side === u.side) {
      return fail('Selecciona un enemigo para cargar.');
    }
    const dx = target.x - u.x,
      dy = target.y - u.y;
    if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) {
      return fail('La carga exige una línea recta.');
    }
    let path = line(u, target);
    const contact = path.findIndex((p) => dist(p, target) <= blade.reach);
    path = dist(u, target) <= blade.reach ? [] : path.slice(0, contact + 1);
    if (!path.length && dist(u, target) > blade.reach) {
      return fail('No hay espacio para cargar.');
    }
    let previous = u,
      cost = actionCosts(s, u).melee;
    for (const p of path) {
      const t = tile(s, p.x, p.y);
      if (!t || t.blocked || occupied(s, p.x, p.y, u.id) || artilleryStepBlocked(s, previous, p)) {
        return fail('La carga está bloqueada.');
      }
      const step = movementStepCost(s, u, previous, p);
      if (!Number.isFinite(step)) {
        return fail('La carga no puede atravesar una esquina.');
      }
      cost += step;
      previous = p;
    }
    if (!hasLineOfSight(s, u, target)) {
      return fail('No hay un paso libre hasta el objetivo.');
    }
    if (u.ap < Math.ceil(cost)) {
      return fail('Faltan puntos de acción para completar la carga.');
    }
    u.lastMovePath = [];
    let stopped = false;
    for (const p of path) {
      const stepObservation = reactionObservation(s, u);
      const factor = movementFactor(u, p),
        step = movementStepCost(s, u, u, p);
      if (u.ap < step) {
        stopped = true;
        break;
      }
      spendParticipantActionPoints(u, step);
      lowerWeapon(u);
      u.facing = directionTo(u, p);
      u.x = p.x;
      u.y = p.y;
      u.lastMovePath.push({ ...p });
      investigateNoise(s, u);
      delete u.lastTargetId;
      delete u.lastShotPosition;
      exhaust(
        s,
        u,
        Math.ceil(movementEnergy({ ...u, movementMode: 'run' }, tile(s, p.x, p.y)) * factor),
      );
      emitNoise(s, { ...u, movementMode: 'run', stealthMode: false }, 'move');
      rememberContacts(s);
      recordBattleFrame(s, { type: 'step', unitId: u.id, action: 'charge' });
      if (!alive(u)) {
        stopped = true;
        break;
      }
      const interrupted = reactionFire(s, u, stepObservation);
      interceptCharge(s, u, target);
      if (interrupted || !alive(u) || s.status !== 'active') {
        stopped = true;
        break;
      }
    }
    if (stopped) {
      sayObserved(s, [u], `${u.name} detiene la carga antes de alcanzar al enemigo.`);
      checkEnd(s);
      return true;
    }
    const impactObservation = reactionObservation(s, u);
    lowerWeapon(u);
    spendParticipantActionPoints(u, u.ap);
    if (!alive(u)) {
      sayObserved(s, [u], `${u.name} no logra completar la carga.`);
      checkEnd(s);
      return true;
    }
    u.facing = directionTo(u, target);
    emitNoise(s, u, 'melee');
    meleeStrike(
      s,
      u,
      target,
      blade.damage *
        (1 + path.length * 0.1) *
        (u.mounted ? 1.25 : 1) *
        (hasCharacterAbility(u, 'mounted_charge') && u.mounted ? 1.2 : 1),
      { action: 'charge' },
    );
    if (hasCharacterAbility(u, 'mounted_intimidation') && u.mounted) {
      for (const levy of s.units.filter(
        (v) =>
          v.side !== u.side &&
          alive(v) &&
          dist(v, u) <= 4 &&
          (v.militia || v.levy || v.marksmanship < 60),
      )) {
        levy.morale = Math.max(0, levy.morale - 25);
        if (levy.morale < 15) {
          rout(s, levy);
        }
      }
      sayObserved(s, [u], `${u.name} aterroriza a las levas con su carga montada.`);
    }
    target.morale = Math.max(0, target.morale - 15);
    holdMorale(s, target);
    if (alive(target) && target.morale < 15) {
      rout(s, target);
    }
    u.momentum = 0;
    sayObserved(
      s,
      [u],
      u.side === 'player'
        ? `${u.name} ejecuta una carga de ${path.length} casillas con ${blade.name}.`
        : `${u.name} ataca con ${blade.name}.`,
    );
    checkEnd(s);
    reactionFire(s, u, impactObservation);
  } else if (['artillery', 'artilleryReload', 'artilleryMove', 'artilleryPivot'].includes(a.type)) {
    const gun = s.artillery.find((g) => g.id === a.artilleryId),
      spec = artilleryProfile(s, gun);
    if (!gun || !spec || gun.side !== u.side || contactDistance(u, gun) > 1.5) {
      return fail('Debes estar junto a una pieza de artillería propia.');
    }
    if (tacticalLevel(gun) !== 0 || tacticalLevel(u) !== 0 || tacticalLevel(target ?? a) !== 0) {
      return fail('La artillería necesita posiciones y blancos al nivel del suelo.');
    }
    const costs = artilleryCosts(s, u, gun),
      loading = a.type === 'artilleryReload' ? artilleryReloadPreview(s, u, gun) : null;
    const cost = loading
      ? loading.pa
      : costs[{ artillery: 'fire', artilleryMove: 'move', artilleryPivot: 'pivot' }[a.type]];
    const crew = loading ?? artilleryCrewPlan(s, u, gun, cost);
    if (crew.reason) {
      return fail(crew.reason);
    }
    const assigned = crew.crew.map((id) => s.units.find((v) => v.id === id));
    if (a.type === 'artilleryMove') {
      const dx = a.x - gun.x,
        dy = a.y - gun.y;
      if (!Number.isInteger(a.x) || !Number.isInteger(a.y) || Math.abs(dx) + Math.abs(dy) !== 1) {
        return fail('La pieza se arrastra una casilla horizontal o vertical por orden.');
      }
      const positions = [
          { x: a.x, y: a.y },
          ...assigned.map((v) => ({ x: v.x + dx, y: v.y + dy })),
        ],
        ids = new Set(assigned.map((v) => v.id));
      if (new Set(positions.map(spaceKey)).size !== positions.length) {
        return fail('La pieza y su dotación necesitan casillas distintas.');
      }
      if (
        [
          { from: gun, to: positions[0] },
          ...assigned.map((v, i) => ({ from: v, to: positions[i + 1] })),
        ].some(({ from, to }) => wallMovementBlocked(s, from, to))
      ) {
        return fail('La pieza y su dotación no pueden atravesar una pared.');
      }
      if (
        positions.some(
          (p) =>
            propBlocksAt(s, p.x, p.y) ||
            !tile(s, p.x, p.y) ||
            tile(s, p.x, p.y).blocked ||
            tile(s, p.x, p.y).type === 'water' ||
            s.units.some((v) => onField(v) && !ids.has(v.id) && sameCell(v, p)) ||
            (s.npcs ?? []).some((v) => onField(v) && sameCell(v, p)) ||
            residentPositionPoints(s).some((position) => sameCell(position, p)) ||
            s.artillery.some((g) => g !== gun && sameCell(g, p)),
        )
      ) {
        return fail('La pieza y su dotación no caben en ese terreno.');
      }
      gun.x = a.x;
      gun.y = a.y;
      for (const v of assigned) {
        v.x += dx;
        v.y += dy;
      }
      sayObserved(s, [u], `${u.name} dirige el arrastre de ${spec.name}.`);
    } else if (a.type === 'artilleryPivot') {
      if (
        !Number.isInteger(a.x) ||
        !Number.isInteger(a.y) ||
        !tile(s, a.x, a.y) ||
        dist(gun, a) < 1
      ) {
        return fail('Indica una casilla hacia la cual orientar la pieza.');
      }
      gun.facing = Math.atan2(a.y - gun.y, a.x - gun.x);
      sayObserved(
        s,
        [u],
        `${spec.name} gira hacia la nueva línea de tiro.`,
        `${u.name} gira la pieza de artillería.`,
      );
    } else if (a.type === 'artilleryReload') {
      if (loading.rounds) {
        gun.loaded = true;
        gun.ammo--;
        delete gun.reloadProgress;
      } else if (loading.progress > 0) {
        gun.reloadProgress = loading.progress;
      }
      emitNoise(s, u, 'reload', gun);
      sayObserved(
        s,
        [u],
        loading.partial
          ? `${u.name} dirige la recarga de ${spec.name}: ${formatAP(cost)} PA por artillero; faltan ${formatAP(loading.remainingPA)} PA por artillero.`
          : `${u.name} completa la recarga de ${spec.name}${s.mode === 'exploration' ? '' : ` (${formatAP(cost)} PA por artillero)`}.`,
        `${u.name} trabaja en la recarga de la pieza de artillería.`,
      );
    } else {
      if (!gun.loaded) {
        return fail('Primero hay que recargar la pieza.');
      }
      const point = target || { x: a.x, y: a.y };
      if (
        !Number.isInteger(point.x) ||
        !Number.isInteger(point.y) ||
        !tile(s, point.x, point.y) ||
        dist(gun, point) < 1 ||
        dist(gun, point) > spec.range
      ) {
        return fail(`Objetivo fuera del alcance de ${spec.range} casillas o no válido.`);
      }
      const facing = Math.atan2(point.y - gun.y, point.x - gun.x);
      if (
        Number.isFinite(gun.facing) &&
        Math.abs(Math.atan2(Math.sin(facing - gun.facing), Math.cos(facing - gun.facing))) >
          Math.PI / 4
      ) {
        return fail('Gira la pieza antes de disparar fuera de su arco frontal.');
      }
      const intended = target ? null : intendedCivilian(s, u, point);
      gun.facing = facing;
      gun.loaded = false;
      const notifyCivilians = emitNoise(s, u, 'explosion', gun, { deferCivilians: true });
      s.smoke.push({ x: gun.x, y: gun.y, radius: 2, turns: 3 });
      const trace = artilleryShotTrace(s, u, gun, point, a.mode);
      // This second trace is read-only presentation, not a second shot. It uses
      // observed bodies/terrain with the existing grid rules and consumes no RNG.
      // Hidden force loss or a private stop cannot supply the display endpoint.
      const displayState = {
        ...s,
        units: s.units.filter((v) => playerObservedBody(s, v)),
        npcs: (s.npcs ?? []).filter((v) => playerObservedBody(s, v)),
        wallEdges: (s.wallEdges ?? []).filter((edge) => teamCanSee(s, 'player', edge)),
        tiles: s.tiles.map((t) => (playerObservedBody(s, t) ? t : { ...t, blocked: false })),
      };
      const displayTrace = artilleryShotTrace(displayState, u, gun, point, a.mode),
        displayStop = displayTrace.events.find((event) => event.type === 'stop' && event.edgeId),
        displayEnd = displayStop ?? displayTrace.cells.at(-1);
      // The grid trace has no metric trajectory height. Display height is explicit
      // ground-relative artwork, not a new collision or ballistics calculation.
      const displayPoint = (p) => ({
        ...positionOf(p),
        tacticalLevel: tacticalLevel(p),
        height: (surfaceHeight(s, p) ?? 0) + 0.65,
      });
      const displayContact = displayStop
        ? {
            edgeId: displayStop.edgeId,
            point: {
              ...positionOf(displayStop),
              tacticalLevel: tacticalLevel(displayStop),
              height: displayStop.height,
            },
          }
        : null;
      const artilleryVisual = {
        source: displayPoint(gun),
        destination: displayPoint(point),
        ...(displayEnd ? { displayEnd: displayContact?.point ?? displayPoint(displayEnd) } : {}),
        ...(displayContact ? { displaySurfaceContact: displayContact } : {}),
        cannonId: gun.id,
        canister: a.mode === 'canister',
        discharge: true,
        impacts: [],
      };
      const terminal =
        displayEnd && displayState.tiles.find((t) => t.x === displayEnd.x && t.y === displayEnd.y);
      if (displayContact) {
        const edge = displayState.wallEdges.find((edge) => wallEdgeId(edge) === displayStop.edgeId);
        artilleryVisual.impacts.push({
          ...displayContact.point,
          outcome: 'cover',
          material: edge.material ?? 'adobe',
          surfaceContact: displayContact,
        });
      } else if (
        displayTrace.events.some((event) => event.type === 'stop') ||
        (terminal?.blocked && ['water', 'cliff'].includes(terminal.type))
      ) {
        artilleryVisual.impacts.push({
          ...displayPoint(displayEnd),
          outcome: 'cover',
          material: terminal?.material ?? (terminal?.type === 'cliff' ? 'stone' : terminal?.type),
        });
      }
      recordBattleFrame(s, {
        type: 'projectile',
        unitId: u.id,
        action: 'artillery',
        artilleryVisual,
      });
      const observedStructures = new Set(
        trace.events.filter((event) => {
          const ground = event.edgeId
            ? (s.wallEdges ?? []).find((edge) => wallEdgeId(edge) === event.edgeId)
            : tile(s, event.x, event.y);
          return (
            ground &&
            (event.edgeId ? teamCanSee(s, 'player', ground) : playerObservedBody(s, ground))
          );
        }),
      );
      for (const event of trace.events) {
        if (event.type === 'impact') {
          const victim = flightVictim(s, { ...event, victimId: event.unitId }),
            contact = displayPoint(victim),
            hp = victim.hp;
          physicalImpact(s, victim, event.damage, u, {
            kind: 'artillery',
            projectile: false,
            intentional: victim === intended,
          });
          if (victim.hp < hp) {
            artilleryVisual.impacts.push({
              ...contact,
              outcome: 'hit',
              victimId: victim.id,
              victimKind: event.victimKind ?? 'unit',
            });
          }
          if (event.victimKind !== 'npc' && a.mode === 'canister' && alive(victim)) {
            victim.morale = Math.max(0, victim.morale - 12);
            if (victim.morale < 15) {
              rout(s, victim);
            }
          }
        } else if (event.type === 'breach') {
          const ground = event.edgeId
              ? (s.wallEdges ?? []).find((edge) => wallEdgeId(edge) === event.edgeId)
              : tile(s, event.x, event.y),
            contact = event.edgeId ? event : displayPoint(ground),
            material = ground.material ?? (event.stone ? 'stone' : 'adobe');
          if (event.edgeId || ground.structureDamage !== undefined) {
            destroyStructure(ground, event.edgeId ? 'edge' : 'surface');
          } else {
            ground.blocked = false;
            ground.blocksSight = false;
            ground.type = 'rubble';
            ground.cover = 20;
            delete ground.obstacleHeight;
            delete ground.projectileResistance;
          }
          artilleryVisual.impacts.push({ ...contact, outcome: 'cover', material });
          const message = `La bala abre una brecha en ${event.stone ? 'la piedra' : 'el adobe'}.`;
          say(s, message);
          if (observedStructures.has(event)) {
            recordPublicCombatMessage(s, message);
          }
        } else {
          const message = 'La bala se detiene contra la fortificación.';
          say(s, message);
          if (observedStructures.has(event)) {
            recordPublicCombatMessage(s, message);
          }
        }
      }
      recordBattleFrame(s, { type: 'impact', unitId: u.id, action: 'artillery', artilleryVisual });
      notifyCivilians();
      sayObserved(
        s,
        [u],
        a.mode === 'canister'
          ? `${spec.name} barre el frente con metralla.`
          : `${spec.name} dispara una bala rasa que atraviesa su línea de tiro.`,
        `${u.name} dispara la pieza de artillería.`,
      );
    }
    // Metadata enriches this successful action's existing frames. It creates no
    // extra playback step and does not issue orders or spend another crew budget.
    recordBattleFrame(s, {
      type: 'crew',
      unitId: u.id,
      action: a.type,
      crewIds: assigned.map((v) => v.id),
    });
    for (const v of assigned) {
      lowerWeapon(v);
      if (s.mode !== 'exploration') {
        spendParticipantActionPoints(v, cost);
      }
      if (a.type === 'artillery' || (a.type === 'artilleryReload' && loading.rounds)) {
        practice(v, 'explosives', a.type === 'artillery' ? 2 : 1);
      }
    }
    if (s.mode === 'exploration') {
      s.actionDurationSeconds = Math.max(1, Math.ceil(cost * 0.06));
    }
  } else if (a.type === 'door' || a.type === 'environment' || a.type === 'breach') {
    const ref =
      a.type === 'door'
        ? { ...a, kind: 'door', id: a.doorId ?? environmentTargetAt(s, a)?.id }
        : a.type === 'breach'
          ? (environmentTargetAt(s, a) ??
            (a.wallEdgeId || a.axis
              ? null
              : {
                  kind: 'wall',
                  id: `wall:${a.x}:${a.y}`,
                  x: a.x,
                  y: a.y,
                  tacticalLevel: a.tacticalLevel ?? 0,
                }))
          : a;
    const object = environmentObject(s, ref);
    const verb =
      a.type === 'breach'
        ? 'breach'
        : a.type === 'door'
          ? typeof a.open === 'boolean'
            ? a.open
              ? 'open'
              : 'close'
            : object?.open
              ? 'close'
              : 'open'
          : a.verb;
    const preview = environmentPreview(s, u, ref, verb);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const result = resolveEnvironmentInteraction(u, object, {
      verb: preview.verb,
      ...(preview.requiresRoll ? { roll: random(s) } : {}),
    });
    replaceUnit(u, result.unit);
    pay(result.pa);
    replaceUnit(object, result.target);
    u.facing = directionTo(u, edgePoint(object));
    for (const [skill, amount] of Object.entries(result.practice)) {
      practice(u, skill, amount);
    }
    if (result.damage || result.breathLoss) {
      damage(
        s,
        u,
        result.damage,
        { name: 'La trampa' },
        false,
        'torso',
        Math.max(0, result.breathLoss - Math.ceil(result.damage / 2)),
      );
    }
    if (result.noiseKind) {
      emitNoise(s, { ...u, activeSlot: 'unarmed' }, result.noiseKind, edgePoint(object));
    }
    sayObserved(s, [u], `${u.name}: ${result.message}`);
  } else if (a.type === 'containerLoot') {
    const preview = containerLootPreview(s, u, a, a.index, a.count ?? 1, a.expectedSource);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const object = environmentObject(s, { ...a, kind: 'container' }),
      extracted = extractContainerItem(object, a.index, a.count ?? 1);
    replaceUnit(u, applyItemQuantity(u, extracted.stack));
    replaceUnit(object, extracted.target);
    pay(preview.pa);
    sayObserved(s, [u], `${u.name} recoge el objeto del cofre.`);
  } else if (a.type === 'throwTorch') {
    const point = target ?? positionOf(a),
      preview = supplyUsePreview(s, u, point, 'torches');
    if (!preview.allowed) {
      return fail(preview.reason);
    }
    pay(preview.cost);
    u.torches--;
    clearEmptySupply(u);
    s.lights.push({
      id: `torch-${u.id}-${s.turn}-${s.lights.length}`,
      type: 'torch',
      ...positionOf(point),
      radius: 4,
      intensity: 1,
      turns: s.weather.rain > 50 ? 4 : 8,
      age: 0,
    });
    if (dist(u, point) > 0) {
      u.facing = directionTo(u, point);
    }
    sayObserved(s, [u], `${u.name} lanza una antorcha encendida.`);
  } else if (a.type === 'look') {
    const preview = lookPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (!pay(preview.pa)) {
      return fail('PA insuficientes.');
    }
    u.momentum = 0;
    if (preview.prepare) {
      u.weaponReady = true;
      sayObserved(
        s,
        [u],
        `${u.name} pone ${weaponFor(u).name} en posición de tiro${s.mode === 'exploration' ? '' : ` (${formatAP(preview.pa)} PA)`}.`,
      );
    } else {
      if (turnLowersWeapon(u, preview.pa)) {
        lowerWeapon(u);
      }
      u.facing = preview.facing;
      investigateNoise(s, u);
      delete u.lastTargetId;
      delete u.lastShotPosition;
      sayObserved(
        s,
        [u],
        `${u.name} gira para observar${s.mode === 'exploration' ? '' : ` (${formatAP(preview.pa)} PA)`}.`,
      );
    }
  } else if (a.type === 'stealth') {
    if (typeof a.enabled !== 'boolean') {
      return fail('Indica si quieres activar el sigilo.');
    }
    if (a.enabled && u.mounted) {
      return fail('Debes desmontar antes de avanzar con sigilo.');
    }
    u.stealthMode = a.enabled;
    s.actionDurationSeconds = 0;
    sayObserved(
      s,
      [u],
      `${u.name} ${a.enabled ? 'avanzará con sigilo' : 'deja de avanzar con sigilo'}.`,
    );
  } else if (a.type === 'movement') {
    if (!['walk', 'run', 'crouch', 'prone'].includes(a.movement)) {
      return fail('Elige caminar, correr, agacharte o arrastrarte.');
    }
    const stance = movementStance(a.movement);
    if (u.mounted && stance !== 'standing') {
      return fail('Debes desmontar antes de agacharte.');
    }
    const cost = stanceCost(u, stance);
    if (!pay(cost)) {
      return fail(`Cambiar de postura requiere ${formatAP(cost)} PA.`);
    }
    u.movementMode = a.movement;
    u.stance = stance;
    u.momentum = 0;
    sayObserved(s, [u], `${u.name} cambia su forma de desplazarse.`);
  } else if (cursorOrders.has(a.type)) {
    const preview = equipmentCursorPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planEquipmentCursorOrder(u, a, s);
    if (plan.operation !== 'reload' || !pay(plan.pa)) {
      return fail('Faltan puntos de acción para recargar.');
    }
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    emitNoise(s, u, 'reload');
    sayObserved(
      s,
      [u],
      `${u.name} ${plan.partial ? 'avanza la recarga de' : 'recarga'} ${WEAPONS[plan.host].name}${s.mode === 'exploration' ? '' : ` (${formatAP(plan.pa)} PA)`}.${plan.partial ? ` Faltan ${formatAP(plan.remainingPA)} PA para completar la recarga.` : ''}`,
    );
  } else if (a.type === 'unloadEquipment') {
    const preview = equipmentUnloadPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planEquipmentUnload(u, a);
    if (!pay(plan.pa)) {
      return fail('Descargar requiere 3 PA.');
    }
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    emitNoise(s, u, 'reload');
    sayObserved(
      s,
      [u],
      `${u.name} descarga ${WEAPONS[plan.host].name} y guarda ${plan.count} cartucho(s).`,
    );
  } else if (a.type === 'attachment') {
    const preview = equipmentAttachmentPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planEquipmentAttachment(u, a);
    if (!pay(plan.pa)) {
      return fail(`Cambiar el accesorio requiere ${formatAP(plan.pa)} PA.`);
    }
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    emitNoise(s, u, 'reload');
    sayObserved(
      s,
      [u],
      `${u.name} ${plan.operation === 'detach' ? 'retira la bayoneta al cursor' : plan.swapped ? 'cambia la bayoneta del arma' : 'fija la bayoneta al arma'}${s.mode === 'exploration' ? '' : ` (${formatAP(plan.pa)} PA)`}.`,
    );
  } else if (a.type === 'fitBayonet' || a.type === 'removeBayonet') {
    const fitting = a.type === 'fitBayonet',
      pa = fitting ? FIT_BAYONET_AP : REMOVE_BAYONET_AP;
    let plan;
    try {
      plan = fitting
        ? planFitBayonet(u, a.item)
        : planRemoveBayonet(u, a.destination ?? 'inventory');
    } catch (error) {
      return fail(error.message);
    }
    if (!pay(pa)) {
      return fail(`Cambiar la bayoneta requiere ${formatAP(pa)} PA.`);
    }
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    emitNoise(s, u, 'reload');
    sayObserved(
      s,
      [u],
      `${u.name} ${fitting ? 'fija la bayoneta correspondiente al fusil' : 'retira la bayoneta del fusil'}${s.mode === 'exploration' ? '' : ` (${formatAP(pa)} PA)`}.`,
    );
  } else if (a.type === 'steal') {
    const preview = stealPreview(s, u, target);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planStealWeapon(u, target),
      chance = weaponStealChance(u, target, { aware: canSee(s, target, u) });
    pay(preview.pa);
    if (random(s) * 100 < chance) {
      plan.receiver.ap = u.ap;
      replaceUnit(u, plan.receiver);
      replaceUnit(target, plan.source);
      practice(u, 'dexterity');
      sayObserved(
        s,
        [u, target],
        `${u.name} quita ${weaponFor(u).name} a ${target.name}. El enemigo aún puede combatir.`,
      );
    } else {
      sayObserved(s, [u, target], `${u.name} no logra quitar el arma a ${target.name}.`);
    }
    u.facing = directionTo(u, target);
    u.momentum = 0;
    u.braced = false;
    u.overwatch = false;
    delete u.lastTargetId;
    delete u.lastShotPosition;
    exhaust(s, u, 8);
    emitNoise(s, { ...u, activeSlot: 'unarmed' }, 'melee');
  } else if (a.type === 'giveItem') {
    const preview = npcGiftPreview(s, u, target);
    if (!preview.valid || preview.path.length) {
      return fail(preview.reason ?? 'Acercate al interlocutor para entregar el objeto.');
    }
    const sourceId = u.activeItem,
      plan = questGiftPlan(u, target, s);
    pay(preview.actionPa);
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    lowerWeapon(u);
    if (plan.accepted) {
      target.questGifts = plan.gifts;
      commitQuestBeneficiary(s, plan.quest, target.id);
    }
    if (plan.quest.beneficiaries) {
      recordNpcGiftResult(
        s,
        { ...a, sourceId, count: 1, x: target.x, y: target.y },
        target,
        plan.accepted ? 'accepted' : 'refused',
        plan.text,
      );
    }
    sayObserved(
      s,
      [u],
      plan.accepted
        ? `${u.name}: ${plan.label} a ${target.name}. Recibidos: ${plan.gifts.length}/${plan.required}.`
        : `${target.name}: «${plan.text}»`,
    );
  } else if (a.type === 'equipLoot') {
    const preview = equipLootPreview(s, u, a.inventoryKey, a.slot ?? 'primary');
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const next = planEquipLoot(u, a.inventoryKey, a.slot ?? 'primary');
    pay(preview.pa);
    next.ap = u.ap;
    replaceUnit(u, next);
    sayObserved(
      s,
      [u],
      a.slot === 'offhandItem'
        ? `${u.name} ${a.inventoryKey === null ? 'guarda el objeto de la segunda mano' : 'sostiene ' + itemDescriptor(u, a.inventoryKey).label + ' en la segunda mano'}.`
        : BODY_SLOTS.includes(a.slot)
          ? `${u.name} ${a.inventoryKey === null ? 'guarda su vestimenta en un bolsillo grande' : 'se pone ' + itemDescriptor(u, a.slot).label}.`
          : `${u.name} equipa ${weaponFor(u).name} y guarda el arma desplazada.`,
    );
  } else if (a.type === 'craftDressings') {
    const preview = fieldDressingsPreview(s, u, a.inventoryKey, a.expectedSource);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planFieldDressings(u, a.inventoryKey, a.expectedSource);
    if (!pay(preview.pa)) {
      return fail(`Preparar vendas requiere ${formatAP(preview.pa)} PA.`);
    }
    plan.unit.ap = u.ap;
    lowerWeapon(plan.unit);
    replaceUnit(u, plan.unit);
    sayObserved(s, [u], `${u.name} prepara tres vendas con una camisa de lino.`);
  } else if (a.type === 'moveEquipment') {
    const preview = equipmentPlacementPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planEquipmentPlacement(u, a);
    pay(plan.pa);
    plan.unit.ap = u.ap;
    replaceUnit(u, plan.unit);
    sayObserved(s, [u], `${u.name} cambia el equipo de ranura.`);
  } else if (a.type === 'movePocket') {
    const reason = inventoryOrderReason(s, u, 0);
    if (reason) {
      return fail(reason);
    }
    let next;
    try {
      next = planPocketMove(
        u,
        a.sourceId,
        a.destinationId,
        a.expectedSource,
        a.expectedDestination,
        a.count,
      );
    } catch (error) {
      return fail(error.message);
    }
    pay(0);
    replaceUnit(u, next);
    sayObserved(s, [u], `${u.name} ordena sus bolsillos.`);
  } else if (a.type === 'inventoryMap') {
    let plan;
    try {
      plan = planInventoryMap(s, u, a);
    } catch (error) {
      return fail(error.message);
    }
    if (plan.kind === 'gift') {
      if (plan.path.length) {
        return fail('Acercate al interlocutor para entregar el objeto.');
      }
      let decision;
      try {
        decision = questGiftDecision(plan.target, plan.extraction.stack, s);
      } catch (error) {
        return fail(error.message);
      }
      pay(plan.cost);
      if (decision.accepted) {
        plan.extraction.unit.ap = u.ap;
        lowerWeapon(plan.extraction.unit);
        replaceUnit(u, plan.extraction.unit);
        plan.target.questGifts = decision.gifts;
        commitQuestBeneficiary(s, null, plan.target.id);
      }
      recordNpcGiftResult(
        s,
        plan.action,
        plan.target,
        decision.accepted ? 'accepted' : 'refused',
        decision.text,
      );
      sayObserved(s, [u], `${plan.target.name}: «${decision.text}»`);
    } else {
      replaceUnit(u, plan.extraction.unit);
      pay(plan.cost);
      if (plan.kind === 'relay') {
        for (const step of plan.route.slice(1, -1)) {
          const helper = s.units.find((other) => other.id === step.id);
          lowerWeapon(helper);
          if (s.mode !== 'exploration') {
            spendParticipantActionPoints(helper, step.pa);
          }
        }
        if (s.mode === 'exploration') {
          s.actionDurationSeconds = plan.route.length - 1;
        }
      }
      const caught = plan.target && (plan.kind !== 'throw' || random(s) * 100 < plan.chance);
      if (caught) {
        replaceUnit(plan.target, plan.received);
        lowerWeapon(plan.target);
        if (plan.kind === 'throw' && s.mode !== 'exploration') {
          spendParticipantActionPoints(plan.target, 2);
        }
        sayObserved(
          s,
          [u, plan.target],
          `${u.name} entrega ${a.count ?? 1} × ${plan.name} a ${plan.target.name}.`,
        );
      } else {
        addGroundStack(s, plan.extraction.stack, plan.landing);
        s.groundItems.at(-1).knownToPlayer = true;
        sayObserved(
          s,
          plan.target ? [u, plan.target] : [u],
          plan.target
            ? `${plan.target.name} no atrapa el objeto. Queda en el suelo a sus pies.`
            : `${u.name} ${plan.kind === 'throw' ? 'arroja' : 'deja'} ${a.count ?? 1} × ${plan.name} en el suelo.`,
        );
      }
    }
  } else if (a.type === 'dropSupply' || a.type === 'transferSupply') {
    if (a.slot !== undefined || a.inventoryKey !== undefined) {
      return fail('Elegí solamente el suministro y la cantidad.');
    }
    const giving = a.type === 'transferSupply',
      preview = giving
        ? supplyTransferPreview(s, u, target, a.item, a.count)
        : supplyDropPreview(s, u, a.item, a.count);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = legacySupplyPlan(u, a.item, a.count, giving ? target : null);
    replaceUnit(u, plan.source);
    pay(preview.pa);
    if (giving) {
      replaceUnit(target, plan.target);
    } else {
      for (const stack of plan.stacks) {
        addGroundStack(s, stack, u, 'supply');
        const ground = s.groundItems.at(-1);
        if (Object.hasOwn(SUPPLY_ITEMS, stack.item)) {
          ground.type = stack.item;
        }
      }
    }
    sayObserved(
      s,
      giving ? [u, target] : [u],
      giving
        ? `${u.name} entrega los suministros a ${target.name}.`
        : `${u.name} deja los suministros en el suelo.`,
    );
  } else if (a.type === 'drop') {
    const preview = dropPreview(s, u, a.item, a.count ?? 1);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const extracted = extractItemQuantity(u, a.item, a.count ?? 1);
    replaceUnit(u, extracted.unit);
    pay(preview.pa);
    addGroundStack(s, extracted.stack, u);
    sayObserved(s, [u], `${u.name} deja el objeto en el suelo.`);
  } else if (a.type === 'transfer') {
    const preview = transferPreview(s, u, target, a.item, a.count ?? 1);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (
      a.transferKind !== undefined &&
      (a.transferKind !== preview.kind ||
        JSON.stringify(a.transferRoute) !== JSON.stringify(preview.route.map((v) => v.id)))
    ) {
      return fail('Cambió la entrega. Revisa el destinatario y los PA antes de confirmar.');
    }
    const transfer = transferItemQuantity(u, target, a.item, a.count ?? 1);
    replaceUnit(u, transfer.source);
    pay(preview.pa);
    if (preview.kind === 'relay') {
      for (const step of preview.route.slice(1, -1)) {
        const helper = s.units.find((v) => v.id === step.id);
        lowerWeapon(helper);
        if (s.mode !== 'exploration') {
          spendParticipantActionPoints(helper, step.pa);
        }
      }
      if (s.mode === 'exploration') {
        s.actionDurationSeconds = preview.route.length - 1;
      }
    }
    if (preview.kind !== 'throw' || random(s) * 100 < preview.chance) {
      replaceUnit(target, transfer.target);
      lowerWeapon(target);
      if (preview.kind === 'throw' && s.mode !== 'exploration') {
        spendParticipantActionPoints(target, 2);
      }
      sayObserved(
        s,
        [u, target],
        `${u.name} entrega el objeto a ${target.name}${
          preview.kind === 'relay'
            ? ' a través de ' +
              preview.route
                .slice(1, -1)
                .map((v) => v.name)
                .join(', ')
            : ''
        }.`,
      );
    } else {
      addGroundStack(s, transfer.stack, target);
      sayObserved(s, [target], `${target.name} no atrapa el objeto. Queda en el suelo a sus pies.`);
    }
  } else if (a.type === 'loot') {
    const preview = lootPreview(s, u, a);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planLoot(s, u, a);
    commitLoot(u, plan);
    pay(preview.pa);
    sayObserved(s, [u], `${u.name} recoge el equipo seleccionado.`);
  } else if (a.type === 'lootBatch') {
    const preview = lootBatchPreview(s, u, a.items);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    const plan = planLootBatch(s, u, a.items);
    for (const unit of s.units) {
      replaceUnit(
        unit,
        plan.units.find((next) => next.id === unit.id),
      );
    }
    s.npcs = plan.npcs;
    s.groundItems = plan.groundItems;
    s.droppedWeapons = plan.droppedWeapons;
    pay(preview.pa);
    sayObserved(
      s,
      [u],
      `${u.name} recoge ${a.items.length} objeto(s) seleccionados${s.mode === 'exploration' ? '' : ` (${formatAP(preview.pa)} PA)`}.`,
    );
  } else if (a.type === 'boleadoras') {
    const point = target ?? positionOf(a),
      preview = supplyUsePreview(s, u, point, 'boleadoras');
    if (!preview.allowed) {
      return fail(preview.reason);
    }
    pay(preview.cost);
    u.boleadoras--;
    clearEmptySupply(u);
    if (dist(u, point) > 0) {
      u.facing = directionTo(u, point);
    }
    if (target) {
      target.entangled = true;
      target.mounted = false;
      exhaust(s, target, 20);
      s.groundItems.push({
        id: `bola-${u.id}-${s.turn}-${s.groundItems.length}`,
        type: 'boleadoras',
        ...positionOf(target),
        count: 1,
        heldBy: target.id,
      });
      sayObserved(s, [u, target], `${u.name} enreda a ${target.name} con las boleadoras.`);
    } else {
      s.groundItems.push({
        id: `bola-${u.id}-${s.turn}-${s.groundItems.length}`,
        type: 'boleadoras',
        ...positionOf(point),
        count: 1,
      });
      sayObserved(s, [u], `${u.name} lanza las boleadoras a una casilla.`);
    }
  } else if (a.type === 'prisonerEscort') {
    const preview = prisonerReleasePreview(s, u, target, a.escortOrder ?? 'invalid');
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (!pay(preview.cost)) {
      return fail('PA insuficientes.');
    }
    recordPrisonerEscort(s, u, target, a.escortOrder === 'wait');
    sayObserved(
      s,
      [u],
      `${u.name} indica a ${target.name} que ${a.escortOrder === 'wait' ? 'espere aquí' : 'lo siga'}.`,
    );
  } else if (a.type === 'free' && a.targetKind === 'npc') {
    const preview = prisonerReleasePreview(s, u, target);
    if (!preview.valid) {
      return fail(preview.reason);
    }
    if (!pay(preview.cost)) {
      return fail('PA insuficientes.');
    }
    lowerWeapon(u);
    recordPrisonerRelease(s, u, target);
    sayObserved(
      s,
      [u],
      `${u.name} libera de las ataduras a ${target.name}. Te seguirá cuando pueda caminar.`,
    );
  } else if (a.type === 'free') {
    if (!u.entangled) {
      return fail('El soldado no está enredado.');
    }
    if (!pay(15)) {
      return fail('Soltarse requiere 3,75 PA.');
    }
    u.entangled = false;
    for (const g of s.groundItems) {
      if (g.heldBy === u.id) {
        g.heldBy = null;
      }
    }
    sayObserved(s, [u], `${u.name} se libera de las boleadoras.`);
  } else if (a.type === 'repair') {
    const plan = firearmMaintenancePreview(s, u, maintenanceContext);
    if (!plan.valid) {
      return fail(plan.reason);
    }
    if (!pay(plan.pa)) {
      return fail(`Mantener el mecanismo requiere ${formatAP(plan.pa)} PA.`);
    }
    spendRepairMaterials(u, plan.materialCost);
    practice(u, 'mechanical', 3);
    u.condition = Math.min(100, u.condition + plan.gain);
    sayObserved(s, [u], `${u.name} mantiene y ajusta el mecanismo.`);
  } else if (a.type === 'ration') {
    const preview = supplyUsePreview(s, u, a.targetId === undefined ? u : target, 'rations');
    if (!preview.allowed) {
      return fail(preview.reason);
    }
    pay(preview.cost);
    u.rations--;
    clearEmptySupply(u);
    recoverFatigue(u, 10, 20);
    sayObserved(
      s,
      [u],
      `${u.name} come una ración y recupera fuerzas. Las heridas requieren vendas.`,
    );
  } else if (a.type === 'brace') {
    if (u.stance === 'prone') {
      return fail('Primero debés levantarte para preparar la guardia.');
    }
    if (!fixedBayonetFor(u)) {
      return fail('Se necesita una bayoneta preparada para recibir la carga.');
    }
    if (u.ap < 16) {
      return fail('Reserva al menos 4 PA para detener una carga.');
    }
    u.braced = true;
    sayObserved(s, [u], `${u.name} mantiene la bayoneta fijada en guardia.`);
  } else if (a.type === 'weapon') {
    let next;
    try {
      next = planMainHandEquipment(u, a);
    } catch (error) {
      return fail(error.message);
    }
    if (!pay(4)) {
      return fail('Cambiar de objeto requiere 1 PA.');
    }
    next.ap = u.ap;
    replaceUnit(u, next);
    sayObserved(s, [u], `${u.name} prepara ${weaponFor(u).name}.`);
  } else if (a.type === 'overwatch') {
    if (u.overwatch) {
      u.overwatch = false;
      sayObserved(s, [u], `${u.name} deja de cubrir el frente.`);
    } else {
      if (hasFirearm(u) && !firearmServiceable(u)) {
        return fail(BROKEN_FIREARM_REASON);
      }
      if (!hasFirearm(u) || !u.loaded || u.jammed) {
        return fail('Necesitas un arma cargada y cebada para cubrir el frente.');
      }
      if (s.mode !== 'exploration' && u.ap < actionCosts(s, u).fire) {
        return fail('Reserva PA suficientes para disparar.');
      }
      u.overwatch = true;
      sayObserved(s, [u], `${u.name} reserva sus PA para fuego de reacción.`);
    }
  } else if (a.type === 'mount') {
    if (tacticalLevel(u) !== 0) {
      return fail('La montura debe permanecer en el suelo.');
    }
    if (!u.horse) {
      return fail('Este soldado no tiene una montura asignada.');
    }
    if (!u.mounted && u.mount && (u.mount.stamina < 20 || u.mount.condition < 30)) {
      return fail('El caballo necesita descanso y cuidados antes de la monta.');
    }
    const cost = actionCosts(s, u).mount;
    if (!pay(cost)) {
      return fail(`Montar o desmontar requiere ${formatAP(cost)} PA.`);
    }
    u.mounted = !u.mounted;
    u.stance = 'standing';
    u.momentum = 0;
    sayObserved(s, [u], `${u.name} ${u.mounted ? 'monta a caballo' : 'desmonta'}.`);
  } else if (a.type === 'heal') {
    const t = target || u;
    const preview = medicalUsePreview(s, u, t, { targetKind: a.targetKind });
    if (!preview.allowed) {
      return fail(preview.reason);
    }
    pay(preview.cost);
    const treatment = preview.treatment,
      bleedReduced = (t.bleeding ?? 0) - treatment.bleedingAfter;
    u.medkits -= treatment.dressingsUsed;
    practice(u, 'medical', 3);
    t.hp = treatment.hpAfter;
    t.bleeding = treatment.bleedingAfter;
    t.bandaged = treatment.bandagedAfter;
    if (preview.composureRelief > 0) {
      u.shock -= preview.composureRelief;
      careComposureResults.set(s, {
        unitId: u.id,
        targetId: t.id,
        targetKind: a.targetKind === 'npc' ? 'npc' : 'unit',
        relief: preview.composureRelief,
      });
    }
    if (a.targetKind === 'npc') {
      t.civilianWoundVersion = 1;
      if (!t.bleeding) {
        delete t.bleedSource;
        delete t.civilianWoundSeconds;
      }
      t.unconscious = isUnconscious(t);
      if (treatment.hpGain > 0) {
        t.civilianFirstAid = {
          version: 1,
          hpRestored: (t.civilianFirstAid?.hpRestored ?? 0) + treatment.hpGain,
        };
      }
    } else {
      refreshCondition(t);
    }
    const progress = [
      treatment.hpGain > 0 ? `recupera ${treatment.hpGain} de salud crítica` : null,
      bleedReduced > 0 ? `reduce la hemorragia en ${bleedReduced}` : null,
    ]
      .filter(Boolean)
      .join(' y ');
    sayObserved(
      s,
      [u, t],
      treatment.critical
        ? `${u.name} venda a ${t.name}: ${progress}${treatment.partial ? '; necesita más primeros auxilios.' : '; estabilizado. La recuperación restante requiere descanso y atención médica.'}`
        : `${u.name} venda a ${t.name} y detiene la hemorragia. La salud se recupera con descanso y atención médica.`,
      `${u.name} presta primeros auxilios a ${t.name}.`,
    );
    const line = t !== u && !isUnconscious(t) ? speechFor(t, 'treated') : null;
    if (line?.trim()) {
      sayObserved(s, [t], `${t.nickname || t.name}: «${line}»`);
    }
  } else if (a.type === 'stance') {
    if (u.mounted) {
      return fail('Debes desmontar antes de cambiar de postura.');
    }
    if (!STANCES.includes(a.stance) || u.stance === a.stance) {
      return fail('Postura no válida.');
    }
    if (u.knockedDown && a.stance !== 'standing') {
      return fail('El soldado derribado debe ponerse de pie.');
    }
    const cost = stanceCost(u, a.stance);
    if (!pay(cost)) {
      return fail(`Cambiar de postura requiere ${formatAP(cost)} PA.`);
    }
    u.stance = a.stance;
    u.movementMode = a.stance === 'prone' ? 'prone' : a.stance === 'crouched' ? 'crouch' : 'walk';
    if (a.stance === 'standing') {
      u.knockedDown = false;
    }
    u.momentum = 0;
    sayObserved(
      s,
      [u],
      `${u.name} ${a.stance === 'prone' ? 'se tiende cuerpo a tierra' : a.stance === 'crouched' ? 'se agacha' : 'se pone de pie'}.`,
      `${u.name} cambia de postura.`,
    );
  } else {
    return fail('Orden desconocida.');
  }
  if (lowersWeapon(a.type) && a.type !== 'movement') {
    lowerWeapon(u);
  }
  checkEnd(s);
  if (!['move', 'climb', 'charge'].includes(a.type)) {
    reactionFire(s, u, observation);
  }
  return true;
}
function captureObservedCompanionGrief(s, target) {
  const rooms = new Set(s.revealedRooms ?? []);
  return captureCompanionGrief(
    s,
    target,
    (witness, companion) => isInteriorVisible(s, companion, rooms) && canSee(s, witness, companion),
  );
}
function reportCompanionGrief(s, captured) {
  for (const { unit, companion, loss } of applyCompanionGrief(s, captured)) {
    sayPublic(
      s,
      `${unit.name} lamenta la muerte de ${companion.name}. ${loss ? `Moral −${loss}.` : 'Moral sin cambio.'}`,
    );
  }
}
function advanceMilitaryConditions(s, targetSecond, initialSecond) {
  advanceMilitaryWoundClock(s, targetSecond, {
    initialSecond,
    beforeBleeding: (unit, ticks) =>
      unit.bleeding && ticks > 0 ? captureObservedCompanionGrief(s, unit) : null,
    afterBleeding: (unit, result, grief) => {
      if (result.healthLost > 0 && (unit.side === 'player' || teamCanSee(s, 'player', unit))) {
        sayObserved(
          s,
          [unit],
          `${unit.name} pierde ${result.healthLost} de salud por hemorragia.`,
          `${unit.name} pierde ${result.healthLost} de salud por hemorragia.`,
        );
      }
      reportCompanionGrief(s, grief);
    },
  });
}
function reportResidentBleeding(state, resident, previousHealth) {
  if ((resident.hp ?? 100) >= previousHealth || !teamCanSee(state, 'player', resident)) {
    return;
  }
  const publiclyObserved = playerObservedBody(state, resident);
  const messages = [
    `${resident.name} pierde ${previousHealth - resident.hp} de salud por hemorragia.`,
  ];
  if (resident.hp === 0) {
    messages.push(`${resident.name} muere por sus heridas.`);
  }
  for (const message of messages) {
    say(state, message);
    if (publiclyObserved) {
      recordPublicCombatMessage(state, message);
    }
  }
}
// Apply exploration time at the end of each completed movement step. This lets
// bleeding and changing light stop a route at the tile where they take effect.
// The scratch counter is removed before returning a public battle snapshot.
function advanceExplorationAction(s, seconds) {
  advanceBattleClock(s, seconds);

  advanceAmbientTime(s, seconds);
  s.actionTimeAppliedSeconds = (s.actionTimeAppliedSeconds ?? 0) + seconds;
}
// Loading takes real time. Commit only work completed before contact or collapse,
// in hand order, and consume a cartridge only when its charge is complete.
function advanceExplorationReload(s, u, plan) {
  const duration = s.actionDurationSeconds,
    assisted = Boolean(nearby(s, u, 'loading_support', 2));
  const hands = (plan.hands ?? [{ hand: 'primary', ...plan }]).map((hand) => {
    const view = hand.hand === 'offhand' ? secondaryPistolView(u) : u,
      w = weaponFor(view);
    return {
      ...hand,
      remaining: hand.pa,
      rate: reloadRoundCost(view, w, assisted),
      capacity: w.capacity,
    };
  });
  let seconds = 0,
    paid = 0;
  while (seconds < duration && s.mode === 'exploration' && s.status === 'active' && alive(u)) {
    SectorTimeBudget.restore(s).assertCanStartOperation();
    const step = SectorTimeBudget.restore(s).permittedSeconds(
      Math.min(COMBAT_ROUND_SECONDS, duration - seconds),
    );
    advanceExplorationAction(s, step);
    seconds += step;
    const earned = (plan.pa * seconds) / duration;
    let budget = earned - paid;
    for (const hand of hands) {
      if (!budget) {
        break;
      }
      const spend = Math.min(budget, hand.remaining);
      if (!spend) {
        continue;
      }
      const view = hand.hand === 'offhand' ? secondaryPistolView(u) : u;
      const work = planReload(
        { ...view, ammo: availableAmmunition(u, view), ap: spend },
        hand.rate,
        hand.capacity,
      );
      applyReloadPlan(u, { hands: [{ ...work, hand: hand.hand }] });
      hand.remaining -= spend;
      budget -= spend;
      paid += spend;
    }
    checkEnd(s);
    detectContact(s);
    checkpointSectorOperation(s);
  }
  s.actionDurationSeconds = seconds;
  return { seconds, partial: paid < plan.pa };
}
function advanceAmbientTime(s, seconds) {
  const afterWound = (resident, beforeHealth) => reportResidentBleeding(s, resident, beforeHealth);
  const endSecond = (s.startSeconds ?? 0) + (s.elapsedSeconds ?? 0);
  const initialSecond = endSecond - seconds;
  const beforeConditions = (atSecond) => advanceMilitaryConditions(s, atSecond, initialSecond);
  if (s.mode !== 'exploration' || s.status !== 'active') {
    beforeConditions(endSecond);
    advanceResidentWoundClock(s, endSecond, { initialSecond, afterWound });
    advanceSectorWorldEvents(s, endSecond);
    return;
  }
  advanceCivilianTime(
    s,
    seconds,
    () => {
      if (detectContact(s)) {
        return false;
      }
      for (const u of s.units.filter(
        (u) => (u.side === 'enemy' || u.militia) && alive(u) && !u.routed,
      )) {
        const patrolState = { ...s, turn: (s.civilianTurns ?? 0) + 1, mode: 'combat' };
        const order = holdsArtilleryPost(patrolState, u)
          ? null
          : u.militia
            ? militiaPatrolOrder(patrolState, { ...u, ap: 100 })
            : choosePatrolAction(patrolState, { ...u, patrolTurn: undefined, ap: 24 });
        if (!order) {
          continue;
        }
        const step = getReachable(
          { ...patrolState, artillery: knownArtillery(s, u) },
          { ...u, ap: u.militia ? 100 : 24 },
        ).find((p) =>
          sameCell(p, { ...order, tacticalLevel: order.tacticalLevel ?? tacticalLevel(u) }),
        )?.path[0];
        if (!step || artilleryStepBlocked(s, u, step)) {
          continue;
        }
        const climbing = !sameSurface(u, step) ? climbStep(s, u, u, step) : null;
        if (climbing && !climbing.valid) {
          continue;
        }
        const cost = climbing?.energy ?? movementEnergy(u, surfaceAt(s, step));
        // Keep a breath reserve for contact. A tired patrol spends this whole
        // six-second tick recovering instead of walking until near collapse.
        // Fatigue still limits recovery, and every completed step pays its cost.
        // A costly climb may require full capacity. Retain the best reserve
        // that capacity permits, but never take a step that would cause collapse.
        const capacity = maximumEnergy(u),
          rules = militiaPatrolRules(s),
          reserve = Math.max(
            1,
            Math.min(u.militia ? rules.energyReserve : Math.ceil(capacity / 2), capacity - cost),
          );
        if (u.energy - cost < reserve) {
          recoverEnergy(u, u.militia ? rules.restEnergy : 10);
          continue;
        }
        lowerWeapon(u);
        if (u.x !== step.x || u.y !== step.y) {
          u.facing = directionTo(u, step);
        }
        // Route metadata belongs to the path, never to the persistent actor.
        Object.assign(u, positionOf(step));
        u.momentum = 0;
        delete u.lastTargetId;
        delete u.lastShotPosition;
        exhaust(s, u, cost);
        if (detectContact(s)) {
          return false;
        }
      }
      return true;
    },
    { afterWound, beforeConditions },
  );
  detectContact(s);
}
function beginUnitTurn(s, u) {
  const participant = participantOf(u);
  participant.beginTurn(maxActionPoints(s, u.routed ? { ...u, routed: false } : u));
  writeParticipant(u, participant);
  u.reactionSpent = 0;
  u.shock = (u.shock ?? 0) / 2;
}
// Exit orders retain every participant. A receipt records the paid crossing;
// it does not transfer the soldier or their equipment to campaign stock.
function exitUnitReason(s, u, exit, { routing = false } = {}) {
  if (!u || (u.side !== 'player' && !routing)) {
    return 'No puedes retirar a ese combatiente.';
  }
  if (u.departure) {
    return 'El soldado ya salió del sector.';
  }
  if (u.hp <= 0 || u.unconscious || u.hp < CRITICAL_HEALTH) {
    return 'El soldado no puede caminar.';
  }
  if (u.surrendered || (u.routed && !routing)) {
    return 'El soldado no está bajo tus órdenes.';
  }
  if (u.knockedDown) {
    return 'El soldado debe ponerse de pie.';
  }
  if (u.entangled) {
    return 'El soldado debe liberarse de las boleadoras.';
  }
  if (tacticalLevel(u) !== 0) {
    return 'Bajá al suelo antes de salir del sector.';
  }
  if (!boundaryMatches(s, u, exit.edge)) {
    return 'Debe alcanzar el borde de esta salida.';
  }
  const ground = tile(s, u.x, u.y);
  if (
    !ground ||
    ground.blocked ||
    propBlocksAt(s, u.x, u.y) ||
    !boundaryPassable(s, u, exit.edge)
  ) {
    return 'El paso de salida está bloqueado.';
  }
  if (s.mode !== 'exploration' && u.ap < stepCost(u, ground)) {
    return 'Faltan PA para cruzar el borde.';
  }
  if (u.energy <= movementStepEnergy(s, u, ground)) {
    return 'Faltan fuerzas para cruzar el borde.';
  }
  return null;
}
export function exitPreview(s, { unitIds, exitId } = {}) {
  const exit = s?.exits?.find((v) => v.id === exitId),
    ids = Array.isArray(unitIds) ? unitIds.map(String) : [];
  let reason =
    !s ||
    s.status !== 'active' ||
    s.phase !== 'player' ||
    s.interrupt ||
    s.enemyTurn ||
    s.alliedTurn ||
    s.reactionStack?.length
      ? 'La salida requiere el turno normal del jugador.'
      : null;
  if (!reason && !exit) {
    reason = 'Selecciona una salida autorizada.';
  }
  if (!reason && (!ids.length || new Set(ids).size !== ids.length)) {
    reason = 'Selecciona combatientes distintos para salir.';
  }
  const eligibleIds = [],
    blocked = [],
    costById = {};
  for (const id of ids) {
    const u = s?.units?.find((v) => v.id === id),
      why = reason ?? (u?.militia ? 'La milicia actúa por su cuenta.' : exitUnitReason(s, u, exit));
    if (why) {
      blocked.push({ id, reason: why });
    } else {
      eligibleIds.push(id);
      costById[id] = stepCost(u, tile(s, u.x, u.y));
    }
  }
  const prisoners = (s?.npcs ?? [])
    .filter(
      (n) =>
        n.detention?.freed &&
        !n.departure &&
        n.hp > 0 &&
        ids.includes(n.escort?.leaderId) &&
        teamCanSee(s, 'player', n),
    )
    .map((n) => ({
      id: n.id,
      name: n.name,
      ready: Boolean(
        exit &&
        eligibleIds.includes(n.escort.leaderId) &&
        prisonerCanExit(
          s,
          n,
          s.units.find((u) => u.id === n.escort.leaderId),
          exit,
        ),
      ),
    }));
  return {
    prisoners,
    available: !reason && !blocked.length && ids.length > 0,
    reason: reason ?? blocked[0]?.reason ?? null,
    edge: exit?.edge ?? null,
    destination: exit?.destination ?? null,
    eligibleIds,
    blocked,
    costById,
  };
}
function crossBoundary(s, u, exit) {
  const exploring = s.mode === 'exploration',
    observation = { ...reactionObservation(s, u), crossing: true },
    ground = tile(s, u.x, u.y),
    cost = stepCost(u, ground);
  if (!exploring) {
    spendParticipantActionPoints(u, cost);
  }
  lowerWeapon(u);
  u.facing = { N: 0, E: 2, S: 4, W: 6 }[exit.edge];
  u.momentum = 0;
  u.overwatch = false;
  u.braced = false;
  delete u.lastTargetId;
  delete u.lastShotPosition;
  exhaust(s, u, movementStepEnergy(s, u, ground));
  if (exploring) {
    const seconds = fasterSeconds(
      Math.ceil(
        (u.movementMode === 'run' ? 1 : u.movementMode === 'prone' ? 5 : 3) *
          stealthAPMultiplier(u),
      ),
    );
    s.actionDurationSeconds = (s.actionDurationSeconds ?? 0) + seconds;
    advanceExplorationAction(s, seconds);
  } else if (!s.roundTimeCharged) {
    advanceBattleClock(s, COMBAT_ROUND_SECONDS);
    changeCombat(s, (combat) => combat.chargeRoundTime());
  }
  emitNoise(s, u, 'move');
  rememberContacts(s);
  if (!alive(u) || (exploring && detectContact(s))) {
    sayObserved(s, [u], `${u.name} detiene la salida en el borde del sector.`);
    return false;
  }
  if (s.mode === 'combat' && reactionFire(s, u, observation)) {
    sayObserved(s, [u], `${u.name} detiene la salida ante una reacción enemiga.`);
    return false;
  }
  const departureObserved = journalVisible(s, u);
  u.departure = {
    exitId: exit.id,
    edge: exit.edge,
    destination: exit.destination,
    x: u.x,
    y: u.y,
    elapsedSeconds: s.elapsedSeconds ?? 0,
    mountId: u.mounted && u.mount?.id ? u.mount.id : null,
  };
  if (u.routed) {
    u.fled = true;
  }
  delete u.lastKnownEnemy;
  delete u.lastHeardNoise;
  if (departureObserved) {
    say(
      s,
      `${u.name} sale del sector por el borde ${{ N: 'norte', E: 'este', S: 'sur', W: 'oeste' }[exit.edge]}.`,
    );
  }
  return true;
}
function applyExit(s, a) {
  const preview = exitPreview(s, a);
  if (!preview.available) {
    s.lastError = preview.reason;
    sayPublic(s, s.lastError);
    return false;
  }
  const exit = s.exits.find((v) => v.id === a.exitId);
  s.actionDurationSeconds = 0;
  for (const id of preview.eligibleIds) {
    const u = s.units.find((v) => v.id === id),
      reason = exitUnitReason(s, u, exit);
    if (reason) {
      sayObserved(s, [u], `${u.name}: ${reason}`);
      break;
    }
    if (!crossBoundary(s, u, exit)) {
      break;
    }
    for (const npc of crossPrisonerEscorts(s, u, exit)) {
      sayPublic(
        s,
        `${npc.name} cruza la salida junto a ${u.name}. Su equipo queda en el lugar de cautiverio.`,
      );
    }
    checkEnd(s);
    if (s.status !== 'active') {
      break;
    }
  }
  return true;
}
function routedOrder(s, u, action) {
  // Internal automation uses the ordinary reducer. Restore the flag before a
  // public snapshot, including an interruption. Apply exploration time once.
  const exploring = s.mode === 'exploration';
  delete s.actionDurationSeconds;
  delete s.actionTimeAppliedSeconds;
  u.routed = false;
  const accepted = apply(s, { ...action, unitId: u.id }, u.side === 'enemy');
  if (accepted !== false && exploring) {
    const seconds = Math.max(0, (s.actionDurationSeconds ?? 6) - (s.actionTimeAppliedSeconds ?? 0));
    if (seconds) {
      advanceExplorationAction(s, seconds);
    }
    checkEnd(s);
    detectContact(s);
  }
  u.routed = true;
  if (accepted === false) {
    s.lastError = null;
  }
  delete s.actionDurationSeconds;
  delete s.actionTimeAppliedSeconds;
  return accepted;
}
function processRout(s, u) {
  if (!u.routed || !fieldCapable(u) || u.unconscious) {
    return;
  }
  const exploring = s.mode === 'exploration',
    stopped = () =>
      s.status !== 'active' ||
      s.phase === 'interrupt' ||
      s.reactionStack?.length ||
      (exploring && s.mode !== 'exploration');
  if (u.knockedDown || (s.upperSurfaces?.length && u.stance !== 'standing')) {
    if (!routedOrder(s, u, { type: 'stance', stance: 'standing' }) || stopped()) {
      return;
    }
  }
  if (u.entangled) {
    if (!routedOrder(s, u, { type: 'free' }) || stopped()) {
      return;
    }
  }
  if (stopped()) {
    return;
  }
  // Garrisons retain town custody; only hired squads can return to rural cells.
  const exits =
    u.side === 'player'
      ? (s.exits ?? []).filter(
          (exit) =>
            !u.militia ||
            (s.localityIds
              ? s.localityIds.includes(exit.destination)
              : worldCell(exit.destination)?.anchor),
        )
      : (s.enemyExits ??
        ['N', 'E', 'S', 'W'].map((edge) => ({
          id: `enemy:${edge}`,
          edge,
          destination: '__offmap_enemy__',
        })));
  const proxy = { ...u, routed: false },
    routes = getReachable({ ...s, mode: 'exploration' }, proxy)
      .filter((point) => tacticalLevel(point) === 0)
      .flatMap((point) =>
        exits
          .filter((exit) => boundaryPassable(s, point, exit.edge))
          .map((exit) => ({ ...point, exit })),
      );
  routes.sort(
    (a, b) => a.cost - b.cost || a.exit.id.localeCompare(b.exit.id) || a.y - b.y || a.x - b.x,
  );
  if (!routes.length) {
    lowerWeapon(u);
    u.surrendered = true;
    spendParticipantActionPoints(u, u.ap);
    sayObserved(
      s,
      [u],
      `${u.name} se rinde: no encuentra un paso de salida.`,
      `${u.name} se rinde.`,
    );
    checkEnd(s);
    return;
  }
  // Keep the cheapest physical escape, including its existing edge/point tie.
  // Only player operatives prefer a neighbouring destination on that same path;
  // legacy snapshots without campaign-derived adjacency keep their old order.
  let route = routes[0];
  if (u.side === 'player' && !u.militia && !u.missionAlly && s.adjacentExitIds?.length) {
    const adjacent = new Set(s.adjacentExitIds);
    route =
      routes.find(
        (candidate) =>
          candidate.cost === route.cost &&
          candidate.exit.edge === route.exit.edge &&
          sameCell(candidate, route) &&
          adjacent.has(candidate.exit.id),
      ) ?? route;
  }
  if (route.path.length) {
    const reachable = getReachable(s, proxy),
      step = [...route.path]
        .reverse()
        .map((p) => reachable.find((v) => sameCell(v, p)))
        .find(Boolean);
    if (!step) {
      return;
    }
    const before = positionOf(u);
    if (!routedOrder(s, u, { type: 'move', ...positionOf(step) })) {
      return;
    }
    const actual = step.path.findIndex((p) => sameCell(p, u));
    if (actual >= 0) {
      u.fleePath = [...(u.fleePath ?? []), ...step.path.slice(0, actual + 1)];
    }
    if (sameCell(u, before)) {
      return;
    }
  }
  if (stopped() || exitUnitReason(s, u, route.exit, { routing: true })) {
    return;
  }
  u.routed = false;
  const departed = crossBoundary(s, u, route.exit);
  u.routed = true;
  if (departed) {
    u.fled = true;
  }
  checkEnd(s);
}

/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state @param {import('./public/compatibility-types.ts').TacticalAction} action @param {{cost:number,path:import('./public/compatibility-types.ts').TacticalRoutePoint[]} | null} [movementPath] @returns {import('./public/compatibility-types.ts').BattleSnapshot} */
export function actBattle(state, action, movementPath = null) {
  if (action.type === 'rest') {
    return endTurn(state);
  }
  return captureFirearmNearMissFeedback(state, () =>
    coordinateSectorOperation(
      state,
      { kind: SectorOperationKind.Order, order: action },
      (input) => actBattleResolved(input, action, movementPath),
      advanceSectorIdleTime,
    ),
  );
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state @returns {import('./public/compatibility-types.ts').BattleSnapshot} */
export function resumeSectorOperation(state) {
  const pending = state.pendingSectorOperation;
  if (!pending) {
    return state;
  }
  if (pending.kind === SectorOperationKind.EndTurn) {
    return endTurn(state);
  }
  if (pending.kind === SectorOperationKind.Order) {
    return actBattle(state, pending.order);
  }
  return coordinateSectorOperation(
    state,
    { kind: SectorOperationKind.Continue },
    (input) => cleanActionTime(settleAutonomous(resolveFirstContact(input))),
    advanceSectorIdleTime,
  );
}
function actBattleResolved(state, action, movementPath = null) {
  if (state.deployment) {
    return sectorDeploymentAction(state, action);
  }
  const ids = [action.unitId, ...(Array.isArray(action.unitIds) ? action.unitIds : [])]
    .filter((id) => id !== undefined)
    .map(String);
  if (
    state.units.some((u) => u.militia && ids.includes(u.id)) ||
    (state.alliedTurn && state.phase !== 'interrupt')
  ) {
    const rejected = clone(state);
    rejected.lastError =
      'La milicia actúa por su cuenta. Da órdenes a los combatientes de tu escuadra.';
    sayPublic(rejected, rejected.lastError);
    return rejected;
  }
  const next = actBattleInput(state, action, movementPath);
  if (next !== state && !next.lastError) {
    for (const unit of next.units) {
      syncUnitAmmunition(unit);
    }
  }
  if (cursorOrders.has(action.type)) {
    return next;
  }
  return next.lastError
    ? next
    : carryMeleeAttackResult(next, cleanActionTime(settleAutonomous(next)));
}
function actBattleInput(state, action, movementPath = null) {
  // Older authored encounters identify a resident by ID. Resolve that alias
  // only when no military actor shares it; explicit kinds remain authoritative.
  if (
    action.targetKind === undefined &&
    action.targetId !== undefined &&
    ['fire', 'melee', 'heal', 'free', 'prisonerEscort', 'loot', 'useItem'].includes(action.type) &&
    !state.units.some((u) => u.id === String(action.targetId)) &&
    state.npcs?.some((n) => n.id === String(action.targetId))
  ) {
    action = { ...action, targetKind: 'npc' };
  }
  if (
    ['drop', 'transfer'].includes(action.type) &&
    (action.slot !== undefined || action.inventoryKey !== undefined)
  ) {
    const u = state.units.find((v) => v.id === String(action.unitId)),
      target = state.units.find((v) => v.id === String(action.targetId));
    let reason = action.item !== undefined ? 'Elegí una sola pieza de equipo.' : null;
    if (!reason && action.type === 'transfer') {
      reason = weaponTransferPreview(state, u, target, action.inventoryKey, action.slot).reason;
    }
    if (
      !reason &&
      action.slot !== undefined &&
      (!['primary', 'blade'].includes(action.slot) || action.inventoryKey !== undefined)
    ) {
      reason = 'Elegí una sola mano o un arma de la mochila.';
    }
    if (reason) {
      const rejected = clone(state);
      rejected.lastError = reason;
      return rejected;
    }
    action = { ...action, item: action.slot ?? `inventory:${action.inventoryKey}` };
  }

  if (action.type === 'meleePoint') {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      plan = meleePointPreview(state, unit, action);
    if (unit?.side !== 'player' || !plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason ?? 'No puedes dar órdenes a ese soldado.';
      sayPublic(rejected, rejected.lastError);
      return rejected;
    }
    if (plan.path.length) {
      return approachAndUse(state, action, plan);
    }
    return actBattleOrder(state, action);
  }
  if (
    action.type === 'useItem' &&
    heldGrenade(state.units.find((u) => u.id === String(action.unitId)))
  ) {
    action = grenadeUseOrder(state, action);
  }
  if (action.type === 'throwGrenade') {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      plan = grenadeThrowPreview(state, unit, action, action);
    if (!plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason;
      sayPublic(rejected, plan.reason);
      return rejected;
    }
    if (plan.costs.stance) {
      const prepared = actBattleOrder(state, {
          type: 'stance',
          unitId: unit.id,
          stance: 'standing',
        }),
        ready = prepared.units.find((u) => u.id === unit.id);
      if (
        !approachCompleted(state, prepared, unit.id, { destination: positionOf(unit) }) ||
        !grenadeThrowPreview(prepared, ready, action, action).valid
      ) {
        if (!prepared.lastError) {
          sayPublic(
            prepared,
            'La preparación se detuvo antes del lanzamiento. Revisá la situación y apuntá de nuevo.',
          );
        }
        return prepared;
      }
      return actBattleOrder(prepared, action);
    }
    return actBattleOrder(state, action);
  }
  if (cursorOrders.has(action.type)) {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      preview = equipmentCursorPreview(state, unit, action),
      next = clone(state);
    if (!preview.valid) {
      next.lastError = preview.reason;
      sayPublic(next, preview.reason);
      return next;
    }
    if (preview.operation === 'reload') {
      return cleanActionTime(settleAutonomous(actBattleOrder(state, action)));
    }
    const plan = planEquipmentCursorOrder(unit, action, state),
      actor = next.units.find((u) => u.id === unit.id);
    replaceUnit(actor, plan.unit);
    if (plan.dropped) {
      addGroundStack(next, plan.dropped, actor);
    }
    next.lastError = null;
    return next;
  }
  if (action.type === 'inventoryMap') {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      plan = inventoryMapPreview(state, unit, action);
    if (!plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason;
      sayPublic(rejected, plan.reason);
      return rejected;
    }
    if (plan.kind === 'gift' && plan.path.length) {
      return approachAndUse(state, plan.action, plan);
    }
    return actBattleOrder(state, plan.action);
  }
  if (action.type === 'throwKnife') {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      target =
        action.targetId === undefined
          ? action
          : state.units.find((u) => u.id === String(action.targetId));
    const plan = knifeThrowPreview(state, unit, target, action);
    if (!plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason;
      sayPublic(rejected, plan.reason);
      return rejected;
    }
    let prepared = state;
    for (const type of ['stance', 'look']) {
      const current = prepared.units.find((u) => u.id === String(action.unitId)),
        costs = knifeThrowCosts(current, target, action.aim);
      if (!(type === 'stance' ? costs.stance : costs.turn)) {
        continue;
      }
      const order =
        type === 'stance'
          ? { type, unitId: current.id, stance: 'standing' }
          : { type, unitId: current.id, ...positionOf(target) };
      const next = actBattleOrder(prepared, order);
      const ready = next.units.find((u) => u.id === current.id);
      if (
        !approachCompleted(prepared, next, current.id, { destination: positionOf(current) }) ||
        !knifeThrowPreview(
          next,
          ready,
          action.targetId === undefined
            ? action
            : next.units.find((v) => v.id === String(action.targetId)),
          action,
        ).valid
      ) {
        if (!next.lastError) {
          sayPublic(
            next,
            'La preparación se detuvo antes del lanzamiento. Revisá la situación y apuntá de nuevo.',
          );
        }
        return next;
      }
      prepared = next;
    }
    return actBattleOrder(prepared, action);
  }
  if (action.type === 'approachLoot') {
    const unit = state.units.find((u) => u.id === String(action.unitId)),
      plan = lootSearchPreview(state, unit, action);
    if (unit?.side !== 'player' || !plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason ?? 'No puedes dar órdenes a ese soldado.';
      sayPublic(rejected, rejected.lastError);
      return rejected;
    }
    if (!plan.path.length) {
      const next = clone(state);
      next.lastError = null;
      return next;
    }
    return actBattleOrder(
      state,
      { type: 'move', unitId: action.unitId, ...plan.destination },
      { ...plan.destination, cost: plan.movePa, path: plan.path },
    );
  }
  if (action.type === 'useItem' || action.type === 'loot') {
    const unit = state.units.find((u) => u.id === String(action.unitId));
    const plan = unit?.side === 'player' ? contextualUsePlan(state, unit, action) : null;
    if (plan && !plan.valid) {
      const rejected = clone(state);
      rejected.lastError = plan.reason;
      sayPublic(rejected, plan.reason);
      return rejected;
    }
    if (plan?.path.length) {
      return approachAndUse(state, action, plan);
    }
  }
  return actBattleOrder(state, action, action.type === 'move' ? movementPath : null);
}
function contextualUsePlan(state, unit, action) {
  if (action.type === 'meleePoint') {
    return meleePointPreview(state, unit, action);
  }
  if (action.type === 'inventoryMap') {
    return inventoryMapPreview(state, unit, action);
  }
  if (action.type === 'loot') {
    return lootApproachPreview(state, unit, action);
  }
  if (action.environment) {
    return environmentUsePreview(state, unit, action.environment, action.environment.verb);
  }
  const npc = state.npcs?.find((n) => n.id === String(action.targetId));
  if (npc && unit.activeSlot === 'item') {
    return npcGiftPreview(state, unit, npc);
  }
  return action.targetId !== undefined
    ? itemUsePreview(
        state,
        unit,
        action.targetKind === 'npc'
          ? npc
          : state.units.find((u) => u.id === String(action.targetId)),
        { targetKind: action.targetKind },
      )
    : null;
}
export function approachCompleted(state, moved, unitId, plan) {
  const unit = moved.units.find((u) => u.id === String(unitId));
  return Boolean(
    unit &&
    alive(unit) &&
    !moved.lastError &&
    moved.mode === state.mode &&
    moved.phase === state.phase &&
    plan.destination &&
    sameCell(unit, plan.destination) &&
    !moved.units.some(
      (other) =>
        other.side !== unit.side &&
        other.reactionTurn !== state.units.find((old) => old.id === other.id)?.reactionTurn,
    ),
  );
}
function approachAndUse(state, action, plan) {
  const moved = actBattleOrder(
    state,
    { type: 'move', unitId: action.unitId, ...plan.destination },
    { ...plan.destination, cost: plan.movePa, path: plan.path },
  );
  const interruptedGift = () => {
    if (plan.kind === 'gift') {
      recordNpcGiftResult(
        moved,
        action,
        state.npcs.find((npc) => npc.id === action.targetId),
        'interrupted',
        'El desplazamiento se detuvo antes de entregar el objeto. Revisá la situación.',
      );
    }
  };
  if (moved.lastError) {
    interruptedGift();
    return moved;
  }
  const unit = moved.units.find((u) => u.id === String(action.unitId));
  const pending =
    plan.type === 'environment'
      ? { ...action, environment: { ...action.environment, verb: plan.action.verb } }
      : action;
  const current = contextualUsePlan(moved, unit, pending);
  if (
    !approachCompleted(state, moved, action.unitId, plan) ||
    !current?.valid ||
    current.path.length
  ) {
    interruptedGift();
    sayPublic(
      moved,
      'El desplazamiento terminó antes de usar el objeto. Revisá la situación y seleccioná el objetivo de nuevo.',
    );
    return moved;
  }
  return actBattleOrder(
    moved,
    plan.type === 'environment' ? plan.action : { ...action, type: plan.type },
  );
}
function actBattleOrder(state, action, movementPath = null) {
  if (action.type === 'rest') {
    return endTurn(state);
  }
  const s = clone(state);
  s.lastError = null;
  if (action.type === 'ambient') {
    if (s.mode !== 'exploration' || s.phase !== 'player' || s.status !== 'active') {
      return s;
    }
    advanceExplorationAction(s, 6);
    checkEnd(s);
    detectContact(s);
    rememberContacts(s);
    revealRooms(s);
    checkpointCompletedSectorOrder(s);
    return cleanActionTime(resolveFirstContact(s));
  }
  if (action.type === 'explore') {
    if (s.status === 'victory' || (s.status === 'active' && (s.sectorCleared || canEndCombat(s)))) {
      return resumeExploration(s);
    }
    s.lastError = 'Deben pasar dos turnos completos sin contacto visual con el enemigo.';
    sayPublic(s, s.lastError);
    return s;
  }
  SectorTimeBudget.restore(s).assertCanStartOperation();
  if (s.mode === 'combat' && !s.roundTimeCharged) {
    SectorTimeBudget.restore(s).assertCanAdvance(COMBAT_ROUND_SECONDS);
  }
  const oldMode = s.mode;
  delete s.actionDurationSeconds;
  delete s.actionTimeAppliedSeconds;
  const success =
    action.type === 'exit' ? applyExit(s, action) : apply(s, action, false, movementPath);
  if (success === false || s.lastError) {
    const rejected = clone(state);
    rejected.lastError = s.lastError;
    sayPublic(rejected, s.lastError);
    return rejected;
  }
  if (action.type === 'weaponMode') {
    return cleanActionTime(s);
  }
  if (oldMode === 'exploration') {
    const seconds = Math.max(0, (s.actionDurationSeconds ?? 6) - (s.actionTimeAppliedSeconds ?? 0));
    if (seconds) {
      advanceBattleClock(s, seconds);

      advanceAmbientTime(s, seconds);
    }
  } else if (!s.roundTimeCharged) {
    advanceBattleClock(s, COMBAT_ROUND_SECONDS);
    changeCombat(s, (combat) => combat.chargeRoundTime());
  }
  delete s.actionDurationSeconds;
  delete s.actionTimeAppliedSeconds;
  checkEnd(s);
  detectContact(s);
  rememberContacts(s);
  revealRooms(s);
  checkpointCompletedSectorOrder(s);
  if (s.phase === 'enemy' && s.reactionStack?.length) {
    runEnemyReactions(s);
  }
  return carryMeleeAttackResult(s, cleanActionTime(resolveFirstContact(s)));
}
function finishEnemyRound(s) {
  delete s.enemyTurn;
  delete s.interrupt;
  delete s.reactionStack;
  s.enemyTurns++;
  if (s.roundFirstSide === 'enemy') {
    s.enemyFirstAwaitingPlayer = true;
    setCombatPhase(s, CombatPhase.Player);
    s.lastError = null;
    rememberContacts(s);
    revealRooms(s);
    return s;
  }
  return beginAlliedTurn(s);
}
function beginAlliedTurn(s, startEnemyAfter = false) {
  setCombatPhase(s, CombatPhase.Player);
  s.alliedTurn = {
    unitIds: s.units
      .filter((u) => u.side === 'player' && u.militia && fieldCapable(u))
      .map((u) => u.id),
    unitIndex: 0,
    actionsTaken: 0,
    startEnemyAfter,
  };
  if (s.alliedTurn.unitIds.length) {
    sayPublic(s, `Turno ${s.turn}: actúa la guarnición local.`);
  }
  return runAlliedTurn(s);
}
// Militia use their existing AP, equipment and awareness. This queue survives
// enemy reactions and hired-soldier interrupts without starting the turn again.
function runAlliedTurn(state) {
  if (pauseAutonomousAtBoundary(state)) {
    return state;
  }
  const queue = state.alliedTurn,
    turn = readCombatTurn(queue);
  while (!turn.complete && state.status === 'active') {
    const unit = state.units.find((candidate) => candidate.id === turn.currentCharacterId);
    if (unit?.routed && fieldCapable(unit) && turn.actionsTaken === 0) {
      turn.finishCurrentActions();
      writeCombatTurn(queue, turn);
      processRout(state, unit);
      if (state.status !== 'active' || state.phase !== 'player') {
        return state;
      }
    }
    while (unit && alive(unit) && unit.ap >= 3 && turn.canAct && state.status === 'active') {
      rememberContacts(state);
      const maintenanceContext = autonomousRepairContext(state, unit),
        order = automaticOrder(state, unit, { maintenanceContext });
      if (!order) {
        break;
      }
      turn.recordAction();
      writeCombatTurn(queue, turn);
      const accepted = apply(state, order, false, null, maintenanceContext);
      if (order.patrol) {
        unit.patrolTurn = state.turn;
      }
      if (accepted === false) {
        state.lastError = null;
        break;
      }
      if (state.status !== 'active' || state.phase !== 'player') {
        return state;
      }
    }
    turn.finishCurrentParticipant();
    writeCombatTurn(queue, turn);
  }
  if (state.status !== 'active') {
    return state;
  }
  delete state.alliedTurn;
  finishCombatRound(state);
  return queue.startEnemyAfter && state.status === 'active' && state.mode === 'combat'
    ? endTurnState(state)
    : state;
}
function settleAutonomous(s) {
  while (s.status === 'active') {
    if (pauseAutonomousAtBoundary(s)) {
      return s;
    }
    if (s.phase === 'enemy' && s.reactionStack?.length) {
      runEnemyReactions(s);
      continue;
    }
    if (s.phase === 'enemy' && s.enemyTurn) {
      runEnemyPhase(s);
      continue;
    }
    if (s.phase === 'interrupt') {
      const window = s.interrupt,
        reactionWindow = readReactionWindow(window);
      const militia = window.unitIds
        .map((id) => s.units.find((u) => u.id === id))
        .find(
          (u) => u?.militia && alive(u) && u.ap >= 3 && reactionWindow.canActAutomatically(u.id),
        );
      if (militia) {
        rememberContacts(s);
        const maintenanceContext = autonomousRepairContext(s, militia),
          order = chooseEnemyAction(s, militia, { maintenanceContext });
        if (order) {
          reactionWindow.recordAutomaticAction(militia.id);
        } else {
          reactionWindow.finishAutomaticActions(militia.id);
        }
        s.interrupt = reactionWindowSnapshot(reactionWindow);
        if (order && apply(s, order, false, null, maintenanceContext) === false) {
          reactionWindow.finishAutomaticActions(militia.id);
          s.interrupt = reactionWindowSnapshot(reactionWindow);
          s.lastError = null;
        }
        continue;
      }
      if (
        window.unitIds.some((id) => {
          const u = s.units.find((v) => v.id === id);
          return u && !u.militia;
        })
      ) {
        break;
      }
      const reaction = window.returnTo === 'reaction';
      delete s.interrupt;
      setCombatPhase(s, CombatPhase.Enemy);
      if (reaction) {
        runEnemyReactions(s);
      } else {
        runEnemyPhase(s);
      }
      continue;
    }
    if (s.phase === 'player' && s.alliedTurn) {
      s = runAlliedTurn(s);
      continue;
    }
    break;
  }
  return s;
}
function finishCombatRound(s) {
  if (s.npcs?.length) {
    say(s, `Turno ${s.turn}: actúan los civiles.`);
  }
  runCivilianPhase(s, s.elapsedSeconds ?? 0, {
    beforeConditions: (atSecond) => {
      // Combat actions already advanced the wound clock to the end of this
      // round; the civilian routine may still walk its earlier interval ticks.
      if ((s.militaryConditionSecond ?? -1) >= atSecond) {
        return;
      }
      advanceMilitaryConditions(
        s,
        atSecond,
        (s.startSeconds ?? 0) + (s.elapsedSeconds ?? 0) - COMBAT_ROUND_SECONDS,
      );
    },
    afterWound: (resident, beforeHealth) => reportResidentBleeding(s, resident, beforeHealth),
  });
  s.smoke = s.smoke
    .map((v) => ({ ...v, radius: Math.min((v.radius || 1) + 0.5, 3), turns: v.turns - 1 }))
    .filter((v) => v.turns > 0);

  for (const u of s.units.filter((u) => onField(u) && !u.surrendered)) {
    recoverEnergy(u, u.side === 'player' && !u.militia ? 20 : 10);
    refreshCondition(u);
    if (u.side === 'player') {
      beginUnitTurn(s, u);
    }
    u.momentum = 0;
    u.lastDirection = null;
  }
  changeCombat(s, (combat) => combat.finishRound(hasVisualContact(s)));
  checkEnd(s);
  rememberContacts(s);
  revealRooms(s);
  if (canEndCombat(s)) {
    resumeExploration(s);
  } else if (s.status === 'active') {
    // Every companion has recovered and refreshed before isolation is tested.
    // A quiet round that already returned to exploration has no fear event.
    for (const u of s.units) {
      const fear = applyNervousIsolation(s, u);
      if (fear > 0 && !u.nervousIsolationWarned) {
        u.nervousIsolationWarned = true;
        sayPublic(s, `${u.name} siente temor al quedar sin apoyo. Tensión +${fear}.`);
      }
    }
    for (const u of s.units) {
      const fear = applyEnclosedRoomFear(s, u);
      if (fear > 0 && !u.enclosedRoomFearWarned) {
        u.enclosedRoomFearWarned = true;
        sayPublic(s, `${u.name} siente temor dentro de una habitación cerrada. Tensión +${fear}.`);
      }
    }
    sayPublic(s, `Turno ${s.turn}: ¡órdenes, comandante!`);
  }
  s.lastError = null;
  return s;
}
function issueEnemyTurnBudgets(state, queue, turn) {
  for (const id of turn.takeUnissuedBudgets()) {
    const unit = state.units.find((candidate) => candidate.id === id);
    if (!unit || (!alive(unit) && !fieldCapable(unit))) {
      continue;
    }
    if (state.enemyTurns > 0) {
      beginUnitTurn(state, unit);
    } else {
      unit.reactionSpent = 0;
      unit.shock = (unit.shock ?? 0) / 2;
    }
  }
  writeCombatTurn(queue, turn);
}
function runEnemyPhase(state) {
  if (pauseAutonomousAtBoundary(state)) {
    return state;
  }
  const queue = state.enemyTurn,
    turn = readCombatTurn(queue);
  issueEnemyTurnBudgets(state, queue, turn);
  while (!turn.complete && state.status === 'active') {
    const unit = state.units.find((candidate) => candidate.id === turn.currentCharacterId);
    if (!unit || (!alive(unit) && !fieldCapable(unit))) {
      turn.finishCurrentParticipant();
      writeCombatTurn(queue, turn);
      continue;
    }
    turn.beginCurrentParticipant();
    writeCombatTurn(queue, turn);
    if (unit.routed) {
      processRout(state, unit);
      if (state.status !== 'active' || state.phase === 'interrupt') {
        return state;
      }
      turn.finishCurrentParticipant(Boolean(unit.departure));
      writeCombatTurn(queue, turn);
      continue;
    }
    while (turn.canAct && alive(unit) && unit.ap >= 3 && state.status === 'active') {
      rememberContacts(state);
      const order = chooseEnemyAction(state, unit);
      if (!order) {
        break;
      }
      const accepted = apply(state, order, true);
      if (order.patrol) {
        unit.patrolTurn = state.turn;
      }
      turn.recordAction();
      writeCombatTurn(queue, turn);
      if (accepted === false) {
        state.lastError = null;
        break;
      }
      if (state.status !== 'active' || state.phase === 'interrupt') {
        state.lastError = null;
        revealRooms(state);
        return state;
      }
    }
    if (alive(unit)) {
      unit.overwatch = unit.ap >= 3;
      if (!unit.mounted && unit.ap >= 16 && fixedBayonetFor(unit)) {
        unit.braced = true;
      }
    }
    turn.finishCurrentParticipant();
    writeCombatTurn(queue, turn);
  }
  return finishEnemyRound(state);
}
// Enemy reactions are resumable mini-turns. They consume the current AP budget;
// they never advance the clock, bleed wounds, refresh AP, or reset a reaction.
function runEnemyReactions(state) {
  if (pauseAutonomousAtBoundary(state)) {
    return state;
  }
  while (state.reactionStack?.length && state.status === 'active') {
    const reactions = readReactionStack(state),
      turn = reactions.currentTurn;
    while (!turn.complete && state.status === 'active') {
      const unit = state.units.find((candidate) => candidate.id === turn.currentCharacterId);
      while (unit && alive(unit) && unit.ap >= 3 && turn.canAct && state.status === 'active') {
        rememberContacts(state);
        const order = chooseEnemyAction(state, unit);
        if (!order) {
          break;
        }
        const accepted = apply(state, order, true);
        turn.recordAction();
        if (state.status === 'active') {
          writeReactionStack(state, reactions);
        }
        if (state.status !== 'active') {
          return state;
        }
        if (accepted === false) {
          state.lastError = null;
          break;
        }
        if (state.phase === 'interrupt') {
          revealRooms(state);
          state.lastError = null;
          return state;
        }
      }
      if (state.status !== 'active') {
        return state;
      }
      turn.finishCurrentParticipant();
      writeReactionStack(state, reactions);
    }
    if (state.status !== 'active') {
      return state;
    }
    const resumed = reactions.completeCurrent();
    writeReactionStack(state, reactions);
    setCombatPhase(state, resumed.phase);
    if (resumed.window) {
      state.interrupt = reactionWindowSnapshot(ReactionWindow.restore(resumed.window));
    } else {
      delete state.interrupt;
    }
    if (state.phase === 'interrupt') {
      break;
    }
  }
  checkEnd(state);
  rememberContacts(state);
  revealRooms(state);
  state.lastError = null;
  return state;
}
function cleanActionTime(s) {
  for (const unit of s.units) {
    syncUnitAmmunition(unit);
  }
  delete s.actionDurationSeconds;
  delete s.actionTimeAppliedSeconds;
  for (const unit of s.units) {
    if (
      unit.equipmentCursor &&
      (!alive(unit) || unit.departure || (unit.side === 'player' && !interruptAvailable(s, unit)))
    ) {
      returnBattleEquipmentCursor(s, unit);
    }
  }
  return s;
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state @returns {import('./public/compatibility-types.ts').PresentedBattleResult} */
export function presentedEndTurn(state) {
  return captureBattlePresentation(
    state,
    () => endTurn(state),
    playerObservedBody,
    (s, surface) => teamCanSee(s, 'player', surface),
  );
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state @param {import('./public/compatibility-types.ts').TacticalAction} action @returns {import('./public/compatibility-types.ts').PresentedBattleResult} */
export function presentedActBattle(state, action) {
  return captureBattlePresentation(
    state,
    () => actBattle(state, action),
    playerObservedBody,
    (s, surface) => teamCanSee(s, 'player', surface),
  );
}
/** @param {import('./public/compatibility-types.ts').BattleSnapshot} state @returns {import('./public/compatibility-types.ts').BattleSnapshot} */
export function endTurn(state) {
  const remainingRestSeconds =
    state.mode === 'exploration'
      ? ((state.pendingSectorOperation?.kind === SectorOperationKind.EndTurn
          ? state.pendingSectorOperation.remainingRestSeconds
          : undefined) ?? REST_SECONDS)
      : undefined;
  return captureFirearmNearMissFeedback(state, () =>
    coordinateSectorOperation(
      state,
      {
        kind: SectorOperationKind.EndTurn,
        ...(remainingRestSeconds === undefined ? {} : { remainingRestSeconds }),
      },
      (input) => endTurnResolved(input),
      advanceSectorIdleTime,
    ),
  );
}
function endTurnResolved(state) {
  if (state.deployment) {
    return sectorDeploymentAction(state, { type: 'endTurn' });
  }
  const ready = clone(state);
  for (const unit of ready.units) {
    if (!returnBattleEquipmentCursor(ready, unit)) {
      const rejected = clone(state);
      rejected.lastError = 'Colocá el objeto del cursor antes de terminar el turno.';
      sayPublic(rejected, rejected.lastError);
      return rejected;
    }
  }
  return cleanActionTime(settleAutonomous(endTurnState(ready)));
}
function endTurnState(state) {
  const s = clone(state);
  s.lastError = null;
  if (s.status !== 'active') {
    return s;
  }
  if (s.phase === 'interrupt') {
    const reaction = s.interrupt?.returnTo === 'reaction';
    if (reaction ? !s.reactionStack?.length : !s.enemyTurn) {
      s.lastError = 'Falta el turno enemigo que debe continuar.';
      return s;
    }
    delete s.interrupt;
    setCombatPhase(s, CombatPhase.Enemy);
    sayPublic(s, 'Continúa el turno enemigo.');
    return reaction ? runEnemyReactions(s) : runEnemyPhase(s);
  }
  if (s.mode === 'exploration') {
    const startedAt = s.elapsedSeconds ?? 0;
    for (const u of s.units.filter((u) => u.routed && fieldCapable(u))) {
      processRout(s, u);
      if (s.status !== 'active' || s.mode !== 'exploration') {
        return resolveFirstContact(s);
      }
    }
    if ((s.elapsedSeconds ?? 0) > startedAt) {
      s.turn++;
      checkEnd(s);
      rememberContacts(s);
      revealRooms(s);
      return s;
    }
    while (remainingSectorRestSeconds(s, REST_SECONDS - (s.elapsedSeconds - startedAt)) > 0) {
      SectorTimeBudget.restore(s).assertCanStartOperation();
      const seconds = SectorTimeBudget.restore(s).permittedSeconds(
        Math.min(
          COMBAT_ROUND_SECONDS,
          remainingSectorRestSeconds(s, REST_SECONDS - (s.elapsedSeconds - startedAt)),
        ),
      );
      for (const u of s.units.filter(
        (u) => u.side === 'player' && !u.militia && onField(u) && !u.surrendered,
      )) {
        recoverEnergy(u, (60 * seconds) / REST_SECONDS);
        u.energy = Math.round(u.energy * 1000) / 1000;
        refreshCondition(u);
      }
      advanceBattleClock(s, seconds, { resting: true });

      advanceAmbientTime(s, seconds);
      checkEnd(s);
      checkpointSectorOperation(s);
      if (s.status !== 'active' || s.mode !== 'exploration') {
        rememberContacts(s);
        revealRooms(s);
        return resolveFirstContact(s);
      }
    }
    s.turn++;
    checkEnd(s);
    detectContact(s);
    rememberContacts(s);
    revealRooms(s);
    return resolveFirstContact(s);
  }
  if (s.phase === 'enemy' && s.reactionStack?.length) {
    return runEnemyReactions(s);
  }
  if (s.phase === 'enemy' && s.enemyTurn) {
    return runEnemyPhase(s);
  }
  if (s.alliedTurn) {
    return runAlliedTurn(s);
  }
  if (s.enemyFirstAwaitingPlayer) {
    delete s.enemyFirstAwaitingPlayer;
    return beginAlliedTurn(s, true);
  }
  if (!s.roundTimeCharged) {
    advanceBattleClock(s, COMBAT_ROUND_SECONDS);
    changeCombat(s, (combat) => combat.chargeRoundTime());
  }
  for (const u of s.units.filter((u) => u.side === 'player' && !u.militia && u.routed)) {
    processRout(s, u);
    if (s.status !== 'active' || s.phase === 'interrupt') {
      return s;
    }
    if (s.reactionStack?.length) {
      return runEnemyReactions(s);
    }
  }
  if (!s.roundTimeCharged) {
    advanceBattleClock(s, COMBAT_ROUND_SECONDS);
  }
  changeCombat(s, (combat) => combat.chargeRoundTime());
  return startEnemyTurn(s);
}
function startEnemyTurn(s) {
  setCombatPhase(s, CombatPhase.Enemy);
  rememberContacts(s);
  s.enemyTurn = {
    unitIds: s.units.filter((u) => u.side === 'enemy' && fieldCapable(u)).map((u) => u.id),
    unitIndex: 0,
    actionsTaken: 0,
    started: false,
  };
  return runEnemyPhase(s);
}
