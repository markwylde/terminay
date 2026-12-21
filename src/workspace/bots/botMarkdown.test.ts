import assert from 'node:assert/strict';
import test from 'node:test';
import {
	attachmentImagesMarkdown,
	type BotImage,
	botMarkdownAttachmentTarget,
	renderBotMarkdown,
} from './botMarkdown.ts';

const THUMBNAIL = { url: 'blob:attachment', thumbnail: { width: 100, height: 67 } };

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test('an attachment is a thumbnail with its own size, and a container image is bounded by its transcript', () => {
	const images = new Map<string, BotImage>([
		['bot-attachment:0123456789abcdef01234567', THUMBNAIL],
		['/tmp/shot.png', { url: 'blob:container' }],
	]);
	const html = renderBotMarkdown(
		'![a.png](bot-attachment:0123456789abcdef01234567)\n\n![shot](/tmp/shot.png)',
		images,
	);
	assert.match(
		html,
		/<img src="blob:attachment" alt="a.png" class="bots-thumb" width="100" height="67" \/>/,
	);
	assert.match(
		html,
		/<span class="bots-inline-image__box"><img src="blob:container" alt="shot" class="bots-inline-image" \/><\/span>/,
	);
});

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test("a message's images are one paragraph, so they share a line", () => {
	const ids = ['a', 'b', 'c'].map((letter) => letter.repeat(24));
	const html = renderBotMarkdown(
		attachmentImagesMarkdown(ids.map((id) => ({ id, name: `[${id[0]}].png` }))),
		new Map(ids.map((id) => [`bot-attachment:${id}`, THUMBNAIL])),
	);
	assert.equal(html.match(/<p>/g)?.length, 1);
	assert.equal(html.match(/class="bots-thumb"/g)?.length, 3);
	assert.match(html, /alt="a.png"/);
	assert.equal(attachmentImagesMarkdown([]), '');
});

// @covers bot-message-log: Communication UI
test("where Chat can open a preview, a message's own image is a button and a container image is not", () => {
	const images = new Map<string, BotImage>([
		['bot-attachment:0123456789abcdef01234567', THUMBNAIL],
		['/tmp/shot.png', { url: 'blob:container' }],
	]);
	const text =
		'![chart.png](bot-attachment:0123456789abcdef01234567)\n\n![shot](/tmp/shot.png)';
	const html = renderBotMarkdown(text, images, { openAttachments: true });
	assert.match(
		html,
		/<img src="blob:attachment" alt="chart.png" class="bots-thumb" width="100" height="67" data-terminay-bot-attachment="0123456789abcdef01234567" role="button" tabindex="0" aria-label="Preview chart.png" \/>/,
	);
	assert.match(
		html,
		/<span class="bots-inline-image__box"><img src="blob:container" alt="shot" class="bots-inline-image" \/><\/span>/,
	);
	assert.doesNotMatch(
		renderBotMarkdown(text, images),
		/data-terminay-bot-attachment/,
	);

	const image = {
		closest: (selector: string) =>
			selector === 'img[data-terminay-bot-attachment]' ? image : null,
		getAttribute: (name: string) =>
			name === 'alt' ? 'chart.png' : '0123456789abcdef01234567',
	};
	if (globalThis.Element === undefined)
		Object.assign(globalThis, { Element: class {} });
	Object.setPrototypeOf(image, globalThis.Element.prototype);
	assert.deepEqual(botMarkdownAttachmentTarget(image as never), {
		id: '0123456789abcdef01234567',
		name: 'chart.png',
	});
	assert.equal(botMarkdownAttachmentTarget(null), undefined);
});
