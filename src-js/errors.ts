function withCode<T extends Error>(error: T, code: string): T {
  Object.defineProperty(error, 'code', {
    value: code,
    writable: true,
    configurable: true,
    enumerable: false,
  })
  return error
}

export function invalidArgType(message: string): TypeError {
  return withCode(new TypeError(message), 'ERR_INVALID_ARG_TYPE')
}

export function invalidArgValue(message: string): TypeError {
  return withCode(new TypeError(message), 'ERR_INVALID_ARG_VALUE')
}

export function outOfRange(message: string): RangeError {
  return withCode(new RangeError(message), 'ERR_OUT_OF_RANGE')
}

export function ffiError(code: string, message: string): Error {
  return withCode(new Error(message), code)
}

export function libraryClosed(): Error {
  return ffiError('ERR_FFI_LIBRARY_CLOSED', 'Library is closed')
}

export function callFailed(message: string): Error {
  return ffiError('ERR_FFI_CALL_FAILED', message)
}

export function invalidPointer(message: string): Error {
  return ffiError('ERR_FFI_INVALID_POINTER', message)
}

export function describeReceived(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (value === null) return 'null'
  switch (typeof value) {
    case 'string':
      return `type string ('${value}')`
    case 'number':
      return `type number (${value})`
    case 'bigint':
      return `type bigint (${value}n)`
    case 'boolean':
      return `type boolean (${value})`
    case 'symbol':
      return 'type symbol'
    case 'function':
      return `function ${value.name}`
  }
  const record = value as { constructor?: { name?: string } }
  const name = record.constructor?.name
  if (name === undefined) return 'an object'
  return `an instance of ${name}`
}

export function receivedInvalidArgType(name: string, expected: string, actual: unknown): TypeError {
  return invalidArgType(`The "${name}" argument must be ${expected}. Received ${describeReceived(actual)}`)
}

export function receivedOutOfRange(name: string, range: string, actual: unknown): RangeError {
  return outOfRange(`The value of "${name}" is out of range. It must be ${range}. Received ${describeReceived(actual)}`)
}
