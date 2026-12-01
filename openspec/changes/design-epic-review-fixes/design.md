## Context

ADR 0156 measures the app against 62 written rules. Nine pull requests moved every screen onto `@terminay/design-system`, one area each, and each recorded what it left. This change walks the whole result at 390px and 1280px, compares the areas with each other, and fixes what disagrees. The owner's decisions made during the epic outrank the literal rule text and are now written into the rules.

## Goals / Non-Goals

**Goals:** one left edge and indent step beside a terminal; headers and cards that end on the same line; a name said once; one wording and one glyph for the same thing; the same Undo on a phone as on a wide window; the earlier changes' left-overs closed or listed; the rules and skill saying what was decided; one reviewable pull request.

**Non-Goals:** changing rule 51's project tabs; making in-page windows non-modal (rule 56); renaming the application menu's and command list's Title Case titles; renaming the Workflows filter's "Running"; a package radio group; rebuilding the macro parameter dialog's fields; removing every raw colour from `App.css`, `fileViewer.css` and `web/index.css`.

## Decisions

- **16px beside a terminal.** The four trees used 11 to 16px edges and 12, 14 and 16px steps. Each now sets `--tds-g: 16px` on its pane and steps 16px, so a `TreeRow`, a group header and a note start on one line. Rows keep their own height: a pane beside a terminal is a dense surface. Rule 26 says so.
- **No cap on a header.** `.tds-hd` capped its content at 960px while cards took the pane's width, so on a wide pane the header's buttons stopped short of the cards. The cap and the per-screen overrides that undid it are removed. The 640px cap stays for prose and bare fields (rule 20).
- **An unnamed first section.** `Section` without a title gets `tds-unnamed`, which keeps a 16px gap under the header from 600px. Pages drop the title that repeated their name and keep `Form card label` for assistive technology.
- **Tiles on the card's box.** Following the Home overview's precedent, workflow and bot tiles sit 8px in and 16px short from 600px and reach both edges on a phone, so no band is inset on one side only.
- **`FilterStrip` options take `data`.** The forge scopes needed their `data-forge-scope` hooks; the option spreads `data` before `aria-pressed` so a caller cannot override the state.
- **Wording is changed where a label is the app's own.** Titles that mirror the native application menu and the command list ("New Terminal Tab", "Open Settings", "Start Recording", "Command Bar") stay: they are one catalogue used by the menu, the Command Bar, shortcuts and MCP, and changing them is a product decision. "Pull Requests" and "What's New" are place names fixed by `workspace-dashboard`. "HEX" is the mode's name throughout `file-viewer`.
- **Undo on a phone uses ADR-0158 unchanged.** The compact Automations and Recordings pages host the shared toast along their bottom edge, so `useHeldRemovals` finds a host and no longer falls back to asking. No boundary is crossed: the hold lives in the renderer and the server's delete stays final.
- **A phone's folder list folds by CSS.** Under 600px of the page (a container query, never the window) a row is its name over one line of size, date modified and type, placed with `order`; date created and permissions are left to wider panes. The DOM order is unchanged. Only the Name head is shown there; all six sorts are in the header's More menu, the chosen one ticked.
- **The status bar's More stays 44×26.** The bar is 26px with no padding and clips its overflow; a 44px-tall target would cover the terminal's last line (rule 50). Rule 54 now says the bar's buttons are a full target wide and as tall as the bar.
- **Rule 56 is left as it is.** It asks for the page behind a big window to stay usable and for Escape not to close it; `in-page-windows` requires modal windows that Escape and the backdrop close, and the pairing dialog opens from the Remote Control window. Satisfying the rule means rewriting that capability, which is a product decision and not a review fix.
- **No security or architecture boundary is crossed.** Every change is in the renderer or the package. Electron stays privileged, and project, window and terminal-session boundaries are untouched.

## Risks / Trade-offs

- The `automations` and `recording` deltas modify requirements that the archived `saving-undo-offline-and-status-bar` put in the main specs. "A list with no toast" keeps its name and now covers only a list that cannot be shown; the phone's toast position is stated in the phone scenarios.
- Sidebar rows move 2 to 5px and deep trees are 2 to 4px wider per level. On a 220px pane a file six levels deep loses about 16px of its name.
- Tests that read the old labels were updated with the labels; none was loosened.
- The phone folder list's visual order differs from its DOM order, so a screen reader reads Type before Size. Under 600px a file's creation date and permissions are not shown in List; sorting by them still works from More.

## Left for the owner

- **Rule 56 against `in-page-windows`.** Keep modal windows and reword the rule, or change the capability so Settings, Macros, Recordings and Remote Control are pages.
- **"Running" or "Working".** Rule 39's eight words say Working; `workspace-dashboard` and two open changes pin the Workflows filter to "Running".
- **Title Case command titles.** Keep them as the native-menu catalogue, or sentence-case the catalogue and every test that reads it.
- **Native radios in the folder delete dialog.** Add a radio group to the package, or keep the styled native pair.
- **Icon-only Reload and Stop.** Rule 35 allows five bare icons; the side panes' Reload and a run's Stop are two more. Give them words, add them to the allowed set, or move them into More.
- **The macro parameter dialog's fields** are still hand-made; its buttons are the package's.
