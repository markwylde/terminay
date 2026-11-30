## Context

`BOT_MESSAGE_UPLOAD_LIMITS` fixes 2 MiB for images and 5 MiB for other files.
The composer, client-core, upload service, message store and the container
writer all apply it through `botAttachmentLimit`. Bot `chat_post` reads share
the same helper. A frame body is at most 8 MiB minus 64 KiB and a few bytes.
Claude Code takes images as base64 content blocks, where the model API refuses
an image over 5 MB encoded; Codex takes a container path.

## Goals / Non-Goals

**Goals:** ask instead of refuse; make both answers work end to end, including
the model receiving the image.

**Non-Goals:** raising limits for other files or for `chat_post`; resizing on
the server; a remembered default answer.

## Decisions

1. **Three image numbers.** `imageBytes` (2 MiB) is the point where the
   composer asks, the resize target and the `chat_post` limit.
   `imageOriginalBytes` (7 MiB) is what the server accepts and stores from a
   user; it leaves room in a frame body. `nativeImageBytes` (3.5 MiB, under
   5 MB as base64) is the most sent as a Claude content block.
   `botAttachmentLimit` returns the 7 MiB user ceiling for images and
   `botPostLimit` the bot's 2 MiB.
   *Alternative:* cap originals at 5 MiB like other files; rejected because
   "upload original" would still fail for common screenshots. Chunked uploads
   were rejected as far beyond the issue.
2. **The server does not enforce consent.** The prompt is a client courtesy;
   the server's boundary is the 7 MiB bound and the 64 MiB per-bot storage
   bound, which are unchanged in kind. Bytes stay untrusted: type from content
   alone, resized output included.
3. **Resize in the renderer.** `createImageBitmap` and a canvas: no new
   dependency, no privileged code, and the original never leaves the device.
   Orientation is applied. The longest side is at most 8000 px and the area
   at most 16 million pixels, which keeps mobile canvases valid. JPEG stays
   JPEG; anything else encodes to WebP, which keeps transparency, or to PNG
   where the engine cannot encode WebP. Quality drops first, then dimensions,
   until the result fits. A file that cannot be decoded reports an error on
   its card and can still be sent as is. Files over 50 MiB are refused before
   decoding; decoding otherwise carries the same exposure as the thumbnail the
   composer already renders. Attempts are finite: quality steps, then at most
   eight size steps.
4. **The question lives on the pending file.** Each large image is an ordinary
   pending entry carrying an unanswered choice, so it reserves a slot, can be
   removed, and is answered on its own. A modal batch prompt was rejected: one
   unresizable or over-7-MiB image would block the others, and it needs rules
   for late arrivals and thread switches. A resize result is matched to its
   entry's key and dropped if that entry is gone. A GIF, an animated
   WebP and an APNG, told from at most 64 KiB of content, say only the first
   frame is kept.
5. **Large originals fall back to a file.** Every attachment is already copied
   into the container and listed in the briefing with its path, so a large
   original is still readable; the model just does not see it unless the agent
   opens it. The card says so. The 3.5 MiB figure keeps the base64 under the
   5 MB per-image limit Anthropic documents for its stricter platforms.

6. **Attachment reads are serial per connection.** A connection's outbound
   queue holds 16 MiB and overflowing it closes the connection. The transcript
   reads attachment bytes one at a time, so a message of four originals cannot
   queue 28 MiB. Resizes are serial too, and an image over 150 million pixels,
   read from its header, is not decoded.

## Risks / Trade-offs

- Four 7 MiB images use 28 MiB of the 64 MiB attachment storage; the existing
  refusal covers exhaustion.
- A resized photo is recompressed; the user chose it and sees the new size.
