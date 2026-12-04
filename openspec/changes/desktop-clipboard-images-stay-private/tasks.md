## 1. Reproduce

- [x] 1.1 Move the Desktop clipboard image write out of `electron/main.ts` unchanged into `electron/desktopClipboardImage.ts` and add `electron/desktopClipboardImage.test.ts` asserting `0600` files, a `0700` directory, refusal (`UnsafeScratchDirectoryError`) of a pre-created shared directory, and deletion of images older than 24 hours. Verified: the test fails on the unchanged behaviour (`0644`, `0777` directory written into, old image kept).

## 2. Private, short-lived clipboard images

- [x] 2.1 Write images under `<baseDirectory>/clipboard-images`: on POSIX check `baseDirectory` (own uid, no group/other write), then `ensureScratchDirectory` (imported as `../packages/server-core/src/scratchDirectory.ts` so `--experimental-strip-types` loads it), then `open(..., 'wx', 0o600)`. Verified by the mode, shared-directory, linked-directory and shared-parent tests passing.
- [x] 2.2 Add `sweepDesktopClipboardImages(directory, now)`: read-only safety check (skip a missing or unsafe directory), `lstat` each `clipboard-*.png`, delete regular files modified more than 24 hours ago, swallow every failure; call it before each write. Verified by tests: old image deleted; recent image, unrelated file and a link named like an image kept; unsafe and missing directories untouched without throwing; a write still succeeds when a deletion fails.
- [x] 2.3 In `electron/main.ts`, pass `app.getPath('userData')`, log a refused write to stderr before rethrowing, and start one unawaited sweep after `app.whenReady()`. Verified by `npm run typecheck` and by the sweep function's own never-throws test.
- [x] 2.4 Add `electron/desktopClipboardImage.test.ts` to `test:workspace-models` in `package.json`. Verified by `npm run test:workspace-models` running it.
- [x] 2.5 Add `removeLegacyDesktopClipboardImages(temporaryDirectory)` and call it once after `app.whenReady()`: enter `<tmp>/terminay-clipboard` only if it is a real directory owned by this account, delete only owned `clipboard-<uuid>.png` regular files, then `rmdir`; never throw. Verified by tests: own images removed and other files kept; a folder owned by another uid untouched; a linked folder not followed.

## 3. Checks

- [x] 3.1 `npm run lint`, `npm run typecheck`, `npm run test:workspace-models` and `openspec validate --all` pass (pre-existing failures on `main` excepted).
