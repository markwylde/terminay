## Context

The two built-in runtimes return fixed arrays cached for an entire extension activation. ChatGPT login is already handled by the CLI but the token copy menu reads vault metadata only. A device login lives in a bot volume.

## Goals / Non-Goals

Load current native choices on the Agent tab and make an explicit ChatGPT copy possible. Keep token, custom provider, Claude login and host account behaviour intact. Do not sign in, refresh credentials or start an inference turn to list models.

## Decisions

- The extension opts into host-owned discovery. Its runtime still participates in availability checks. The host reads Codex debug models JSON or Claude Code's stream initialization reply. Restrict output, time and accepted fields. Resolve in a running signed-in bot or use an offline temporary container from the local image for bundled choices. Never start a stopped bot to populate the picker. Keep lookup separate from dashboard reads. Share discovery across the picker, new selections and background work.
- The credentials operation rechecks bot identities and the source selection. A fixed helper runs in a local container without network, with the source home read-only and destination home writable. Only the helper handles the login. Reject links and malformed input, check a private staged copy offline with Codex and replace the destination file atomically with mode 0600. Only then select the sign-in.
- Use the shared choice and menu components. Confirm copying because it grants the destination account access and can replace its login.

## Risks / Trade-offs

- CLI output may change. Bound reads, keep Default usable and allow another lookup. A saved model outside the list must not block other settings.
- Codex can rotate refresh tokens. A one-time copy can require another sign-in. Explain this before copying and keep independent browser sign-in available.
- ADR-0091 needs a narrow exception for explicit Codex transfers. No credentials may travel via the renderer, extension or server.
