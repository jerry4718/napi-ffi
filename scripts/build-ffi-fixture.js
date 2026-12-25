#!/usr/bin/env node
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCargoFixture } from './build-cargo-fixture.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = buildCargoFixture(
  'ffi-test-library',
  'ffi_test_library',
  join(repoRoot, '__test__', 'common'),
  {
    target: process.env.FFI_FIXTURE_TARGET,
    zigbuild: process.env.FFI_FIXTURE_USE_ZIGBUILD === 'true',
  },
)
console.log(`Built fixture library: ${relative(repoRoot, outputPath)}`)
