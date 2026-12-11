## 1. Reproduce

- [x] 1.1 Add `apps/terminay-cli/test/http.test.mjs` with two HTTPS-fixture tests and `GITHUB_TOKEN` set: a host that redirects to a second host, and a direct request to a non-GitHub host; each asserts the second or non-GitHub host received no `authorization` header. Verified: after `npm run build -w terminay`, `node --test --test-force-exit --test-timeout=120000 test/http.test.mjs` fails on unchanged code with `Bearer <token>` received.

## 2. Keep the token on GitHub

- [x] 2.1 In `apps/terminay-cli/src/http.ts`, add `githubTokenFor(url, redirected)` that returns `Bearer $GITHUB_TOKEN` only for an `https:` URL with host name `api.github.com` or `github.com` on a first hop and a non-empty token, and build request headers from it. Verified: the tests in 1.1 pass.
- [x] 2.2 Make `openStream` pass a redirected flag into each followed hop so no redirected request gets the token, and drop any `authorization` key from `extraHeaders`. Verified by 2.4.
- [x] 2.3 Add table tests for `githubTokenFor`: both GitHub hosts get the token (also uppercase and `:443`); `nodejs.org`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `evil.github.com`, `github.com.evil.example`, `api.github.com.evil.example` and `http://github.com` do not; redirected `github.com` and `api.github.com` hops do not; unset or empty token gives nothing. Verified: the bounded `node --test` run of the file passes.
- [x] 2.4 Add end-to-end redirect tests that resolve `github.com` and `api.github.com` to a local HTTPS fixture: the first hop to `github.com` receives `Bearer <token>`; a redirect to `api.github.com` and a second redirect to `github.com` receive none; an `authorization` passed in `extraHeaders` never reaches the server. Verified: they pass, and fail when the redirected flag is forced to `false`.
- [x] 2.5 Forward only `range` from `extraHeaders`, clear URL user name and password on every hop, and reject a malformed redirect `Location`. Verified: tests for a smuggled `cookie`/`proxy-authorization`, a `user:pass@` URL and redirect target, and a `https://[::1` location pass, and the userinfo test fails when the clearing is removed.
- [x] 2.6 Add end-to-end tests for `github.com` (with a relative redirect) → non-GitHub asset host, and a first request to `api.github.com`. Verified: they pass.
- [x] 2.7 Correct the module comment that says the CLI talks to one host family. Verified by reading it.

## 3. Check

- [x] 3.1 `npm run lint`, `npm run typecheck -w terminay`, and `npm test -w terminay` pass. Verified by their exit status.
- [x] 3.2 `openspec validate github-token-stays-on-github --strict` passes, and `openspec validate --all` reports no failure in this change. Verified by their output.
