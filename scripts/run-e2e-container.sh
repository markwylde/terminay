#!/bin/sh
set -eu

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required for local Electron end-to-end tests." >&2
  exit 69
fi
if ! docker info >/dev/null 2>&1; then
  echo "The Docker service is not available." >&2
  exit 69
fi

repo_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
platform=${TERMINAY_E2E_PLATFORM:-}
if [ -z "$platform" ]; then
  case $(uname -m) in
    arm64|aarch64) platform=linux/arm64 ;;
    x86_64|amd64) platform=linux/amd64 ;;
    *)
      echo "Cannot determine a Docker platform for $(uname -m); set TERMINAY_E2E_PLATFORM." >&2
      exit 69
      ;;
  esac
fi
preloaded_image=${TERMINAY_E2E_IMAGE_IS_PRELOADED:-}
image=${TERMINAY_E2E_IMAGE:-terminay-e2e:local-${platform#linux/}}
run_id=$(date -u +%Y%m%dT%H%M%SZ)-$$
container=terminay-e2e-$run_id
artifact_dir=${TERMINAY_E2E_ARTIFACT_DIR:-"$repo_dir/.docker-cache/e2e/$run_id"}

artifacts_copied=
attached=
heartbeat=
part=${1:-}
ci_parent=
if [ -n "${CI:-}" ]; then
  ci_parent=${TERMINAY_E2E_CI_PARENT_PID:-}
fi
copy_artifacts() {
  [ -z "$artifacts_copied" ] || return 0
  artifacts_copied=1
  mkdir -p "$artifact_dir"
  for output in playwright-report test-results; do
    docker cp "$container:/workspace/$output" "$artifact_dir/" >/dev/null 2>&1 || true
  done
  echo "Container E2E artifacts: $artifact_dir"
}

# A run that is cancelled still keeps what the suite wrote so far: the traces
# and videos of tests that already failed.
cleanup() {
  [ -z "$heartbeat" ] || kill "$heartbeat" 2>/dev/null || true
  if [ -n "$attached" ]; then
    docker stop --time 2 "$container" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$container" >/dev/null 2>&1; then
    copy_artifacts
  fi
  docker rm --force "$container" >/dev/null 2>&1 || true
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' HUP TERM

if [ "$preloaded_image" = 1 ]; then
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    echo "The preloaded Docker E2E image is not available: $image" >&2
    exit 69
  fi
else
  # The dependency base is keyed by its inputs, so it rebuilds only when
  # dependencies change; the per-commit image is built on top of it.
  base_key=$(cd "$repo_dir" && node scripts/e2e-base-image-key.mjs)
  base_image=terminay-e2e-base:${base_key}-${platform#linux/}
  if ! docker image inspect "$base_image" >/dev/null 2>&1; then
    DOCKER_BUILDKIT=1 docker build \
      --pull \
      --platform "$platform" \
      --file "$repo_dir/Dockerfile.e2e-base" \
      --tag "$base_image" \
      "$repo_dir"
  fi
  build_image() {
    docker build \
      --platform "$platform" \
      --file "$repo_dir/Dockerfile.e2e" \
      --build-arg "E2E_BASE_IMAGE=$base_image" \
      --tag "$image" \
      "$@" \
      "$repo_dir"
  }
  if [ -n "${TURBO_TOKEN:-}" ] && [ -n "${TURBO_REMOTE_CACHE_SIGNATURE_KEY:-}" ]; then
    DOCKER_BUILDKIT=1 build_image \
      --build-arg "TURBO_TEAM=${TURBO_TEAM:-wylde}" \
      --secret id=turbo_token,env=TURBO_TOKEN \
      --secret id=turbo_signature_key,env=TURBO_REMOTE_CACHE_SIGNATURE_KEY
  else
    DOCKER_BUILDKIT=1 build_image
  fi
fi

# The real standalone-desktop acceptance test shares its server's loopback.
if [ -n "${TERMINAY_E2E_NETWORK:-}" ]; then
  set -- --network "$TERMINAY_E2E_NETWORK" "$image" "$@"
else
  set -- "$image" "$@"
fi

# A local run is bounded, so a runaway one hits its own limit instead of the
# host's, and is the first choice when the host does run out of memory. 0 lifts
# a limit. /dev/shm and /tmp below count towards the memory limit. A CI runner
# is dedicated to the run, and its shards are timed against the whole runner,
# so under CI the limits apply only when set.
if [ -n "${CI:-}" ]; then
  e2e_memory=${TERMINAY_E2E_MEMORY:-0}
  TERMINAY_E2E_CPUS=${TERMINAY_E2E_CPUS:-0}
else
  e2e_memory=${TERMINAY_E2E_MEMORY:-8g}
fi
if [ -z "${TERMINAY_E2E_CPUS:-}" ]; then
  host_cpus=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 2)
  TERMINAY_E2E_CPUS=$((host_cpus / 2))
  [ "$TERMINAY_E2E_CPUS" -ge 1 ] || TERMINAY_E2E_CPUS=1
fi
if [ "$TERMINAY_E2E_CPUS" != 0 ]; then
  set -- --cpus "$TERMINAY_E2E_CPUS" "$@"
fi
if [ "$e2e_memory" != 0 ]; then
  set -- --memory "$e2e_memory" --memory-swap "$e2e_memory" "$@"
fi

# The main suite has eight workers sharing a single Docker scheduling
# weight. Give it more CPU time when builds compete for cores. This reserves
# no cores and leaves the isolated packaging case and local runs alone.
if [ -n "$ci_parent" ] && [ "$part" = --part=suite ]; then
  set -- --cpu-shares 8192 "$@"
fi

if [ -n "$ci_parent" ]; then
  heartbeat_file=/tmp/.terminay-e2e-ci-heartbeat
  set -- --env "TERMINAY_E2E_CI_HEARTBEAT=$heartbeat_file" "$@"
fi

docker create \
  --platform "$platform" \
  --name "$container" \
  --init \
  --oom-score-adj 500 \
  --shm-size "${TERMINAY_E2E_SHM_SIZE:-2g}" \
  --tmpfs "/tmp:rw,exec,size=${TERMINAY_E2E_TMP_SIZE:-2g},mode=1777" \
  --env TERMINAY_E2E_REAL_MCP_APP \
  --env TERMINAY_E2E_DESKTOP_PAIRING_URL \
  --env TERMINAY_E2E_REPEAT_EACH \
  --env BOTS_UI_SCREENSHOTS \
  --env TERMINAY_E2E_REVIEW_IMAGES \
  --env TERMINAY_E2E_WORKERS \
  "$@" >/dev/null

docker start --attach "$container" &
attached=$!
if [ -n "$ci_parent" ]; then
  (
    # Checking both owners also covers a killed shell while its children
    # are still alive. Each heartbeat touches only this container.
    while kill -0 "$$" 2>/dev/null && kill -0 "$ci_parent" 2>/dev/null; do
      timeout 5 docker exec "$container" touch "$heartbeat_file" || true
      sleep 10
    done
  ) >/dev/null 2>&1 &
  heartbeat=$!
fi
status=0
wait "$attached" || status=$?
attached=

copy_artifacts

exit "$status"
