## ADDED Requirements

### Requirement: Session source start is retried

While a session source is wanted, a start that fails or exceeds its deadline SHALL be retried after a delay that grows from 1 second to at most 60 seconds. A source is wanted while agent status is on and its extension is enabled and its host running. The previous attempt SHALL be cancelled and its publications fenced before the next begins; the host SHALL NOT wait for its teardown to finish. At most 20 retries SHALL follow one another without success. The count SHALL start again when the source becomes live, when a harness switch or the agent status setting changes, and when the extension's host starts. When the retries are spent, the next of those events SHALL try again.

#### Scenario: First start times out
- **WHEN** a source's first start exceeds its deadline and its second succeeds
- **THEN** the source is live without user action, and the first attempt was cancelled before the second began

#### Scenario: Previous attempt never finishes stopping
- **WHEN** a cancelled attempt's teardown never completes
- **THEN** the next attempt still begins

#### Scenario: Retries spent
- **WHEN** a source has failed its first start and 20 retries
- **THEN** no timer remains, the source is still shown as not live, and restarting its extension tries again

#### Scenario: Disabled while waiting to retry
- **WHEN** agent status is switched off while a retry is scheduled
- **THEN** no further attempt is made

#### Scenario: Late result
- **WHEN** an abandoned attempt resolves, reports, or publishes after a newer attempt began
- **THEN** the newer attempt's state and sessions are unchanged

### Requirement: Session source retry and host crash supervision

Retrying a source SHALL NOT restart its extension child. While a host is restarting after a crash, its sources SHALL NOT be retried separately, and SHALL be started when the host runs. While a host is quarantined, its sources SHALL NOT be started, and Extensions SHALL show **Quarantined** in preference to the source's state.

#### Scenario: Child crashes during backoff
- **WHEN** an extension child crashes while its source waits to retry
- **THEN** the scheduled retry is cancelled and the source starts when the host runs again

#### Scenario: Quarantined
- **WHEN** an extension with a session source is quarantined
- **THEN** no source start is attempted and Extensions shows it as quarantined

### Requirement: Session source readiness

A running source MAY report through its publisher which enabled harnesses are pending and which have failed. Each report SHALL replace the last. It SHALL carry at most the declared harness count of ids, each declared, with none repeated or in both lists; any other report SHALL be rejected whole. A declared harness that is switched off when the report arrives SHALL be ignored. A report SHALL be applied after every publication made before it. Reports made during start SHALL be applied before the start's result, so a source that reports before resolving is never briefly settled. A source that never reports SHALL have no pending or failed harness.

#### Scenario: One harness is slow
- **WHEN** a source reports Antigravity pending and publishes a Claude Code session
- **THEN** the session is accepted and the source is live with Antigravity pending

#### Scenario: Report made during start
- **WHEN** a source reports Antigravity pending and then resolves its start
- **THEN** observation was never settled in between

#### Scenario: Invalid report
- **WHEN** a report names an undeclared harness or lists one as both pending and failed
- **THEN** it is rejected and readiness is unchanged

#### Scenario: Harness switched off mid-report
- **WHEN** Grok is switched off while a report naming it is in flight
- **THEN** the report's other harnesses are applied and Grok is neither pending nor failed

### Requirement: Failed harnesses are retried

The host SHALL ask a live source to run its failed harnesses again, with the same delays and limit as a failed start but counted separately. That count SHALL start again only when no enabled harness is pending or failed, or on an event that restarts the start count. Harnesses already live SHALL be undisturbed, and a publication caught by a harness switch SHALL lose only the sessions of the harness switched off.

#### Scenario: Publication caught by a switch
- **WHEN** Codex is switched off while a batch holding a Codex and a Claude Code session is in flight
- **THEN** the Claude Code session is accepted

#### Scenario: Harness keeps failing
- **WHEN** Grok goes failed, pending, failed repeatedly while Claude Code stays live
- **THEN** the delay keeps growing, the limit applies, and Claude Code sessions are unchanged

### Requirement: Session source state in Extensions

An enabled extension whose session source is not live SHALL be shown as **Starting** before its first result and **Reconnecting** after a failure, and not as **On**. Once live, its card SHALL name each pending or failed harness. The display SHALL update without reopening Settings.

#### Scenario: Source lost
- **WHEN** the built-in agents source fails to start
- **THEN** its Extensions entry reads **Reconnecting**

#### Scenario: Source recovers
- **WHEN** that source becomes live while Settings is open
- **THEN** its entry reads **On**

#### Scenario: Pending harness named
- **WHEN** the source is live and Antigravity is pending
- **THEN** the Antigravity row shows that it is starting and the other rows do not
