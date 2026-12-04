## Why

The review reads the diff as text, so it cannot see what a change looks like. #854 put a cog at the end of the bot header that stops 1.5px short of the close button below it. That breaks rule 3, which says the trailing edge matches. The review reported "Follows the rules": nothing in the diff showed the icon's drawn edge.

## What Changes

- The review runs in CI, beside the E2E jobs, as "Review UI against the rules". It starts the pull request's built app from the E2E image and gives the reviewer browser tools that drive it.
- The reviewer is told to open every screen, state and width the change affects, look at it against the rules, and measure what it doubts. Rules about how a screen looks or lines up are now its to judge.
- The report lists the screens it looked at, or says it judged from the code alone because the app did not start.
- "Check UI Adherence" keeps only the counted checks.

## Capabilities

### New Capabilities

### Modified Capabilities
- `ui-adherence-check`: the review sees the running app; the token boundary moves from "nothing built in the job" to "the app and the reviewer run in separate containers, and only the reviewer's holds the token".

## Impact

- New: `scripts/ui-adherence/live-review.sh`, `scripts/ui-adherence/live/` (the session that starts the app), the `ui-review` job in `.gitea/workflows/ci.yml`.
- Touched: `scripts/ui-adherence/review.mjs`, `.gitea/workflows/ui-adherence.yml` (counts only), `e2e/fixtures.ts` (a `bots` launch option), CI contract tests.
- Installs a pinned `@playwright/mcp` beside the pinned `@anthropic-ai/claude-code`, inside the reviewer's container. Nothing ships in the product.
