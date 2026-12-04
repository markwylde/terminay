## Why

Cmd/Ctrl `+` / `-` / `0` make terminal text bigger or smaller, but the Bots chat screen stays at one fixed size: there is no way to read a long bot reply in larger text or fit more of it on screen. Zooming the whole Electron window is not the answer, because it also blows up the sidebar, tab bars, toolbar buttons and status bar (issue #825).

## What Changes

- The existing app-wide zoom level (View › Zoom in / Zoom out / Reset zoom, -5..10, broadcast as `terminal.zoom`) becomes one shared **content zoom**. Its value, step and reset are unchanged.
- The workspace UI publishes that level once per window, at the document root, as a `--content-zoom` scale (the proportion one step adds to a default 13px terminal), so CSS surfaces stop subscribing on their own. Workspace terminals keep adding 1px per step to their configured size.
- Bot chat opts in: transcripts (Chat and Sessions), thread panel messages and the composer (message text, markdown, code blocks, tool and plan rows, ask prompts, action rows, timestamps, attachments, the reply box) size their text from `--content-zoom`, and the transcript's reading width scales with it, as Documentation's does.
- The Documentation editor reads the same root scale rather than its own subscription; its behaviour does not change.
- Chrome never opts in: the sidebar, tab bars, the bot header (name, status, Disable bot / Chat / Configure), the thread panel title row, the composer's buttons and hints, and the status bar keep their size.
- The auto-growing composer refits its height when the zoom level changes.
- Panels are never scaled with CSS `zoom` or `transform`.
- Follow-ups (not in this change): the file viewer's code editor, the HTML/markdown preview, the pull request and issue views, and the bot Shell terminal (its own xterm).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: Zoom In / Zoom Out / Reset Zoom change content text (terminals, Documentation, bot chat), not only terminals and Documentation; the chrome stays fixed.
- `terminay-bots`: bot chat text and the composer follow content zoom.

## Impact

- `src/host/` — a content-zoom store that subscribes to `terminal.zoom` once and writes `--content-zoom` on the root element.
- `src/web/main.tsx` (`mountSessionWorkspace`, which every renderer entry mounts through) — starts that store.
- `src/components/file-viewer/DocumentationEditor.tsx`, `fileViewer.css` — read the root scale.
- `src/workspace/bots/botPanels.css`, `useFitTextarea.ts` — opt chat content in; refit the composer.
- `openspec/adr/0169-*` and the ADR index.
- `e2e/bots.spec.ts` — chat text and composer scale, chrome does not.
- No protocol, server, preload or Electron main-process changes: `terminal.zoom` keeps its shape and its app-wide, non-persisted lifetime.
