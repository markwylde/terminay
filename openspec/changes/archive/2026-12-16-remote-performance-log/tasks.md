## 1. Reproduce the macOS traffic-light bug

- [x] 1.1 Add an E2E test in `e2e/performance-log-window.spec.ts` that stamps the macOS title bar on the Performance window and asserts the title starts below the 28px traffic-light band and the header is a drag region, and that the framed (Linux/Windows) layout starts at the top. Verified: `npm run test:e2e -- e2e/performance-log-window.spec.ts -g "traffic lights"` fails on unchanged code (title y ≈ 12.7 < 28).

## 2. Fix the macOS band

- [x] 2.1 In `src/web/connectedRendererWorkspace.css`, give `.perf-window .tds-hd` under `[data-native-titlebar]` a content-box top padding of `var(--settings-chrome-top)`, `-webkit-app-region: drag`, and `no-drag` on its buttons, links and inputs. Verified: the 1.1 test passes (the Local header has no buttons; the `no-drag` rule mirrors `settings.css`).
- [x] 2.2 Remove `Auxiliary windows reserve the macOS traffic-light band only while it is shown` from `openspec/coverage-gaps.json`. Verified: `node scripts/spec-coverage.mjs` passes after 6.1.

## 3. Protocol

- [x] 3.1 Add `packages/protocol/src/serverPerformance.ts` (capability, query name, snapshot types, `SERVER_PERFORMANCE_MAX_SESSIONS = 200`, and a `parseServerPerformanceSnapshot` validator), export it, add `serverPerformance` to `FEATURE_CAPABILITIES` and the client's optional capabilities, and map the `server-performance` namespace in `server-core/src/capabilities.ts`. Verified: protocol node test for the validator; protocol and server-core build.

## 4. Server

- [x] 4.1 Move `electron/diagnostics/terminalResources.ts` to `packages/server-core/src/serverPerformance/terminalResources.ts`; update `electron/main.ts` and `scripts/local-desktop-diagnostics-terminal-resources.test.mjs`, keeping its `@covers` tags. Verified: that test passes under `npm run test:desktop-diagnostics`'s glob.
- [x] 4.2 Add `ServerPerformanceService`: process-table read, 500 ms process measurement, second process-table read, session cap with `omitted`, shared in-flight promise, no timer. Verified: `packages/server-core/test/server-performance.test.mjs` covers contents, nothing identifying, first-request CPU over the window, unreadable/ended sessions, concurrency, no work without a request, and the cap, tagged `// @covers server-runtime-and-protocol: Server performance snapshot`.
- [x] 4.3 Register its read-scoped operation and advertise `server-performance.v1` in `composition.ts`; add `server-performance.snapshot` to `automationSpaceVisibility.ts`'s result filters. Verified: composition test queries the snapshot and sees the capability and policy; a visibility test shows automation-space rows withheld without `automations.v1`.

## 5. Window

- [x] 5.1 Give `PerformanceLogWindow` an optional server client; when the host declines, wait for negotiation, then query once on open and on **Refresh**; render **This server** and **Terminals** with "measured … ago"; show "does not report performance" without the capability, an empty state with **Refresh** when the first measurement fails, and keep earlier values when a Refresh fails. Pass the window's own `applicationClient` from `ConnectedWebRendererWorkspace`. Update the command bar's description of **Open performance log**. Verified: 5.2.
- [x] 5.2 Add `e2e/performance-log-server.spec.ts` on the browser fixture harness rendering the window with a stub server client: asserts **This server** and a terminal row and no Startup section; exactly one query on open, one more per **Refresh**, none while idle; the unsupported, first-failure and failed-Refresh states; light and dark screenshots. Tag `// @covers local-desktop-diagnostics: Performance Log for a remote server`.
- [x] 5.3 Keep the Local window unchanged. Verified: the existing `e2e/performance-log-window.spec.ts` tests pass.

## 6. Specs, checks

- [x] 6.1 Sync the delta specs into `openspec/specs/` so `@covers` tags resolve. Verified: `openspec validate --specs` and `node scripts/spec-coverage.mjs` pass.
- [x] 6.2 Lint (biome), typecheck, `npm run check:ui`, bounded node tests for protocol and server-core (after `npx turbo run build --filter=<package>...`), and `npm run test:e2e` for the touched specs. Verified: all pass.
