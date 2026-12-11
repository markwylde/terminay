## Context

The GitHub and Gitea extensions already publish typed worktree properties — a pull request (number, title, credential-free HTTPS URL, state, mergeability) and a checks summary — for each worktree of an open project (ADR-0029). The server validates them and delivers them only on that project's subscription; the renderer's folder workspace copies each folder's facts onto every panel of its window-local workspace inventory (`worktreeFactsFromProperties`). The dashboard's rows and the Home Pull requests widget already read those facts. Forge credentials stay in the server vault, bound per extension and origin; freshness is the extensions' event-first refresh and the owner-approved poll (ADR-0028, ADR-0029).

Home's workflow views are read-only (ADR-0097) and share the collection frame and Stack/Columns/List vocabulary (ADR-0186). Each joins a workflow to the inventory entry of its terminal's session: `HomeWorkflowItem` (Workflows widget) from the entry, `WorkflowsHomeRow` (section, phone list and page) through `row.panel`, a `DashboardPanelRow` that already carries `worktree`. So the pull request of the folder a workflow's terminal stands in is already in hand, minus its URL.

## Goals / Non-Goals

**Goals:**
- Show a workflow's folder pull request — number, state, checks tone and count — in the Workflows widget, columns, Stack cards, List rows, the phone list, and the phone workflow page.
- Let a column, Stack card, or phone workflow page open the pull request in the browser.
- Show nothing when the folder has no pull request, for any reason.

**Non-Goals:**
- New forge requests, polling, caching, or credential handling in the renderer or Home.
- A terminal whose own working directory differs from its folder's worktree; the folder is the worktree boundary Terminay models.
- The Needs you widget, which lists what needs the user and stays as it is.
- Listing individual checks on Home, or a checks control; the Folders row does that.
- Matching pull request numbers or titles in the Workflows text filter.
- Checks without a pull request (a branch build): the issue asks for pull request status.

## Decisions

1. **Reuse the inventory's worktree facts.** `HomeWorkflowItem` gains `worktree` from the entry it joins; section views read `row.panel.worktree`, so there is one source and no copy on `WorkflowsHomeRow`. Rejected: subscribing to worktree properties from Home (a second subscription spanning projects in one component), and resolving the terminal's cwd and querying git or the forge (a new privileged path and a poll needing approval under ADR-0028). Boundary: the inventory is window-local renderer state already scoped to the window's projects; no project or session boundary is crossed.
2. **Carry the URL in the inventory facts.** `WorkspaceInventoryWorktreeFacts.pullRequest` gains `url`: the server-validated, credential-free HTTPS URL the Folders row already opens. Boundary crossed: renderer → host, through `openExternalUrl` (`os.open-external` on the desktop, `window.open` with `noopener,noreferrer` on a browser client), the guarded external-link path the Folders row and forge views use. The URL was checked by `validateWorktreeProperties` on the server and again by `safeHttpsUrl` when the renderer read the properties.
3. **One presentation module.** `src/workspace/workflows/workflowPullRequestModel.ts` (presentation) and `WorkflowPullRequest.tsx` (component) turns facts into `{ number, state?, checks?: { count, word, tone }, words, linkName, tooltip }`, or nothing when there is no pull request, reusing `pullRequestChip`, `checksChip`, `checksTone`, `pullRequestAccessibleName`, and `pullRequestTitle`. Checks are dropped when `failed + pending + passed` is 0. A `WorkflowPullRequest` component renders the link and a non-interactive checks chip whose title is the counts without "Show checks". Shared within Home's workflow views only; the Folders row and dashboard chips keep their own markup, so the design-system package gains nothing.
4. **Placement per view.**
   - Column: a line after the progress line, never directly under the heading, so the heading's enlarged `::after` hit area cannot overlap the link; the heading keeps the header's full width (#839).
   - Stack card: inside the card's body (`children`, raised above the card's press overlay), before the strip, so the trailing-edge invariant of the header is untouched.
   - List: the words in the row's detail line, after the current step. Home's List shows that line and not its columns, since no `tds-pane` container holds it; a new column would stay hidden and widen the grid.
   - Widget row: the words appended to the detail line after the current step, and shown alone when there is no current step.
   - Phone list row: the words in the row's `meta` context line; phone workflow page: the link after the name and terminal lines.
5. **Colours from tokens.** Checks use `--tds-failed`, `--tds-working`, and `--tds-done`; the state is said in words (`merged`, `closed`, `draft`), so no new purple token is needed and `npm run check:ui` does not rise.
6. **End-to-end data path.** The test installs a fake worktree-insight extension through Settings › Extensions (as the forge test installs a fake forge source) that publishes properties for every worktree of a real git repository, and stubs `shell.openExternal` in the main process to record the opened URL (as the What's new test does).

## Risks / Trade-offs

- [Several terminals in one folder share one pull request] → Intended; it matches the folder row.
- [Stale facts while the forge is unreachable] → Shown as the Folders row shows them; the extension's refresh owns freshness, and cleared properties remove the pull request.
- [Home is dark whatever the system setting] → Screenshots are taken with the system set to light and to dark; both show the dark Home, which is the contract.

## Migration Plan

None: inventory facts are recomputed on every publish; nothing persisted changes.

## Open Questions

None.
