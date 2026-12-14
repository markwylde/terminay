## Context

`DocumentationEditor` routes every MDXEditor `onChange(markdown, initial)`
through `createDocumentationEditorChanges().reported()`. It drops the report
flagged `initial` and, inside a view-toggle click, a report that parses to the
same document. Everything else is treated as an edit, put into the panel draft
(`onChange`) and handed to `DocumentationAutosaveController.changed`, which
saves it after one second.

MDXEditor's `initial` flag is true only until the first Lexical update after
load. Several plugins update the document after that on their own:

- the link plugin's auto-link transform, registered by a React child after
  mount, wraps a URL it finds in text — including inside an inline code span —
  in a link;
- a fenced code block's CodeMirror editor writes its code back on every view
  update, and loads its language asynchronously;
- the image, table, and nested editors dispatch `NESTED_EDITOR_UPDATED_COMMAND`
  from timeouts.

Each of these re-exports the document in the editor's spelling with
`initial === false`. Reproduced with the repository's own `AGENTS.md`: the
initial report is dropped, the auto-link report arrives next and is saved, so
the file is rewritten (`*` bullets, joined prose, linked code URL) with no user
input. The issue's rule (markwylde): reformat in memory on open, write only
after the user edits; switching views without editing must not save.

Boundaries: the change is renderer-only, inside the file viewer's rich view. It
does not touch the panel's file session, the folder-scoped file authority
(ADR-0064), preload, or Electron.

## Goals / Non-Goals

**Goals:**

- No report is saved before the user's first editing gesture in the editor.
- The first edit saves the whole document as the editor holds it, respelling
  included (accepted by the issue).
- Whether a report is an edit never depends on elapsed time.
- Keep the existing view-change rule after the first edit.

**Non-Goals:**

- Making MDXEditor's serializer lossless, or stopping auto-link from linking
  code spans. The respelling is accepted once the user edits.
- Changing autosave timing, conflict handling, or the Text/HEX views.

## Decisions

### Decide edits by the user's gesture, not by the editor's reports

The filter gains an `edited` state. Until the user makes an editing gesture,
every report only updates what the editor is known to hold (`current`) and is
not returned as an edit. After the gesture, a report that differs from
`current` is an edit whatever its `initial` flag: MDXEditor keeps `initial`
true until the first Lexical update after load, so on a document whose plugins
made no update yet the user's first change arrives flagged initial and may be
the only report it makes. The view-change rule (a respelling inside a view
toggle's click is not an edit) still applies after the gesture.
`loaded(markdown)` — a document from disk put into the editor — resets
`edited`, so a reload's own respelling is not saved either.

Alternatives considered:

- *Only fix the auto-link trigger* (disable auto-link, or skip code spans).
  Fixes this file, not the class: CodeMirror write-backs, nested editors, and a
  future plugin can respell after load the same way.
- *Compare reports structurally with the opened document* (as the view-change
  rule does). Auto-link changes the document's structure (code → link), so a
  structural comparison still calls it an edit.
- *Ignore reports for a time window after opening.* Time-based, racy under load,
  and would swallow a fast first edit — the existing spec already forbids
  timing-based classification for view changes.

### What counts as an editing gesture

Pure classifiers in `documentationEditorChanges.ts`, unit-tested without a DOM,
decide from the event and its target:

- **Input events** — native `beforeinput` on the editor root (React's
  `onBeforeInput` is not the native event), and `paste`, `cut`, `drop`: every
  text change in the contenteditable, CodeMirror, and inputs, including
  context-menu and spell-check changes that have no key.
- **Keys** (`keydown`):
  - where text is edited (contenteditable, text input, textarea), every key
    except a modifier or lock key, Escape, a function key, a navigation key
    (Alt+Up/Down excepted: it moves a line in CodeMirror), and the Ctrl/Cmd
    shortcuts that only copy, select all, find, save, close, print, zoom, or
    switch tabs. Listing what does not edit, rather than what does, keeps
    Lexical's and CodeMirror's own keymaps (delete word or line, move line,
    toggle comment) counted. A shortcut is matched by its physical key
    (`event.code`) when the layout's character is not ASCII, as both editors
    do;
  - on an editing control, Space or Enter;
  - never from the view toggles, the panel's status bar, or the preview. In
    CodeMirror's search panel only Enter in the replace field edits.
- **Pointer** (`pointerdown`, which precedes Radix Select's pointer-up choice
  and Lexical's checklist click): on an editing control — `button`,
  `[role=button]`, `[role=menuitem*]`, `[role=option]`, `[role=switch]`,
  checkbox/radio/select inputs, an image resize handle — or on a task list item
  itself (`li[role=checkbox]` as the event target: Lexical toggles only when
  the item, not its text, is hit), or on the search panel's replace and
  replace-all buttons. Not on text, view toggles, the search panel's other
  controls, the status bar, or the preview.

MDXEditor renders its popups (block type menu, link/image/frontmatter dialogs,
table menus) into a container on `document.body`, outside the editor root.
Key, pointer, paste, cut, and drop are therefore read with React capture
handlers on the root, which React delivers through portals; `beforeinput` is a
native capture listener on the root, which covers the contenteditable and
CodeMirror where key-less input happens. Typing in a portaled dialog field is
seen by its `keydown`.

A gesture that ends up changing nothing (opening a toolbar menu and
dismissing it) still marks the document edited; the next report, possibly a
respelling, is then saved. That errs towards saving after a deliberate
interaction with an editing control, never before one.

## Risks / Trade-offs

- [An editing path no listed event sees, e.g. a plugin that edits on a gesture
  not listed, or key-less input inside a portaled dialog field] → the edit's
  report is dropped until the next gesture, and the edit is in the editor but
  unsaved. Mitigation: every MDXEditor editing path goes through keyboard,
  input events, or a control under a pointer; the classifiers are unit-tested,
  and e2e drives typing, a task checkbox, and a portaled block-type menu
  option as the first gesture.
- [A non-editing gesture marks the document edited] → a later respelling is
  saved. Accepted: only after a deliberate interaction with an editing control
  or key, per the issue's rule.
- [Lexical's first user update carries `initial === true` when no update
  happened since load] → after a gesture `initial` is ignored, so that edit is
  saved.

## Open Questions

- None. ADR-0064 (rich editing is a view over the panel's own session),
  ADR-0169 (zoom shortcuts reach Documentation tabs; they are not editing
  gestures), and ADR-0197 (the preview acts only on a gesture made in it; the
  preview is excluded from editing gestures) are unaffected.
