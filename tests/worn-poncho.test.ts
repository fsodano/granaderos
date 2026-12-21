import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import type { BufferGeometry, Mesh } from 'three';
import { dressedActor } from './garment-fixture.ts';
import { isMesh } from '../apps/web/lib/three/scene-node-types.ts';

const { fitWornPoncho, wornPonchoGeometry, ponchoGapMetres } =
  await import('../apps/web/lib/three/gaucho-poncho-fit.ts');
const { Mesh: MeshClass } = await import('three');

// The full-height drape band: outside it the shoulder rim and hem blend away.
const bandHeight = 0.02;
const drapeBottom = 1.06;
const drapeTop = 1.44;

/** Independent coat profile: the backward-most coat surface per height band,
 * never the poncho panel itself. */
function coatProfile(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const index = geometry.index;
  assert.ok(position);
  const panel = new Set<number>();
  if (uv && index) {
    for (let offset = 0; offset < index.count; offset += 3) {
      const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
      if (
        triangle.every(
          (vertex) =>
            Math.abs(uv.getX(vertex) - 0.015625) < 1e-7 &&
            Math.abs(uv.getY(vertex) - 0.984375) < 1e-7,
        )
      ) {
        for (const vertex of triangle) {
          panel.add(vertex);
        }
      }
    }
  }
  const bands = new Map<number, number>();
  for (let vertex = 0; vertex < position.count; vertex++) {
    if (panel.has(vertex)) {
      continue;
    }
    const z = position.getZ(vertex);
    if (z >= 0) {
      continue;
    }
    const band = Math.floor(position.getY(vertex) / bandHeight);
    const found = bands.get(band);
    if (found === undefined || z < found) {
      bands.set(band, z);
    }
  }
  const nearest = (band: number) => {
    for (let step = 0; step <= bands.size; step++) {
      const below = bands.get(band - step);
      if (below !== undefined) {
        return below;
      }
      const above = bands.get(band + step);
      if (above !== undefined) {
        return above;
      }
    }
    return 0;
  };
  return (y: number) => {
    const exact = y / bandHeight;
    const low = Math.floor(exact);
    const blend = exact - low;
    return nearest(low) * (1 - blend) + nearest(low + 1) * blend;
  };
}

function worstExcess(poncho: Mesh, coat: BufferGeometry): number {
  const position = poncho.geometry.getAttribute('position');
  assert.ok(position);
  const coatBack = coatProfile(coat);
  let worst = -Infinity;
  for (let vertex = 0; vertex < position.count; vertex++) {
    const x = position.getX(vertex);
    const y = position.getY(vertex);
    const z = position.getZ(vertex);
    if (z >= 0 || y < drapeBottom || y > drapeTop) {
      continue;
    }
    worst = Math.max(worst, coatBack(y) - ponchoGapMetres(x) - z);
  }
  return worst;
}

const mercenary = await dressedActor('granadero', 1);
const garmentScene = mercenary.garments?.scene.clone(true);
assert.ok(garmentScene);
const coat = mercenary.body.scene.getObjectByName('Human_outfit_LOD1');
assert.ok(coat && isMesh(coat));
const poncho = garmentScene.getObjectByName('garment_poncho');
assert.ok(poncho && isMesh(poncho));
const shirt = garmentScene.getObjectByName('garment_linen_shirt');
assert.ok(shirt && isMesh(shirt));
const coatPositions = [...coat.geometry.getAttribute('position').array];
const shirtPositions = [...shirt.geometry.getAttribute('position').array];
const before = worstExcess(poncho, coat.geometry);
fitWornPoncho(mercenary.body.scene, garmentScene);
const after = worstExcess(poncho, coat.geometry);

void test('a worn poncho on a non-gaucho merc is draped to the coat profile', () => {
  assert.ok(before > 0.05, `raw excess ${before}`);
  assert.ok(after <= 1e-6, `fitted excess ${after}`);
});

void test('non-poncho garments are untouched', () => {
  const position = shirt.geometry.getAttribute('position');
  assert.deepEqual([...position.array], shirtPositions);
});

void test('the gaucho body fit is unchanged', () => {
  const position = coat.geometry.getAttribute('position');
  assert.deepEqual([...position.array], coatPositions);
});

