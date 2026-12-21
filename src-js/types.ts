import { invalidArgType, invalidArgValue } from './errors'
import { native } from './native'
import type { FfiKind } from "../native";

export type Nullable<T> = T | null
export type Optional<T> = T | undefined

export type FFIType =
  | 'void'
  | ('i8' | 'int8')
  | ('u8' | 'uint8' | 'bool' | 'char')
  | ('i16' | 'int16')
  | ('u16' | 'uint16')
  | ('i32' | 'int32')
  | ('u32' | 'uint32')
  | ('i64' | 'int64')
  | ('u64' | 'uint64')
  | ('f32' | 'float' | 'float32')
  | ('f64' | 'double' | 'float64')
  | ('ptr' | 'pointer')
  | ('str' | 'string')
  | 'buffer'
  | 'arraybuffer'
  | 'function'

export interface FFISignature {
  return: FFIType
  arguments: readonly FFIType[]
}

export type Definitions = Record<string, FFISignature>

export type FFIArgValue<T extends FFIType> =
  T extends
    | 'i8'
    | 'int8'
    | 'u8'
    | 'uint8'
    | 'bool'
    | 'char'
    | 'i16'
    | 'int16'
    | 'u16'
    | 'uint16'
    | 'i32'
    | 'int32'
    | 'u32'
    | 'uint32'
    | 'f32'
    | 'float'
    | 'float32'
    | 'f64'
    | 'double'
    | 'float64'
    ? number
    : T extends 'i64' | 'int64' | 'u64' | 'uint64'
      ? bigint | number
      : T extends 'pointer' | 'ptr' | 'buffer' | 'arraybuffer' | 'function'
        ? Optional<Nullable<bigint | Buffer | ArrayBuffer | ArrayBufferView>>
        : T extends 'string' | 'str'
          ? Optional<Nullable<string | bigint | Buffer | ArrayBuffer | ArrayBufferView>>
          : never

export type FFIReturnValue<T extends Optional<FFIType>> =
  T extends undefined | 'void'
    ? void
    : T extends
          | 'i8'
          | 'int8'
          | 'u8'
          | 'uint8'
          | 'bool'
          | 'char'
          | 'i16'
          | 'int16'
          | 'u16'
          | 'uint16'
          | 'i32'
          | 'int32'
          | 'u32'
          | 'uint32'
          | 'f32'
          | 'float'
          | 'float32'
          | 'f64'
          | 'double'
          | 'float64'
      ? number
      : bigint

export type FFICallbackReturnValue<T extends Optional<FFIType>> =
  T extends undefined | 'void'
    ? void
    : T extends 'pointer' | 'ptr' | 'buffer' | 'arraybuffer' | 'function'
      ? Optional<Nullable<bigint>>
      : T extends 'string' | 'str'
        ? never
        : FFIReturnValue<T>

export type SignatureReturn<S> = S extends { return: infer T extends FFIType } ? T : undefined
export type SignatureArguments<S> =
  S extends { arguments: infer T extends readonly FFIType[] } ? T : readonly []

export type MapFFIArgs<T> =
  T extends readonly [infer H extends FFIType, ...infer R extends readonly FFIType[]]
    ? [FFIArgValue<H>, ...MapFFIArgs<R>]
    : []

export type ForeignFunction<S> = ((
  ...args: MapFFIArgs<SignatureArguments<S>>
) => FFIReturnValue<SignatureReturn<S>>) & { readonly pointer: bigint }

export type ResolvedFunctions<T extends Definitions> = {
  [K in keyof T]: ForeignFunction<T[K]>
}

export type ResolvedSymbols = Record<string, bigint>

export interface ParsedSignature {
  returnType: FfiKind
  argumentTypes: FfiKind[]
}

const typesAlias = {
  VOID: `${native.FfiKind.Void}`,
  POINTER: `${native.FfiKind.Pointer}`,
  BUFFER: "buffer",
  ARRAY_BUFFER: "arraybuffer",
  FUNCTION: "function",
  BOOL: "bool",
  CHAR: "char",
  STRING: "string",
  FLOAT: "float",
  DOUBLE: "double",
  INT_8: `${native.FfiKind.Int8}`,
  UINT_8: `${native.FfiKind.Uint8}`,
  INT_16: `${native.FfiKind.Int16}`,
  UINT_16: `${native.FfiKind.Uint16}`,
  INT_32: `${native.FfiKind.Int32}`,
  UINT_32: `${native.FfiKind.Uint32}`,
  INT_64: `${native.FfiKind.Int64}`,
  UINT_64: `${native.FfiKind.Uint64}`,
  FLOAT_32: `${native.FfiKind.Float32}`,
  FLOAT_64: `${native.FfiKind.Float64}`,
} as const;

export const types = Object.freeze(
  Object.assign(Object.create(null), typesAlias) as typeof typesAlias,
);

export type Types = typeof types;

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
