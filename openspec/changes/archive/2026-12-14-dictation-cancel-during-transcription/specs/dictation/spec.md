## MODIFIED Requirements

### Requirement: Recording flow

Dictation SHALL follow an ordered flow: the user starts dictation while a live terminal is active; Terminay binds a unique request id to the selected server, project, panel, and terminal session; the client asks for microphone permission and starts local recording; an overlay shows recording state, elapsed time, audio level, Stop, and Cancel; capture stops on explicit Stop, the configured silence interval, or the maximum duration; Cancel discards local audio and performs no transcription or terminal write; the client uploads the bounded audio through the application protocol; the server transcribes it and returns or publishes the normalized result; the server writes the result only if the original terminal remains live and the request is still valid; and the overlay reports success or a recoverable error and releases microphone resources.

#### Scenario: Successful dictation

- **WHEN** the user records an utterance and stops
- **THEN** the audio is uploaded, transcribed, normalized, and written to the originating terminal
- **AND** the overlay reports success and releases microphone resources

#### Scenario: Automatic stop

- **WHEN** the configured silence interval elapses after speech begins, or the maximum duration is reached
- **THEN** capture stops automatically

#### Scenario: Cancel before upload

- **WHEN** the user cancels the recording
- **THEN** local audio is discarded, no transcription runs, and nothing is written to the terminal

#### Scenario: Cancel while transcribing

- **WHEN** the user cancels dictation after capture has stopped and a transcription request is in flight but before its result is inserted
- **THEN** the transcription request is cancelled and its result is discarded
- **AND** no transcript is written to the terminal

#### Scenario: Second dictation while one is active

- **WHEN** the user starts another dictation request while one is active
- **THEN** Terminay offers to cancel the first request
- **AND** never runs two microphone captures implicitly

#### Scenario: Second start while the microphone is opening

- **WHEN** the user starts dictation again while the first start is still waiting for microphone permission or setting up capture, before recording begins
- **THEN** the second start is refused with a message that dictation is already starting, and no prompt to cancel the first request is shown
- **AND** only one microphone stream is opened, and once recording has started, stopping or cancelling dictation releases it

#### Scenario: Start after a failed start

- **WHEN** a dictation start fails because microphone permission is denied or capture setup fails
- **THEN** a later start asks for the microphone again
