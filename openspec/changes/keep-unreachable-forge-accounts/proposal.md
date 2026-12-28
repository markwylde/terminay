## Why

When Gitea or GitHub is down or answering errors, Home says no forge account is set up and drops the items it was showing. With two accounts, the unreachable one's items vanish with no message (issue #1469).

The cause: both forge extensions leave an account out of `accounts()` when its origin cannot be asked, so the forge service sees no account rather than a failed source.

## What Changes

- The Gitea and GitHub forge sources list every account they hold a credential for, whether or not its origin answers. Its query then fails, so the list names the unreachable origin. Origins are asked side by side, each within a limit shorter than the host's.
- A phone list names the forge that could not be reached, with items or without, and never says there is nothing instead.
- The forge service does not report "no account" when a source's account list failed.
- A list whose refresh fails for one account keeps only that account's earlier items, so another account on the same forge is not listed twice.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forge-sources`: Forge accounts stay listed while their origin cannot be reached.
- `pull-requests-and-issues`: A failed refresh keeps the items of the account that failed.

## Impact

`extensions/gitea/src/forge.ts`, `extensions/github/src/forge.ts`, `src/forge/forgeListController.ts`, `src/forge/forgeModel.ts`, `src/forge/ForgeCompactPage.tsx`, `packages/server-core/src/forge/service.ts` and their tests. No protocol, API or storage change.

Not covered: the project Git tab does not name a failed source, and a sign-in account is not known again after a restart until its origin is claimed. Both predate this change.
