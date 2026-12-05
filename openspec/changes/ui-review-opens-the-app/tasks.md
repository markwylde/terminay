## 1. Live session

- [x] 1.1 `scripts/ui-adherence/live/session.spec.ts` starts the built app with the bot stand-in, a sample project and the debugging port, and holds it until told to stop; `launchDesktopApp` takes a `bots` option. Verified by starting it in the E2E image and listing its page over CDP from a second container that shares its network.
- [x] 1.2 Playwright MCP drives it over CDP. Verified by a snapshot, an evaluated measurement and a screenshot of the app taken through the MCP server.

## 2. Review

- [x] 2.1 `review.mjs`: app tools when `UI_REVIEW_CDP` is set, denied tools, the live prompt, `screens` in the answer and the report, "Not seen running", `--ui-files`. Verified by unit tests with a stand-in reviewer.
- [x] 2.2 `live-review.sh` runs both containers and the review. Verified locally end to end with a stand-in token: the app started, the reviewer installed its pinned tools, reached the model and reported.
- [x] 2.3 A real review of #854's change in the running app. Verified locally: the reviewer created a bot, opened seven screens including the chat at 390px, and reported a rule 3 break it measured on screen (the attach button's glyph about 7px off the composer's text edge) that the text-only review had passed.

## 3. Workflow

- [x] 3.1 The `ui-review` job in `ci.yml`; `ui-adherence.yml` keeps the counts. Verified by the token-scope tests and the CI contract tests.
- [ ] 3.2 Every Gitea status on this pull request reads back `success` or `skipped`.
