## Context

A bot tab (`src/workspace/bots/BotTab.tsx`) holds two modes, Chat and
Configure, switched from its header. From 600px the header shows the name, an
agent/model/container line, a status chip, Disable bot, the Chat/Configure
switch, and the context rail's toggle; under 600px those collapse into a
`MenuButton` ("more"), from `compact-bot-tab-header`. The chat's composer
(`BotComposer.tsx`, shared by Chat and `BotThreadPanel`) is three lines tall
when empty (`bot-composer-grows-with-text`) with a row under it holding Attach,
Clear chat and "N sessions active" / "Ready". Threads that the bot replied in
are marked new only on their reply bar, computed from the per-device read
position snapshotted when Chat is entered (`threadIsNew(summary, readThrough)`).

Home tabs (ADR-0040) are device-local views named by a descriptor
(`homeTabs.ts`); an automation already has two tab kinds, `automation` (view)
and `automation-edit` (edit), which is the precedent for a bot having a chat
tab and a settings tab. Focus requests for a bot's tab go through
`botFocus.ts`, keyed by server and bot.

PR #853 (`bot-chat-full-width`) removes the transcript and composer width caps
in the same CSS file. This change does not touch width rules, so the two merge
cleanly.

## Goals / Non-Goals

**Goals:**

- A quiet chat: one-line composers until used; a header that says what the bot
  is doing; every rare action in one menu.
- Settings in their own tab, so chat and settings can be side by side and the
  chat never loses its place to Configure.
- A visible, actionable answer to "which threads have new replies?".

**Non-Goals:**

- No server, protocol or preload change. Per-thread read state stays derived
  from the one per-device read position; there is no new stored state.
