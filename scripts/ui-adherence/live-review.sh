#!/bin/sh
# Reviews a pull request's UI changes with the app running (ui-adherence-check).
#
#   sh scripts/ui-adherence/live-review.sh <e2e-image> <base> <head>
#
# Two containers from the pull request's E2E image:
#   - the app: the built Terminay under Xvfb, its debugging port on loopback,
#     started by scripts/ui-adherence/live/session.spec.ts. No secret reaches it.
#   - the reviewer: Claude with file tools and Playwright MCP, sharing the
#     app's network so it reaches that port. Only it gets the review token.
# The checkout is copied into the reviewer; nothing is mounted from the host.
# If the app does not start, the review still runs and says it judged the
# code alone.
set -eu

image=$1
base=$2
head=$3
repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
claude_version=2.1.332
playwright_mcp_version=0.0.86
id=$(date -u +%Y%m%dT%H%M%SZ)-$$
app=terminay-ui-review-app-$id
reviewer=terminay-ui-review-$id

cleanup() {
  docker exec "$app" touch /tmp/ui-review/done >/dev/null 2>&1 || true
  docker rm --force "$app" "$reviewer" >/dev/null 2>&1 || true
}
trap cleanup EXIT HUP INT TERM

docker create \
  --name "$app" \
  --init \
  --shm-size 2g \
  --tmpfs /tmp:rw,exec,size=2g,mode=1777 \
  --env UI_REVIEW_SESSION_MS=1800000 \
  --entrypoint xvfb-run \
  "$image" \
  --auto-servernum npx playwright test --config scripts/ui-adherence/live/playwright.config.ts >/dev/null
docker start "$app" >/dev/null

unseen=
waited=0
until docker exec "$app" test -f /tmp/ui-review/ready 2>/dev/null; do
  if [ "$(docker inspect --format '{{.State.Running}}' "$app")" != true ] \
    || docker exec "$app" test -f /tmp/ui-review/failed 2>/dev/null \
    || [ "$waited" -ge 240 ]; then
    unseen="The app did not start for the review."
    echo "$unseen Its log:" >&2
    docker logs "$app" 2>&1 | tail -40 >&2
    break
  fi
  sleep 3
  waited=$((waited + 3))
done

if [ -z "$unseen" ]; then
  echo "The app is running for the review."
  set -- --network "container:$app" --env UI_REVIEW_CDP=http://127.0.0.1:9222
else
  set -- --env UI_REVIEW_UNSEEN="$unseen"
fi

# The reviewer's tools are installed into its own container; the runner's npm
# skips lifecycle scripts, so the native program is placed by hand.
docker create \
  --name "$reviewer" \
  --init \
  --tmpfs /tmp:rw,exec,size=1g,mode=1777 \
  --workdir /review \
  --env CLAUDE_CODE_OAUTH_TOKEN \
  --env UI_REVIEW_COMMENT_TOKEN \
  --env UI_REVIEW_API \
  --env UI_REVIEW_REPOSITORY \
  --env UI_REVIEW_PULL \
  --env UI_REVIEW_PULL_BODY \
  --env CLAUDE_BIN=/tmp/reviewer/bin/claude \
  --env UI_REVIEW_MCP_BIN=/tmp/reviewer/bin/playwright-mcp \
  --env UI_REVIEW_HOME=/tmp/reviewer-home \
  "$@" \
  --entrypoint sh \
  "$image" \
  -c 'set -eu
    mkdir -p "$UI_REVIEW_HOME"
    timeout --signal=TERM --kill-after=10s 240s npm install --global --prefix /tmp/reviewer \
      --no-audit --no-fund --fetch-timeout=30000 --fetch-retries=3 \
      "@anthropic-ai/claude-code@$0" "@playwright/mcp@$1" >/dev/null
    (cd /tmp/reviewer/lib/node_modules/@anthropic-ai/claude-code && node install.cjs)
    "$CLAUDE_BIN" --version
    exec timeout --signal=TERM --kill-after=10s 1740s node scripts/ui-adherence/review.mjs "$2" "$3"' \
  "$claude_version" "$playwright_mcp_version" "$base" "$head" >/dev/null

# The image runs as node (uid 1000); the copy is made readable to it.
# It lands at /review: the reviewer may not read under /home.
(cd "$repo_dir" && tar -c --owner=1000 --group=1000 --mode=u+rwX,go+rX \
  --exclude=./node_modules --exclude=./.docker-cache --transform 's,^\.,review,' .) \
  | docker cp - "$reviewer:/"

set +e
docker start --attach "$reviewer"
status=$?
set -e
exit "$status"
