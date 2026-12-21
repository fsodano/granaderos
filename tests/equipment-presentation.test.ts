import { present } from './assert-present.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattle, actBattle } from '../packages/game/tactical.js';
import { equipmentFingerprint } from '../packages/game/tactical-inventory.js';
import { makeOutfit } from '../packages/game/outfits.ts';
import type { InventoryMapAction } from '../packages/game/public/inventory-types.ts';
import type { SceneTerrain } from '../packages/game/public/terrain-types.ts';

const flat = () =>
  Array.from({ length: 64 }, (_, index) => ({
    x: index % 8,
    y: Math.floor(index / 8),
    type: 'grass',
    blocked: false,
    cover: 0,
  }));

function battle() {
  return createBattle([{ id: 0, name: 'Cabral', x: 1, y: 1, outfit: makeOutfit() }], {
    id: 'equipment-presentation',
    sector: 'buenos_aires',
    width: 8,
    height: 8,
    tiles: flat(),
    exploration: true,
    enemies: [],
    seed: 45,
  });
}

function terrainFor(state: ReturnType<typeof createBattle>): SceneTerrain {
  return {
    width: state.width,
    height: state.height,
    tiles: state.tiles,
    buildings: state.buildings ?? [],
    props: state.props ?? [],
    wallEdges: state.wallEdges ?? [],
    lights: state.lights ?? [],
    night: state.night,
    sectorId: state.sectorId,
    upperSurfaces: state.upperSurfaces,
    sceneId: state.sceneId,
  };
}

void test('equipment cursor actions use the equip gesture, not a ground pickup or drop', async () => {
  const { register } = await import('node:module');
  register('../tools/test-render-loader.ts', import.meta.url);
  const { semanticOrder } = await import('../apps/web/lib/three/presentation.ts');

  for (const action of [
    'pickupEquipment',
    'placeEquipment',
    'dragEquipment',
    'returnEquipmentCursor',
  ]) {
    assert.equal(semanticOrder(action), 'equip', action);
  }
  assert.equal(semanticOrder('drop'), 'drop');
  assert.equal(semanticOrder('dropSupply'), 'drop');
});

void test('a removed poncho stays in cursor custody until inventory or ground placement', async () => {
  const { register } = await import('node:module');
  register('../tools/test-render-loader.ts', import.meta.url);
  const { presentActors, presentWorld } = await import('../apps/web/lib/three/presentation.ts');
  const initial = battle(),
    initialActor = present(initial.units[0]),
    picked = actBattle(initial, {
      type: 'pickupEquipment',
      unitId: initialActor.id,
      sourceId: 'outfit',
      count: 1,
      expectedSource: equipmentFingerprint(initialActor, 'outfit'),
    });

  assert.equal(picked.lastError, null);
  const pickedActor = present(picked.units[0]),
    cursor = present(pickedActor.equipmentCursor);
  assert.equal(pickedActor.outfit, null);
  assert.equal(cursor.stack.outfit, 'poncho');
  assert.equal(picked.groundItems?.length ?? 0, 0);

  const entry = { key: `unit:${pickedActor.id}`, kind: 'unit' as const, actor: pickedActor },
    terrain = terrainFor(picked),
    visibleActor = present(presentActors(picked, [entry], {}, new Set())[0]);
  assert.equal(visibleActor.garments['outfit'], null);
  assert.equal(
    present(presentWorld(picked, terrain, [pickedActor], new Set(), [entry], 0)).loot?.length ?? 0,
    0,
  );

  const packed = actBattle(picked, {
    type: 'placeEquipment',
    unitId: pickedActor.id,
    sourceId: 'cursor',
    destinationId: 'large-1',
    count: 1,
    expectedSource: equipmentFingerprint(pickedActor, 'cursor'),
    expectedDestination: equipmentFingerprint(pickedActor, 'large-1'),
  });
  assert.equal(packed.lastError, null);
  const packedActor = present(packed.units[0]);
  assert.equal(packedActor.equipmentCursor, undefined);
  assert.ok(
    Object.values(packedActor.inventory ?? {}).some(
      (item) => typeof item === 'object' && item?.['outfit'] === 'poncho',
    ),
  );
  const packedEntry = {
    key: `unit:${packedActor.id}`,
    kind: 'unit' as const,
    actor: packedActor,
  };
  assert.equal(
    present(presentWorld(packed, terrain, [packedActor], new Set(), [packedEntry], 0)).loot
      ?.length ?? 0,
    0,
  );

  const groundOrder: InventoryMapAction = {
    type: 'inventoryMap',
    unitId: pickedActor.id,
    sourceId: 'cursor',
    expectedSource: equipmentFingerprint(pickedActor, 'cursor'),
    count: 1,
    intent: 'ground',
    x: pickedActor.x,
    y: pickedActor.y,
    tacticalLevel: 0,
  };
  const grounded = actBattle(picked, groundOrder);
  assert.equal(grounded.lastError, null);
  assert.equal(grounded.groundItems?.length, 1);
  const groundedActor = present(grounded.units[0]),
    groundedEntry = {
      key: `unit:${groundedActor.id}`,
      kind: 'unit' as const,
      actor: groundedActor,
    },
    groundedTerrain = terrainFor(grounded);
  assert.equal(
    present(presentWorld(grounded, groundedTerrain, [groundedActor], new Set(), [groundedEntry], 0))
      .loot?.length ?? 0,
    1,
  );
});