void test('the fitted geometry is cached per coat and poncho', () => {
  const first = wornPonchoGeometry(coat.geometry, poncho.geometry);
  const second = wornPonchoGeometry(coat.geometry, poncho.geometry);
  assert.ok(first);
  assert.equal(first, second);
  // A clone keeps the same identity for the same inputs and never mutates
  // the source.
  const source = poncho.geometry.clone();
  const sourcePositions = [...source.getAttribute('position').array];
  const fitted = wornPonchoGeometry(coat.geometry, source);
  assert.ok(fitted);
  assert.notEqual(fitted, source);
  assert.deepEqual([...source.getAttribute('position').array], sourcePositions);
  assert.equal(wornPonchoGeometry(coat.geometry, source), fitted);
});

void test('the actor runtime renders the fitted poncho, not the source', async () => {
  const { ActorRuntime } = await import('../apps/web/lib/three/actor-runtime.ts');
  const actor = await dressedActor('granadero', 1);
  const visual = {
    key: 'unit:poncho',
    id: 'poncho',
    kind: 'unit' as const,
    appearance: 'granadero',
    skin: 'light',
    side: 'player',
    tacticalLevel: 0,
    position: [0, 0, 0] as [number, number, number],
    yaw: 0,
    posture: 'standing',
    mounted: false,
    action: 'idle',
    idleAction: 'idle',
    equipment: 'unarmed',
    items: [],
    garments: { headwear: 'hat', outfit: 'poncho', legwear: 'trousers' },
    selected: false,
    bodyHeights: { head: 1.7, torso: 1.2, legs: 0.6 },
  };
  const runtime = new ActorRuntime(actor, visual);
  try {
    runtime.update(visual, 0);
    let worn: Mesh | undefined;
    runtime.root.traverse((node) => {
      if (isMesh(node) && node.name === 'garment_poncho') {
        worn = node;
      }
    });
    const source = actor.garments?.scene.getObjectByName('garment_poncho');
    assert.ok(worn && source && isMesh(source));
    assert.equal(worn.userData['ponchoDrape'], true);
    assert.notEqual(worn.geometry, source.geometry);
  } finally {
    runtime.dispose();
  }
});

void test('a non-poncho mesh is not re-dressed by the worn fit', () => {
  const root = mercenary.body.scene;
  const before = shirt.geometry;
  fitWornPoncho(root, garmentScene);
  assert.equal(shirt.geometry, before);
  assert.ok(poncho instanceof MeshClass);
});

void test('fitted poncho normals match the area-weighted fan', () => {
  const source = poncho.geometry;
  const before = source.getAttribute('position');
  const fitted = wornPonchoGeometry(coat.geometry, source);
  assert.ok(fitted);
  const position = fitted.getAttribute('position');
  const normal = fitted.getAttribute('normal');
  const index = fitted.index;
  assert.ok(position && normal && index);
  const moved = new Set<number>();
  for (let vertex = 0; vertex < position.count; vertex++) {
    if (Math.abs(position.getZ(vertex) - before.getZ(vertex)) > 1e-9) {
      moved.add(vertex);
    }
  }
  assert.ok(moved.size > 0, 'no vertex moved');
  const sums = new Map<number, [number, number, number]>();
  for (let offset = 0; offset < index.count; offset += 3) {
    const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
    if (!triangle.some((vertex) => moved.has(vertex))) {
      continue;
    }
    const [a, b, c] = triangle;
    assert.ok(a !== undefined && b !== undefined && c !== undefined);
    const ax = position.getX(a),
      ay = position.getY(a),
      az = position.getZ(a),
      abx = position.getX(b) - ax,
      aby = position.getY(b) - ay,
      abz = position.getZ(b) - az,
      acx = position.getX(c) - ax,
      acy = position.getY(c) - ay,
      acz = position.getZ(c) - az,
      nx = aby * acz - abz * acy,
      ny = abz * acx - abx * acz,
      nz = abx * acy - aby * acx;
    for (const vertex of triangle) {
      if (!moved.has(vertex)) {
        continue;
      }
      const sum = sums.get(vertex) ?? [0, 0, 0];
      sum[0] += nx;
      sum[1] += ny;
      sum[2] += nz;
      sums.set(vertex, sum);
    }
  }
  for (const [vertex, sum] of sums) {
    const length = Math.hypot(...sum);
    assert.ok(length > 0);
    const reference = new Vector3(sum[0] / length, sum[1] / length, sum[2] / length);
    const actual = new Vector3(normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex));
    assert.ok(
      actual.angleTo(reference) < 1e-3,
      `vertex ${vertex} off by ${actual.angleTo(reference)}`,
    );
  }
});
