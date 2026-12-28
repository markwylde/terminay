## MODIFIED Requirements

### Requirement: A failed refresh keeps the loaded pull requests and issues
When a refresh of Pull Requests or Issues fails, the loaded items of the same query SHALL stay on show. When accounts fail, each one's loaded items SHALL stay and each answering account's SHALL be its new answer. A source that fails without naming an account SHALL keep all its items. A notice above kept items SHALL say they may be out of date, when they were loaded and why, and offer Retry. The notice SHALL go when a refresh works. A new query SHALL NOT show the previous query's items.

#### Scenario: The forge stops answering
- **WHEN** three pull requests are listed and a refresh fails because the forge does not answer
- **THEN** the three pull requests stay listed under "These pull requests may be out of date", with the time they were last loaded, the reason and Retry

#### Scenario: Retry works
- **WHEN** the user presses Retry and the forge answers
- **THEN** the notice goes and the list shows the new answer

#### Scenario: Nothing was loaded
- **WHEN** the first load of a list fails
- **THEN** the list shows that it could not be loaded, with Retry, and no notice about age

#### Scenario: One of two accounts fails
- **WHEN** a source has accounts on two servers and a refresh is answered by one and not the other
- **THEN** the items of the server that did not answer stay listed, and each item of the other is listed once, as it has just answered

#### Scenario: An item closed on the account that answers
- **WHEN** one account fails and the other no longer returns an item it returned before
- **THEN** that item leaves the list

#### Scenario: A source cannot say which accounts it has
- **WHEN** a source fails without naming an account while another source answers
- **THEN** all the failed source's items stay listed and the other source's items are what it has just answered
