## Why

Home's empty pages disagree about what to offer (#1338). Workflows says to launch one from a terminal's Command bar and gives no way on. Recordings names Settings › Recording with no button to get there, and shows a search field and `0 recordings · Updated now · Refresh` over a list with nothing in it. Bots shows New bot twice. On the Home overview, the Workflows and Run history widgets are a sentence with nothing to press, while Bots and Automations each have a button. Design-system rule 41 asks for one sentence on the ruler, then one action.

## What Changes

- Workflows with no workflows offers one action, **Open Settings › Workflows**, where the templates a terminal's Command bar launches are made.
- Recordings with no recordings offers one action, **Open Settings › Recording**. While there is nothing recorded, the search field, the count, the updated time and Refresh are not shown. The server choice stays when there is more than one server; on a phone, View options is shown only for that choice.
- Bots with no bots shows New bot once: the header's primary button in a wide workspace, the empty state's button in a compact one.
- The Home overview's empty Workflows widget offers **Open Settings › Workflows**, and its empty Run history widget offers **Open automations**.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `workspace-dashboard`: "Workflows section loading and empty states" names its action; adds "Empty Home widgets offer one action".
- `recording`: adds "An empty timeline offers Settings" and "The timeline is empty only once the server says so"; "Timeline shows the server's current recordings" and "Recordings screens are built from shared parts in cards" say what is shown once something is recorded.
- `terminay-bots`: adds "The empty Bots page offers one New bot".

## Impact

- `src/workspace/workflows/WorkflowsHome.tsx`, `src/workspace/workflows/WorkflowsCompactPage.tsx`, `src/shared/SharedRecordingsLibraryPane.tsx`, `src/shared/RecordingsCompactPage.tsx`, `src/components/RecordingsWindow.tsx`, `src/workspace/recordings/RecordingsPanels.tsx`, `src/workspace/HomeWorkspace.tsx`, `src/workspace/bots/BotsSection.tsx`, `src/workspace/bots/BotsCompactPage.tsx`, `src/workspace/compact/CompactSectionPage.tsx`, `src/workspace/homeOverviewWidgets.tsx`, `src/App.tsx`.
- No server, protocol, preload or persisted-state change.
