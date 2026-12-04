## Context

`createCliTokenStore().token(origin)` returns, first, `environmentToken(origin,
env)`. For any origin other than `https://github.com` that is
`GH_ENTERPRISE_TOKEN`, then `GITHUB_ENTERPRISE_TOKEN`. The worktree insight
runtime and the forge source call it for every origin the probe in `probe.ts`
calls GitHub. The probe is unauthenticated and decides from the remote's own
answer (`x-github-enterprise-version` header or `installed_version`), so the
remote server chooses whether it receives the token.

The repository's remote URL comes from the cloned repository, which is
untrusted input. The environment token is a server-side secret. This change
sits on the boundary between them.

## Goals / Non-Goals

**Goals:**
- An environment token is sent only to a host the user configured.
- No change for `github.com`, for `hosts.yml` logins, or for stored sign-in
  tokens.

**Non-Goals:**
- Changing the GHES probe. It still decides which origins are treated as
  GitHub; it no longer decides which ones get a credential.
- Supporting `GH_TOKEN` for `*.ghe.com` hosts.

## Decisions

1. **The enterprise token's hosts are `GH_HOST` and the hosts in `hosts.yml`.**
   This is what the issue asks for and mirrors `gh`: `gh` sends
   `GH_ENTERPRISE_TOKEN` to the host it is talking to, which is `GH_HOST` or a
   host the user logged in to. Alternatives: an extension setting listing
   allowed hosts (new UI and storage for a case `GH_HOST` already covers), or
   authenticating the probe (cannot work: anything the server answers is
   chosen by the server).
2. **Matching is by `host[:port]`, case-insensitive.** `GH_HOST` and
   `hosts.yml` keys are compared with `ghHostOf(origin)` lowercased, the same
   key the store already uses for `hosts.yml`. `GH_HOST` is trimmed and
   accepted only when it is a bare host name (the `remote.ts` host rule) with
   an optional port; a scheme, path or other junk makes it ignored, which
   fails closed and keeps `origins()` from building a bogus origin. A
   `GH_HOST` of `github.com` is ignored: that origin keeps its own variables.
3. **The check lives in `createCliTokenStore`, not the probe or the callers.**
   Both the insight runtime and the forge source get credentials through the
   store, so one gate covers both. `environmentToken` gains the set of allowed
   hosts as input rather than reading files itself.
4. **`origins()` adds the `GH_HOST` origin** when an enterprise token is set,
   so the forge source reports that account just as it reports `github.com`
   for `GH_TOKEN`.

## Risks / Trade-offs

- [A GHES user with only `GH_ENTERPRISE_TOKEN` set, no `GH_HOST` and no `gh`
  login, loses automatic credentials] → They are asked to sign in, and the
  fix is to set `GH_HOST`, which `gh` itself needs to use the token for that
  host.
- [A host that answers the probe still gets a sign-in prompt, whose token
  link points at that host] → Unchanged behaviour, and the user has to act to
  hand over a token; tightening sign-in is a separate change.
- [Authenticated requests follow redirects] → Node's `fetch` drops
  `Authorization` on a cross-origin redirect, so a configured host cannot
  bounce the token elsewhere; this change does not alter request options.
- [With an enterprise token meant for one host, every other host `hosts.yml`
  lists also receives it first, before that host's own login] → This is how
  `gh` itself treats `GH_ENTERPRISE_TOKEN`, and every such host is one the user
  logged in to; set the token per host by running `gh` instead if that matters.
- [`hosts.yml` cannot be read] → The enterprise token is offered only to
  `GH_HOST`; failing closed is the safe direction.
