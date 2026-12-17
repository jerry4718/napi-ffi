import { types as utilTypes } from 'node:util'

import { callFailed, invalidArgType, invalidArgValue, libraryClosed } from './errors'
import { native } from './native'
import {
  decodeCallbackArgument,
  decodeReturnValue,
  encodeCallArguments,
  encodeCallbackReturn,
  isSignatureObject,
  parseSignature,
  signaturesMatch,
  throwIfContainsNullBytes,
  toNativeKind,
} from './types'
import type {
  Definitions,
  FFICallbackReturnValue,
  FFISignature,
  ForeignFunction,
  MapFFIArgs,
  Nullable,
  Optional,
  ParsedSignature,
  ResolvedFunctions,
  ResolvedSymbols,
  SignatureArguments,
  SignatureReturn,
} from './types'
import type { CallbackResult } from "../native"

type JsCallback = (...args: unknown[]) => unknown

interface FunctionRecord {
  parsed: ParsedSignature
  pointer: bigint
  fn: any
}

interface CallbackRecord {
  pointer: bigint
  parsed: ParsedSignature
  weakRef: WeakRef<JsCallback>
  strongRef?: JsCallback
}

interface LibraryState {
  handle: Nullable<bigint>
  path: string
  closed: boolean
  functions: Map<string, FunctionRecord>
  symbols: Map<string, bigint>
  callbacks: Map<bigint, CallbackRecord>
}

interface PendingFunction {
  name: string
  parsed: ParsedSignature
  fn?: ForeignFunction<FFISignature>
  pointer?: bigint
}

const UINTPTR_MAX = native.pointerMax()
const MAX_UINT64 = 0xffffffffffffffffn
const callbackOwners = new Set<DynamicLibrary>()

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isFunction(value: unknown): value is JsCallback {
  return typeof value === 'function'
}

function openLibraryHandle(path: Nullable<string>): bigint {
  try {
    return native.openLibrary(path)
  } catch (error) {
    throw callFailed(errorMessage(error))
  }
}

function resolveLibrarySymbol(handle: bigint, name: string): bigint {
  try {
    return native.resolveSymbol(handle, name)
  } catch (error) {
    throw callFailed(errorMessage(error))
  }
}

function resolvePendingPointer(state: LibraryState, name: string): bigint {
  const existing = state.symbols.get(name)
  if (existing !== undefined) {
    return existing
  }
  const handle = state.handle
  if (handle === null) {
    throw libraryClosed()
  }
  return resolveLibrarySymbol(handle, name)
}

function resolveCallbackArguments(args: unknown[]): {
  parsed: ParsedSignature
  callback: JsCallback
} {
  if (args.length < 1) {
    throw invalidArgType('First argument must be a function or a signature object')
  }
  const first = args[0]
  if (isFunction(first)) {
    if (args.length > 1) {
      throw invalidArgType('Callback must be the last argument')
    }
    return { parsed: { returnType: 'void', argumentTypes: [] }, callback: first }
  }
  if (!isSignatureObject(first)) {
    throw invalidArgType('First argument must be a function or a signature object')
  }
  const second = args[1]
  if (!isFunction(second)) {
    throw invalidArgType('Second argument must be a function')
  }
  return { parsed: parseSignature('<callback>', first), callback: second }
}

function tryWith<T>(resolver: () => T): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: resolver() }
  } catch {
    return { ok: false }
  }
}

function validateCallbackPointer(pointer: bigint): bigint {
  if (typeof pointer !== 'bigint') {
    throw invalidArgType('The first argument must be a bigint')
  }
  if (pointer < 0n || pointer > MAX_UINT64) {
    throw invalidArgValue('The first argument must be a non-negative bigint')
  }
  if (pointer > UINTPTR_MAX) {
    throw invalidArgValue('The first argument exceeds the platform pointer range')
  }
  return pointer
}

function findCallback(state: LibraryState, pointer: bigint): CallbackRecord {
  if (state.closed) {
    throw libraryClosed()
  }
  const address = validateCallbackPointer(pointer)
  const record = state.callbacks.get(address)
  if (record === undefined) {
    throw invalidArgValue('Callback not found')
  }
  return record
}

function resolveSymbolPointer(state: LibraryState, name: string): bigint {
  if (state.closed) {
    throw libraryClosed()
  }
  const existing = state.symbols.get(name)
  if (existing !== undefined) {
    return existing
  }
  const handle = state.handle
  if (handle === null) {
    throw libraryClosed()
  }
  const pointer = resolveLibrarySymbol(handle, name)
  state.symbols.set(name, pointer)
  return pointer
}

