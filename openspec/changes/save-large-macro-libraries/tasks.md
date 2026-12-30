## 1. Protocol
- [x] 1.0 Reproduce against unchanged production code. Verify that the fifth save advances storage, returns a resource error and leaves the observing client behind.

- [x] 1.1 Extend the JSON result codec and sender to support opted-in command result bodies. Verify exact result and revision, malformed declarations, inline results, frame limits and an unopted peer.
- [x] 1.2 Send a state-lane resync marker when a live or replayed subscription event cannot fit. Verify the watermark and delivery of the next event.

## 2. Macros

- [x] 2.1 Support canonical replace and upsert command bodies while preserving authorization, inline writes and revision checks. Verify a large categorized replacement and rejection of malformed or ambiguous input and an idempotent retry.
- [x] 2.2 Refetch the authorized macro snapshot on subscription resync. Verify a reader receives the same post-save state as the writer, an older refresh cannot overwrite a newer event, a resync during refresh is retained, and failed or disposed refreshes do not publish.

## 3. Verification

- [x] 3.1 Run the unchanged regression, then the focused protocol and macro suites with bounded Node tests and coverage tags. Validate the OpenSpec repository and check coverage tags.
