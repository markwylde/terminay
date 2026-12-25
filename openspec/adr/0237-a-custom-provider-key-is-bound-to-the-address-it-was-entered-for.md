# ADR-0237: A custom provider key is bound to the address it was entered for

Status: accepted
Date: 2026-12-25

## Context

Bots may use any Anthropic- or OpenAI-compatible endpoint. The address is user text, and both the
server (to list models) and the agent send the key to it. A client is untrusted at this boundary
(ADR-0011).

## Decision

The vault entry holding a custom provider key is named after its normalised Base URL. The server
takes no address with a request that uses a saved key: it reads the address from the bot, and an
address with no entry has no key. Outbound requests with the key refuse redirects. This follows
ADR-0165 for forge credentials.

## Consequences

- Changing the address means entering the key again.
- Plain `http` is allowed, so a provider on a private network works; the user chooses that exposure.
