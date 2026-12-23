import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const { assertCallbackAborts } = require('../common/callback');

test('ffi aborts when a callback returns a promise', () => {
  assertCallbackAborts('return Promise.resolve(1);', /Callbacks cannot return promises/);
});
