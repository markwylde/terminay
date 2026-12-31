## Why

Shell settings shows discovered shells but offers only Copy. People cannot try a discovered shell from that page, and the default selector does not explain how to make a discovery eligible.

## What Changes

- Show **Use once** and **Copy to custom profile** on discovered rows, following the desktop and mobile mockups in #1755.
- Launch one terminal in the active project on the server shown in Settings. Explain how to enable **Use once** when the active project belongs to another server, is absent, or is waiting for its start choice.
- Explain the copy step beside **Default shell profile**. Saving the copy creates an independent custom profile eligible for the default selectors.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `shell-profiles-and-terminal-launch` gains a Shell settings launch action, availability guidance, and a durable-default hint.

## Impact

Shared Shell settings, server-scoped renderer composition, and Docker E2E tests.
