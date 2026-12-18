## Why

On a fresh local workspace the header and status bar disagree with the connection menu and lean on colour alone (#1329):

- The **Local** button's accessible name is `Open connection menu, Offline` while its menu says **Local · Connected**. "Offline" there only ever meant "not exposed".
- The button carries a yellow `!` badge that is `aria-hidden`, and nothing in the menu says what it warns about (design-system rules 7 and 9).
- The status bar's remote access item is a bare **red** dot. Not being exposed is the normal state, yet it wears the failure colour and has no word (rule 7).
- The menu shows `Without server-desktop.v1`, an internal capability id, where plain words belong (rule 43).

## What Changes

- The connection button's accessible name and tooltip name the server and say **exposed** while remote access runs and, for the Desktop Local server only, **not exposed** while it does not (matching the status bar), never **Offline**, plus the connection count and, when the warning badge shows, the warning's title.
- A warning badge shows only while remote access is stopped and has a configuration issue, an error, or a failed exposure action; an error while running is shown in the menu instead. The menu then shows the same `!` mark beside a titled warning, **Remote access unavailable**, with the reason in words; the button's accessible name carries that title. The reason is no longer repeated as an untitled diagnostic below the exposure actions.
- The status bar's remote access item is neutral for the normal not-exposed state: an outlined grey dot with the word **Not exposed**. Red is no longer used for it. With no connections the item says **No devices** on every server.
- A degraded or incompatible connection names what is missing in plain words (for example **Server desktop is unavailable**), never a capability id.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `connections-and-client-hosts`: "Header server control presentation" (accessible name says exposed / not exposed, never Offline; a warning badge is named) and "Connection diagnostics in the menu" (the badge's warning is titled in the menu; degraded features are named in plain words).
- `workspace-status-bar`: "Remote access indicator" (not exposed is a neutral outlined dot with **Not exposed**; no connections says **No devices** everywhere; no red state).

## Impact

- `src/workspace/RemoteAccessConnectionMenu.tsx`, `src/App.tsx` (passes `isDesktopLocal` and the last action error), `src/workspace/ConnectionsControl.tsx`, `src/workspace/projectTabComposition.ts` and `src/workspace/serverUpgradeModel.ts` (incompatibility in words), a new `src/workspace/featureNames.ts` with its unit test (wired into `npm run smoke`), `src/workspace/workspaceStatusBarModel.ts` and its test, `src/App.css` (status bar dot, menu warning), `scripts/ui-adherence/counts.json`.
- Tests: new `e2e/connection-status-words.spec.ts`; `e2e/electron-connection-manager.spec.ts`, `scripts/workspace-status-bar.test.mjs` and `scripts/server-upgrade-ui.test.mjs` expect the new accessible name; `openspec/coverage-gaps.json` drops "Header server control presentation", which the new E2E covers.
- Renderer-only. No preload, server, protocol or persisted-state changes.
