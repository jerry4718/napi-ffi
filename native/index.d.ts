// src-js/header.d.ts
/**
 * Which binding artifact the generated loader actually loaded: `'native'` for
 * a native addon, otherwise the `platformArchABI` of the WASI flavor. Every
 * flavor napi-rs can build is listed, because `NAPI_RS_NATIVE_LIBRARY_PATH`
 * can point the loader at a WASI artifact this package does not build itself.
 */
export declare const __napiBindingTarget: 'native' | 'wasm32-wasi' | 'wasm32-wasip1'

export declare class NativeFunction {
  constructor(pointer: bigint, argTypes: Array<FfiKind>, returnType: FfiKind)
  callNumber(args: Array<unknown>): number
  callBigint(args: Array<unknown>): bigint
  callVoid(args: Array<unknown>): void
}

export declare function arrayBufferFromPointer(pointer: bigint, length: number, copy: boolean): ArrayBuffer

export declare function bufferFromPointer(pointer: bigint, length: number, copy: boolean): Buffer

export declare function charIsSigned(): boolean

export declare function closeLibrary(handle: bigint): void

export declare function eventLoopAddress(): bigint

export declare const enum FfiKind {
  Void = 'void',
  Int8 = 'int8',
  Uint8 = 'uint8',
  Int16 = 'int16',
  Uint16 = 'uint16',
  Int32 = 'int32',
  Uint32 = 'uint32',
  Int64 = 'int64',
  Uint64 = 'uint64',
  Float32 = 'float32',
  Float64 = 'float64',
  Pointer = 'pointer',
}

export declare function openLibrary(path?: string | undefined | null): bigint

export declare function pointerMax(): bigint

export declare function rawAddressOfBuffer(buffer: Buffer): bigint

export declare function readBytes(pointer: bigint, length: number): Buffer

export declare function readCString(pointer: bigint): string | null

export declare function readFloat32(pointer: bigint): number

export declare function readFloat64(pointer: bigint): number

export declare function readInt16(pointer: bigint): number

export declare function readInt32(pointer: bigint): number

export declare function readInt64(pointer: bigint): bigint

export declare function readInt8(pointer: bigint): number

export declare function readUint16(pointer: bigint): number

export declare function readUint32(pointer: bigint): number

export declare function readUint64(pointer: bigint): bigint

export declare function readUint8(pointer: bigint): number

export declare function registerCallback(argTypes: Array<FfiKind>, returnType: FfiKind, callback: (arg0: Array<unknown>) => Array<unknown>): bigint

export declare function resolveSymbol(handle: bigint, name: string): bigint

export declare function suffix(): string

export declare function unregisterCallback(pointer: bigint): void

export declare function writeBytes(pointer: bigint, data: Buffer): void

export declare function writeFloat32(pointer: bigint, value: number): void

export declare function writeFloat64(pointer: bigint, value: number): void

export declare function writeInt16(pointer: bigint, value: number): void

export declare function writeInt32(pointer: bigint, value: number): void

export declare function writeInt64(pointer: bigint, value: bigint): void

export declare function writeInt8(pointer: bigint, value: number): void

export declare function writeUint16(pointer: bigint, value: number): void

export declare function writeUint32(pointer: bigint, value: number): void

export declare function writeUint64(pointer: bigint, value: bigint): void

export declare function writeUint8(pointer: bigint, value: number): void
