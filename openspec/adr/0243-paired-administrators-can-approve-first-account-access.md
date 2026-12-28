# ADR-0243: Paired administrators can approve first account access

Status: accepted, supersedes ADR-0238 in part
Date: 2026-12-28
Supersedes: ADR-0238 in part

## Context

ADR-0238 prevents a sign-in or pairing from silently authorising future devices.
Decision 1 also requires the grant to originate on the server machine.
[ADR-0120](./0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md)
already allows a remote administrator to approve devices. ADR-0146 recognises
that an ordinary paired administrator can run a shell as the server account.
Requiring that administrator to copy a command into that shell offers little
additional assurance. The lasting effect of allowing an account still merits
a separate decision.

## Decision

Replace the restriction on who can give the first approval in ADR-0238
decision 1. For account access a paired server administrator may act for
the owner only while the server has no decision and no revocation hold.
A dedicated operation requires a fresh ticket for that device on that peer
and the per-server account proof. The server checks and saves the decision
together. Only local administration can override a refusal, replace the
account or turn access off.

Desktop asks in its own trusted dialog on Add or after manual pairing,
identifying the server and account. Sign-in, pairing, reconnect, status and
invite operations never imply approval. The rest of ADR-0238 stands, including
enforcement on every invite and no upload before consent. This preserves
its supersession of ADR-0231's unconditional publication rule.

## Consequences

An administrator can complete setup from Desktop without a shell. An
administrator using a modified client can also make this decision. A client
dialog cannot prove human presence to the server. Treat pairing an
administrator as delegating this ability and use the server's explicit
manual-only setting to withhold it. Existing operator tools remain available.
