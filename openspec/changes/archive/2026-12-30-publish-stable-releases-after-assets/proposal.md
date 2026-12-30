## Why

Stable update checks, daemon installs, and the README download link can reach an empty GitHub release while a build runs or after it fails. A retry on the same commit currently skips the tagged release.

## What Changes

- Keep the stable GitHub release private as a draft through packaging and verification, then publish it as latest.
- Resume an unfinished release for the same source commit and version. Keep existing public releases immutable.
- Start npm publication only once the matching GitHub release and its standalone archives are public.

## Capabilities

### Modified Capabilities

- `server-runtime-and-protocol` gains a stable release publication gate and retry contract.

## Impact

The GitHub stable release workflow, version planning script, and release contract tests change. The Stable updater, daemon installer, and README continue to use the existing GitHub release endpoints.
