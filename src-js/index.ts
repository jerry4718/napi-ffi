import { constants as bufferConstants } from 'node:buffer'
import type { NonSharedBuffer } from 'node:buffer'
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
import { native } from './native'
import type {
  DynamicLibraryResult,
  FunctionDefinitions,
  Nullable,
} from './types'

export { DynamicLibrary }
export { types } from './types'
export type {
  ArgumentType,
  ArgumentTypeMap,
  ArgumentTypesFromFunctionSignature,
  CallbackFunction,
  CallbackFunctionFromSignature,
  DataTypeMap,
  DynamicLibraryResult,
  FunctionDefinitions,
  FunctionSignature,
  ReturnType,
  ReturnTypeFromFunctionSignature,
  ReturnTypeMap,
  WrappedFunction,
  WrappedFunctionFromSignature,
  WrappedFunctionsFromDefinitions,
} from './types'

const MAX_SAFE = Number.MAX_SAFE_INTEGER
const MAX_UINT64 = 0xffffffffffffffffn
const UINTPTR_MAX = native.pointerMax()
const POINTER_SIZE = UINTPTR_MAX <= 0xffffffffn ? 4 : 8
const SIZE_LIMIT = POINTER_SIZE === 8 ? MAX_SAFE : 0xffffffff

export const suffix: string = native.suffix()

function isDetachedArrayBuffer(buffer: ArrayBufferLike): boolean {
  return "detached" in buffer && buffer.detached;
}

function validatePointer(value: bigint, label: string): bigint {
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

function validateSize(value: number, label: string): number {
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

function validateInteger(value: number, name: string, min: number): number {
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

function getReadAddress(pointer: bigint, offset: number): bigint {
  const address = validatePointer(pointer, 'pointer')
  if (address === 0n) {
    throw invalidPointer('Cannot dereference a null pointer')
  }
  const offsetValue = validateSize(offset, 'offset')
  const offsetBig = BigInt(offsetValue)
  if (offsetBig > UINTPTR_MAX - address) {
    throw invalidArgValue('The pointer and offset exceed the platform address range')
  }
  return address + offsetBig
}

function resolveReadAddress(
  pointer: bigint,
  size: number,
  offset: number,
): bigint {
  const address = getReadAddress(pointer, offset)
  if (BigInt(size - 1) > UINTPTR_MAX - address) {
    throw invalidArgValue('The accessed range exceeds the platform address range')
  }
  return address
}

function getWriteTarget(
  pointer: bigint,
  size: number,
  offset: number,
  value: number | bigint,
): bigint {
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

function requireIntegerNumber(value: number, min: number, max: number, label: string): number {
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

function requireInt64Value(value: bigint | number): bigint {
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

function requireUint64Value(value: bigint | number): bigint {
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

function requireFloatValue(value: number, label: 'float' | 'double'): number {
  if (typeof value !== 'number') {
    throw invalidArgValue(`Value must be a ${label}`)
  }
  return value
}

export function getInt8(pointer: bigint, offset?: number): number {
  return native.readInt8(resolveReadAddress(pointer, 1, offset === undefined ? 0 : offset))
}

export function getUint8(pointer: bigint, offset?: number): number {
  return native.readUint8(resolveReadAddress(pointer, 1, offset === undefined ? 0 : offset))
}

export function getInt16(pointer: bigint, offset?: number): number {
  return native.readInt16(resolveReadAddress(pointer, 2, offset === undefined ? 0 : offset))
}

export function getUint16(pointer: bigint, offset?: number): number {
  return native.readUint16(resolveReadAddress(pointer, 2, offset === undefined ? 0 : offset))
}

export function getInt32(pointer: bigint, offset?: number): number {
  return native.readInt32(resolveReadAddress(pointer, 4, offset === undefined ? 0 : offset))
}

export function getUint32(pointer: bigint, offset?: number): number {
  return native.readUint32(resolveReadAddress(pointer, 4, offset === undefined ? 0 : offset))
}

export function getInt64(pointer: bigint, offset?: number): bigint {
  return native.readInt64(resolveReadAddress(pointer, 8, offset === undefined ? 0 : offset))
}

export function getUint64(pointer: bigint, offset?: number): bigint {
  return native.readUint64(resolveReadAddress(pointer, 8, offset === undefined ? 0 : offset))
}

export function getFloat32(pointer: bigint, offset?: number): number {
  return native.readFloat32(resolveReadAddress(pointer, 4, offset === undefined ? 0 : offset))
}

export function getFloat64(pointer: bigint, offset?: number): number {
  return native.readFloat64(resolveReadAddress(pointer, 8, offset === undefined ? 0 : offset))
}

export function setInt8(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 1, offset, value)
  const validated = requireIntegerNumber(value, -0x80, 0x7f, 'an int8')
  native.writeInt8(address, validated)
}

export function setUint8(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 1, offset, value)
  const validated = requireIntegerNumber(value, 0, 0xff, 'a uint8')
  native.writeUint8(address, validated)
}

export function setInt16(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 2, offset, value)
  const validated = requireIntegerNumber(value, -0x8000, 0x7fff, 'an int16')
  native.writeInt16(address, validated)
}

export function setUint16(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 2, offset, value)
  const validated = requireIntegerNumber(value, 0, 0xffff, 'a uint16')
  native.writeUint16(address, validated)
}

export function setInt32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 4, offset, value)
  const validated = requireIntegerNumber(value, -0x80000000, 0x7fffffff, 'an int32')
  native.writeInt32(address, validated)
}

export function setUint32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 4, offset, value)
  const validated = requireIntegerNumber(value, 0, 0xffffffff, 'a uint32')
  native.writeUint32(address, validated)
}

