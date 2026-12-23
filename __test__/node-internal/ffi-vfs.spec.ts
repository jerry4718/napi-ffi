import test from 'ava';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const common = require('../common');
const ffi = require('@mmty/napi-ffi');
const { fixtureSymbols, libraryPath } = require('../common');

// The original test runs against the node:vfs module of the reference Node
// build. On a plain Node.js without it, the whole file is skipped.
function hasVfsModule() {
  try {
    require.resolve('node:vfs');
    return true;
  } catch {
    return false;
  }
}

const canRun = hasVfsModule();
const run = canRun ? test : test.skip;
const runLinux = canRun && common.isLinux ? test : test.skip;

const libraryName = path.basename(libraryPath);
let virtualPath = '';
let tmpdirPath = '';

if (canRun) {
  const vfs = require('node:vfs');
  // A library inside a mounted VFS loads transparently: the dynamic loader
  // cannot open the reserved mount path, so its bytes are read from the VFS
  // and loaded from a private, self-cleaning image.
  const myVfs = vfs.create();
  myVfs.writeFileSync(`/${libraryName}`, fs.readFileSync(libraryPath));
  const mountPoint = myVfs.mount();
  virtualPath = path.join(mountPoint, libraryName);

  // Images land in TMPDIR, which other tests loading libraries share. Point it
  // at a directory this test owns, so their images cannot pass for a leak here.
  tmpdirPath = fs.mkdtempSync(path.join(os.tmpdir(), 'ffi-vfs-'));
  process.env.TMPDIR = tmpdirPath;
}

run('ffi.dlopen() loads a library from a mounted VFS', () => {
  const { lib, functions } = ffi.dlopen(virtualPath, {
    add_i32: fixtureSymbols.add_i32,
  });

  try {
    assert.ok(lib instanceof ffi.DynamicLibrary);
    // The library reports its own (virtual) path, not the image's.
    assert.strictEqual(lib.path, virtualPath);
    assert.strictEqual(functions.add_i32(2, 40), 42);
  } finally {
    lib.close();
  }

  // On Linux the image is an in-memory memfd that never touches the
  // filesystem; on other POSIX it is unlinked right after loading.
  // (Windows keeps a delete-on-close file until exit, so skip there.)
  if (!common.isWindows) {
    const leaked = fs.readdirSync(tmpdirPath).filter((f) => f.startsWith('node-addon'));
    assert.deepStrictEqual(leaked, [], `image not cleaned up: ${leaked}`);
  }
});

runLinux('library images leave no file descriptor behind', () => {
  const images = () => fs.readdirSync('/proc/self/fd').filter((fd) => {
    try {
      return fs.readlinkSync(`/proc/self/fd/${fd}`).startsWith('/memfd:node-addon');
    } catch {
      return false;
    }
  });

  const { lib, functions } = ffi.dlopen(virtualPath, {
    add_i32: fixtureSymbols.add_i32,
  });
  try {
    assert.deepStrictEqual(images(), []);
    assert.strictEqual(functions.add_i32(40, 2), 42);
  } finally {
    lib.close();
  }
  assert.deepStrictEqual(images(), []);
});

runLinux('closed library images give their fd numbers back', () => {
  // More loads than the limit allows fds, one at a time. There is no usable
  // temporary directory, so this only works if each stays an in-memory image.
  const limit = 128;
  const ffiPath = JSON.stringify(require.resolve('@mmty/napi-ffi'));
  const child = `
    const assert = require('node:assert');
    const fs = require('node:fs');
    const path = require('node:path');
    const ffi = require(${ffiPath});
    const vfs = require('node:vfs');
    const myVfs = vfs.create();
    myVfs.writeFileSync('/lib.so', fs.readFileSync(${JSON.stringify(libraryPath)}));
    const libPath = path.join(myVfs.mount(), 'lib.so');
    for (let i = 0; i < ${limit * 4}; i++) {
      const { lib, functions } = ffi.dlopen(libPath, {
        add_i32: ${JSON.stringify(fixtureSymbols.add_i32)},
      });
      assert.strictEqual(functions.add_i32(40, 2), 42);
      lib.close();
    }
  `;
  const { status, stderr } = spawnSync('/bin/sh', [
    '-c', `ulimit -n ${limit} && exec "$0" "$@"`,
    process.execPath, '--disable-warning=ExperimentalWarning', '-e', child,
  ], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: path.join(tmpdirPath, 'no-such-directory') },
  });
  assert.strictEqual(status, 0, stderr);
});

