## ADDED Requirements

### Requirement: Attached connections recover after loss

Desktop SHALL answer an accepted attach request with a channel it delivers to the requesting document. It SHALL share an attached connection only while that connection is still opening, and SHALL otherwise close the old channel before opening a fresh one under a new connection identity. When a window's main frame loads a new document or its render process is lost, Desktop SHALL close every attached connection the previous document held, and SHALL keep the window able to attach again.

#### Scenario: Retrying a lost attached connection opens a fresh channel

- **WHEN** an attached connection's channel drops and the window attaches that profile again
- **THEN** Desktop opens a new channel under a new connection identity, and a late loss report from the old channel does not mark the new one offline

#### Scenario: Replacing a channel closes the old one first and leaves siblings alone

- **WHEN** the window attaches a profile whose channel was already delivered
- **THEN** the old channel is closed before the new one opens, and other attached connections in the window are unaffected

#### Scenario: Reload releases the previous document's attached connections

- **WHEN** a window with attached connections is reloaded or its render process is lost
- **THEN** every attached connection of the previous document is closed, an open still in progress for it delivers no channel, and the new document's attach opens a fresh channel once those are closed

#### Scenario: A load inside the document keeps attached connections

- **WHEN** a frame loads inside the window's document or the document navigates within itself
- **THEN** every attached connection stays open

#### Scenario: A concurrent attach while opening shares its outcome

- **WHEN** the same profile is attached twice while its channel is still opening
- **THEN** one channel is opened and both requests get its connection identity, or both fail if the open fails, and a later attach opens again
