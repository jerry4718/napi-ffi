import { constants as bufferConstants } from 'node:buffer'
import { types as utilTypes } from 'node:util'

import {
  ffiError,
  invalidArgType,
  invalidArgValue,
  invalidPointer,
  outOfRange,
  receivedInvalidArgType,
  receivedOutOfRange,
} from './errors'
import { DynamicLibrary } from './library'
import type { DlOpenResult } from './library'
import { native } from './native'
import type { Definitions } from './types'

export { DynamicLibrary }
export { types } from './types'
export type {
  Definitions,
  FFIArgValue,
  FFICallbackReturnValue,
  FFIReturnValue,
  FFISignature,
  FFIType,
  ForeignFunction,
  MapFFIArgs,
  ResolvedFunctions,
  ResolvedSymbols,
  SignatureArguments,
  SignatureReturn,
  Types,
} from './types'
export type { DlOpenResult } from './library'

export type BufferEncoding =
  | 'ascii'
  | 'utf8'
  | 'utf-8'
  | 'utf16le'
  | 'utf-16le'
  | 'ucs2'
  | 'ucs-2'
  | 'base64'
  | 'base64url'
  | 'latin1'
  | 'binary'
  | 'hex'

const MAX_SAFE = Number.MAX_SAFE_INTEGER
const MAX_UINT64 = 0xffffffffffffffffn
const UINTPTR_MAX = native.pointerMax()
const POINTER_SIZE = UINTPTR_MAX <= 0xffffffffn ? 4 : 8
const SIZE_LIMIT = POINTER_SIZE === 8 ? MAX_SAFE : 0xffffffff

export const suffix: string =
  process.platform === 'win32' ? 'dll' : process.platform === 'darwin' ? 'dylib' : 'so'

function isDetachedArrayBuffer(buffer: ArrayBufferLike): boolean {
  return "detached" in buffer && buffer.detached;
}

function validatePointer(value: unknown, label: string): bigint {
  if (typeof value !== 'bigint') {
    throw invalidArgType(`The ${label} must be a bigint`)
  }
  if (value < 0n || value > MAX_UINT64) {
    throw invalidArgValue(`The ${label} must be a non-negative bigint`)
  }
  if (value > UINTPTR_MAX) {
    throw invalidArgValue(`The ${label} exceeds the platform pointer range`)
  }
  return value
}

function validateSize(value: unknown, label: string): number {
  if (typeof value !== 'number') {
    throw invalidArgType(`The ${label} must be a number`)
  }
  if (!Number.isFinite(value) || value < 0 || Math.floor(value) !== value) {
    throw invalidArgValue(`The ${label} must be a non-negative integer`)
  }
  if (value > MAX_SAFE || value > SIZE_LIMIT) {
    throw outOfRange(`The ${label} is too large`)
  }
  return value
}

function validateInteger(value: unknown, name: string, min: number): number {
  if (typeof value !== 'number') {
    throw receivedInvalidArgType(name, 'of type number', value)
  }
  if (!Number.isInteger(value)) {
    throw receivedOutOfRange(name, 'an integer', value)
  }
  if (value < min || value > MAX_SAFE) {
    throw receivedOutOfRange(name, `>= ${min} and <= ${MAX_SAFE}`, value)
  }
  return value
}

function getReadAddress(pointer: unknown, offset: unknown): bigint {
  const address = validatePointer(pointer, 'pointer')
  if (address === 0n) {
    throw invalidPointer('Cannot dereference a null pointer')
  }
  let offsetValue = 0
  if (offset !== undefined) {
    offsetValue = validateSize(offset, 'offset')
  }
  const offsetBig = BigInt(offsetValue)
  if (offsetBig > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and offset exceed the platform address range')
  }
  return address + offsetBig
}

function resolveReadAddress(pointer: unknown, offset: unknown, size: number): bigint {
  const address = getReadAddress(pointer, offset)
  if (BigInt(size - 1) > UINTPTR_MAX - address) {
    throw invalidArgValue('The accessed range exceeds the platform address range')
  }
  return address
}

function getWriteTarget(pointer: unknown, offset: unknown, value: unknown, size: number): bigint {
  const address = validatePointer(pointer, 'pointer')
  if (address === 0n) {
    throw invalidPointer('Cannot dereference a null pointer')
  }
  if (offset === undefined) {
    throw invalidArgValue('Expected an offset argument')
  }
  const offsetValue = validateSize(offset, 'offset')
  const offsetBig = BigInt(offsetValue)
  if (offsetBig > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and offset exceed the platform address range')
  }
  if (value === undefined) {
    throw invalidArgValue('Expected a value argument')
  }
  const start = address + offsetBig
  if (BigInt(size - 1) > UINTPTR_MAX - start) {
    throw invalidArgValue('The accessed range exceeds the platform address range')
  }
  return start
}

