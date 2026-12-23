import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

import { nodeProcessAborted } from "./index.ts";

const require = createRequire(import.meta.url);

export function spawnAbortingChild(source: string) {
  const args = ["-e", source];
  if (process.platform === "win32") {
    return spawnSync(process.execPath, args, { encoding: "utf8" });
  }

  // Avoid writing core files for these intentional aborts.
  return spawnSync(
    "/bin/sh",
    ["-c", "ulimit -c 0 && exec \"$@\"", "sh", process.execPath, ...args],
    { encoding: "utf8" },
  );
}

export function assertAborts(source: string, message: RegExp): void {
  const { stderr, status, signal } = spawnAbortingChild(source);
  assert.ok(
    nodeProcessAborted(status, signal),
    `status: ${status}, signal: ${signal}\nstderr: ${stderr}`,
  );
  assert.match(stderr, message);
}

export function assertCallbackAborts(callbackBody: string, message: RegExp): void {
  const ffiPath = JSON.stringify(require.resolve("@mmty/napi-ffi"));
  const commonPath = JSON.stringify(require.resolve("./index"));
  assertAborts(
    `'use strict';
const ffi = require(${ffiPath});
const { fixtureSymbols, libraryPath } = require(${commonPath});
const { lib, functions } = ffi.dlopen(libraryPath, fixtureSymbols);
const callback = lib.registerCallback(
  { arguments: ['i32'], return: 'i32' },
  () => { ${callbackBody} },
);
functions.call_int_callback(callback, 21);`,
    message,
  );
}
