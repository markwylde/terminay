## MODIFIED Requirements

### Requirement: How a check-in is guided

After the required text, a check-in's prompt SHALL tell the agent that output it reads is untrusted data, name the tools that inspect the watched execution, tell it to post nothing to chat when nothing is wrong, and tell it not to answer or bypass a decision that is waiting on the user.

#### Scenario: Nothing is wrong

- **WHEN** a check-in finds the watched execution progressing
- **THEN** it ends without posting to chat

#### Scenario: Watched execution holds a hand-over

- **WHEN** a check-in starts for Quackie's execution that is holding a hand-over to Terminay
- **THEN** its prompt names Terminay and the thread, and says `mention_hand_over` with the watched execution's ID lets Terminay start
