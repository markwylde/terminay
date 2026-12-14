## ADDED Requirements

### Requirement: Markdown preview renders HTML images

A rendered Markdown preview SHALL render an HTML `<img>` tag as an image, self-closing or open, alone on a line or inside a paragraph. Its `src` SHALL resolve exactly as a Markdown image's does, including in a tab opened through a single-file grant. A tag with no `src`, or one a Markdown image would refuse, SHALL render nothing. Raw HTML other than `<img>` tags and comments SHALL stay escaped, and a tag in code SHALL remain code.

#### Scenario: A relative image
- **WHEN** `docs/guide/README.md` contains `<img src="shot.png" width="400">` and is previewed
- **THEN** an image loaded from `docs/guide/shot.png`, 400 pixels wide, is displayed in place of the tag

#### Scenario: Project-root and escaping sources
- **WHEN** a previewed file contains `<img src="/img/logo.png">` and `<img src="../../outside.png">` that climbs out of the project
- **THEN** the first resolves from the project root and the second loads nothing

#### Scenario: Unsafe or missing sources
- **WHEN** an `<img>` tag has `src="javascript:alert(1)"`, an entity-encoded `src="&#106;avascript:alert(1)"`, or no `src`
- **THEN** that tag renders nothing, and a line holding only that tag leaves no empty paragraph

#### Scenario: A repeated attribute
- **WHEN** an `<img>` tag has `src="javascript:alert(1)"` followed by `src="safe.png"`
- **THEN** the tag renders nothing

#### Scenario: Other HTML stays escaped
- **WHEN** previewed Markdown contains `<b>bold</b>` next to an `<img>` tag, or `<img>` inside inline code or a fenced code block
- **THEN** the `<b>` tag and the code are displayed as text and only the image tag outside code renders

### Requirement: Markdown preview HTML image attributes

A previewed HTML image SHALL keep only the tag's `src`, `alt`, `title`, `width` and `height`. When an attribute is repeated, only its first occurrence SHALL count, even when that one is refused. It SHALL keep `width` and `height` only when they are whole pixels or a percentage, and it SHALL never be stretched out of its aspect ratio when the preview is narrower than its width.

#### Scenario: Attributes are sanitized
- **WHEN** an `<img>` tag carries `onerror`, `style`, or a `width` that is not a number
- **THEN** none of them reaches the rendered preview

#### Scenario: Text values are kept
- **WHEN** an `<img>` tag has `alt="A &quot;b&quot;"`, a `title`, and a web `src` with `&amp;` in its query
- **THEN** the image shows that `alt` and `title` decoded, and loads the URL with `&` in its query

#### Scenario: A wide image in a narrow preview
- **WHEN** an image with `width="1600" height="800"` is previewed in a narrower pane
- **THEN** it is scaled to the pane's width without changing its aspect ratio
