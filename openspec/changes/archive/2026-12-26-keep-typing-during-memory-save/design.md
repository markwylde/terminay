## Context

`MemoryEditor` holds the field's text and the saved copy, and shows a memory as
unsaved when they differ. The change stays in untrusted renderer code and crosses
no security or protocol boundary.

## Goals / Non-Goals

**Goals:** a save of an existing memory or the index never discards later typing.

**Non-Goals:** disabling the field during a save, or changing how a new memory is
created.

## Decisions

- On success, always set the saved copy to what was written. Replace the field's
  text only when it still equals the text that was sent, using a functional state
  update so the comparison sees the latest text. For an existing memory the sent
  text is what was written, so the field is never changed.
- Rejected: making the field read-only while saving, which stops the user working
  on a slow link.

## Risks / Trade-offs

Two narrower cases are outside this change: two saves of one memory answering out
of order, and a live re-read arriving before the save's answer after the user has
typed back to the previously saved text.