function requireIntegerNumber(value: unknown, min: number, max: number, label: string): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    Math.floor(value) !== value ||
    value < min ||
    value > max
  ) {
    throw invalidArgValue(`Value must be ${label}`)
  }
  return value
}

function requireInt64Value(value: unknown): bigint {
  if (typeof value === 'bigint') {
    if (BigInt.asIntN(64, value) !== value) {
      throw invalidArgValue('Value must be an int64')
    }
    return value
  }
  if (typeof value === 'number') {
    if (
      !Number.isFinite(value) ||
      Math.floor(value) !== value ||
      value < Number.MIN_SAFE_INTEGER ||
      value > MAX_SAFE
    ) {
      throw invalidArgValue('Value must be an int64')
    }
    return BigInt(value)
  }
  throw invalidArgValue('Value must be a bigint or a number')
}

function requireUint64Value(value: unknown): bigint {
  if (typeof value === 'bigint') {
    if (BigInt.asUintN(64, value) !== value) {
      throw invalidArgValue('Value must be a uint64')
    }
    return value
  }
  if (typeof value === 'number') {
    if (
      !Number.isFinite(value) ||
      Math.floor(value) !== value ||
      value < 0 ||
      value > MAX_SAFE
    ) {
      throw invalidArgValue('Value must be a uint64')
    }
    return BigInt(value)
  }
  throw invalidArgValue('Value must be a bigint or a number')
}

function requireFloatValue(value: unknown, label: 'float' | 'double'): number {
  if (typeof value !== 'number') {
    throw invalidArgValue(`Value must be a ${label}`)
  }
  return value
}

export function getInt8(pointer: bigint, offset?: number | null): number {
  return native.readInt8(resolveReadAddress(pointer, offset, 1))
}

export function getUint8(pointer: bigint, offset?: number | null): number {
  return native.readUint8(resolveReadAddress(pointer, offset, 1))
}

export function getInt16(pointer: bigint, offset?: number | null): number {
  return native.readInt16(resolveReadAddress(pointer, offset, 2))
}

export function getUint16(pointer: bigint, offset?: number | null): number {
  return native.readUint16(resolveReadAddress(pointer, offset, 2))
}

export function getInt32(pointer: bigint, offset?: number | null): number {
  return native.readInt32(resolveReadAddress(pointer, offset, 4))
}

export function getUint32(pointer: bigint, offset?: number | null): number {
  return native.readUint32(resolveReadAddress(pointer, offset, 4))
}

export function getInt64(pointer: bigint, offset?: number | null): bigint {
  return native.readInt64(resolveReadAddress(pointer, offset, 8))
}

export function getUint64(pointer: bigint, offset?: number | null): bigint {
  return native.readUint64(resolveReadAddress(pointer, offset, 8))
}

export function getFloat32(pointer: bigint, offset?: number | null): number {
  return native.readFloat32(resolveReadAddress(pointer, offset, 4))
}

export function getFloat64(pointer: bigint, offset?: number | null): number {
  return native.readFloat64(resolveReadAddress(pointer, offset, 8))
}

export function setInt8(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 1)
  const validated = requireIntegerNumber(value, -128, 127, 'an int8')
  native.writeInt8(address, validated)
}

export function setUint8(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 1)
  const validated = requireIntegerNumber(value, 0, 255, 'a uint8')
  native.writeUint8(address, validated)
}

export function setInt16(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 2)
  const validated = requireIntegerNumber(value, -32768, 32767, 'an int16')
  native.writeInt16(address, validated)
}

export function setUint16(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 2)
  const validated = requireIntegerNumber(value, 0, 65535, 'a uint16')
  native.writeUint16(address, validated)
}

export function setInt32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 4)
  const validated = requireIntegerNumber(value, -2147483648, 2147483647, 'an int32')
  native.writeInt32(address, validated)
}

export function setUint32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 4)
  const validated = requireIntegerNumber(value, 0, 4294967295, 'a uint32')
  native.writeUint32(address, validated)
}

export function setInt64(pointer: bigint, offset: number, value: bigint | number): void {
  const address = getWriteTarget(pointer, offset, value, 8)
  const validated = requireInt64Value(value)
  native.writeInt64(address, validated)
}

export function setUint64(pointer: bigint, offset: number, value: bigint | number): void {
  const address = getWriteTarget(pointer, offset, value, 8)
  const validated = requireUint64Value(value)
  native.writeUint64(address, validated)
}

