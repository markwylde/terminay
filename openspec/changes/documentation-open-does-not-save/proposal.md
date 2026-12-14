## Why

Opening a Markdown file in the Document view rewrites it on disk even though the
user changed nothing, so a repository shows unstaged changes after its docs are
only read (issue #1188). Opening the repository's own `AGENTS.md` is enough:
`*` bullets become `-`, hand-wrapped prose is joined, and a URL in an inline code
span is turned into a link, then autosaved.

The editor tells its owner which report is "the initial normalization", and that
one is already dropped. But MDXEditor keeps respelling the document after that
first report — its auto-link transform runs a moment later, nested code editors
write themselves back as they mount — and those reports arrive flagged as
ordinary changes, so they are saved as if typed.

## What Changes

- Opening a document may respell it in memory for display, but nothing the
  editor reports is saved until the user makes an editing gesture in it: typing,
  deleting, pasting, cutting, dropping, an editing shortcut, or operating an
  editing control (toolbar button, menu option, task checkbox).
- Placing the caret, scrolling, selecting, copying, or switching views
  (rich text / source / diff, or Document / Text) is not an editing gesture and
  saves nothing.
- Once the user has edited, the save writes the whole document as the editor
  holds it, including the respelling made on open. A document reloaded from disk
  into the editor is untouched again until the next edit.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `documentation-sidebar-and-editor`: "Reading a document never rewrites it"
  covers every respelling the editor makes on its own, not only the one it
  reports while parsing, and names what counts as an edit.

## Impact

- `src/components/file-viewer/documentationEditorChanges.ts` — the report
  filter gains an "edited" state, reset when a document is loaded.
- `src/components/file-viewer/DocumentationEditor.tsx` — listens for editing
  gestures on the editor root and tells the filter.
- Tests: `documentationEditorChanges.test.ts`, new
  `e2e/documentation-open-does-not-save.spec.ts`.
- No server, preload, or file-session change. No new dependency.
