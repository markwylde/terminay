## Context

`RemoteAccessConnectionMenu` builds the header button's name from `status.isRunning` alone (`Exposed` / `Offline`) and draws an `aria-hidden` `!` badge when `status.configurationIssue` or `status.errorMessage` is set. In a build without the hosted WebRTC runtime, `serverOwnedExposure` reports that reason as both `errorMessage` and `webRtcStatusMessage`, so the badge shows and the menu prints the reason as an untitled diagnostic paragraph. `remoteIndicatorState` gives the Desktop Local not-exposed state the `offline` tone (red dot, no label). `describeConnection` prints `Without <capability ids>` for a degraded connection.

## Goals / Non-Goals

**Goals:** the button, menu and status bar say the same state in words; every warning mark is explained where it is opened; no capability id on screen.

**Non-Goals:** changing when exposure is available, the server's status projection, or the connection model's phases.

## Decisions

1. **Button name.** `Open connection menu, <server label>[, <exposed|not exposed>][, N active connection(s)][, <warning title>][<upgrade suffix>]`. **exposed** while remote access runs; **not exposed** only for the Desktop Local server while it does not (App passes `isDesktopLocal`, the same decision `remoteIndicatorState` makes), because any other server is reachable by definition and the status bar never calls it not exposed. Such a server, stopped, gets no exposure word, so the name contradicts neither the status bar nor the menu's **Expose this server…**. Before the status arrives no exposure word is given. The word Offline is dropped: it collides with the connection's own Offline status.
2. **One warning, one title.** The badge shows while remote access is not running and has a configuration issue, an error, or a failed exposure or pairing action (`!isRunning && (configurationIssue || errorMessage || actionError)`), the same condition that tints the button. Those are real problems that stop exposure, so the badge stays; it is no longer drawn over a running server, whose error instead appears in the menu as a diagnostic, so it is never hidden. The menu shows a warning block (`role="note"`, marked `data-connection-warning`) with the same `!` glyph, the title **Remote access unavailable** (`data-connection-warning-title`), and the reason (the first of those that is set) at full contrast in `--tds-*` tokens (rule 9). The untitled diagnostics below the exposure actions show an error reported while running and the route's `webRtcStatusMessage` (or, with no warning and no message, the existing build-requirement fallback), each once and never repeating the warning's reason. Alternative considered: removing the badge for build-level unavailability. Rejected: a person who wants to expose the server does need to know it cannot, and the menu now says why.
3. **Status bar.** The `offline` tone becomes `not-exposed`: an outlined dot (a 1.5px inset ring in the bar's own text colour, `currentColor`, at reduced opacity, transparent fill; the ring does not change the dot's 8px size). The bar is tinted with the project colour, so its own text colour keeps contrast where a fixed grey would not; remote access is not one of the agent statuses ADR-0126 gives colours to with the label **Not exposed**. Exposed-with-no-connections reads **No devices** on Desktop Local too, so the indicator never relies on the dot alone (rule 7). The removed `#ef5b5b` lowers the raw-colour count, which `npm run check:ui -- --update` records. The label is short; on a 390px phone it takes about 75px from the focused-terminal cell, which already truncates.
4. **Plain feature names.** `featureNames.ts` maps every capability in `FEATURE_CAPABILITIES` to a plain name (a typed `Record<FeatureCapability, string>`, so a new capability cannot be added without a name) and phrases a list of missing ones: `X is unavailable`, `X and Y are unavailable`, `X and N other features are unavailable`; ids it does not know are counted, never named (`2 features are unavailable`). A degraded connection uses it for its detail; an incompatible connection that lacks required capabilities says `This server does not provide X. Update the server.` instead of the protocol's id-bearing message, wherever that message is shown (the connection menu, a greyed project tab and an upgrade failure).

## Boundaries

Renderer-only presentation. No change crosses the preload, Electron or server boundary; the status object read is the one already delivered.

## Risks / Trade-offs

- Existing E2E that matches the old accessible name exactly must change; tests that match `/Open connection menu/` are unaffected.
- The status bar item gains a short label at all widths; it is a few characters and the compact bar already wraps labels this size.
