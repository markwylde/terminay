## Why

A user who selects text in a terminal, then selects text in the terminal's note,
the Command Bar or a rename box and presses Ctrl+C or ⌘C, pastes the terminal's
text instead of what they just copied (issue #1466). The project tells its
active terminal to copy its selection for every copy in the page.

## What Changes

- A copy does not take the active terminal's selection when it comes from an
  input, textarea or editable element outside that terminal, or from another
  terminal view, or while text outside the terminal is selected.
- Copying in the terminal works as before.
- No layout or styling change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: which copies take the terminal selection.

## Impact

- `src/App.tsx`, `src/components/terminalClipboardInteraction.ts`.
- Tests: `e2e/terminal-copy-source.spec.ts`,
  `scripts/terminal-clipboard-interaction.test.mjs`.
- No protocol, server or stored data changes.
