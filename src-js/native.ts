import { createRequire } from 'node:module'

const require = createRequire(process.env.FORMAT === 'cjs' ? __filename : import.meta.url)
export const native: typeof import('../native/index') = require('../native/index.cjs')
