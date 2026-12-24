#!/bin/sh
# The whole E2E suite on one host: the tests that rebuild shared native modules
# in a container of their own, beside every other test in another.
set -eu

artifacts=${TERMINAY_E2E_ARTIFACT_DIR:?set where to keep the artifacts}
mkdir -p "$artifacts"
exclusive_log=$artifacts/exclusive.log

# CI stops the job container on cancellation. Its sibling test containers
# use this process as their owner and expire if it disappears.
if [ -n "${CI:-}" ]; then
  export TERMINAY_E2E_CI_PARENT_PID=$$
fi

exclusive=
suite=
cleanup() {
  for child in "$exclusive" "$suite"; do
    [ -z "$child" ] || kill "$child" 2>/dev/null || true
  done
  for child in "$exclusive" "$suite"; do
    [ -z "$child" ] || wait "$child" 2>/dev/null || true
  done
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

TERMINAY_E2E_ARTIFACT_DIR=$artifacts/exclusive \
  sh scripts/run-e2e-container.sh --part=exclusive >"$exclusive_log" 2>&1 &
exclusive=$!
TERMINAY_E2E_ARTIFACT_DIR=$artifacts/suite \
  sh scripts/run-e2e-container.sh --part=suite "$@" &
suite=$!

suite_status=0
wait "$suite" || suite_status=$?
suite=
exclusive_status=0
wait "$exclusive" || exclusive_status=$?
exclusive=
trap - EXIT

echo "== Tests that run alone =="
cat "$exclusive_log"
echo "E2E suite exited $suite_status; tests that run alone exited $exclusive_status"
[ "$suite_status" = 0 ] || exit "$suite_status"
exit "$exclusive_status"
