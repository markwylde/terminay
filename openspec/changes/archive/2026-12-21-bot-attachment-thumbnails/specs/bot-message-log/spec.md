## ADDED Requirements

### Requirement: Image attachments show as fixed-size thumbnails
An image attachment on a user or bot message SHALL show as a thumbnail whose longer side is 100px, scaled up or down to the nearest whole pixel, never stretched or cropped. A side too thin to press SHALL be as long as the smallest press target, with the image inside at its own shape. The size SHALL NOT follow the window, the transcript, the composer or content zoom. While its size is not yet known, a 100px square SHALL hold its place. One message's thumbnails SHALL share a line and wrap inside the message. This applies in Chat, in a thread panel and while a message is being sent.

#### Scenario: Landscape, portrait and square images
- **WHEN** messages carry images of 1200 by 800, 800 by 1200 and 640 by 640 pixels
- **THEN** they show 100px wide and 67px tall, 67px wide and 100px tall, and 100px by 100px

#### Scenario: Tiny and huge images
- **WHEN** messages carry images of 16 by 16 and 5000 by 3000 pixels
- **THEN** they show 100px by 100px, and 100px wide and 60px tall

#### Scenario: Very long strip
- **WHEN** a message carries an image of 3000 by 100 pixels
- **THEN** for a mouse its thumbnail is 100px wide and 32px tall, with the image inside it neither stretched nor cropped

#### Scenario: Very tall ribbon
- **WHEN** a message carries an image of 100 by 3000 pixels
- **THEN** for a mouse its thumbnail is 32px wide and 100px tall, with the image inside it neither stretched nor cropped

#### Scenario: Bot posts an image attachment
- **WHEN** a bot message carries an image attachment of 1000 by 500 pixels
- **THEN** it shows 100px wide and 50px tall

#### Scenario: Thread panel
- **WHEN** a message with an image attachment is shown in a thread panel
- **THEN** its thumbnail has the size it has in Chat

#### Scenario: Content zoom
- **WHEN** the user zooms the content in while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Window is resized
- **WHEN** the window is made shorter or taller while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Composer grows
- **WHEN** a multi-line draft makes the composer taller while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Several images in one message
- **WHEN** a message carries four images and the transcript is wide enough for them
- **THEN** the four thumbnails sit on one line

#### Scenario: Images wrap in a narrow window
- **WHEN** a message carries four images in a window 390px wide
- **THEN** the thumbnails continue on a further line, and none passes the message's edge

#### Scenario: Message being sent
- **WHEN** a message with an image is marked as sending and is then stored
- **THEN** the image has the same size before and after

#### Scenario: Image still loading
- **WHEN** a stored message's image has not been read yet
- **THEN** a 100px square stands where its thumbnail will be, named as loading

#### Scenario: Names that look like Markdown
- **WHEN** a message carries two images whose names each hold a backtick
- **THEN** both thumbnails show, each under its own name

#### Scenario: Opening a thumbnail
- **WHEN** the user activates a thumbnail
- **THEN** the image opens in a preview tab at more than its thumbnail size

## MODIFIED Requirements

### Requirement: Inline transcript images are bounded by their transcript
An image that a bot message's Markdown names by a path in the bot's container SHALL be no taller than 40% of the visible content height of the transcript area that contains it, excluding that area's padding, and no wider than its content width. It SHALL keep its aspect ratio, never stretched or cropped, and SHALL show at its natural size within both bounds. The bound SHALL follow the area as its size changes, in Chat and in a thread panel.

#### Scenario: Bot posts a large image
- **WHEN** a bot message's Markdown names a container image whose natural height is greater than the Chat transcript's visible height
- **THEN** the image is shown no taller than 40% of that visible height, with its natural aspect ratio

#### Scenario: Tall image
- **WHEN** a bot message's Markdown names a container image that is much taller than it is wide
- **THEN** the image is shown no taller than 40% of the transcript's visible height, its width reduced in proportion, and it is not cropped

#### Scenario: Wide image
- **WHEN** a bot message's Markdown names a container image that is wider than the transcript's content width
- **THEN** the image is shown no wider than the content width, its height reduced in proportion, and no taller than 40% of the transcript's visible height

#### Scenario: Small image
- **WHEN** a bot message's Markdown names a container image smaller than both bounds
- **THEN** the image is shown at its natural size

#### Scenario: Window is resized
- **WHEN** the window is made shorter or taller while a container image is shown in Chat
- **THEN** the image's displayed height stays within 40% of the transcript's new visible height, with its natural aspect ratio

#### Scenario: Transcript shrinks inside a fixed window
- **WHEN** the composer grows with a multi-line draft, making the Chat transcript shorter while the window size is unchanged
- **THEN** a container image's displayed height stays within 40% of the transcript's new visible height

#### Scenario: Thread panel
- **WHEN** a container image is shown in a thread panel
- **THEN** it is no taller than 40% of that panel's visible transcript height

## REMOVED Requirements

### Requirement: Every inline transcript image shares the bound
**Reason**: Image attachments show as fixed-size thumbnails, so only container images in Markdown keep the bound, and Inline transcript images are bounded by their transcript states where it applies.
**Migration**: None. The images themselves are unchanged.
