import assert from 'node:assert/strict';
import test from 'node:test';
import {
	botMarkdownAttachmentTarget,
	renderBotMarkdown,
} from './botMarkdown.ts';

// Attachment images and container Markdown previews share one class, so one
// rule bounds every inline transcript image.
test('attachment and container images share the bounded inline image class', () => {
	const images = new Map([
		['bot-attachment:0123456789abcdef01234567', 'blob:attachment'],
		['/tmp/shot.png', 'blob:container'],
	]);
	const html = renderBotMarkdown(
		'![a.png](bot-attachment:0123456789abcdef01234567)\n\n![shot](/tmp/shot.png)',
		images,
	);
	assert.match(
		html,
		/<span class="bots-inline-image__box"><img src="blob:attachment" alt="a.png" class="bots-inline-image" \/><\/span>/,
	);
	assert.match(
		html,
		/<span class="bots-inline-image__box"><img src="blob:container" alt="shot" class="bots-inline-image" \/><\/span>/,
	);
});

// @covers bot-message-log: Communication UI
test("where Chat can open a preview, a message's own image is a button and a container image is not", () => {
	const images = new Map([
		['bot-attachment:0123456789abcdef01234567', 'blob:attachment'],
		['/tmp/shot.png', 'blob:container'],
	]);
	const text =
		'![chart.png](bot-attachment:0123456789abcdef01234567)\n\n![shot](/tmp/shot.png)';
	const html = renderBotMarkdown(text, images, { openAttachments: true });
	assert.match(
		html,
		/<span class="bots-inline-image__box"><img src="blob:attachment" alt="chart.png" class="bots-inline-image" data-terminay-bot-attachment="0123456789abcdef01234567" role="button" tabindex="0" aria-label="Preview chart.png" \/><\/span>/,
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
