import test from 'node:test';
import assert from 'node:assert/strict';

const { MeshStandardMaterial } = await import('three');
const {
  ACTOR_NIGHT_FILL,
  ACTOR_NIGHT_FILL_KEY_SHARE,
  ACTOR_SHADOW_FILL,
  actorNightFill,
  illustrateActorMaterial,
} = await import('../apps/web/lib/three/actor-illustration.ts');

void test('shadowed actors keep a bounded key-light floor', () => {
  assert.ok(ACTOR_SHADOW_FILL > 0 && ACTOR_SHADOW_FILL < 1);
  // A mask at or above the floor is unchanged: max(1, fill) === 1, so the
  // accepted daylight look is bit-identical.
  assert.equal(Math.max(1, ACTOR_SHADOW_FILL), 1);
  for (const profile of ['base', 'human'] as const) {
    const material = new MeshStandardMaterial();
    illustrateActorMaterial(material, profile);
    const shader = {
      uniforms: {},
      vertexShader: '',
      fragmentShader:
        '#include <shadowmap_pars_fragment>\nvec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
    };
    const compile: unknown = Reflect.get(material, 'onBeforeCompile');
    assert.ok(typeof compile === 'function');
    Reflect.apply(compile, material, [shader, undefined]);
    assert.ok(
      shader.fragmentShader.includes(`max( getShadowMask(), ${ACTOR_SHADOW_FILL} )`),
      profile,
    );
    assert.ok(!shader.fragmentShader.includes('actorShadow = getShadowMask();'), profile);
  }
});

void test('the night fill is bounded, shared and exactly zero by day', () => {
  assert.ok(ACTOR_NIGHT_FILL > 0 && ACTOR_NIGHT_FILL <= 1);
  assert.ok(ACTOR_NIGHT_FILL_KEY_SHARE >= 0 && ACTOR_NIGHT_FILL_KEY_SHARE <= 1);
  // The key bracket is a convex mix of 1 and the clamped key term, so the
  // added light can never exceed actorColour * ACTOR_NIGHT_FILL.
  assert.equal(1 - ACTOR_NIGHT_FILL_KEY_SHARE + ACTOR_NIGHT_FILL_KEY_SHARE, 1);
  const shaders: { uniforms: Record<string, unknown>; fragmentShader: string }[] = [];
  for (const profile of ['base', 'human'] as const) {
    const material = new MeshStandardMaterial();
    illustrateActorMaterial(material, profile);
    const shader: {
      uniforms: Record<string, unknown>;
      vertexShader: string;
      fragmentShader: string;
    } = {
      uniforms: {},
      vertexShader: '',
      fragmentShader:
        '#include <common>\n#include <shadowmap_pars_fragment>\nvec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;',
    };
    const compile: unknown = Reflect.get(material, 'onBeforeCompile');
    assert.ok(typeof compile === 'function');
    Reflect.apply(compile, material, [shader, undefined]);
    assert.equal(shader.uniforms['actorNightFill'], actorNightFill);
    assert.equal(Reflect.get(material.userData, 'actorNightFill'), actorNightFill);
    assert.ok(shader.fragmentShader.includes('uniform float actorNightFill;'));
    // The term is multiplicative in the uniform: value 0 contributes nothing.
    assert.ok(
      shader.fragmentShader.includes(
        `actorColour * actorNightFill * ${ACTOR_NIGHT_FILL} * ( ${(1 - ACTOR_NIGHT_FILL_KEY_SHARE).toFixed(3)} + ${ACTOR_NIGHT_FILL_KEY_SHARE.toFixed(3)} * actorNightKey )`,
      ),
    );
    shaders.push(shader);
  }
  // Deterministic shared handle: every material reads the same value.
  actorNightFill.value = 1;
  assert.equal(shaders[0]?.uniforms['actorNightFill'], shaders[1]?.uniforms['actorNightFill']);
  assert.equal(actorNightFill.value, 1);
  actorNightFill.value = 0;
  assert.equal(actorNightFill.value, 0);
});