export function setFloat32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 4)
  const validated = requireFloatValue(value, 'float')
  native.writeFloat32(address, validated)
}

export function setFloat64(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, offset, value, 8)
  const validated = requireFloatValue(value, 'double')
  native.writeFloat64(address, validated)
}

export function toString(pointer: bigint): string | null {
  const address = validatePointer(pointer, 'first argument')
  if (address === 0n) return null
  return native.readCString(address)
}

export function toBuffer(pointer: bigint, length: number, copy?: boolean | null): Buffer {
  const address = validatePointer(pointer, 'first argument')
  const byteLength = validateSize(length, 'length')
  if (address === 0n && byteLength > 0) {
    throw invalidPointer('Cannot create a buffer from a null pointer')
  }
  if (byteLength > 0 && BigInt(byteLength - 1) > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and length exceed the platform address range')
  }
  if (byteLength > bufferConstants.MAX_LENGTH) {
    throw ffiError('ERR_BUFFER_TOO_LARGE', 'Buffer is too large')
  }
  if (byteLength > 0xffffffff) {
    throw ffiError('ERR_BUFFER_TOO_LARGE', 'Buffer is too large')
  }
  if (copy !== undefined && typeof copy !== 'boolean') {
    throw invalidArgType('The copy argument must be a boolean')
  }
  return native.bufferFromPointer(address, byteLength, copy !== false)
}

export function toArrayBuffer(pointer: bigint, length: number, copy?: boolean | null): ArrayBuffer {
  const address = validatePointer(pointer, 'first argument')
  const byteLength = validateSize(length, 'length')
  if (address === 0n && byteLength > 0) {
    throw invalidPointer('Cannot create an ArrayBuffer from a null pointer')
  }
  if (byteLength > 0 && BigInt(byteLength - 1) > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and length exceed the platform address range')
  }
  if (byteLength > bufferConstants.MAX_LENGTH) {
    throw ffiError('ERR_BUFFER_TOO_LARGE', 'Buffer is too large')
  }
  if (byteLength > 0xffffffff) {
    throw ffiError('ERR_BUFFER_TOO_LARGE', 'Buffer is too large')
  }
  if (copy !== undefined && typeof copy !== 'boolean') {
    throw invalidArgType('The copy argument must be a boolean')
  }
  return native.arrayBufferFromPointer(address, byteLength, copy !== false)
}

