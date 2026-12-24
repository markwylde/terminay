#!/bin/sh
# The whole E2E suite on one host: the tests that rebuild shared native modules
# in a container of their own, beside every other test in another.
set -eu

artifacts=${TERMINAY_E2E_ARTIFACT_DIR:?set where to keep the artifacts}
mkdir -p "$artifacts"
exclusive_log=$artifacts/exclusive.log

TERMINAY_E2E_ARTIFACT_DIR=$artifacts/exclusive \
  sh scripts/run-e2e-container.sh --part=exclusive >"$exclusive_log" 2>&1 &
exclusive=$!
trap 'kill "$exclusive" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

suite_status=0
TERMINAY_E2E_ARTIFACT_DIR=$artifacts/suite \
  sh scripts/run-e2e-container.sh --part=suite "$@" || suite_status=$?
exclusive_status=0
wait "$exclusive" || exclusive_status=$?
trap - EXIT

echo "== Tests that run alone =="
cat "$exclusive_log"
echo "E2E suite exited $suite_status; tests that run alone exited $exclusive_status"
[ "$suite_status" = 0 ] || exit "$suite_status"
exit "$exclusive_status"
