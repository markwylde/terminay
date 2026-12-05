## 1. Reproduce

- [x] 1.1 Add `scripts/bot-avatar-look.test.mjs` covering disabled (stopped, idle, working), enabled-stopped, enabled-idle, queued and needs-you Critters; Character tiles; picture avatars; a missing `enabled`; and a disabled bot without an activity — verified by running `node --test --test-force-exit --test-timeout=120000 scripts/bot-avatar-look.test.mjs` on unchanged code and seeing the disabled and enabled-stopped cases fail

## 2. Renderer

- [x] 2.1 `BotAvatar`: grey only when an activity is shown and `bot.enabled === false`; a disabled bot's Critter is `sleeping`; add `enabled` to the `bot` prop's type; rename the marker to `bots-avatar--greyscale` / `data-terminay-bot-avatar-greyscale` and update its comments — verified by the test above passing
- [x] 2.2 `bots.css`: greyscale selector and comment follow the rename — verified by the picture case of the test and the visual check
- [x] 2.3 Home's sidebar roster tooltip and Home Bots widget detail say "Stopped, turned off" for a disabled bot, through `botStatusLabel` in `botsModel.ts` — verified by its test in `src/workspace/bots/botsModel.test.ts`
- [x] 2.4 Add the test to the `node --test` list in `npm run smoke` — verified by `package.json` listing it

## 3. Verification

- [x] 3.1 `npx tsc -p tsconfig.json --noEmit`, `npm run lint`, `npm run check:ui`, `openspec validate bot-avatar-colour-follows-enabled --strict` and `openspec validate --specs` pass
- [ ] 3.2 Rendered `BotAvatar` in Chromium with the app's design-system and bot styles, light and dark: disabled bot grey and asleep, enabled stopped bot asleep in colour, idle bot idle in colour, working bot animated in colour — screenshots, before and after, on the pull request
- [ ] 3.3 Every Gitea commit status on the pull request head SHA is `success` or `skipped`
- [ ] 3.4 Archive after `greyscale-dormant-bot-avatars` is archived, so the renamed and modified requirements exist in `openspec/specs/terminay-bots/spec.md` — verified by `openspec archive` applying the delta without "not found"
