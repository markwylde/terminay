## Context

A bot writes its banner through the runtime MCP tools `banner_set`, `banner_data` and `banner_clear` (`packages/server-core/src/botService/runtime.ts`). The runtime hands the request to `BotBannerStore` (`banner.ts`), which validates it, hashes it for the idempotency key, writes `banner.json` and records `banner.changed` so clients fetch the banner. Nothing on that path redacts. Chat posts, action entries, outcomes and inbox writes all pass through `BotService.redactMessage` or `openRedactor`, which strip the secrets bound to the bot's executions (`runtime.sanitizeSecrets`) and then apply the bot's credential lease, and refuse with `unavailable` when a token sign-in cannot be read.

Boundaries crossed:

- **Bot to client.** Banner text is bot-authored, untrusted data that the server fans out to every client with bot authority (ADR-0180).
- **Server persistence.** `banner.json` is server-owned storage; nothing injected into the bot may land there (terminay-bots, Session storage bounds and redaction).
- **Credential broker.** Token values come from the bot's credential lease (ADR-0091, as amended by ADR-0095) and from execution-bound relay secrets (ADR-0100). The lease is held only for the duration of the write, inside the calling execution's life.

## Goals / Non-Goals

**Goals:**
- Every string a banner write persists or answers with — content, summary, data strings and keys, action ids, labels and messages, idempotency key — is redacted.
- Retries keep working: the same arguments still match their stored key, and a reused key with other arguments is still refused.
- A write that cannot be redacted, or whose execution stopped while redaction was prepared, changes nothing.

**Non-Goals:**
- Rewriting banners stored before this change, or redacting on read. The next `banner_set` replaces the page, summary, data and actions; idempotency keys stored earlier age out of the 64 kept keys, as for messages.
- Catching what redaction cannot (rotated tokens, transformed credentials), as terminay-bots already states. The redactor uses the bot's current sign-in, as chat posts do.
- Redacting banner action values a user sends from the page; those are posted as the user and are redacted with the message as today.

## Decisions

1. **Redact in the runtime, before the store sees the request.** Inside the banner write's serialized section the runtime checks that the execution is live, so a stopped one takes no lease, then opens one redactor (`service.openRedactor(botId)`), re-checks that the execution is still live (`this.current(id)`) after that await, and releases the redactor in `finally`. It redacts the request before `replaySet`, `set`, `data` or `clear`, and the page content right after it is decoded. The store stays a synchronous persistence layer with no credential dependency.
   *Alternative:* pass a `redact` callback into `BotBannerStore`. Rejected: it spreads lease handling into the store and every caller of it.

2. **Limits apply to redacted values.** The store validates the redacted request, so a stored banner always meets the limits and an action id that held a token fails the id pattern without echoing it. The idempotency key is type-checked before redaction and length-checked after it. The page and the data are also checked before redaction: the page file's raw size against the 256 KiB cap before it is decoded, so a file of up to 5 MiB is never expanded in memory and an oversized file is refused whatever it holds; and the data with `bannerData` (JSON of at most 32 KiB), so what is walked is plain, bounded and acyclic.

3. **Walk data iteratively.** A new helper redacts string values and the keys of plain objects, and the items of arrays, with an explicit stack rather than recursion, so deeply nested data cannot overflow the call stack. Every other object is walked as a plain one, whatever its prototype, so nothing is passed through unredacted; numbers, booleans and null pass through. Non-string action fields and malformed actions pass through unchanged so the store's validation refuses them with its usual message. The existing `redactBotJson` (`credentials.ts`) is not reused because it recurses.

4. **Redact the idempotency key**, as chat posts do. Redaction is deterministic for a given lease, so a retry hashes and looks up the same key and arguments. The page `source` path is only hashed, never stored or returned, and must stay raw to read the file; it is not redacted.

5. **One lease per write, with a write error.** `openRedactor` acquires a single lease for all strings in the write. Its refusal message speaks of reading; the runtime replaces it for banner writes with `Unable to safely store the banner with the current sign-in`, keeping the `unavailable` code.

## Risks / Trade-offs

- [A token shorter than `[redacted]` grows a value past its limit] → limits apply after redaction, so the write is refused with the usual limit error rather than stored over the limit.
- [Two data keys that differ only by a token collapse into one key] → acceptable; the alternative is storing the token.
- [The lease is held across the container read of the page, up to its 30 s deadline] → the read happens inside the calling execution, which already holds the same token; the execution is re-checked after the read, as today.
- [Banners stored before the fix keep any token they hold until the bot writes again] → noted in the proposal; no migration rewrites stored banners.

## Open Questions

None. Archive order: `bot-banner` archives before this change, so `openspec/specs/bot-banner/spec.md` exists when these ADDED requirements fold in.
