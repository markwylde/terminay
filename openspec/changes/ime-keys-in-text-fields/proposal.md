## Why

Someone typing Japanese, Chinese or Korean presses Enter to commit an input method candidate and Escape to cancel one. In eight places in the workspace those same keys save, open or discard instead: confirming an automation's name saves it half-composed, and cancelling a conversion while editing a bot message throws the edit away (issue #1065). The Command Bar was fixed for this in #779, but the other fields still act on any Enter or Escape. Only five places check whether a composition is in progress, and four of them miss the 229 key code that some input methods send instead of `isComposing`.

## What Changes

- Add one shared helper, `isImeComposing`, to `@terminay/design-system`. It says whether a keydown belongs to an IME composition: `isComposing` is set, or the key code is 229. Both the design system's own fields and the app can reach it there.
- These flows leave a composing key to the input method, so it commits or cancels the candidate and nothing else happens. None of them prevents the key's default action:
  - **Automation editor:** Enter in a one-line field or the command field saves.
  - **Bot trigger editor:** Enter in a one-line field saves. Escape hides the editor (the Triggers panel's listener).
  - **Project start chooser recent-folder search:** Enter opens the first match. Escape clears the search (the design system's `Search`). The arrows move focus out of the box.
  - **Compact Switcher folder picker:** Enter chooses the highlighted folder and the arrows move the highlight. Escape dismisses the picker (the edge drawer's capture listener).
  - **Bot Chat message editor:** Escape discards the edit.
  - **Bookmark dialog:** Escape closes it.
  - **New bot dialog:** Escape closes it.
  - **Bot thread panel:** Escape closes the thread.
  - **Design system:** `Search`'s Escape clears it, a searchable `Choice`'s search box picks on Enter, clears on Escape and moves into the list on ArrowDown, and `Popup` closes on Escape. `Search` and `Popup` also keep a composing key from their callers' `onKeyDown` and the layers behind them.
- The places that already check use the helper, so they also recognise the 229-only signal: the Command Bar, the window listener in `WorkspaceStatusBar` that refreshes terminal folders after Enter, the root folder browser, the bot composer, and the design system's `Composer`.
- Once the composition has ended, each key acts as it does today.
- Other renderer fields that act on Enter or Escape are out of scope and left for a follow-up. They include the terminal note and find bar, Settings fields, the recordings window, Forge views, in-page window dismissal and `App.tsx` dialogs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: a new requirement that the listed fields leave Enter, Escape and their arrows to an active IME composition, as the Command Bar already does.

## Impact

- Renderer and design system only: the `src/workspace/` handlers above, `packages/design-system/src/fields.tsx`, `overlays.tsx` and `content.tsx`, and the new helper. No host, preload, server or protocol change.
- Tests:
  - A new Chromium suite, `scripts/ime-composition-keys.test.mjs`, with its harness, covers the automation editor, start chooser, folder picker and the design system's searchable fields. It runs in `test:scripts:browser`, the CI job with Chromium.
  - New tests in `scripts/bots-ui.test.mjs` cover the bot fields.
  - A unit test of the helper lives in `packages/design-system/test/`.
- The delta is synced into `openspec/specs/` in the same pull request, so `scripts/spec-coverage.mjs` knows the new requirement its tests name.
