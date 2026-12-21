## Context

ADR-0220 draws a bot's HTML as React elements from a closed set of parts. It rejected a frame per message because "none of them needs a script". The user has since asked for the opposite: bots embed what they want, in a sandboxed frame.

The banner (ADR-0180) already runs a bot's page in the ADR-0038 proxy under the ADR-0042 no-network policy. The Documentation preview compiles MDX on the server and runs it in a different frame that may use the network and per-project storage.

## Goals / Non-Goals

**Goals:** a bot can render anything a page can, with no network; nothing it writes reaches Terminay's page; a bot learns of a mistake when it posts; a long chat stays light.

**Non-Goals:** buttons that act on the bot or post as the user (the banner's declared actions remain the only way); packages or files imported by a message; remote images; MDX from users, or from a bot in another bot's channel; Markdown tables, which need a plugin the server does not have (HTML tables work).

## Decisions

**MDX is a field beside the text, `mdx`, not the text itself.** Notifications, search, excerpts, quotes and `<workflow>` tags work on plain text, and a workflow is drawn by Terminay with live data the sandbox may not have. Making `text` MDX would break all of these, and any message with a stray `<` or `{`.

**It runs in the banner's sandbox, not the Documentation preview's.** This crosses the boundary between model-authored, untrusted content and the privileged workspace page. The frame is the ADR-0038 proxy: opaque origin, no preload, no storage, no protocol. The policy is the ADR-0042 one: no network at all. The preview's frame allows `connect-src https:`, which would let a message carry chat content away.

**A message frame may ask for one thing: to open a link.** The bridge accepts start-up, size and link requests. An action call is refused. The proxy passes on a link only on a recorded gesture, and the workspace opens at most one a second.

**The server compiles; the client never does.** This crosses the boundary between a bot's input and the server: untrusted text is parsed there. Compilation turns MDX to a function body with `@mdx-js/mdx`; the server parses and never runs it. The bot gets the error, one compiler decides what is valid, and the workspace bundle gains no compiler. Source is what is stored, so a compiler upgrade applies to old messages. Compiled code is made on request and kept in an in-memory cache of the last 32, by a digest of the source. It is at most 512 KiB, and travels as any large answer does (ADR-0179). Redaction comes first, then compilation, then a fresh check that the execution may still post. The alternative, compiling in each client, adds a large chunk and reports errors to the user instead of the bot.

**`react` is the only import.** `import { useState } from 'react'` is rewritten, before MDX lowers its imports, to read the React in the frame. Any other import, re-export, `import()` and `import.meta` is refused with a message naming it, as is a component nobody defined. Hooks therefore work and nothing needs resolving.

**The frame's script is a committed bundle** of React and a small renderer, built by a script and checked by a test, as ADR-0039's mirror scripts are. A document assembled as text cannot load a chunk. It is loaded only when a message has MDX. The renderer shows a one-line error when the content throws, at its top level or in a component.

**Bots write HTML, so common HTML works.** MDX reads `{` in `<style>` as JavaScript, so a `<style>` element's contents are wrapped as a string before compiling, leaving fenced and inline code alone. React throws on a string `style`, so the frame sets it as the attribute it is. `class` already works.

**Compiled code is passed as an inert string** and added as a script element from inside the frame, so nothing in it can end the element that carries it.

**Terminay's kit loads first, and weighs nothing.** Plain MDX looks like Terminay in both appearances, and any rule the bot writes wins. The kit is the banner's, without its edge padding.

**Frames run only near the viewport.** A frame is created when its message comes within a screen or so, and removed when it is several screens away, holding its height so Chat does not move. A hidden tab has no size, which is told apart from being far away, so hiding one stops nothing. That a message's content closed itself is remembered outside the frame. This answers ADR-0220's objection to dozens of frames. The cost is that a component's state is lost when its message is scrolled far away.

**Height follows content up to 1200 px, then the frame scrolls.** A frame starts at the height it last had, or one line. The thread panel, which follows only its own rows, learns to follow their growth. The width is the message's; there is no width cap. The height cap exists because a page sized to its own frame would otherwise grow forever.

**32 KiB of source, kept only on a message's latest revision.** The log is capped at 16 MiB and rewritten on each save, and an edited message keeps eight revisions. So the source is removed from earlier rows on an edit and a delete. Every read of a message carries `mdxRevision`, the revision that last changed its MDX, in place of the source: it says there is MDX, and lets a client keep a running frame when only the text changed. `chat_get` with `part: "mdx"` reads the source in slices, as `banner_get` does, since the answer is bounded at 8 KiB.

**The banner's frame code is shared, not copied.** The bridge wiring, theme tokens and focus guard move from the banner to a hook both use, so a fix to the boundary reaches both. The caller says where the focus goes back to: a frame in a thread returns it to the thread's composer.

## Risks / Trade-offs

- [A page navigates itself, carrying data in the address] → The proxy refuses the load and removes the frame, and Chat says so. A browser may open a connection first: the gap ADR-0038 records, equal to the banner's.
- [WebRTC is not blocked by Chromium's policy] → The same recorded gap as the banner. No new channel is added.
- [A message imitates Terminay's own controls] → It is drawn only inside its bot's message, under the bot's name, and cannot act.
- [A script loops forever] → The frame may share Terminay's renderer process, as the banner's does, so a loop can stall the window. The bot is told to keep scripts light. This is accepted, not solved.
- [Compiling costs server time] → Source is bounded at 32 KiB, and results are cached. That is not enough alone: MDX takes quadratic time on some input, and 32 KiB of `_a*` held the thread for 8 s. So it compiles on a worker thread, one message at a time, with 256 MiB of memory and five seconds; past either it is refused and the thread is replaced. Desktop's build has an entry for the worker beside its bundle.
- [A host cannot run the proxy] → The text stands alone and a note says why.

## Migration Plan

A stored `widget` is dropped when the log is read, so such a message shows its text. An older client ignores `mdxRevision` and shows the text; a newer client on an older server never sees it. A bot that still sends `widget` is told the accepted fields.

`bot-live-status-messages`, still open, specified the widget. Its deltas are already in the main specs, so it must be archived without applying them again.

## Open Questions

None.
