## ADDED Requirements

### Requirement: File-sized text in a command travels in the frame body

A command that sends a file's contents, an editor draft or a language
document SHALL be able to carry that text in the frame body, with only
identity and revision metadata in the JSON header, so that the 64 KB header
limit never bounds it. The server SHALL bound such a body with the operation's
own limit as well as the connection's body and frame limits, and SHALL reject
a command that carries the same text in both the header and the body.

#### Scenario: A command whose text exceeds the header limit

- **WHEN** a client sends a 70 KB draft with `files.edit`
- **THEN** the frame's header stays under the header limit and the draft
  travels in the body

#### Scenario: The same text in header and body

- **WHEN** a command carries the text in both its payload and its body
- **THEN** the server rejects it with a `validation` error and the connection
  stays open
