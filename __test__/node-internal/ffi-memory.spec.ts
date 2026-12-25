import { constants as bufferConstants } from 'node:buffer';
import assert from 'node:assert';
import * as ffi from '@mmty/napi-ffi';
import * as common from '../common/index.ts';
import { after, test } from '../common/test.ts';
// Flags:

const { fixtureSymbols, libraryPath } = common;

const { lib, functions: symbols } = ffi.dlopen(libraryPath, {
  allocate_memory: fixtureSymbols.allocate_memory,
  deallocate_memory: fixtureSymbols.deallocate_memory,
  pointer_to_usize: fixtureSymbols.pointer_to_usize,
});

after(() => lib.close());

function withAllocations(fn) {
  const allocations = new Set();

  function alloc(size) {
    const ptr = symbols.allocate_memory(BigInt(size));
    allocations.add(ptr);
    return ptr;
  }

  try {
    fn(alloc);
  } finally {
    for (const ptr of allocations) {
      symbols.deallocate_memory(ptr);
    }
  }
}

test('ffi zero-copy views throw with the V8 sandbox', { skip: !common.hasV8Sandbox }, () => {
  withAllocations(common.mustCall((alloc) => {
    const ptr = alloc(4);
    ffi.exportBuffer(Buffer.from([1, 2, 3, 4]), ptr, 4);
    assert.deepStrictEqual([...ffi.toBuffer(ptr, 4)], [1, 2, 3, 4]);
    assert.throws(() => ffi.toBuffer(ptr, 4, false), { code: 'ERR_OPERATION_FAILED' });
    assert.throws(() => ffi.toArrayBuffer(ptr, 4, false), { code: 'ERR_OPERATION_FAILED' });
  }));
});

test('ffi getRawPointer returns raw addresses for byte sources', () => {
  const buffer = Buffer.from([1, 2, 3]);
  const arrayBuffer = new Uint8Array([4, 5, 6, 7]).buffer;
  const view = new Uint8Array(arrayBuffer, 2);
  const sharedArrayBuffer = new SharedArrayBuffer(4);
  const sharedView = new Uint8Array(sharedArrayBuffer, 2);

  const bufferPointer = ffi.getRawPointer(buffer);
  const arrayBufferPointer = ffi.getRawPointer(arrayBuffer);
  const viewPointer = ffi.getRawPointer(view);
  const sharedArrayBufferPointer = ffi.getRawPointer(sharedArrayBuffer);
  const sharedViewPointer = ffi.getRawPointer(sharedView);

  assert.strictEqual(typeof bufferPointer, 'bigint');
  assert.strictEqual(typeof arrayBufferPointer, 'bigint');
  assert.strictEqual(typeof viewPointer, 'bigint');
  assert.strictEqual(typeof sharedArrayBufferPointer, 'bigint');
  assert.strictEqual(typeof sharedViewPointer, 'bigint');

  assert.strictEqual(bufferPointer, symbols.pointer_to_usize(buffer));
  assert.strictEqual(arrayBufferPointer, symbols.pointer_to_usize(arrayBuffer));
  assert.strictEqual(viewPointer, arrayBufferPointer + 2n);
  assert.strictEqual(sharedViewPointer, sharedArrayBufferPointer + 2n);
});

test('ffi rejects detached array buffers and views as pointers', () => {
  const arrayBuffer = new ArrayBuffer(8);
  const typedArray = new Uint8Array(arrayBuffer);
  const dataView = new DataView(arrayBuffer);

  arrayBuffer.transfer();

  assert.throws(() => ffi.exportArrayBuffer(arrayBuffer, 0n, 0), {
    code: 'ERR_INVALID_ARG_VALUE',
    message: 'ArrayBuffer is detached',
  });

  for (const [value, rawPointerMessage, argumentMessage] of [
    [
      arrayBuffer,
      'ArrayBuffer is detached',
      'Argument 0 is a detached ArrayBuffer',
    ],
    ...[typedArray, dataView].map((view) => [
      view,
      'ArrayBufferView is backed by a detached ArrayBuffer',
      'Argument 0 is an ArrayBufferView backed by a detached ArrayBuffer',
    ]),
  ]) {
    assert.throws(() => ffi.getRawPointer(value), {
      code: 'ERR_INVALID_ARG_VALUE',
      message: rawPointerMessage,
    });
    assert.throws(() => symbols.pointer_to_usize(value), {
      code: 'ERR_INVALID_ARG_VALUE',
      message: argumentMessage,
    });
  }
});

test('ffi toString returns null for a null pointer', () => {
  assert.strictEqual(ffi.toString(0n), null);
});

test('ffi accepts zero-length copies through a null pointer', () => {
  assert.strictEqual(ffi.toBuffer(0n, 0).length, 0);
  assert.strictEqual(ffi.toArrayBuffer(0n, 0).byteLength, 0);
  assert.strictEqual(ffi.exportBuffer(Buffer.alloc(0), 0n, 0), undefined);
  assert.strictEqual(ffi.exportArrayBuffer(new ArrayBuffer(0), 0n, 0), undefined);
  assert.strictEqual(ffi.exportArrayBufferView(new Uint8Array(0), 0n, 0), undefined);
});

test('ffi toBuffer and toArrayBuffer throw when the copy cannot be allocated', {
  skip: (bufferConstants.MAX_LENGTH < 2 ** 50 && 'requires a 64-bit buffer length limit') ||
        (common.isASan && 'ASan aborts on huge allocations') ||
        (common.isAIX && 'huge allocations may succeed on AIX and get the process killed'),
}, () => {
  // The allocation fails before the source pointer is read.
  const error = { code: 'ERR_MEMORY_ALLOCATION_FAILED' };
  assert.throws(() => ffi.toBuffer(1n, 2 ** 50), error);
  assert.throws(() => ffi.toArrayBuffer(1n, 2 ** 50), error);
});

test('ffi memory helpers reject missing required arguments', () => {
  const widths = ['Int8', 'Uint8', 'Int16', 'Uint16', 'Int32', 'Uint32',
                  'Int64', 'Uint64', 'Float32', 'Float64'];

  // Calling a helper with no arguments must report the missing pointer the
  // same way an explicitly passed `undefined` does, instead of returning
  // `undefined` as if the read or the write had succeeded.
  for (const width of widths) {
    for (const name of [`get${width}`, `set${width}`]) {
      assert.throws(() => ffi[name](), { code: 'ERR_INVALID_ARG_TYPE' });
      assert.throws(() => ffi[name](undefined), { code: 'ERR_INVALID_ARG_TYPE' });
    }
  }

  assert.throws(() => ffi.toBuffer(1n), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => ffi.toBuffer(1n, undefined), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => ffi.toArrayBuffer(1n), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.throws(() => ffi.toArrayBuffer(1n, undefined), { code: 'ERR_INVALID_ARG_TYPE' });
});
