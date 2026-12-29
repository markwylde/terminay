# dictation Specification

## Purpose

Dictation records a bounded utterance from the connected client's microphone, transcribes it with the configured provider, and inserts the confirmed transcript into the exact terminal where dictation started. Microphone capture is client-local, while provider credentials, transcription policy, and terminal insertion are server-authorized.

## Requirements

### Requirement: Dictation availability and invocation

The Command bar and the Desktop Terminal menu SHALL contain a **Start dictation** action. The default shortcut SHALL be `CmdOrCtrl+Shift+D` and SHALL be changeable through the normal shortcut settings. Dictation SHALL be available only when a live terminal is active and the selected client has microphone capability. Dictation SHALL remain opt-in and disabled until a provider and its required configuration are configured on the selected server.

#### Scenario: Starting dictation from the Command Bar

- **WHEN** a user invokes **Start dictation** from the Command bar, the Desktop Terminal menu, or the configured shortcut while a live terminal is active
- **THEN** Terminay begins a dictation request bound to that terminal

#### Scenario: No live terminal or no microphone capability

- **WHEN** no live terminal is active, or the selected client has no microphone capability
- **THEN** dictation is unavailable

#### Scenario: No provider configured

- **WHEN** the dictation provider or its required configuration is missing on the selected server
- **THEN** dictation is disabled

#### Scenario: Rebinding the shortcut

- **WHEN** a user changes the dictation shortcut in shortcut settings
- **THEN** the new binding starts dictation and `CmdOrCtrl+Shift+D` no longer does

#### Scenario: Custom provider without authentication

- **WHEN** OpenAI-compatible dictation is enabled with a valid endpoint URL and model and no API key
- **THEN** dictation is available without requiring a credential

### Requirement: Microphone permission across hosts

Browsers and Desktop clients SHALL request microphone permission through their platform. A first-party hosted session page SHALL capture on the session origin after a user gesture. A PWA-framed session SHALL capture in the manager after a user gesture, and the manager SHALL deliver audio to that session over the closed host channel. A denied or unavailable microphone SHALL produce a clear local error without contacting the provider.

#### Scenario: Hosted session page capture

- **WHEN** dictation starts in a first-party hosted session page
- **THEN** audio is captured on the session origin after a user gesture

#### Scenario: PWA-framed capture

- **WHEN** dictation starts in a PWA-framed session
- **THEN** the manager captures after a user gesture and delivers the audio to the session over the closed host channel

#### Scenario: Microphone permission denied

- **WHEN** the user denies microphone permission or no microphone is available
- **THEN** a clear local error is reported
- **AND** no request is sent to the transcription provider

### Requirement: Client capture responsibilities

The connected client SHALL request microphone permission, capture audio with the browser media APIs, compute local level and silence information, display and control the recorder overlay, enforce the client-side duration and size limits, and send one bounded recording with its intended server, project, and terminal identities.

#### Scenario: Client sends one bounded recording

- **WHEN** capture completes on the client
- **THEN** the client sends exactly one bounded recording carrying its intended server, project, and terminal identities

#### Scenario: Client-side limits exceeded

- **WHEN** the captured audio exceeds the client-side duration or size limit
- **THEN** the client enforces the limit before any upload

### Requirement: Server transcription responsibilities

Terminay Server SHALL validate the device and exact target session, enforce independent audio size, duration, MIME, and timeout limits, resolve the selected provider, model, language, and server-held credential, transcribe the recording, normalize the returned text, revalidate the target terminal and request identity, and write the transcript through the normal PTY input path.

#### Scenario: Server independently enforces limits

- **WHEN** the server receives an uploaded recording
- **THEN** it enforces its own audio size, duration, MIME, and timeout limits regardless of the client's checks

#### Scenario: Server revalidates before writing

- **WHEN** transcription completes
- **THEN** the server revalidates the target terminal and request identity before writing the transcript through the normal PTY input path

### Requirement: Provider credential isolation

The server-side provider adapter SHALL resolve its configured vault entry only through a scoped callback. The callback SHALL NOT be part of any client or status DTO, and no vault value SHALL be included in the selected-server/provider disclosure shown before capture.

