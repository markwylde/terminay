## Why

With two accounts on one forge, a refresh where one account fails lists every item of the working account twice, and items closed there stay listed. The list decides which old items to keep by source alone, while the server reports outcomes per source and origin (#1471).

## What Changes

- After a refresh, only the failed account's (source and origin) previously loaded items are kept.
- A failure that names no account (absent or empty origin) keeps all of that source's items.

## Capabilities

### New Capabilities

### Modified Capabilities

- `pull-requests-and-issues`: "A failed refresh keeps the loaded pull requests and issues" applies per account.

## Impact

`src/forge/forgeListController.ts` and its tests. No server, protocol or visual change.
