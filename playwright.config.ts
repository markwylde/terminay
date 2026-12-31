import { defineConfig } from '@playwright/test'
import { SHARED_APP_SPECS } from './e2e/support/shared-app-specs'

// A session holder outlives the application that started it. Specs that start
// their own application or server inherit this, so none leaves shells running;
// the spec that tests held terminals asks for one explicitly.
process.env.TERMINAY_SESSION_HOLDER ??= '0'

/** The tags e2e/fixtures.ts starts a private app for. */
const NEEDS_OWN_APP = /@own-app\b|@held-server-clock\b/u
const BROWSER_WORKSPACE = /@browser-workspace\b/u
const SHARED_DESKTOP_EXCLUSIONS = new RegExp(`${NEEDS_OWN_APP.source}|${BROWSER_WORKSPACE.source}`, 'u')

// Playwright applies these matchers to full paths repeatedly during discovery.
function specFileNames(names: readonly string[]): RegExp {
  return new RegExp(String.raw`(?:^|[\\/])(?:${names.map((name) => RegExp.escape(name)).join('|')})$`, 'i')
}

const sharedWorkspaceSpecs = SHARED_APP_SPECS.filter((spec) => spec !== 'bots.spec.ts')

// Keep one standalone server warm per worker across files. Only these
// browser journeys restore their projects through the workspace protocol.
const browserOnlySpecs = [
  'automation-minute-interval.spec.ts',
  'automation-save-conflict.spec.ts',
  'browser-menu-shortcuts.spec.ts',
  'command-bar-presentation.spec.ts',
  'documentation-background-index.spec.ts',
  'documentation-open-does-not-save.spec.ts',
  'documentation-sidebar-editor.spec.ts',
  'file-viewer-conflicts-large-files.spec.ts',
  'file-viewer-core.spec.ts',
  'file-viewer-html-preview.spec.ts',
  'file-viewer-language.spec.ts',
  'file-viewer-modes.spec.ts',
  'folder-listing-paging.spec.ts',
  'home-tab-overflow.spec.ts',
  'project-start-chooser.spec.ts',
  'recording-state-across-clients.spec.ts',
  'server-entry-recovery.spec.ts',
  'shared-column-widths.spec.ts',
]
const mixedWorkspaceSpecs = ['compact-rail-drawer.spec.ts', 'linked-folders.spec.ts', 'macros.spec.ts', 'mdx-browser-runtime.spec.ts']
const browserWorkspaces = [...browserOnlySpecs, ...mixedWorkspaceSpecs]
const browserWorkspaceSelection = new RegExp(
  [BROWSER_WORKSPACE.source, ...browserOnlySpecs.map((spec) => spec.replaceAll('.', '\\.'))].join('|'),
  'u',
)

// Bound concurrent server starts alongside private Desktop apps. Include the
// recovery group here so its repeated embedded-server launches can overlap
// ordinary cases. Playwright queues a file with shared setup last in a project.
const desktopServers = [
  'account-sync-desktop.spec.ts',
  'corrupt-state.spec.ts',
  'desktop-loopback-standalone-pairing.spec.ts',
  'desktop-remote-large-app-windows.spec.ts',
  'lost-device.spec.ts',
  'server-upgrade.spec.ts',
]

const repeatEach = Number(process.env.TERMINAY_E2E_REPEAT_EACH ?? '1')
const suiteMinutes = repeatEach > 1 ? 15 * repeatEach : 25

export default defineConfig<{ sharedApp: boolean }>({
  testDir: './e2e',
  // Warms Vite's dependency cache for the browser-shell fixtures; see
  // prebundleSharedWebShellDependencies.
  globalSetup: './e2e/support/global-setup.ts',
  timeout: 30_000,
  // A busy runner can still be completing tests at minute 15. Leave two
  // minutes for setup and reports before the job watchdog fires at minute 27.
  // The scheduled flake hunt budgets 15 minutes per repetition of a shard.
  globalTimeout: process.env.CI ? suiteMinutes * 60_000 : 0,
  expect: {
    timeout: 5_000,
  },
  // Schedule individual tests so workers can take the next free case. A
  // spec whose tests share one app from beforeAll declares itself one group
  // with test.describe.configure({ mode: 'default' }).
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // The JSON report keeps every test's duration with the shard's artifacts;
  // the container entrypoint prints the slowest ones into the job log.
  reporter: process.env.CI
    ? [
        ['github'],
        // A line per test as it ends, so the log shows where a shard got to.
        ['list'],
        ['html', { open: 'never' }],
        ['json', { outputFile: 'test-results/e2e-timings.json' }],
      ]
    : 'list',
  // A pass is a pass: a test that needs a second attempt has a race, and a
  // retry would let it, or a real intermittent product bug, reach main. The
  // scheduled flake hunt repeats the suite to find rare ones.
  retries: 0,
  // Keep the HTML and timing reports, plus diagnostics from failed tests.
  preserveOutput: process.env.CI && !process.env.BOTS_UI_SCREENSHOTS && process.env.TERMINAY_E2E_REVIEW_IMAGES !== '1'
    ? 'failures-only' : 'always',
	// CI shards must finish their full assigned test set. Stopping at the first
	// failure hides independent regressions and turns each repair loop into a
	// one-failure-at-a-time process.
  maxFailures: 0,
  // The specs that share a running app are a project of their own, so a worker
  // runs them back to back instead of between specs that start their own.
  projects: [
    // Start four browser workers alongside Desktop while packaging is busy.
    // As they finish, the remaining slots can pick up more Desktop files.
    { name: 'browser-workspace', workers: 4, testMatch: specFileNames(browserWorkspaces), grep: browserWorkspaceSelection },
    { name: 'shared-app', testMatch: specFileNames(sharedWorkspaceSpecs), grepInvert: SHARED_DESKTOP_EXCLUSIONS, use: { sharedApp: true } },
    // Keep the fake engine warm together, after the initial packaging load.
    { name: 'shared-bots', workers: 4, testMatch: specFileNames(['bots.spec.ts']), grepInvert: NEEDS_OWN_APP, use: { sharedApp: true } },
    { name: 'desktop-servers', workers: 2, testMatch: specFileNames(desktopServers) },
    { name: 'own-app-tagged', testMatch: specFileNames(SHARED_APP_SPECS), grep: NEEDS_OWN_APP, grepInvert: BROWSER_WORKSPACE },
    { name: 'own-app', testIgnore: specFileNames([...SHARED_APP_SPECS, ...browserOnlySpecs, ...desktopServers]), grepInvert: BROWSER_WORKSPACE },
  ],
  workers: process.env.CI ? Number(process.env.PLAYWRIGHT_WORKERS ?? '1') : 1,
  use: {
    actionTimeout: 5_000,
    navigationTimeout: 5_000,
    // There is only one attempt, so its failure keeps the trace. Video costs
    // every CI test CPU it shares with the app, so CI keeps it off.
    // Retain action timing and errors without streaming frames or copying the DOM.
    trace: { mode: 'retain-on-failure', screenshots: false, snapshots: false },
    screenshot: 'only-on-failure',
    video: process.env.CI ? 'off' : 'retain-on-failure',
  },
})
