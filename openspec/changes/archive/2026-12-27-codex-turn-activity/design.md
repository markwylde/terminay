## Context

A restart during a turn forced a single decode of a 1.5 GB journal. Separately, a fresh Codex TUI sent a root idle record before any journal existed. The fallback treated its foreground process as active indefinitely.

## Goals / Non-Goals

Recover open turns and show quiet prompts accurately. Preserve server-owned session binding and the existing terminal protocol. Do not fabricate sessions or infer turns from screen text.

## Decisions

- Fix replay in all-your-agents per ADR-0025. Stream complete records through the provider's reducer with one decoder and an offset. Reading just a suffix can miss a start before a long tool response. Pin the released library at 1.8.2. The release includes the replay fix and replaces the temporary 1.8.0 patch.
- Use the existing OSC 7501 parser for terminal fallback only. Match a root app to the host-observed executable on the same terminal. A lock without a journal lacks validated session metadata, so binding it as an agent would weaken the process and project boundary.

## Risks / Trade-offs

- A program can print arbitrary records → restrict the effect to its own terminal's fallback, drop stale state and preserve journal authority.
- A large history takes time to replay → read sequential chunks, discard transcript bodies and keep the watch open during catch-up.

## Migration Plan

No persisted state changes. The library upgrade and terminal fallback can be reverted independently.

## Open Questions

ADR-0182's blanket exclusion of reports from fallback needs partial supersession. Keep query handling unchanged.
