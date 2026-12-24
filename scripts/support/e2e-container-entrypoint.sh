#!/bin/sh
set -eu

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
