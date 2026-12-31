## Context

The portable item validator runs in the Desktop renderer before an imported file becomes a source column. The macro repository bounds titles, descriptions, and step text by decoded UTF-8 bytes. The reader caps titles at 200 UTF-16 code units, caps descriptions at 16,384 code units, and applies a serialized size limit to each step. JSON escaping can make a short stored string exceed that limit.

## Goals / Non-Goals

**Goals:** Align the macro title, description, and step string size checks with the server's 16,384-byte default and preserve the exported values.

**Non-Goals:** Bundle format, write or naming behavior, and other item kinds.

## Decisions

- Measure the decoded macro title, description, and each top-level string value of each macro step in UTF-8 bytes. Step text can include Type content, key names, or wait expressions. Apply the 16,384-byte limit only in macro validation. Other item kinds keep their existing name and content bounds.
- Keep the bundle's 4 MiB ceiling before parsing. Keep existing validation of bundle structure, the per-macro caps of 256 steps and 128 fields, structural IDs, and the title and description content checks. The destination still validates writes using its own macro repository.

- Apply the existing per-step serialized budget to the step structure with its top-level string values blanked. This bounds field names and any non-string values independently from escaped text. Validation errors use a bounded title excerpt and a step index.

## Risks / Trade-offs

Decoded strings that use multiple bytes per character reach the bound sooner than ASCII. Tests cover multibyte strings on both sides of the byte limit as well as JSON escaping.
