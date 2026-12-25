import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

export function buildCargoFixture(packageName, targetName, outputDirectory, options = {}) {
  const args = [
    options.zigbuild ? 'zigbuild' : 'build',
    '--package',
    packageName,
    '--message-format=json-render-diagnostics',
  ]
  if (options.target) {
    args.push('--target', options.target)
  }

  const cargo = process.env.CARGO || 'cargo'
  const env = { ...process.env }
  if (options.target?.includes('-musl')) {
    const flags = '-C target-feature=-crt-static'
    env.RUSTFLAGS = process.env.RUSTFLAGS ? `${process.env.RUSTFLAGS} ${flags}` : flags
  }
  const result = spawnSync(cargo, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env,
    stdio: ['inherit', 'pipe', 'inherit'],
  })
  if (result.error) {
    throw new Error(`Failed to start ${cargo}: ${result.error.message}`)
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }

  const artifact = result.stdout
    .split(/\r?\n/)
    .flatMap((line) => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
    .find(
      (message) =>
        message.reason === 'compiler-artifact' &&
        message.target?.name === targetName &&
        message.target?.kind?.includes('cdylib'),
    )
  const filename = artifact?.filenames?.find((file) => /\.(so|dylib|dll)$/.test(file))
  if (!filename) {
    throw new Error(`Cargo did not report a cdylib artifact for ${packageName}`)
  }

  const outputPath = join(outputDirectory, `${targetName}${extname(filename)}`)
  fs.copyFileSync(filename, outputPath)
  return outputPath
}
