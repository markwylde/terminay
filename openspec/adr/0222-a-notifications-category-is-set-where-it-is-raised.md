# ADR-0222: A notification's category is set where it is raised, and a sender may choose only from its own

Status: accepted
Date: 2026-12-19

## Context

Every surface chose its own mark for a notification from its kind, so one notification looked different in two places and some said nothing about their subject. Processes also send notifications with text of their own (ADR-0061).

## Decision

1. **Every notification carries one category, set where it is raised:** by the server's notification manager for a published record, and by the window for a client-local one (ADR-0203). Surfaces draw it and do not work it out.
2. **A process may choose info, success, warning, error, run-passed or run-failed for a notification it sends.** Agent, bot, terminal, update and file are Terminay's own and are refused from a sender.
3. **A client that meets no category, or one it does not know, derives it from the kind and then uses info.** A category never makes a record invalid.

## Alternatives rejected

- **Each client maps kind to icon.** Sent notifications have one kind, so they could never differ, and every new surface would repeat the map.
- **Letting a sender use any category.** A process could dress its text as Terminay's own update or bot message.

## Consequences

- A new kind of notification must choose a category before it can be drawn.
- Adding a category changes the server, the shared row and design rule 65 together.
