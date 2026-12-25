import type { DynamicLibrary } from "./library";
import { invalidArgType, invalidArgValue } from './errors'
import { native } from './native'
import type { FfiKind } from "../native";

export type Nullable<T> = T | null

export interface FunctionSignature {
  return?: ReturnType | undefined;
  arguments?: readonly ArgumentType[] | undefined;
}

export interface FunctionDefinitions {
  [symbol: string]: FunctionSignature;
}

export type CallbackFunction<
  R extends ReturnType = any,
  P extends readonly ArgumentType[] = any[],
> = (...args: { [K in keyof P]: ArgumentTypeMap[DataTypeMap[P[K]]] }) => ReturnTypeMap[DataTypeMap[R]];

export interface WrappedFunction<
  R extends ReturnType = any,
  P extends readonly ArgumentType[] = any[],
> extends CallbackFunction<R, P> {
  readonly pointer: bigint;
}

export type CallbackFunctionFromSignature<T extends FunctionSignature> = CallbackFunction<
  ReturnTypeFromFunctionSignature<T>,
  ArgumentTypesFromFunctionSignature<T>
>;

export type WrappedFunctionFromSignature<T extends FunctionSignature> = WrappedFunction<
  ReturnTypeFromFunctionSignature<T>,
  ArgumentTypesFromFunctionSignature<T>
>;

export type WrappedFunctionsFromDefinitions<T extends FunctionDefinitions> = {
  [K in keyof T]: WrappedFunctionFromSignature<T[K]>;
};

export type ReturnTypeFromFunctionSignature<T extends FunctionSignature> = "return" extends keyof T
  ? T extends { return: infer R extends ReturnType }
    ? R
    : any
  : "void";

export type ArgumentTypesFromFunctionSignature<T extends FunctionSignature> = "arguments" extends keyof T
  ? T extends { arguments: infer P extends readonly ArgumentType[] }
    ? P
    : any[]
  : [];

export interface DynamicLibraryResult<T extends FunctionDefinitions> extends Disposable {
  lib: DynamicLibrary;
  functions: WrappedFunctionsFromDefinitions<T>;
}

export type ReturnType = { [K in keyof DataTypeMap]: K }[keyof DataTypeMap];
export type ArgumentType = Exclude<ReturnType, "void">;

export interface DataTypeMap {
  void: "void";
  char: "number";
  bool: "number";
  i8: "number";
  int8: "number";
  u8: "number";
  uint8: "number";
  i16: "number";
  int16: "number";
  u16: "number";
  uint16: "number";
  i32: "number";
  int32: "number";
  u32: "number";
  uint32: "number";
  i64: "bigint";
  int64: "bigint";
  u64: "bigint";
  uint64: "bigint";
  float: "number";
  f32: "number";
  double: "number";
  f64: "number";
  pointer: "pointer";
  ptr: "pointer";
  function: "pointer";
  buffer: "pointer";
  arraybuffer: "pointer";
  string: "pointer";
  str: "pointer";
}

export interface ArgumentTypeMap {
  number: number;
  bigint: bigint;
  pointer: bigint | string | ArrayBuffer | NodeJS.ArrayBufferView | null;
}

export interface ReturnTypeMap {
  void: void;
  number: number;
  bigint: bigint;
  pointer: bigint;
}

export interface ParsedSignature {
  returnType: FfiKind
  argumentTypes: FfiKind[]
}

export const types = Object.freeze({
  __proto__: null,
  VOID: "void",
  POINTER: "pointer",
  BUFFER: "buffer",
  ARRAY_BUFFER: "arraybuffer",
  FUNCTION: "function",
  BOOL: "bool",
  CHAR: "char",
  STRING: "string",
  FLOAT: "float",
  DOUBLE: "double",
  INT_8: "int8",
  UINT_8: "uint8",
  INT_16: "int16",
  UINT_16: "uint16",
  INT_32: "int32",
  UINT_32: "uint32",
  INT_64: "int64",
  UINT_64: "uint64",
  FLOAT_32: "float32",
  FLOAT_64: "float64",
});

const CHAR_IS_SIGNED = native.charIsSigned()

export function normalizeTypeName(raw: string): FfiKind {
  switch (raw) {
    case 'void':
      return native.FfiKind.Void
    case 'char':
      return CHAR_IS_SIGNED ? native.FfiKind.Int8 : native.FfiKind.Uint8
    case 'int8':
    case 'i8':
      return native.FfiKind.Int8
    case 'uint8':
    case 'u8':
    case 'bool':
      return native.FfiKind.Uint8
    case 'int16':
    case 'i16':
      return native.FfiKind.Int16
    case 'uint16':
    case 'u16':
      return native.FfiKind.Uint16
    case 'int32':
    case 'i32':
      return native.FfiKind.Int32
    case 'uint32':
    case 'u32':
      return native.FfiKind.Uint32
    case 'int64':
    case 'i64':
      return native.FfiKind.Int64
    case 'uint64':
    case 'u64':
      return native.FfiKind.Uint64
    case 'float32':
    case 'f32':
    case 'float':
      return native.FfiKind.Float32
    case 'float64':
    case 'f64':
    case 'double':
      return native.FfiKind.Float64
    case 'pointer':
    case 'ptr':
    case 'string':
    case 'str':
    case 'buffer':
    case 'arraybuffer':
    case 'function':
      return native.FfiKind.Pointer
    default:
      throw invalidArgValue(`Unsupported FFI type: ${raw}`)
  }
}

export function throwIfContainsNullBytes(value: string, label: string): void {
  if (value.includes('\0')) {
    throw invalidArgValue(`${label} must not contain null bytes`)
  }
}

function normalizeReturnType(name: string, value: unknown): FfiKind {
  if (typeof value !== 'string') {
    throw invalidArgType(`Return value type of function ${name} must be a string`)
  }
  throwIfContainsNullBytes(value, `Return value type of function ${name}`)
  return normalizeTypeName(value)
}

export function isSignatureObject(value: unknown): value is object {
  if (Array.isArray(value)) return false
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}

export function parseSignature(name: string, signature: object): ParsedSignature {
  const hasReturn = 'return' in signature
  const hasArguments = 'arguments' in signature

  const returnType = hasReturn
    ? normalizeReturnType(name, Reflect.get(signature, 'return'))
    : native.FfiKind.Void

  const argumentTypes: FfiKind[] = []
  if (hasArguments) {
    const value = Reflect.get(signature, 'arguments')
    if (!Array.isArray(value)) {
      throw invalidArgType(`Arguments list of function ${name} must be an array`)
    }
    for (let index = 0; index < value.length; index += 1) {
      const type = value[index]
      if (typeof type !== 'string') {
        throw invalidArgType(`Argument ${index} of function ${name} must be a string`)
      }
      throwIfContainsNullBytes(type, `Argument ${index} of function ${name}`)
      const normalized = normalizeTypeName(type)
      if (normalized === native.FfiKind.Void) {
        throw invalidArgValue(
          `Argument ${index} of function ${name} must not be 'void'; ` +
            'use an empty array for no-argument functions',
        )
      }
      argumentTypes.push(normalized)
    }
  }

  return { returnType, argumentTypes }
}

export function signaturesMatch(left: ParsedSignature, right: ParsedSignature): boolean {
  if (left.returnType !== right.returnType) return false
  if (left.argumentTypes.length !== right.argumentTypes.length) return false
  for (let index = 0; index < left.argumentTypes.length; index += 1) {
    if (left.argumentTypes[index] !== right.argumentTypes[index]) return false
  }
  return true
}
