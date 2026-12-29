## Context

The editor already focuses a field when draft validation fails. Blank names reach server validation, whose refusal appears in a banner at the top of the scrollable editor. Create automation stays visible in the footer throughout.

## Goals and scope

Give a user who submits a blank name the inline recovery shown in the desktop and mobile mockups. Create and edit use the same submit path. This change addresses the automation editor's Name field.

## Decisions

- Check `name.trim()` at the start of the renderer's draft conversion because Name is the first field. A local field refusal gives immediate feedback before a network call. A server response mapped back to the field would add a round trip. Valid names still travel in the draft as typed. The server owns normalization, validation and persistence for every write.
- Give the shared Name field the refusal text. Its responsive layout, invalid state and accessible description match both mockups and keep Create available. The existing field edit flow clears the refusal, and submitting a blank name again restores it.
- Scroll the Name field group into view after React commits the refusal so the label, input and message travel together. Focus the input with scroll prevention so focus cannot move the message off screen. Each failed submission requests focus again, even when it produces the same error.

## Risks and trade-offs

- Centering only the input can leave its message below a short viewport. The regression checks the input and message together from the bottom of the form.
- Adding name validation ahead of schedule validation means fixtures isolating a different invalid field need a valid name.

## Migration Plan

Deploy with the renderer bundle. The change requires no data migration.

## Open Questions

None.
