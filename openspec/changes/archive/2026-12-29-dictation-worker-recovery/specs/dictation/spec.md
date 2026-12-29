## MODIFIED Requirements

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
