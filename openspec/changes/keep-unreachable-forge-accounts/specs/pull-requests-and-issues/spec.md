## MODIFIED Requirements

### Requirement: A failed refresh keeps the loaded pull requests and issues
When a refresh of Pull Requests or Issues fails, or a source that answered before fails, the items loaded before for the same query SHALL stay on show. When only some accounts fail, the items that stay are those of the failed accounts, beside the other accounts' new answer, and no item is listed twice. A notice above them SHALL say they may be out of date, when they were last loaded and why, and SHALL offer Retry. The notice SHALL go when a refresh works. A new query SHALL NOT show the previous query's items.

#### Scenario: The forge stops answering
- **WHEN** three pull requests are listed and a refresh fails because the forge does not answer
- **THEN** the three pull requests stay listed under "These pull requests may be out of date", with the time they were last loaded, the reason and Retry

#### Scenario: Retry works
- **WHEN** the user presses Retry and the forge answers
- **THEN** the notice goes and the list shows the new answer

#### Scenario: Nothing was loaded
- **WHEN** the first load of a list fails
- **THEN** the list shows that it could not be loaded, with Retry, and no notice about age

#### Scenario: One account on a forge stops answering
- **WHEN** items are listed from two accounts on the same forge and a refresh fails for one of them
- **THEN** that account's items stay listed, and the other account's items are each listed once
