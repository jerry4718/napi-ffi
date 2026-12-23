#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const repoRoot = resolve(__dirname, "..");
const sourceFile = join(repoRoot, "benchmark", "bench_library.cpp");
const extension =
  process.platform === "win32"
    ? ".dll"
    : process.platform === "darwin"
      ? ".dylib"
      : ".so";
const outputPath = join(repoRoot, "benchmark", `bench_library${extension}`);

const compiler = process.env.CXX || (process.platform === "win32" ? "g++" : "c++");
const platformArgs =
  process.platform === "win32"
    ? ["-shared"]
    : process.platform === "darwin"
      ? ["-dynamiclib"]
      : ["-shared", "-fPIC"];
const args = ["-std=c++17", ...platformArgs, sourceFile, "-o", outputPath];

const result = spawnSync(compiler, args, {
  cwd: repoRoot,
  stdio: "inherit",
});

if (result.error) {
  console.error(`Failed to start ${compiler}:`, result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(`Built benchmark library: ${relative(repoRoot, outputPath)}`);
