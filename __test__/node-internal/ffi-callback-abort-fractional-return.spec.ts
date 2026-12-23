import { test } from '../common/test.ts';
import { assertCallbackAborts } from '../common/callback.ts';

test('ffi aborts on fractional callback return values', () => {
  assertCallbackAborts('return 1.5;', /Callback returned invalid value for declared FFI type/);
});
