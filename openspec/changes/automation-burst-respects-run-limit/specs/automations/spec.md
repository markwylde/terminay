## MODIFIED Requirements

### Requirement: Loop guard

After an automation acts on a subject terminal, it SHALL NOT fire again for that same terminal until its loop-guard cooldown has elapsed; the default cooldown SHALL be one minute and SHALL NEVER be zero for subject-terminal actions. Events suppressed by the guard SHALL be counted in the run log rather than logged individually. The server SHALL also bound how many runs of all automations may be in progress at once, and SHALL log a run that would exceed that bound as skipped. The bound SHALL hold however closely together triggers fire.

#### Scenario: Writing text re-triggers the event

- **WHEN** an automation writes text to an agent that then enters `waiting` again within the cooldown
- **THEN** the automation does not fire for that terminal and the suppressed event is counted

#### Scenario: Different terminal inside the cooldown

- **WHEN** a different terminal raises the same event inside another terminal's cooldown
- **THEN** the automation fires for the different terminal

#### Scenario: A burst of triggers fires at once

- **WHEN** ten terminals go idle at the same moment under `terminal.idle` automations, with no runs already in progress and a bound of eight
- **THEN** while all eight are still in progress, exactly eight runs have started and the other two are logged as skipped because of the concurrency limit

#### Scenario: A start known not to run holds no place

- **WHEN** a burst of triggers includes some that cannot run because their subject terminal is already gone or the automation space is already full, alongside others that can run
- **THEN** none of the others is skipped because of the concurrency limit on account of the ones that cannot run