function exportBytes(
  source: Buffer | ArrayBuffer | ArrayBufferView,
  pointer: unknown,
  length: unknown,
): void {
  let view: Buffer
  if (utilTypes.isArrayBuffer(source)) {
    if (isDetachedArrayBuffer(source)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    view = Buffer.from(source)
  } else if (utilTypes.isSharedArrayBuffer(source)) {
    view = Buffer.from(source as unknown as ArrayBuffer)
  } else if (utilTypes.isArrayBufferView(source)) {
    const record = source as { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }
    if (utilTypes.isArrayBuffer(record.buffer) && isDetachedArrayBuffer(record.buffer)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    view = Buffer.from(record.buffer as ArrayBuffer, record.byteOffset, record.byteLength)
  } else {
    throw invalidArgType(
      'The first argument must be a Buffer, ArrayBuffer, SharedArrayBuffer, or ArrayBufferView',
    )
  }
  const address = validatePointer(pointer, 'pointer')
  const byteLength = validateSize(length, 'length')
  if (byteLength < view.length) {
    throw outOfRange('The length must be >= source byte length')
  }
  if (address === 0n && view.length > 0) {
    throw invalidPointer('Cannot create a buffer from a null pointer')
  }
  if (byteLength > 0 && BigInt(byteLength - 1) > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and length exceed the platform address range')
  }
  if (view.length > 0) {
    native.writeBytes(address, view)
  }
}

export function exportString(
  string: string,
  pointer: bigint,
  length: number,
  encoding: BufferEncoding = 'utf8',
): void {
  if (typeof string !== 'string') {
    throw receivedInvalidArgType('string', 'of type string', string)
  }
  if (typeof encoding !== 'string') {
    throw receivedInvalidArgType('encoding', 'of type string', encoding)
  }
  const byteLength = validateInteger(length, 'len', 0)
  let terminatorSize = 1
  switch (encoding.toLowerCase()) {
    case 'ucs2':
    case 'ucs-2':
    case 'utf16le':
    case 'utf-16le':
      terminatorSize = 2
      break
    default:
      terminatorSize = 1
      break
  }
  const sourceBuffer = Buffer.from(string, encoding)
  const requiredLength = sourceBuffer.length + terminatorSize
  if (byteLength < requiredLength) {
    throw outOfRange(
      `The value of "len" is out of range. It must be >= ${requiredLength}. Received ${byteLength}`,
    )
  }
  const terminated = Buffer.allocUnsafe(requiredLength)
  sourceBuffer.copy(terminated)
  terminated.fill(0, sourceBuffer.length)
  exportBytes(terminated, pointer, byteLength)
}

export function exportBuffer(buffer: Buffer, pointer: bigint, length: number): void {
  if (!Buffer.isBuffer(buffer)) {
    throw receivedInvalidArgType('buffer', 'an instance of Buffer', buffer)
  }
  const byteLength = validateInteger(length, 'len', 0)
  if (byteLength < buffer.length) {
    throw receivedOutOfRange('len', `>= ${buffer.length}`, byteLength)
  }
  exportBytes(buffer, pointer, byteLength)
}

export function exportArrayBuffer(arrayBuffer: ArrayBuffer, pointer: bigint, length: number): void {
  if (!utilTypes.isArrayBuffer(arrayBuffer)) {
    throw receivedInvalidArgType('arrayBuffer', 'an instance of ArrayBuffer', arrayBuffer)
  }
  const byteLength = validateInteger(length, 'len', 0)
  if (byteLength < arrayBuffer.byteLength) {
    throw receivedOutOfRange('len', `>= ${arrayBuffer.byteLength}`, byteLength)
  }
  exportBytes(arrayBuffer, pointer, byteLength)
}

export function exportArrayBufferView(
  arrayBufferView: ArrayBufferView,
  pointer: bigint,
  length: number,
): void {
  if (!utilTypes.isArrayBufferView(arrayBufferView)) {
    throw receivedInvalidArgType('arrayBufferView', 'an instance of ArrayBufferView', arrayBufferView)
  }
  const byteLength = validateInteger(length, 'len', 0)
  const sourceBuffer = (arrayBufferView as { buffer: ArrayBufferLike }).buffer
  const detached =
    utilTypes.isArrayBuffer(sourceBuffer) && isDetachedArrayBuffer(sourceBuffer)
  if (!detached && !utilTypes.isSharedArrayBuffer(sourceBuffer)) {
    const viewLength = (arrayBufferView as { byteLength: number }).byteLength
    if (byteLength < viewLength) {
      throw receivedOutOfRange('len', `>= ${viewLength}`, byteLength)
    }
  }
  exportBytes(arrayBufferView, pointer, byteLength)
}

export function getRawPointer(source: Buffer | ArrayBuffer | ArrayBufferView): bigint {
  if (utilTypes.isArrayBuffer(source)) {
    if (isDetachedArrayBuffer(source)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    return native.rawAddressOfBuffer(Buffer.from(source))
  }
  if (utilTypes.isSharedArrayBuffer(source)) {
    return native.rawAddressOfBuffer(Buffer.from(source as unknown as ArrayBuffer))
  }
  if (utilTypes.isArrayBufferView(source)) {
    const record = source as { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }
    if (utilTypes.isArrayBuffer(record.buffer) && isDetachedArrayBuffer(record.buffer)) {
      throw invalidArgValue('ArrayBufferView is backed by a detached ArrayBuffer')
    }
    return native.rawAddressOfBuffer(
      Buffer.from(record.buffer as ArrayBuffer, record.byteOffset, record.byteLength),
    )
  }
  throw invalidArgType(
    'The first argument must be a Buffer, ArrayBuffer, SharedArrayBuffer, or ArrayBufferView',
  )
}

export function getCurrentEventLoop(): bigint {
  return native.eventLoopAddress()
}

function emptyFunctions(): Record<string, never> {
  return Object.freeze(Object.create(null) as Record<string, never>)
}

export function dlopen(path?: string | null): DlOpenResult
export function dlopen<T extends Definitions>(
  path: string | null | undefined,
  definitions: T,
): DlOpenResult<T>
export function dlopen(
  path?: string | null,
  definitions?: Definitions,
): DlOpenResult<Definitions> | DlOpenResult {
  const lib = new DynamicLibrary(path)
  try {
    const functions = definitions === undefined ? emptyFunctions() : lib.getFunctions(definitions)
    return {
      lib,
      functions,
      [Symbol.dispose](): void {
        lib.close()
      },
    } as unknown as DlOpenResult<Definitions> | DlOpenResult
  } catch (error) {
    lib.close()
    throw error
  }
}

export function dlclose(handle: DynamicLibrary): void {
  handle.close()
}

export function dlsym(handle: DynamicLibrary, symbol: string): bigint {
  return handle.getSymbol(symbol)
}
