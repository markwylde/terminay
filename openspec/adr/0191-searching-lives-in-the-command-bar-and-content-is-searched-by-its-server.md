# ADR-0191: Searching lives in the Command Bar, and content is searched by its server

Status: accepted
Date: 2026-12-09

## Context

People wanted to find an old bot message (issue #998). The obvious fix, a search box in the Bots tab, would start a pattern of one search box per screen, each with its own behaviour, and a client-side search would have to pull a bot's whole history into the renderer, which is bounded by design and may be a phone on a slow link. The Command Bar already finds commands, macros, workflows and places, and Terminay Server already holds every bot's message log (ADR-0093).

## Decision

1. **One place to search.** Finding something in Terminay is done from the Command Bar. A screen does not add a search box of its own for content the Command Bar can find; filtering a list already on screen stays with that list. Design-system rule 64 states this.
2. **Content is searched where it lives.** Content a client does not already hold, such as bot messages, is searched by the server that owns it through one bounded, paginated, capability-gated query, and the Command Bar lists the matches in their own group after commands and places. A client never loads a whole history to search it.
3. **Navigation ranks first.** Content results sit in their own group after every place group, start only after a short pause and two characters, and never delay or reorder commands and places.

## Consequences

- New searchable content adds a server query and a Command Bar group, not a screen search box.
- Each such query needs its own capability, bounds and cursor rules, and a client must cope with servers that lack it.
- The Command Bar mixes synchronous local results with asynchronous server results; asynchronous groups render below and may arrive later.
