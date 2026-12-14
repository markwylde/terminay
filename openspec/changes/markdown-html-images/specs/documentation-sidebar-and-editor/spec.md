## ADDED Requirements

### Requirement: HTML images in Markdown open as images

The Document view SHALL open an HTML `<img>` tag in a Markdown document as an image, whether the tag is self-closing or open, has quoted or unquoted values, spans several lines, or stands alone on a line, inside a paragraph, inside formatting, or inside an HTML block. The image SHALL use the tag's `src`, `alt` and `title`, and a pixel `width` and `height`. Its `src` SHALL resolve exactly as a Markdown image's does. Other attributes SHALL NOT reach the editor's DOM.

#### Scenario: A self-closing tag with a width
- **WHEN** a user opens a `.md` file containing `<img src="docs/screenshot.png" width="400" />` in the Document view
- **THEN** the image renders 400 pixels wide, loaded from `docs/screenshot.png` relative to the document folder

#### Scenario: Open tags, unquoted values and several lines
- **WHEN** a document contains `<img src='./a.png' width=120>`, or an `<img>` tag whose attributes are on separate lines
- **THEN** the document opens without a parser error and each tag renders as an image

#### Scenario: Web, project-root and relative sources
- **WHEN** a document contains `<img src="https://example.com/badge.svg">`, `<img src="/docs/logo.png">` and `<img src="../logo.svg">`
- **THEN** the web image loads from its URL, the second resolves from the project root and the third from the document folder, as Markdown images do

#### Scenario: A tag that starts a line of text
- **WHEN** a line starts with `<img src="a.png" width=40>` and goes on with text or other tags, or such a line follows a line of text
- **THEN** the document opens without a parser error, and the image renders inside that paragraph

#### Scenario: A tag inside a paragraph, formatting or an HTML block
- **WHEN** a document contains `Made with <img src="logo.svg" height="20"> by us.`, `**bold <img src="a.png"> text**`, or a `<p align="center">` block with an `<img>` on its own line
- **THEN** each image renders in place, 20 pixels high where the tag says so

#### Scenario: Attributes the editor does not show
- **WHEN** a tag carries `class`, `style`, `align` or `onerror`
- **THEN** none of them is applied to the rendered image

#### Scenario: A tag in a line of other tags
- **WHEN** a line holds only HTML tags, one of them `<img>`, such as `<a href="x"><img src=b.svg></a>`
- **THEN** the document opens without a parser error and the image renders

#### Scenario: JSX expressions in an MDX document
- **WHEN** an `.mdx` document contains `<img src={logo} width={400} />`
- **THEN** it opens as raw markup and is saved with its expressions as written, not as an image

### Requirement: HTML images in Markdown save as written

When a document is saved, each `<img>` tag whose image the user did not change SHALL be written back exactly as it was read, with the formatting around it kept. When the user resizes or edits an image, only the attributes they changed SHALL be rewritten in its tag, with sizes in whole pixels. A tag in a line of other tags is saved as part of that JSX element, with its attribute values kept. A tag in code SHALL remain code.

#### Scenario: Saving keeps the tag as written
- **WHEN** a user edits other text in a document with `<img>` tags and the document is saved
- **THEN** the saved file holds every `<img>` tag exactly as it was read, including its attribute order, quoting, spacing and self-closing form

#### Scenario: Formatting around an inline image
- **WHEN** a document containing `**bold <img src="a.png"> text**` is saved after an edit elsewhere
- **THEN** the saved file still holds `**bold <img src="a.png"> text**`

#### Scenario: Resizing an image
- **WHEN** a user resizes an image read from `<img src='a.png' width=40 class=hero>` to 80 by 30 pixels
- **THEN** the saved tag is `<img src='a.png' width="80" class=hero height="30">`, and a resize to 80.4 by 30.6 pixels saves the same tag with `height="31"`

#### Scenario: A tag on the line after text
- **WHEN** a document containing `Intro line` followed on the next line by `<img src="a.png" width=40>` is saved after an edit elsewhere
- **THEN** the tag is saved unchanged in the same paragraph as `Intro line`, with no blank line added between them

#### Scenario: A tag in code
- **WHEN** `<img src="a.png">` appears in a fenced code block or inline code span
- **THEN** it is shown as code and saved unchanged
