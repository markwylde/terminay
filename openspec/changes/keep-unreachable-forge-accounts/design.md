## Context

`ForgeService` already turns a failed query into a failed source per origin, and the list controller keeps a failed source's items. Neither is reached when `accounts()` omits the account: with no account, no stream is opened.

## Goals / Non-Goals

**Goals:** an unreachable or erroring origin is named as failed, and its loaded items stay.

**Non-Goals:** claims (ADR-0217 covers them), rejected credentials (401 behaviour is unchanged), retries or timers.

## Decisions

- **List the account from what is already known**, rather than throwing from `accounts()`. Throwing fails the whole source: a healthy second origin would be listed no longer, and the failure would carry no origin. Listing the account lets the query fail for exactly that origin.
- **Login fallback:** Gitea uses the login and owners it last learned, then, for tea's own token, the tea login's user when the host would accept it, then `unknown`. A refused token forgets what was learned with it. GitHub answers a known token from memory without a request, so a failure there means the login was never learned for this token: `unknown`, with no owners.
- **Origins are asked concurrently, under one 10 s deadline** that covers reading credentials,, under the host's 15 s call limit. Asked in turn with 15 s each, one silent server would abort the whole call and drop every account.
- **`noAccounts` requires every accounts call to have answered.**
- **The compact page names failed sources** as the wide page does, with its existing empty state and banner.
- **The controller keeps items by source and origin**, not by source alone, leaving out any the new answer already holds. An outcome with no origin (the whole source failed) keeps all of that source's items.

No security boundary moves: the extension still holds the credentials and the client still receives only origin, login and error text.

## Risks / Trade-offs

- [Settings shows `unknown` for an account never reached] → it is corrected by the first lookup after the 60-second account cache expires and the server answers.
