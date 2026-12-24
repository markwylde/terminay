## Why

An SSE trigger on a quiet stream stops for good (#1453). The source gets five
retries, and the count is cleared only when an event is accepted. A stream that
connects, stays quiet and is closed by a proxy's idle timeout counts as another
failure each time, so after about six closes the trigger is failed, never
reconnects and misses later events.

## What Changes

- A stream that reported *connected* and stayed open for at least 10 seconds
  starts a new retry budget when it later ends.
- Runs that never connect, or that drop within 10 seconds of connecting, still
  count against the five retries.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds the retry budget of an event stream source.

## Impact

`triggers.ts` and `sourceRunner.ts` in `packages/server-core/src/botService/`, and
their tests. No protocol,
storage or UI change.
