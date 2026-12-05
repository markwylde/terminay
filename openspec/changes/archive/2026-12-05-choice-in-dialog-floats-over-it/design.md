## Context

`Confirm` (packages/design-system/src/dialogs.tsx) is the shared dialog. It wraps the one control it may hold in `InDialog.Provider`, and `OptionPopup` (fields.tsx) reads that context: inside a dialog it renders its options with `InPlaceList`, as ordinary flow content under the choice's box, instead of the shared `Popup`. The dialog is centred from 600px (`inset: 50% auto auto 50%` with `translate(-50%, -50%)`) and is a bottom sheet under 600px, so extra content grows it and moves its top edge. The E2E reproduction measured the delete-worktree dialog going from 269px to 364px tall and its top from 212px to 165px when **Its panel** opened.

That in-place list came from the delete-dialog-says-less change. It chose it because `useOnlyOverlay` closes every open overlay when a new one opens, so a `Popup` opened from a `Confirm` would cancel the delete, and rule 18 said overlays are "one at a time, never stacked". Issue #804, from the product owner, reverses that choice: the dropdown sits on top of the modal, as every other dropdown does.

A survey of every dialog, in-page window, drawer and sheet in `src/` found no other dropdown rendered in flow inside a modal. `Confirm` is the only `InDialog` provider and the folder/worktree delete question is the only `Confirm` with a choice. `NewBotDialog`, the macro parameter modal, the shell-profile and edit-tab in-page windows, and the compact sheet already open `Choice` through `Popup`, which portals to the design layer and does not resize its dialog.

## Goals / Non-Goals

**Goals:**
- A choice in a dialog opens over the dialog. The dialog keeps its size and position.
- The same component, popup and look as a choice anywhere else: joined to its box from 600px, a titled sheet under 600px.
- Closing the options never closes the dialog. Focus returns to the box.
- Rule 18 and the visual guide explain it.

**Non-Goals:**
- Content a selection reveals (the "running" help under the choice, the Character fields in New bot) still changes a dialog's height. That is the answer changing the question, not a dropdown opening, and is out of scope.
- No change to menus opened from in-page windows. They already stack by nesting (ADR-0053, ADR-0166).

## Decisions

1. **`OptionPopup` always renders the shared `Popup`.** The `InDialog` branch and `InPlaceList` are deleted, along with their CSS (`.tds-in-place`). A choice in a dialog is then built exactly like rule 27 asks: `Popup` with `anchor`. *Alternative:* keep the in-place list but take it out of flow with `position: absolute` inside the dialog. Rejected: the dialog has `overflow: auto`, so the list would be clipped or would scroll the dialog, and it would be a second implementation of a menu next to `Popup`.

2. **A popup anchored inside a dialog stacks on that dialog.** `Popup` already treats a popup anchored inside an open menu or sheet as `nested`, so `useOnlyOverlay` pushes it on the stack instead of closing what is open. The same test now includes `.tds-dialog`. When the popup closes, only it leaves the stack. When the dialog closes, whatever stacked on it closes first, as for any nested popup. *Alternative:* a flag on `Choice` (`inDialog`) passed down by `Confirm`. Rejected: the DOM ancestry is already the rule for menus and works for any dialog without a context.

3. **Keys and presses stay with the popup.** `Popup`'s key handler prevents default and stops propagation for Escape and Tab, so the event never reaches `Confirm`'s handler (React events bubble through the portal to the dialog), and the app's window-level Escape listener in `FolderDeleteDialog` already ignores prevented events. The popup's scrim covers the layer above the dialog and swallows the press: pressing where Delete is closes only the options and never deletes. (The in-place list closed on a capture-phase press it did not cancel, so that same press also deleted.) `useFocusReturn` puts focus back on the box. Focus inside the stacked popup counts as inside the dialog for the confirmation's "keep focus inside it" requirement.

   The popup renders outside the dialog's `aria-modal` element, which Safari and VoiceOver treat as hidden. So a popup stacked on a dialog is itself `role="dialog"` with `aria-modal` and the choice's name while it is open: the topmost modal is the one assistive technology reads.

   `Popup`'s document-level Escape handler skips only keys from inside the popup itself, not anything in the overlay layer. Focus left elsewhere in the layer, such as on the choice's box when its list has nothing to focus, therefore closes the popup on top and not the dialog under it.

4. **`InDialog` is removed.** With no reader left, the context and its provider in `Confirm` go. `Confirm` still marks the dialog with `.tds-dialog`, which is what the popup checks.

5. **Rule 18 and rule 31 say it.** Rule 18's "One at a time, never stacked" becomes "One at a time. Only what is opened from inside one stacks on it: a choice in a dialog opens over the dialog, joined to its box, and never resizes or moves it." Rule 31's "Nothing stacks" becomes "Nothing stacks on it but its own choice's options." The guide's rule 18 text says the same, and its existing do/don't pair stays (its Don't, a sheet on a sheet with only a grab handle, is still a don't: the choice's sheet has a title and Close). A rules test asserts the new rule 18 wording in both the rules file and the guide, as the rule 35 tests do. Numbers and titles do not change.

6. **The dialog's choice-box CSS follows the shared join.** `.tds-dialog[data-wide] .tds-choice-box[data-open]` (the in-place join look) and the `.tds-dialog .tds-choice-field` flex/`order` rules existed only for the in-place list. They go with `.tds-in-place`; the box takes the shared `[data-joined]` look like every anchored button.

7. **A wide dialog is centred by its margins, not a transform.** `translate(-50%, -50%)` left a dialog of odd height on a half pixel, so the choice's box sat between pixels and its 1px edge showed through under the joined menu (caught by the shared bleed check). `inset: 0; margin: auto; height: fit-content` centres it as a laid-out box, which is snapped to device pixels when painted, and looks the same.

The change stays inside the renderer's design-system package. It crosses no privileged, project, or terminal-session boundary.

## Risks / Trade-offs

- [A sheet on a dialog under 600px, which rule 18 lists as a "don't" for a sheet with only a grab handle] → The choice's sheet has its title and a Close button, like every choice sheet. The rule text names this case.
- [A popup inside a dialog painted under the dialog] → Both portal into the same design layer. The popup mounts after its dialog, so it comes later in the layer and paints above it. The E2E checks the options are visible and clickable.
- [Existing tests asserted the in-place list] → They are updated to the new contract in the same change.
- [Two dimmed scrims under 600px: the dialog's and the choice sheet's] → Accepted. The sheet is the active surface and reads as on top; the screenshots check it.
- [Another pending change, menus-bleed-into-their-button, adds a general "a popup opened from inside one stacks on it" requirement] → This change adds its own requirement scoped to dialogs; it does not modify that one, so either can archive first.

## Migration Plan

None. This is a renderer-only change and ships with the app. Rolling back is reverting the commit.

## Open Questions

None.
