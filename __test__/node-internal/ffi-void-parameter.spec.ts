import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');

const ffi = require('@mmty/napi-ffi');
const { libraryPath } = require('../common');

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
