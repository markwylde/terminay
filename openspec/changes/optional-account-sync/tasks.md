Repositories: tasks are in this repository unless marked **[terminay.com]** or **[darkauth]**. Each lands in its own pull request.

## 1. Shared protocol

- [x] 1.1 Add invite join, enrolment and refusal payloads and strict parsers to `packages/protocol`, with fixed vectors. Verify: vector and malformed-input tests pass in Node and WebCrypto.
- [x] 1.2 Add record derivation, padding, encryption and parsing to `packages/protocol`, WebCrypto only, with fixed vectors. Verify: vectors, altered-byte, swapped-id and foreign-origin tests pass.
- [x] 1.3 Add the sign-in request and verified key-delivery helpers to `packages/protocol`. Verify: tests reject a wrong hash, client, subject, state, return address and expiry.

- [x] 1.4 Add the `account` host capability, its actions and events, to `packages/protocol/src/host.ts`. Verify: host tests refuse unknown fields, a missing gesture and any secret field.

## 2. Server invites

- [x] 2.1 Add the invite chain store to `packages/server-core/src/remote`, storing public keys only, with bounds and expiry. Verify: unit tests for mint, refresh, consume, end and bounds.
- [x] 2.2 Persist chains and unanswered join notices on both server hosts, above any one exposure, and register the state files. Verify: restart, replaced-exposure, corrupt-file and registry tests pass.
- [x] 2.3 Accept invite-proved joins and `/api/devices/enroll-invited` in the pairing host, with scope checks on every device endpoint, one serialized step and signed refusals. Verify: real loopback WebRTC tests cover every enrolment scenario; existing pairing tests pass unchanged.
- [x] 2.4 Serve `/api/invites/*` to requests that spend a ticket. Verify: tests refuse an unauthenticated peer and a refresh of an ended chain.
- [x] 2.5 End and save chains before revoking a device or answering an identity reset, on both hosts, and close invited handshakes. Verify: tests for order, a stop between the writes, reset before exposure and a returning revoked device.
- [x] 2.6 Record and publish joined devices, with acknowledge and revoke operations on both hosts. Verify: operation-list and status tests on both hosts, and that the joining device neither sees nor answers its notice.

## 3. Desktop account

- [x] 3.1 Add the off-by-default device setting. Verify: settings authority and settings-place tests; a test that no account request is made while off.
- [x] 3.2 Implement browser sign-in with the loopback listener. Verify: tests for state, host header, origin, other paths, single use, timeout, cancel, pinned provider and unsafe provider addresses.
- [x] 3.3 Implement the protected account record, refresh, sign-out and key-change confirmation. Register the state file. Verify: tests with unavailable and plain-text encryption, offline sign-out, and a changed key accepted (each old record deleted once rewritten) and declined.
- [x] 3.4 Implement the records client. Verify: tests for conflict, a deleted record, oversized answers, offline and token refresh.
- [x] 3.5 Turn sync on and off per server, and refresh ageing invites on connect, for remote servers and the embedded server, and remember to end a chain when a server was away. Verify: tests against a real pairing host.
- [x] 3.6 List and open synced servers. Verify: tests for first open, race and no live invite.

## 4. Workspace interface

- [x] 4.1 Add account and per-server sync controls to **Settings › Sync** on this device, and synced entries to the server list. Verify: component tests, wording test and `check:ui`.
- [x] 4.2 Add the joined-device notice with **Revoke** and **Keep** to **Settings › Remote access** and the connection menu, and the native Desktop notification. Verify: component tests and an e2e assertion.

- [x] 4.3 Keep the account to windows on Desktop's Local bundle, in the main process. Verify: unit tests and an e2e test with a compromised server bundle over IPC.

## 5. Identity provider **[darkauth]**

- [x] 5.1 Match registered loopback redirect addresses on any port. Verify: unit and browser tests, including refusal of `localhost`, other paths and other hosts.
- [x] 5.2 Require explicit approval for native redirects even with remembered consent. Verify: tests for loopback, custom scheme, `prompt=none` and unchanged web behaviour.

- [x] 5.3 Confirm a password reset ends relying-party sessions. Verify: a test covers it.

## 6. Hosted manager **[terminay.com]**

- [x] 6.1 Add the account records API and its table. Specify it in `specs/remote.md`. Verify: tests for wrong audience, id token, unsigned and symmetric tokens, expiry, session host, stale write, isolation between accounts, limits, headers and absence when unconfigured.
- [x] 6.2 Add the configured sign-in origin to the manager's content policy only. Verify: header tests with and without configuration.
- [ ] 6.3 Add manager sign-in, silent key return, sign-out and key-change confirmation. Verify: browser tests against the provider mock, including an ended provider session.
- [ ] 6.4 List synced servers, hand an invite to its own frame and store the successor. Verify: closed-schema tests, refusal of a successor that names other fields or was not asked for, and a browser test with two origins.
- [ ] 6.5 Enrol by invite in the session page. Verify: real relay test.
- [ ] 6.6 Update `specs/remote.md`, the README and the end-to-end stack. Verify: `test:app` and `test:e2e` pass.

## 7. Deployment

- [ ] 7.1 Prepare infrastructure settings with the feature off. Verify: the contract tests pass.

## 8. Whole feature

- [ ] 8.1 Test sign-in on two devices, sync, first open, notice, revoke and sign-out together. Verify: end-to-end run with screenshots.
- [ ] 8.2 Sync delta specs, add `@covers` markers and run the repository gates. Verify: `openspec validate --all`, `node scripts/spec-coverage.mjs` and CI pass.
