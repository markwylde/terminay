## 1. Design system and rules

- [x] 1.1 A page header's content has no width cap, so its actions end with the cards. Verified by `e2e/design-system.spec.ts` (every part starts on the edge, 320 to 1440px).
- [x] 1.2 A section with no title keeps a 16px gap under the header from 600px. Verified by `e2e/design-system.spec.ts` (list card entry).
- [x] 1.3 Code in a card is as wide as the card. Verified by `e2e/design-system.spec.ts` ("code in a card is as wide as the card").
- [x] 1.4 A `FilterStrip` option carries `data` attributes. Verified by `scripts/forge-ui.test.mjs`.
- [x] 1.6 The shared Needs you mark is the urgent red, with its ring. Verified by `e2e/design-system.spec.ts` ("Needs you is marked in the urgent colour").
- [x] 1.5 Rules 2, 20, 23, 26 and 54, the visual guide and both copies of the `terminay-ui` skill record the epic's decisions. Verified by `packages/design-system/test/*.test.mjs` and by `diff` of the two skill copies.

## 2. Project screens

- [x] 2.1 Files, Changes, Agents, Documentation and the Git tab's rows start 16px in and step 16px a level. Verified by `e2e/file-explorer-sidebar.spec.ts`, `e2e/agent-status-sidebar.spec.ts` and the after screenshots.
- [x] 2.2 The Folders column uses the shared More glyph. Verified by `e2e/linked-folders.spec.ts`.
- [x] 2.3 One wording for new files and folders, renames, the Kanban column and the macro dialog. Verified by `e2e/file-explorer-sidebar.spec.ts`, `e2e/folder-panel.spec.ts` and `e2e/linked-folders.spec.ts`.
- [x] 2.4 The terminal link menu reads Copy text, Copy link, Open link, Open in browser. Verified by `scripts/terminal-context-menu.test.mjs` and `e2e/terminal-touch-tui.spec.ts`.
- [x] 2.5 A folder counts "1 file · 1 folder", and under 600px a List row is the name over one line of details. Verified by `e2e/folder-panel.spec.ts` and the after screenshots.
- [x] 2.6 Waiting text uses the ellipsis character. Verified by `e2e/ai-tab-metadata.spec.ts` and `e2e/keyboard-shortcuts.spec.ts`.
- [x] 2.7 The macro parameter dialog's buttons are the package's, action first. Verified by `npx tsc --noEmit`; no E2E reaches this dialog.

- [x] 2.8 Under 600px a folder list heads only Name, and its other sorts are in More. Verified by `e2e/folder-panel.spec.ts`.
- [x] 2.9 The folder and file viewers' pages use the shared page colour. Verified by the after screenshots at 390px and 1280px.

## 3. Home, forge and automation

- [x] 3.1 Automations, Workflows and Recordings do not repeat the page's name above their first card. Verified by `e2e/automations-ui.spec.ts`, `e2e/workflows.spec.ts` and `e2e/recordings.spec.ts`.
- [x] 3.2 Workflow tiles and their toolbar sit on the card's box from 600px and reach both edges on a phone. Verified by `e2e/workflows.spec.ts`, `e2e/workflows-narrow.spec.ts` and the after screenshots.
- [x] 3.3 Pull request and issue scopes are a filter strip. Verified by `scripts/forge-ui.test.mjs` and `e2e/forge-pull-requests-and-issues.spec.ts`.

## 4. Bots

- [x] 4.1 Search and filters share one card, tiles line up with the cards, and the page's name is said once. Verified by `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`.
- [x] 4.2 Clear chat asks through the shared confirmation; in-row delete confirmations start on Cancel. Verified by `e2e/bots.spec.ts` and `scripts/bots-ui.test.mjs`.
- [x] 4.3 Chat, triggers, build output and files start on the page's edge; raw colours are tokens. Verified by `scripts/bots-ui.test.mjs` and `node scripts/ui-adherence/counts.mjs`.

## 5. Settings and management windows

- [x] 5.1 A macro's and a workflow's Description is a two-line field at the card's width. Verified by `e2e/macros.spec.ts` and `e2e/workflows.spec.ts`.
- [x] 5.2 Macros and Workflows show one saving status; a collection says its category once. Verified by `e2e/settings.spec.ts` and `e2e/settings-visual.spec.ts`.
- [x] 5.3 Collection details reach both edges on a phone; the MCP install window has no empty strip. Verified by `e2e/settings-places.spec.ts` and `e2e/mcp-install-targets.spec.ts`.
- [x] 5.4 Settings' own palette points at the package's tokens and its unused rules are gone. Verified by `node scripts/ui-adherence/counts.mjs`.

## 6. Phone

- [x] 6.1 Deleting an automation on a phone offers Undo in a toast along the page's bottom edge. Verified by `e2e/compact-section-pages.spec.ts`.
- [x] 6.2 Deleting a recording on a phone offers Undo the same way. Verified by `e2e/compact-section-pages.spec.ts`.

## 7. Checks

- [x] 7.1 The recorded counts match after the falls. Verified by `npm run test:ui-adherence` and `node scripts/ui-adherence/counts.mjs`.
- [x] 7.2 The rule reviewer has no "Must fix" left. Verified by `node scripts/ui-adherence/review.mjs main HEAD`.
- [x] 7.3 `openspec validate design-epic-review-fixes --strict` passes.
