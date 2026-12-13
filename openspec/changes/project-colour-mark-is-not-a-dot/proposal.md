## Why

A project's colour is drawn as a small round swatch before its name: in the compact chrome row, the compact switcher's header, its search results and Needs-you list, and the wide project switcher. A status dot is the same shape and size. A project coloured green therefore shows a green dot beside its name, which reads as "finished" while its terminals are working and their own dots are amber. A user saw exactly this on a phone and took it for a status bug.

## What Changes

- The compact chrome row and the compact switcher's header drop the colour mark: the band and the selected rail tile already show the project's colour.
- Where a mark is still needed (switcher search results and Needs-you list, the wide overflow switcher), it is a small rounded square, the shape of the project's rail tile. Round marks are left to status.
- A design-system token, `--tds-radius-mark`, sets the corner of that square, so the swatches share one shape without a raw radius.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `workspace-and-project-tabs`: a project's colour is never drawn as a dot; the compact title block and switcher header carry no colour mark.

## Impact

- `packages/design-system/src/styles.css`: one radius token.
- `src/workspace/CompactChromeRow.tsx`, `src/workspace/CompactSwitcher.tsx`: the chrome row and switcher header lose their mark.
- `src/App.css`: the project switcher button and menu swatches.
- `src/workspace/CompactSwitcher.css`: the compact drawer swatch.
- No behaviour, data or protocol change.
