## Why

Someone who exposes a computer for manual pairing does not expect that being signed in to a Puzed account lets another device in without a match code. Today it does: signing in uploads every connection, and any paired client can obtain an invite without the owner being asked (ADR-0231). That is an authorization decision the server's owner never made.

## What Changes

- **BREAKING** A server allows manual pairing only until its owner turns on account access. Invite start, renewal, redemption and successor all require that consent, enforced by the server.
- The owner is asked "Allow access to <server> through your Puzed account?" after exposing, or at a later sign-in while exposed. A decline is remembered. Server Settings turns it off again.
- Consent is bound to one account by an opaque per-server proof. A server never holds an account key, token or subject.
- Turning it off ends every invite chain durably, and removes the account's encrypted entry when the account can be reached, without forgetting paired devices.
- A standalone administrator allows one account from the command line; the default is off.
- Clients ask a server whether this account is allowed before writing anything about it. Missing support, an offline server or an unclear answer writes nothing.
- On upgrade, outstanding invites from before this policy end, and account entries are reconciled.
- The wire contract and fixtures are published for the hosted manager (markwylde/terminay.com#204).

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `account-sync`: account access needs the server owner's consent; uploads follow it.
- `daemon-cli`: `daemon account-access` allows or turns off account access.

## Impact

- `packages/protocol`: proof derivation, contract fixtures, host account state and actions.
- `packages/server-core`: consent in the invite authority and its state (version 2).
- `apps/terminay-server`: `/api/account-access/status`, proof on `/api/invites/start` and `refresh`, `account-access` command.
- `apps/terminay-cli`: `daemon account-access`.
- Desktop: eligibility before upload, consent dialog, Server Settings control, reconciliation.
- `terminay.com` hosted manager: must send the proof; until it does, it can add no device to a new server.
- Supersedes ADR-0231 decisions 1 and 2 in a new ADR-0238.
