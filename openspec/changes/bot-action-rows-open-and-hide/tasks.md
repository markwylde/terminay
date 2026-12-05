## 1. Renderer

- [x] 1.1 `BotActionRow`: make a row with a target one button that reveals it; drop the trailing link and `actionLinkLabel`
- [x] 1.2 `toolCallsShown.ts`: per-device shown/hidden preference, shown by default, shared by every open view
- [x] 1.3 `BotChat` and `BotThreadPanel`: filter action entries out while hidden
- [x] 1.4 `BotTab`: Hide tool calls / Show tool calls in the bot menu after Clear all unreads
- [x] 1.5 `botPanels.css`: row button styles, link styles removed

## 2. Verification

- [x] 2.1 `e2e/bots.spec.ts` Terminay actions case: rows have no link, the row opens its terminal, Hide/Show tool calls toggles rows — verified by `npm run test:e2e -- e2e/bots.spec.ts`
- [x] 2.2 `npm run typecheck`, Biome, unit tests and `openspec validate --all` pass
- [ ] 2.3 Every Gitea commit status on the pull request head SHA is `success` or `skipped`
