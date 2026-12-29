## Why

On Apple Silicon, one Parakeet worker exit or model startup timeout makes every later dictation fail until the user runs setup again or restarts Terminay Server. An installed engine can still serve later dictation requests if the server starts a replacement worker.

## What Changes

- Keep a valid Parakeet installation available after a worker failure.
- Start a replacement worker on demand for a later dictation, with at most one startup attempt per request and one shared startup for concurrent requests.
- Return errors for requests affected by the failure so users can decide whether to dictate again.

## Capabilities

### New Capabilities

### Modified Capabilities

- `dictation` adds recovery behavior to Parakeet on-device execution.

## Impact

Terminay Server's Parakeet runtime and its worker lifecycle tests.
