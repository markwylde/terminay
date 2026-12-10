## MODIFIED Requirements

### Requirement: Bot chat composers fold until focused

The message box in a bot's chat and the reply box in a thread panel SHALL each be folded while it holds no text, no files and no notice, and nothing in it has focus. Messages it has sent that are still sending SHALL NOT keep it open. A folded box SHALL be one line tall, show its placeholder, and show none of its controls, and nothing in it but the text box SHALL be reachable with Tab. Focusing the text box SHALL open it: it SHALL grow to its usual size and show its controls in a short animation, or at once when the user prefers reduced motion. An open box SHALL fold again when focus leaves it while it is still empty; the window itself losing focus SHALL NOT fold it. Its controls SHALL be Attach, drawn as a bare paperclip icon named "Attach files", and Send, or Reply in a thread. Dropping or pasting files SHALL work on a folded box, and opens it.

#### Scenario: A folded message box

- **WHEN** a user opens a bot's chat with no unsent text and nothing focused in its composer
- **THEN** the message box is one line tall and neither Attach nor Send is shown

#### Scenario: Focusing opens it

- **WHEN** the user clicks into the folded message box
- **THEN** it grows to at least three lines and shows Attach as a paperclip icon and Send

#### Scenario: Leaving an empty box folds it

- **WHEN** the user focuses the message box and then clicks elsewhere in the chat without typing
- **THEN** the message box folds back to one line

#### Scenario: A draft keeps it open

- **WHEN** the user types into the message box and then clicks elsewhere
- **THEN** the message box stays open, showing the draft and its controls

#### Scenario: A restored draft is open

- **WHEN** a user leaves a draft in the message box, opens another Home tab, and returns
- **THEN** the message box is open, showing the draft and its controls

#### Scenario: Dropping a file on a folded box

- **WHEN** a user drops an image onto the folded message box
- **THEN** the box opens with the image waiting to be sent

#### Scenario: A thread's reply box

- **WHEN** a user opens a thread and has not focused its reply box
- **THEN** the reply box is one line tall with no Attach or Reply shown, and focusing it opens it

#### Scenario: Reduced motion

- **WHEN** a user who prefers reduced motion focuses a folded message box
- **THEN** it opens at once, with no animation

#### Scenario: A sent message does not keep it open

- **WHEN** the user sends a message, the server is slow to answer, and the user clicks elsewhere in the chat
- **THEN** the message box folds while the message shows as sending