run('new ffi.DynamicLibrary() loads from a mounted VFS', () => {
  const lib = new ffi.DynamicLibrary(virtualPath);

  try {
    assert.strictEqual(lib.path, virtualPath);
    const addU8 = lib.getFunction('add_u8', fixtureSymbols.add_u8);
    assert.strictEqual(addU8(19, 23), 42);
  } finally {
    lib.close();
  }
});

run('a missing library inside the VFS throws ENOENT', () => {
  assert.throws(() => {
    ffi.dlopen(path.join(virtualPath, '..', 'no-such-library.so'));
  }, { code: 'ENOENT' });
});

run('libraries on the real file system still load directly', () => {
  const { lib, functions } = ffi.dlopen(libraryPath, {
    add_i32: fixtureSymbols.add_i32,
  });

  try {
    assert.strictEqual(lib.path, libraryPath);
    assert.strictEqual(functions.add_i32(-1, 2), 1);
  } finally {
    lib.close();
  }
});

run('a library loaded from a VFS outlives the mount', () => {
  const vfs = require('node:vfs');
  const otherVfs = vfs.create();
  otherVfs.writeFileSync(`/${libraryName}`, fs.readFileSync(libraryPath));
  const otherMount = otherVfs.mount();
  const { lib, functions } = ffi.dlopen(path.join(otherMount, libraryName), {
    add_i32: fixtureSymbols.add_i32,
  });

  try {
    otherVfs.unmount();
    assert.strictEqual(functions.add_i32(20, 22), 42);
  } finally {
    lib.close();
  }
});

const addonPath = (name: string) => path.join(
  require.resolve('@mmty/napi-ffi'), '..', '..', name, 'build', common.buildType, 'binding.node');

run('an addon loaded after a VFS library is its own module', (t) => {
  const helloPath = addonPath('hello-world');
  if (!fs.existsSync(helloPath)) {
    t.pass('skipped: the hello-world addon is not built');
    return;
  }
  const vfs = require('node:vfs');
  const seqVfs = vfs.create();
  seqVfs.writeFileSync(`/${libraryName}`, fs.readFileSync(libraryPath));
  seqVfs.writeFileSync('/hello.node', fs.readFileSync(helloPath));
  const seqMount = seqVfs.mount();
  const { lib, functions } = ffi.dlopen(path.join(seqMount, libraryName), {
    add_i32: fixtureSymbols.add_i32,
  });

  try {
    // Resolved to the library, the addon would fail with "Module did not
    // self-register".
    const addon = require(path.join(seqMount, 'hello.node'));
    assert.strictEqual(addon.hello(), 'world');
    assert.strictEqual(functions.add_i32(20, 22), 42);
  } finally {
    lib.close();
    seqVfs.unmount();
  }
});

run('a VFS library loaded after an addon is its own library', (t) => {
  const functionPath = addonPath('hello-world-function-export');
  if (!fs.existsSync(functionPath)) {
    t.pass('skipped: the hello-world-function-export addon is not built');
    return;
  }
  const vfs = require('node:vfs');
  const seqVfs = vfs.create();
  seqVfs.writeFileSync('/function.node', fs.readFileSync(functionPath));
  seqVfs.writeFileSync(`/${libraryName}`, fs.readFileSync(libraryPath));
  const seqMount = seqVfs.mount();
  const addon = require(path.join(seqMount, 'function.node'));
  assert.strictEqual(addon(), 'world');

  // Resolved to the addon, the library would have no add_i32 to look up.
  const { lib, functions } = ffi.dlopen(path.join(seqMount, libraryName), {
    add_i32: fixtureSymbols.add_i32,
  });
  try {
    assert.strictEqual(functions.add_i32(40, 2), 42);
  } finally {
    lib.close();
    seqVfs.unmount();
  }
});
