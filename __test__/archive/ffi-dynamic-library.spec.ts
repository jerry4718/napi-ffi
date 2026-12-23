import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');
const ffi = require('@mmty/napi-ffi');
const { fixtureSymbols, libraryPath } = require('../common');

test('getFunctions uses the same signature cache as getFunction', () => {
  const lib = new ffi.DynamicLibrary(libraryPath);

  try {
    const first = lib.getFunctions({
      add_i32: fixtureSymbols.add_i32,
    });
    assert.strictEqual(first.add_i32(20, 22), 42);

    assert.throws(() => {
      lib.getFunctions({
        add_i32: { arguments: ['u32', 'u32'], return: 'u32' },
      });
    }, /already requested with a different signature/);

    assert.strictEqual(lib.getFunction('add_i32', fixtureSymbols.add_i32).pointer, first.add_i32.pointer);
  } finally {
    lib.close();
  }
});
