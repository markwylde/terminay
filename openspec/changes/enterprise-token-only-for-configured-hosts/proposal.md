## Why

Opening a repository whose remote points at a server you have never used can
hand that server your GitHub Enterprise token. If `GH_ENTERPRISE_TOKEN` (or
`GITHUB_ENTERPRISE_TOKEN`) is set, `terminay-github` sends it as a bearer token
to any non-`github.com` origin that its unauthenticated probe classifies as
GitHub Enterprise Server. The probe trusts one response header that the remote
server controls, so `https://evil.example` only has to answer
`x-github-enterprise-version` on `/api/v3/meta` to receive the token at
`/api/graphql` (issue #754).

## What Changes

- The enterprise environment token is offered only to a host the user named:
  the host in `GH_HOST`, or a host listed in `gh`'s `hosts.yml`. Any other
  origin gets no environment token, falls through to a token stored for it
  through sign-in, or asks for sign-in.
- `github.com` keeps using `GH_TOKEN`/`GITHUB_TOKEN`, unchanged.
- The forge source reports an account for the `GH_HOST` host when an
  enterprise environment token is set, as it already does for `github.com`
  with `GH_TOKEN`.

## Capabilities

### New Capabilities

### Modified Capabilities
- `built-in-extensions`: the GitHub credential requirement limits the
  enterprise environment token to `GH_HOST` and hosts `gh` lists; the forge
  account requirement names `GH_HOST` as the enterprise token's host.

## Impact

- `extensions/github/src/ghConfig.ts` (`environmentToken`,
  `createCliTokenStore`), and the extension's tests.
- Users who relied on `GH_ENTERPRISE_TOKEN` for a GHES host without `GH_HOST`
  set and without a `gh` login for it must set `GH_HOST` or sign in. This
  matches how `gh` itself scopes the token.
