## Context

`AiService` (`packages/server-core/src/aiService/index.ts`) composes two
services: `AiMetadataService` for tab titles and notes, and
`DictationService`. Its options extend `AiMetadataServiceOptions`, and the
constructor passes the whole options object to `AiMetadataService`. The
standalone server (`apps/terminay-server/src/cli.ts`) sets
`credentialResolver: createDictationCredentials(vault)` for dictation, so
metadata generation inherits it. `AiMetadataService` hands each provider call
(generation and model discovery) a `withCredential` callback bound to that
resolver, and the CLI adapter invokes it before spawning. The dictation
resolver throws `invalid_request` for any provider but `openai` and
`openai-compatible`, so Codex and Claude Code never run.

The same call site passes `replay: new TerminalReplayRegistry()`, which
nothing registers or appends to, so metadata context is always empty.

Desktop's embedded authority (`electron/serverTerminalAuthority.ts`) builds a
separate metadata-only `AiService` with no credential resolver and a replay
source that reads the session's retained output tail and normalizes it
through `TerminalReplayBuffer`. That is why Desktop works.

## Goals / Non-Goals

**Goals:**

- A standalone server with an enabled CLI provider generates titles and notes.
- Its generation context is the target terminal's server-owned recent output.
- Metadata and dictation credentials cannot leak into each other again through
  a shared option name.

**Non-Goals:**

- Vault-held credentials for Codex or Claude Code. Those CLIs authenticate
  with their own login or keychain state on the server machine, as the
  standalone wiring's comment already states.
- Changing the protocol, client UI, prompts, or bounds.
- Other standalone/Desktop differences outside this fault: a default Claude
  Code model catalog (Desktop ships one; standalone relies on
  `TERMINAY_CLAUDE_CODE_MODELS_JSON`), metadata settings, and which
  environment variables reach the provider CLI. Each is a separate issue.

## Decisions

### 1. Separate credential resolver options on `AiService`

`AiServiceOptions` stops inheriting `credentialResolver` and declares
`metadataCredentialResolver` and `dictationCredentialResolver`. The
constructor builds `AiMetadataServiceOptions` field by field, as it already
does for `DictationService`, instead of spreading its own options, so no
dictation field can reach metadata again. `AiMetadataServiceOptions` and
`DictationServiceOptions` keep their own `credentialResolver`. Leaving
`metadataCredentialResolver` unset means the CLI adapter runs with the
provider's own sign-in, the path Desktop already takes.

*Alternative:* keep one `credentialResolver` and make the dictation resolver
pass unknown providers through. Rejected: it keeps two features coupled through
one name, so the next resolver change re-breaks one of them.

*Boundary:* the server-side secrets boundary. Dictation API keys stay in the
dictation path; no vault secret is placed in a CLI provider's environment.

### 2. A replay source over the terminal service's retained output

`replay.ts` gains `terminalServiceReplaySource(terminal)`, where `terminal`
is the service or a getter for it. For a target it reads the session
snapshot, then calls `readRetainedOutput` with the target's full
`TerminalIdentity` from the newest bytes. The read is capped to the retained
span (`outputPosition - fromPosition`, at most a fixed source window), so it
never exceeds the service's `maxReplayBytes`. Even an empty span is read, so
the identity check runs on every request; output whose retained bytes were
all evicted gives empty context marked truncated. The private normalizing
buffer is sized at three bytes per raw byte, since decoding can grow an
invalid byte into U+FFFD. When the window starts after the first byte of the
stream, the bytes before the first safe start are dropped (after the first
line feed or carriage return, or at the first ESC, whichever comes first;
with none, only leading UTF-8 continuation bytes), so a cut escape sequence
or character never reaches the prompt, and the snapshot is marked truncated.
A full-screen program that prints no line feed still yields context. The rest is normalized by
`TerminalReplayBuffer.snapshot(limits)`, which strips control sequences and
enforces the byte and character limits before any adapter runs. An unknown or
released session yields empty context, as the registry did.

*Alternative:* register and append to a `TerminalReplayRegistry` from terminal
output events. Rejected: it duplicates a buffer the terminal service already
keeps and adds lifecycle to keep in step with session release.

*Boundary:* the terminal-session boundary. The source reads exactly the target
that `createWorkspaceAiTargetAuthority` has already resolved, and passes its
server, project and session ids so the terminal service checks the identity
again; it never selects by title, focus, or path.

### 3. Standalone wiring

`cli.ts` passes `replay: terminalServiceReplaySource(() => composition.terminal)`
(a getter, since the composition is assigned after the AI service is built), sets
`dictationCredentialResolver` to the dictation credentials, and sets no
metadata resolver. Desktop's dictation-only `AiService` switches to the new
option name; its metadata `AiService` is unchanged.

### 4. The Codex prompt travels on stdin only

With real terminal output now in the prompt, the Codex command's last
argument becomes `-` and the prompt (with its one-line instruction) is
written to stdin. Before, the prompt was an argument that every local user
can read through `ps` or `/proc/<pid>/cmdline`, and, because stdin was also
piped, Codex received it twice. `ProviderCliCommand` gains `generateInput` so
a command can shape its stdin. Claude Code already reads its prompt from
stdin. Desktop's own Codex invocation (`electron/aiTabMetadata/service.ts`)
is outside this change.

*Boundary:* the server machine's process boundary; terminal output never
leaves the server process except through the provider's stdin.

## Risks / Trade-offs

- [Renamed option breaks a caller] → The three `new AiService` call sites
  (one in `cli.ts`, two in `electron/serverTerminalAuthority.ts`) are in this
  repository; TypeScript flags any stale `credentialResolver`.
- [Raw tail starts mid escape sequence or mid character] → The bytes before
  the first safe start of a window that does not begin the stream are dropped
  before normalization.

## Open Questions

None.
