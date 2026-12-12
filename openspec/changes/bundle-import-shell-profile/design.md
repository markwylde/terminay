## Context

Import & Export (ADR-0111) copies items between servers through each server's
own client, matching items by kind and name. Shell profiles come in three
catalogue kinds: `system` (the System default), `discovered` (shells found on
the machine, read-only, with ids derived from that machine's paths), and
`custom`. Only custom profiles are portable items. An automation's
`shellProfileId` may point at any of the three.

`readColumn` built the id→name map from the whole catalogue, so an automation
in zsh exported as `shellProfile: "Zsh"`, `dangling: false`, and
`withDependencies` found no item to add. `decodeBundle` requires every
reference to name an item in the bundle, so the file was refused.

## Goals / Non-Goals

**Goals:** a bundle with such an automation round-trips; the copy binds to the
target's own built-in profile by name; user-keyed maps never trip the id check.

**Non-Goals:** making system or discovered profiles rows or portable items;
changing how custom profile references work; adding schema allowlists for
opaque step, trigger, or field-value payloads.

## Decisions

1. **A separate reference kind.** `ReferenceKind` gains `builtInShellProfile`.
   In portable content the action carries `builtInShellProfile: "<name>"`
   instead of `shellProfile`; carrying both is refused. Only catalogue entries
   of kind `system` or `discovered` become built-in references; an entry of an
   unknown kind is in neither map, so the automation is dangling and blocked
   rather than guessed at. Alternatives: (a) keep `shellProfile` and let the
   bundle skip unresolved profile references — rejected, because a genuinely
   missing custom profile must still be refused; (b) export discovered profiles
   as items — rejected, their target is machine-specific and the spec keeps them
   out of the matrix. A distinct kind keeps the two lookups apart, so a custom
   profile and a built-in one with the same name never bind to each other.
2. **Target binding by name, never a dependency.** A column snapshot also lists
   the server's built-in profiles (id and name only) in
   `builtInShellProfiles`. Review
   binds a built-in reference to the single built-in profile with that folded
   name. None, several, or an unreadable shell-profile column blocks the
   automation in review with a reason naming the profile. Apply maps it to
   `shellProfileId` like any other binding. Built-in names come from the
   catalogue read alone, kept apart from custom profile details, so one
   unreadable custom profile does not block every built-in reference. Review
   warns, as it does for a copied custom profile, when the bound profile
   reports itself unavailable on the target.
3. **Version 2 only when needed.** An older client accepts unknown action keys,
   ignores `builtInShellProfile`, and the server drops it, so the automation
   would silently run in the server default shell. Writing version 2 when any
   item carries a built-in reference makes older clients refuse the file with
   "version 2 is not supported". Bundles without one stay version 1 so they
   keep opening everywhere. Import accepts 1 and 2.
4. **Structural forbidden-field check.** `rejectIds` becomes a shallow check
   applied at listed structural positions per kind, instead of a recursive walk
   of all content. Environment and macro field-value keys are names the user
   chose; settings values keys are already restricted to their category's
   setting keys. Opaque nested objects inside steps, field options, or triggers
   are not walked: the target normalises what it stores, assigns every id it
   writes, and ignores keys it does not know.

## Boundaries

- **Cross-server copy (ADR-0111).** No boundary moves: a built-in profile id
  never crosses servers, only its name, and the target resolves the name
  against its own catalogue through its own client.
- **Untrusted bundle input.** A bundle is untrusted renderer-side input; it is
  still fully validated before display, and every write still goes through the
  target server's own operations, which normalise and bound what they store.
  Narrowing the id check removes no server-side validation.

## Risks / Trade-offs

- A discovered profile's name may differ between machines. Review then blocks
  with a clear reason instead of guessing; the user can change the automation's
  shell on the source and copy again.
- Binding folds case but `fingerprint` keeps it, so a source "zsh" bound to a
  target "Zsh" shows as differing afterwards. Names come from each server's own
  discovery, so in practice they match exactly.
