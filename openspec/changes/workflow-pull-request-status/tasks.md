## 1. Model

- [x] 1.1 Carry the pull request's URL in `WorkspaceInventoryWorktreeFacts`; verified by updating the `worktreeFactsFromProperties` case in `scripts/dashboard-agent-model.test.mjs`
- [x] 1.2 Add `src/workspace/workflows/workflowPullRequestModel.ts` (presentation) and `WorkflowPullRequest.tsx` (component) (number, state word, checks count, word and tone, link name, tooltip, plain words); verified by unit tests for open with failing checks, running checks, draft, merged, closed, a merge conflict tooltip, checks without a pull request, all-skipped and zero-total checks, and no facts
- [x] 1.3 Put the folder's worktree facts on `HomeWorkflowItem`; verified by `scripts/home-overview-items.test.mjs` cases for two workflows in one folder and a folder without facts
- [x] 1.4 Read section facts from `row.panel.worktree`; verified by a `scripts/workflows-home-model.test.mjs` case that rows carry the panel's facts

## 2. Views

- [x] 2.1 Workflows widget row shows the words after its current step, and alone when there is none; verified by `scripts/workflows-home-ui.test.mjs`
- [x] 2.2 Column shows the `WorkflowPullRequest` link and checks chip after the progress line, none for an unrestorable workflow, none without facts; verified by `scripts/workflows-home-ui.test.mjs` (markup, link name, tooltip) and the end-to-end test (activation)
- [x] 2.3 Stack card shows the link in its body, under the name beside a project swatch; a List row says it in its detail line; verified by `scripts/workflows-home-ui.test.mjs`
- [x] 2.4 Phone list row shows the words in its context line, and the phone workflow page shows the link; verified by `scripts/workflows-home-ui.test.mjs` rendering `WorkflowsCompactPage`
- [x] 2.5 Wire `onOpenPullRequest` from `App.tsx` to `openExternalUrl`; verified by typecheck and the end-to-end test
- [x] 2.6 Style with `--tds-*` tokens only; verified by `npm run check:ui` not rising and the screenshots at 960px and 390px

## 3. End to end

- [x] 3.1 Add `e2e/home-workflow-pull-request.spec.ts`: a real git repository, a fake worktree-insight extension publishing open #285 with failing checks, a workflow started over MCP; assert the widget, column, Stack, List and phone views, that the column link opens `https://…/pulls/285` through a stubbed `shell.openExternal` without leaving Home, a live change to merged, and clearing; capture screenshots with the system set to light and to dark; verified by `npm run test:e2e -- e2e/home-workflow-pull-request.spec.ts`
- [x] 3.2 Re-run `e2e/home-workflow-title-open.spec.ts`, `e2e/workflows-trailing-edge.spec.ts`, and `e2e/home-workflows.spec.ts`; verified by `npm run test:e2e` on those files

## 4. Checks and specs

- [x] 4.1 `npm run lint`, `npx tsc --noEmit`, `npm run test:workflow-ui`, and the workspace model tests, all bounded; verified by their exit status
- [ ] 4.2 Sync the delta into `openspec/specs/workspace-dashboard/spec.md`; verified by `openspec validate workflow-pull-request-status` and `openspec validate workspace-dashboard --type spec`, with `openspec validate --all` failing on no change that main does not already fail on
