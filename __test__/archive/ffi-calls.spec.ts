import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
<<<<<<<< HEAD:__test__/node-internal/ffi-calls.spec.ts
// Flags:  --expose-gc
========
>>>>>>>> e1afc85 (test: reorganize Node internal FFI tests):__test__/archive/ffi-calls.spec.ts
const common = require('../common');
const { gcUntil } = require('../common/gc');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const ffi = require('@mmty/napi-ffi');
<<<<<<<< HEAD:__test__/node-internal/ffi-calls.spec.ts
const { cString, fixtureSymbols, libraryPath, nativeSize } = require('../common');
========
const { cString, fixtureSymbols, libraryPath } = require('../common');
>>>>>>>> e1afc85 (test: reorganize Node internal FFI tests):__test__/archive/ffi-calls.spec.ts

function getLibrary() {
  return ffi.dlopen(libraryPath, fixtureSymbols);
}

test('ffi callbacks can be registered and invoked', () => {
  const { lib, functions: symbols } = getLibrary();
  const seen = [];
  const intCallback = lib.registerCallback({ arguments: ['i32'], return: 'i32' }, (value) => value * 2);
  const stringCallback = lib.registerCallback({ arguments: ['pointer'], return: 'void' }, (ptr) =>
    seen.push(ffi.toString(ptr)),
  );
  const binaryCallback = lib.registerCallback({ arguments: ['i32', 'i32'], return: 'i32' }, (a, b) => a + b);

  try {
    assert.strictEqual(symbols.call_int_callback(intCallback, 21), 42);
    symbols.call_string_callback(stringCallback, cString('hello callback'));
    assert.deepStrictEqual(seen, ['hello callback']);
    assert.strictEqual(symbols.call_binary_int_callback(binaryCallback, 19, 23), 42);

    const nullPointerCallback = lib.registerCallback({ return: 'pointer' }, () => null);
    const undefinedPointerCallback = lib.registerCallback({ return: 'pointer' }, () => undefined);
    try {
      assert.strictEqual(symbols.call_pointer_callback_is_null(nullPointerCallback), 1);
      assert.strictEqual(symbols.call_pointer_callback_is_null(undefinedPointerCallback), 1);
    } finally {
      lib.unregisterCallback(nullPointerCallback);
      lib.unregisterCallback(undefinedPointerCallback);
    }
  } finally {
    lib.unregisterCallback(intCallback);
    lib.unregisterCallback(stringCallback);
    lib.unregisterCallback(binaryCallback);
    lib.close();
  }
});

test('ffi callback ref and unref APIs work', () => {
  const { lib, functions: symbols } = getLibrary();
  let called = false;
  const values = [];
  const voidCallback = lib.registerCallback(() => {
    called = true;
  });
  const countingCallback = lib.registerCallback({ arguments: ['i32'], return: 'i32' }, (value) => {
    values.push(value);
    return 0;
  });

  try {
    lib.unrefCallback(voidCallback);
    lib.refCallback(voidCallback);
    symbols.call_void_callback(voidCallback);
    symbols.call_callback_multiple_times(countingCallback, 5);

    assert.strictEqual(called, true);
    assert.deepStrictEqual(values, [0, 1, 2, 3, 4]);

    lib.unregisterCallback(voidCallback);
    lib.unregisterCallback(countingCallback);

    assert.throws(() => lib.refCallback(voidCallback), /Callback not found/);
    assert.throws(() => lib.unregisterCallback(-1n), /The first argument must be a non-negative bigint/);
  } finally {
    lib.close();
  }
});

