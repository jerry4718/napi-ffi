import assert from 'node:assert';
import avaTest from 'ava';

export const after = avaTest.after;

export function test(name: any, options: any, fn?: any) {
  if (typeof options === 'function') {
    fn = options;
    options = {};
  }
  const run = options?.skip ? avaTest.skip : avaTest;
  return run(name, (t: any) => {
    const context = Object.create(t);
    context.assert = assert;
    context.after = t.teardown.bind(t);
    return fn(context);
  });
}

test.skip = avaTest.skip;
