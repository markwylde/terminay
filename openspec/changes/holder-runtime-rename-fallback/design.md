## Context

`prepareHolderRuntime` (electron/sessionHolderRuntime.ts) gives each build one runtime copy, `holder-runtime/<key>`, where `<key>` hashes the build id. ADR-0088 makes that copy prove itself against its manifest before every use; a copy that fails is renamed to `<key>.corrupt-<time>` and made again through a staging directory renamed into place. `electron/main.ts` calls it, then `pruneHolderRuntimes`, each time a new session holder is about to start (not at app launch; a launch that attaches to a running holder prepares nothing).

Windows will not rename or delete a directory holding the image of a running process. A damaged copy can still have holders running from it when its files were damaged or removed on disk after they started (antivirus quarantine, disk errors, outside tampering). The set-aside rename sits outside the `try`, so it throws `EBUSY`/`EPERM`/`EACCES`, preparing the runtime fails, and no terminal can start until those holders exit. The later `rmSync(target)` would hit the same lock, and so can `rmSync(directory)` in pruning, which is also unguarded.

Boundary: the holder process boundary (ADR-0035 lineage, in force through ADR-0095 "Session holders retain bounded terminal presentation in memory", which keeps ADR-0086's runtime-copy commitments). Terminay must never disturb a running holder's files to start a new one. ADR-0086 §2 also says every holder of one build runs from that build's single copy; this change relaxes that, recorded in ADR-0189.

## Goals / Non-Goals

**Goals:**

- Preparing the runtime never fails because a copy is in use.
- A copy something runs from is never modified.
- Normally at most one copy beside the canonical one while the damaged copy is in use, pruned once unused.

**Non-Goals:**

- Detecting which holder uses which copy. Windows' refusal to delete a running image stays the signal, as pruning already uses it.
- Changing how intact copies are verified, or treating transient read errors during verification differently (a transient error still counts as damage, as today; ADR-0173 covers state files, not this copy).

## Decisions

1. **Fall back to a uniquely named sibling.** Setting the copy aside renames it to `<key>.corrupt-<time>-<random hex>`. If that rename fails with any code but `ENOENT`, the copy is treated as in use and the new copy is staged as before and renamed to `<key>.alt-<random hex>`. `ENOENT` means another server of the build already moved it, so the canonical path continues. The same applies to a canonical directory without its completion marker: it is set aside the same way rather than deleted, so a locked one also takes the fallback.
   Alternatives: retry the rename (a holder may live for days); overwrite the damaged files in place (Windows refuses, and it would disturb a running holder); fail with a clearer error (persistent terminals still cannot start); fall back only on `EBUSY` (Windows reports a locked directory rename as `EPERM` or `EACCES` too).
2. **Reuse a verified sibling.** Before making a sibling, existing `<key>.alt-*` directories are considered in sorted name order; the first with a completion marker that verifies is reused. Sorting makes concurrent preparations pick the same one.
   Alternative: always make a fresh sibling (each terminal start would add about 200 MB until the holder exits).
3. **The canonical name wins once free.** Each preparation tries the canonical copy first. Once the damaged copy is free it is set aside and replaced under the canonical name, exactly as before; siblings then become unused and are pruned.
   Alternative: keep using the sibling for the rest of the build's life (a second naming scheme lives forever and the canonical copy is never repaired).
4. **Pruning keeps the chosen directory and never fails a start.** `HolderRuntime` gains `directory`, the full path of the copy chosen. `pruneHolderRuntimes(dataRoot, buildId, keepDirectory?)` keeps the canonical copy and the directory named by `keepDirectory` (compared by name within the runtime root; it defaults to the canonical copy), and tries to remove everything else. A copy whose executable or remaining files will not delete is in use and kept; that failure is caught. `electron/main.ts` passes `runtime.directory`.
   Another server of the build may have just chosen, or still be making, a copy it has not started a holder from yet, so pruning spares staging directories (`*.tmp`) and current-build siblings until they are older than ten minutes (`PRUNE_GRACE_MS`, by directory modification time).
   Alternative: keep every `<key>.*` copy of the current build (unused siblings and set-aside copies would stay until the next update).
5. **Never delete what is at the destination.** The staged copy is renamed into place without first removing whatever is there. The destination was set aside or never existed, so anything there now is a copy another server of the build has just made, and a holder may already run from it. The rename then fails and that copy is verified and reused. If a fallback copy fails, a verified sibling another server finished is used before the error is raised.
   Alternative: remove the destination first, as before (with `ENOENT` treated as "already moved" it could delete another server's fresh copy).
6. **Outcomes unchanged, plus a `beside` flag.** Making a sibling reports `recopied-corrupt`; reusing one reports `reused`. The `main.holder-runtime.prepared` event gains `beside: true` whenever the copy chosen is a sibling, so a damaged copy still in use stays visible even when outcome is `reused`. Freeing it later reports a second `recopied-corrupt`.
   Alternative: a new outcome value (widens the diagnostics vocabulary for a rare path).

## Risks / Trade-offs

- [Two servers of one build race: one makes a sibling while the other, finding the damaged copy now free, replaces the canonical copy and prunes] → The pruning grace spares the new sibling for ten minutes, longer than a holder takes to start.
- [Every holder start re-hashes the damaged canonical copy and each sibling while the damaged copy is in use] → Accepted: the path is rare and the cost is the same verification ADR-0088 already pays once per start.
- [More than one sibling] → Concurrent preparations that both fall back, or a sibling damaged while in use, can each add one. Each is pruned once unused.
- [A sibling uses another ~200 MB] → Removed once unused.
