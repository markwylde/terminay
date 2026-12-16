## Context

The Terminay MCP adapter (`apps/terminay-server/src/mcp/stdio.ts`) registers every tool with a description, and agents choose a tool by matching the user's words against those descriptions. The user's name for the floating window an agent opens in a terminal is "Terminay window"; the specs call the same thing an app window. Today the phrase appears in `open_terminal`, `focus_terminal`, `split_terminal` and, through the shared view note, every workspace view tool, all meaning the desktop window or browser tab the agent talks from (ADR-0070). It never appears in `show_window`'s description. The workspace window tools also say "window" throughout. So "show me X in a Terminay window" matches the wrong tools.

`show_window` today takes only an HTML document of at most 512 KiB, inline or from a UTF-8 `html_file`, and runs sandboxed with no filesystem. It needs a calling terminal: chats and bots get `unsupported_op`.

## Goals / Non-Goals

**Goals:**

- An agent asked for a Terminay window finds `show_window` from the descriptions alone.
- An agent holding a file, image or preview knows `show_window` can show it and how to do it today.
- "Terminay window" means one thing across Terminay's own tools.

**Non-Goals:**

- Renaming any tool. Renaming `show_window` would break prompts, skills and saved workflows that name it; the description change fixes the matching.
- Raising `show_window`'s 512 KiB limit, taking an image path, or streaming files to the page: issue #1290.
- Connected MCP servers' tools, which pass through verbatim.

## Decisions

- **Claim the phrase for `show_window`.** Its description starts by calling the window a Terminay window, a small floating window in the terminal, and lists files, images and previews among its uses. The alternative, a separate "show file" tool, would duplicate `show_window` and leave the phrase ambiguous.
- **Say how to show a local image now.** Until #1290, the description tells the agent to embed an image as a `data:` URI and that `html_file` takes only an HTML document. Without this, an agent sent to `show_window` with a PNG passes the PNG as `html_file` and fails.
- **Call the screen the agent talks from "the Terminay view".** The specs already use "app window" for what `show_window` opens, so "app window" cannot name the desktop window. "View" matches the code (`workspaceView`) and covers both the desktop window and a browser tab. The view note, `open_terminal`, `focus_terminal`, `split_terminal`, the bot MCP note, Pixel's instruction and the workspace view's error messages change; `create_project` says its `window` is a workspace window.
- **Errors point to `show_window` too.** An agent that picked the wrong tool reads its error next. `renderer_unavailable` results said "This host cannot show anything in a Terminay window", which is how the agent in #1288 concluded it could not be done. They now speak of the Terminay view, and those that mean "nothing to show this in" name `show_window` from a terminal.
- **Point across, both ways.** `open_file` names `show_window` for a floating preview; each workspace window tool says a workspace window is a group of projects, not a Terminay window, and names `show_window`. Pointers say `show_window` opens from a terminal, so a chat or bot is not sent into `unsupported_op`.
- **Test the contract on the listed tools.** `node --test` cases start the real stdio adapter against a stub control socket, list the tools, and check the descriptions, including a case-insensitive check that no tool outside `show_window`, `close_window` and `list_windows` uses the phrase except as "not a Terminay window".

No security or architectural boundary is crossed: this changes text the adapter and bot service already send; authority, scope, approval and limits are untouched.

## Risks / Trade-offs

- [Descriptions grow longer] → Each addition is one or two sentences.
- [A future description reuses "Terminay window"] → The test fails on any Terminay tool outside the three that uses the phrase.
- [A large image still does not fit in 512 KiB] → The description says the limit; #1290 removes it.
