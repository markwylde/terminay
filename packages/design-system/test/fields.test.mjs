import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Choice } from '../dist/fields.js';
import { DesignRoot } from '../dist/root.js';

const options = [
	{ value: 'Enter', label: 'Enter', mark: createElement('i', null, 'E') },
	{ value: 'Tab', label: 'Tab' },
];
const render = (props) =>
	renderToStaticMarkup(
		createElement(
			DesignRoot,
			null,
			createElement(Choice, { label: 'Key to press', value: 'Enter', options, onChange() {}, ...props }),
		),
	);

test('a choice shows its label and its value in a box', () => {
	const markup = render({});
	assert.match(markup, /class="tds-choice-label"[^>]*>Key to press</u);
	assert.match(markup, /role="combobox"[^>]*class="tds-choice-box tds-joined"|class="tds-choice-box tds-joined"[^>]*role="combobox"/u);
	assert.match(markup, /data-value="Enter"/u);
});

test('a bare choice is only its box, and its label is spoken', () => {
	const markup = render({ bare: true });
	assert.doesNotMatch(markup, /tds-choice-label|tds-choice-field/u);
	assert.match(markup, /<button[^>]*aria-label="Key to press"/u);
	assert.match(markup, /<button[^>]*role="combobox"/u);
	assert.match(markup, /<span class="tds-cut">Enter<\/span>/u);
});

test('a bare choice of marks shows the mark without its words', () => {
	const markup = render({ bare: 'mark' });
	assert.match(markup, /data-bare="mark"/u);
	assert.match(markup, /<span class="tds-slot"><i>E<\/i><\/span>/u);
	assert.doesNotMatch(markup, /tds-cut/u);
	// With nothing chosen the slot stays, so the box keeps its width.
	assert.match(render({ bare: 'mark', value: 'Tab' }), /<span class="tds-slot"><\/span>/u);
});
