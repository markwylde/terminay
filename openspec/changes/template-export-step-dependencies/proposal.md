## Why

A workflow template whose steps run at the same time arrives on another server, or
comes back from a bundle file, as a straight line: each step waits on the one above.
The matrix also calls the two the same, so the loss is invisible. The portable form
of a template step carries title, prompt and icon and drops `after` (issue #1451).

## What Changes

- A portable template step carries its dependencies as the positions of the steps
  it waits on, when they are not the default (the step above).
- Writing a template turns positions back into the target's dependencies.
- Comparison includes the dependencies, so a flattened copy shows **differs**.
- A bundle holding such a template records format version 3. Versions 1 and 2
  still import, and other bundles keep their version.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-import-export`: templates keep their step dependencies; bundle version 3.

## Impact

`src/importExport/kinds.ts`, `src/importExport/bundle.ts` and their tests. No
server or protocol change: the template upsert already accepts `after` (ADR-0128).
A client that predates version 3 refuses such a file instead of flattening it.
