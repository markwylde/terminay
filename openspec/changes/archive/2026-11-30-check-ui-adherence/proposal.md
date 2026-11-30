## Why

The UI rules are written down, but nothing stops a pull request from adding another native dropdown, browser confirm or hand-picked inset. Reviewing by eye has not held the line, and most changes are written by agents that never saw the rules.

## What Changes

- Every pull request gets a "Check UI Adherence" status on Gitea.
- Counted checks: native selects, browser dialogs, raw colours, window breakpoints and raw layers in `src/` may fall but never rise.
- A review: Claude Sonnet reads the pull request's UI changes against `packages/design-system/rules` and reports each line that breaks a rule, with the rule, the place and the fix, as one comment on the pull request. A blocking finding fails the status.
- A line `UI-Adherence-Override: <reason>` in the description accepts the findings in the open.
- `npm run check:ui` runs the counts locally.

## Capabilities

### New Capabilities
- `ui-adherence-check`: the counted checks and the rule review that gate UI changes on a pull request.

### Modified Capabilities

## Impact

- New: `.gitea/workflows/ui-adherence.yml`, `scripts/ui-adherence/`.
- Touched: root `package.json` (two scripts, both in `smoke`), the `terminay-ui` skill.
- Uses the repository secret `CLAUDE_CODE_OAUTH_TOKEN`. Installs a pinned `@anthropic-ai/claude-code` on the runner; nothing ships in the product.