function createFunction<S extends FFISignature>(
  state: LibraryState,
  pointer: bigint,
  parsed: ParsedSignature,
  name: string,
): ForeignFunction<S> {
  const nativeReturnType = toNativeKind(parsed.returnType)
  const nativeArgumentTypes = parsed.argumentTypes.map(toNativeKind)
  const wrapper = Object.assign(
    (...args: MapFFIArgs<SignatureArguments<S>>): any => {
      if (state.closed) {
        throw libraryClosed()
      }
      if (args.length !== parsed.argumentTypes.length) {
        throw invalidArgValue(
          `Invalid argument count: expected ${parsed.argumentTypes.length}, got ${args.length}`,
        )
      }
      const { slots, keepAlive } = encodeCallArguments(parsed.argumentTypes, args)
      try {
        const result = native.call(
          pointer,
          nativeReturnType,
          nativeArgumentTypes,
          slots,
        )
        return decodeReturnValue(parsed.returnType, result)
      } finally {
        keepAlive.length = 0
      }
    },
    { pointer },
  )
  Object.defineProperty(wrapper, 'name', { value: name, configurable: true })
  Object.defineProperty(wrapper, 'length', {
    value: parsed.argumentTypes.length,
    configurable: true,
  })
  return wrapper
}

export interface DlOpenResult<T extends Optional<Definitions> = undefined> {
  lib: DynamicLibrary
  functions: T extends Definitions ? ResolvedFunctions<T> : Record<string, never>
  [Symbol.dispose](): void
}

export class DynamicLibrary {
  readonly #state: LibraryState

