## Why

Anyone allowed to save a macro or an automation's write-text step can freeze the whole Terminay Server, and the Macros window too. A template such as `<% if (x === '` followed by about 60 backslashes and no closing quote makes the server's condition check run for hours. While it runs, every terminal, client and automation on that server stops responding. Typing the same text into the Macros window freezes the desktop UI, because the preview uses a copy of the same check.

The root cause is regex backtracking. In the string-literal alternatives of the `<% if (...) %>` condition regex, a backslash matches both `\\.` and `[^']`, so an unterminated literal backtracks exponentially. Measured: 32 backslashes take 11 ms, 36 take 78 ms, about 2.6× for each two more. Review found two more template regexes with the same kind of overlap, and both are cubic:
- **Tag regex:** `<%` followed by whitespace with no `%>` takes 16 s at 4,000 characters, against a 16 KiB template limit.
- **Placeholder regex:** `{` followed by whitespace with no `}` is just as slow.

## What Changes

- The condition parser recognises a quoted literal with disjoint alternatives, `'(?:\\[\s\S]|[^'\\])*'` and the same for double quotes, so a backslash can only start an escape pair.
- The Eta tag regex becomes `<%([\s\S]*?)%>`. The optional `-`/`_` whitespace-control markers, the `=`/`~` output marker and the surrounding whitespace are now trimmed in code instead of by overlapping regex pieces. A tag's contents are read exactly as before.
- The `{{Field}}` and `{Field}` placeholder regexes become `{{([^{}]*)}}` and `{([^{}]*)}`, and names are trimmed in code. Empty braces (`{}`, `{{}}`) are left as written, as before.
- The Macros window's input detection strips JavaScript template literals with a pattern that is also exponential (`${}` repeated 22 times takes 5.8 s); its alternatives become disjoint too.
- The fixes apply in both places that render templates: the server (`packages/server-core`) and the Macros window preview (`src/macroSettings.ts`).
- **Behaviour change:** a quote that follows an odd number of backslashes no longer closes a condition literal, and a quote after an even number no longer appears inside one. So `'a\'` and `'a\\'b'` are now rejected as unsupported conditions. Before, backtracking read them as `a\` and `a\\'b`. Neither is valid JavaScript. In this subset a backslash always starts an escape pair, and no literal that was accepted changes value.
- Regression tests render each adversarial template in a worker thread with a deadline, so a future regression fails the test instead of hanging it.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `macros`: adds a requirement that rendering a template and finding its placeholders cannot stall the server or the Macros window, and states how a backslash in a condition literal is read.

## Impact

- `packages/server-core/src/macroService/normalize.ts`: the tag, placeholder and condition regexes. They are used by macro runs, macro normalisation, previews and automation write-text steps.
- `src/macroSettings.ts`: the same three patterns, used by the Macros window's preview and input detection.
- Tests:
  - New: `packages/server-core/test/macro-template-redos.test.mjs`.
  - Extended: `scripts/macro-preview.test.mjs`, which is added to `npm run smoke` so CI runs it.
- No protocol, persistence or UI change.
