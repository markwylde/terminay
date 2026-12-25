## Why

Someone who loses a paired computer cannot tell what stops it. Signing out clears account material, forgetting a server removes this computer's state, and deleting account data removes records. None of them alone revokes a device a server already trusts. Forgetting first even throws away the credential needed to revoke. The owner has to find each server, work out which device is the lost one, and revoke it there, with nothing to tell them which servers were done.

Terminay keeps access decisions on each server so that they work without a central service. That stays. This change makes the steps visible and actionable.

## What Changes

- **A "Lost a device?" checklist** in Settings › Remote access (This server) and Settings › Sync. It separates three things: stopping new devices enrolling, ending account sessions, and revoking the access a server already granted, and says what stays reachable after each, including when the lost device or a server is offline.
- **Per-server inventory and revocation.** The checklist lists every server this client knows, reads each one's trusted devices with this device's own pairing, and revokes one device on one server after naming both, through the existing `remote-access.revoke-device` operation.
- **Truthful outcomes.** Each server shows revoked, not revoked because it is offline, unavailable, permission denied, or failed, with Retry. There is no overall success and no claim about servers Terminay does not know.
- **Account sessions** are ended at Puzed, at `https://auth.puzed.com/security`. Terminay says it cannot see or confirm them.
- **Copy** on sign-out, forgetting a server that is in the account, and deleting account data says that it revokes no server access.
- A server's status marks which trusted device is the one reading it, so the checklist never offers to revoke the device in use as if it were lost.

Out of scope: consent for account access and invite enforcement (issue #1632), a central revocation, queued or automatic revocation of offline servers, and any change to the identity provider.

## Capabilities

### New Capabilities

- `lost-device-response`: the guided response to a lost device, its per-server inventory, revocation and outcomes, and the wording of account actions.

### Modified Capabilities

- None.

## Impact

- **Renderer:** new `src/shared/lostDevice/`; entry points in `RemoteExposurePanel` and `AccountSyncPanel`; `ConnectionsContext` lends a short-lived byte lane to a saved server.
- **Server:** `projectRemoteAccessStatus` marks the reading device (`thisDevice`). No new operation, no new authority.
- **Electron main:** dialog copy only.
- **Decisions:** ADR-0237 supersedes ADR-0047 in part.
- **Browser:** the checklist manages the window's own server and says how to reach the others.
- **Coordination:** the hosted manager at `app.terminay.com` (`terminay.com` repository) should use the same three terms. The unarchived `one-window-one-server` change removes attached connections; ADR-0237 keeps the two host actions this checklist uses, and that change's tasks say so.
