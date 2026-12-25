# ADR-0238: Account access needs the server owner's consent

Status: accepted, supersedes ADR-0231 in part
Date: 2026-12-25
Supersedes: ADR-0231 in part

## Context

ADR-0231 made signing in the choice for every connection and let any admitted
device ask for an invite. Exposing a computer for manual pairing while signed
in therefore let other devices of the account join without a match code, and a
paired device could publish a server its owner never meant to publish.

This record replaces decisions 1 and 2 of ADR-0231. The rest stands.

## Decision

1. **A server allows manual pairing only until its owner says otherwise.** The
   owner is Desktop for its own server, on the user's answer, and the
   administrator of a standalone server at its command line. No request from a
   paired device grants it.
2. **The server enforces it.** Starting, renewing and redeeming an invite, and
   minting a successor, all require standing consent.
3. **Consent names one account by an opaque proof**, keyed from the account key
   over the server's id and host key. The server keeps a digest. It is not an
   account credential and admits nothing without an unrevoked device's ticket,
   so ADR-0230's rule that an account carries no authority over a server
   stands.
4. **Nothing is published before consent.** A client writes a server to the
   account only after that server answers that the account is allowed.
5. **Withdrawal ends invites, not devices.** Turning access off ends every
   chain durably and removes the account's record. It revokes nothing and
   deletes no credential.

## Consequences

- A compromised account reaches only the servers whose owners allowed it.
- A server that does not answer eligibility cannot be added to an account.
- A changed account key needs the owner to allow it again.
- A standalone owner copies a code to the server.
- The boundary `paired device ↔ server owner` joins ADR-0011's table: a device
  admitted to a server cannot widen who else may be admitted by account.
