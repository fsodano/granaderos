# Migrating the headless core to Blood

## Goal

Move the non-UI code of Granaderos to
[Blood](../../packages/game/blood/README.md): the game domain and application
rules, the campaign format, and the editor's domain. The player interface stays
TypeScript, React and Three.js, and the Blood core reaches it through
WebAssembly.

## Boundaries

Moves to Blood, in order of dependency:

1. Shared domain primitives (`packages/game/domain/shared`).
2. Campaign format validation and identity (`packages/campaign-format`).
3. Game domain aggregates and their rules (`packages/game/domain`).
4. Battle planning behind the existing worker protocol (`runBattleJob`).
5. Game application use cases (`packages/game/application`).
6. Campaign editor domain and application rules (`apps/campaign-editor/domain`,
   `application`).

Stays TypeScript:

- `apps/web`: React components, the SVG tactical overlay, Three.js rendering,
  input, audio, and browser storage adapters.
- Infrastructure that binds to browser mechanisms such as IndexedDB.
- npm, Vite and Vinext build tooling, and the asset pipeline that depends on
  Python and external image tools.
- `reference/native`, the JA2 C++ reference submodule, which is not product code.

## Delivery shape

The Blood core is a freestanding `wasm32-unknown-unknown` cdylib, built from
`packages/game/blood`. It grows bottom-up from pure, deterministic modules.
The TypeScript implementation stays in place as the reference until the
matching Blood unit passes the same tests and a differential harness against
the TypeScript behavior. Only then does a caller switch.

The existing architecture already makes this possible: `domain` and
`application` are free of browser globals and `Math.random`, and
`packages/game/public` is the seam the applications import. The battle worker
is the first coarse-grained runtime boundary because it already exchanges
structured messages, so a Wasm module can sit inside it without changing the
protocol shape.

Data crosses the boundary as JSON for structured messages, and as packed
`@repr(C)` records or spans when profiling shows the copy matters. A `u32`
arrives in JavaScript as a signed Number (`>>> 0`), and a `u64` as a BigInt.

## Slices

| Slice | Content | Proof |
| --- | --- | --- |
| 0 | Package lane, wasm ABI, differential harness | `blood test` and the parity harness |
| 1 | Shared primitives: time, random source, movement pace, refusal | Ported unit tests plus parity |
| 2 | Campaign format: JSON values, schemas, identity, validation | Editor and CLI validate the same fixtures |
| 3 | Domain aggregates: inventory, journeys, perception, personnel, sector sessions | Domain tests in Blood and parity |
| 4 | Battle worker: reachability, turn resolution, group movement, actions | Worker contract tests against both implementations |
| 5 | Application use cases and repository ports | Use-case tests with in-memory repositories |
| 6 | Editor domain and application | Editor tests against the same campaign fixtures |

## Boundary notes

The wasm ABI is the part that decides how fast the rest can move:

- `u32` arrives in JavaScript as a signed Number (`>>> 0`), `u64` as a BigInt,
  and `f64` as a Number.
- `[u8]` parameters pass as `(ptr, len)`. The host allocates with
  `blood_alloc`, frees with `blood_free`, and recreates typed-array views after
  any call that can grow memory.
- Enum tags cross as `u32`; the JavaScript wrapper validates inputs and owns
  the user-facing refusals.
- Compound records start as JSON bytes, matching the existing battle worker
  messages, and move to `@repr(C)` records or `bind.Pack` only when profiling
  shows the copies matter.

Three TypeScript shapes need a decision before their units move:

- `Record<string, unknown>` metadata (for example `Item`): either a typed
  Blood sum type for known metadata or opaque JSON bytes.
- Callbacks such as `WorldTimeline.advanceTo` and `ResidentRoutine.advanceTo`:
  either a JSON request/response entry that returns the event decisions, or a
  Blood-side policy type.
- Mutable object graphs with optional fields: Blood value structs with
  `Option<T>` fields and explicit write-back, rather than shared references.

## Verification

Each slice must:

- Pass its ported Blood tests with `blood test`.
- Pass `blood check` and `blood lint` for the package.
- Match the TypeScript implementation in a differential harness over real
  fixtures, not only hand-picked numbers.
- Keep the existing TypeScript tests and application checks green while both
  implementations coexist.
- Show a measured improvement, or no regression, before a hot path switches.

## Risks and limits

- Blood is pre-alpha (`0.0.19` here) with no compatibility promise before 1.0;
  syntax and standard library APIs still change.
- Crypto and TLS are unaudited, so saves, authentication and networking do not
  move yet.
- Wasm is single-threaded: concurrency stays in web workers, one instance each.
- Wasm has no DOM, IndexedDB, WebGL or audio; those adapters remain TypeScript.
- Boundary serialization can erase compute gains, so coarse-grained entries and
  measurement come first.
- Debugging Wasm is harder than debugging V8; the TypeScript reference stays
  until parity is proven.

## Hosting

The deployment is a static export, so hosting does not change: the Blood
WebAssembly module is one more static asset under the existing base path, and
GitHub Pages serves it alongside the HTML, worker bundles and glTF files. No
server is needed. GitHub Pages cannot set COOP/COEP headers, so wasm threads
and SharedArrayBuffer are out of scope; the core is single-threaded anyway.
