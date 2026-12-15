## Context

An input method editor (IME) uses Enter to commit a candidate, Escape to cancel a conversion, and the arrows to move through candidates. Chromium reports those keydowns with `isComposing: true`. Some IMEs, notably on macOS and older Windows paths, also or only report `keyCode` 229. A handler that acts on any Enter or Escape therefore acts in the middle of a composition.

The Command Bar was fixed for this in `command-bar-ignores-ime-composition` with an inline `event.isComposing || event.keyCode === 229` check. Four other places check `isComposing` alone:

- the capturing window listener in `WorkspaceStatusBar` that refreshes terminal folders after Enter;
- the root folder browser;
- the bot composer;
- the design system's `Composer`.

The issue lists eight handlers that check nothing. The reproduction tests show each one acting on a composing key on main:

| Field | Key | What it did while composing |
| --- | --- | --- |
| `automations/AutomationEditor.tsx` section `onKeyDown` | Enter | saved the automation |
| `bots/BotTriggerEditor.tsx` section `onKeyDown` | Enter | saved the trigger |
| `ProjectStartChooser.tsx` recent search `onKeyDown` | Enter | opened the first match |
| `CompactSwitcher.tsx` `FolderPicker` `onKeyDown` | Enter, arrows | chose a folder, moved the highlight |
| `bots/BotChat.tsx` window `keydown` | Escape | discarded the message edit |
| `bots/BotBookmarkDialog.tsx` window capture `keydown` | Escape | closed the dialog |
| `bots/NewBotDialog.tsx` window `keydown` | Escape | closed the dialog |
| `bots/BotThreadPanel.tsx` panel `onKeyDown` | Escape | closed the thread |

Each of those flows also has a second key path that acts on a composing key:

- `BotTriggersPanel`'s window listener hides the trigger editor on Escape.
- The design system's `Search` clears on Escape (the start chooser's search uses it).
- The chooser panel's `moveFocus` moves focus on the arrows, even from the search box.
- `CompactEdgeDrawer`'s capturing window listener dismisses the folder picker on Escape.
- A searchable `Choice`'s search box picks, clears and moves the same way.

All of these are in the renderer or the design system package. No decision here crosses the preload, host, server or terminal-session boundary.

## Goals / Non-Goals

**Goals:**

- One helper decides whether a keydown is part of a composition. Every handler in scope asks it.
- In each listed flow, a composing Enter, Escape or arrow reaches the IME untouched: nothing acts on it and its default action is not prevented.
- The five places that already check use the helper, so they also recognise the 229-only signal.

**Non-Goals:**

- Fixing every Enter or Escape handler in the renderer. Handlers on buttons, lists and menus never receive a composing key, because composition only happens in an editable field. Other editable fields act on these keys too, and they are left for a follow-up:
  - the terminal note and find bar in `TerminalPanel`;
  - Settings fields;
  - the recordings window;
  - Forge views;
  - `windowStack`'s in-page window dismissal;
  - `SharedEditTabRouteBody`;
  - dialogs in `App.tsx`.
- A lint rule that forces the helper on every key handler. It would flag the button and list handlers too.
- Changing what any key does outside composition.
- Changing the Command Bar's behaviour. Its listener keeps stopping a composing key from reaching layers behind it. Only its check moves to the helper.
- A form's implicit submit on Enter. That is the browser's default action, and Chromium does not submit while an IME holds the key.

## Decisions

### A pure predicate exported from `@terminay/design-system`

`isImeComposing(event)` lives in `packages/design-system/src/keys.ts` and is exported from the package index. It takes either a DOM `KeyboardEvent` or a React keyboard event, and returns `true` when `isComposing` is set or `keyCode === 229`. For a React event it reads `nativeEvent`, because React's synthetic event does not carry `isComposing`.

