## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/mcp-terminal-approval-details.test.mjs`: a real MCP host with Full Terminal Management on Ask, requests sent over its control socket, asserting each prompt's summary and full detail list. Verified by `npx turbo run build --filter=@terminay/server...` then `node --test --test-force-exit --test-timeout=120000` on that file failing on unchanged code for the missing Keys, Shell profile and Project rows.

## 2. Validation before asking

- [x] 2.1 In `dispatcher.ts`, parse `write_terminal` and `open_terminal` before the permission gate and return the parser's `bad_request` without asking. Run it from the permission gate only when the policy asks. Verified by test cases for an unknown key and an empty write that get `bad_request` and create no approval, and by Never Allow still answering `permission_denied`.

## 3. Prompt details

- [x] 3.1 `write_terminal`: summary names keys, submit, and line breaks or control characters in the text; details Text (controls made visible), Keys (`, `-joined or `None`), Submit. Verified by the write_terminal tests (single key, several keys with submit, no keys, carriage return and Ctrl+C in text).
- [x] 3.2 `open_terminal`: Shell profile (`Name (id)`, id, or `Default`), Project per the design's resolution order with the `AUTOMATION_SPACE_NAME` fallback, and Split when splitting. Verified by open_terminal tests for a named project and profile, project-reach defaults, workspace-reach default, a workspace-reach caller before the automation space exists, and a split beside a tab in another project.

## 4. Verification

- [x] 4.1 Extend `e2e/mcp-approvals.spec.ts` so a keyed `write_terminal` and an `open_terminal` on Ask show Keys, Shell profile and Project in the inline prompt, capturing screenshots. Verified by `npm run test:e2e -- e2e/mcp-approvals.spec.ts` passing.
- [x] 4.2 Run the server suite (`npm test --workspace @terminay/server`, bounded), lint and typecheck. Verified by each exiting 0.
- [x] 4.3 Validate specs. Verified by `openspec validate write-terminal-prompt-states-keys` and `openspec validate --specs` exiting 0, and `openspec validate --all` reporting no failures from this change (other open changes' failures predate it).
