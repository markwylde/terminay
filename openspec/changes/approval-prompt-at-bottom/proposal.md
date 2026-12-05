## Why

When an agent in a terminal asks for permission through Terminay MCP, the prompt appears as a band across the top of the terminal's pane (issue #895). The user is working at the bottom of the pane, where the agent's latest output and input line are, so the request is far from where their eyes and keyboard are. The prompt belongs at the bottom of the tab, beside the agent's latest output.

## What Changes

- The inline MCP approval prompt in a terminal's pane moves from above the terminal output to the bottom of the pane, below the output and the minimised app-window rail, in the desktop, web and mobile layouts. On a phone it sits above the terminal keys row.
- Open app windows end above the prompt, and the bottom notices (input, open path, paste and drop progress, connection retry) and the dictation overlay move up by the prompt's height, so nothing covers it.
- Its accent line moves from its bottom edge to its top edge, so it still separates the prompt from the output.
- Opening "Show details" grows the prompt upward; the answer buttons stay pinned at its bottom, in view, even in a short pane.
- The prompt's content, wording, buttons, decisions and attention signals do not change. Chat approvals are unaffected.
- The design-system rule on live prompts (rule 50), its guide page, its listed exceptions and the `terminay-ui` skill name the approval prompt as the one row that may take rows from a terminal, at the bottom of its pane.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-permissions`: "Inline approval prompt" places a terminal caller's prompt at the bottom of the terminal's pane, below the output, clear of app windows and notices.
- `terminal-workspace`: "The chrome around a terminal uses shared parts" states that the approval strip is a bottom row that reserves its own height, instead of saying the chrome stays where it was and never resizes the terminal.

## Impact

- `src/components/TerminalPanel.tsx`: renders the approval strip after the app-window rail and before the phone keys row.
- `src/components/McpApprovalStrip.tsx`: publishes its height to the pane as `--terminal-mcp-approval`; doc comment.
- `src/App.css`, `src/components/dictationOverlay.css`: the strip's separator moves to its top, its actions are pinned to its bottom and it stacks above the workflow drawer's overlay; bottom overlays and dictation add the strip's offset to theirs.
- `packages/design-system/rules/5-terminals-and-workspace.md`, `packages/design-system/kitchen-sink/public/guide.html`, `.agents/skills/terminay-ui/SKILL.md`, `.claude/skills/terminay-ui/SKILL.md`: rule 50 and its exception.
- `packages/design-system/test/rules.test.mjs`: rule 50 and the guide's exceptions table agree.
- `e2e/app-windows.spec.ts`: an open app window ends above a pending approval.
- `e2e/mcp-approvals.spec.ts`: a test that the prompt sits below the output at the bottom of the pane, grows upward with details, keeps its buttons in view, and works at phone width.
- No server, wire, preload or security-boundary change.
