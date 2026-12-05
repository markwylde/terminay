## 1. Protocol

- [x] 1.1 Add `BotBanner`, `BotBannerAction`, `BotBannerFit` and the `bots.banner.get` / `bots.banner.act` / `bots.banner.fit` operations to `packages/protocol`. Export the limits as constants: 256 KiB content, 2 KiB summary, 32 KiB data, 16 actions, 80-character label, 2 KiB message, 16 values of 256 bytes, 400/300 caps, 600 px breakpoint, 5 s action interval. Verify: `npx turbo run build --filter=@terminay/protocol` passes.
- [x] 1.2 Add optional `origin?: { kind: 'banner'; actionId; label; values }` to `BotMessage` and its summaries. Verify: protocol build and existing protocol tests pass.

## 2. Server: storage and runtime tools

- [x] 2.1 Add the banner store to `BotMessages`. It is `banner.json` with `{ revision, contentRevision, updatedAt, banner|null, keys }`, written durably with mode 0600 before the `banner.changed` event, and kept as a tombstone after a clear. A failed event write does not fail the change. Clearing history leaves it alone; `removeBot` deletes it and its caches. Verify: new `packages/server-core/test/bot-banner.test.mjs` covers set/get, reload after restart, clear history keeping it, delete removing it, revisions continuing after a clear, and a set succeeding when message storage refuses the event.
- [x] 2.2 Validate input when a banner is set: sizes, action id syntax and uniqueness, labels, messages, and placeholder syntax (other braces literal). Verify: tests for each refusal leave the banner unchanged.
- [x] 2.3 Add `banner_set` (reads `path` through the attachment reader with a 256 KiB cap and UTF-8 check), `banner_data` (data and/or summary, content revision unchanged), and `banner_clear` to `BOT_RUNTIME_TOOLS`. Each write checks its key first (same arguments return the stored result, different ones conflict), then the revision. Verify: tests for a disallowed path, a stale revision, a retry after success, a reused key with new arguments, a revoked execution, and data or clear with no banner.
- [x] 2.4 Add `banner_get`: an overview, 6 KiB `part` slices with a cursor, and a single action by `actionId`. Every response stays under 8 KiB. Verify: a test reads back the largest legal banner.
- [x] 2.5 Keep fit reports in memory per layout for the current content revision, with no event and no revision change, and return them from `banner_get` with `overflow`. Verify: tests for a report, the overflow arithmetic, reports dropped after `banner_set`, and no `banner.changed` event from a report.
- [x] 2.6 Add the banner paragraph and `banner: { revision, contentRevision }`, or `{ none: true, revision }` with the revision a first `banner_set` names, to execution briefings, not remember executions. Verify: a briefing test asserts the note's points and the revision.

## 3. Server: actions and protocol operations

- [x] 3.1 Split `postUserMessage` into `storeUserMessage` (serialized; takes `origin` and a `prepare` callback that runs inside the same section) and the start/remember step. Keep `postUserMessage`'s signature. Skip the remember pass when the message has an origin. Verify: existing bot message and remember tests pass, and a new test shows a message with an origin queues no remember execution.
- [x] 3.2 Implement `bots.banner.act`. It needs bot authority and records the viewer. Its `prepare` checks the bot is enabled, the content revision, the declared action, and the values (count, type, bytes, no control characters, names), then fills placeholders in one pass. It returns once the message is stored. Verify tests for:
  - a declared action posts the filled text with its origin and starts an execution;
  - an undeclared action, a stale content revision, a disabled bot and a missing value each post nothing;
  - a value of `{other}` stays literal, and a number is written plainly;
  - an act right after `banner_data` is accepted;
  - a `banner_set` running at the same time as an act never posts against the new content.
- [x] 3.3 Register `bots.banner.get` (returns banner plus `eventsCursor`) and `bots.banner.fit` under bot authority. Verify: a protocol test shows a client without authority is refused without learning whether a banner exists.
- [x] 3.4 Make sure `bots.messages.post` drops any `origin`, and that `chat_get`, `chat_list` and the briefing's trigger message include it. Verify: tests for both.

## 4. Sandbox

