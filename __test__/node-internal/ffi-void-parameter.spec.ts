import assert from 'node:assert';
import * as ffi from '@mmty/napi-ffi';
import { libraryPath } from '../common/index.ts';
import { test } from '../common/test.ts';

// Regression test: 'void' as a parameter type should throw ERR_INVALID_ARG_VALUE
// instead of triggering an internal assertion.

test('void as a parameter type throws ERR_INVALID_ARG_VALUE', () => {
  const lib = new ffi.DynamicLibrary(libraryPath);

  try {
    assert.throws(() => {
      lib.getFunction('add_i32', { return: 'i32', arguments: ['void'] });
    }, { code: 'ERR_INVALID_ARG_VALUE' });

    assert.throws(() => {
      lib.getFunctions({
        add_i32: { return: 'i32', arguments: ['void'] },
      });
    }, { code: 'ERR_INVALID_ARG_VALUE' });
  } finally {
    lib.close();
  }
});
