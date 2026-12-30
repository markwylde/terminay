#!/usr/bin/env bash
set -euo pipefail

# A failed-job rerun reuses the original planner outputs. Recheck the current
# remote ref before writing any assets or notes, as well as before promotion.
remote_tags="$(git ls-remote --tags --sort=-version:refname origin 'refs/tags/v*')"
latest_ref="$(awk '$2 ~ /^refs\/tags\/v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/ { print $2; exit }' <<< "$remote_tags")"
ref_commit="$(awk -v ref="refs/tags/$TAG" '
  $2 == ref { direct = $1 }
  $2 == ref "^{}" { peeled = $1 }
  END { print (peeled ? peeled : direct) }
' <<< "$remote_tags")"
if [[ "$latest_ref" != "refs/tags/$TAG" || "$ref_commit" != "${EXPECTED_COMMIT:?}" ]]; then
  echo "Expected $TAG to be the newest stable tag at $EXPECTED_COMMIT" >&2
  exit 1
fi

# GitHub CLI resolves drafts with the authenticated workflow token. Recheck
# before every mutation so a job retry cannot replace public release bytes.
stable_draft="$(gh release view "$TAG" --repo "$GH_REPO" --json isDraft,isPrerelease --jq '.isDraft == true and .isPrerelease == false')"
if [[ "$stable_draft" != true ]]; then
  echo "Expected a stable draft release for $TAG" >&2
  exit 1
fi

case "$1" in
  check) ;;
  upload)
    shift
    gh release upload "$TAG" "$@" --repo "$GH_REPO" --clobber
    ;;
  notes)
    gh release edit "$TAG" --repo "$GH_REPO" --notes-file "$2"
    ;;
  publish)
    gh release edit "$TAG" --repo "$GH_REPO" --draft=false --latest
    ;;
  *)
    echo "Unknown stable draft operation: $1" >&2
    exit 1
    ;;
esac
