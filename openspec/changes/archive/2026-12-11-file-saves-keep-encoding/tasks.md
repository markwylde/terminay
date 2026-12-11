## 1. Reproduce

- [x] 1.1 Add `scripts/file-viewer-save-encoding.test.mjs`, driving `createServerFileGateway` over an in-memory server, with cases for a BOM-prefixed file, a file whose invalid UTF-8 byte lies past 8 KiB, and a plain UTF-8 file. Verify: on unchanged code the BOM case fails with the BOM gone and the invalid-byte case fails with `EF BF BD` written.

## 2. Strict decoding and BOM-aware saves

- [x] 2.1 Add `src/services/fileViewer/textEncoding.ts` with `decodeFileText`, `withByteOrderMark`, `FileTextDecodeError` and `asUndecodableTextInfo`. Verify: unit cases in `scripts/file-viewer-save-encoding.test.mjs` for BOM stripping, a text that itself starts with U+FEFF, empty text with a BOM, and the HEX presentation pass.
- [x] 2.2 Change `FileViewerGateway.readFileText` to return `{ text, byteOrderMark }` and the text save payload to carry `byteOrderMark`; make `serverFileGateway` decode strictly and encode the BOM the payload asks for; update existing callers and tests. Verify: the reproduction cases pass and `scripts/file-viewer-shared-client.test.mjs` still passes.

## 3. Panel

- [x] 3.1 In `FilePanel`, keep the draft's BOM flag from every whole-file text read, send it on `saveCurrentFile` and on the Documentation save and autosave paths. Verify: `npx tsc --noEmit`; a source-shape case in the new test asserts each `editSession` call site sends `withByteOrderMark`-prefixed text.
- [x] 3.2 Make the post-save check compare text and BOM. Verify: a gateway case where the read-back BOM differs from the payload's is caught by the same comparison helper the panel uses.
- [x] 3.3 Fall back to HEX on `FileTextDecodeError` in the load effect (before the post-load failure guard), watch reload and Reload from disk; keep the override while path, size and mtime match; re-assert HEX after the settings await. Verify: unit cases for the override helper (kept, dropped on change) pass and `npx tsc --noEmit` is clean.

## 4. Wiring and checks

- [x] 4.1 Add the new test to `test:scripts:built` in `package.json`. Verify: `scripts/script-test-reachability.test.mjs` passes.
- [x] 4.2 Build workspace deps (`npx turbo run build --filter=@terminay/client-core...`), then run `npm run lint`, `npx tsc --noEmit`, and bounded `node --test --test-force-exit --test-timeout=120000` over `scripts/file-viewer-save-encoding.test.mjs`, `scripts/file-viewer-shared-client.test.mjs`, `scripts/file-viewer-draft.test.mjs`, `scripts/script-test-reachability.test.mjs`. Verify: all pass.
- [x] 4.3 `openspec validate file-saves-keep-encoding` and `openspec validate --all`. Verify: the change is valid and `--all` reports no failure that this change introduced.
