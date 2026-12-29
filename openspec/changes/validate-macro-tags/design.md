## Context

MacroRunner authorizes the exact terminal and rejects unsupported step types before executing steps. It discovers unsupported template tags only while rendering a step. An earlier text or key write can reach the authorized PTY before the run fails.

## Goals

Validate all template syntax before the PTY input boundary. Keep substitution, branch selection, and rendered output limits at the point of use.

## Decisions

- Extend the runner's pre-execution checks to type content and both wait durations. Report invalid template syntax through the existing `invalid_macro` run result.
- Share the server's tag and branch checks between syntax validation and rendering. Validation checks interpolation names, equality condition syntax, and branch structure in every branch, with no field lookups or output construction. It uses the same data-only grammar and does not scan supplied values as template source.
- Inspect complete Eta tags only. An opener with no closing `%>` has the existing literal-text meaning. Eta output and whitespace-control markers keep their existing meanings. Validate the complete branch tag and require matched branches with at most one `else` per `if`. These checks apply to macro runs.
- Brace placeholders and literal shell braces are outside the Eta tag scan. Names containing spaces remain valid in double braces. Fixed numeric waits and values converted from `durationMs` arrive at the runner as normalized duration strings.
- Wait normalization preserves bounded source containing a complete Eta tag so the runner can validate the saved template. Field detection finds brace placeholders in the literal portions of a wait template, keeping branch delimiters out of the field list.
- Render from the run's values in the existing step handlers. Preserve the timing of output limits and wait duration parsing. Keep the target authorization and server-owned PTY path.

## Trade-offs

The runner scans source before starting and scans each reached template when rendering. Persisted templates already have source-size and step-count limits. Reusing the parser avoids a second grammar or retaining rendered output for a whole run.
