## Why

A user who exports an automation that runs in a system or discovered shell
(for example zsh) gets a bundle file that Import & Export refuses to open:
"names "zsh", which is not in the bundle". Nothing in the file can be
imported, so the export is useless. The same happens when an automation's
macro field values or a shell profile's environment variables use a key named
`id`, `revision`, or `cursor`: the file is refused as carrying a server id.
Both are data loss for anyone relying on the bundle as a backup (#1068).

Technically, the automation adapter names every catalogue profile, but only
custom profiles become portable items, so a reference to a system or discovered
profile can never be satisfied inside a bundle. And the forbidden-field check
walks every nested key, including maps whose keys are names the user chose
rather than item structure.

## What Changes

- An automation's reference to a system or discovered shell profile travels as
  its own reference kind, a **built-in shell profile** reference, carried by
  name. It is never a row and never an item in a bundle; a bundle needs no item
  to satisfy it.
- Review binds a built-in shell profile reference by folded name to the target's
  own system or discovered profile. When the target has none, more than one, or
  cannot be read, review blocks the automation with a reason naming the
  profile. It never adds a dependency for it and never binds it to a custom
  profile.
- A bundle that carries a built-in reference records format version 2, so an
  older client refuses it instead of silently writing the automation without
  its shell; every other bundle stays version 1. Import accepts both.
- The forbidden-field check (`id`, `macroId`, `shellProfileId`, `revision`,
  `cursor`, `evaluatedThrough`, `schemaVersion`) applies only to structural
  positions. Keys inside a shell profile's environment, an automation's macro
  field values, and a settings category's values are not checked.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-import-export`: built-in shell profile references, bundle version 2
  for them, and structural-only forbidden-field checks; dependency resolution
  and bundle import scoped to macro and custom shell profile references.

## Impact

- `src/importExport/model.ts` (reference kind), `kinds.ts` (export, snapshot,
  validation, draft), `plan.ts` (binding), `bundle.ts` (dependency and
  in-bundle lookups skip built-in references; version selection).
- `src/importExport/importExport.test.ts` gains the #1068 reproductions and
  coverage of the new rules.
