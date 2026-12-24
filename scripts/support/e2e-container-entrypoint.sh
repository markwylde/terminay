#!/bin/sh
set -eu

# A cancelled CI job can lose its Docker client while this container still
# runs. Count missed heartbeats instead of relying on the wall clock.
heartbeat=${TERMINAY_E2E_CI_HEARTBEAT:-}
if [ -n "$heartbeat" ]; then
  (
    previous=
    missed=0
    while [ "$missed" -lt 8 ]; do
      sleep 5
      current=$(stat -c %y "$heartbeat" 2>/dev/null || true)
      if [ "$current" = "$previous" ]; then
        missed=$((missed + 1))
      else
        missed=0
        previous=$current
      fi
    done
    echo "CI E2E container stopped after 40 seconds without a job heartbeat." >&2
    # The Docker init process exits when its direct child dies, ending the
    # container and its remaining test processes even if Node is still busy.
    kill -KILL "$$"
  ) &
  watchdog=$!
  trap 'kill "$watchdog" 2>/dev/null || true' EXIT
fi

# A local headed or debug launch asks for the full browser explicitly.
for argument in "$@"; do
  case "$argument" in
    --headed|--debug)
      npx playwright install --no-shell chromium
      break
      ;;
  esac
done

# Run the suite, then print the slowest tests into the log. The summary never
# changes the result: the container exits with Playwright's status.
set +e
node scripts/support/run-e2e-playwright.mjs "$@"
status=$?
set -e

node scripts/summarize-e2e-timings.mjs test-results/e2e-timings.json || true

# CI cannot hand its uploaded artifacts back, so a failure's page snapshot
# goes into the log, where it can be read.
if [ "$status" -ne 0 ] && [ -d test-results ]; then
  find test-results -name error-context.md | head -n 20 | while IFS= read -r context; do
    echo "::group::$context"
    head -c 16000 "$context" || true
    echo
    echo "::endgroup::"
  done || true
fi

exit "$status"
