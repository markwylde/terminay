## Why

Settings › Macros and Settings › Workflows show **All changes saved**, a blue **Save** and a **Discard**, while every other Settings page saves as it changes and says only **Saved**. Someone who edits a macro and moves on, as they can everywhere else in Settings, has saved nothing. Design-system rule 33 says settings and edited documents save on their own, but the macros and Settings specs ask for the Save and Discard, so the product contract contradicts the rule (issue #1328). #891 fixed the same problem for a bot's Profile.

## What Changes

- **BREAKING (UI)**: Save and Discard are removed from Macros and Workflows, on the list and inside an item. The page header shows the same status as other Settings pages: `Saving…`, `Saved`, `Not saved`, plus `Not saved yet` while text that saves on leaving its field is being typed.
- Choices, switches, adding, duplicating, deleting, moving and reordering save at once. Names, descriptions, labels and other text save a second after the last key, or when the field is left. A macro's script, the choices of a Choice input, and a workflow's opening prompt and step prompts save only when the field is left (rule 33: prompts; a half-typed choice line is not an error).
- Typing goes on while a save is under way; nothing typed is replaced by the server's answer.
- Deleting a macro or a workflow, or removing a workflow step that has a prompt, asks first, since Discard no longer brings it back. Removing a category still asks nothing: its items stay, without a category.
- An item that cannot be saved (a macro without a name, a Choice input without choices, a workflow step without a title) stays as typed, is marked in the list, and a banner says what is wrong. The other items still save.
- **Behaviour**: a macro without a name is not saved. Until now an empty name was stored as `Macro N`, which autosave would do while a name is being retyped.
- A save the server refuses, or that does not reach it, keeps the edits with **Try again**.
- An edit made from another client at the same time is merged item by item, so neither client has to discard its work.
- Leaving the server, or closing Settings, first saves what is waiting. It asks only when something could not be saved.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `macros`: *Window-level save* is removed. *Macros save as they change*, *A macro that cannot be saved keeps its edits* and *Macro edits made on two clients are merged* are added. *Macros window library* marks macros that could not be saved.
- `terminal-workflows`: *Workflow templates save as they change* and *A workflow template that cannot be saved keeps its edits* are added; *Workflows library in Settings* marks templates that could not be saved.
- `settings-shortcuts-and-desktop-integration`: *Leaving a server or closing Settings saves first* is added; collections have no Save or Discard in their header; closing and quitting save waiting edits first and ask only about edits that could not be saved.

## Impact

- `src/components/settings/libraryAutosave.ts`: new shared store, used by `src/components/macros/useMacroEditor.ts` and `src/components/workflows/useWorkflowEditor.ts`.
- `src/components/settings/MacrosCategory.tsx`, `WorkflowsCategory.tsx`, `src/components/SettingsWindow.tsx` (status, leave prompt), `src/shared/SharedSettingsRouteBody.tsx` (`SettingsDiscardButton` removed), `src/shared/SharedMacroLibraryPane.tsx` (marker wording).
- `electron/main.ts` and a new `electron/unloadGrace.ts`: closing an auxiliary window gives a save under way a moment before asking.
- E2E and component tests that press Save or Discard in Macros or Workflows.
- No protocol or server change: the whole library is still sent in one revisioned command.

## Coordination

Two open changes describe the old Save and Discard, and are updated here so archiving them later does not bring it back: `unified-settings-window` (macros: *Macros change set*, *Macros library*) and `settings-server-rail` (leaving a place with pending macro edits).