- Width, zoom and transcript layout (PR #853 and existing requirements).
- Restyling Configure's panels; they move tab, not shape.

## Decisions

1. **A `bot-settings` Home tab kind, not a mode.** `homeTabs.ts` gains
   `{ kind: 'bot-settings', serverId, botId }` (id `bot-settings:<s>:<b>`,
   section Bots, default title "Bot settings"). `BotTab` takes a `view` prop
   (`'chat' | 'settings'`) instead of holding `mode` state, so both tabs reuse
   one component and its places code. `HomeWorkspace.openBot(target)` opens the
   settings tab whenever the target names Configure, a config place or a
   session, and the chat tab otherwise. _Alternative:_ keep Configure as a mode
   and only move the switch into the menu. Rejected: the issue asks for
   settings "as a new tab", and a separate tab is what lets chat keep its
   scroll, draft and thread while settings are open.

2. **Focus requests are per view.** `botTabView(target)` (pure, in
   `botTabHost.ts`) decides: a target naming Configure, a place or a session
   goes to settings, anything else to chat; a session wins over `mode: 'chat'`.
   `botFocus` keys listeners by server, bot and view. `BotTabTarget` widens to
   every place (`configTab: BotConfigTab`), an Environment view
   (`environmentTab`), `memoryIndex`, and `messageId`, so the rail's Files,
   Shell and Desktop shortcuts, Open memories and Open triggers all reach the
   right place through Home. Only the chat tab acknowledges posts: the
   settings tab counts interaction but has no Chat to acknowledge with.

3. **Header: status where the agent line was.** `EntityHeader`'s name slot
   holds the name and a status span (`Status` + "· N sessions active", where
   active is `isActiveSession`: queued, running or needs you, the same set
   Stop all sessions stops); the status slot keeps the screen-reader copy. The
   count is a count, not state detail, so it follows a middle dot rather than
   the comma `Status` uses for detail. Both spans sit in the one ellipsised
   title, so the status is cut before the name. Agent/model stay visible on
   the Agent place's detail in settings. The status shows at every width: the
   issue asks for it to replace the agent line, and with the composer's status
   words gone a phone would otherwise only have the avatar dot.

4. **Menu state crosses from Chat to the header.** Clear all unreads and
   Clear chat… need Chat's read position, messages and busy state. `BotChat`
   reports a small `BotChatActions` object to `BotTab` through `onActions`,
   only when what the menu shows changes, with handlers that call the latest
   render's functions through a ref.

5. **One `MenuButton` with a cog.** The menu is built on `MenuButton`, so it
   bleeds into its button (rule 27) with no caret or arrow. Rule 35 allows only
   Back, Close, Add, Search and More as bare icons; the issue explicitly asks for
   a cog and an icon-only Attach, so the design system gains `settings` (cog)
   and `attach` (paperclip) in `BARE_ICONS`, and rule 35 and the guide's
   exceptions table list them, scoped to a bot's header menu and a bot
   composer. _Alternative:_ the existing "more" icon. Rejected: not what the
   issue asks for, and a cog distinguishes the bot's menu from a message's.

6. **Folding is component state, not CSS alone.** `BotComposer` tracks focus
   within its form (`onFocus`/`onBlur` with `relatedTarget`, ignoring blurs
   while `document.hasFocus()` is false) and folds when unfocused, empty, with
   no files, no error or attach refusal, not sending and not mid-drop. It sets `data-folded` on the form; CSS
   sets the textarea to one line and collapses the controls row with a
   `grid-template-rows` transition (~150ms), disabled under
   `prefers-reduced-motion`. Folded controls are `hidden`/`inert` so Tab skips
   them. Pure `:focus-within` CSS was rejected: it cannot tell a window blur from
   a real one, and E2E needs a stable attribute.

7. **Unread threads from existing data.** `BotChat` already has, per root, the
   thread summary and `isNew`. It adds `openedThreads` (roots opened during this
   visit) and excludes them from `isNew`; the band counts what is left, sorted
   by root sequence. Open calls the existing `openThread(root)` and scrolls the
   loaded root into view. The band is a `position: sticky` first child of the
   scroller with `role="status"`; the jump to the unread divider subtracts the
   band's height so the divider is not hidden under it. Only loaded roots carry
   summaries, so the band counts threads among the messages Chat has loaded.

8. **Clear all unreads = move read position + acknowledge.** It sets
   `readThrough` to `latest`, writes it with `rememberBotChatRead`, clears
   `openedThreads`, and calls `client.acknowledge(bot.id, latest)` as an
   interaction already does. No server change.

9. **Stop all sessions = the existing per-session stop, for each.** It calls
   `client.control(bot.id, id, 'stop')` for every active session with
   `Promise.allSettled`, then refreshes; a session that refused to stop stays
   counted in the header, which is the visible result. No confirmation, as the
   rail's Stop has none.

## Risks / Trade-offs

- [Two tabs per bot may confuse "which tab is the bot"] → the chat tab keeps the
  bot's name; the settings tab's title adds "settings" and both show the avatar.
- [E2E churn: ~36 uses of the mode switch in `e2e/bots.spec.ts`] → one helper
  that opens settings through the bot menu, used everywhere.
- [Unarchived changes `compact-bot-tab-header` and `bot-composer-grows-with-text`
  describe the old header and an always-three-line composer] → this change's
  delta replaces Bot tabs in full (its narrow-header menu and focus return are
  carried by Bot menu), and `bot-composer-grows-with-text`'s minimum now holds
  "while it is focused or holds text". Archive those two before this one so
  this change's Bot tabs block lands last.
- [Needs you now lands on a tab titled "<bot> settings", where Sessions holds
  the permission decision] → Sessions has always been where that decision is
  made; the title says which bot. Revisit if people look for it in Chat.
- [A folded composer hides Attach from someone who only uses the pointer] →
  one click into the box reveals it; drop and paste still work while folded.
- [Two new bare icons weaken rule 35] → each is scoped to one place in the
  exceptions table and has a spoken name and tooltip.

## Migration Plan

Renderer only. A restored layout with a `bot` tab keeps working; it simply has
no Configure mode. Rollback is a revert.

## Open Questions

None.
