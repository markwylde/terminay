// npm can silently discard an optional package even after a cache hit.
// These platform packages are required by the Linux CI toolchain. Probe the
// installed binaries themselves before a Turbo cache hit can hide an omission.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const arch = process.arch;
const libc = process.report.getReport().header.glibcVersionRuntime ? 'gnu' : 'musl';
const commands = [
  `@esbuild/linux-${arch}/bin/esbuild`,
  `@turbo/linux-${arch === 'x64' ? '64' : arch}/bin/turbo`,
  `@biomejs/cli-linux-${arch}${libc === 'gnu' ? '' : '-musl'}/biome`,
];
const bindings = [
  `@rolldown/binding-linux-${arch}-${libc}`,
  `lightningcss-linux-${arch}-${libc}`,
  `@napi-rs/canvas-linux-${arch}-${libc}`,
];

function check(name, probe) {
  try {
    probe();
  } catch (error) {
    if (!['MODULE_NOT_FOUND', 'ERR_DLOPEN_FAILED', 'ENOENT', 'EACCES'].includes(error.code)) throw error;
    console.error('Missing or unusable native dependency', name, error.message);
    process.exitCode = 42;
  }
}

function version(path) {
  execFileSync(path, ['--version'], { timeout: 5000, stdio: 'ignore' });
}

for (const name of bindings) check(name, () => require(name));
for (const name of commands) check(name, () => version(require.resolve(name)));
const typescript = `@typescript/typescript-linux-${arch}`;
check(typescript, () => {
  const manifest = require.resolve(`${typescript}/package.json`);
  version(join(dirname(manifest), 'lib', 'tsc'));
});
