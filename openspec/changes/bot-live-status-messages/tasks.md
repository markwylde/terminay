## 1. Messages on the server

- [x] 1.1 Add `widget`, `hasWidget` and the size limit to the protocol types; verified by typecheck
- [x] 1.2 Store a widget with a post, validate it, hash it into the idempotency key, drop it on delete and leave it out of lists; verified by store tests
- [x] 1.3 Add a bot edit to the store: own posts only, revision-checked, no-op safe, bounded revisions; verified by store tests including 500 edits and a page begun earlier
- [x] 1.4 Add the service path with redaction, the live-execution check and per-bot ordering; verified by runtime tests

## 2. Runtime tools and briefing

- [x] 2.1 Add `chat_edit`, the `widget` argument on `chat_post`, and load `chat_edit` up front; verified by runtime and bridge tests
- [x] 2.2 Add the live-message guidance to the briefing and both tool descriptions; verified by briefing tests

## 3. Chat

- [x] 3.1 Parse a widget into known parts; verified by unit tests with hostile markup
- [x] 3.2 Draw the widget in the main stream and thread panel with design-system tokens; verified by the Bots browser suite at 1280px and 390px, with screenshots

## 4. Finish

- [x] 4.1 Run the affected tests, typecheck, lint, `check:ui`, spec coverage and `openspec validate`; verified by their exit codes
- [ ] 4.2 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
- [ ] 4.3 Put the new wording in the Terminay bot's `implement-task` skill once the running server has `chat_edit`; verified by reading the skill back and by the next issue's chat
