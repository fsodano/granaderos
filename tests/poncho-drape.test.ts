import { register } from 'node:module';
register('../tools/test-render-loader.ts', import.meta.url);
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SkinnedMesh } from 'three';
import { publishedActor } from './published-actor-fixture.ts';
import { isSkinnedMesh } from '../apps/web/lib/three/scene-node-types.ts';

const { fitGauchoPoncho, ponchoGapMetres, PONCHO_MAX_GAP_METRES, PONCHO_SIDE_GAP_METRES } =
  await import('../apps/web/lib/three/gaucho-poncho-fit.ts');
const { Group, Mesh } = await import('three');

const asset = await publishedActor('gaucho', 0);
let found: SkinnedMesh | undefined;
asset.body.scene.traverse((node) => {
  if (isSkinnedMesh(node) && node.name === 'Human_outfit_LOD0') {
    found = node;
  }
});
assert.ok(found);
const outfit = found;
const geometry = outfit.geometry,
  position = geometry.getAttribute('position'),
  normal = geometry.getAttribute('normal'),
  uv = geometry.getAttribute('uv'),
  skinIndex = geometry.getAttribute('skinIndex'),
  skinWeight = geometry.getAttribute('skinWeight'),
  index = geometry.index;
assert.ok(position && normal && uv && skinIndex && skinWeight && index);
const bones = outfit.skeleton.bones.map((bone) => bone.name);

// The poncho is the panel with one constant atlas coordinate. Everything else
// in the outfit is the coat, so the two sets never share a vertex.
const owned = new Set<number>(),
  unowned = new Set<number>();
for (let offset = 0; offset < index.count; offset += 3) {
  const triangle = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
  const poncho = triangle.every(
    (vertex) =>
      Math.abs(uv.getX(vertex) - 0.015625) < 1e-7 && Math.abs(uv.getY(vertex) - 0.984375) < 1e-7,
  );
  for (const vertex of triangle) {
    (poncho ? owned : unowned).add(vertex);
  }
}
const rawPositions = [...position.array],
  twinGeometry = geometry.clone();
const bandHeight = 0.02,
  drapeBottom = 1.06,
  drapeTop = 1.44;
const coatBack = (() => {
  const bands = new Map<number, number>();
  for (const vertex of unowned) {
    const z = position.getZ(vertex);
    if (z >= 0) {
      continue;
    }
    const band = Math.floor(position.getY(vertex) / bandHeight),
      found = bands.get(band);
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
    const exact = y / bandHeight,
      low = Math.floor(exact),
      blend = exact - low;
    return nearest(low) * (1 - blend) + nearest(low + 1) * blend;
  };
})();
type Drape = { worstExcess: number; worstY: number; worstX: number; torsoBackZ: number };
function measureDrape(): Drape {
  let worstExcess = -Infinity,
    worstY = 0,
    worstX = 0,
    torsoBackZ = Infinity;
  for (const vertex of owned) {
    const x = position.getX(vertex),
      y = position.getY(vertex),
      z = position.getZ(vertex);
    if (z >= 0 || y < drapeBottom || y > drapeTop) {
      continue;
    }
    torsoBackZ = Math.min(torsoBackZ, z);
    const excess = coatBack(y) - ponchoGapMetres(x) - z;
    if (excess > worstExcess) {
      worstExcess = excess;
      worstY = y;
      worstX = x;
    }
  }
  return { worstExcess, worstY, worstX, torsoBackZ };
}
const before = measureDrape();
fitGauchoPoncho(asset.body.scene, 'gaucho');
const after = measureDrape();

void test('the poncho back panel is pulled inside the intended coat gap', () => {
  assert.ok(before.worstExcess > 0.1, `raw excess ${before.worstExcess}`);
  assert.ok(after.worstExcess <= 1e-6, `fitted excess ${after.worstExcess}`);
  assert.ok(after.torsoBackZ > before.torsoBackZ + 0.05, 'the back silhouette moved forward');
});
void test('the poncho follows torso and hip bones, never an arm bone', () => {
  const armBones = /^(upperarm|lowerarm|hand|clavicle)_/,
    torso = new Set(['pelvis', 'spine_01', 'spine_02', 'spine_03']);
  let armWeight = 0,
    totalWeight = 0;
  for (const vertex of owned) {
    let dominant = -1,
      dominantWeight = -1;
    for (let slot = 0; slot < 4; slot++) {
      const weight = skinWeight.getComponent(vertex, slot);
      if (weight <= 0) {
        continue;
      }
      const bone = bones[skinIndex.getComponent(vertex, slot)] ?? '';
      totalWeight += weight;
      if (armBones.test(bone)) {
        armWeight += weight;
      }
      if (weight > dominantWeight) {
        dominantWeight = weight;
        dominant = skinIndex.getComponent(vertex, slot);
      }
    }
    assert.ok(torso.has(bones[dominant] ?? ''), bones[dominant]);
  }
  assert.equal(armWeight / totalWeight, 0);
  assert.ok(totalWeight > 0);
});
void test('the drape keeps the authored hem and shoulder rim in place', () => {
  let movedOutside = 0;
  for (const vertex of owned) {
    const y = position.getY(vertex),
      raw = rawPositions[vertex * 3 + 2];
    if ((y < 1.0 || y > 1.5) && raw !== undefined) {
      movedOutside = Math.max(movedOutside, Math.abs(position.getZ(vertex) - raw));
    }
  }
  assert.equal(movedOutside, 0);
});
void test('the fit is idempotent for one geometry', () => {
  const fittedPositions = [...position.array],
    fittedNormals = [...normal.array];
  fitGauchoPoncho(asset.body.scene, 'gaucho');
  assert.deepEqual([...position.array], fittedPositions);
  assert.deepEqual([...normal.array], fittedNormals);
});
void test('the fit is deterministic for the same input geometry', () => {
  const root = new Group(),
    twin = new Mesh(twinGeometry, outfit.material);
  twin.name = 'Human_outfit_LOD0';
  root.add(twin);
  fitGauchoPoncho(root, 'gaucho');
  const twinPosition = twinGeometry.getAttribute('position');
  assert.deepEqual([...twinPosition.array], [...position.array]);
});
void test('the intended gap grows toward the sides but stays bounded', () => {
  assert.equal(ponchoGapMetres(0), PONCHO_MAX_GAP_METRES);
  assert.equal(ponchoGapMetres(0.4), PONCHO_SIDE_GAP_METRES);
  assert.ok(PONCHO_MAX_GAP_METRES < PONCHO_SIDE_GAP_METRES);
  for (let x = 0; x <= 0.5; x += 0.01) {
    const gap = ponchoGapMetres(x);
    assert.ok(gap >= PONCHO_MAX_GAP_METRES && gap <= PONCHO_SIDE_GAP_METRES);
  }
});
