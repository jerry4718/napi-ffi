import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import * as common from '../common/index.ts';
import { test } from '../common/test.ts';

const { fixtureSymbols, isWindows, libraryPath } = common;

test('writing to readonly memory via buffer fails', (t) => {
  if (isWindows) {
    t.pass();
    return;
  }
  const symbols = JSON.stringify(fixtureSymbols);
  const libPath = JSON.stringify(libraryPath);
  const { stdout, status } = spawnSync(process.execPath, [
    '-p',
    `
    const ffi = require('@mmty/napi-ffi');
    const { functions } = ffi.dlopen(${libPath}, ${symbols})
    const p = functions.readonly_memory();
    const b = ffi.toBuffer(p, 4096, false);
    b[0] = 42;
    console.log('success');
    `,
  ]);
  assert.notStrictEqual(status, 0);
  assert.strictEqual(stdout.length, 0);
});
