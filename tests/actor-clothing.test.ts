import test from 'node:test';
import assert from 'node:assert/strict';

const { Mesh, MeshStandardMaterial } = await import('three');
const { CLOTHING_PIGMENT_TOLERANCE, clothingPaint, clothingPigment, paintClothingShader } =
  await import('../apps/web/lib/three/illustrated-clothing.ts');

const mercenaries = ['gaucho', 'granadero', 'royalist', 'friar'] as const;
function garment(name: string) {
  const mesh = new Mesh();
  mesh.name = name;
  const material = new MeshStandardMaterial();
  material.name = 'Apparel_Atlas';
  Reflect.set(material, 'map', { name: 'Broad_Apparel_Pigment', channel: 0 });
  return { mesh, material };
}

void test('mercenary families receive clothing paint on outfit and legwear', () => {
  for (const appearance of mercenaries) {
    for (const part of ['outfit', 'legwear'] as const) {
      const { mesh, material } = garment(`Human_${part}_LOD1`);
      const paint = clothingPaint(mesh, material, appearance);
      assert.ok(paint, `${appearance}:${part}`);
      assert.equal(paint.key, `${appearance}:${part}:lod1`);
      assert.equal(paint.appearance, appearance);
      assert.equal(paint.part, part);
      assert.equal(paint.lod, 1);
      assert.equal(clothingPaint(mesh, material, appearance)?.key, paint.key);
    }
  }
});

void test('non-painted appearances and materials opt out', () => {
  const { mesh, material } = garment('Human_outfit_LOD1');
  assert.equal(clothingPaint(mesh, material, 'horse'), undefined);
  assert.equal(clothingPaint(mesh, material, undefined), undefined);
  const plain = garment('Human_outfit_LOD1');
  plain.material.name = 'Skin';
  assert.equal(clothingPaint(plain.mesh, plain.material, 'gaucho'), undefined);
  const existing = garment('Human_outfit_LOD1');
  assert.equal(
    clothingPaint(existing.mesh, existing.material, 'woman-scout')?.key,
    'woman-scout:outfit:lod1',
  );
});

void test('mercenary pigments stay close to the source palette', () => {
  assert.ok(CLOTHING_PIGMENT_TOLERANCE > 0 && CLOTHING_PIGMENT_TOLERANCE < 0.5);
  for (const appearance of mercenaries) {
    for (const part of ['outfit', 'legwear'] as const) {
      const pigment = clothingPigment(appearance, part);
      assert.ok(pigment, `${appearance}:${part}`);
      assert.equal(pigment.length, 2);
      for (const triple of pigment) {
        for (const channel of triple) {
          assert.ok(Number.isFinite(channel));
          assert.ok(
            Math.abs(channel - 1) <= CLOTHING_PIGMENT_TOLERANCE,
            `${appearance}:${part} ${channel}`,
          );
        }
      }
    }
  }
  assert.equal(clothingPigment('horse', 'outfit'), undefined);
});

void test('the paint shader injects folds for a mercenary material', () => {
  const { mesh, material } = garment('Human_outfit_LOD0');
  const paint = clothingPaint(mesh, material, 'gaucho');
  assert.ok(paint);
  const shader = {
    vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <map_fragment>',
  };
  paintClothingShader(shader, paint);
  assert.ok(shader.vertexShader.includes('vClothingRest'));
  assert.ok(shader.fragmentShader.includes('clothPigment'));
  assert.ok(shader.fragmentShader.includes('clothForm'));
});