#### Scenario: Credential never leaves the server

- **WHEN** a client requests dictation status or the pre-capture disclosure
- **THEN** the response contains no vault value and no credential callback

### Requirement: Execution-location disclosure

The captured audio SHALL be sent to the selected Terminay Server. When a remote provider is selected it SHALL then be sent to that provider; when the on-device Parakeet provider is selected it SHALL remain on the macOS server. The UI SHALL disclose the selected execution location before capture. Custom provider disclosure SHALL identify its configured endpoint and selected Terminay Server without implying that inference stays on that server.

#### Scenario: Remote provider selected

- **WHEN** a remote provider is configured and the user starts dictation
- **THEN** the UI discloses before capture that audio is sent to the selected server and then to that provider

#### Scenario: On-device provider selected

- **WHEN** the Parakeet provider is configured
- **THEN** the UI discloses that audio remains on the macOS server
- **AND** the audio is not sent to any external inference service

#### Scenario: Custom endpoint selected

- **WHEN** OpenAI-compatible dictation starts
- **THEN** the recorder identifies the selected server and configured endpoint as the audio destination

### Requirement: Capture client boundary

Shared clients SHALL use a transport-neutral `DictationCaptureClient` boundary for local capture state. It SHALL snapshot one immutable server/project/panel/session target and the confirmed selected-server/provider disclosure, accept only supported bounded audio chunks, and return a single bounded request on Stop. Duration, byte, MIME, cancellation, and disconnect/target-change cleanup SHALL be enforced before a transport is allowed to upload audio. The boundary SHALL contain no provider credential and no microphone implementation.

#### Scenario: Stop returns one bounded request

- **WHEN** the user stops a recording
- **THEN** the capture boundary returns a single bounded request for the snapshotted target

#### Scenario: Target changes during capture

- **WHEN** the client disconnects or the snapshotted target changes during capture
- **THEN** the capture boundary cleans up and no audio is uploaded

#### Scenario: Unsupported chunk offered

- **WHEN** an unsupported or oversized audio chunk is offered to the boundary
- **THEN** the boundary rejects it before any transport upload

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

### Requirement: Immutable insertion target

The terminal active at start SHALL be the only insertion target. Later focus changes, tab renames, panel movement, another window becoming active, or a second client connecting SHALL NOT retarget the transcript. If the terminal exits, the server connection changes, authorization is revoked, or the request is cancelled before insertion, Terminay SHALL discard the result and report that nothing was written.

#### Scenario: Focus changes during transcription

- **WHEN** focus moves to another terminal, a tab is renamed, a panel is moved, another window becomes active, or a second client connects while transcription is in progress
- **THEN** the transcript is still written to the terminal that was active at start

#### Scenario: Target terminal exits

- **WHEN** the originating terminal exits, the server connection changes, authorization is revoked, or the request is cancelled before insertion
- **THEN** the result is discarded and Terminay reports that nothing was written

### Requirement: Disconnect handling

A transient client disconnect SHALL cancel local capture. A fully uploaded, server-accepted request SHALL follow its request status, but SHALL NOT write to a different or exited terminal.

#### Scenario: Disconnect during capture

- **WHEN** the client disconnects while audio is still being captured
- **THEN** local capture is cancelled

#### Scenario: Disconnect after upload

- **WHEN** the client disconnects after the server accepted a fully uploaded request
- **THEN** the request follows its server-side status
- **AND** the result is not written to a different or exited terminal

### Requirement: Audio limits

Supported input formats SHALL be the formats accepted by both the capture client and the configured provider, including WebM where available. Default maximum duration SHALL be 60 seconds. Silence auto-stop SHALL default to 5 seconds after speech begins. Provider and protocol upload limits SHALL be enforced before provider submission. Audio SHALL be transferred with bounded chunks, timeout, cancellation, and backpressure. Unsupported MIME types, empty recordings, inaudible recordings, and oversized payloads SHALL fail clearly.

#### Scenario: Default duration limit

