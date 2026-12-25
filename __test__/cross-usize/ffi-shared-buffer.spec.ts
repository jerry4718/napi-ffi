import assert from 'node:assert';
import { endianness } from 'node:os';
import * as ffi from '@mmty/napi-ffi';
import * as common from '../common/index.ts';
import { test } from '../common/test.ts';

const { libraryPath, usizeMax } = common;

if (endianness() === 'BE') {
  common.skip('shared-buffer FFI is disabled on big-endian hosts');
}

test('pointer fast-path range check follows the platform pointer range', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    identity_pointer: { return: 'pointer', arguments: ['pointer'] },
  });
  try {
    assert.strictEqual(functions.identity_pointer(0n), 0n);
    assert.strictEqual(functions.identity_pointer(usizeMax), usizeMax);

    const expect = { code: 'ERR_INVALID_ARG_VALUE' };
    assert.throws(() => functions.identity_pointer(-1n), expect);
    assert.throws(() => functions.identity_pointer(usizeMax + 1n), expect);
  } finally {
    lib.close();
  }
});
