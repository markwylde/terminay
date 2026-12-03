## Context

Rule 30 says "The primary comes first. A button's fill sits on the ruler". The shared `Confirm` follows it, rendering the verb then Cancel in `.tds-dialog-actions`, which has no `justify-content`, so the pair starts at the dialog's left edge. Product dialogs that build their own row reach the same result through `Actions` (`.tds-actions`, also left-aligned) or their own classes, and a few already do the opposite. An inventory of `src/` found:

- **Already Cancel then action, at the trailing edge:** `ServerUpgradeDialog`, `UpdatesPages` install confirmation, `commandBarWorkflows` replace confirmation (`.project-edit-actions`, `.workflow-confirm-actions`).
- **Action first, left or centred:** `App.tsx` project edit modal (≈1670) and macro parameter modal (≈6840), `NewBotDialog`, `BotChat` message editor, `ShellProfilesSettings` profile editor, `SharedEditTabRouteBody` (a dialog in the web build), `AppUpdateDialog`, `WorktreeSignInDialog`, the Settings leave prompt, `RemotePairingModal` (centred), `RootFolderBrowser` (Open, Cancel).
- **One button, left:** `MissedRunsNotice` (Dismiss).

**Inventory criteria.** A surface is a dialog when it is content-sized, has a backdrop (scrim, `*-backdrop`, `ModalBackdrop`, or a non-resizable `InPageWindow`) and holds focus (`aria-modal="true"` or a focus trap). `MissedRunsNotice` meets this: it is content-sized, with a backdrop and `role="dialog" aria-modal="true"`. The bot trigger editor and the bot image build page are full-height side sheets that hold a `Page`, not content-sized frames, so they keep page order. `role="alertdialog"` alone does not make a dialog.

Inline rows (editors on a page, cards, table rows, menus, banners, strips docked under a bar) keep primary first. These include `AutomationEditor`, `AutomationPanels`, the forge panels, `ExtensionManager`, connections and Git route cards, `BotFilesView`, `WorkflowOptionsMenu`, the server desktop strip, the app window send strip, and the terminal clipboard fallback strip. ADR 0159 defines a dialog as a content-sized frame with a backdrop that keeps focus. Those strips have no backdrop, so they are not dialogs. Recorded exclusions: the server desktop turn-off strip and the app window send strip are `role="alertdialog"` strips with no backdrop. The terminal clipboard fallback is docked in the terminal with no scrim, despite `aria-modal`. `WorkflowOptionsMenu` asks inside a menu popover. `CommandBar`, `CompactEdgeDrawer`, `TerminalActivityOverview`, `WorkflowPanel`, `WorkflowDrawer`, `ServerDesktopSurfaces` and the shell profile chooser are overlays with no button row. `McpInstallModal` has per-row buttons only.

## Goals / Non-Goals

**Goals:**
- One written rule (rule 30) that says where a dialog's buttons go, with rule 31 and the visual guide agreeing.
- `Confirm` and every product dialog follow it.
- A shared part for a dialog's button row, so product dialogs stop hand-rolling alignment.

**Non-Goals:**
- Native Electron message boxes (`dialog.showMessageBox`). The operating system lays those out to its own convention, which already puts the default button where the platform expects it.
- Inline rows, pages, forms and cards. They keep primary first on the ruler.
- Changing any button's wording, kind, focus or behaviour.

## Decisions

1. **Extend rule 30 instead of adding rule 63.** Rule numbers are cited from code comments, reviews and the UI adherence check, and rule 30 already owns button order. Rule 30 says: on a page the primary comes first, on the ruler; in a dialog the buttons sit at the trailing edge and end on the verb, with the way back just before it. Alternative: a new rule. Rejected because it splits one subject across two rules and renumbers nothing useful.

2. **Order in a dialog: other buttons, then the way back, then the action.** Most dialogs have two answers: Cancel, then the verb. A third button that is neither (Open release page, Never, Discard, Sessions) goes before the way back, so the action is always the last button and the way back sits next to it. This matches the macOS "Don't Save, Cancel, Save" layout without needing a split row. Alternative: put the extra button alone at the leading edge, as macOS does. Rejected: it adds a second alignment to learn, and our three-button dialogs are rare.

3. **The row is at the trailing edge at every width, including the phone sheet.** Alternative: full-width halves on a phone, as iOS alerts do. Rejected: rule 19 says buttons keep their own width, and one placement at every width is simpler to test.

4. **What counts as the action.** It is the dialog's primary or filled danger button, the one it exists to offer: the verb in a confirmation, Save in an editor, Restart to update in the update dialog. Every other button keeps the relative order it has today, so the change moves the action and the way back without reshuffling the rest.

5. **A shared `DialogActions` part.** The package exports `DialogActions`, which renders `.tds-dialog-actions` (now `justify-content: flex-end`). `Confirm` uses it, and product dialogs replace their own rows (`Actions` inside a dialog, `.project-edit-actions`, `.bots-dialog__foot`, `.app-update-dialog__actions`, `.worktree-sign-in-dialog__actions`, `.remote-pairing-modal__approval-actions`, `.settings-modal-actions`, `.workflow-confirm-actions`) with it, deleting CSS that only aligned buttons. The three dialogs that already comply (`ServerUpgradeDialog`, the `UpdatesPages` install confirmation, the workflow replace confirmation) are built from raw `button`s styled by their rows, so they keep their rows: moving them would restyle their buttons, which is outside this change. `inset` gives the row a page's inset for a dialog whose body is a page or form, as `Actions` had. Children are given in display order, so the order is visible in the JSX. Alternative: a `dialog` prop on `Actions`. Rejected because `Actions` carries page insets (`padding: 16px var(--tds-g) 8px`) that a dialog does not want. ADR 0156 puts repeated controls in the package, and this is one.

6. **Focus is unchanged.** `Confirm` still focuses Cancel. A product dialog keeps whatever focus it sets today. Moving the action last doesn't move focus.

7. **Tests follow the new geometry.** The reference edge is the trailing edge of the dialog's content box (the dialog's box minus its padding), which `.tds-dialog-actions` spans. The kitchen sink ruler check in `e2e/design-system.spec.ts` stops requiring a dialog row's first button to sit on the ruler, and checks instead that its last button's trailing edge matches that edge. New tests assert Confirm's order (Cancel, verb), focus on Cancel and placement at 390px and 960px, and that a three-button `DialogActions` with long labels wraps with every line ending at that edge and the action last. `e2e/macros.spec.ts` asserts the macro dialog reads Cancel, Type macro, ends at its trailing edge, and keeps the focus it had.

8. **`DialogActions` takes buttons only.** Its children are `Button`s (or the package's busy and disabled variants) in display order. Spacing is the 8px gap `.tds-actions` uses, and it wraps with `justify-content: flex-end`. Hints or text that sit beside a row (the folder browser's key hints) stay outside it.

No security or architectural boundary is crossed. All changes are in renderer UI and the design-system package.

## Risks / Trade-offs

- [Muscle memory: people used to the verb on the left may press Cancel] → Cancel is harmless and focused already; the destructive verb stays red so it is still recognisable.
- [A product dialog missed by the inventory keeps the old order] → The `DialogActions` part makes the right order the easy one, and the UI adherence review checks changed lines against the amended rule 30.
- [E2E helpers that click by position] → The inventory found one (`macros.spec.ts`); `e2e/support/dialogs.ts` finds Cancel by text and is unaffected.

## Migration Plan

Renderer-only. It ships with the workspace UI bundle. Rollback is a revert.

## Open Questions

None.