- **WHEN** a recording reaches 60 seconds without an explicit stop and no other limit is configured
- **THEN** capture stops

#### Scenario: Default silence auto-stop

- **WHEN** 5 seconds of silence elapse after speech begins and no other interval is configured
- **THEN** capture stops

#### Scenario: Unsupported or empty audio

- **WHEN** the recording uses an unsupported MIME type, is empty, is inaudible, or exceeds the payload limit
- **THEN** the request fails with a clear, distinct error before provider submission

### Requirement: Transcription providers and models

The default final-transcript model SHALL be `gpt-4o-transcribe` when OpenAI is the configured provider. Apple Silicon macOS servers SHALL be able to select the on-device Parakeet provider with the pinned `mlx-community/parakeet-tdt-0.6b-v3` model. Servers SHALL support an OpenAI-compatible provider using a configured full HTTP(S) transcription URL and arbitrary nonempty model ID. Provider selection SHALL be explicit and stable for the whole request, and failure of an on-device provider SHALL NOT fall back to a remote provider.

#### Scenario: OpenAI default model

- **WHEN** OpenAI is the configured provider and no model is chosen
- **THEN** `gpt-4o-transcribe` is used for the final transcript

#### Scenario: Parakeet availability

- **WHEN** the server runs on Apple Silicon macOS
- **THEN** the on-device Parakeet provider with model `mlx-community/parakeet-tdt-0.6b-v3` can be selected

#### Scenario: On-device provider fails

- **WHEN** the selected on-device provider fails during a request
- **THEN** the request fails and no remote provider is used

#### Scenario: Custom model identifier

- **WHEN** a user configures `profile:hL9sOEcV4rY37MUWN7BZSDJ2` as the custom model
- **THEN** that identifier is sent unchanged in the multipart model field to the configured URL

### Requirement: Parakeet on-device execution

The Parakeet provider SHALL run through a server-owned MLX worker and SHALL keep the loaded model warm between bounded requests. It SHALL NOT send dictation audio to OpenAI, Hugging Face, or another inference service. Every captured format accepted for Parakeet SHALL be converted in a private, request-scoped directory to signed 16-bit mono PCM WAV at 16 kHz before it reaches the worker. The converted file SHALL be removed after success or failure, and unavailable conversion support SHALL be reported separately from model and runtime readiness.

Worker failures SHALL leave a valid installation available for later dictation. Worker startup SHALL be bounded to one attempt per transcription request. Recovery SHALL NOT replay failed requests or start a worker in the background.

#### Scenario: Audio conversion before the worker

- **WHEN** a recording is submitted to the Parakeet provider
- **THEN** it is converted in a private, request-scoped directory to signed 16-bit mono PCM WAV at 16 kHz before reaching the worker
- **AND** the converted file is removed after success or failure

#### Scenario: Conversion support unavailable

- **WHEN** audio conversion support is unavailable
- **THEN** it is reported separately from model and runtime readiness

#### Scenario: Warm model between requests

- **WHEN** consecutive bounded Parakeet requests are made
- **THEN** the MLX worker keeps the loaded model warm between them

#### Scenario: Worker exits after successful setup

- **WHEN** the worker for a valid Parakeet installation exits
- **THEN** runtime status still reports Parakeet ready when its prerequisites are available
- **AND** any transcription affected by the exit fails without replay
- **AND** the next dictation starts a replacement worker using the existing installation

#### Scenario: Model startup fails for an installed engine

- **WHEN** the worker for an installed engine fails to start or exceeds its model startup timeout
- **THEN** requests waiting for that startup fail
- **AND** runtime status still reports Parakeet ready when its prerequisites are available
- **AND** the next dictation starts a fresh attempt without setup

#### Scenario: Concurrent requests need a worker

- **WHEN** multiple dictations need a worker while one is starting
- **THEN** they share one startup attempt and wait for that worker to be ready
- **AND** they all fail if that startup fails

#### Scenario: Startup retries are bounded

- **WHEN** a dictation needs to start a replacement worker
- **THEN** it makes at most one startup attempt and reports any failure
- **AND** the server does not start another worker until a later request or explicit setup

