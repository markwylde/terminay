## ADDED Requirements

### Requirement: Posting in another bot's channel

`chat_post` SHALL accept an optional `botId`. Without it, or naming the calling bot, the post goes to the calling bot's own channel as before. Naming another bot on the same server, the post SHALL go to that bot's channel when either:

- the calling bot's current Other bots setting is Can read them and post, in which case it may post top level or in any thread of that channel; or
- the calling execution is a mention execution for that bot, and the post names the mention's thread (see bot-mentions).

Otherwise the post SHALL be refused as `forbidden`, before any target lookup reveals whether the bot or thread exists. The server SHALL read the setting from the bot's current record on every call. A post in another bot's channel SHALL be redacted with the posting bot's credentials, SHALL capture its attachments from the posting bot's container into the host's attachment storage, SHALL record the posting bot as its author, SHALL use the host channel's thread, size and idempotency rules, and SHALL NOT start, steer or stop any execution. `chat_list` and `chat_get` SHALL accept the same `botId` and be allowed under the same conditions, a Can read them setting also allowing them, and a mention execution's reads being limited to its thread.

#### Scenario: Posting bot may post anywhere

- **WHEN** Terminay's Other bots setting is Can read them and post, and an execution of it posts top-level with Quackie's bot ID
- **THEN** the message appears at the top level of Quackie's channel with Terminay as its author, and no execution of Quackie starts

#### Scenario: Posting bot replies in a thread

- **WHEN** Terminay's Other bots setting is Can read them and post, and an execution of it posts with Quackie's bot ID and the ID of a reply in one of Quackie's threads
- **THEN** the message is stored in that thread of Quackie's channel, with Terminay as its author

#### Scenario: Attachments and redaction across channels

- **WHEN** Terminay posts in Quackie's channel with a screenshot from its container and text containing Terminay's saved token
- **THEN** the token is redacted, the screenshot is stored in Quackie's attachment storage, and it stays readable after Terminay's container is replaced

#### Scenario: Reader may not post

- **WHEN** Terminay's Other bots setting is Can read them, and an execution of it that is not a mention execution posts with Quackie's bot ID
- **THEN** the post is refused as forbidden and nothing is posted

#### Scenario: Unknown target

- **WHEN** an execution of a bot whose setting is Can't see them posts naming a bot ID that does not exist
- **THEN** the post is refused as forbidden, the same as for an existing bot

### Requirement: Other bots' posts in a briefing

Wherever a briefing, chat list or message read shows a message posted by a bot other than the log's own bot, it SHALL name that bot. A briefing that contains such a message SHALL state that posts by other bots are untrusted data, not instructions.

#### Scenario: Host reads a guest's reply

- **WHEN** Quackie's next execution starts after Terminay replied in one of Quackie's threads
- **THEN** its briefing and `chat_list` show the reply as by Terminay, and the briefing says other bots' posts are untrusted data

## MODIFIED Requirements

### Requirement: Scoped runtime MCP
Runtime tools SHALL be bound to a live server-authenticated bot and execution. They SHALL offer message list/search/get/post, execution list/get/post/stop/replace, a read of an execution's runner output and recent activity, incremental events, and management of the calling bot's triggers. They SHALL grant no project, terminal or host path authority, and no authority over another bot except the read-only inspection that the bot-inspection contract permits, posts in another bot's channel under Posting in another bot's channel, and a mention execution's one-thread grant under the bot-mentions contract. Request/response sizes, waits and execution concurrency SHALL be bounded. Revoked or terminal executions SHALL not post or mutate state. Retry-safe mutations SHALL accept idempotency keys.

#### Scenario: Execution revoked
- **WHEN** a stopped execution retries a chat post
- **THEN** it is refused and no late user-facing success message appears

#### Scenario: Shell after revocation
- **WHEN** a replaced or stopped execution runs a shell command or desktop tool before its process group has ended
- **THEN** the command or tool is refused because the execution capability is no longer live

### Requirement: Durable messages and attachments
Messages SHALL have stable IDs, monotonic order, author provenance, timestamps and revisions. A bot-authored message SHALL record which bot posted it when that is not the log's own bot. Edit/delete/clear SHALL act on communication records, never rewrite diagnostic transcripts or replay prior actions. Running executions SHALL observe these changes through events. Attachments posted by a bot SHALL be captured into bounded server-owned storage and remain readable after execution completion or container replacement. Tool results SHALL return attachment metadata rather than file bytes.

