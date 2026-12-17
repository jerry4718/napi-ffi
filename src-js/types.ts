import { endianness } from 'node:os'
import { types as utilTypes } from 'node:util'

import type { FfiKind } from '../native/index'

import { invalidArgType, invalidArgValue } from './errors'
import { native } from './native'
import type { FfiKindValue } from './native'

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

export interface Types {
  readonly VOID: 'void'
  readonly POINTER: 'pointer'
  readonly BUFFER: 'buffer'
  readonly ARRAY_BUFFER: 'arraybuffer'
  readonly FUNCTION: 'function'
  readonly BOOL: 'bool'
  readonly CHAR: 'char'
  readonly STRING: 'string'
  readonly FLOAT: 'float'
  readonly DOUBLE: 'double'
  readonly INT_8: 'int8'
  readonly UINT_8: 'uint8'
  readonly INT_16: 'int16'
  readonly UINT_16: 'uint16'
  readonly INT_32: 'int32'
  readonly UINT_32: 'uint32'
  readonly INT_64: 'int64'
  readonly UINT_64: 'uint64'
  readonly FLOAT_32: 'float32'
  readonly FLOAT_64: 'float64'
}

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
  returnType: FfiKindValue
  argumentTypes: FfiKindValue[]
}

type SmallIntType = Exclude<
  FfiKindValue,
  'void' | 'pointer' | 'int64' | 'uint64' | 'float32' | 'float64'
>
type NumericType = Exclude<FfiKindValue, 'void' | 'pointer'>

interface IntegerRange {
  min: number
  max: number
}

type KindValues = {
  Void: Types['VOID']
  Pointer: Types['POINTER']
  Int8: Types['INT_8']
  Uint8: Types['UINT_8']
  Int16: Types['INT_16']
  Uint16: Types['UINT_16']
  Int32: Types['INT_32']
  Uint32: Types['UINT_32']
  Int64: Types['INT_64']
  Uint64: Types['UINT_64']
  Float32: Types['FLOAT_32']
  Float64: Types['FLOAT_64']
}

// The generated declaration is a const enum while the runtime export is an enumerable object;
// read the member values from the runtime object.
const Kind: KindValues = {
  Void: `${native.FfiKind.Void}`,
  Pointer: `${native.FfiKind.Pointer}`,
  Int8: `${native.FfiKind.Int8}`,
  Uint8: `${native.FfiKind.Uint8}`,
  Int16: `${native.FfiKind.Int16}`,
  Uint16: `${native.FfiKind.Uint16}`,
  Int32: `${native.FfiKind.Int32}`,
  Uint32: `${native.FfiKind.Uint32}`,
  Int64: `${native.FfiKind.Int64}`,
  Uint64: `${native.FfiKind.Uint64}`,
  Float32: `${native.FfiKind.Float32}`,
  Float64: `${native.FfiKind.Float64}`,
}

const typesValue = {
  VOID: Kind.Void,
  POINTER: Kind.Pointer,
  BUFFER: 'buffer',
  ARRAY_BUFFER: 'arraybuffer',
  FUNCTION: 'function',
  BOOL: 'bool',
  CHAR: 'char',
  STRING: 'string',
  FLOAT: 'float',
  DOUBLE: 'double',
  INT_8: Kind.Int8,
  UINT_8: Kind.Uint8,
  INT_16: Kind.Int16,
  UINT_16: Kind.Uint16,
  INT_32: Kind.Int32,
  UINT_32: Kind.Uint32,
  INT_64: Kind.Int64,
  UINT_64: Kind.Uint64,
  FLOAT_32: Kind.Float32,
  FLOAT_64: Kind.Float64,
}

export const types: Readonly<Types> = Object.freeze(
  Object.assign(Object.create(null), typesValue),
)

const LITTLE_ENDIAN = endianness() === 'LE'
const MAX_SAFE = Number.MAX_SAFE_INTEGER
const UINTPTR_MAX = native.pointerMax()
const POINTER_SIZE = UINTPTR_MAX <= 0xffffffffn ? 4 : 8
const CHAR_IS_SIGNED = native.charIsSigned()

const INTEGER_RANGES: Record<SmallIntType, IntegerRange> = {
  int8: { min: -128, max: 127 },
  uint8: { min: 0, max: 255 },
  int16: { min: -32768, max: 32767 },
  uint16: { min: 0, max: 65535 },
  int32: { min: -2147483648, max: 2147483647 },
  uint32: { min: 0, max: 4294967295 },
}

