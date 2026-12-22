## 1. Shared format and server

- [x] 1.1 Records with no invite and deletion records, an expired invite read as none, shared vectors for each (`packages/protocol` account-records test)
- [x] 1.2 Host account state and actions without the setting or the switch, plus `accountPage` (`packages/protocol` host test)
- [x] 1.3 A server refuses to start a chain automatically after a revocation (server invite flow test)

## 2. Desktop

- [x] 2.1 One settle step: add, agree names, delete, refresh invites, allow again (`scripts/desktop-account-sync.test.mjs`)
- [x] 2.2 Pairing, exposing, renaming and forgetting reach the account; another server's window is confirmed by Desktop (`scripts/desktop-account-sync-host.test.mjs`, window access tests)
- [x] 2.3 The setting is gone, Sync is always listed, and another server's window opens it in a Local window (settings and UI tests)
- [ ] 2.4 Desktop end-to-end: sign in, both servers added, second device opens, rename and forget cross over (`e2e/account-sync-desktop.spec.ts` on CI)

## 3. Web app (terminay.com)

- [ ] 3.1 The record format against the shared vectors
- [ ] 3.2 Keys kept between visits; saved connections added, renamed and deleted through the account (`managerAccount` tests)
- [ ] 3.3 A paired session frame supplies its server's invite (framed host and end-to-end tests on CI)
- [ ] 3.4 The announce flag is gone from server, app and docs
- [ ] 3.5 Every failed press says why at the row or control used, on the web and on Desktop (browser and UI tests, one per kind of failure)

## 4. Release

- [ ] 4.1 CI green on both pull requests
- [ ] 4.2 Web app live before the Desktop release; the infrastructure variable removed
