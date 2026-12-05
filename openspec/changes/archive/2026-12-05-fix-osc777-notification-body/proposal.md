## Why

A notification whose body starts with a semicolon loses its body entirely: a terminal that emits `OSC 777;notify;done;; 3 warnings` shows only the title, because the server decoder treats the empty third field as "no body" instead of the start of the remainder. Ordinary bodies that contain semicolons, such as `done; 3 warnings`, already arrive intact. The desktop observer kept in step with the server decoder still takes only the third field, so it truncates any body after its first semicolon and would reintroduce the reported bug if it were wired up.

## What Changes

- Both OSC 777 decoders take the body as the whole remainder after the title, `parts.slice(2).join(';')`, so leading, middle and trailing semicolons survive.
- A notification with no remainder still has no body; an empty third field followed by text is part of the body, not the absence of one.
- The desktop decoder omits an empty title or body, matching the server decoder's shape.
- Add regression coverage in both decoders and state the body-preservation contract in the terminal-activity-signals spec.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-activity-signals`: the `OSC 777;notify;<title>;<body>` notification requirement now states that the body is the whole remainder after the title and keeps its semicolons.

## Impact

- `electron/terminalSignalParser.ts` — `OSC 777` payload decoding.
- `packages/server-core/src/activity/parser.ts` — `decodeOsc777` remainder handling.
- Tests: `scripts/terminal-signal-parser.test.mjs`,
  `packages/server-core/test/activity-parser.test.mjs`.
- No protocol, persistence, or dependency changes.
