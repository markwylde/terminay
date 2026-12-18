## 1. Restore a checkpoint onto a blank emulator

- [x] 1.1 Add `src/components/terminalCheckpointRestore.ts`: `restoreTerminalCheckpoint(terminal, { bytes, cols, rows })` writes `CAN`, `RIS`, `CSI ?25 h` and waits for them to be parsed, resizes to the checkpoint grid, then writes the checkpoint and resolves once it is parsed. Verified by 2.1–2.3
- [x] 1.2 In `src/components/TerminalPanel.tsx`, the render queue's `checkpoint` branch calls the helper on every attach, replacing `if (recovery) terminal.clear()`, the resize and the write; remove `writeTerminalPresentation` if nothing else uses it. Verified by 2.4 and the renderer typecheck in 3.1

## 2. Tests

- [x] 2.1 Add `src/components/terminalCheckpointRestore.test.ts` (load `@xterm/headless` and `@xterm/addon-serialize` through `createRequire`). For an emulator showing an older screen, given a checkpoint of a different screen: the old `clear()` preparation and no preparation both leave a screen that differs from the source (the bug reproduced); the helper leaves serialized state equal to the source's. Verified by the bounded run in 2.3
- [x] 2.2 Cover, each asserting serialized state equals the source: a checkpoint at a different grid; an old display on the alternate screen with a normal-screen checkpoint; old scrollback, SGR attributes, scroll region and mouse tracking replaced; a hidden cursor made visible by a visible-cursor checkpoint; an old stream cut mid-CSI, mid-OSC and mid-DCS; output still queued in the emulator before restoration; and plain output after restoration continuing from the restored screen. Mark the tests `// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into`. Verified by 2.3
- [x] 2.3 Add the test file to `test:workspace-models` in `package.json` and run `timeout 300 node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/components/terminalCheckpointRestore.test.ts`. All pass (11). With the preparation sequence emptied, the ten restore tests fail and the reproduction still passes
- [x] 2.4 In `scripts/terminal-panel-context.test.mjs`, assert the `checkpoint` branch calls `restoreTerminalCheckpoint` unconditionally, that no `terminal.clear()` remains gated on `recovery`, and that the `output` branch does not prepare the emulator. Verified by `timeout 600 node --test --test-force-exit --test-timeout=120000 scripts/terminal-panel-context.test.mjs` after `npm run build:workspaces`: 16 pass

## 3. Verification and spec sync

- [x] 3.1 Renderer typecheck (`npx tsc --noEmit -p tsconfig.json`) and `npx biome check` on the touched files pass (formatting differences in `TerminalPanel.tsx` and `terminal-panel-context.test.mjs` predate this change and are left alone)
- [ ] 3.2 Sync the delta into `openspec/specs/terminal-stream-congestion-and-recovery/spec.md` and archive the change in this pull request; `node scripts/spec-coverage.mjs` and `openspec validate --all` pass
- [ ] 3.3 Pull request CI statuses all `success` or `skipped`