- [x] 4.1 Add the `banner` view source to `viewDocument.ts`: file policy, no mirror loader, and a banner bootstrap. The bootstrap does the `ui/initialize` theme handshake, exposes frozen `terminay.data`, `onData`, `act` and `openLink`, and reports `scrollHeight`. Verify: `viewDocument.test.ts` asserts `connect-src 'none'`, no mirror loader, and the bootstrap interface.
- [x] 4.2 Carry a banner action on `ui/message` (`{ terminayBannerAction: { id, values } }`), which `public/app-view.html` already passes on only during a gesture, so the pinned proxy is unchanged. Verify: the proxy pin test shows the action call refused without activation and passed on with it, and the proxy digest is unchanged.
- [x] 4.3 Write `BannerViewBridge`. It accepts only its own frame's messages, handles initialize, size, initialized, banner action and open-link (one a second), refuses everything else, and sends `terminay/banner-data`. Verify: unit tests for a raw `ui/message` refused, a foreign source ignored, action and data routing, and the link rate.

## 5. Workspace UI

- [x] 5.1 Add a banner client (`get`, `act`, `fit`) to the bots client, and a `useBotBanner` hook. The hook runs its own events loop on `client.watch` from the `eventsCursor`, and refetches on `banner.changed`, `messages.cleared` or a gap. Verify: hook tests for each refetch trigger.
- [x] 5.2 Build `BotBanner`. Requirements:
  - frame starts at the cap, then takes `min(content, cap)` with cap 400 or 300 at the 600 px breakpoint; no scroll, no resize;
  - a new frame when the content revision changes; data and summary pushed otherwise;
  - frame unmounted while collapsed;
  - `view-gone` state;
  - at most one action every 5 s, with the refusal reason shown in the strip;
  - the focus guard;
  - fit reports throttled to one a second and sent only on change;
  - an unavailable-host state.
  Follow the `terminay-ui` skill. Verify: component tests for the cap, collapse unmounting the frame, data pushed without a reload, the action interval, `view-gone` and an unavailable host; `npm run test:ui-adherence` passes.
- [x] 5.3 Build the one-line strip. It has a single `Button` with `aria-expanded`, and shows the summary when collapsed or "Updated <time>" when expanded. The collapsed state is kept per server and bot in `localStorage`, expanded by default. Verify: tests that the strip has exactly one control, and that collapse persists per bot across a banner replacement.
- [x] 5.4 Render the summary from a `DOMParser` walk into React elements: allowed tags only, `data-tone` limited to the five tones, everything else as text, on one line. Verify: unit tests for tones, stripped attributes, and `<img onerror>` becoming text only.
- [x] 5.5 Mount `BotBanner` in `BotTab` Chat mode under the header, across the full tab width above chat and the rail. Show "from banner" beside the time of messages with an origin in `BotChat`. Verify: a component test, and the e2e in 6.1.

## 6. End to end and docs

- [x] 6.1 Add e2e coverage in `e2e/bots.spec.ts` or a new spec. An execution stub calls `banner_set`. Check that:
  - the banner shows under the header and keeps under the cap;
  - it collapses to its summary;
  - a click on an action posts a message labelled "from banner".
  Capture screenshots of the expanded, collapsed and phone states. Verify: the spec passes under `npm run test:e2e` in Docker.
- [x] 6.3 Add the banner kit and guide to `@terminay/protocol` (`BOT_BANNER_KIT_CSS`, `BOT_BANNER_TOKENS`, `BOT_BANNER_KIT_CLASSES`, `BOT_BANNER_GUIDE`). Load the kit and Terminay's font into every banner page, send the resolved tokens with the theme, draw the banner as a card, and return the guide from `banner_get` with `part: "guide"`. Verify: a server test that the guide fits one response and names every class, that every kit rule is in `:where()`, and that the view document puts the kit before the page.
- [x] 6.4 Rewrite the e2e banner pages with the kit, and add Sally Shopper, Journey and Newsy examples. Check that each page's heading starts on the strip's edge, at 1280 and 390 pixels wide. Verify: both banner e2e tests pass under `npm run test:e2e` in Docker, with a screenshot of each.
- [x] 6.2 Run `openspec validate --all`, the server-core and workspace unit tests, and lint. Verify: all pass.
