## ADDED Requirements

### Requirement: Preview requests to leave Terminay need a gesture in the preview

The host SHALL act on a preview's request to open an external URL or to download a URL only when the user's latest gesture was made in that preview, only for a credential-free HTTP or HTTPS URL of at most 4096 characters. A gesture elsewhere in Terminay SHALL NOT count. Any other such request SHALL be dropped without a diagnostic.

#### Scenario: Script opens an external link without a gesture

- **WHEN** preview script asks the host to open an HTTP or HTTPS URL while the user has made no recent gesture in the preview
- **THEN** the request is dropped and nothing opens

#### Scenario: Script starts a download without a gesture

- **WHEN** preview script asks the host to download a URL while the user has made no recent gesture in the preview
- **THEN** the host fetches nothing and shows no save prompt

#### Scenario: Gesture outside the preview

- **WHEN** the user clicks or types elsewhere in Terminay, such as the Documentation editor, the Explorer or a terminal, and preview script then asks the host to open an external URL or start a download
- **THEN** the request is dropped

#### Scenario: URL with credentials

- **WHEN** a preview asks the host to open or download an HTTP or HTTPS URL that carries a user name or password
- **THEN** the request is dropped

#### Scenario: Overlong URL or another scheme

- **WHEN** a preview asks the host to open or download a URL longer than 4096 characters, a URL that does not parse, or a URL whose scheme is not HTTP or HTTPS
- **THEN** the request is dropped

#### Scenario: Gesture cannot be observed

- **WHEN** the host's browser does not report user activation
- **THEN** every external-link and download request from the preview is dropped

#### Scenario: Refusal is silent

- **WHEN** the host drops a preview's external-link or download request
- **THEN** no preview diagnostic is shown

#### Scenario: User follows an external link

- **WHEN** the user clicks a credential-free HTTPS link in a preview
- **THEN** it opens through Terminay's normal external-link policy


### Requirement: One preview action per gesture

After the host honours a preview's external-link or download request, it SHALL drop that preview's next such request, of either kind, for 6 seconds: the life of a browser gesture plus a margin.

#### Scenario: Repeated requests

- **WHEN** a preview asks the host to open an external URL or start a download within 6 seconds of the last such request the host honoured, whether a link or a download
- **THEN** the request is dropped

#### Scenario: Requests after the interval

- **WHEN** a preview's request comes 6 seconds or more after the last honoured one and follows a new gesture in the preview
- **THEN** it is honoured

### Requirement: Anonymous host download requests

A request the host makes to fetch a download on a preview's behalf SHALL carry no cookies, HTTP authentication or referrer from Terminay.

#### Scenario: Download request carries no Terminay credentials

- **WHEN** the host fetches a download the user started in a preview
- **THEN** the request carries no cookies, HTTP authentication or referrer from Terminay

## MODIFIED Requirements

### Requirement: Governed downloads

Browser-initiated downloads SHALL be intercepted by the client host before bytes are written. Desktop SHALL ask the user whether and where to save each download, and Cancel SHALL write nothing; the chosen destination SHALL be a client-host concern and SHALL NOT be presented to the MDX runtime as filesystem authority. A web client SHALL use its browser's governed download flow while preserving the same explicit user-initiation requirement. Downloads SHALL have bounded metadata and transfer limits, SHALL expose progress and failure, and SHALL NOT silently overwrite a destination.

#### Scenario: Desktop download prompt

- **WHEN** the user starts a download in a preview on Desktop
- **THEN** the host asks whether and where to save it before any bytes are written

#### Scenario: Download cancelled

- **WHEN** the user cancels a download prompt
- **THEN** no file is written

#### Scenario: Destination not exposed to MDX

- **WHEN** a download completes
- **THEN** the chosen destination is not presented to the MDX runtime as filesystem authority

#### Scenario: Download limits and overwrite

- **WHEN** a download runs
- **THEN** bounded metadata and transfer limits apply, progress and failure are exposed, and no destination is silently overwritten

