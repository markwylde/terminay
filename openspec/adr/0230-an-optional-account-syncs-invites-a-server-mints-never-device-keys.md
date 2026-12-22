# ADR-0230: An optional account syncs invites a server mints, never device keys

Status: accepted, supersedes ADR-0013 in part
Date: 2026-12-22
Supersedes: ADR-0013 in part

## Context

ADR-0013 made explicit approval of a match code the only way a device is first
admitted. That is right for a stranger's device and tedious for a person's own
third one. People asked to sign in and find their servers, without giving any
hosted service the means to open a terminal, and without an account becoming
necessary.

This record narrows ADR-0013's second decision. The rest of ADR-0013
stands. It also adds two boundaries to the model of ADR-0011, which asks for
that before one ships.

## Decision

1. **An account is optional and carries no authority over a server.** It is
   never required, prompted for, or used by a server to decide who may connect.
   A server knows only devices and the invites it minted.
2. **What syncs is an invite, not an identity.** A device private key never
   leaves its device. An invite is minted by the server at an administrator's
   request, is single-use, expires, and admits exactly one device that brings a
   key of its own.
3. **An invite is a second way to authorize first pairing.** It replaces the
   match code only. The host still authenticates its transport against a pinned
   key before the invite is proved for enrolment, on the same data channel, and
   the proof binds the new device's key.
4. **Hosted services hold ciphertext they cannot open.** Records are encrypted
   on a device under a key the identity provider delivers end to end. Neither
   the provider's server, the record store, nor the relay can derive it.
5. **Revoking a device ends every outstanding invite on that server.** Only a
   person turning sync on again creates more.
6. **A changed account key is a trust decision.** No device encrypts an invite
   under a new account key until its user confirms.

7. **These boundaries join ADR-0011's table.**

| Boundary | Protected assets | Required invariant |
| --- | --- | --- |
| client host ↔ identity provider | account key, refresh token, sign-in return | the key is delivered end to end to a key made for that one sign-in and verified before use; a return needs the verifier and state held by the client; Desktop does not take its provider from a hosted service in production |
| client host ↔ account record store | server invites, server names and origins | the store is untrusted for confidentiality and integrity; records are authenticated ciphertext of one size under opaque ids; replay or deletion can cause only denial of service |

## Consequences

- An account compromise that includes the account key can admit a device to each
  synced server. Joining is announced on every connected client, and sync is
  chosen per server, so the user decides what is exposed to that risk.
- The account key and an invite key are credentials: they stay out of
  renderers, session frames of other origins, logs, URLs a server receives, and
  plaintext storage.
- A new client host can support sync only if it can hold the account key in
  memory or in operating-system protected storage.
- Identity-provider features needed here are added there as general features.