function assertInvalidCallbackReturnAborts(returnExpression) {
  const { stderr, status, signal } = spawnSync(
    process.execPath,
    [
      '-e',
      `const ffi = require(${JSON.stringify(require.resolve('@mmty/napi-ffi'))});
const { fixtureSymbols, libraryPath } = require(${JSON.stringify(require.resolve('../common'))});
const { lib, functions } = ffi.dlopen(libraryPath, fixtureSymbols);
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  () => (${returnExpression}),
);
functions.call_int_callback(callback, 21);`,
    ],
    {
      encoding: 'utf8',
    },
  );

  assert.ok(
    common.nodeProcessAborted(status, signal),
    `status: ${status}, signal: ${signal}
stderr: ${stderr}`,
  );
  assert.match(stderr, /Callback returned invalid value for declared FFI type/);
}

function assertInvalidCallbackBehaviorAborts(callbackBody, message) {
  const { stderr, status, signal } = spawnSync(
    process.execPath,
    [
      '-e',
      `const ffi = require(${JSON.stringify(require.resolve('@mmty/napi-ffi'))});
const { fixtureSymbols, libraryPath } = require(${JSON.stringify(require.resolve('../common'))});
const { lib, functions } = ffi.dlopen(libraryPath, fixtureSymbols);
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  () => { ${callbackBody} },
);
functions.call_int_callback(callback, 21);`,
    ],
    {
      encoding: 'utf8',
    },
  );

  assert.ok(
    common.nodeProcessAborted(status, signal),
    `status: ${status}, signal: ${signal}
stderr: ${stderr}`,
  );
  assert.ok(message.test(stderr), stderr);
}

function assertCrossThreadCallbackAbort() {
  const workerSource = `
const { workerData } = require('node:worker_threads');
const ffi = require(${JSON.stringify(require.resolve('@mmty/napi-ffi'))});
const { fixtureSymbols, libraryPath } = require(${JSON.stringify(require.resolve('../common'))});
const { functions } = ffi.dlopen(libraryPath, fixtureSymbols);
functions.call_int_callback(workerData, 21);
`;
  const { stderr, status, signal } = spawnSync(
    process.execPath,
    [
      '-e',
      `const { Worker } = require('node:worker_threads');
const ffi = require(${JSON.stringify(require.resolve('@mmty/napi-ffi'))});
const { fixtureSymbols, libraryPath } = require(${JSON.stringify(require.resolve('../common'))});
const { lib } = ffi.dlopen(libraryPath, fixtureSymbols);
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  (value) => value * 2,
);
new Worker(${JSON.stringify(workerSource)}, { eval: true, workerData: callback });`,
    ],
    {
      encoding: 'utf8',
    },
  );

  assert.ok(
    common.nodeProcessAborted(status, signal),
    `status: ${status}, signal: ${signal}
stderr: ${stderr}`,
  );
  assert.match(stderr, /Callbacks can only be invoked on the system thread they were created on/);
}

test('ffi aborts on invalid callback return values', () => {
  assertInvalidCallbackReturnAborts('1.5');
  assertInvalidCallbackReturnAborts('2 ** 40');
});

test('ffi aborts on invalid callback behavior', () => {
  assertInvalidCallbackBehaviorAborts('throw new Error("boom");', /Callbacks cannot throw an exception/);
  assertInvalidCallbackBehaviorAborts('return Promise.resolve(1);', /Callbacks cannot return promises/);
});

test('ffi aborts on cross-thread callback invocation', () => {
  assertCrossThreadCallbackAbort();
});

test('ffi unrefCallback releases callback function', async () => {
  const { lib, functions: symbols } = getLibrary();
  try {
    let callback = () => 1;
    const ref = new WeakRef(callback);
    const pointer = lib.registerCallback({ arguments: ['i32'], return: 'i32' }, callback);

    lib.unrefCallback(pointer);
    callback = null;

    await gcUntil('ffi unrefCallback releases callback function', () => {
      return ref.deref() === undefined;
    });

    assert.strictEqual(symbols.call_int_callback(pointer, 21), 0);
    lib.unregisterCallback(pointer);
  } finally {
    lib.close();
  }
});

