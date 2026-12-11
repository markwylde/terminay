## Why

An operator who sets `GITHUB_TOKEN` to lift GitHub's anonymous rate limit hands
that token to hosts that are not GitHub. `terminay daemon install`, `daemon
upgrade` (and its `--check` peek) and container upgrades follow a release
asset's redirect to GitHub's asset CDN and send the token there, and a source
build sends it to `nodejs.org` when it fetches the pinned Node runtime
(issue #1021). The code comment says a redirect "must not carry the GitHub token
onward", but every hop rebuilt its headers with the token.

## What Changes

- The CLI attaches `authorization: Bearer $GITHUB_TOKEN` only to a first,
  unredirected HTTPS request whose host name is exactly `api.github.com` or
  `github.com`.
- A request reached by following a redirect never carries the token, whatever
  its host.
- Every other request, including the Node runtime download, carries no
  authorization header; a caller's extra headers and credentials written into a
  URL cannot add one.

## Capabilities

### New Capabilities

### Modified Capabilities
- `daemon-cli`: adds a requirement that the GitHub token goes only to GitHub
  hosts and never across a redirect.

## Impact

- `apps/terminay-cli/src/http.ts` (`openStream` and its header builder), and a
  new `apps/terminay-cli/test/http.test.mjs`.
- No change for first requests to `api.github.com` or `github.com`: they still
  carry the token, so the authenticated rate limit still applies to release
  lookups.
- Asset downloads after a redirect are anonymous, as GitHub's signed asset URLs
  already require.
