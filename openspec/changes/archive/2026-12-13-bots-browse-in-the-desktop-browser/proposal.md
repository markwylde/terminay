## Why

A bot has a real desktop with Chromium that the user can watch live, but it
usually reaches the web through its agent's built-in web search and fetch
tools instead ([#1179](https://git.i.wylde.net/markwylde/terminay/issues/1179)).
That work is invisible: the user cannot see what the bot looked at, cannot sign
in to a site for it, and cannot pick up where it left off.

The cause is the environment note every work session gets
(`BOT_ENVIRONMENT_NOTE`). It explains how to open a page in the desktop browser
only "for website requests", never says to prefer it over the built-in tools,
and even says "do not invent browser MCP capabilities", although every work
session already has the `terminay_browser` tools (Chrome DevTools attached to
the desktop's Chromium) and `terminay_desktop` tools (screenshots, input,
`browser_save`). Agents fall back on the tools they were trained with.

## What Changes

- The environment note makes the desktop's Chromium the bot's main way to use
  the web: searching (open a search engine in it), reading pages, signing in
  and filling forms, and says why: the user watches that desktop, can sign in
  for the bot and can pick up where it left off.
- It names the tools that drive that browser: `terminay-browser open <url>`,
  the `terminay_browser` tools and the `terminay_desktop` tools. The stale
  "do not invent browser MCP capabilities" sentence goes.
- It says the built-in web search and fetch tools stay available but are for
  edge cases only, such as a raw file or API response the browser shows badly,
  or when the desktop browser cannot be used.
- When a site needs a sign-in or a human check, the bot asks the user to do it
  on the live desktop rather than switching to the built-in tools.
- "stays closed until another explicit website request" becomes "until the
  next `terminay-browser open`": the same desktop behaviour, described by the
  command that reopens it.
- A navigation is confirmed by reading the page with the `terminay_browser`
  tools or a fresh screenshot, so routine browsing does not need a screenshot
  per page; other desktop input names the `terminay_desktop` tools first.
- While another execution is using the desktop, the built-in tools are fine
  for a quick lookup, so parallel executions do not queue for one browser.
- The built-in web search and fetch tools are not disabled.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-container-engine`: new requirement "Bots browse the web in the desktop
  browser".

## Impact

- `packages/server-core/src/botService/memories.ts` (`BOT_ENVIRONMENT_NOTE`).
- Tests: `bot-memories.test.mjs` (the note and the built session context),
  `bot-native.test.mjs` (work launches leave built-in web tools enabled).
- `openspec/specs/bot-container-engine/spec.md` gains the requirement (synced
  in this change so the test's `@covers` tag resolves).
- No protocol, stored shape, authority or UI change; no new ADR.
