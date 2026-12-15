# automations — delta

## MODIFIED Requirements

### Requirement: Loop guard

After an automation fires for an event whose subject is a terminal, it SHALL NOT fire again for that same terminal until its loop-guard cooldown has elapsed, whatever its action. A run that starts for such a terminal SHALL arm the cooldown, a manual or MCP run included, but only a trigger-started fire SHALL be suppressed. The default cooldown SHALL be one minute. A subject-terminal action's cooldown SHALL NEVER be zero and SHALL be at least five seconds; a run-command or prompt-agent automation SHALL use its configured cooldown as given, and zero SHALL disable the guard. Events suppressed by the guard SHALL be counted in the run log rather than logged individually. The server SHALL also bound how many runs of all automations may be in progress at once, and SHALL log a run that would exceed that bound as skipped. The bound SHALL hold however closely together triggers fire.

#### Scenario: Writing text re-triggers the event

- **WHEN** an automation writes text to an agent that then enters `waiting` again within the cooldown
- **THEN** the automation does not fire for that terminal and the suppressed event is counted

#### Scenario: A run-terminal automation re-triggers its event

- **WHEN** a run-command or prompt-agent automation fires for an agent that raises the same event again within the cooldown
- **THEN** no second run starts for that terminal and the suppressed event is counted

#### Scenario: Two events for one terminal arrive together

- **WHEN** two events for the same terminal reach a run-terminal automation at the same moment
- **THEN** one run starts and the other is counted as suppressed

#### Scenario: A manual run arms the cooldown

- **WHEN** a user starts a run-terminal automation for a terminal and a trigger for that terminal arrives within the cooldown
- **THEN** the trigger is suppressed and counted, and the manual run itself was never suppressed

#### Scenario: The same terminal fires again after the cooldown

- **WHEN** the cooldown has elapsed and the same terminal raises the event again
- **THEN** the automation fires for that terminal

#### Scenario: A cooldown of zero disables the guard

- **WHEN** a run-terminal automation's cooldown is zero
- **THEN** it fires on every event for the terminal

#### Scenario: Different terminal inside the cooldown

- **WHEN** a different terminal raises the same event inside another terminal's cooldown
- **THEN** the automation fires for the different terminal

#### Scenario: A burst of triggers fires at once

- **WHEN** ten terminals go idle at the same moment under `terminal.idle` automations, with no runs already in progress and a bound of eight
- **THEN** while all eight are still in progress, exactly eight runs have started and the other two are logged as skipped because of the concurrency limit

#### Scenario: A start known not to run holds no place

- **WHEN** a burst of triggers includes some that cannot run because their subject terminal is already gone or the automation space is already full, alongside others that can run
- **THEN** none of the others is skipped because of the concurrency limit on account of the ones that cannot run
