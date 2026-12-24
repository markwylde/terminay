#!/bin/sh
# Reuse a verified local image or retrieve the exact build from the registry.
set -eu

image_tag=${1:?image reference required}
image_key=${2:?image key required}

inspect_key() {
  docker image inspect --format '{{ index .Config.Labels "net.wylde.terminay.e2e-cache-key" }}' "$image_tag"
}

if [ "$(inspect_key 2>/dev/null)" = "$image_key" ]; then
  echo "Reusing $image_tag on this runner."
  exit 0
fi

for attempt in 1 2 3; do
  timeout 300 docker pull "$image_tag" && break
  [ "$attempt" -lt 3 ] || exit 1
  echo "::warning::pulling $image_tag failed (attempt $attempt), retrying in 10s"
  sleep 10
done

if [ "$(inspect_key)" != "$image_key" ]; then
  echo "E2E image $image_tag has an unexpected cache key." >&2
  exit 1
fi
