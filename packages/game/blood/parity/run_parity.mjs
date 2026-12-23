#!/usr/bin/env node
// Differential check: the Blood core compiled to WebAssembly must match the
// TypeScript implementation for every case exercised here.
// Run `node tools/build-blood-core.mjs` first. Node 26 runs the TypeScript
// imports directly through its type stripping.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RandomSource } from '../../domain/shared/random-source.ts';
import { Money } from '../../domain/finance/money.ts';
import { Treasury } from '../../domain/finance/treasury.ts';
import { ItemCustody } from '../../domain/world/item-custody.ts';
import { GameTime, gameSecondsFromCampaignClock } from '../../domain/shared/game-time.ts';
import {
  atMovementPace,
  fasterActionCost,
  fasterSeconds,
} from '../../domain/shared/movement-pace.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const wasmPath = path.join(root, '.output/blood/granaderos_core.wasm');

const bytes = await readFile(wasmPath);
const module = new WebAssembly.Module(bytes);
const imports = WebAssembly.Module.imports(module);
if (imports.length > 0) {
  console.error(
    `the core must stay freestanding, found imports: ${imports.map((i) => i.name).join(', ')}`,
  );
  process.exit(1);
}
const core = (await WebAssembly.instantiate(module, {})).exports;

let checks = 0;
let failures = 0;

function same(label, actual, expected) {
  checks += 1;
  if (!Object.is(actual, expected)) {
    failures += 1;
    console.error(`${label}: wasm ${String(actual)} != ts ${String(expected)}`);
  }
}

// A u32 return arrives as a signed Number; the host normalizes it.
const u32 = (value) => value >>> 0;

function checkRandomSource() {
  for (const seed of [0, 1, 2, 42, 1812, 0x7fffffff, 0xffffffff]) {
    same(`next(${seed})`, core.blood_random_next(seed), RandomSource.create(seed).next());

    const advanced = RandomSource.create(seed);
    advanced.next();
    same(`advance(${seed})`, u32(core.blood_random_advance(seed)), advanced.snapshot().seed);

    for (const maximum of [1, 2, 6, 10, 1000, 0xffffffff]) {
      same(
        `int(${seed}, ${maximum})`,
        u32(core.blood_random_int(seed, maximum)),
        RandomSource.create(seed).nextInt(maximum),
      );
    }

    for (const [minimum, maximum] of [
      [0, 0],
      [3, 7],
      [0, 0xffffffff],
      [0xfffffffe, 0xffffffff],
    ]) {
      same(
        `between(${seed}, ${minimum}, ${maximum})`,
        u32(core.blood_random_int_between(seed, minimum, maximum)),
        RandomSource.create(seed).nextIntBetween(minimum, maximum),
      );
    }
  }

  // A long run: advance the wasm seed through the exported step and compare every draw.
  let seed = 1812;
  const sequence = RandomSource.create(seed);
  for (let draw = 0; draw < 500; draw += 1) {
    same(`draw ${draw}`, core.blood_random_next(seed), sequence.next());
    seed = u32(core.blood_random_advance(seed));
  }
}

function checkGameTime() {
  for (const hour of [0, 1, 2, 49, 1000]) {
    for (const second of [0, 30, 59, 3599]) {
      const expected = GameTime.fromCampaignClock(hour, second).seconds;
      const actual = core.blood_game_from_clock(hour, second);
      same(`clock(${hour}, ${second})`, actual, BigInt(expected));
      same(
        `clock seconds(${hour}, ${second})`,
        actual,
        BigInt(gameSecondsFromCampaignClock({ hour, secondOfHour: second })),
      );
    }
  }

  for (const seconds of [0, 1, 3599, 3600, 7230, 176459]) {
    const time = GameTime.atSeconds(seconds);
    const big = BigInt(seconds);
    same(`hour(${seconds})`, core.blood_game_hour(big), BigInt(time.hour));
    same(
      `secondOfHour(${seconds})`,
      core.blood_game_second_of_hour(big),
      BigInt(time.secondOfHour),
    );
  }

  for (const [seconds, duration] of [
    [0, 0],
    [3599, 1],
    [7230, 60],
    [176459, 3600],
  ]) {
    same(
      `after(${seconds}, ${duration})`,
      core.blood_game_after(BigInt(seconds), BigInt(duration)),
      BigInt(GameTime.atSeconds(seconds).afterSeconds(duration).seconds),
    );
  }
}

