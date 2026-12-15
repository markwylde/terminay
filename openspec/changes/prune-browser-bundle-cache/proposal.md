## Why

A phone PWA connected to a server that updates often stops opening. After
enough updates, every launch shows "Terminay could not start this workspace"
although the bundle it downloaded was verified and would run (Gitea #1069).

`launchDirectBrowserWorkspace` (`src/remote/main.tsx`) awaits
`BrowserSessionBundleHost.installAndPrepare`, which writes every asset of the
verified archive into a Cache Storage cache named for the session origin and
bundle id before it returns. Nothing in this repository reads that cache back,
no older bundle's cache is ever deleted, and any write rejection, such as
`QuotaExceededError` once the origin's quota fills, rejects the install and
renders the `bundle-installation` bootstrap failure. A browser without Cache
Storage fails the same way, before the archive is even verified.

## What Changes

- Verification gates the launch: a malformed archive or a host context that
  does not match the session fails the launch with the typed recovery panel.
- Storing the verified bundle becomes best-effort and no longer delays the
  launch. `installAndPrepare` returns as soon as the archive is verified; the
  write runs afterwards and reports on the launch as `persisted`, a promise that
  resolves `true` or `false` and never rejects. The direct browser mounts the
  workspace without waiting for it. A browser without Cache Storage keeps the
  bundle in memory only.
- Before writing, the store deletes the session origin's bundle caches other
  than the active one and the incoming one, so a device already at its quota
  frees space. After the new bundle is published as active, the previously
  active cache is deleted too. Caches outside the store's namespace and caches
  of other session origins are never touched. A failed delete does not stop the
  others.
- Re-launching the bundle that is already active writes nothing.
- A write that fails deletes its own partial cache, never the active one, and
  leaves the previously active bundle in place.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds the requirement that the session-origin
  bundle cache is best-effort and pruned to the active bundle.

## Impact

- `apps/terminay-web/src/browserBundleHost.ts`: `BrowserBundleLaunch.persisted`,
  background commit, pruning and same-bundle skip in
  `CacheStorageBrowserBundleStore`, optional Cache Storage in
  `createBrowserSessionBundleHost`.
- `packages/ui-bundle/src/archive.ts`: exports the bundle id grammar.
- `src/remote/main.tsx`: passes Cache Storage only when the browser offers it.
- `apps/terminay-web/test/browser-bundle-host.test.mjs`: reproduction and
  regression tests.