#### Scenario: Setup starts while a dictation is preparing to start a worker

- **WHEN** setup starts before a dictation request reaches worker startup
- **THEN** the request fails while setup is in progress
- **AND** setup alone starts its worker

### Requirement: Parakeet pinning and safe status disclosure

The engine SHALL be pinned to `parakeet-mlx==0.5.2` (Apache-2.0) and the model to `mlx-community/parakeet-tdt-0.6b-v3` revision `ed2b7e8c15f9aaa0b5772e2efb986255eaef7e15` (CC-BY-4.0). Safe runtime status SHALL expose these identifiers, licenses, and audio format, and SHALL NOT expose cache or local paths, environment values, audio, or transcripts.

#### Scenario: Runtime status queried

- **WHEN** a client reads Parakeet runtime status
- **THEN** it receives the pinned engine and model identifiers, their licenses, and the audio format
- **AND** it receives no cache or local paths, environment values, audio, or transcripts

### Requirement: Parakeet installation and setup progress

The Parakeet runtime package and model weights SHALL be downloaded only on explicit user request or first setup. Settings SHALL disclose download size, status, and the network requirement, and transcription SHALL work offline after installation. While setup is running, Settings SHALL poll the privileged runtime and show its current phase — prerequisite checks, Python environment creation, engine installation, or model download and load. The phase indicator SHALL remain visibly active when an exact aggregate byte percentage is unavailable, and setup diagnostics SHALL be consumed without exposing local paths or unbounded output. The install's own answer SHALL be the status Settings keeps; polling SHALL end with setup or when Settings closes or leaves the server.

#### Scenario: Explicit installation

- **WHEN** the user requests Parakeet setup
- **THEN** Settings discloses the download size, status, and network requirement before downloading the runtime package and model weights

#### Scenario: Setup phase reporting

- **WHEN** setup is running
- **THEN** Settings shows the current phase and keeps the phase indicator visibly active even when an exact aggregate byte percentage is unavailable
- **AND** diagnostics are consumed without exposing local paths or unbounded output

#### Scenario: Offline transcription after installation

- **WHEN** Parakeet is installed and the server has no network access
- **THEN** transcription still works

#### Scenario: A late poll after a successful install

- **WHEN** a status poll sent during setup answers after the install request has answered ready
- **THEN** Settings keeps showing the engine as installed and no setup progress

#### Scenario: A late poll after a failed install

- **WHEN** a status poll sent during setup answers after the install request has answered with an error
- **THEN** Settings keeps showing that error and no setup progress

#### Scenario: Closing Settings during setup

- **WHEN** Settings closes while setup is still running
- **THEN** Settings sends no further runtime-status polls

#### Scenario: Moving to another server during setup

- **WHEN** Settings moves to another server while setup is still running on the first
- **THEN** Settings sends the first server no further runtime-status polls
- **AND** neither those polls nor the install's answer change what Settings shows for the other server
- **AND** returning to the first server while it still reports setup running does not offer a second install

### Requirement: Provider-appropriate settings surface

Parakeet SHALL automatically detect its supported languages and SHALL NOT consume OpenAI-style prompt hints. The UI SHALL hide or explain settings which do not apply to the selected provider. Users SHALL be able to configure provider, model, language hint, silence interval, maximum duration, and whether a trailing newline is appended.

#### Scenario: Parakeet selected

- **WHEN** the Parakeet provider is selected
- **THEN** language is detected automatically, prompt hints are not consumed, and inapplicable settings are hidden or explained

#### Scenario: Configurable capture preferences

- **WHEN** a user opens dictation settings
- **THEN** provider, model, language hint, silence interval, maximum duration, and append-newline are configurable

### Requirement: Transcript normalization and insertion rules

An empty or whitespace-only transcript SHALL NOT be written. The transcript SHALL be treated as terminal input, not a command to be evaluated by the client. Bracketed-paste and recording policies SHALL apply through the normal server input path. Dictation SHALL NOT press Enter unless the append-newline setting is enabled. The transcript SHALL NOT be persisted as a Terminay setting, log field, analytics event, or connection-manager value.

