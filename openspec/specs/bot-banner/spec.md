# bot-banner Specification

## Purpose

A bot has at most one banner: a page, a summary, data and declared actions shown above its tab. Everything a bot writes to its banner is redacted of injected tokens before the server stores or sends it.

## Requirements

### Requirement: Banner writes are redacted

Before a banner write is checked, stored or answered, the server SHALL replace every exact occurrence of a token value injected into the bot, including secrets bound to the calling execution, with `[redacted]`. This SHALL cover the page, the summary, every data string and object key, each action's id, label and message, and the idempotency key. Limits SHALL apply to the redacted values; the page file and the data SHALL also be within their limits before redaction.

#### Scenario: A page that prints the bot's key

- **WHEN** a bot whose Sign-in is an API key calls `banner_set` with a page, summary, data value, data key, action label, action message and idempotency key that each contain the key
- **THEN** the stored banner, `banner_get` and every client show `[redacted]` where the key was, and `banner.json` holds no copy of the key

#### Scenario: An action id that is the key

- **WHEN** an execution calls `banner_set` with an action whose id is the bot's key
- **THEN** the call is refused as an invalid action id and the banner is unchanged

#### Scenario: Data that carries the key

- **WHEN** an execution calls `banner_data` with a summary and data that contain the bot's key
- **THEN** the stored summary and data show `[redacted]` where the key was

#### Scenario: A clear whose key carries the token

- **WHEN** an execution calls `banner_clear` with an idempotency key that contains the bot's key
- **THEN** the banner is cleared and `banner.json` holds no copy of the key

#### Scenario: An execution secret in the banner

- **WHEN** an execution whose bot has no sign-in puts a secret bound to that execution in its banner summary
- **THEN** the stored summary shows `[redacted]` where the secret was

### Requirement: Redacted banner writes keep their idempotency

A repeated banner write with the same arguments SHALL be answered from its key after redaction, and a reused key with different arguments SHALL be refused, as for any banner write.

#### Scenario: A retried write that carried the key

- **WHEN** an execution repeats a successful `banner_set` whose arguments contained the bot's key, with the same idempotency key and arguments
- **THEN** the call returns the first result and the banner is unchanged

### Requirement: A banner write that cannot be redacted is refused

When the server cannot read the bot's sign-in to redact a banner write, the write SHALL be refused as unavailable and the banner SHALL be unchanged. A write whose execution is stopped while the server prepares redaction SHALL be refused and SHALL change nothing.

#### Scenario: The sign-in cannot be read

- **WHEN** an execution calls `banner_set`, `banner_data` or `banner_clear` and the bot's token sign-in cannot be read
- **THEN** the call is refused and the banner is unchanged

#### Scenario: Stopped while redaction is prepared

- **WHEN** an execution's `banner_data` is waiting for the bot's sign-in to be read and the execution is stopped
- **THEN** the call is refused and the banner is unchanged
