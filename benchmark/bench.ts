import { Bench } from "tinybench";
import path from "node:path";

import * as ffi from "@mmty/napi-ffi";
import {
  DataType,
  load as loadFfiRs,
  open as openFfiRs,
  define as defineFfiRs,
  funcConstructor,
  createPointer,
  unwrapPointer,
  freePointer,
  PointerType,
} from "ffi-rs";
import ffiNapi from "ffi-napi";
import koffi from "koffi";

const benchDir = import.meta.dirname;
const libraryPath = path.join(benchDir, `bench_library.${ffi.suffix}`);

let nodeFfi: null | typeof import("node:ffi") = null;
try {
  nodeFfi = await import("node:ffi");
} catch {
  nodeFfi = null;
}

const napiFfiLibrary = ffi.dlopen(libraryPath, {
  add_i32: { arguments: ["i32", "i32"], return: "i32" },
  concatenateStrings: { arguments: ["string", "string"], return: "pointer" },
  call_int_callback: { arguments: ["pointer", "i32"], return: "i32" },
});
const napiFfiAddI32 = napiFfiLibrary.functions.add_i32;
const napiFfiConcatenateStrings = napiFfiLibrary.functions.concatenateStrings;
const napiFfiCallIntCallback = napiFfiLibrary.functions.call_int_callback;
const napiFfiIntCallback = napiFfiLibrary.lib.registerCallback(
  { arguments: ["i32"], return: "i32" },
  (value) => value * 2,
);
const napiFfiNativeLibrary = ffi.dlopen(null, {
  atoi: { arguments: ["string"], return: "i32" },
});
const napiFfiAtoi = napiFfiNativeLibrary.functions.atoi;

const ffiRsLibraryName = "benchmark-fixture";
const ffiRsNativeLibraryName = "benchmark-native";
openFfiRs({
  library: ffiRsLibraryName,
  path: path.resolve(libraryPath),
});
openFfiRs({
  library: ffiRsNativeLibraryName,
  path: "",
});

const ffiRsLibrary = defineFfiRs({
  add_i32: {
    library: ffiRsLibraryName,
    retType: DataType.I32,
    paramsType: [DataType.I32, DataType.I32],
  },
});

const ffiRsAddI32 = ffiRsLibrary.add_i32;

function ffiRsConcatenateStrings(a: string, b: string) {
  return loadFfiRs({
    library: ffiRsLibraryName,
    funcName: "concatenateStrings",
    retType: DataType.String,
    paramsType: [DataType.String, DataType.String],
    paramsValue: [a, b],
  });
}

function ffiRsAtoi(value: string) {
  return loadFfiRs({
    library: ffiRsNativeLibraryName,
    funcName: "atoi",
    retType: DataType.I32,
    paramsType: [DataType.String],
    paramsValue: [value],
  });
}

const ffiRsIntCallbackDesc = funcConstructor({
  paramsType: [DataType.I32],
  retType: DataType.I32,
});
const ffiRsIntCallback = createPointer({
  paramsType: [ffiRsIntCallbackDesc],
  paramsValue: [(value: number) => value * 2],
});
const ffiRsCallbackLibrary = defineFfiRs({
  call_int_callback: {
    library: ffiRsLibraryName,
    retType: DataType.I32,
    paramsType: [DataType.External, DataType.I32],
    runInNewThread: true,
  },
});
const ffiRsCallIntCallback = ffiRsCallbackLibrary.call_int_callback;

const ffiNapiLibrary = ffiNapi.Library(libraryPath, {
  add_i32: ["int32", ["int32", "int32"]],
  concatenateStrings: ["string", ["string", "string"]],
  call_int_callback: ["int32", ["pointer", "int32"]],
});
const ffiNapiAddI32 = ffiNapiLibrary.add_i32;
const ffiNapiConcatenateStrings = ffiNapiLibrary.concatenateStrings;
const ffiNapiCallIntCallback = ffiNapiLibrary.call_int_callback;
const ffiNapiIntCallback = ffiNapi.Callback<
  typeof ffiNapi.types.int,
  [typeof ffiNapi.types.int]
>(
  ffiNapi.types.int,
  [ffiNapi.types.int],
  (value: number) => value * 2,
);
const ffiNapiNativeLibrary = ffiNapi.Library(null, {
  atoi: ["int32", ["string"]],
});
const ffiNapiAtoi = ffiNapiNativeLibrary.atoi;