export function normalizeTypeName(raw: string): FfiKindValue {
  switch (raw) {
    case 'void':
      return Kind.Void
    case 'char':
      return CHAR_IS_SIGNED ? Kind.Int8 : Kind.Uint8
    case 'int8':
    case 'i8':
      return Kind.Int8
    case 'uint8':
    case 'u8':
    case 'bool':
      return Kind.Uint8
    case 'int16':
    case 'i16':
      return Kind.Int16
    case 'uint16':
    case 'u16':
      return Kind.Uint16
    case 'int32':
    case 'i32':
      return Kind.Int32
    case 'uint32':
    case 'u32':
      return Kind.Uint32
    case 'int64':
    case 'i64':
      return Kind.Int64
    case 'uint64':
    case 'u64':
      return Kind.Uint64
    case 'float32':
    case 'f32':
    case 'float':
      return Kind.Float32
    case 'float64':
    case 'f64':
    case 'double':
      return Kind.Float64
    case 'pointer':
    case 'ptr':
    case 'string':
    case 'str':
    case 'buffer':
    case 'arraybuffer':
    case 'function':
      return Kind.Pointer
    default:
      throw invalidArgValue(`Unsupported FFI type: ${raw}`)
  }
}

export function toNativeKind(kind: FfiKindValue): FfiKind {
  switch (kind) {
    case 'void':
      return native.FfiKind.Void
    case 'int8':
      return native.FfiKind.Int8
    case 'uint8':
      return native.FfiKind.Uint8
    case 'int16':
      return native.FfiKind.Int16
    case 'uint16':
      return native.FfiKind.Uint16
    case 'int32':
      return native.FfiKind.Int32
    case 'uint32':
      return native.FfiKind.Uint32
    case 'int64':
      return native.FfiKind.Int64
    case 'uint64':
      return native.FfiKind.Uint64
    case 'float32':
      return native.FfiKind.Float32
    case 'float64':
      return native.FfiKind.Float64
    case 'pointer':
      return native.FfiKind.Pointer
  }
}

export function throwIfContainsNullBytes(value: string, label: string): void {
  if (value.includes('\0')) {
    throw invalidArgValue(`${label} must not contain null bytes`)
  }
}

