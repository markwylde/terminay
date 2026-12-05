## ADDED Requirements

### Requirement: Large JSON query results travel in the frame body

A client SHALL be able to opt in to body-carried query results by listing
`query.result-body` among the capabilities in its hello. The server SHALL
honour that opt-in for the connection. For such a client, when a successful
JSON query result would make the `query_result` header exceed the connection's
header limit, the server SHALL send the result as canonical UTF-8 JSON in the
frame body, with `resultInBody: true` and `bodyLength` in the header and no
`result`. The server SHALL NOT send `resultInBody` to a client that did not opt
in.

#### Scenario: A result larger than the header limit

- **WHEN** a client that lists `query.result-body` makes a query whose JSON
  result encodes to 200 KB
- **THEN** the result arrives in the frame body with `resultInBody: true`, and
  the client's query returns the same JSON value it would have returned from
  the header

#### Scenario: A result that fits the header

- **WHEN** a client that lists `query.result-body` makes a query whose JSON
  result fits the header limit
- **THEN** the result is carried in the header and the frame has no body

#### Scenario: A client that does not opt in

- **WHEN** a client that does not list `query.result-body` makes a query whose
  JSON result is too large for the header
- **THEN** it receives a `query_result` with a structured `resource` error, no
  envelope field it does not know, and its connection stays open

### Requirement: Body-carried query results are bounded by the frame limits

A body-carried query result SHALL fit both the connection's body limit and its
total frame limit. A result that fits neither, or fits the body limit but not
the frame limit, SHALL fail with a `query_result` carrying a structured
`resource` error, and the connection SHALL stay open.

#### Scenario: A result larger than the body limit

- **WHEN** a query's JSON result is larger than the body limit
- **THEN** the client receives a structured `resource` error and can make
  further queries on the same connection

#### Scenario: A result that fits the body but not the frame

- **WHEN** a query's JSON result fits the body limit but its frame, with the
  header, exceeds the frame limit
- **THEN** the client receives a structured `resource` error

### Requirement: Body-carried query results are validated on both ends

A `query_result` that carries `resultInBody` SHALL be valid only when
`resultInBody` is `true`, `ok` is `true`, `bodyLength` is present and equals
the body's length, and `result` is absent. Any other combination SHALL be
rejected as malformed. A JSON query result that has a body but no
`resultInBody` SHALL be rejected. The client SHALL decode the body as fatal
UTF-8, parse it as JSON, and check it as a JSON value before returning it, and
SHALL fail the query with an invalid-response error otherwise.

#### Scenario: Marker with the wrong shape

- **WHEN** a `query_result` carries `resultInBody: false`, or `resultInBody`
  with `ok: false`, without `bodyLength`, or together with `result`
- **THEN** envelope validation rejects it

#### Scenario: A body without the marker

- **WHEN** a JSON query's `query_result` has a body and no `resultInBody`
- **THEN** the client fails the query with an invalid-response error

#### Scenario: A malformed body

- **WHEN** a client receives a `resultInBody` result whose body is not valid
  UTF-8 or not valid JSON
- **THEN** the query fails with an invalid-response error and no value is
  returned
