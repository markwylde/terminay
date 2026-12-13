## Why

A project's colour is drawn as a small round swatch before its name: in the compact chrome row, the compact switcher's header, its search results and Needs-you list, and the wide project switcher. A status dot is the same shape and size. A project coloured green therefore shows a green dot beside its name, which reads as "finished" while its terminals are working and their own dots are amber. A user saw exactly this on a phone and took it for a status bug.

## What Changes

- A project's colour mark is a small rounded square, the shape of the project's tile in the switcher rail, wherever it appears beside a project name. Round marks are left to status.
- A design-system token, `--tds-radius-mark`, sets the corner of that square, so the swatches share one shape without a raw radius.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: a project's colour mark is never drawn as a dot.

## Impact

- `packages/design-system/src/styles.css`: one radius token.
- `src/App.css`: the compact breadcrumb swatch and the project switcher button and menu swatches.
- `src/workspace/CompactSwitcher.css`: the compact drawer swatch.
- No behaviour, data or protocol change.
