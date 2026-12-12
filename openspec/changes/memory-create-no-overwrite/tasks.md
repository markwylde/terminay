## 1. Reproduce

- [x] 1.1 Add an E2E test in `e2e/bots.spec.ts` that creates "Deploy notes" twice and asserts the first memory keeps its text; run it with `npm run test:e2e` on unchanged code and record that it fails because the text was replaced. Verified by the recorded failing output.
- [x] 1.2 Add a server test in `bot-memories.test.mjs` for a create over an existing memory; run it on unchanged code and record that it fails (no rejection, text replaced). Verified by the recorded failing output.

## 2. Server

- [x] 2.1 `BotMemories.write(botId, path, contents, { create })`: claim with `createText(name, '')`, refuse a taken name with `BotError('conflict', 'A memory named <name> already exists')` without writing, reconciling or emitting; fill with `writeText`; remove the claim if the fill fails. Verified by `bot-memories.test.mjs` cases: existing memory, existing index, a new memory without a final line break larger than 64 KiB (created and indexed), a failed fill (claim removed), and an in-place save without `create`.
- [x] 2.2 Make the memory test fixture's `createText` enforce the real helper's empty-or-whole-lines ≤ 64 KiB rule, so a create that passes memory text to `createText` fails in tests. Verified by the 2.1 tests passing against the stricter fixture.
- [x] 2.3 `bots.memory.write` in `botProtocol.ts` accepts an optional boolean `create` (non-boolean → `validation`) and passes it through. Verified by a `bot-protocol.test.mjs` test: `create: true` over an existing memory answers `conflict`, `create: "true"` answers `validation`, and no `create` writes in place.

## 3. Client and UI

- [x] 3.1 `BotsClient.writeMemory` accepts `create?: boolean` with its command options and sends `create: true` in the command data only when set. Verified by a `packages/client-core/test/bots.test.mjs` test.
- [x] 3.2 `BotMemoriesPanel` create path: pre-check the loaded names, the index and Undo-held memories; send `create: true`; on a taken name (pre-check or server `conflict`) show the error on the Title field, focus it, keep the draft, and clear the error when the title changes; ignore Create memory while a save is in flight. Verified by a `scripts/bots-ui.test.mjs` test (pre-check refusal on the field, `writeMemory` called with `{ create: true }` on create and without it on save) and the E2E test.
- [x] 3.3 A name held by an Undo toast is refused on the Title field. Verified by the E2E test `deleting a memory offers Undo`.
- [x] 3.4 Check the change against the `terminay-ui` rules (`npm run check:ui`). Verified by its output.

## 4. Verify

- [x] 4.1 Build workspace dependencies (`npx turbo run build --filter=@terminay/server-core... --filter=@terminay/client-core...`), then run lint, typecheck, the server-core and client-core tests (bounded `node --test`), `npm run test:bots-ui`, and the E2E test through `npm run test:e2e`; all pass. Verified by command output.
- [x] 4.2 `openspec validate memory-create-no-overwrite` passes with no warnings. Verified by its output.
