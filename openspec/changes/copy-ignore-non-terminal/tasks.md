## 1. Reproduce

- [x] 1.1 Add `e2e/terminal-copy-source.spec.ts`, tagged `// @covers
  terminal-workspace: Copying elsewhere leaves the terminal selection off the clipboard`: select terminal
  output, then copy from the note and from the Command Bar with the app's
  clipboard write held back; verify with `npm run test:e2e --
  e2e/terminal-copy-source.spec.ts` that both fail on unchanged code with the
  terminal text on the clipboard.

## 2. Fix

- [x] 2.1 Add `isTerminalCopySource` to
  `src/components/terminalClipboardInteraction.ts` and cover its cases in
  `scripts/terminal-clipboard-interaction.test.mjs`; verify with `node --test
  --test-force-exit --test-timeout=120000` on that file.
- [x] 2.2 Ask it in the `copy` listener in `src/App.tsx` and drop the
  `execCommand` branch; verify the tests from 1.1 pass through
  `npm run test:e2e`.
- [x] 2.3 Sync the requirement into `openspec/specs/terminal-workspace/spec.md`;
  verify `node scripts/spec-coverage.mjs` passes.

## 3. Verify

- [x] 3.1 Verify with `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`,
  `node scripts/spec-coverage.mjs` and `openspec validate --all`.
