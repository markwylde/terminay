# ADR-0231: Signing in syncs every connection

Status: accepted, supersedes ADR-0230 in part
Date: 2026-12-22
Supersedes: ADR-0230 in part

## Context

ADR-0230 had a person choose each server to sync and let only a person's
request mint an invite. People read signing in as "my connections are in my
account", so an account that held nothing until each server was switched on
looked broken. The web client host could not add anything, because it held the
account key only while its page was open.

This record replaces three parts of ADR-0230: that an invite is minted at an
administrator's request (decision 2), that only a person turning sync on
creates more after a revocation (decision 5, restated below), and that sync is
chosen per server and keys are held only in memory or operating-system storage
(consequences). The rest stands: an account is optional and has no authority
over a server, only invites sync, hosted services hold ciphertext, and a
changed key is a trust decision.

## Decision

1. **Signing in is the choice.** While signed in, a device keeps every hosted
   connection it holds in the account and follows additions, renames and
   deletions made on the others. Signed out, it sends nothing.
2. **An admitted device may ask for an invite without a person's request.** It
   already had that authority. The server still mints only for a ticket of a
   device that is not revoked, or for its own Desktop host.
3. **A removed device ends that until a person allows it.** The server, not the
   client, refuses to start a chain after a revocation unless the request says
   a person asked again.
4. **Absence is never deletion.** A device removes a connection only for an
   authenticated deletion record, never because the store returned nothing.
5. **A client host may keep keys derived from the account key as
   non-extractable platform keys.** The account key itself is kept only in
   operating-system protected storage.
6. **A server's bundle still has no account.** A window running one can ask its
   host to open the account page elsewhere, and a change it asks for that would
   reach the account is confirmed by the host itself.

## Consequences

- An account compromise that includes the account key reaches every server the
  user has, not a chosen few. Joins are announced on every connected client.
- Someone who can open a signed-in browser profile can use the synced list
  without the identity provider.
- A store can withhold a connection or a deletion. It cannot remove a
  connection from a device.
