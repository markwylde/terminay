## Context

`messageItem` and `BotTranscript` turn a message's image attachments into Markdown images, `![name](bot-attachment:<id>)`, one paragraph each. `renderBotMarkdown` draws them, and Markdown images that name a container path, as `img.bots-inline-image`, whose `max-height: 40cqh` follows the transcript's height. `BotOutgoing` draws a message being sent with its own rule, `max-height: 120px`.

An attachment opens in a preview tab when activated. A container picture has no attachment id and opens nothing.

## Goals / Non-Goals

**Goals:**
- Attachment pictures whose size depends only on the picture.
- One line that wraps, in Chat, in a thread panel and while sending.

**Non-Goals:**
- Changing the preview tab, the composer's pending thumbnails, video, audio or file chips.
- Changing the size of container pictures in a bot's Markdown. They cannot be opened, so a 100px version would be the only view of them.

## Decisions

### The size is worked out from the picture and set on the image

`thumbnailSize(width, height)` scales the natural size so the longer side is 100px, to whole pixels. The transcript reads an attachment's natural size from its blob before it draws the picture, and the image carries `width` and `height` attributes. `object-fit: contain` absorbs the rounding. A container picture is not measured. So it takes its final size in the first frame it is drawn, and no style that depends on the pane applies to it. The browser applies a photo's EXIF rotation to the natural size, so a rotated phone photo keeps its shown shape.

Alternatives considered:
- **`max-width: 100px; max-height: 100px`.** Width caps are banned in this repository, and a picture smaller than 100px would keep its own size, so thumbnails would differ.
- **A 100 by 100 box with `object-fit: contain`.** No script, but a portrait picture leaves empty space at its sides, so gaps between thumbnails are uneven and rounded corners fall on nothing.

### A picture smaller than 100px is scaled up to it

The issue asks for a static size with the bigger side at 100px. A tiny icon looks soft at that size, which is accepted. One rule for every picture keeps a line of thumbnails even, and a 16px icon is easier to see and to press.

### The shorter side is at least the press target

A 3000 by 100 strip would be 3px tall, too thin to see or press. A thumbnail is a button, so its box is at least `--tds-hit` on each side (32px for a mouse, 44px for touch, UI rule 37), and `object-fit: contain` draws the picture inside at its own shape, so it is still never stretched.

### A message's images are one paragraph

Images are joined by a space rather than a blank line, and each is an inline block without the `bots-inline-image__box` wrapper, aligned to the top, so the browser's own line wrapping lays them out. File names are escaped, since in one paragraph a character in one name could otherwise pair with one in the next. Text a bot wrote stays in its own paragraph above them.

### A message being sent measures the picture as it loads

`BotOutgoing` already holds the picture's blob URL. It keeps the picture unpainted, in a 100px square, until its `load` event gives the shape, so it is never seen at another size. A picture that fails to load shows its name.

### A 100px square stands in while a picture loads

The server records no dimensions, so a stored picture's shape is unknown until it is read. A square of the longer side keeps the line and most of the height in place, where a line of text would collapse.

### Sessions

A session's transcript loads no images, so nothing changes there.

No security boundary is crossed: pictures still render only from blob URLs made from authorised reads, and the image type is still checked before its bytes reach an `img`.

## Risks / Trade-offs

- [A thumbnail hides detail that was legible inline] → It opens full size on one press.
- [A picture whose bytes do not decode has no size] → It shows "Image unavailable", as it does now.