#### Scenario: Empty transcript

- **WHEN** the normalized transcript is empty or whitespace-only
- **THEN** nothing is written to the terminal

#### Scenario: Newline behaviour

- **WHEN** the append-newline setting is disabled
- **THEN** the transcript is inserted without pressing Enter

#### Scenario: Transcript not persisted

- **WHEN** a transcript is written
- **THEN** it does not appear in Terminay settings, log fields, analytics events, or connection-manager values

### Requirement: Settings scope and vault storage

Provider, model, custom endpoint URL, TLS verification preference, and capture preferences SHALL be server settings. Microphone permission SHALL be client-local. Remote-provider API keys SHALL be stored in the server vault: embedded Desktop MAY back the vault with OS secure storage; standalone server deployment SHALL use its configured headless vault policy; clients SHALL be able to set, replace, or remove the key through dedicated secret commands but SHALL NOT read it back; and snapshots and settings responses SHALL expose only configured or not-configured status.

#### Scenario: Managing the provider key

- **WHEN** a client sets, replaces, or removes the remote-provider API key
- **THEN** the operation runs through dedicated secret commands and the key is never returned to the client

#### Scenario: Snapshot exposure

- **WHEN** a client reads a settings snapshot
- **THEN** the provider key appears only as configured or not-configured status

#### Scenario: Separate optional custom credential

- **WHEN** the user sets or removes the optional OpenAI-compatible key
- **THEN** dedicated secret commands affect only its selected-server vault entry, leaving the OpenAI key unchanged
- **AND** no key enters ordinary settings or snapshots

### Requirement: Recorder overlay and accessibility

The recorder overlay SHALL be anchored to the intended terminal surface. Its states SHALL be `requesting permission`, `recording`, `transcribing`, `inserting`, `complete`, `cancelled`, and `error`. The overlay SHALL remain usable by keyboard and screen reader. Status SHALL NOT rely only on colour or waveform animation. Reduced-motion preferences SHALL be honoured. The overlay SHALL NOT obscure terminal input more than necessary on narrow screens. Closing the overlay while active SHALL ask for confirmation or act as Cancel.

#### Scenario: Overlay states

- **WHEN** a dictation request progresses
- **THEN** the overlay reports `requesting permission`, `recording`, `transcribing`, `inserting`, `complete`, `cancelled`, or `error` without relying only on colour or waveform animation

#### Scenario: Reduced motion

- **WHEN** the user prefers reduced motion
- **THEN** the overlay honours that preference

#### Scenario: Closing an active overlay

- **WHEN** the user closes the overlay while a request is active
- **THEN** Terminay asks for confirmation or treats the close as Cancel

### Requirement: Error handling

Permission denial, missing microphone, capture failure, timeout, provider failure, invalid credential, unsupported audio, offline server, revoked access, exited terminal, and cancelled request SHALL be distinct outcomes. Retry SHALL NOT reuse audio after the user has cancelled or left the selected server. Provider errors SHALL be sanitized and SHALL NOT expose credentials or full audio. Dictation failure SHALL NOT alter terminal, workspace, or connection state. Temporary audio files SHALL be removed after success, cancellation, or failure.

#### Scenario: Distinct failure reporting

- **WHEN** any dictation failure occurs
- **THEN** the reported outcome distinguishes permission denial, missing microphone, capture failure, timeout, provider failure, invalid credential, unsupported audio, offline server, revoked access, exited terminal, and cancelled request

#### Scenario: Retry after cancel

- **WHEN** the user cancels or leaves the selected server and then retries
- **THEN** the previous audio is not reused

#### Scenario: Failure leaves state intact

- **WHEN** a dictation request fails
- **THEN** terminal, workspace, and connection state are unchanged
- **AND** temporary audio files are removed

### Requirement: Dictation non-goals

Terminay SHALL NOT provide an always-listening mode, background capture after the user leaves the recorder, a direct provider credential in browser code, silent fallback to a different terminal, server, provider, or model, silent fallback from on-device transcription to cloud transcription, storage of dictation audio as a terminal recording, or a realtime partial transcript.

