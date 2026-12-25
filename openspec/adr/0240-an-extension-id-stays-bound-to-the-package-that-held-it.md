# ADR-0240: An extension id stays bound to the package that held it

Status: accepted
Date: 2026-12-25

## Context

An extension's data folder and secret references are keyed by the extension id,
which a package chooses for itself. Uninstall keeps them, so the id alone cannot
decide who may read them.

## Decision

Removing an extension's record leaves a claim in the extension registry: the
package name and source (public npmjs, uploaded file or release built-in) that
held the id. Only a
matching package may take the id again. An installed package may not change its
id. Release built-ins are exempt, because their ids are owned by the release.

## Consequences

- Anything new keyed by extension id is covered by the same claim.
- A claim has no expiry or override. A feature that releases one must delete the
  retained data and secrets first.
- After an uninstall, an uploaded file does not inherit an npm package's data by
  copying its name.