const nodeFfiLibrary = nodeFfi?.dlopen(libraryPath, {
  add_i32: { arguments: ["i32", "i32"], return: "i32" },
  concatenateStrings: { arguments: ["string", "string"], return: "pointer" },
  call_int_callback: { arguments: ["pointer", "i32"], return: "i32" },
});
const nodeFfiAddI32 = nodeFfiLibrary?.functions.add_i32;
const nodeFfiConcatenateStrings = nodeFfiLibrary?.functions.concatenateStrings;
const nodeFfiCallIntCallback = nodeFfiLibrary?.functions.call_int_callback;
const nodeFfiIntCallback = nodeFfiLibrary?.lib.registerCallback(
  { arguments: ["i32"], return: "i32" },
  (value) => value * 2,
);
const nodeFfiNativeLibrary = nodeFfi?.dlopen(null, {
  atoi: { arguments: ["string"], return: "i32" },
});
const nodeFfiAtoi = nodeFfiNativeLibrary?.functions.atoi;

const koffiLibrary = koffi.load(libraryPath);
const koffiNativeLibrary = koffi.load("");
const koffiAddI32 = koffiLibrary.func("add_i32", "int", ["int", "int"]);
const koffiConcatenateStrings = koffiLibrary.func(
  "concatenateStrings",
  "str",
  ["str", "str"],
);
const koffiIntCallbackProto = koffi.proto("int KoffiIntCallback(int value)");
const koffiCallIntCallback = koffiLibrary.func("call_int_callback", "int", [
  koffi.pointer(koffiIntCallbackProto),
  "int",
]);
const koffiIntCallback = koffi.register(
  (value: number) => value * 2,
  koffi.pointer(koffiIntCallbackProto),
);
const koffiAtoi = koffiNativeLibrary.func("atoi", "int", ["str"]);

function addI32InJs(a: number, b: number) {
  return a + b;
}

function concatenateStringsInJs(a: string, b: string) {
  return a + b;
}

function atoiInJs(value: string) {
  return Number.parseInt(value, 10);
}

function doubleValueInJs(value: number) {
  return value * 2;
}

function callIntCallbackInJs(
  callback: (value: number) => number,
  value: number,
) {
  return callback(value);
}

const expected = 42;
if (napiFfiAddI32(10, 32) !== expected) {
  throw new Error("napi-ffi benchmark setup failed");
}
if (ffiRsAddI32([10, 32]) !== expected) {
  throw new Error("ffi-rs benchmark setup failed");
}
if (ffiNapiAddI32(10, 32) !== expected) {
  throw new Error("ffi-napi benchmark setup failed");
}
if (koffiAddI32(10, 32) !== expected) {
  throw new Error("koffi benchmark setup failed");
}
if (nodeFfiAddI32 && nodeFfiAddI32(10, 32) !== expected) {
  throw new Error("node:ffi benchmark setup failed");
}
if (addI32InJs(10, 32) !== expected) {
  throw new Error("js benchmark setup failed");
}

if (ffi.toString(napiFfiConcatenateStrings("foo", "bar")) !== "foobar") {
  throw new Error("napi-ffi concatenateStrings benchmark setup failed");
}
if (ffiRsConcatenateStrings("foo", "bar") !== "foobar") {
  throw new Error("ffi-rs concatenateStrings benchmark setup failed");
}
if (ffiNapiConcatenateStrings("foo", "bar") !== "foobar") {
  throw new Error("ffi-napi concatenateStrings benchmark setup failed");
}
if (koffiConcatenateStrings("foo", "bar") !== "foobar") {
  throw new Error("koffi concatenateStrings benchmark setup failed");
}
if (
  nodeFfiConcatenateStrings &&
  !nodeFfiConcatenateStrings("foo", "bar")
) {
  throw new Error("node:ffi concatenateStrings benchmark setup failed");
}
if (concatenateStringsInJs("foo", "bar") !== "foobar") {
  throw new Error("js concatenateStrings benchmark setup failed");
}

if (napiFfiAtoi("1000") !== 1000) {
  throw new Error("napi-ffi atoi benchmark setup failed");
}
if (ffiRsAtoi("1000") !== 1000) {
  throw new Error("ffi-rs atoi benchmark setup failed");
}
if (ffiNapiAtoi("1000") !== 1000) {
  throw new Error("ffi-napi atoi benchmark setup failed");
}
if (koffiAtoi("1000") !== 1000) {
  throw new Error("koffi atoi benchmark setup failed");
}
if (nodeFfiAtoi && nodeFfiAtoi("1000") !== 1000) {
  throw new Error("node:ffi atoi benchmark setup failed");
}
if (atoiInJs("1000") !== 1000) {
  throw new Error("js atoi benchmark setup failed");
}

