import { createRequire } from 'node:module'

import type { FfiKind } from "../native"

export type FfiKindValue = `${FfiKind}`

const require = createRequire(process.env.FORMAT === 'cjs' ? __filename : import.meta.url)
const native = require('../native/index.cjs') as typeof import('../native/index')

export { native }