  constructor(path?: Nullable<string>) {
    if (process.platform === 'win32') {
      if (arguments.length === 0 || typeof path !== 'string') {
        throw invalidArgType('Library path must be a string')
      }
    } else if (arguments.length === 0 || (typeof path !== 'string' && path !== null)) {
      throw invalidArgType('Library path must be a string or null')
    }
    if (typeof path === 'string') {
      throwIfContainsNullBytes(path, 'Library path')
    }
    const handle = openLibraryHandle(path === undefined ? null : path)
    this.#state = {
      handle,
      path: path === null || path === undefined ? '' : path,
      closed: false,
      functions: new Map(),
      symbols: new Map(),
      callbacks: new Map(),
    }
  }

  get path(): string {
    return this.#state.path
  }

  get functions(): Record<string, ForeignFunction<unknown>> {
    const state = this.#state
    const result: Record<string, ForeignFunction<unknown>> = Object.create(null)
    for (const [name, record] of state.functions) {
      result[name] = record.fn
    }
    return result
  }

  get symbols(): ResolvedSymbols {
    const state = this.#state
    const result: ResolvedSymbols = Object.create(null)
    for (const [name, pointer] of state.symbols) {
      result[name] = pointer
    }
    return result
  }

  close(): void {
    const state = this.#state
    if (state.closed) return
    state.closed = true
    state.functions.clear()
    state.symbols.clear()
    const callbacks = [...state.callbacks.values()]
    state.callbacks.clear()
    for (const callback of callbacks) {
      native.unregisterCallback(callback.pointer)
    }
    callbackOwners.delete(this)
    const handle = state.handle
    state.handle = null
    if (handle !== null) {
      native.closeLibrary(handle)
    }
  }

  [Symbol.dispose](): void {
    this.close()
  }

  getFunction<S extends FFISignature>(name: string, signature: S): ForeignFunction<S> {
    if (typeof name !== 'string') {
      throw invalidArgType('Function name must be a string')
    }
    if (!isSignatureObject(signature)) {
      throw invalidArgType('Function signature must be an object')
    }
    throwIfContainsNullBytes(name, 'Function name')
    const state = this.#state
    const parsed = parseSignature(name, signature)
    const existing = state.functions.get(name)
    if (existing !== undefined) {
      if (!signaturesMatch(existing.parsed, parsed)) {
        throw invalidArgValue(`Function ${name} was already requested with a different signature`)
      }
      return existing.fn
    }
    if (state.closed) {
      throw libraryClosed()
    }
    const pointer = resolveSymbolPointer(state, name)
    const fn = createFunction<S>(state, pointer, parsed, name)
    state.functions.set(name, { parsed, pointer, fn })
    return fn
  }

  toFunction<S extends FFISignature>(pointer: bigint, signature: S): ForeignFunction<S> {
    if (typeof pointer !== 'bigint') {
      throw invalidArgType('Function pointer must be a bigint')
    }
    if (pointer <= 0n || pointer > UINTPTR_MAX) {
      throw invalidArgValue('Invalid function pointer')
    }
    if (!isSignatureObject(signature)) {
      throw invalidArgType('Function signature must be an object')
    }
    if (this.#state.closed) {
      throw libraryClosed()
    }
    const parsed = parseSignature('<pointer>', signature)
    if (this.#state.closed) {
      throw libraryClosed()
    }
    return createFunction<S>(this.#state, pointer, parsed, '<pointer>')
  }

  getFunctions(): Record<string, ForeignFunction<unknown>>
  getFunctions<T extends Definitions>(definitions: T): ResolvedFunctions<T>
  getFunctions(definitions?: Definitions): unknown {
    const state = this.#state
    if (state.closed) {
      throw libraryClosed()
    }
    const out: Record<string, ForeignFunction<FFISignature>> = Object.create(null)
    if (definitions === undefined) {
      for (const [name, record] of state.functions) {
        out[name] = record.fn
      }
      return out
    }
    if (!isSignatureObject(definitions)) {
      throw invalidArgType('Functions signatures must be an object')
    }
    const pending: PendingFunction[] = []
    for (const name of Object.getOwnPropertyNames(definitions)) {
      throwIfContainsNullBytes(name, 'Function name')
      const signature = definitions[name]
      if (!isSignatureObject(signature)) {
        throw invalidArgType(`Signature of function ${name} must be an object`)
      }
      const parsed = parseSignature(name, signature)
      const existing = state.functions.get(name)
      if (existing !== undefined) {
        if (!signaturesMatch(existing.parsed, parsed)) {
          throw invalidArgValue(`Function ${name} was already requested with a different signature`)
        }
        pending.push({ name, parsed, fn: existing.fn })
        continue
      }
      if (state.closed) {
        throw libraryClosed()
      }
      const pointer = resolvePendingPointer(state, name)
      pending.push({ name, parsed, pointer })
    }
    for (const item of pending) {
      const existing = state.functions.get(item.name)
      if (existing !== undefined && !signaturesMatch(existing.parsed, item.parsed)) {
        throw invalidArgValue(`Function ${item.name} was already requested with a different signature`)
      }
    }
    for (const item of pending) {
      if (item.fn !== undefined) {
        out[item.name] = item.fn
        continue
      }
      const existing = state.functions.get(item.name)
      if (existing !== undefined) {
        out[item.name] = existing.fn
        continue
      }
      const pointer = item.pointer
      if (state.closed || pointer === undefined) {
        throw libraryClosed()
      }
      const fn = createFunction<FFISignature>(state, pointer, item.parsed, item.name)
      state.functions.set(item.name, { parsed: item.parsed, pointer, fn })
      state.symbols.set(item.name, pointer)
      out[item.name] = fn
    }
    return out
  }

  getSymbol(name: string): bigint {
    if (typeof name !== 'string') {
      throw invalidArgType('Symbol name must be a string')
    }
    throwIfContainsNullBytes(name, 'Symbol name')
    return resolveSymbolPointer(this.#state, name)
  }

  getSymbols(): ResolvedSymbols {
    const state = this.#state
    if (state.closed) {
      throw libraryClosed()
    }
    const result: ResolvedSymbols = Object.create(null)
    for (const [name, pointer] of state.symbols) {
      result[name] = pointer
    }
    return result
  }

  registerCallback(callback: () => void): bigint
  registerCallback<S extends FFISignature>(
    signature: S,
    callback: (
      ...args: MapFFIArgs<SignatureArguments<S>>
    ) => FFICallbackReturnValue<SignatureReturn<S>>,
  ): bigint
  registerCallback(...args: unknown[]): bigint {
    const { parsed, callback } = resolveCallbackArguments(args)
    const state = this.#state
    if (state.closed) {
      throw libraryClosed()
    }
    const record: CallbackRecord = {
      pointer: 0n,
      parsed,
      weakRef: new WeakRef(callback),
      strongRef: callback,
    }
    const wrapper = (encodedArgs: Buffer[]): CallbackResult => {
      const fn = record.strongRef ?? record.weakRef.deref()
      if (fn === undefined) {
        return { status: 4 }
      }
      const decoded = tryWith(() =>
        encodedArgs.map((slot, index) =>
          decodeCallbackArgument(parsed.argumentTypes[index], slot),
        ),
      )
      if (!decoded.ok) {
        return { status: 3 }
      }
      const called = tryWith(() => Reflect.apply(fn, undefined, decoded.value))
      if (!called.ok) {
        return { status: 1 }
      }
      if (utilTypes.isPromise(called.value)) {
        return { status: 2 }
      }
      const encoded = tryWith(() => encodeCallbackReturn(parsed.returnType, called.value))
      if (!encoded.ok || encoded.value === null) {
        return { status: 3 }
      }
      return { status: 0, data: encoded.value }
    }
    const pointer = native.registerCallback(
      parsed.argumentTypes.map(toNativeKind),
      toNativeKind(parsed.returnType),
      wrapper,
    )
    record.pointer = pointer
    state.callbacks.set(pointer, record)
    callbackOwners.add(this)
    return pointer
  }

  unregisterCallback(pointer: bigint): void {
    findCallback(this.#state, pointer)
    const state = this.#state
    native.unregisterCallback(pointer)
    state.callbacks.delete(pointer)
    if (state.callbacks.size === 0) {
      callbackOwners.delete(this)
    }
  }

  refCallback(pointer: bigint): void {
    const record = findCallback(this.#state, pointer)
    const fn = record.weakRef.deref()
    if (fn === undefined) {
      throw invalidArgValue('Callback not found')
    }
    record.strongRef = fn
  }

  unrefCallback(pointer: bigint): void {
    const record = findCallback(this.#state, pointer)
    const fn = record.weakRef.deref()
    if (fn === undefined) {
      throw invalidArgValue('Callback not found')
    }
    record.strongRef = undefined
  }

}
