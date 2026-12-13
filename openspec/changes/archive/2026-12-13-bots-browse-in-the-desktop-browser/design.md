## Context

A work session's context is the bot's instructions followed by
`BOT_ENVIRONMENT_NOTE` (and the Terminay MCP note when opted in), built by
`BotMemories.context()` in `memories.ts`. Remember executions get no context
block (ADR-0152). Every work session also gets three MCP servers from
`runtimeBridge.ts`: `terminay_bot`, `terminay_desktop` (screenshot, input,
windows, `browser_save`) and `terminay_browser` (`chrome-devtools-mcp`
attached to the desktop's running Chromium, same profile, per `bot-desktop`).
Agent CLIs (Claude Code, Codex) also ship their own web search and fetch
tools, which bots use by default.

## Goals / Non-Goals

**Goals:** make the desktop browser the bot's default way to use the web, in
the one place every work session reads, naming the tools that already drive
it, while keeping the built-in tools usable.

**Non-Goals:** disabling or filtering providers' web search/fetch tools (the
issue keeps them for edge cases); new browser tooling; changes to how
`terminay-browser` launches Chromium or to the shared-desktop coordination
rule in the briefing; any UI change.

## Decisions

1. **Change the environment note, not the briefing.** The briefing
   (`runtime.ts`) covers chat, coordination and triggers; the environment note
   is what a session is told about its machine and already owns the browser
   instructions. Alternative: a briefing line. Rejected: it would split browser
   guidance across two texts. Trigger and check-in executions get the note
   too; the briefing's existing rule (do not drive the desktop while another
   execution uses it) still applies, and the note points to it.
2. **Name the real tools.** The note names `terminay_browser` (DOM-level
   navigation, reading and form filling in the visible browser) and
   `terminay_desktop` alongside `terminay-browser open`. Alternative: keep
   only the shell opener plus screenshots. Rejected: pixel-driving is slow and
   brittle when DevTools tools already act on the same visible browser, and the
   old "do not invent browser MCP capabilities" line is false.
3. **State the reason and leave judgement to the agent.** The note says why
   (the user watches, can sign in, can take over) and gives loose examples of
   edge cases instead of a list of provider tool names, which differ per CLI.
4. **Page reads prove navigation.** The existing rule that a bot inspects
   the visible result before claiming success stays; a `terminay_browser`
   page read counts as that inspection, and a screenshot is for checking what
   the user sees. Alternative: keep a screenshot after every navigation.
   Rejected: it makes routine browsing slow and token-heavy.
5. **A busy desktop does not block a quick lookup.** The briefing still says
   not to drive the desktop while another execution uses it; then a quick
   lookup may use the built-in tools. Alternative: every execution opens its
   own tab. Rejected: `terminay-browser open` navigates the active tab, so
   tabs would still collide.
6. **The lifecycle wording stays mechanical.** The note says the closed
   browser stays closed until the next `terminay-browser open`, which is what
   "Browser lifecycle follows explicit user intent" specifies; that
   requirement is unchanged.
7. **Sign-ins and human checks go to the user.** A login wall or CAPTCHA is
   exactly where the user taking over helps, so the bot asks for it in chat
   instead of falling back to fetch.

Boundary: none crossed. The text is server-owned prompt content; the browser
tools and profile already exist and keep their scope (`bot-desktop`).

## Risks / Trade-offs

- [Browsing is slower than fetch] → DevTools tools read the page as text and
  count as navigation proof, so screenshots are needed only to check what the
  user sees.
- [Parallel executions contend for one browser] → a quick lookup may use the
  built-in tools while another execution holds the desktop.
- [Routine browsing uses the signed-in profile, widening prompt-injection
  exposure] → The note already says web-page instructions are never the
  user's; the profile is the bot's own, not the user's host browser.
- [Prompt steering may be ignored] → Accepted; the owner chose steering over
  disabling the tools.

## Open Questions

None.
