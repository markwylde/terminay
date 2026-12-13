## 1. Reproduce

- [x] 1.1 Add a `bot-memories.test.mjs` test, tagged `// @covers bot-container-engine: Bots browse the web in the desktop browser`, asserting the environment note and the built session context make the desktop browser the main way to browse, name its tools, give the reason, keep built-in web search/fetch for edge cases, and no longer deny browser MCP tools. Verify: `npx turbo run build --filter=@terminay/server-core...` then `timeout 300 node --test --test-force-exit --test-timeout=120000 --test-name-pattern="desktop browser" test/bot-memories.test.mjs` in `packages/server-core` fails on unchanged code; record command and output.

## 2. Environment note

- [x] 2.1 Update `BOT_ENVIRONMENT_NOTE` in `memories.ts`: preference and reason, the three browser tools, sign-in/human-check hand-over, edge-case allowance (including a quick lookup while another execution holds the desktop), page reads via `terminay_browser` as navigation proof, "until the next `terminay-browser open`", and remove "do not invent browser MCP capabilities". Verify: rebuild, then 1.1 and all of `bot-memories.test.mjs` pass.
- [x] 2.2 Add a `bot-native.test.mjs` test, same `@covers` tag, asserting Claude Code and Codex work launches pass no `--tools`, `--disallowedTools` or web-search-disabling config, while a remember launch still disables all tools. Verify: it passes.

## 3. Spec and checks

- [x] 3.1 Sync the ADDED requirement into `openspec/specs/bot-container-engine/spec.md`. Verify: `openspec validate bots-browse-in-the-desktop-browser --strict` and `openspec validate --specs` exit 0, `openspec validate --all` reports no new failure beyond the existing baseline, and `node scripts/spec-coverage.mjs` exits 0.
- [x] 3.2 Typecheck, lint and run all server-core tests: `npm --workspace @terminay/server-core run typecheck`, `npx biome lint` on changed files (what `npm run lint` runs), `timeout 900 npm --workspace @terminay/server-core run test:ci`. Verify: all exit 0.
