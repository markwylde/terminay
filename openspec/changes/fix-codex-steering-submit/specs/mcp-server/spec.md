## MODIFIED Requirements

### Requirement: Terminal write boundary

Writes SHALL target an exact immutable terminal session, SHALL fail after exit or revocation, and SHALL pass through the same authorization, recording, activity, input-ordering, and backpressure boundaries as other non-interactive terminal input. Multiline commands SHALL use the terminal's established paste and submission semantics.

Both MCP hosts SHALL use the canonical terminal mode when submitting plain text with bracketed paste.

#### Scenario: Write after terminal exit

- **WHEN** a write targets a terminal that has exited or whose capability was revoked
- **THEN** the write fails

#### Scenario: Write passes canonical boundaries

- **WHEN** an MCP write is accepted
- **THEN** it traverses the same authorization, recording, activity, input-ordering, and backpressure boundaries as other non-interactive terminal input

#### Scenario: Text and submit with bracketed paste enabled

- **WHEN** a call uses `submit: true` with nonempty plain text and bracketed paste is enabled and the frame fits the terminal's per-write UTF-8 byte limit
- **THEN** the server sends the exact text in one authorized bracketed paste, then writes each named key and the final Enter separately, and reports all PTY bytes written including the frame

#### Scenario: Submitting a long prompt to a paste-aware composer

- **WHEN** one `write_terminal` call supplies a long prompt and `submit: true` to an idle Codex composer with bracketed paste enabled
- **THEN** the composer submits the prompt once, preserving each literal newline in the text

#### Scenario: Bracketed paste is unavailable

- **WHEN** bracketed paste is off or unknown or the text cannot be framed within the per-write limit
- **THEN** the call sends raw text followed by the requested key presses, subject to the usual input limits

#### Scenario: Raw text and explicit keys

- **WHEN** the caller sends text without `submit: true` or the text contains C0 or C1 controls or DEL other than tab, LF and CRLF
- **THEN** the call sends the validated text raw and each requested key separately

#### Scenario: Submitting an existing draft

- **WHEN** the caller requests `submit: true` with no text or named keys
- **THEN** the tool sends one Enter to the existing draft without a paste frame

#### Scenario: Cancelling after the body

- **WHEN** the call is cancelled before all requested key presses have been written
- **THEN** the server sends no remaining key presses and returns the cancellation error
