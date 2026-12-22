## Why

Someone who uses Terminay on a computer, a laptop and a phone has to scan or paste a pairing link for every server on every device. Signing in on a new device should be enough, without any hosted service gaining the power to read a key or open a terminal, and without changing anything for people who never want an account.

## What Changes

- Add an optional account sign-in on Desktop and at the hosted manager. It is off by default on Desktop, never prompts and never gates a feature. Guests and QR pairing work exactly as they do now.
- Add **server invites**: a server can mint a single-use, expiring invite that lets one new device enrol itself without a match code. The new device still creates its own key.
- Add **encrypted sync** of invites. A user chooses, server by server on Desktop, what to sync. Each invite is encrypted on the device under a key only the user's signed-in devices can obtain, and stored by a small API beside the manager that sees ciphertext only.
- Show synced servers on a newly signed-in device. The device enrols itself the first time the user opens one.
- Tell every connected client when a device joined through sync, with **Revoke** in the notice. Revoking any device ends sync for that server until a user turns it on again.
- Ask before syncing again when the account's encryption key has changed.
- Replace the rules that forbid a cloud account and a cloud-synchronized connection list with rules for this narrower design.

The first version syncs servers reached through a hosted session origin, from Desktop, to Desktop and web. Standalone servers can be synced from a Desktop that is paired with them. Signing in from a headless server's command line, syncing directly exposed servers, and choosing servers from the web app are later work.

## Capabilities

### New Capabilities
- `account-sync`: optional sign-in, account key custody, server invites, encrypted records, the storage API contract, enrolment by invite, notices and revocation.

### Modified Capabilities
- `remote-access`: the match-code, credential-invariant, persistence, data-blind, framed-schema and non-goal requirements admit enrolment by invite and ciphertext storage.
- `connections-and-client-hosts`: the non-goal, manager credential-path, browser-journey, host-local data and Desktop persistence requirements admit synced servers and a protected account record.
- `server-runtime-and-protocol`: the pairing-authority requirement admits a live invite.

## Impact

- **Terminay Server:** invite store, invite join proof, enrolment and minting on the device lane, notices, revocation.
- **Desktop:** device setting, system-browser sign-in returning to a loopback address, protected account record, sync controls, synced entries in the server list.
- **`terminay.com`:** manager sign-in, invite hand-off to the session frame, `/api/account/*`, one table, a sign-in origin in the manager's content policy. All inert unless configured.
- **DarkAuth:** two general features for native apps: loopback redirects on any port, and no silent consent for native redirects.
- **Relay:** no change. It already forwards a join proof it cannot verify.
- **Storage format:** adds files; changes no existing file.
