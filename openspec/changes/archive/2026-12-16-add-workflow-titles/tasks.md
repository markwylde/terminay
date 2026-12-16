## 1. Server record and operation

- [x] 1.1 Add `title` to `Workflow`, its 120-character bound and validator, and lenient loading of stored titles; verified by server-core unit tests for valid, trimmed, empty, 120 emoji, over-bound, control-character, non-text, and missing titles, and recovery from the previous copy of a record whose title is not text
- [x] 1.2 Accept a title on create (both forms) and start launched workflows with none; verified by server-core tests that the template is unchanged and a replacement starts untitled
- [x] 1.3 Add `WorkflowStore.setTitle` and the `workflow.set-title` command with exact-target authorisation and the required workflow id; verified by tests for durability across restore, failed write, unchanged title, a replacement between reading and titling, no workflow, unrestorable, and a target outside the caller's boundary

## 2. MCP tools

- [x] 2.1 Parse `title` on `create_workflow` and add `set_workflow_title` through parser, adapter, dispatcher, control endpoint, host approval text, and stdio; verified by `workflow-tools`, `stdio`, `mcp-permissions`, and `mcp-app-control` tests
- [x] 2.2 Return `title`, and `title_hint` while untitled and unfinished; verified by tests over create, get, update, set, titled, cleared, finished by done and by skipped, and reopened, and by a test that the hint is identical for different workflows
- [x] 2.3 Drive a maximal workflow through stdio with a 120-emoji title, and with quote-heavy text, and untitled with its hint; verified by that test reading each back in full
- [x] 2.4 Ask for a title in the tool descriptions and the launch and resume text; verified by protocol text tests and the stdio description test, with launch text still bounded

## 3. Bots and chats

- [x] 3.1 Record `set_workflow_title` as a bot action that quotes the redacted title and links to the terminal, and word it in the chat activity; verified by action wording and bot action tests

## 4. Client

- [x] 4.1 Carry `title` in client-core's validated workflow, as none when absent; verified by client-core tests
- [x] 4.2 Add the label functions and use them in Home's rows, filter, sort, and grouping; verified by `workflows-home-model` tests
- [x] 4.3 Lead with the label on the wide columns, compact rows, compact detail page, and Workflows widget, with the name and terminal title secondary and unrepeated; verified by `workflows-home-ui` and `home-overview-items` tests
- [x] 4.4 Lead with the title in the panel, rail, drawer, strip tooltip, removal confirmation, Resume entry (found by title and by name), and replace confirmation; verified by `workflow-ui` tests, including equal title and name, a cleared title, and long headings at the 200-pixel panel
- [x] 4.5 Give the phone row and detail page a line for the name, separately shortened project and terminal, an age that always shows, and a visible progress bar; verified by the phone end-to-end test with long names

## 5. Verification

- [x] 5.1 Add an end-to-end test that titles a workflow over MCP and sees it on the panel, the wide section, and the phone section, with screenshots; verified by `npm run test:e2e`
- [x] 5.2 Carry this change's additions into the sibling deltas that copy the same requirements, and sync this change's deltas to the main specs; verified by comparing each sibling's requirement block with the synced main spec
- [x] 5.3 Run `openspec validate --all` and `openspec validate --all --archived`, lint, typecheck, and the affected suites; verified by no failure that main does not already have
