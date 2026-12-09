## 1. Reproduce

- [x] 1.1 Add bot cases to `scripts/home-search-model.test.mjs` asserting a bot named "Rainy" is a `bot` place for the search "Rainy"; run `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/home-search-model.test.mjs` on unchanged code and record that it fails with an empty result. Verified by the recorded failing output.

## 2. Place search

- [x] 2.1 In `src/workspace/homeSearchModel.ts`, add `HomeSearchBot`, the `bot` result kind (`serverId`, `botId`, `title`, `detail`, key `bot:<serverId>:<botId>`), the **Bots** label, and `bot` between `agent` and `automation` in `HOME_SEARCH_KIND_ORDER`. Verified by the grouping test in `scripts/home-search-model.test.mjs`.
- [x] 2.2 Accept bots as an optional fourth `searchHome` argument and rank each by `matchRank(name)`. Verified by the name, ranking, cap and two-server bot tests passing.
- [x] 2.3 In `src/workspace/CommandBar.tsx`, give bot places the `BotMessageSquare` icon in `PLACE_ICONS` and derive `GROUP_ORDER` from `HOME_SEARCH_KIND_ORDER`. Verified by `npx tsc --noEmit -p tsconfig.json` (the icon record is exhaustive over kinds).

## 3. Wiring

- [x] 3.1 In `src/App.tsx`, derive `homeSearchBots` from `botEntries(serverBots)` (name; agent display name as detail when known) and pass it to `searchHome` in `searchPlaces`; add each bot server's label to `placeServerLabels` where missing. Verified by tsc and the E2E case in 4.1.
- [x] 3.2 Handle `bot` in `chooseHomeSearchResult`: `selectHome()` then `openInHome({ kind: 'bot', serverId, botId })`. Verified by tsc (exhaustive switch) and the E2E case in 4.1.

## 4. Tests and checks

- [x] 4.1 Add a case to `e2e/bots.spec.ts`: create a bot, turn it off, reload (so Bots has not loaded agents), select a project, open the Command Bar, type the bot's name, see it under **Bots**, choose it, and see the Command Bar close with Home selected on that bot's chat tab; choose it again from Home and see the same tab, not a second. Capture screenshots of the result list. Verified by a passing `npm run test:e2e` run of that file.
- [x] 4.2 Run `npm run lint`, `npm run check:ui`, `npx tsc --noEmit -p tsconfig.json`, the bounded `scripts/home-search-model.test.mjs`, and `openspec validate --all`. Verified by clean exits.

## 5. CI follow-up

- [x] 5.1 A banner page kept the gutter it was given at `ui/initialize`, so after a phone-width resize its first heading sat 8px off the strip's edge (`bot-banner`: the page starts at the strip's left edge). On the slower CI runner `e2e/bots.spec.ts` "a bot banner shows under the header…" failed on that every attempt. `BannerViewBridge.contextChanged()` now sends `ui/notifications/host-context-changed` (once per change, after initialisation) and `BotBanner` calls it when the frame resizes. Verified by `src/workspace/bots/bannerViewBridge.test.ts` and by that E2E run with the container limited to 0.5 CPU: 8px off before the fix, passing 2/2 after.
