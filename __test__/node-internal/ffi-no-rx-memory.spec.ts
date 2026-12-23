import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');
const { endianness } = require('node:os');

const common = require('../common');
const ffi = require('@mmty/napi-ffi');
const { fixtureSymbols, libraryPath } = require('../common');

// This test requires Linux seccomp, a little-endian host, and an
// architecture with a Fast API stub emitter.
const canRun =
  common.isLinux &&
  endianness() === 'LE' &&
  ['x64', 'arm64', 'ppc64', 'riscv64', 'loong64', 's390x'].includes(process.arch);
const run = canRun ? test : test.skip;

run('FFI reports missing executable memory support instead of opaque errors', (t) => {
  const lib = new ffi.DynamicLibrary(libraryPath);
  try {
    let deny;
    try {
      deny = lib.getFunction('deny_executable_memory', {
        arguments: ['function'],
        return: 'i32',
      });
    } catch {
      // The fixture library does not embed the seccomp helper in this build.
      t.pass('skipped: deny_executable_memory is not part of the fixture library');
      return;
    }
    // SAFETY: The fixture ignores the null function pointer and only restricts
    // executable mappings in this jitless test thread.
    const result = deny(null);
    if (result !== 0) {
      t.pass(`skipped: Cannot install seccomp filter: ${result}`);
      return;
    }

    // Repeated rejection must not cache a callable or apply a different signature.
    for (let i = 0; i < 2; i++) {
      assert.throws(() => lib.getFunction('add_i32', fixtureSymbols.add_i32), {
        code: 'ERR_RX_MEMORY_NOT_SUPPORTED',
        message: 'Executable memory is not supported in this environment, but is required for FFI Fast API calls',
      });
    }
    assert.throws(() => lib.getFunction('identity_pointer', {
      arguments: ['pointer'], return: 'pointer',
    }), { code: 'ERR_RX_MEMORY_NOT_SUPPORTED' });

    const fallback = lib.getFunction('identity_i64_fallback', {
      arguments: ['pointer', 'i64', 'function'],
      return: 'i64',
    });
    // SAFETY: The fixture ignores both null pointers and returns the scalar value.
    assert.strictEqual(fallback(null, 42n, null), 42n);

    // Static libffi trampolines may still work. Dynamic closure failures must
    // report the missing capability instead of an opaque allocation error.
    let callback;
    try {
      callback = lib.registerCallback(() => {});
    } catch (err) {
      assert.strictEqual((err as NodeJS.ErrnoException).code, 'ERR_RX_MEMORY_NOT_SUPPORTED');
      assert.strictEqual(
        (err as Error).message,
        'Executable memory is not supported in this environment, but is required for FFI callbacks',
      );
    }
    if (callback !== undefined) {
      lib.unregisterCallback(callback);
    }
  } finally {
    lib.close();
  }
});