#### Scenario: No background capture

- **WHEN** the user leaves the recorder
- **THEN** capture stops and no background listening continues

#### Scenario: No audio retained as a recording

- **WHEN** a dictation request completes
- **THEN** its audio is not stored as a terminal recording

### Requirement: Dictation acceptance outcomes

Local and remote clients SHALL dictate into a live authorized terminal using the same server insertion command. Cancelling before upload SHALL send no audio and write no text. Focus or window changes during transcription SHALL NOT change the target. An exited, revoked, or mismatched terminal SHALL reject insertion. The provider key SHALL NOT appear in client snapshots, localStorage, logs, or application-protocol payloads sent back to the client. Duration, size, MIME, timeout, and cancellation limits SHALL be enforced on both the client and server boundaries.

#### Scenario: Local and remote parity

- **WHEN** a local client and a remote client each dictate into a live authorized terminal
- **THEN** both use the same server insertion command

#### Scenario: Mismatched terminal rejects insertion

- **WHEN** the insertion target has exited, had authorization revoked, or does not match the request identity
- **THEN** the server rejects the insertion

#### Scenario: Key absent from every client-visible surface

- **WHEN** client snapshots, localStorage, logs, and application-protocol payloads returned to the client are inspected
- **THEN** the provider key appears in none of them

### Requirement: Server binding for transcript insertion

The PTY input path SHALL resolve the terminal's canonical server binding. Dictation SHALL NOT connect to a project host itself, change server selection, or fall back to another PTY when the target terminal's session is unavailable.

#### Scenario: Transcript reaches the owning server

- **WHEN** a transcript is inserted into the target terminal
- **THEN** it is written through the input path of the server that owns that terminal

#### Scenario: Target session unavailable

- **WHEN** the target terminal's session is unavailable
- **THEN** the write fails and dictation does not fall back to another PTY

### Requirement: Dictation resolves its server from the target terminal

Dictation availability, provider and its required configuration configuration, transcription, and
insertion SHALL all resolve against the server that owns the target terminal, not
against the window's primary connection or any other attached connection. Where
the owning server has no dictation provider or credential configured, dictation
SHALL be unavailable for that terminal even when another attached server has one.

#### Scenario: Dictating into an attached server's terminal

- **WHEN** the user dictates while a terminal of an attached server is active
- **THEN** the audio is transcribed by that terminal's own server and the
  transcript is inserted into that terminal

#### Scenario: Only another server is configured

- **WHEN** the target terminal's server has no dictation provider or credential
  configured while another attached server has one
- **THEN** dictation is unavailable for that terminal and no other server
  transcribes for it

### Requirement: OpenAI-compatible transcription transport

The owning server SHALL POST multipart audio `file`, `model`, and `response_format=json` to the configured full endpoint URL. It SHALL include language and prompt when supplied, accept a JSON string `text`, and omit Authorization when no custom key is configured. A configured custom key SHALL be sent as a Bearer credential only to that endpoint. Redirects SHALL fail without forwarding audio or credentials. Invalid URLs, URL userinfo, query strings or fragments, non-HTTP(S) schemes, malformed output, provider errors, cancellation, timeout and oversized responses SHALL fail safely without terminal insertion or provider fallback.

#### Scenario: Self-hosted transcription

- **WHEN** a user configures `https://pop-os:2345/sherpaonnx/v1/audio/transcriptions` and a model ID
- **THEN** the selected server submits the bounded recording directly to that full URL and inserts the returned normalized text only into the original authorized terminal

#### Scenario: Optional authentication

- **WHEN** no custom API key is configured
- **THEN** the provider receives no Authorization header

#### Scenario: Invalid endpoint or response

- **WHEN** the endpoint is invalid, redirects, fails, or returns malformed or oversized output
- **THEN** the request fails with a sanitized error and nothing is inserted

### Requirement: Custom-provider TLS verification

OpenAI-compatible dictation SHALL verify HTTPS certificates by default. An explicit “Bypass TLS verification” checkbox SHALL permit self-signed certificates only for that custom provider's request. The preference SHALL NOT change OpenAI, other services, global TLS configuration, or a subsequent verified request.

