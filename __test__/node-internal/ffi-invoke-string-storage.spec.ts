import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');

const ffi = require('@mmty/napi-ffi');
const { cString, libraryPath } = require('../common');

const lib = new ffi.DynamicLibrary(libraryPath);
const concat = lib.getFunction('string_concat', {
  arguments: ['pointer', 'pointer'],
  return: 'pointer',
});
const free = lib.getFunction('free_string', {
  arguments: ['pointer'],
  return: 'void',
});

test('string and buffer arguments round-trip through string_concat', () => {
  try {
    for (const [left, right] of [
      ['', ''],
      ['hello ', 'world'],
      ['a'.repeat(128), 'b'.repeat(128)],
      ['\u03b1', '\u03b2'],
    ]) {
      for (const [a, b] of [
        [left, right],
        [cString(left), right],
        [left, cString(right)],
        [cString(left), cString(right)],
      ]) {
        const result = concat(a, b);
        try {
          assert.strictEqual(ffi.toString(result), left + right);
        } finally {
          free(result);
        }
      }
    }
    assert.throws(() => concat('hello', 'bad\0string'), {
      code: 'ERR_INVALID_ARG_VALUE',
    });
    assert.throws(() => concat('hello', 42), {
      code: 'ERR_INVALID_ARG_VALUE',
    });
  } finally {
    lib.close();
  }
});
