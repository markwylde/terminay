## Context

`apps/terminay-cli/src/http.ts` is the CLI's only client for external hosts
(`docker.ts` and `health.ts` speak plain HTTP to a local socket or loopback and
send no token). `headers(accept)` added `authorization: Bearer $GITHUB_TOKEN`
whenever the variable was set, and `openStream` called it for every request,
including each redirect hop it follows by recursion. Callers reach:

- the GitHub API (`api.github.com`) for release documents;
- the GitHub web host (`github.com`) for `releases/latest`, expanded asset
  lists, and `releases/download/<tag>/<asset>` URLs;
- the hosts those download URLs redirect to (the release-asset CDN);
- `nodejs.org`, for a source build's pinned runtime.

Boundary crossed: an operator secret leaving the machine. ADR-0165 already
requires an ambient credential to go only to a host the user configured; for the
CLI the only hosts `GITHUB_TOKEN` is meant for are GitHub's.

## Goals / Non-Goals

**Goals:**
- `GITHUB_TOKEN` reaches only `api.github.com` and `github.com`, over HTTPS.
- No redirected hop carries the token, nor any authorization header.

**Non-Goals:**
- Changing which URLs the CLI fetches, its redirect limit, or its HTTPS-only rule.
- Sending the token to a GitHub Enterprise host or an `apiBase`/`webBase`
  override. Those overrides exist for tests and are not GitHub.

## Decisions

- **Exact host-name allowlist: `api.github.com` and `github.com`.** The issue
  names both, so both stay. `github.com` is where `releases/latest` and the
  expanded-asset fallback are read; authenticating there keeps the behaviour an
  operator with a token has today for those requests. Alternative rejected: a
  suffix match (`*.github.com`), which covers hosts the CLI never needs to
  authenticate to. Alternative rejected: `api.github.com` only, which changes
  more than the leak needs and was not what the issue asked for.
- **`URL.hostname`, not `URL.host`.** `URL` lowercases the host name, so case
  cannot slip past the check. The port does not change who controls the host:
  TLS still verifies the certificate is GitHub's. Matching on the host name also
  lets the test point the real GitHub names at a local fixture port.
- **HTTPS only.** `githubTokenFor` returns nothing for a non-`https:` URL, as a
  second guard behind `openStream`'s refusal of plain HTTP.
- **The redirect decides, not the target host.** `openStream` passes an
  internal "redirected" flag into the next hop, and a redirected hop never gets
  the token even when it lands on `github.com`. The answering server chose the
  target, and the CLI only needs authentication on the first request. This is
  the issue's suggested fix.
- **Caller headers cannot add a credential.** `openStream`'s `extraHeaders`
  forward only `range`, the one header a caller needs, so neither
  `authorization` nor any other credential header (`cookie`,
  `proxy-authorization`) can follow a redirect. Alternative rejected: dropping
  only `authorization`, which leaves every other credential header to follow.
- **URL credentials are dropped.** Node turns a URL's `user:pass@` into an
  `authorization: Basic` header; `openStream` clears the user name and password
  of every hop, including a redirect target, so the only source of an
  `authorization` header is `githubTokenFor`.
- **A malformed `Location` rejects.** Parsing the redirect target happens in the
  response callback, so a parse error is caught and rejects the request rather
  than throwing out of the event.
- **One predicate, tested two ways.** `githubTokenFor(url, redirected)` returns
  the header value or nothing and is exported for a table test. The redirect
  flag is tested end to end by resolving `github.com` and `api.github.com` to a
  local HTTPS fixture in the test process (`dns.lookup`), so the first hop
  really is a GitHub host name and a regression in the flag fails the test.

## Risks / Trade-offs

- A GitHub API endpoint that redirects (a renamed repository's 301) is followed
  anonymously → the CLI reads one fixed repository, and an anonymous follow-up
  only falls under the anonymous rate limit; it does not fail.
- An invalid `GITHUB_TOKEN` still breaks first requests to GitHub hosts, as it
  did before → unchanged by this change.
