## Context

`DesktopServerOwnedExposure` (`electron/remote/serverOwnedExposure.ts`) owns Desktop's remote exposure. It builds a `ServerRemoteExposure` through a factory on the first `toggle()`, on a `toggle()` after the session origin changed, and in `rotate()` (which `resetIdentity()` calls when exposed). The default factory restores `options.initialDevices`, the list `electron/main.ts` read from disk once at startup. Revocations and enrollments since startup live only in the current exposure's `RemoteDeviceAuthentication` registry (and on disk), so every rebuilt exposure goes back to the startup state, and the hosted pairing host's `persistDevices` writes that stale list on its next write.

Two related paths have the same root cause:
- `rotate()` keeps the old exposure live while it awaits the runtime check and `register(candidate)` (network). A revoke or approval on the old exposure in that window must reach the candidate.
- `resetIdentity()` before the first exposure has no exposure to revoke, so it only rotates the host key; the next `toggle()` restores the startup list and every device is trusted again under the new key.

Boundary crossed: device trust (ADR-0011, ADR-0013). The registry is the server's authority for which device keys may pass challenge/verify, so the list a new exposure starts with is a security input.

## Goals / Non-Goals

**Goals:**
- A replacement exposure has the replaced exposure's device records as they stand at the moment of replacement.
- Reset identity revokes and saves every known device whether or not the server is exposed.

**Non-Goals:**
- The standalone server (it builds one exposure and rotates in place).
- The device file format, persistence cadence, or revocation semantics.
- The device count shown in the reset confirmation before the first exposure (status has no device list without an exposure); tracked separately.

## Decisions

1. **The class holds the device list while it has no exposure.** A private `restingDevices` starts as `initialDevices`. The factory (default or injected `createExposure`) takes the device list to hold. The first exposure gets `restingDevices`; every later one gets the list of the exposure it replaces, so the startup list is used only for the first exposure.
   - *Alternative: re-read the persisted file in the factory.* Rejected: the file is written by an optional callback that may fail or lag; the in-memory registry is the authority the old exposure was enforcing. It also keeps file I/O out of this class.
2. **Capture after shutdown on an origin change.** `toggle()` shuts the old exposure down, then reads its list into `restingDevices` and builds the new exposure from it, so nothing can change the list after it is read. `sessionOrigin` is set only once the factory succeeds, so a failed rebuild is retried.
3. **Reconcile at the swap in `rotate()`.** The candidate is built from the current list (so reconnecting devices can authenticate against it as soon as it registers). After the old host is closed and the current exposure shut down, with no await before the swap, Desktop reconciles the candidate's registry with the current exposure: a record missing from the candidate is restored into it, and a device revoked on the current exposure is revoked in the candidate's registry. After the swap, each such device is revoked through `ServerRemoteExposure.revokeDevice` to close any peer the candidate admitted for it; a failure for one device does not stop the others or undo the rotate. `restore()` refuses duplicates, so reconciliation adds only missing records.
   - For **Reset server identity**, the same reconciliation revokes every device in the candidate, so a device paired on the old room while the new exposure connected is revoked as well, and the result is saved.
   - *Alternative: block device changes during rotation.* Rejected: it needs a lock across revoke/approve/deny and the hosted host's enrollment path, for a window a merge closes as well.
4. **Reset before exposure revokes the resting list.** With no exposure, `resetIdentity()` sets `revokedAt` on every resting device that is not revoked, saves the list through `persistDevices`, then rotates the host key.
5. **Session origin is not part of a device record.** The registry's session origin comes from its constructor and device records carry none, so carrying records to an exposure at a new origin crosses no origin binding.
6. **Reproduce first.** `scripts/desktop-exposure-device-continuity.test.mjs` bundles the real class with esbuild, stubs only the network registration with hosted signaling, and checks trust after rotate, revoke during rotate, re-expose at a new origin, and reset (exposed and not). It checks the saved list through a real save path (`revokeDevice` after the replacement). It failed on the unchanged code for the reported reasons.

## Risks / Trade-offs

- [A pending approval on the old exposure is not carried] → Unchanged: the spec already discards a pending approval when the pairing room rotates.
- [A `deviceName`/`lastSeenAt` update on the old exposure during rotation is not merged into an existing candidate record] → Not a trust property; the next sign-in updates it.
- [Test reaches private members] → It overrides only `register` and reads `exposure`; a rename fails the test loudly rather than passing.

## Migration Plan

None. A device wrongly un-revoked on disk by the bug stays trusted after upgrade; an administrator who revoked a device and then rotated, re-exposed, or reset should revoke it (or reset) again. Rollback is reverting the commit.

## Open Questions

None.
