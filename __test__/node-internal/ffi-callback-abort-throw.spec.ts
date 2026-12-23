import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { assertCallbackAborts } = require('../common/callback');

test('ffi aborts when a callback throws', () => {
  assertCallbackAborts('throw new Error("boom");', /Callbacks cannot throw an exception/);
});
