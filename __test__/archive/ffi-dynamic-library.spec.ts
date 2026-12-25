import assert from 'node:assert';
import * as ffi from '@mmty/napi-ffi';
import * as common from '../common/index.ts';
import { test } from '../common/test.ts';

const { fixtureSymbols, libraryPath } = common;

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
