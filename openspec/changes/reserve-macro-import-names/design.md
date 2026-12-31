## Context

Apply seeds a set of occupied item keys from the target snapshot. A Keep both write can pick the name of an addition that follows it because the set only gains names as writes succeed.

## Goals

Preserve each planned addition's name, including dependencies, and keep generated names unique within each item kind on each target.

## Decisions

Before processing writes for a target, add the keys of every `add` node in its finalized plan to the local occupied set. Dependency resolution already contributes nodes to that plan. The plan uses a separate `blocked` status for writes refused during review. Each key uses the same kind and normalized name as the matrix. Successful Keep both writes continue to register their generated keys.

This preserves the existing dependency order and revision guards under ADR-0111. Putting all additions ahead of clashes would change the existing write order and would still require respecting automation dependencies.

## Risks / Trade-offs

A planned addition keeps its name reserved throughout Apply, even if its write fails. This makes suffix selection independent of when that addition runs.