test('ffi unrefCallback zero-fills narrow callback return', async () => {
  const { lib, functions: symbols } = getLibrary();
  try {
    let callback = () => 1;
    const ref = new WeakRef(callback);
    const pointer = lib.registerCallback({ arguments: ['i8'], return: 'i8' }, callback);

    lib.unrefCallback(pointer);
    callback = null;

    await gcUntil('ffi unrefCallback zero-fills narrow callback return', () => {
      return ref.deref() === undefined;
    });

    assert.strictEqual(symbols.call_int8_callback(pointer, 21), 0);
    lib.unregisterCallback(pointer);
  } finally {
    lib.close();
  }
});

test('ffi refCallback retains callback function', async () => {
  const { lib } = getLibrary();
  try {
    let callback = () => 1;
    const ref = new WeakRef(callback);
    const pointer = lib.registerCallback({ return: 'i32' }, callback);

    lib.unrefCallback(pointer);
    lib.refCallback(pointer);
    callback = null;

    for (let i = 0; i < 5; i++) {
      await gcUntil('ffi refCallback retains callback function', () => true, 1);
      assert.strictEqual(typeof ref.deref(), 'function');
    }

    lib.unregisterCallback(pointer);
  } finally {
    lib.close();
  }
});

test('closing a library invalidates callbacks', () => {
  const { lib } = getLibrary();
  const callback = lib.registerCallback(() => {});

  lib.close();

  assert.throws(() => lib.unregisterCallback(callback), /Library is closed/);
  assert.throws(() => lib.refCallback(callback), /Library is closed/);
  assert.throws(() => lib.unrefCallback(callback), /Library is closed/);
});

test('ffi string signatures reject strings containing null bytes', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    safe_strlen: { arguments: ['string'], return: 'i32' },
  });
  try {
    assert.throws(() => functions.safe_strlen('hello\0world'), /null bytes/);
  } finally {
    lib.close();
  }
});

test('ffi is_null_pointer distinguishes null and valid pointers', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    is_null_pointer: { arguments: ['pointer'], return: 'u8' },
  });
  try {
    assert.strictEqual(functions.is_null_pointer(null), 1);
    assert.strictEqual(functions.is_null_pointer(undefined), 1);
    const buf = Buffer.from([1]);
    assert.strictEqual(functions.is_null_pointer(buf), 0);
  } finally {
    lib.close();
  }
});

test('ffi noop_void returns undefined', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    noop_void: { arguments: [], return: 'void' },
  });
  try {
    assert.strictEqual(functions.noop_void(), undefined);
  } finally {
    lib.close();
  }
});

test('ffi identity_i32 returns the input value', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    identity_i32: { arguments: ['i32'], return: 'i32' },
  });
  try {
    assert.strictEqual(functions.identity_i32(42), 42);
    assert.strictEqual(functions.identity_i32(-7), -7);
  } finally {
    lib.close();
  }
});

test('ffi string_first_char and string_equals_hello work with string signatures', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    string_first_char: { arguments: ['string'], return: 'u8' },
    string_equals_hello: { arguments: ['string'], return: 'u8' },
  });
  try {
    assert.strictEqual(functions.string_first_char('hello'), 104);
    assert.strictEqual(functions.string_first_char(null), 0);
    assert.strictEqual(functions.string_equals_hello('hello'), 1);
    assert.strictEqual(functions.string_equals_hello('world'), 0);
  } finally {
    lib.close();
  }
});

test('ffi sum_5_i32 and sum_8_i32 support variadic-length integer sums', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    sum_5_i32: { arguments: ['i32', 'i32', 'i32', 'i32', 'i32'], return: 'i32' },
    sum_8_i32: {
      arguments: ['i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'],
      return: 'i32',
    },
  });
  try {
    assert.strictEqual(functions.sum_5_i32(1, 2, 3, 4, 5), 15);
    assert.strictEqual(functions.sum_8_i32(1, 2, 3, 4, 5, 6, 7, 8), 36);
  } finally {
    lib.close();
  }
});
