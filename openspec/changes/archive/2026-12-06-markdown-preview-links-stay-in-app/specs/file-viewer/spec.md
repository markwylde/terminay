## MODIFIED Requirements

### Requirement: Preview mode content types

Preview SHALL support Markdown, images, PDF, and HTML. A Markdown link or relative asset SHALL resolve relative to the file's folder, or relative to the project root when it begins with `/`, and SHALL remain within the project root. A link in a rendered Markdown preview SHALL NOT replace or navigate the workspace and SHALL NOT address the application's own origin. Credential-free HTTP and HTTPS links SHALL open through the normal external-link policy. A fragment link SHALL stay within the rendered document. Raw HTML and active content in Markdown SHALL be sanitized. Images SHALL use bounded decoded dimensions and fit controls, and PDF pages SHALL render lazily. HTML SHALL render as a web page in a sandboxed webview.

#### Scenario: Relative Markdown asset

- **WHEN** a Markdown preview references a relative asset
- **THEN** it resolves relative to the file's folder and stays within the server-authorized content path

#### Scenario: Project-root-relative Markdown link

- **WHEN** a user activates a link that begins with `/`, such as `[guide](/docs/x.md)`, in a rendered Markdown preview
- **THEN** the linked file resolves against the project root and opens in its default presentation
- **AND** the workspace does not navigate

#### Scenario: Project-root-relative Markdown asset

- **WHEN** a rendered Markdown preview references an asset that begins with `/`, such as `![logo](/img/logo.png)`
- **THEN** the asset loads from the project root, not the application origin

#### Scenario: Relative Markdown link

- **WHEN** a user activates a link relative to the file's folder in a rendered Markdown preview
- **THEN** the linked file resolves against the file's folder and opens in its default presentation
- **AND** the workspace does not navigate

#### Scenario: Markdown reference that leaves the project root

- **WHEN** a user follows a reference that resolves outside the project root, such as `/../outside.md` or a `%2F`-smuggled equivalent, or a reference to the root folder itself
- **THEN** nothing opens, no request is made to the application's own origin, and the workspace stays on the preview

#### Scenario: Markdown link the preview cannot resolve

- **WHEN** a user activates a link that resolves to neither a project file nor an external URL, such as a `mailto:` link or a protocol-relative `//host/x` link
- **THEN** nothing opens and the workspace stays on the preview

#### Scenario: Middle-click on a Markdown link

- **WHEN** a user activates a link with a middle click
- **THEN** it is intercepted like a primary click and does not open a new window at the application origin

#### Scenario: Right-click on a Markdown link

- **WHEN** a user right-clicks a link
- **THEN** no link is opened and the context menu is unaffected

#### Scenario: Fragment on a file link

- **WHEN** a user activates a file link that carries a fragment, such as `/docs/x.md#install`
- **THEN** the file opens and the fragment is not applied

#### Scenario: Grant-tab preview reference

- **WHEN** a preview that opens no neighbouring files (a grant tab, ADR-0160) renders a link or asset that names a project file
- **THEN** the link opens nothing and the asset is not loaded, and nothing is requested from the application's own origin

#### Scenario: Raw HTML in Markdown

- **WHEN** previewed Markdown contains raw HTML or active content
- **THEN** the content is sanitized before rendering

#### Scenario: External link in Markdown

- **WHEN** a user activates a credential-free HTTP or HTTPS link in a preview
- **THEN** it opens through the normal external-link policy
- **AND** the workspace does not navigate

#### Scenario: Fragment link in Markdown

- **WHEN** a user activates a fragment link within the rendered document
- **THEN** the document scrolls to that fragment

#### Scenario: Content too large for full preview

- **WHEN** content is too large or unsafe for a full preview
- **THEN** the panel uses an incremental path or falls back explicitly

#### Scenario: HTML file in Preview

- **WHEN** a user selects Preview on an HTML file
- **THEN** the page renders in a sandboxed webview
