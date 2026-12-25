import assert from 'node:assert';
import * as ffi from '@mmty/napi-ffi';
import * as common from '../common/index.ts';
import { test } from '../common/test.ts';

const { fixtureSymbols, libraryPath } = common;

function getLibrary() {
  return ffi.dlopen(libraryPath, fixtureSymbols);
}

test('ffi typed array accessors work', () => {
  const { lib, functions: symbols } = getLibrary();
  try {
    const ints = new Int32Array([10, 20, 30, 40]);
    assert.strictEqual(symbols.array_get_i32(ints, common.usizeWrap(2)), 30);
    symbols.array_set_i32(ints, common.usizeWrap(1), 22);
    assert.deepStrictEqual([...ints], [10, 22, 30, 40]);

    const doubles = new Float64Array([1, 2, 3, 4]);
    assert.strictEqual(symbols.array_get_f64(doubles, common.usizeWrap(1)), 2);
    symbols.array_set_f64(doubles, common.usizeWrap(2), 39.5);
    assert.deepStrictEqual([...doubles], [1, 2, 39.5, 4]);
  } finally {
    lib.close();
  }
});
