## Why

A completed terminal recording can stop replaying before its final output when an otherwise valid PTY chunk contains many characters that JSON escapes. The expanded asciicast line can exceed the largest replay read.

## What Changes

- Bound the UTF-8 size of each complete serialized event line, including its newline, by the maximum replay chunk size.
- Split oversized output into consecutive events that replay every character in order through the end of the cast.

## Capabilities

### Modified Capabilities

- `recording` requires the writer to produce event records that fit within the maximum replay chunk and preserve output across splits.

## Impact

The server-core recording writer and its PTY-to-replay regression tests change. The asciicast format and replay protocol remain the same. This change applies to events written during capture. Previously written casts retain their existing contents.
