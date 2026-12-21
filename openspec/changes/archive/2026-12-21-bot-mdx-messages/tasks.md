## 1. Server

- [x] 1.1 Replace `widget` with `mdxRevision`, the 32 KiB limit and a compiled-content operation in the protocol, transcript item and `BotMessagesClient`; verified by typecheck and client tests
- [x] 1.2 Compile MDX to a function body, rewriting `react` imports, refusing others, and reading `<style>` as CSS; verified by unit tests for mistakes, imports, re-exports, `import()` and undefined components
- [x] 1.3 Store MDX on the latest revision only, hash it into the idempotency key, strip it from earlier rows on edit and delete, drop a stored `widget`; verified by store tests that read the log file
- [x] 1.4 Redact, then compile, then check the execution again, before storing, in post and edit; verified by runtime tests, including a token inside MDX and an execution revoked meanwhile
- [x] 1.5 Serve compiled content to clients under bot authority, and source slices to `chat_get` with `part: "mdx"`; verified by protocol and runtime tests

## 2. Tools and briefing

- [x] 2.1 Change the `chat_post`, `chat_edit` and `chat_get` contracts and descriptions; verified by runtime tests, including that `widget` is refused naming `mdx`
- [x] 2.2 Rewrite the widget text of the live-message and workflow notes for MDX; verified by briefing tests that compile the example

## 3. Chat

- [x] 3.1 Move the banner's frame wiring, tokens and focus guard to a shared hook; verified by the banner's existing unit and E2E tests
- [x] 3.2 Add the message view source: no-network policy, kit without the edge, links only; verified by view-document and bridge unit tests
- [x] 3.3 Build and commit the React guest script, with a test that fails when it is out of date, run by `smoke`; verified by that test and by browser tests of errors, string styles and state
- [x] 3.4 Draw message MDX in the main stream and thread panel, sized to its content, running only near the view and through a hidden tab, with notes for content that left and a host without the sandbox; keep the thread panel at its latest reply as content grows; verified by the Bots browser suite at 1280px and 390px
- [x] 3.5 Delete the widget parser, view, styles and tests; verified by a search for `widget` in the bot code, which finds only the load-time drop and its tests

## 4. Finish

- [x] 4.1 Update the main specs, the purpose of `bot-live-messages`, and `@covers` tags, without growing `coverage-gaps.json`; verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`
- [x] 4.2 Add an E2E test in Electron covering styling, state, a link, no network and both appearances, with screenshots beside the widget's from `main`; verified by `npm run test:e2e`
- [x] 4.3 Run lint, typecheck, `check:ui` and the affected suites; verified by their exit codes
- [x] 4.4 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
