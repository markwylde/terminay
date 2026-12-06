#!/usr/bin/env node
// Runs `npm ci` with the arguments given. On Linux, node-pty builds from source
// before the root postinstall patches the repository's node-gyp for tar@8
// (ADR-0185), so that build must not download Node headers itself: point it at
// verified local headers, or prefetch them with npm's own node-gyp first.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { verifiedNodeHeaderPrefix } from './node-build-header-prefix.mjs';

const isWindows = process.platform === 'win32';

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env, shell: isWindows });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function npmOwnNodeGyp() {
  const which = spawnSync('sh', ['-c', 'command -v npm'], { encoding: 'utf8' });
  const npmBin = realpathSync(which.stdout.trim());
  return createRequire(npmBin).resolve('node-gyp/bin/node-gyp.js');
}

const env = { ...process.env };
if (process.platform === 'linux') {
  const prefix = verifiedNodeHeaderPrefix();
  if (prefix) {
    console.log(`Using verified Node headers for ${process.version}`);
    env.npm_config_nodedir = prefix;
  } else {
    console.log("Matching local Node headers unavailable; fetching them with npm's own node-gyp");
    run(process.execPath, [npmOwnNodeGyp(), 'install']);
  }
}
run('npm', ['ci', ...process.argv.slice(2)], env);