export function setInt64(pointer: bigint, offset: number, value: bigint | number): void {
  const address = getWriteTarget(pointer, 8, offset, value)
  const validated = requireInt64Value(value)
  native.writeInt64(address, validated)
}

export function setUint64(pointer: bigint, offset: number, value: bigint | number): void {
  const address = getWriteTarget(pointer, 8, offset, value)
  const validated = requireUint64Value(value)
  native.writeUint64(address, validated)
}

export function setFloat32(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 4, offset, value)
  const validated = requireFloatValue(value, 'float')
  native.writeFloat32(address, validated)
}

export function setFloat64(pointer: bigint, offset: number, value: number): void {
  const address = getWriteTarget(pointer, 8, offset, value)
  const validated = requireFloatValue(value, 'double')
  native.writeFloat64(address, validated)
}

export function toString(pointer: bigint): string | null {
  const address = validatePointer(pointer, 'first argument')
  if (address === 0n) return null
  return native.readCString(address)
}

export function toBuffer(pointer: bigint, length: number, copy?: boolean): NonSharedBuffer {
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
    throw ffiError('ERR_MEMORY_ALLOCATION_FAILED', 'Failed to allocate memory')
  }
  if (copy !== undefined && typeof copy !== 'boolean') {
    throw invalidArgType('The copy argument must be a boolean')
  }
  return native.bufferFromPointer(address, byteLength, copy !== false) as NonSharedBuffer
}

export function toArrayBuffer(
  pointer: bigint,
  length: number,
  copy?: boolean,
): ArrayBuffer {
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
    throw ffiError('ERR_MEMORY_ALLOCATION_FAILED', 'Failed to allocate memory')
  }
  if (copy !== undefined && typeof copy !== 'boolean') {
    throw invalidArgType('The copy argument must be a boolean')
  }
  return native.arrayBufferFromPointer(address, byteLength, copy !== false)
}

function resolveExportSource(source: Buffer | ArrayBuffer | ArrayBufferView): Buffer {
  if (utilTypes.isArrayBuffer(source)) {
    if (isDetachedArrayBuffer(source)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    return Buffer.from(source)
  }
  if (utilTypes.isSharedArrayBuffer(source)) {
    return Buffer.from(source)
  }
  if (utilTypes.isArrayBufferView(source)) {
    if (utilTypes.isArrayBuffer(source.buffer) && isDetachedArrayBuffer(source.buffer)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    return Buffer.from(source.buffer, source.byteOffset, source.byteLength)
  }
  throw invalidArgType(
    'The first argument must be a Buffer, ArrayBuffer, SharedArrayBuffer, or ArrayBufferView',
  )
}

function exportBytes(
  source: Buffer | ArrayBuffer | ArrayBufferView,
  pointer: bigint,
  length: number,
): void {
  const view = resolveExportSource(source)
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
  const terminatorSize = resolveTerminatorSize(encoding)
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

function resolveTerminatorSize(encoding: string): number {
  switch (encoding.toLowerCase()) {
    case 'ucs2':
    case 'ucs-2':
    case 'utf16le':
    case 'utf-16le':
      return 2
    default:
      return 1
  }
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
  arrayBufferView: NodeJS.ArrayBufferView,
  pointer: bigint,
  length: number,
): void {
  if (!utilTypes.isArrayBufferView(arrayBufferView)) {
    throw receivedInvalidArgType('arrayBufferView', 'an instance of ArrayBufferView', arrayBufferView)
  }
  const byteLength = validateInteger(length, 'len', 0)
  const sourceBuffer = arrayBufferView.buffer
  const detached =
    utilTypes.isArrayBuffer(sourceBuffer) && isDetachedArrayBuffer(sourceBuffer)
  if (!detached && !utilTypes.isSharedArrayBuffer(sourceBuffer)) {
    const viewLength = arrayBufferView.byteLength
    if (byteLength < viewLength) {
      throw receivedOutOfRange('len', `>= ${viewLength}`, byteLength)
    }
  }
  exportBytes(arrayBufferView, pointer, byteLength)
}

export function getRawPointer(source: ArrayBuffer | NodeJS.ArrayBufferView): bigint {
  if (utilTypes.isArrayBuffer(source)) {
    if (isDetachedArrayBuffer(source)) {
      throw invalidArgValue('ArrayBuffer is detached')
    }
    return native.rawAddressOfBuffer(Buffer.from(source))
  }
  if (utilTypes.isSharedArrayBuffer(source)) {
    return native.rawAddressOfBuffer(Buffer.from(source))
  }
  if (utilTypes.isArrayBufferView(source)) {
    const record = source
    if (utilTypes.isArrayBuffer(record.buffer) && isDetachedArrayBuffer(record.buffer)) {
      throw invalidArgValue('ArrayBufferView is backed by a detached ArrayBuffer')
    }
    return native.rawAddressOfBuffer(
      Buffer.from(record.buffer, record.byteOffset, record.byteLength),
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
  return Object.freeze(Object.create(null))
}

export function dlopen<const T extends FunctionDefinitions = {}>(
  path: string | null,
  definitions?: T,
): DynamicLibraryResult<T>
export function dlopen(
  path: Nullable<string>,
  definitions?: FunctionDefinitions,
): DynamicLibraryResult<FunctionDefinitions> | DynamicLibraryResult<{}> {
  const lib = new DynamicLibrary(path)
  try {
    const functions = definitions === undefined ? emptyFunctions() : lib.getFunctions(definitions)
    return {
      lib,
      functions,
      [Symbol.dispose](): void {
        lib.close()
      },
    }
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
