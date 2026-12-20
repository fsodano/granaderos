import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createElement as element, act, useEffect, useState } from 'react';
import { present } from './assert-present.ts';
import { createBattle } from '../packages/game/tactical.js';
import { tacticalGridLabel } from '../packages/game/public/game-runtime-api.ts';
const { default: Battlefield } = await import('../apps/web/app/Battlefield.tsx');

const flat = (width: number, height: number) =>
  Array.from({ length: width * height }, (_, index) => ({
    x: index % width,
    y: Math.floor(index / width),
    type: 'grass',
    blocked: false,
    cover: 0,
  }));

void test('exploration forms a movement group and issues one group order', async (context) => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', {
    url: 'https://granaderos.test',
    pretendToBeVisual: true,
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    HTMLElement: dom.window.HTMLElement,
    SVGElement: dom.window.SVGElement,
    Node: dom.window.Node,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  };
  const previous = new Map(
    Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
  );
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.window.HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => null,
  });
  const restoreGlobals = () => {
    for (const [key, descriptor] of previous) {
      if (descriptor) {
        Object.defineProperty(globalThis, key, descriptor);
      } else {
        Reflect.deleteProperty(globalThis, key);
      }
    }
  };

  const battle = createBattle(
    [
      { id: 'a', name: 'Cabral', x: 2, y: 2 },
      { id: 'b', name: 'Dorrego', x: 2, y: 3 },
    ],
    {
      width: 20,
      height: 16,
      tiles: flat(20, 16),
      enemies: [{ id: 'e', x: 19, y: 15 }],
      exploration: true,
      seed: 45,
    },
  );
  assert.equal(battle.mode, 'exploration');
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(present(dom.window.document.getElementById('root')));
  let current = battle;
  function Screen() {
    const [state, setState] = useState(current);
    useEffect(() => {
      current = state;
    }, [state]);
    return element(Battlefield, {
      battle: state,
      onChange: (next: typeof state) => {
        setState(next);
        return next;
      },
      onFinish: () => {},
    });
  }
  await act(async () => root.render(element(Screen)));
  context.after(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      dom.window.close();
      restoreGlobals();
    }
  });
  const document = dom.window.document;
  const click = async (target: Element) =>
    act(async () => {
      target.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    });

  const panel = () => document.querySelector('.ja2-group-move');
  assert.match(
    present(panel()).textContent,
    /Marcha en grupo/,
    'the group control must be visible before any selection',
  );
  const addAll = [...present(panel()).querySelectorAll('button')].find((button) =>
    button.textContent?.includes('Sumar todos los disponibles'),
  );
  assert.ok(addAll);
  await click(addAll);
  assert.match(present(panel()).textContent, /Grupo · 2/);

  const anchor = present(battle.units.find((unit) => unit.side === 'player')),
    target = [...document.querySelectorAll('[data-surface-level="0"]')].find((tile) =>
      tile.getAttribute('aria-label')?.startsWith(`${tacticalGridLabel(anchor.x + 1, anchor.y)},`),
    );
  assert.ok(target);
  await click(target);
  for (
    let waited = 0;
    waited < 100 && current.units.find((unit) => unit.id === anchor.id)?.x === anchor.x;
    waited++
  ) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  }
  assert.equal(current.units.find((unit) => unit.id === anchor.id)?.x, anchor.x + 1);
  assert.match(
    present(document.querySelector('.ja2-group-move [aria-live]')).textContent,
    /El grupo está en marcha/,
  );
});
