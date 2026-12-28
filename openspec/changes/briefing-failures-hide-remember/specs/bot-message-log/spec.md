## MODIFIED Requirements

### Requirement: Briefings report recent failures

A briefing SHALL list up to 5 of the bot's executions, other than remember executions, that ended as failed or timed out in the last 24 hours. Remember executions SHALL NOT take any of those 5 places, however many of them failed or timed out. Each entry SHALL give the execution's compact origin and its failure reason cut to 256 bytes. When the execution had a startup failure, the entry SHALL also give its stage, whether it was temporary, and how many attempts were made. When the execution reported an outcome, the entry SHALL give its disposition. The briefing SHALL also list up to 5 of the bot's triggers whose condition health is failed or blocked, or that are waiting for the user. Each such trigger SHALL have its health error or blocker reason cut to 256 bytes. The briefing SHALL tell the agent that a temporary startup failure is usually outside its control and needs no action unless it keeps recurring.

#### Scenario: Briefing after failures
- **WHEN** a chat execution starts an hour after a trigger execution failed and while that trigger's condition check is failing
- **THEN** its briefing lists the failed execution with its reason and the trigger with its health error

#### Scenario: Briefing after an overloaded host
- **WHEN** an execution starts after a trigger execution failed four temporary startup attempts at the adapter check
- **THEN** its briefing lists that execution as a temporary startup failure at the adapter check with four attempts

#### Scenario: Briefing while a trigger waits for the user
- **WHEN** an execution starts while one of the bot's triggers is waiting for the user
- **THEN** its briefing lists that trigger with its blocker reason

#### Scenario: Failed remember pass is not a recent failure
- **WHEN** an execution starts ten minutes after a remember execution of the same bot timed out
- **THEN** its briefing's recent failures do not list the remember execution

#### Scenario: Failed remember passes do not crowd out failures
- **WHEN** six executions failed and six newer remember executions of the same bot then failed or timed out
- **THEN** the next briefing's recent failures list the five latest of the first six
