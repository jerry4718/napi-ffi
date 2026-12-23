import { test } from '../common/test.ts';
import { assertCallbackAborts } from '../common/callback.ts';

test('ffi aborts when a callback returns a promise', () => {
  assertCallbackAborts('return Promise.resolve(1);', /Callbacks cannot return promises/);
});