function checkMovementPace() {
  const costs = [];
  for (let cost = 0; cost <= 200; cost += 1) {
    costs.push(cost);
  }
  costs.push(0.25, 1.5, 2.75);
  for (const cost of costs) {
    same(`pace(${cost})`, core.blood_movement_pace(cost), atMovementPace(cost));
    same(`action cost(${cost})`, core.blood_faster_action_cost(cost), fasterActionCost(cost));
    same(`seconds(${cost})`, core.blood_faster_seconds(cost), fasterSeconds(cost));
  }
}

function checkFinance() {
  const amounts = [0, 1, 999, 500_000_000, 1_000_000_000];
  for (const a of amounts) {
    for (const b of amounts) {
      if (a + b <= 1_000_000_000) {
        same(
          `money plus(${a}, ${b})`,
          core.blood_money_plus(BigInt(a), BigInt(b)),
          BigInt(Money.pesos(a).plus(Money.pesos(b)).pesos),
        );
      }
      if (a >= b) {
        same(
          `money minus(${a}, ${b})`,
          core.blood_money_minus(BigInt(a), BigInt(b)),
          BigInt(Money.pesos(a).minus(Money.pesos(b)).pesos),
        );
      }
      same(
        `treasury pay(${a}, ${b})`,
        core.blood_treasury_after_pay(BigInt(a), BigInt(b)),
        BigInt(payTreasury(a, b)),
      );
      if (a + b <= 1_000_000_000) {
        same(
          `treasury receive(${a}, ${b})`,
          core.blood_treasury_after_receive(BigInt(a), BigInt(b)),
          BigInt(receiveTreasury(a, b)),
        );
      }
    }
  }
}

function payTreasury(balance, amount) {
  const treasury = new Treasury(Money.pesos(balance));
  try {
    treasury.pay(Money.pesos(amount));
  } catch {
    // The wasm export leaves the balance unchanged on refusal.
  }
  return treasury.balance.pesos;
}

function receiveTreasury(balance, amount) {
  const treasury = new Treasury(Money.pesos(balance));
  treasury.receive(Money.pesos(amount));
  return treasury.balance.pesos;
}

const encoder = new TextEncoder();

function writeText(text) {
  const bytes = encoder.encode(text);
  if (bytes.length === 0) {
    return { ptr: 0, len: 0 };
  }
  const ptr = core.blood_alloc(bytes.length, 1) >>> 0;
  new Uint8Array(core.memory.buffer, ptr, bytes.length).set(bytes);
  return { ptr, len: bytes.length };
}

function freeText(slot) {
  if (slot.len > 0) {
    core.blood_free(slot.ptr, slot.len);
  }
}

const custodianKinds = ['character', 'container', 'ground', 'corpse'];

function expectedCustodyStatus(item, expectedKind, expectedId, destinationKind, destinationId) {
  try {
    const custody = new ItemCustody(item, { kind: custodianKinds[expectedKind], id: expectedId });
    custody.transferFrom(
      { kind: custodianKinds[expectedKind], id: expectedId },
      { kind: custodianKinds[destinationKind], id: destinationId },
    );
    return 0;
  } catch {
    return 1;
  }
}

function checkCustody() {
  const items = ['sword', '', 'rifle'];
  const holders = [
    [0, 'maria'],
    [2, 'maria'],
    [0, ''],
    [3, 'body-1'],
  ];
  for (const item of items) {
    for (const [expectedKind, expectedId] of holders) {
      for (const [destinationKind, destinationId] of holders) {
        const itemSlot = writeText(item);
        const expectedSlot = writeText(expectedId);
        const destinationSlot = writeText(destinationId);
        const status = core.blood_custody_transfer(
          itemSlot.ptr,
          itemSlot.len,
          expectedKind,
          expectedSlot.ptr,
          expectedSlot.len,
          destinationKind,
          destinationSlot.ptr,
          destinationSlot.len,
        );
        freeText(itemSlot);
        freeText(expectedSlot);
        freeText(destinationSlot);
        same(
          `custody(${JSON.stringify(item)}, ${expectedKind}:${JSON.stringify(expectedId)} -> ${destinationKind}:${JSON.stringify(destinationId)})`,
          status,
          expectedCustodyStatus(item, expectedKind, expectedId, destinationKind, destinationId),
        );
      }
    }
  }
}

checkRandomSource();
checkGameTime();
checkMovementPace();
checkFinance();
checkCustody();

console.log(`${checks - failures}/${checks} differential checks passed`);
process.exit(failures === 0 ? 0 : 1);
