## 1. Authoring and message text

- [x] 1.1 Return a copyable terminal tag from the authorized listing and document it in bot runtime help and the briefing. Verify that addressable tabs get a tag and detached sessions, out-of-scope terminals and callers without Terminay control gain no listing data.
- [x] 1.2 Extend the shared bot-text parser and excerpt helper. Test mixed workflow and terminal tags, each limit and overflow behavior, malformed tags, code spans and blocks, mid-paragraph placement and ordinary words around references. Verify that human-authored text stays literal.
- [x] 1.3 Verify that real notification and thread-summary paths omit tag markup and target metadata, with “Terminal link” for a terminal-only bot post.

## 2. Live row and workspace navigation

- [x] 2.1 Resolve the terminal instance against the authorized projection for the message's server. Exercise same-title tabs, a cross-server handle collision, a handle reused after restart, a moved tab, a live inaccessible tab, and a delayed projection. Assert missing and unauthorized targets expose no metadata or focusable control.
- [x] 2.2 Render the shared row in Chat and Thread. Verify title and icon updates, activity gating, loading and unavailable states, and that live updates preserve the edit state, unread state and reading position.
- [x] 2.3 Route click, Enter and Space through existing project, folder and terminal navigation. Verify legacy folderless tabs, navigation after re-home and a target that disappears before activation. Check that a bot can quote a known tag without gaining any target data or control.

## 3. Verification

- [x] 3.1 Cover all three `bot-message-log` requirements with exact `@covers` tags. In the app, have a bot post in Chat and in a thread with two projects holding identical tab titles. Change each tab's activity independently, then activate the reference in the thread and assert the correct project, folder and focused session. Drive session-handle reuse through a controlled projection fixture and assert the original row stays unavailable and inert.
- [x] 3.2 Run targeted Electron E2E through the shared heavy-command lock with `npm run test:e2e`. Verify narrow touch activation and wide mouse and keyboard activation. Check both available and unavailable rows fill the pane, including with a long title, and that the status word stays visible. Capture Chat and Thread screenshots in both appearances for the pull request.
- [x] 3.3 Run the applicable lint, typecheck, bounded tests, OpenSpec validation, width-cap lint and spec coverage. Record the feature's reproduction exemption and test results in the pull request.
