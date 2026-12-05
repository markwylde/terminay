## Context

Terminal output is decoded twice. `packages/server-core/src/activity/parser.ts`
is the server-side decoder that produces activity signals, and its
`decodeOsc777` already keeps semicolons inside a non-empty body
(`parts.slice(2).join(';')`) but drops the body when the third field is empty.
`electron/terminalSignalParser.ts` is the desktop observer with the same OSC 777
handler, but it takes `parts[2]` only. Nothing in the app imports the desktop
parser today; only `scripts/terminal-signal-parser.test.mjs` does, while the
server path is the one that produces notifications in the running product. The
two decoders were deliberately kept in step by the OSC 9 fix in ADR-reviewed
change `osc9-subcommands-are-not-notifications`, so this change follows that
precedent rather than deleting the observer.

Reproductions on unchanged code:

- The server decoder returns `{ kind: 'notification', title: 'Title' }` for
  `OSC 777;notify;Title;; 3 warnings`, dropping a body that starts with `;`.
- The desktop decoder returns `{ kind: 'notification', title: 'Title', body: '3 warnings' }`
  for `OSC 777;notify;Title;3 warnings;2 skipped`, dropping `;2 skipped`.

The change stays inside parsers that treat terminal output as untrusted data;
it crosses no process, protocol or security boundary.

## Goals / Non-Goals

**Goals:**

- An `OSC 777` body is the whole remainder after the title, so leading, middle
  and trailing semicolons survive in both decoders.
- A notification with no remainder has no body, and both decoders return the
  same shape.
- The desktop decoder matches the server decoder for this payload.

**Non-Goals:**

- Supporting semicolons in the title; the title still ends at the second
  semicolon.
- Sharing one decoder between desktop and server, or deleting the unused
  desktop observer.
- Changing when a notification raises attention.

## Decisions

- **Split off the first two fields, then rejoin the rest.** The payload is
  `notify;<title>;<body>`, so `parts.slice(2).join(';')` preserves the body
  verbatim, including a body that begins with `;`. Alternative considered:
  escaping semicolons before parsing, rejected because no sender emits escapes
  and it would alter ordinary text.
- **Omit an empty title or body instead of emitting an empty string.** This is
  the server decoder's existing shape, so the desktop decoder mirrors it and
  both produce one notification shape for the same bytes.
- **Fix the server edge case as well as the desktop truncation.** The spec's
  "whole remainder" rule would otherwise be false for `notify;Title;;x`, and a
  scenario would pass only by narrowing the requirement.

## Risks / Trade-offs

- [`notify;Title` now yields no `body` key in either decoder, while the desktop
  previously produced `body: ''`] → Notification consumers treat a missing or
  empty body the same, and no code imports the desktop decoder.
- [A body that is exactly `;` now yields `body: ';'` instead of no body] → That
  is the remainder the sender emitted, and attention behaviour is unchanged.

## Migration Plan

None. Parser-only; no stored state.

## Open Questions

None.