if (napiFfiCallIntCallback(napiFfiIntCallback, 21) !== expected) {
  throw new Error("napi-ffi callback benchmark setup failed");
}
if ((await ffiRsCallIntCallback([...unwrapPointer(ffiRsIntCallback), 21])) !== expected) {
  throw new Error("ffi-rs callback benchmark setup failed");
}
if (ffiNapiCallIntCallback(ffiNapiIntCallback, 21) !== expected) {
  throw new Error("ffi-napi callback benchmark setup failed");
}
if (koffiCallIntCallback(koffiIntCallback, 21) !== expected) {
  throw new Error("koffi callback benchmark setup failed");
}
if (
  nodeFfiIntCallback &&
  nodeFfiCallIntCallback &&
  nodeFfiCallIntCallback(nodeFfiIntCallback, 21) !== expected
) {
  throw new Error("node:ffi callback benchmark setup failed");
}
if (callIntCallbackInJs(doubleValueInJs, 21) !== expected) {
  throw new Error("js callback benchmark setup failed");
}

const addI32Bench = new Bench();
addI32Bench.add("napi-ffi", () => {
  napiFfiAddI32(10, 32);
});
addI32Bench.add("ffi-rs", () => {
  ffiRsAddI32([10, 32]);
});
addI32Bench.add("ffi-napi", () => {
  ffiNapiAddI32(10, 32);
});
addI32Bench.add("koffi", () => {
  koffiAddI32(10, 32);
});
if (nodeFfiAddI32) {
  addI32Bench.add("node:ffi", () => {
    nodeFfiAddI32(10, 32);
  });
} else {
  console.warn(
    "Skipping node:ffi benchmark because node:ffi is unavailable. Run with --experimental-ffi.",
  );
}
addI32Bench.add("JavaScript", () => {
  addI32InJs(10, 32);
});

const concatenateStringsBench = new Bench();
concatenateStringsBench.add("napi-ffi", () => {
  napiFfiConcatenateStrings("foo", "bar");
});
concatenateStringsBench.add("ffi-rs", () => {
  ffiRsConcatenateStrings("foo", "bar");
});
concatenateStringsBench.add("ffi-napi", () => {
  ffiNapiConcatenateStrings("foo", "bar");
});
concatenateStringsBench.add("koffi", () => {
  koffiConcatenateStrings("foo", "bar");
});
if (nodeFfiConcatenateStrings) {
  concatenateStringsBench.add("node:ffi", () => {
    nodeFfiConcatenateStrings("foo", "bar");
  });
}
concatenateStringsBench.add("JavaScript", () => {
  concatenateStringsInJs("foo", "bar");
});

const atoiBench = new Bench();
atoiBench.add("napi-ffi", () => {
  napiFfiAtoi("1000");
});
atoiBench.add("ffi-rs", () => {
  ffiRsAtoi("1000");
});
atoiBench.add("ffi-napi", () => {
  ffiNapiAtoi("1000");
});
atoiBench.add("koffi", () => {
  koffiAtoi("1000");
});
if (nodeFfiAtoi) {
  atoiBench.add("node:ffi", () => {
    nodeFfiAtoi("1000");
  });
}
atoiBench.add("JavaScript", () => {
  atoiInJs("1000");
});

const callbackBench = new Bench();
callbackBench.add("napi-ffi", () => {
  napiFfiCallIntCallback(napiFfiIntCallback, 21);
});
callbackBench.add("ffi-rs", async () => {
  await ffiRsCallIntCallback([...unwrapPointer(ffiRsIntCallback), 21]);
});
callbackBench.add("ffi-napi", () => {
  ffiNapiCallIntCallback(ffiNapiIntCallback, 21);
});
callbackBench.add("koffi", () => {
  koffiCallIntCallback(koffiIntCallback, 21);
});
if (nodeFfiIntCallback && nodeFfiCallIntCallback) {
  callbackBench.add("node:ffi", () => {
    nodeFfiCallIntCallback(nodeFfiIntCallback, 21);
  });
}
callbackBench.add("JavaScript", () => {
  callIntCallbackInJs(doubleValueInJs, 21);
});

const benches = [
  { name: "add_i32", bench: addI32Bench },
  { name: "concatenateStrings", bench: concatenateStringsBench },
  { name: "atoi", bench: atoiBench },
  { name: "call_int_callback", bench: callbackBench },
];

for (const { name, bench } of benches) {
  await bench.run();
  console.log(`\n${name}`);
  console.table(bench.table());
}

napiFfiLibrary.lib.unregisterCallback(napiFfiIntCallback);
if (nodeFfiIntCallback) {
  nodeFfiLibrary?.lib.unregisterCallback(nodeFfiIntCallback);
}
nodeFfiLibrary?.lib.close();
nodeFfiNativeLibrary?.lib.close();
napiFfiLibrary.lib.close();
napiFfiNativeLibrary.lib.close();
freePointer({
  paramsType: [ffiRsIntCallbackDesc],
  paramsValue: ffiRsIntCallback,
  pointerType: PointerType.RsPointer,
});
koffi.unregister(koffiIntCallback);
koffiLibrary.unload();
koffiNativeLibrary.unload();
