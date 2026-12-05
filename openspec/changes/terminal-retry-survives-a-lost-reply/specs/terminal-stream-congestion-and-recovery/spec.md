## MODIFIED Requirements

### Requirement: A display can always recover

Whether a re-attach is already pending for a gap SHALL be state a recovery controller owns, and every path out of recovery SHALL either start that re-attach or return the display to streaming where the next skip is honoured. Declining an attempt because a newer attachment has taken the display over SHALL end that attempt and never the display's ability to recover; the same SHALL apply to an attach that fails or throws. No sequence of skips, attach completions, and retry timers SHALL leave a display that ignores skips with no re-attach pending.

No reply the client waits for SHALL hold a display unrecoverable. A terminal acknowledgement, the replaced attachment's acknowledgement flush and detach, and each attach or resume SHALL each end within a bounded time, measured only while the client was running. A lost acknowledgement reply SHALL become a visible, retryable terminal error. A re-attach on the same client SHALL go to the server after at most a bounded wait for any earlier attach or detach of that terminal, answered or not. A window reload SHALL NOT be the only way back to a terminal whose session is still running.

#### Scenario: Newer attachment takes over

- **WHEN** a recovery attempt is declined because a newer attachment took the display over
- **THEN** only that attempt ends and the display can still recover

#### Scenario: Attach fails or throws

- **WHEN** an attach attempt fails or throws
- **THEN** the display retains a pending re-attach or returns to streaming where the next skip is honoured

#### Scenario: Interleaved skips and retries

- **WHEN** skips, attach completions, and retry timers interleave arbitrarily
- **THEN** no display is left ignoring skips with no re-attach pending

#### Scenario: An acknowledgement reply is lost

- **WHEN** the client acknowledges rendered output and no reply to that acknowledgement arrives
- **THEN** the acknowledgement fails within its deadline and the terminal shows a retryable error instead of freezing silently

#### Scenario: Retry after a lost acknowledgement reply

- **WHEN** a terminal's acknowledgement reply was lost and the panel recovers or the user presses Retry on the same client
- **THEN** the replacement attachment is requested and completes, and the terminal streams new output again without a window reload

#### Scenario: A detach or unsubscribe reply is lost

- **WHEN** the reply to the replaced attachment's detach or event unsubscribe never arrives
- **THEN** the replacement attachment is still requested after a bounded wait, and the late cleanup never removes or disables the replacement

#### Scenario: An attach or resume reply is lost

- **WHEN** an attach or resume on Retry gets no reply
- **THEN** it fails within its deadline with a retryable error, and a second Retry reaches the server instead of queueing behind the first

#### Scenario: The client was suspended while a reply was outstanding

- **WHEN** the client resumes from a suspension after an acknowledgement's deadline passed
- **THEN** that acknowledgement is given one fresh deadline rather than failing the terminal

#### Scenario: A fresh client is unaffected

- **WHEN** a new client attaches the same terminal session while an earlier client's acknowledgement reply is still outstanding
- **THEN** the new client attaches without waiting on the earlier client