#### Scenario: Verification enabled

- **WHEN** a custom endpoint has a self-signed certificate and bypass is unchecked
- **THEN** the request fails certificate verification

#### Scenario: Explicit bypass

- **WHEN** bypass is checked for a custom HTTPS endpoint
- **THEN** that request accepts its self-signed certificate
- **AND** other requests retain their configured certificate verification

### Requirement: Stable disclosed configuration and credential target

A custom dictation submission SHALL carry the provider, endpoint, model and TLS policy disclosed at capture start. The server SHALL compare these with its current configuration and reject a mismatch before sending audio. Execution SHALL use only matched server settings. Key commands SHALL target an explicitly validated provider independently of current selection; omitted selectors SHALL target OpenAI.

#### Scenario: Configuration changes during capture

- **WHEN** provider, endpoint, model or TLS policy changes before a custom recording is submitted
- **THEN** the server rejects it without sending audio to any provider

#### Scenario: Configuration changes during inference

- **WHEN** server settings change after a matched request begins
- **THEN** the in-flight request retains its matched server-owned configuration

#### Scenario: Provider switches during key save

- **WHEN** an OpenAI-compatible key command is pending and the selected provider changes
- **THEN** only the explicitly targeted custom vault entry can be changed

#### Scenario: Bounded and cancellable transport

- **WHEN** a custom request is cancelled during upload or response, stalls until timeout, or exceeds the output byte limit
- **THEN** transport work terminates and no transcript is inserted

#### Scenario: Configured vault entry cannot be resolved

- **WHEN** the custom key entry exists but vault resolution fails
- **THEN** the request fails without unauthenticated fallback

#### Scenario: Custom model matches Parakeet

- **WHEN** the custom model ID equals the pinned local Parakeet model
- **THEN** execution still uses the custom endpoint

### Requirement: Parakeet hash-locked engine installation

Setup SHALL install the Parakeet engine and its entire transitive dependency closure only from a hash-locked requirements file shipped with Terminay Server, in which every package is pinned to an exact version with SHA-256 artifact hashes. Setup SHALL enforce hash checking, install prebuilt wheels only, and ignore ambient package-manager configuration.

#### Scenario: Engine installation is hash-locked

- **WHEN** Parakeet setup installs the engine
- **THEN** it installs from the shipped requirements file with hash checking required, wheels only, and ambient configuration ignored
- **AND** every package in that file, including every transitive dependency, is pinned to an exact version with SHA-256 hashes

#### Scenario: A dependency does not match the lock

- **WHEN** a package served during setup is missing from the lock, has no matching wheel, or its artifact hash does not match
- **THEN** setup fails with an error and the engine is not reported as installed, including after the server restarts

### Requirement: Parakeet installation is bound to the shipped lock

The runtime SHALL report the Parakeet engine as installed only when its environment was completely installed from the lock the server currently ships.

#### Scenario: Environment installed from a different lock

- **WHEN** the private Python environment was installed from a lock other than the one the server ships
- **THEN** runtime status reports the engine as not installed and transcription does not start the worker

#### Scenario: Setup after a lock change

- **WHEN** the user runs setup after runtime status reported the engine as not installed because of a different lock
- **THEN** setup replaces the environment from the shipped lock and reports the engine as ready

### Requirement: Transcript is inserted as one line

The server SHALL insert a transcript as a single line. Each line break or tab, with the spaces and breaks around it, SHALL become one space, and leading and trailing whitespace SHALL be removed. Line breaks are carriage return, line feed, vertical tab, form feed, next line, and the Unicode line and paragraph separators. A provider code fence or label SHALL be removed even after a leading line break. The returned transcript SHALL be the same line, without an appended newline.

#### Scenario: Provider returns line breaks

- **WHEN** the provider returns `echo one`, a line break, `rm -rf build`, a line break and a tab, and `and then`, and append-newline is disabled
- **THEN** the terminal receives exactly `echo one rm -rf build and then`, with no carriage return, line feed, or tab
- **AND** the returned transcript is `echo one rm -rf build and then`

