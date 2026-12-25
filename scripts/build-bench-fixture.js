#!/usr/bin/env node
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCargoFixture } from './build-cargo-fixture.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outputPath = buildCargoFixture(
  'bench-library',
  'bench_library',
  join(repoRoot, 'benchmark'),
)
console.log(`Built benchmark library: ${relative(repoRoot, outputPath)}`)
