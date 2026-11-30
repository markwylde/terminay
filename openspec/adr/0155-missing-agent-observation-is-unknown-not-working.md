# ADR-0155: Missing agent observation is shown as unknown, not guessed as working

Status: accepted
Date: 2026-11-29

## Context

An idle agent CLI holds its terminal's foreground, so without agent observation the terminal fallback read it as working. A process name may not be used to tell them apart.

## Decision

1. While an enabled harness is not live, a terminal whose only evidence is a quiet running command is unknown.
2. Unknown is a projection over unchanged evidence. Entering and leaving it reports nothing, and close protection is untouched.
3. It is carried as an additive mark on idle, so a client that does not know it shows idle.

## Consequences

- Quiet commands read as unknown until every enabled harness is live.
- Surfaces need a neutral indicator beside the working, finished and attention ones.
