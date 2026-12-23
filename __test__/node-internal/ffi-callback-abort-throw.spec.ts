import { test } from '../common/test.ts';
import { assertCallbackAborts } from '../common/callback.ts';

test('ffi aborts when a callback throws', () => {
  assertCallbackAborts('throw new Error("boom");', /Callbacks cannot throw an exception/);
});
