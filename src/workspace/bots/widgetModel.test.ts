import assert from 'node:assert/strict';
import test from 'node:test';
import { fakeParser } from './fakeHtmlParser.ts';
import { widgetParts } from './widgetModel.ts';

const parts = (widget: string) => widgetParts(widget, fakeParser);

// @covers bot-live-messages: A widget is formatted, never run
test('hostile markup leaves only its words', () => {
	assert.deepEqual(
		parts(
			'<script>alert(1)</script><style>p{}</style><iframe src="https://x.test">in</iframe><img src="x" onerror="alert(1)"><svg><a href="https://x.test">s</a></svg><p style="color:red" onclick="alert(1)">Hi <a href="javascript:alert(1)">there</a></p>',
		),
		[{ kind: 'tag', tag: 'p', children: ['Hi ', 'there'] }],
	);
});

// @covers bot-live-messages: A widget is formatted, never run
test('known elements are kept, and an unknown one gives way to its contents', () => {
	assert.deepEqual(
		parts(
			'<section><b>A</b><br><span data-tone="warn">w</span><span data-tone="red">r</span><a href="https://git.test/pr/5">PR</a></section>',
		),
		[
			{ kind: 'tag', tag: 'b', children: ['A'] },
			{ kind: 'break' },
			{ kind: 'span', tone: 'warn', children: ['w'] },
			{ kind: 'span', children: ['r'] },
			{ kind: 'link', href: 'https://git.test/pr/5', children: ['PR'] },
		],
	);
});

// @covers bot-live-messages: A widget is formatted, never run
test('progress is kept within its range, and a widget that shows nothing has no parts', () => {
	assert.deepEqual(parts('<progress value="9" max="6"></progress>'), [
		{ kind: 'progress', value: 6, max: 6 },
	]);
	for (const empty of ['', '<p> </p>', '<script>x</script>', '<progress></progress>', '<input type="text">'])
		assert.deepEqual(parts(empty), [], empty);
});

// @covers bot-live-messages: A widget shows progress at a glance
test('a list whose every item begins with a checkbox is a checklist', () => {
	assert.deepEqual(
		parts(
			'<ul> <li><input type="checkbox" checked> One</li> <li><label><input type="checkbox"> Two</label></li></ul>',
		),
		[
			{
				kind: 'checklist',
				items: [
					{ done: true, children: [' One'] },
					{ done: false, children: [' Two'] },
				],
			},
		],
	);
	const [mixed] = parts('<ul><li><input type="checkbox"> One</li><li>Two</li></ul>');
	assert.equal(typeof mixed === 'object' && mixed.kind, 'tag');
});
