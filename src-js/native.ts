import { createRequire } from 'node:module'

import type { FfiKind } from "../native"

export type FfiKindValue = `${FfiKind}`

const require = createRequire(process.env.FORMAT === 'cjs' ? __filename : import.meta.url)
export const native: typeof import('../native/index') = require('../native/index.cjs')
