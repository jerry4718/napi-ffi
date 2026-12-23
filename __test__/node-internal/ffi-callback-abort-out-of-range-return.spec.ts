import { test } from '../common/test.ts';
import { assertCallbackAborts } from '../common/callback.ts';

test('ffi aborts on out-of-range callback return values', () => {
  assertCallbackAborts('return 2 ** 40;', /Callback returned invalid value for declared FFI type/);
});
