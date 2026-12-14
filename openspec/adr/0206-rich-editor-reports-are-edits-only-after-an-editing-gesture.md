# ADR-0206: The rich editor's reports are edits only after an editing gesture

Status: accepted
Date: 2026-12-14
Supersedes: none

## Context

The Documentation view's rich editor (MDXEditor) reports the whole document
whenever it re-exports it. It respells a document after loading it, on its own
and at no fixed time: the initial parse, an auto-link transform registered after
mount, code block editors writing themselves back, nested editors dispatching
updates from timeouts. Only the first of those is flagged as initial. Treating
the rest as edits rewrote files that were only opened (issue #1188).

## Decision

1. The rich view decides that the document has been edited from the user's
   input, not from the editor's reports: an editing gesture in the editor —
   an input event (`beforeinput`, `paste`, `cut`, `drop`), a key that edits
   where it is pressed, or a pointer press on an editing control.
2. Before that gesture no report is saved; each only updates what the editor is
   known to hold. After it, any report that changes the document is an edit,
   whatever the editor's own "initial" flag says, subject to the view-change
   rule.
3. Loading a document from disk into the editor returns it to unedited.
4. Elapsed time never decides whether a report is an edit.

## Consequences

- Any editor plugin may respell the document in memory without writing it.
- A new editing control or editor feature must be reachable by a recognised
  gesture, or its first change is not saved until the next gesture.
- The first edit saves the editor's spelling of the whole document.
