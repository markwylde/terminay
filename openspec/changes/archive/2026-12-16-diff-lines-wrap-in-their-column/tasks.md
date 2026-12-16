## 1. Row model

- [x] 1.1 Add `diffLineColumns`, `wrappedLineCount`, `diffRowColumns` and `diffRowOffsets` to `diffRows.ts`, and make `getVirtualDiffRange` search row offsets. Verify: `npm run test:file-viewer-diff` covers tabs, wide characters, wrap counts and ranges over rows of different heights.

## 2. Viewer

- [x] 2.1 Size each row from its wrapped line count and the measured cell width, place rows by offset, and grow a row the browser draws taller. Verify: `e2e/file-viewer-modes.spec.ts` "a diff with long lines…" passes in both layouts.
- [x] 2.2 Replace the Diff CSS with one rule set: rows fill the pane, code wraps, tokens for colours and font. Verify: the same e2e case finds no sideways scroll, every row the viewport's width, equal sides, and no overlapping rows; `npm run check:ui` does not rise.

## 3. Checks

- [x] 3.1 `npm run lint`, `npm run check:ui`, `npm run test:file-viewer-diff`, `npm run test:e2e -- e2e/file-viewer-modes.spec.ts`, and `openspec validate diff-lines-wrap-in-their-column --type change --strict` pass. Verify: each exits 0.