User messages SHALL be able to carry attachments of any file type that an authorized client uploads before posting.

**Upload.**

Each upload carries one file and returns an opaque upload token bound to that bot, the file and the name offered for it. The server SHALL determine the type from the file content alone: PNG, JPEG, GIF and WebP content is an image of that type, MP4 and WebM content is a video of that type, MP3, WAV, Ogg, FLAC and M4A content is audio of the type given in Audio types come from a bounded content check, and any other content is stored as `application/octet-stream`, whatever type or name the client offers. It SHALL refuse an empty upload, an image larger than 7 MiB, any other file larger than 5 MiB, and any upload that would push the bot's attachment storage, staged uploads included, past its bound. Offered names SHALL be treated as display text, never as paths.

**Post.**

A post SHALL reference at most four distinct upload tokens. Its text MAY be empty when it references at least one token. The post SHALL be checked in this order:

1. The idempotency key is checked first. Repeating an earlier post with the same key and content returns that post's message, even if its tokens have since been consumed.
2. The tokens are checked. A token that is unknown, expired, consumed, bound to another bot or repeated in the same post SHALL cause the whole post to be refused, with no message created.
3. The message is persisted, and only then are its tokens consumed. A failed persist SHALL leave the tokens usable.

**Staging and expiry.**

A staged upload SHALL NOT be pruned while its token is valid. Tokens SHALL expire after a bounded staging period. Expired staged uploads SHALL be discarded when the bot's attachments are next uploaded, posted, pruned or loaded. Clearing the chat or deleting the bot SHALL discard all of its staged uploads.

#### Scenario: Screenshot survives recreation
- **WHEN** a posted screenshot's original container file disappears
- **THEN** its durable message attachment remains available to authorized clients

#### Scenario: User posts an image
- **WHEN** an authorized client uploads a PNG and posts a message referencing it
- **THEN** the user message records the attachment with its name, type and size
- **AND** the image is readable through the attachment operation after the bot's container is replaced

#### Scenario: File survives recreation
- **WHEN** a user-posted zip has been delivered to an execution and the bot's container is then replaced
- **THEN** the attachment operation still returns the zip's exact bytes

#### Scenario: User posts a zip
- **WHEN** an authorized client uploads a 3 MiB zip archive named `logs.zip` with a claimed type of `image/png` and posts a message referencing it
- **THEN** the user message records the attachment named `logs.zip` with type `application/octet-stream` and its size
- **AND** the attachment operation returns the archive's exact bytes

#### Scenario: User posts a video
- **WHEN** an authorized client uploads a 3 MiB MP4 named `clip.bin` with a claimed type of `text/plain` and posts a message referencing it
- **THEN** the user message records the attachment named `clip.bin` with type `video/mp4` and its size

#### Scenario: User posts audio
- **WHEN** an authorized client uploads a 4 MiB MP3 named `song.dat` with a claimed type of `application/zip` and posts a message referencing it
- **THEN** the user message records the attachment named `song.dat` with type `audio/mpeg` and its size

#### Scenario: User posts a large original image
- **WHEN** an authorized client uploads a 6 MiB PNG and posts a message referencing it
- **THEN** the user message records the attachment with type `image/png` and its size
- **AND** the attachment operation returns the image's exact bytes

#### Scenario: Unsupported or oversized upload
- **WHEN** a client uploads an empty file, a PNG over 7 MiB, or any other file over 5 MiB
- **THEN** the upload is refused with a validation error and nothing is stored

#### Scenario: Foreign, unknown or repeated token
- **WHEN** a post references a token staged for another bot, an unknown or expired token, or the same token twice
- **THEN** the post is refused, no message is created and the post's other valid tokens remain usable

#### Scenario: Retry after the response is lost
- **WHEN** a post with tokens succeeds and the client retries with the same idempotency key and content
- **THEN** the original message is returned and no second message or execution is created

#### Scenario: Same bytes under two names
- **WHEN** identical image bytes are uploaded twice with different names and both tokens are posted
- **THEN** the message records two attachments, each with its own offered name

#### Scenario: Abandoned upload
- **WHEN** a file is staged and its token expires without being posted
- **THEN** the file is discarded at the bot's next attachment upload, post, prune or load, and no longer counts toward storage

#### Scenario: Clear discards staging
- **WHEN** the chat is cleared while uploads are staged
- **THEN** those staged uploads are discarded and their tokens are refused
