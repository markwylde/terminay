## 1. Reproduce

- [x] 1.1 Write tests for terminal close, leftovers at start and MCP on the workflow of a terminal whose session has ended, and run them on unchanged code; verified by their failing output, kept for the pull request

## 2. Server

- [x] 2.1 Delete a terminal's workflows when it has left the workspace and is not running, and only end them while its tab is open; verified by composition tests in both orders
- [x] 2.2 Delete a bot's workflows with the bot, and finish when a file cannot be removed; verified by a composition test through the bot client
- [x] 2.3 At start, delete workflows with no owner, keep bots' on a server without bots, and set corrupt copies aside; verified by store and composition tests
- [x] 2.4 Change, title, report on and delete a workflow by its id, open or ended, within the client's boundary, and list everything on request; verified by composition tests with a bound client

## 3. MCP

- [x] 3.1 Reach any workflow in reach by its id and list all in pages; verified by adapter tests for bot, chat, workspace and project reach
- [x] 3.2 Update tool descriptions, the title hint, approval wording and recorded bot actions, asking nothing about a workflow out of reach; verified by the MCP and bot action suites

## 4. Workflows page

- [x] 4.1 Offer Delete… with a confirmation in Stack, List, Columns and the narrow workflow page, and say when it fails; verified by the workflows Home UI suite
- [x] 4.2 Say "Ended" for an ended workflow on Home, in its widgets and in messages, and open its tab if it is there; verified by the Home model, overview and Bots browser suites
- [ ] 4.3 Drive the delete in the built app and capture it in light and dark; verified by `npm run test:e2e` on the Home workflows test and its screenshots

## 5. Finish

- [x] 5.1 Sync the deltas into the main specs and tag the tests; verified by `node scripts/spec-coverage.mjs`
- [ ] 5.2 Run the affected tests, typecheck, lint, `check:ui`, spec coverage and `openspec validate --all`; verified by their exit codes
- [ ] 5.3 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
