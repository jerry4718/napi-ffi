import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');

const { spawnAbortingChild } = require('../common/callback');
const { libraryPath } = require('../common');

// Stopping a Worker while it is inside an FFI callback terminates execution.
// That must stop only the Worker instead of aborting the process.

function runWorker(mode: string) {
  const ffiPath = JSON.stringify(require.resolve('@mmty/napi-ffi'));
  const workerSource = `
const { parentPort, workerData } = require('node:worker_threads');
const ffi = require(${ffiPath});
const { lib, functions } = ffi.dlopen(${JSON.stringify(libraryPath)}, {
  call_int_callback: { arguments: ['pointer', 'i32'], return: 'i32' },
});
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  () => {
    if (workerData === 'exit') process.exit(0);
    parentPort.postMessage('in callback');
    for (;;);
  },
);
functions.call_int_callback(callback, 21);
`;
  return spawnAbortingChild(`'use strict';
const { Worker } = require('node:worker_threads');
const worker = new Worker(${JSON.stringify(workerSource)}, {
  eval: true,
  workerData: ${JSON.stringify(mode)},
});
worker.on('message', () => {
  if (${JSON.stringify(mode)} === 'shutdown') process.exit(0);
  worker.terminate();
});
worker.on('exit', (code) => console.log('worker exited with code ' + code));`);
}

for (const [mode, stdout] of [
  ['shutdown', ''],
  ['terminate', 'worker exited with code 1\n'],
  ['exit', 'worker exited with code 0\n'],
] as const) {
  test(`stopping a Worker inside a callback (${mode}) does not abort`, () => {
    const { status, signal, stdout: actual, stderr } = runWorker(mode);
    assert.strictEqual(status, 0, `signal: ${signal}\nstderr: ${stderr}`);
    assert.strictEqual(actual, stdout);
    assert.doesNotMatch(stderr, /Callbacks cannot throw an exception/);
  });
}
