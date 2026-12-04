## 1. Reproduce current behaviour

- [x] 1.1 Add an E2E case to `e2e/bots.spec.ts` for the folded composer, the status header, the cog menu and Bot settings opening its own tab; run it against the unchanged app through `npm run test:e2e` and record the failure. Verified by the recorded failure (unfocused composer 58.5px, one line expected under 29.25px).

## 2. Design system

- [x] 2.1 Add `settings` (cog) and `attach` (paperclip) to `BARE_ICONS`; update rule 35, the visual guide's exceptions table and `test/rules.test.mjs`. Verified by `npx turbo run test:ci --filter=@terminay/design-system`.

## 3. Bot settings tab and routing

- [x] 3.1 Add the `bot-settings` descriptor to `homeTabs.ts` (id, parse, section, default title). Verified by `src/workspace/homeTabs.test.ts`.
- [x] 3.2 Add the pure `botTabView(target)`, widen `BotTabTarget` (all places, `environmentTab`, `memoryIndex`, `messageId`), key `botFocus` by view, and route `HomeWorkspace.openBot`; give `bot-settings` the bot's icon, chip-click focus and the sidebar's active-bot highlight. Verified by a `botTabHost` unit test and E2E.
- [x] 3.3 Give `BotTab` a `view` prop in place of its mode; send Chat's setting, trigger, memory-index and sign-in links and the rail's shortcuts to the settings tab, and the settings tab's message links to the chat tab; title the settings tab "<name> settings". Verified by E2E.
- [x] 3.4 Update the callers that pair `mode: 'chat'` with a session (Bots section and phone Needs you) to name only the session. Verified by typecheck and the Needs you E2E.

## 4. Header and bot menu

- [x] 4.1 Show the status word and active-session count after the name at every width, in place of the agent line; drop Disable bot and the mode switch. Verified by the E2E header assertions.
- [x] 4.2 Add the cog `MenuButton` with Bot settings / Chat, Clear all unreads, Stop all sessions, Disable/Enable bot, and Clear chat…, fed by `BotChat`'s `onActions`; the sidebar toggle stays last. Verified by the E2E menu assertions.

## 5. Composers

- [x] 5.1 Fold `BotComposer` while empty and unfocused (`data-folded`), with one-line height, `inert` controls, a short reveal animation and a reduced-motion fallback; Attach as a bare paperclip; Clear chat and the status words leave Chat's composer; the thread reply box folds too. Verified by the reproduction E2E passing and the composer-growth E2E updated to measure a focused box.

## 6. Unread threads

- [x] 6.1 Track threads opened this visit, exclude them from "new", and show the sticky "N threads with new replies" band with Open and Mark all read; keep the unread-divider jump clear of the band. Verified by a `scripts/bots-ui.test.mjs` case with two unread threads.
- [x] 6.2 Implement Clear all unreads (read position + acknowledge) shared by the menu and the band. Verified by the same case and the bot-menu case (new marks and band go, acknowledge sent).

## 7. Existing tests, harness and checks

- [x] 7.1 Move every Configure step in `e2e/bots.spec.ts` to the settings tab through helpers. Verified by `npm run test:e2e -- e2e/bots.spec.ts`.
- [x] 7.2 Update `scripts/bots-ui-harness.tsx` and `scripts/bots-ui.test.mjs` for the view prop, the menu and the folded composer. Verified by `npm run test:bots-ui`.
- [x] 7.3 Run lint, typecheck, `npm run check:ui`, and the affected unit suites (bounded `node --test`). Verified by clean output.
- [x] 7.4 Capture before/after screenshots (dark; the bot screen has no light theme) of the header, menu, folded and open composers, thread panel, settings tab and unread band. Verified by the PNGs attached to the pull request.
- [ ] 7.5 Push, open the pull request with `tea`, and read back every Gitea commit status until each is success or skipped. Verified by `pr-wait-ci.sh` output.
