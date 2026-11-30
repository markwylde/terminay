## Why

The same file is "1.0 MB" in the status bar, "1.0 MiB" in a bot's files and "1 MB" nowhere. Ages read "Just now", "3 minutes ago", "3 min ago" and "3d" depending on the screen. Deleting something asks through the browser's own dialog, which looks like no part of Terminay, names nothing, and puts "OK" on the button.

## What Changes

- The design system's root wraps the whole workspace window, so any screen can use its parts. Screens not yet built from them look as they did.
- Sizes, ages and durations on every screen come from the shared formatters: "1 MB", "now", "3m", "2d ago", "12 Oct", "4m 12s".
- Every confirmation is the shared dialog: the title names the thing, the body says what is lost, the button carries the verb, and focus starts on Cancel. No product screen opens a browser dialog.
- A failed clean-worktree sweep reports in the file explorer's error banner instead of a browser alert.

## Capabilities

### New Capabilities

### Modified Capabilities
- `design-system`: product screens use the shared formatters and the shared confirmation, and the root wraps the workspace window.

## Impact

- `src/web/main.tsx`, `src/index.css`, `turbo.json`; about 30 screens' formatter calls; five files' confirmations; `e2e/support/dialogs.ts`.
- Visible wording of sizes, ages and durations changes on most screens.
- `scripts/ui-adherence/counts.json`: browser dialogs fall from 11 to 0.
