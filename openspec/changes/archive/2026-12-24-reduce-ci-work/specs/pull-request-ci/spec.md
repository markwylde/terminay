## ADDED Requirements

### Requirement: Optional E2E review images

E2E helpers for review galleries SHALL omit optional captures when the runner discards passing output. An explicit review run SHALL keep the images. Checks that consume pixels, layout assertions and failure screenshots SHALL run regardless of gallery settings.

#### Scenario: Routine verification

- **WHEN** a test that offers a review gallery runs with failures-only retention
- **THEN** it exercises the same UI and checks its assertions without writing the optional gallery

#### Scenario: Capturing a gallery

- **WHEN** the operator requests review images
- **THEN** the runner retains the gallery from a passing test
