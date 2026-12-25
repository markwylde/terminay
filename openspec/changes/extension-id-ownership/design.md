## Context

`extensions/{data,config,cache}/<id>` and secret bindings are keyed only by extension id. The registry record naming the owning package is deleted on uninstall.

This crosses the ADR-0011 boundaries from a downloaded package to the extension installer and from the server to the extension child: the extension id decides which data folder and secret references a child receives. Both checks run after the materialized manifest is validated and before the receipt, probe and slot rename.

## Goals / Non-Goals

**Goals:** bind a retained id to its package; keep one id per installed package; refuse before any package code runs.

**Non-Goals:** purging retained data or releasing a claim; recovering owners of extensions uninstalled before this change (nothing records them); claims from installs that failed and never produced a record.

## Decisions

- **Claim in the registry file.** `retained[extensionId] = { packageName, sources }`, written in the same durable write that deletes the record (user uninstall and built-in retirement). A separate file could disagree with the registry after a crash.
- **Claim = npm name plus source.** `sources` lists `npmjs`, `uploaded` and/or `built-in`, taken from the record's slot receipts (a receipt with no `source` counts as `npmjs`). `built-in` is its own source, so a public npm package that takes a withdrawn built-in's name matches nothing. Removing an override writes its source into the claim. A record with no slot never ran and leaves no claim of its own. An uploaded archive can name itself anything, so it does not match an npmjs-only claim, and a public npm package does not match an upload-only claim. Matching the name alone would let either take the other's data.
- **Claims accumulate for the same package** and are never dropped on reinstall, so a later uninstall cannot narrow them. A record holding a different package name (only a release built-in can) replaces the claim. A claim is consulted while no record with a slot holds the id, so a failed built-in's empty record cannot hide it.
- **Refuse, do not offer wipe-and-take.** The issue allows either; refusing needs no new confirmation surface and destroys nothing.
- **Changed id:** refuse when a record with another id holds the same package name, unless the incoming id's record already belongs to that package (registries that already hold duplicates can still update each).
- **Release built-ins are exempt** from both checks: their ids are release-owned and a release may rename one.

## Risks / Trade-offs

- A developer who installed only from an uploaded file cannot later install the published npm package into the same id (and vice versa) → the refusal is explicit; there is no override.
- While an extension is installed, an uploaded file with the same package name can still replace it (existing behaviour, a deliberate local override).
- Choosing to start a corrupt registry fresh discards claims while data stays on disk.
- An older server rewriting the registry drops `retained` → only on downgrade.
