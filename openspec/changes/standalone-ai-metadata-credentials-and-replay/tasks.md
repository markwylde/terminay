## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/standalone-ai-metadata.test.mjs`: start a standalone server with Codex enabled (`TERMINAY_AI_PROVIDERS=codex`, the environment form of `--ai-providers`) and a fake Codex CLI, print a marker in the default terminal, request a title, and assert the generated title, the canonical title in workspace state, that the prompt carries the marker, and that the CLI's `--cd` is the server's own project root. Verified by `npx turbo run build --filter=@terminay/server...`, `npm run build:postcompile --workspace @terminay/server`, then `node --test --test-force-exit --test-timeout=120000 test/standalone-ai-metadata.test.mjs` in `apps/terminay-server` failing on unchanged code with "AI request is invalid.".

## 2. Credential resolvers

- [x] 2.1 Replace `AiServiceOptions.credentialResolver` with `metadataCredentialResolver` and `dictationCredentialResolver`, and build `AiMetadataService`'s options explicitly. Verified by unit tests in `packages/server-core/test/ai-service.test.mjs` (run with `node --test --test-force-exit --test-timeout=120000` after `npx turbo run build --filter=@terminay/server-core...`) showing: generation and `listModels` for `codex` run with no credential callback beside a dictation resolver that rejects `codex`; a set `metadataCredentialResolver` reaches generation; `dictationCredentialResolver` reaches dictation.
- [x] 2.2 Update `electron/serverTerminalAuthority.ts` and `apps/terminay-server/src/cli.ts` to the new option names. Verified by `npm run typecheck:workspaces` and root `npx tsc --noEmit -p tsconfig.json` reporting nothing in `electron/`.

## 3. Replay

- [x] 3.1 Add `terminalServiceReplaySource` to `packages/server-core/src/aiService/replay.ts` (service or getter; full-identity read; read capped to the retained span; bytes before the first safe start dropped). Verified by a unit test with a real `TerminalService` and fake PTY asserting: the target's output with control sequences stripped; nothing from a second session; limits honoured and `truncated` set; a mismatched project refused; an unknown session and a session with no output give empty context; a window that starts mid-sequence drops the partial sequence; a window of cursor-addressed output with no line feed keeps its text.
- [x] 3.2 Wire it in `apps/terminay-server/src/cli.ts` in place of the empty `TerminalReplayRegistry`. Verified by test 1.1 passing after rebuilding `@terminay/server...` and its postcompile step.

- [x] 3.3 Send the Codex prompt on stdin (`-` as the last argument) instead of the argument list. Verified by test 1.1 asserting the last argument is `-`, the arguments carry no terminal output, and the prompt read on stdin carries the marker.

## 4. Coverage and checks

- [x] 4.1 Tag test 1.1 with `@covers ai-tab-metadata: Identical generation behaviour on every server` and `@covers ai-tab-metadata: AI provider execution happens on the server machine`, and remove both from `openspec/coverage-gaps.json`. Verified by `node scripts/spec-coverage.mjs` exiting 0.
- [x] 4.2 Run `npm run lint`, the typechecks in 2.2, the `@terminay/server-core` AI and dictation tests and the standalone server test above (all bounded `node --test --test-force-exit --test-timeout=120000`), `openspec validate standalone-ai-metadata-credentials-and-replay --strict` and `openspec validate --specs`. Verified by all passing; `openspec validate --all` failures in unrelated pre-existing changes are out of scope.
- [ ] 4.3 After the pull request merges, archive the change in its own pull request so the delta folds into `openspec/specs/ai-tab-metadata/spec.md`. Verified by `openspec validate --specs` on that branch.