#### Scenario: Line breaks with append-newline enabled

- **WHEN** the provider returns a line break, `first`, a carriage return, `second`, and a line break, and append-newline is enabled
- **THEN** the terminal receives `first second` followed by one newline
- **AND** the returned transcript is `first second`

#### Scenario: Leading and trailing breaks with append-newline disabled

- **WHEN** the provider returns a tab and a line break, `hello`, and a carriage return and line feed, and append-newline is disabled
- **THEN** the terminal receives exactly `hello`

#### Scenario: Tabs and spaces around a break

- **WHEN** the provider returns `foo`, a tab, `bar`, two spaces, a line break, two spaces, and `baz`
- **THEN** the terminal receives `foo bar baz`

#### Scenario: Only line breaks and tabs

- **WHEN** the provider returns only carriage returns, line feeds, tabs, and spaces
- **THEN** the request fails as an empty transcript and nothing is written, whether or not append-newline is enabled

#### Scenario: Fenced reply starting with a line break

- **WHEN** the provider returns a line break, a `text` code fence, `echo one`, a line break, `echo two`, and a closing fence
- **THEN** the terminal receives exactly `echo one echo two`

#### Scenario: Plain spaces are kept

- **WHEN** the provider returns words separated by two spaces and no line break or tab
- **THEN** the terminal receives the words with both spaces kept

### Requirement: The Microphone setting says why it is off and offers access
The Microphone setting SHALL be off until this client has microphone access, and SHALL then say why and how to fix it as a reason, never as an error. **Allow access** SHALL sit with that reason as the only action, except where the page cannot reach microphones and pressing it could do nothing. With access, the setting SHALL list the microphones and offer **Refresh** with its help instead.

#### Scenario: Access not granted yet
- **WHEN** a user opens Settings › AI on this device before microphone access is granted
- **THEN** Microphone is dimmed and its reason says access has not been granted yet and to allow access to choose a microphone
- **AND** the reason is neither red nor dimmed, the choice has no error border, **Allow access** sits with the reason, and Refresh is not shown

#### Scenario: Unnamed microphones before access
- **WHEN** the browser lists microphones without names because access has not been granted
- **THEN** Microphone stays off with the same reason

#### Scenario: Access blocked
- **WHEN** the user presses **Allow access** and the platform or the host refuses
- **THEN** the reason says access is blocked and what to check, and **Allow access** stays beside it

#### Scenario: No microphone connected
- **WHEN** the user presses **Allow access** and no microphone exists
- **THEN** the reason says no microphone was found and to connect one, does not say access is blocked, and **Allow access** stays beside it

#### Scenario: Microphone in use
- **WHEN** the user presses **Allow access** and the platform cannot read the microphone
- **THEN** the reason says to close other apps that use it, and **Allow access** stays beside it

#### Scenario: Access allowed
- **WHEN** access is granted, by pressing **Allow access** or before Settings opened
- **THEN** Microphone can be used and lists the microphones by name, **Allow access** is not shown, and **Refresh** sits with the help

#### Scenario: Microphones cannot be reached
- **WHEN** Settings is open in a page whose browser offers no microphones to it
- **THEN** the reason says so and how to reach them, and **Allow access** is not offered

#### Scenario: Refreshing keeps access
- **WHEN** access is allowed and the user presses **Refresh**
- **THEN** Microphone stays usable while it looks again
- **AND** if no microphone is left, it stays usable and its help says none was found

#### Scenario: The chosen microphone is gone
- **WHEN** access is allowed and the saved microphone is no longer listed
- **THEN** Microphone stays usable, says as an error that the selected microphone is no longer available, and offers **Refresh** beside it

#### Scenario: Access taken away
- **WHEN** access was allowed, the user takes it away in the browser and presses **Refresh**
- **THEN** Microphone is off again with its reason, and **Allow access** sits with it

#### Scenario: A saved microphone without access
- **WHEN** a microphone is saved and this client has no access
- **THEN** the dimmed box says Saved microphone, not System default
