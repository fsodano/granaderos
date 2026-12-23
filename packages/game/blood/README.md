# Blood core

The Blood implementation of the headless Granaderos core. The player
application stays TypeScript, React and Three.js in `apps/web`; this package
only grows the non-UI code that used to live in `packages/game`,
`packages/campaign-format` and the campaign editor's domain.

## Layout

| Path | Holds |
| --- | --- |
| `package.blood` | The `granaderos.core` package: a freestanding WebAssembly cdylib |
| `src/shared/` | Domain primitives ported from `packages/game/domain/shared` |
| `src/abi/` | `@export` entry points for the browser host |
| `parity/` | Differential harnesses that compare Blood against the TypeScript implementation |

## Running it

Blood 0.0.19 or newer is required; native builds need Clang 16 or newer, and
WebAssembly builds need `wasm-ld` (`brew install lld`, or `$BLOOD_WASM_LD`).

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd packages/game/blood && blood test
node tools/build-blood-core.mjs
node packages/game/blood/parity/run_parity.mjs
```

The build writes `.output/blood/granaderos_core.wasm`, which is local build
output and stays out of version control. The parity harness needs that artifact.

## Ported so far

- `DomainRefusal`, the full refusal code taxonomy.
- `RandomSource`, its snapshots, integer draws and range refusals.
- `GameTime`, campaign clocks, elapsed seconds and hour/second accessors.
- `MovementPace`, the faster movement share and its action-point and second
  rounding.
- `ItemCustody`, the one-custodian invariant and guarded transfers.
- `WorldTimeline`, world-event scheduling, ordering and pause decisions
  (no wasm entry yet because its callback needs a boundary design).
- `GameSession`, the active and suspended sector visits, revision admission,
  random source and world timeline.

The WebAssembly exports are `blood_random_next`, `blood_random_advance`,
`blood_random_int`, `blood_random_int_between`, `blood_game_from_clock`,
`blood_game_hour`, `blood_game_second_of_hour`, `blood_game_after`,
`blood_movement_pace`, `blood_faster_action_cost`,
`blood_faster_seconds` and `blood_custody_transfer`.

A `u32` crosses the JavaScript boundary as a signed Number, so the host applies
`>>> 0`; `u64` crosses as a BigInt, and `f64` as a Number. The wasm module is
freestanding: no DOM, IndexedDB, threads or network. The JavaScript wrapper owns
input validation, mirroring the refusals of the TypeScript classes.

`blood-lint.json` allows `unwired_export`: this is a wasm library whose public
Blood API is consumed by the JavaScript host, which the reachability lint cannot
see. Units without a wasm entry are not wired into the application yet.

The remaining slices are listed in
[the Blood migration plan](../../../docs/plans/blood-migration.md).
