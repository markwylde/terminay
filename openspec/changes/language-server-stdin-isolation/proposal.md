## Why

When a language server exits while edits are being sent, users in other projects can lose language features provided by the same extension. The language server's stdin can report an asynchronous write error that reaches the extension process's uncaught exception handler.

## What Changes

- Contain language-server stdin errors within the affected language session.
- Keep the child lifecycle responsible for reporting the session's exit and settling its pending requests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform` gains an isolation guarantee for language-server stdin errors.

## Impact

The server-core language-session runtime and its unit tests change.