- *Alternative: `src/workspace/`.* The design system's own fields need the check too (`Search`, `Choice`, `Composer`), and the package cannot import from the app. The design system is the one module that both the package's fields and every renderer surface already import.
- *Alternative: a hook or a wrapper (`onKeyDown={unlessComposing(handler)}`).* A wrapper reads well at an `onKeyDown` prop. But several handlers are window listeners added in effects, and several put the check partway through a longer condition. A predicate fits every site with one line and keeps each handler's own order of checks.
- *Alternative: track `compositionstart`/`compositionend` per field.* That needs a ref and two listeners per field, and the keydown already carries the answer. The UI Events spec defines `isComposing` for this, and the Command Bar fix already relies on it and on keyCode 229.

The predicate returns early. It does not call `preventDefault()`, so the browser still hands the key to the IME.

### Each listener on the key's path asks, including the capturing ones

A composing key passes through every listener on its path: window capture, the field, React handlers up the tree, window bubble. Each listener in a listed flow that acts on Enter, Escape or an arrow returns on a composing key. Where a handler is one condition (`AutomationEditor`, `BotTriggerEditor`, `BotThreadPanel`), the check sits next to `event.key`.

The capturing listeners matter most. `CompactEdgeDrawer`, `BotBookmarkDialog` and `Popup`'s document listener take Escape before the field sees it, and each stops it there. A capture listener cannot know the field will want the key, so these let a composing key pass untouched.

### The design system's own fields keep a composing key to themselves

`Search` and `Popup` hand their keys on to a caller's `onKeyDown`. A caller may close its search or popup on Escape. `Search`, for example, hands on Escape once its text is empty, and the bots, dashboard and Forge searches close on it. So `Search` and `Popup` check for composition before the caller's handler runs. On a composing key they call `stopPropagation()`, without `preventDefault()`, and return. Neither the caller nor a layer behind, such as an in-page window that closes on Escape, sees it, and the IME still gets its default action.

- *Alternative: guard every caller instead.* There are many callers, and most are outside this change's flows. Stopping the key at the shared field covers them all with one check.
- *Alternative: stop a composing key at every app dialog's root.* The app handlers in scope ask the helper themselves. A test opens the bookmark dialog over a thread and checks that a composing Escape closes neither.

### The folder picker and start chooser leave the arrows alone

During composition the IME uses the arrows to move through candidates. The folder picker's combobox arrows and the start chooser's `moveFocus` leave them alone, as the Command Bar does.

### Tests drive the real components in Chromium

Unit-testing the predicate alone would not show that each field uses it, so the fields are rendered in Chromium.

**What each test sends.** Three keydowns, each as a separate event:

- `isComposing` with the key's real keyCode;
- keyCode 229 with `isComposing` false;
- an ordinary key.

The test asserts that the composing ones did nothing and were not `defaultPrevented`, and that the ordinary one acted. So a test cannot pass by the handler never being reached, nor by the predicate reading only one signal.

**Where the tests run.**

- The bot fields use the existing `bots-ui` harness and fake server.
- The other fields get a small harness, `scripts/ime-composition-keys-harness.tsx`.
- The folder picker is exported from `CompactSwitcher.tsx` for the harness, which renders it inside `CompactEdgeDrawer` as the switcher does, so the drawer's Escape is covered.
- The suite joins `test:scripts:browser`, the CI job that has Chromium. `smoke` runs without a browser.
- The helper's own test is a Node test in `packages/design-system/test/`, run by `test:workspaces`.

## Risks / Trade-offs

- [Some IMEs send keyCode 229 for the keydown that ends a composition, so one extra Enter is needed after committing] → This is the Command Bar's existing behaviour and the usual browser convention. The commit keydown belongs to the IME.
- [A field outside the listed flows still acts on a composing key] → Named in Non-Goals as follow-up work. The helper is the single place to reach for, and the requirement names the behaviour.
- [Synthetic `keyCode` in tests] → Chromium's `KeyboardEvent` constructor ignores `keyCode`, so the tests define it on the event instance. React and the DOM listeners read that property, so the handler sees 229.
- [Fixed settle time before asserting that nothing happened] → The tests also assert `defaultPrevented` synchronously from the dispatch, and each ends with an ordinary key whose effect is awaited. A slow save would show up as an extra event there.

## Migration Plan

None. This is a renderer-only behaviour fix with nothing persisted. Rollback is a revert.

## Open Questions

None. No in-force ADR covers renderer keyboard handling.
