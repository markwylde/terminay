#!/bin/sh
# Gitea rejects custom job volumes. Its tool cache is already mounted and
# survives across jobs. npm checks downloaded tarballs against the lockfile
# and creates a clean node_modules in each checkout.
set -eu
export npm_config_cache="${npm_config_cache:-${RUNNER_TOOL_CACHE:-/var/cache}/terminay-npm}"
mkdir -p "$npm_config_cache"
echo "npm download cache: $npm_config_cache"
if [ "$(npm --version)" != '12.2.1' ]; then
  timeout --signal=TERM --kill-after=10s 120s npm install --global npm@12.2.1 \
    --prefer-offline --no-audit --no-fund --loglevel=http \
    --fetch-timeout=30000 --fetch-retries=3 \
    --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=10000
fi
# npm ci's opportunistic advisory lookup does not affect its exit status.
# Avoid that extra request; required security and boundary tests stay unchanged.
# Keep lifecycle scripts visible: native compilation and downloads must report
# progress rather than consume the whole CI timeout without output.
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
header_prefix=$(node "$script_dir/node-build-header-prefix.mjs")
set -- timeout --signal=TERM --kill-after=10s 300s npm ci \
  --include=optional --prefer-offline --foreground-scripts --timing --loglevel=http \
  --fetch-timeout=30000 --fetch-retries=3 \
  --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=10000 \
  --no-audit --no-fund
# --fetch-retries covers failed requests, not a connection reset mid-download
# ("npm error network aborted", main CI 34204). Try again, up to three times,
# only when npm says the network failed. A successful but incomplete
# install gets one clean-cache repair within the same attempt limit.
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
install() {
  attempt=1
  repaired=0
  while :; do
    { "$@" 2>&1 && echo 0 >"$work/status" || echo $? >"$work/status"; } | tee "$work/log"
    # npm can log a cache hit for a tarball it subsequently fetches.
    awk '/^npm http fetch GET .*\.tgz / { gets++ } END { print "npm ci tarball GETs:", gets + 0 }' "$work/log"
    status=$(cat "$work/status")
    if [ "$status" -eq 0 ]; then
      node "$script_dir/verify-ci-native-dependencies.mjs" && return 0 || status=$?
      if [ "$status" -ne 42 ] || [ "$repaired" -eq 1 ] || [ "$attempt" -ge 3 ]; then
        return "$status"
      fi
      repaired=1
      attempt=$((attempt + 1))
      echo "npm ci omitted a required native tool; reinstalling with a private cache (attempt $attempt of 3)"
      export npm_config_cache="$work/clean-cache"
      continue
    fi
    if [ "$attempt" -ge 3 ] || ! grep -Eq '^npm error (network|code (ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED))' "$work/log"; then
      return "$status"
    fi
    attempt=$((attempt + 1))
    echo "npm ci lost the network; trying again (attempt $attempt of 3) in 10s"
    sleep "${TERMINAY_INSTALL_RETRY_DELAY:-10}"
  done
}
if [ -n "$header_prefix" ]; then
  echo "Using verified Node headers for $(node --version)"
  install env npm_config_nodedir="$header_prefix" "$@"
else
  # node-pty builds from source on Linux before the root postinstall patches the
  # repository's node-gyp for tar@8 (ADR-0185). Fetch the headers first with
  # npm's own node-gyp, so the build finds them cached and downloads nothing.
  echo "Matching local Node headers unavailable; fetching them with npm's own node-gyp"
  npm_gyp=$(node -e "const { dirname } = require('node:path'); const { realpathSync } = require('node:fs'); process.stdout.write(require.resolve('node-gyp/bin/node-gyp.js', { paths: [dirname(realpathSync(process.argv[1]))] }))" "$(command -v npm)")
  timeout --signal=TERM --kill-after=10s 120s node "$npm_gyp" install
  install "$@"
fi
