## ADDED Requirements

### Requirement: Attached connections recover after loss

Desktop SHALL answer each accepted attach request with its own channel, delivered to the requesting document. Before opening it, Desktop SHALL stop and close any channel it already holds for that profile in the window, including one still opening, and SHALL use a new connection identity. When a window's main frame commits a new document or its render process is lost, Desktop SHALL close every attached connection the previous document held, and SHALL keep the window able to attach again.

#### Scenario: Retrying a lost attached connection opens a fresh channel

- **WHEN** an attached connection's channel drops and the window attaches that profile again
- **THEN** Desktop opens a new channel under a new connection identity, and a late loss report from the old channel does not mark the new one offline

#### Scenario: Replacing a channel closes the old one first and leaves siblings alone

- **WHEN** the window attaches a profile whose channel was already delivered
- **THEN** the old channel is closed before the new one opens, and other attached connections in the window are unaffected

#### Scenario: Reload releases the previous document's attached connections

- **WHEN** a window with attached connections is reloaded and the new document commits, or its render process is lost
- **THEN** every attached connection of the previous document is closed, an open still in progress for it delivers no channel, and the new document's attach opens a fresh channel once those are closed

#### Scenario: A load inside the document keeps attached connections

- **WHEN** a frame loads inside the window's document, the document navigates within itself, or a main-frame navigation is blocked before it commits
- **THEN** every attached connection stays open

#### Scenario: A newer attach supersedes one still opening

- **WHEN** the same profile is attached again while its channel is still opening
- **THEN** the earlier open is stopped and its request fails, its channel is closed before the new one opens, and the new request gets its own connection identity