function normalizeReturnType(name: string, value: unknown): FfiKindValue {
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
    : Kind.Void

  const argumentTypes: FfiKindValue[] = []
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
      if (normalized === Kind.Void) {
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

function slotView(slot: Buffer): DataView {
  return new DataView(slot.buffer, slot.byteOffset, slot.byteLength)
}

function isIntegerNumberInRange(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    Math.floor(value) === value &&
    value >= min &&
    value <= max
  )
}

function requireIntegerNumberInRange(
  value: unknown,
  min: number,
  max: number,
  message: string,
): number {
  if (!isIntegerNumberInRange(value, min, max)) {
    throw invalidArgValue(message)
  }
  return value
}

function writeNumericSlot(type: NumericType, value: number | bigint): Buffer {
  const slot = Buffer.alloc(8)
  const view = slotView(slot)
  if (type === 'int64' || type === 'uint64') {
    if (typeof value !== 'bigint') {
      throw invalidArgValue('Value must be a bigint')
    }
    if (type === 'int64') {
      view.setBigInt64(0, value, LITTLE_ENDIAN)
    } else {
      view.setBigUint64(0, value, LITTLE_ENDIAN)
    }
    return slot
  }
  if (typeof value !== 'number') {
    throw invalidArgValue('Value must be a number')
  }
  switch (type) {
    case 'int8':
      view.setInt8(0, value)
      break
    case 'uint8':
      view.setUint8(0, value)
      break
    case 'int16':
      view.setInt16(0, value, LITTLE_ENDIAN)
      break
    case 'uint16':
      view.setUint16(0, value, LITTLE_ENDIAN)
      break
    case 'int32':
      view.setInt32(0, value, LITTLE_ENDIAN)
      break
    case 'uint32':
      view.setUint32(0, value, LITTLE_ENDIAN)
      break
    case 'float32':
      view.setFloat32(0, value, LITTLE_ENDIAN)
      break
    case 'float64':
      view.setFloat64(0, value, LITTLE_ENDIAN)
      break
  }
  return slot
}

function writePointerSlot(address: bigint): Buffer {
  const slot = Buffer.alloc(8)
  const view = slotView(slot)
  if (POINTER_SIZE === 4) {
    view.setUint32(0, Number(address), LITTLE_ENDIAN)
  } else {
    view.setBigUint64(0, address, LITTLE_ENDIAN)
  }
  return slot
}

function decodePointerSlot(slot: Buffer): bigint {
  const view = slotView(slot)
  if (POINTER_SIZE === 4) {
    return BigInt(view.getUint32(0, LITTLE_ENDIAN))
  }
  return view.getBigUint64(0, LITTLE_ENDIAN)
}

function isDetachedArrayBuffer(buffer: ArrayBufferLike): boolean {
  return 'detached' in buffer && buffer.detached === true
}

function encodePointerArgument(value: unknown, index: number, keepAlive: Buffer[]): Buffer {
  if (value === null || value === undefined) {
    return writePointerSlot(0n)
  }
  if (typeof value === 'string') {
    if (value.includes('\0')) {
      throw invalidArgValue(`Argument ${index} must not contain null bytes`)
    }
    const bytes = Buffer.from(value, 'utf8')
    const terminated = Buffer.allocUnsafe(bytes.length + 1)
    bytes.copy(terminated)
    terminated[bytes.length] = 0
    keepAlive.push(terminated)
    return writePointerSlot(native.rawAddressOfBuffer(terminated))
  }
  if (utilTypes.isArrayBufferView(value)) {
    const view = value
    const buffer = view.buffer
    if (isDetachedArrayBuffer(buffer)) {
      throw invalidArgValue(
        `Argument ${index} is an ArrayBufferView backed by a detached ArrayBuffer`,
      )
    }
    const bytes = Buffer.from(buffer, view.byteOffset, view.byteLength)
    keepAlive.push(bytes)
    return writePointerSlot(native.rawAddressOfBuffer(bytes))
  }
  if (utilTypes.isArrayBuffer(value)) {
    if (isDetachedArrayBuffer(value)) {
      throw invalidArgValue(`Argument ${index} is a detached ArrayBuffer`)
    }
    const bytes = Buffer.from(value)
    keepAlive.push(bytes)
    return writePointerSlot(native.rawAddressOfBuffer(bytes))
  }
  if (typeof value === 'bigint') {
    if (value < 0n || value > UINTPTR_MAX) {
      throw invalidArgValue(`Argument ${index} must be a non-negative pointer bigint`)
    }
    return writePointerSlot(value)
  }
  throw invalidArgValue(
    `Argument ${index} must be a buffer, an ArrayBuffer, a string, or a bigint`,
  )
}

export function encodeArgument(
  type: FfiKindValue,
  value: unknown,
  index: number,
  keepAlive: Buffer[],
): Buffer {
  switch (type) {
    case 'int8':
    case 'int16':
    case 'int32': {
      const range = INTEGER_RANGES[type]
      const number = requireIntegerNumberInRange(
        value,
        range.min,
        range.max,
        `Argument ${index} must be an ${type}`,
      )
      return writeNumericSlot(type, number)
    }
    case 'uint8':
    case 'uint16':
    case 'uint32': {
      const range = INTEGER_RANGES[type]
      const number = requireIntegerNumberInRange(
        value,
        range.min,
        range.max,
        `Argument ${index} must be a ${type}`,
      )
      return writeNumericSlot(type, number)
    }
    case 'int64': {
      if (typeof value === 'bigint') {
        if (BigInt.asIntN(64, value) !== value) {
          throw invalidArgValue(`Argument ${index} must be an int64`)
        }
        return writeNumericSlot(type, value)
      }
      if (isIntegerNumberInRange(value, Number.MIN_SAFE_INTEGER, MAX_SAFE)) {
        return writeNumericSlot(type, BigInt(value))
      }
      throw invalidArgValue(`Argument ${index} must be an int64`)
    }
    case 'uint64': {
      if (typeof value === 'bigint') {
        if (BigInt.asUintN(64, value) !== value) {
          throw invalidArgValue(`Argument ${index} must be a uint64`)
        }
        return writeNumericSlot(type, value)
      }
      if (isIntegerNumberInRange(value, 0, MAX_SAFE)) {
        return writeNumericSlot(type, BigInt(value))
      }
      throw invalidArgValue(`Argument ${index} must be a uint64`)
    }
    case 'float32': {
      if (typeof value !== 'number') {
        throw invalidArgValue(`Argument ${index} must be a float`)
      }
      return writeNumericSlot(type, value)
    }
    case 'float64': {
      if (typeof value !== 'number') {
        throw invalidArgValue(`Argument ${index} must be a double`)
      }
      return writeNumericSlot(type, value)
    }
    case 'pointer':
      return encodePointerArgument(value, index, keepAlive)
    case 'void':
      throw invalidArgValue(`Argument ${index} must not be 'void'`)
  }
  throw invalidArgValue(`Unsupported FFI type: ${String(type)}`)
}

export function encodeCallArguments(
  argumentTypes: FfiKindValue[],
  values: unknown[],
): { slots: Buffer[]; keepAlive: Buffer[] } {
  const keepAlive: Buffer[] = []
  const slots: Buffer[] = []
  for (let index = 0; index < argumentTypes.length; index += 1) {
    slots.push(encodeArgument(argumentTypes[index], values[index], index, keepAlive))
  }
  return { slots, keepAlive }
}

export function decodeReturnValue(type: FfiKindValue, slot: Buffer): unknown {
  if (type === 'void') return undefined
  const view = slotView(slot)
  switch (type) {
    case 'int8':
      return Number(BigInt.asIntN(8, view.getBigInt64(0, LITTLE_ENDIAN)))
    case 'uint8':
      return Number(BigInt.asUintN(8, view.getBigUint64(0, LITTLE_ENDIAN)))
    case 'int16':
      return Number(BigInt.asIntN(16, view.getBigInt64(0, LITTLE_ENDIAN)))
    case 'uint16':
      return Number(BigInt.asUintN(16, view.getBigUint64(0, LITTLE_ENDIAN)))
    case 'int32':
      return Number(BigInt.asIntN(32, view.getBigInt64(0, LITTLE_ENDIAN)))
    case 'uint32':
      return Number(BigInt.asUintN(32, view.getBigUint64(0, LITTLE_ENDIAN)))
    case 'int64':
      return view.getBigInt64(0, LITTLE_ENDIAN)
    case 'uint64':
      return view.getBigUint64(0, LITTLE_ENDIAN)
    case 'float32':
      return view.getFloat32(0, LITTLE_ENDIAN)
    case 'float64':
      return view.getFloat64(0, LITTLE_ENDIAN)
    case 'pointer':
      return decodePointerSlot(slot)
  }
  return undefined
}

export function decodeCallbackArgument(type: FfiKindValue, slot: Buffer): unknown {
  if (type === 'void') return undefined
  const view = slotView(slot)
  switch (type) {
    case 'int8':
      return view.getInt8(0)
    case 'uint8':
      return view.getUint8(0)
    case 'int16':
      return view.getInt16(0, LITTLE_ENDIAN)
    case 'uint16':
      return view.getUint16(0, LITTLE_ENDIAN)
    case 'int32':
      return view.getInt32(0, LITTLE_ENDIAN)
    case 'uint32':
      return view.getUint32(0, LITTLE_ENDIAN)
    case 'int64':
      return view.getBigInt64(0, LITTLE_ENDIAN)
    case 'uint64':
      return view.getBigUint64(0, LITTLE_ENDIAN)
    case 'float32':
      return view.getFloat32(0, LITTLE_ENDIAN)
    case 'float64':
      return view.getFloat64(0, LITTLE_ENDIAN)
    case 'pointer':
      return decodePointerSlot(slot)
  }
  return undefined
}

export function encodeCallbackReturn(type: FfiKindValue, value: unknown): Nullable<Buffer> {
  switch (type) {
    case 'void':
      return Buffer.alloc(8)
    case 'int8':
    case 'int16':
    case 'int32': {
      const range = INTEGER_RANGES[type]
      if (!isIntegerNumberInRange(value, range.min, range.max)) return null
      return writeNumericSlot(type, value)
    }
    case 'uint8':
    case 'uint16':
    case 'uint32': {
      const range = INTEGER_RANGES[type]
      if (!isIntegerNumberInRange(value, range.min, range.max)) return null
      return writeNumericSlot(type, value)
    }
    case 'int64': {
      if (typeof value !== 'bigint' || BigInt.asIntN(64, value) !== value) return null
      return writeNumericSlot(type, value)
    }
    case 'uint64': {
      if (typeof value !== 'bigint' || BigInt.asUintN(64, value) !== value) return null
      return writeNumericSlot(type, value)
    }
    case 'float32':
    case 'float64': {
      if (typeof value !== 'number') return null
      return writeNumericSlot(type, value)
    }
    case 'pointer': {
      if (value === null || value === undefined) return writePointerSlot(0n)
      if (typeof value !== 'bigint' || value < 0n || value > UINTPTR_MAX) return null
      return writePointerSlot(value)
    }
  }
  return null
}
