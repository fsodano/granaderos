#!/usr/bin/env node
// Builds the Blood core to a WebAssembly cdylib for the browser host.
// The artifact is local build output and lives under ignored `.output/`.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const packageDir = path.join(root, 'packages/game/blood');
const outputDir = path.join(root, '.output/blood');
const outputFile = path.join(outputDir, 'granaderos_core.wasm');
const blood = process.env.BLOOD_BIN ?? 'blood';

if (!process.env.BLOOD_WASM_LD) {
  const linker = spawnSync('wasm-ld', ['--version'], { stdio: 'ignore' });
  if (linker.error) {
    console.error(
      'wasm-ld is not on PATH. Install LLVM lld (for example `brew install lld`) ' +
        'or point BLOOD_WASM_LD at a wasm-ld wrapper.',
    );
    process.exit(1);
  }
}

mkdirSync(outputDir, { recursive: true });
const build = spawnSync(
  blood,
  ['build', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', outputFile],
  { cwd: packageDir, stdio: 'inherit' },
);
if (build.error) {
  console.error(
    `Could not run \`${blood}\`. Install Blood 0.0.19+ and put it on PATH, or set BLOOD_BIN.`,
  );
  process.exit(1);
}
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}
console.log(`built ${path.relative(root, outputFile)}`);
