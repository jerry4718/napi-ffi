import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { assertCallbackAborts } = require('../common/callback');

test('ffi aborts on fractional callback return values', () => {
  assertCallbackAborts('return 1.5;', /Callback returned invalid value for declared FFI type/);
});
