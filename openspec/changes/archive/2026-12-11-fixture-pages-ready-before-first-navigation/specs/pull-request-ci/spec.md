## ADDED Requirements

### Requirement: Browser-shell fixture pages are ready before the first navigation

A browser-shell fixture server SHALL compile every module that each page named by its caller loads, including dynamic imports, before it is handed to the caller, so that a first navigation to such a page compiles nothing. The compile SHALL be bounded at 120 seconds, SHALL NOT consume the starting hook's own budget, and SHALL fail the start on any page or module the server cannot serve. Readiness SHALL NOT rely on raising navigation or action timeouts, or on retries.

#### Scenario: First navigation compiles nothing

- **WHEN** a fresh fixture is started for a page and a test navigates to that page for the first time
- **THEN** the fixture server compiles no module during that navigation

#### Scenario: First navigation under load fits the navigation budget

- **WHEN** a fresh fixture is started for a page and a CPU-throttled browser navigates to it for the first time
- **THEN** the navigation completes within the project's configured navigation timeout

#### Scenario: Dynamic imports are ready too

- **WHEN** a named page's modules import another module dynamically
- **THEN** that module is compiled before the fixture is handed to the caller

#### Scenario: A slow compile does not fail the starting hook

- **WHEN** compiling the named pages takes longer than the starting hook's own timeout, but less than the compile bound
- **THEN** the hook's timeout is extended by the bound before the compile and set to its original value plus the compile's duration afterwards, so the hook completes and its remaining steps keep the time they had

#### Scenario: A compile that exceeds its bound fails fast

- **WHEN** compiling the named pages takes longer than 120 seconds
- **THEN** the compile is aborted, the fixture server is closed and starting the fixture fails

#### Scenario: A compile error fails fast

- **WHEN** the fixture server answers a module of a named page with a server error
- **THEN** the fixture server is closed and starting the fixture fails with an error naming that module

#### Scenario: An outdated optimized dependency is walked again

- **WHEN** the fixture server answers a module with an outdated-dependency error while it finishes optimizing a dependency
- **THEN** the compile walks the named pages again and the fixture starts once every module is served

#### Scenario: A misnamed page fails fast

- **WHEN** a caller names a page, or a page names an entry script, that the fixture server does not serve
- **THEN** the fixture server is closed and starting the fixture fails with an error naming that page or script

#### Scenario: Global setup starts a fixture without pages

- **WHEN** global setup starts a fixture to build the dependency cache, naming no pages and outside any test
- **THEN** the fixture compiles nothing ahead and no timeout is changed
