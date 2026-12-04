## Context

`electron/main.ts` keeps one `terminalZoomLevel` (-5..10) for the app. View › Zoom in / Zoom out / Reset zoom change it and broadcast `terminal.zoom` to every window; a window also gets the current level when it subscribes to host events. It is not persisted. In the renderer, `subscribeTerminalZoom()` (`src/host/nativeEvents.ts`) delivers it. Each `TerminalPanel` adds the level in px to its configured xterm font size; `DocumentationEditor` turns it into a `--documentation-zoom` scale with `resolveTerminalZoomScale()`. Bot chat ignores it: `.bots-ui` sets 13px, `.bots-tx` 13.5px, and the chat stylesheets use fixed `px` sizes and design-system size tokens (`--tds-size-*`, in rem).

The change is renderer-only presentation. It crosses no host, server, or security boundary: `terminal.zoom` keeps its shape, and the renderer only reads it.

## Goals / Non-Goals

**Goals:**
- One shared content zoom value, step and reset across terminals, Documentation and bot chat.
- Bot transcript, thread messages and composer text scale; chrome does not.
- One per-window store that publishes the scale to CSS, so a CSS surface opts in with stylesheet changes alone.

**Non-Goals:**
- Persisting the level across restarts (terminals do not today).
- Whole-window Electron zoom.
- Changing how workspace terminals apply the level (they keep their own per-panel subscription and add 1px per step to their configured size).
- Opting in the file viewer code editor, HTML/markdown preview, forge (PR/issue) views, or the bot Shell terminal — follow-ups.
- Phone/browser hosts: they receive no `terminal.zoom`, so the scale stays 1.

## Decisions

1. **A root CSS custom property, `--content-zoom`.** `src/host/contentZoom.ts` subscribes to `terminal.zoom` once per window, keeps the level, writes `resolveTerminalZoomScale(level)` to `document.documentElement.style` as `--content-zoom`, and only then notifies listeners. `useContentZoomLevel()` (`useSyncExternalStore`) exposes the level to React. Writing the variable before notifying means a layout effect that runs on the new level measures the new size. `mountSessionWorkspace` in `src/web/main.tsx` starts it; the Desktop, server and direct-browser entries all mount through it. *Alternative:* each surface subscribes and sets its own variable (today's Documentation pattern) — duplicates subscriptions and lets surfaces drift; rejected per the issue.
2. **Surfaces opt in by multiplying their text sizes.** A scaled base is set where text is inherited — `.bots-tx` (transcripts in Chat, threads and Sessions, 13.5px) and the composer textarea — and every descendant rule with its own `px` size becomes `calc(<base>px * var(--content-zoom, 1))`. Shared classes also used outside chat (`.bots-note`, `.bots-lab`) are scaled only inside chat content. Rules with `font-size: inherit` stay as they are, so nothing is multiplied twice. Inside `.bots-msgs`, `.bots-thread__body` and `.bots-tx` the design-system size tokens are restated times the zoom (`--tds-size-small: calc(0.75rem * var(--content-zoom, 1))`, likewise body, title and head), so package components there (ask prompts, start failures) scale without changing the package. The restated values must follow the package's if it changes them. The fallback `1` keeps every surface at its design size when nothing publishes the scale. *Alternative:* convert descendants to `em` — more churn and compounding sizes; rejected. *Alternative:* CSS `zoom`/`transform` — breaks layout, hit-testing, scroll measurement and inline image sizing; rejected.
3. **Chat content scope.** Opted in: transcript text in Chat and in Sessions (they share `BotTranscript` and its rules), markdown and code, thoughts, tools, plans, ask prompts, message actions, times, unread and history markers, attachments and audio rows, the thread panel body, and the composer textarea, image size and choice text. Fixed: the bot header, `.bots-thread__head`, the composer's row of hints and buttons, the error banner between the transcript and the composer (`.bots-chat-error`), generic `.bots-btn`, tab bars, the status bar. Icons and avatars stay fixed; only text grows.
4. **Reading width scales.** `.bots-tx` and the composer form's `max-width: 820px` become `calc(820px * var(--content-zoom, 1))`, so the composer stays aligned with the transcript, matching Documentation's reading column, so a line holds the same words at any zoom. It still cannot exceed its pane.
5. **Documentation reads the root scale.** `DocumentationEditor` drops its subscription and `fileViewer.css` uses `var(--content-zoom, 1)`. Behaviour is unchanged; `e2e/documentation-zoom.spec.ts` guards it.
6. **Composer refit.** `useFitTextarea` refits when `useContentZoomLevel()` changes.
7. **Scroll position.** The transcript's existing stick-to-bottom logic is unchanged; this change makes no claim about it beyond the E2E still reading the latest reply after zoom.

## Risks / Trade-offs

- [A content rule is missed and stays fixed] → the E2E asserts message, markdown reply, thread and composer sizes; screenshots at 0 and +3 are reviewed.
- [A chrome rule is accidentally opted in] → the E2E asserts the bot header button, home tab and status bar keep their size, and that the status bar is visible.
- [Fixed boxes clip text at high levels (+10 is 1.77x): file chips `height: 64px`, `.bots-action min-height: 22px`] → min-heights grow with content; chips truncate their name with ellipsis by design. Accepted.
- [Store starts after first paint] → the variable defaults to 1 and the host replays the current level on subscribe, so a window opened while zoomed corrects on its first event.

## Migration Plan

Renderer-only; ships with the next build. Rollback is a revert.

## Open Questions

None. In-force ADRs reviewed: ADR-0156 (shared UI from one package) — the store lives in the app, not the design system, because the zoom level is host state; chat redefines package size tokens locally instead of changing the package.
