## 1. Reproduce

- [x] 1.1 Add `packages/client-core/test/large-document-commands.test.mjs`, which drives a real `TerminayClient` through the frame encoder with a 70 KB document for `editSession`, `openDocument` and `changeDocument`; verified failing on unchanged code with `header exceeds limit`.

## 2. Protocol and client

- [x] 2.1 Add `LANGUAGE_INLINE_PAYLOAD_BYTES` (60 KiB of escaped JSON payload) to `packages/protocol/src/language.ts` and allow the open/change parsers to take text supplied from a body; verified by protocol build and the server tests in 3.1.
- [x] 2.2 A failed body-carried edit keeps the server's protocol error `code` (the facade's `commandWithBody` is left unchanged, since dictation and bots branch on `code`); verified by a case in `packages/client-core/test/large-document-commands.test.mjs`.
- [x] 2.3 `FileViewerClient.editSession` sends the draft as a UTF-8 body via `commandWithBody` with no payload `text`, falling back to payload `text` without `commandWithBody`; verified by 1.1 and a fallback case.
- [x] 2.4 `LanguageClient.openDocument` / `changeDocument` send text as a body only when the escaped inline payload exceeds 60 KiB, with the same fallback; verified by 1.1 plus 45 KB-inline, escape-heavy and fallback cases.
- [x] 2.5 The language gateway coalesces change commands per document (one in flight, newest text wins); verified by a case in `scripts/file-viewer-language-gateway.test.mjs`.

- [x] 2.6 Close the coalescing gaps (loop cleared in the same tick it ends; open, close and dispose drop a queued change); verified by two cases in `scripts/file-viewer-language-gateway.test.mjs` that fail on the previous code.

## 3. Server

- [x] 3.1 `ServerLanguageAdapter` takes text from a non-empty body: size check before decode (`resource`), fatal UTF-8 (`validation`), payload `text` plus body rejected (`validation`), payload-only accepted; verified by new cases in `packages/server-core/test/language-adapter.test.mjs`.
- [x] 3.5 A body-carried language document keeps a leading byte-order mark, and malformed change bodies are rejected like open bodies; verified by cases in `language-adapter.test.mjs`.
- [x] 3.2 `ServerFileAdapter.editRequest` rejects payload `text` plus a non-empty body with a `validation` error; verified by a case in `packages/server-core/test/file-viewer-client-e2e.test.mjs`.
- [x] 3.3 `file-viewer-client-e2e.test.mjs` saves a 70 KB multi-byte draft through `TerminayClient` → `ServerConnection` → disk, and a stale large edit conflicts; verified by running it.
- [x] 3.4 A started standalone server test in `apps/terminay-server/test/` edits and saves a 70 KB file (ADR-0192); verified by running it.

## 4. Verify

- [x] 4.1 `npx turbo run build --filter=@terminay/client-core... --filter=@terminay/server-core...`, then re-run 1.1 under `timeout` with `node --test --test-force-exit --test-timeout=120000` and show it passes.
- [x] 4.2 Run the client-core, server-core and terminay-server suites with bounded `node --test`, plus `npm run lint` and `npm run typecheck`; all green.
- [x] 4.3 `openspec validate send-large-documents-in-frame-body --strict` passes, and `openspec validate --all` reports no new failure.
