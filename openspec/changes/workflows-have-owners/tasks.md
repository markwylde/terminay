## 1. One list of workflows on the server

- [x] 1.1 Store a record per workflow with an owner, take over the per-session files, and bound what is kept; verified by store tests including a crash, unreadable copies and a restart
- [x] 1.2 End a terminal's workflows with its session and delete a bot's with the bot; verified by store and composition tests
- [x] 1.3 Read, list, change and remove any workflow by id within the caller's reach, keeping the answers older clients read; verified by composition tests with a client bound to another project
- [x] 1.4 Name the workflow in launch and resume text when a terminal has several; verified by launch text and composition tests

## 2. Agents

- [x] 2.1 Add `list_workflows`, `update_workflow` and `delete_workflow`, and `workflow_id` and `pull_request_url`, with permission groups and approval wording; verified by the MCP suites
- [x] 2.2 Give bots `workflows_*` runtime tools bound to their own workflows, with answers inside the response bound; verified by runtime tests including the largest workflow
- [x] 2.3 Brief bots to use a workflow and show its tag; verified by briefing tests

## 3. Screens

- [x] 3.1 List several workflows in the terminal's panel and drawer, and cover them all with its dial; verified by the workflow UI suite and an end-to-end test
- [x] 3.2 Launch without asking, and offer Resume for each unfinished workflow; verified by Command Bar tests
- [x] 3.3 List bots' and closed terminals' workflows on Home; verified by the Home model, UI and overview suites
- [x] 3.4 Draw a workflow in a message from its tag, opening to its steps; verified by parser tests and the Bots browser suite at 1280px and 390px
- [x] 3.5 Add the bot's Workflows page and its part of the context rail; verified by the Bots browser suite
- [x] 3.6 Show a named pull request with the checks already known for it; verified by the Home model suite

## 4. Finish

- [x] 4.1 Run the affected tests, typecheck, lint, `check:ui`, spec coverage and `openspec validate`; verified by their exit codes
- [ ] 4.2 Open a pull request on `origin` and get every status to success or skipped; verified by reading the statuses back
- [ ] 4.3 Tell the Terminay bot's `implement-task` skill to keep a workflow per issue once the running server has the tools; verified by reading the skill back and by the next issue's chat
