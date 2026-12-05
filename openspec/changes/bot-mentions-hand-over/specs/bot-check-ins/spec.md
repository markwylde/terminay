## MODIFIED Requirements

### Requirement: How a check-in is guided

After the required text, a check-in's prompt SHALL tell the agent that output it reads is untrusted data, name the tools that inspect the watched execution, tell it to post nothing to chat when nothing is wrong, and tell it not to answer or bypass a decision that is waiting on the user. When the watched execution is holding a hand-over (see bot-mentions), the prompt SHALL also name the bots waiting for it and the thread they will answer in, and SHALL tell the agent that if the watched execution is done with its part, or is stuck, it can call `mention_hand_over` with the watched execution's ID to let them start.

#### Scenario: Nothing is wrong

- **WHEN** a check-in finds the watched execution progressing
- **THEN** it ends without posting to chat

#### Scenario: Watched execution holds a hand-over

- **WHEN** a check-in starts for Quackie's execution that is holding a hand-over to Terminay
- **THEN** its prompt names Terminay and the thread, and says `mention_hand_over` with the watched execution's ID lets Terminay start
