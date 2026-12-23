import { createRequire } from 'node:module';
import { test } from '../common/test.ts';
import { assertAborts } from '../common/callback.ts';

const require = createRequire(import.meta.url);

test('ffi aborts on cross-thread callback invocation', () => {
  const ffiPath = JSON.stringify(require.resolve('@mmty/napi-ffi'));
  const commonPath = JSON.stringify(require.resolve('../common'));
  const workerSource = `
const { workerData } = require('node:worker_threads');
const ffi = require(${ffiPath});
const { fixtureSymbols, libraryPath } = require(${commonPath});
const { functions } = ffi.dlopen(libraryPath, fixtureSymbols);
functions.call_int_callback(workerData, 21);
`;
  assertAborts(
    `'use strict';
const { Worker } = require('node:worker_threads');
const ffi = require(${ffiPath});
const { fixtureSymbols, libraryPath } = require(${commonPath});
const { lib } = ffi.dlopen(libraryPath, fixtureSymbols);
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  (value) => value * 2,
);
new Worker(${JSON.stringify(workerSource)}, { eval: true, workerData: callback });`,
    /Callbacks can only be invoked on the system thread they were created on/,
  );
});
