## Context

`createCliTokenStore` (`extensions/github/src/ghConfig.ts`) caches the parsed
`hosts.yml` as one promise and relies on a watch to clear it. Three faults
combine (#755):

1. `.catch(() => new Map())` stores an empty map in the cache when the read
   fails, so a missing file is never read again.
2. The watch is armed inside the success path only, so a file missing at
   startup is never watched.
3. The watch callback clears the cache but keeps `watcher`. `node:fs` `watch`
   follows an inode; once `gh` writes a sibling and renames it over
   `hosts.yml`, the watcher is bound to the replaced file. The first rename
   fires it; later changes do not, and because `watcher` is still set, nothing
   re-arms it.

`terminay-gitea`'s `createTeaTokenStore` had the same faults and now uses a
watch-before-read store (`gitea-tea-login-recheck`). Separately, the GitHub
forge source (`forge.ts`) caches the viewer (login and organisations) per
origin, so a token for a different account keeps the old viewer.

Boundary: all of this stays inside the GitHub extension child process. Tokens
remain in memory there (ADR-0063 point 4); nothing new crosses the extension
host boundary.

## Goals / Non-Goals

**Goals:**
- A login made after startup is used on the next credential or account lookup.
- Every change to `hosts.yml`, atomic replace and deletion included, is followed.
- An account switch in `gh` shows the new account in the forge source.
- ADR-0063's spawn bounds hold: no new `gh` runs, none from a refresh.

**Non-Goals:**
- Waking a signed-out project's status refresh when `hosts.yml` changes. A
  project with no credential goes idle (`refresh.ts`) until it becomes active
  again, its repository context changes, or a credential arrives through
  sign-in; that is unchanged, as for Gitea. **Check again** in Settings re-lists
  accounts, which reads `hosts.yml`, but does not wake the idle refresh. A
  wake-up would be a new trigger under ADR-0028 and belongs in its own change.
- Invalidating the server's 60-second forge account and page cache; it expires
  by itself.

## Decisions

- **Watch before read; cache only under a live watch (same as
  `createTeaTokenStore`).** `load()` arms the watch first, then reads. The
  result is cached only when a watcher exists; with no watch (file missing,
  inotify limit, platform without `fs.watch`) every lookup reads the file,
  which ADR-0028 decision 4 allows ("fresh when asked"). This closes the window
  where a change between the read and arming the watch was lost. Chosen over
  only un-caching failures, which still lost that window and kept a cache with
  no watch after the watch failed to arm.
- **A failed read is never kept.** A read that rejects clears the cache, if it
  is still the cached one, so a late failure cannot discard a newer read.
- **A watch event re-reads; a new file version resets.** The watch callback
  only drops the cached hosts and the watcher (forget first, close in `try`, so
  a throwing `close` cannot skip the reset); the next lookup arms a fresh watch
  on the file now at the path and reads it. Whether the file was written is
  decided by its version (mtime, size and inode, taken before the read): a new
  version, or the file reappearing, clears the `gh auth token` results,
  `rejectedGh`, `'file'` rejections and non-environment `lastSource`. Chosen
  over resetting on every event because a watch can fire without a write (on
  Windows, libuv also reports last-access updates, so the store's own read
  could fire it), which would re-run `gh` and break ADR-0063's once-per-host
  bound; and over comparing text, because `gh auth login` may renew a keychain
  token while writing identical bytes, which must still let `gh` run once more.
  The same check runs on every read, so with no live watch a rewritten file
  still lifts rejections and asks `gh` again.
- **A rejection started before a change is not applied after it.** A `gh`
  rejection is recorded when the pending `gh auth token` settles; a generation
  counter, bumped on each change, drops it if the file changed meanwhile.
- **A watch error is a change.** The adapter in `index.ts` forwards `error` to
  the same callback (`watcher.on('error', onChange)`), as `terminay-gitea`
  does, so watcher lifecycle stays in the store.
- **Viewer keyed by token.** The forge source keeps `{ token, viewer }` per
  origin and refetches when the token differs, so an account switch shows the
  new login without a 401. Chosen over invalidating from `hosts.yml` events,
  which would couple the forge source to the store's watch.

## Risks / Trade-offs

- [No live watch means a read per lookup] → An `ENOENT` or small file read per
  refresh is negligible; a missing file lists no host, so it never runs `gh`.
- [A burst of watch events during one replace] → The first event closes the
  watcher; reads are deduplicated by the cached promise.
- [A signed-out project does not refresh by itself after `gh auth login`] →
  Documented non-goal; **Check again** lists the account at once, and the
  status appears when the project next becomes active.

## Open Questions

None.
