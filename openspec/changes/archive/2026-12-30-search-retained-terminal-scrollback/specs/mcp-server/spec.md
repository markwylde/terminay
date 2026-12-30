## MODIFIED Requirements

### Requirement: Presentation search results

Search SHALL scan the entire bounded retained text presentation. `max_bytes` SHALL bound only the result (16 KiB default, 64 KiB maximum). Matches SHALL include row text and up to the requested surrounding visual rows, oldest match first. Search SHALL shorten context before omitting later matches. Row indexes SHALL identify one snapshot only and SHALL NOT be cursors. Search SHALL report `output_position`, `dimensions`, `matches_truncated`, and `presentation_truncated`.

#### Scenario: Large match set

- **WHEN** the match set would exceed the response budget
- **THEN** context is shortened before later matches are omitted and the budget is not exceeded

#### Scenario: Match ordering

- **WHEN** several rows match
- **THEN** matches are ordered from the oldest retained visual row to the newest with their requested context rows

#### Scenario: Match beyond the byte budget of a presentation read

- **WHEN** a retained visual row matches the query and fits in the search response budget, but would be outside a presentation read bounded by the same byte count
- **THEN** search returns that row when it fits in the ordered match set

#### Scenario: Response omits a match

- **WHEN** the byte or match-count limit omits a match after the entire retained presentation was available for search
- **THEN** `matches_truncated` is true and `presentation_truncated` is false
