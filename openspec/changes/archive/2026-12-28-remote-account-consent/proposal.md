## Why

Add leaves an administrator copying a command into a server they already administer. Repeating it shows the same code. The administrator can already approve a new device from that connection.

## What Changes

- Ask for the first account approval on Desktop at Add and after successful manual pairing while signed in.
- Let the server accept a dedicated decision from a paired administrator while undecided. Keep explicit refusals, other accounts, revocation controls and the local operator path.
- Supersede the location restriction in ADR-0238.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-sync` permits explicit remote approval and keeps background sync read-only with respect to consent.

## Impact

Desktop main process and Sync, the hosted peer API on standalone and embedded servers, the shared contract and invite authority. Existing clients keep their status response and CLI workflow.
