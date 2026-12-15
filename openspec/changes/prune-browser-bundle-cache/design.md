## Context

The direct browser session host (`apps/terminay-web`) receives one gzip archive
per launch from its primary session origin, verifies and extracts it, and hands
the extracted assets to a `BrowserBundleStore`. The production store,
`CacheStorageBrowserBundleStore`, writes each asset into
`terminay.session-archives.v1.bundle.<encoded origin>.<bundleId>` and then an
active pointer into `terminay.session-archives.v1.active`. In this repository
only tests call `current()`; ADR-0012 allows the session origin's service worker
to serve `/remote-app/` assets. Each server build has a new bundle id, so every
update adds a cache and none is removed. `commit` is awaited inside
`installAndPrepare`, so a quota rejection fails the bootstrap.

## Goals / Non-Goals

**Goals:** a storage failure or missing Cache Storage never blocks a verified
bundle; Cache Storage holds at most one complete bundle per session origin after
a successful write; a device already at its quota recovers on its next launch.

**Non-Goals:** launching offline from the cache (the web host requires the
session origin to be reachable to open a profile); changing archive
verification, the archive format, or the bundle-to-host checks; touching caches
the store does not own, such as a service worker's.

## Decisions

1. **Keep the write, make it best-effort, run it after verification returns.**
   `installAndPrepare` verifies, builds the frozen launch, then starts the
   commit through `Promise.resolve().then(...)` so even a synchronous throw from
   a store becomes `false`. The launch carries `persisted: Promise<boolean>`,
   which never rejects, so it cannot become an unhandled rejection. Alternative:
   delete the write. Rejected because ADR-0012's service worker may serve
   `/remote-app/` from the session origin's caches, and the store's atomic
   contract is useful to a later offline path. Cost: the extracted assets are
   still copied and written while the workspace mounts; the write is
   sequential I/O off the launch's critical path.
2. **Prune stale caches before writing, the old active one after.** `commit`
   reads the active pointer, then deletes every cache of the origin except the
   active bundle's and the incoming one's, then writes, publishes the pointer,
   and deletes the previously active cache. Pruning before the write is what
   lets a device that hit #1069 recover; keeping the active cache until the
   pointer moves keeps a complete bundle at every moment.
3. **An origin's cache is recognised exactly.** A name belongs to the origin
   when it starts with `<namespace>.bundle.<encoded origin>.` and the remainder
   matches the archive bundle id grammar, exported from
   `@terminay/ui-bundle/archive`. That grammar has no `.`, and
   `encodeURIComponent` keeps `.` in hosts, so `https://a.test` never matches
   `https://a.test.example`'s caches. Names outside the namespace are ignored.
4. **Deletes are independent.** Each delete is attempted; a failure is
   remembered and reported as `persisted === false` after the rest have run.
   The newly committed bundle and pointer stay valid.
5. **The active bundle is never rewritten or deleted by a failure.** When the
   pointer already names the incoming bundle id, `commit` writes nothing. A
   failed write deletes its cache only when that cache is not the active one.
6. **Cache Storage is optional.** `createBrowserSessionBundleHost` accepts an
   absent `CacheStorage` and then uses the in-memory store. `main.tsx` passes
   `globalThis.caches` only when it is defined, so its absence cannot fail the
   `host-runtime` step.

**Boundary:** the session-origin shell owns bundle installation
(connections-and-client-hosts, Web host offline and reachability behaviour;
ADR-0005, ADR-0012). Pruning is keyed by the exact session origin, so one
origin's shell never deletes another origin's bundle, and the PWA manager still
never receives bundle bytes.

## Risks / Trade-offs

- [Two tabs of one origin launching different builds at once] → one may prune
  the other's freshly written bundle. Accepted: nothing in the launch reads the
  cache, and the next launch rewrites it.
- [A failed write is silent to the user] → by design; it is observable on
  `persisted`.
