## Context

Electron-updater returns the same active transfer to any download caller until
its download promise settles. Its progress and completion events arrive
separately from the feed check result. On macOS the wrapper completes the ZIP
transfer before the native updater prepares the application.

## Goals / Non-Goals

Keep the selected channel, displayed version, release link, and applicable
restart request consistent. Keep update policy and verification inside the
privileged Electron updater. Server upgrades and Updates page layout are outside
this change.

## Decisions

- Reuse the monotonic channel generation to invalidate work even when the
  user switches away and back. Wait for the in-flight feed check before changing
  feeds. Cancel any token returned by an obsolete check and wait for the
  download promise to release the shared slot. Only the latest switch starts a
  replacement check. Manual checks and Install latest share the same barrier.
- Bind untagged updater events to the serialized operation. Verify completion
  against the version offered by that operation. Suppress obsolete progress and
  errors, including cancellation, and leave current failures visible.
- If a transfer is abandoned before macOS native preparation, disable
  automatic installation while it drains. On Windows and Linux, cancellation
  can clear the shared pending cache, and late completion can replace it, so a
  ready state that depends on that cache must be withdrawn. A verified update
  with no competing transfer stays ready and keeps its own release link. An
  eligible completion restores the automatic install path.
- Squirrel.Mac owns a ZIP once native preparation begins. Electron-updater
  cannot unstage that native update by cancelling the ZIP token. Wait for
  native preparation to settle before checking the new channel. A result from
  the old generation cannot request an explicit restart, and its failure
  cannot become the new channel's error. This change cancels transfers before
  the native handoff.
- Clear Install latest progress when switching channels and when an eligible
  completion arrives. A different newer build from the selected feed follows ordinary update
  readiness without the confirmed version's automatic restart. An unconfirmed
  older build is ineligible for download.

## Risks / Trade-offs

The new channel check waits for the updater to release its single download
slot. Cancellation normally shortens that wait. Verification and cache work can
still finish during the transition, so cancelling alone cannot determine which
update Desktop may offer or install.
