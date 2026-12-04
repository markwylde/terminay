# ADR-0172: Bot work sessions load the bot's own agent configuration

Status: accepted, supersedes ADR-0151 in part
Date: 2026-12-04
Supersedes: ADR-0151 (decision 3's case of Claude Code with an API key running `--bare`)

## Context

Bot executions ran Claude Code with `--setting-sources ""` and `--strict-mcp-config`, and with `--bare` when signed in with an API key. Those flags came from the host-side agent chat (ADR-0067), which runs the user's own CLI on their machine and must stay confined to Terminay's server. A bot instead runs in its own container (ADR-0089) and keeps its own MCP servers and settings (ADR-0090). With the lockdown, a server added with `claude mcp add` inside a bot worked by hand but never reached the bot's sessions, and settings never loaded.

ADR-0151 relied on an API-key launch running `--bare` to decide that such a launch does not load native memory. Without `--bare` that is no longer the case.

## Decision

1. **A work execution loads the agent's own configuration from the bot's home**, as the agent does when run by hand there. For Claude Code that means no `--setting-sources`, no `--strict-mcp-config` and no `--bare`, whatever the sign-in way. Terminay's servers are given with `--mcp-config` and win a name clash. For Codex, `~/.codex/config.toml` loads and Terminay's servers are `-c` overrides that take precedence.
2. **Terminay's own launch settings take precedence over the bot's.** A Claude Code work launch passes `--settings` with the agent's declared launch environment (the tool-shell prefix), the credential variable names, and native memory kept on at the declared location. These hold no secret. The bot's configuration therefore cannot stop the tool shell stripping credentials and runtime tokens from tool commands, hooks and configured MCP servers, or move its memory.
3. **The approval mode stays on the command line**, so a configured default mode cannot change it. In Ask me mode, permission rules and hooks in the bot's home decide the calls they cover; every other restricted call still asks.
4. **A remember execution keeps the full lockdown** (ADR-0152): no MCP servers of any origin, no settings, every tool off, and `--bare` with an API key.
5. **The host-side agent chat keeps its strict launch** under ADR-0067. This decision applies only to executions inside a bot's container.
6. **Every Claude Code work launch counts as one that loads native memory** when the ADR-0151 link is in place, so the memory index goes into the context block only for the other cases ADR-0151 lists.

## Consequences

- A bot's MCP servers, settings, hooks, plugins and `CLAUDE.md` work in its sessions as they do in its Shell. `CLAUDE.md` becomes a standing instruction source outside Memories; Terminay still writes none.
- A bot can change its own future sessions by editing its configuration, including allow rules that Ask me then honours. In Ask me mode that edit is itself an approval the user sees; one written while Autonomous survives a switch to Ask me. The container stays the boundary.
- Name-clash and settings precedence are CLI behaviour, so the in-image gate asserts them for each pinned version.
- The pinned settings keep Terminay's tool shell and memory working for a bot that does not set out to break them. They are not a boundary against the bot itself: same-user processes can read the credential, and under ADR-0170 the bot is root and can write managed settings, which outrank them.
- A broken server or hook in a bot's home affects that bot's sessions, as it does when run by hand.
- Each new driver states whether it loads the agent's own configuration. The default for a container bot is that it does.
