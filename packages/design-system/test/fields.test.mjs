import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Choice, Field } from '../dist/fields.js';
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

const REASON = 'Access has not been granted yet. Allow access to choose one.';
const described = (markup) => {
	const id = /role="combobox"[^>]*aria-describedby="([^"]+)"|aria-describedby="([^"]+)"[^>]*role="combobox"/u.exec(markup);
	const name = id?.[1] ?? id?.[2];
	return name && new RegExp(`id="${name}"[^>]*>([^<]*)<`, 'u').exec(markup)?.[1];
};

// @covers design-system: A choice that cannot be used keeps its reason readable
test('a choice off for a reason shows it in place of its help, never as an error', () => {
	for (const error of [undefined, 'Choose one.']) {
		const markup = render({ off: REASON, help: 'Used to record.', error });
		assert.match(markup, /aria-disabled="true"/u);
		assert.equal(described(markup), REASON);
		assert.match(markup, /class="tds-help"/u);
		assert.doesNotMatch(markup, /Used to record|Choose one|tds-msg|role="alert"|aria-invalid/u);
	}
});

test('a choice off for a moment keeps its help, and an empty reason is not off', () => {
	const markup = render({ off: true, help: 'Used to record.' });
	assert.match(markup, /aria-disabled="true"/u);
	assert.equal(described(markup), 'Used to record.');
	assert.doesNotMatch(render({ off: '' }), /aria-disabled/u);
});

test('a choice that can be used keeps its error', () => {
	const markup = render({ error: 'Choose one.', help: 'Used to record.' });
	assert.match(markup, /aria-invalid="true"/u);
	assert.match(markup, /class="tds-msg" role="alert"/u);
	assert.equal(described(markup), 'Choose one.');
});

// @covers design-system: A field's note can hold the action that goes with it
test('an action sits in the note beside the words, outside the description', () => {
	const action = { label: 'Allow access', onClick() {}, busy: true };
	for (const props of [{ off: REASON }, { help: REASON }, { error: REASON }]) {
		const markup = render({ ...props, action });
		assert.match(markup, /class="tds-(?:help|msg)"[^>]*>.*<button[^>]*aria-busy="true"[^>]*>Allow access<\/button><\/div>/u);
		assert.equal(described(markup), REASON);
	}
	const field = renderToStaticMarkup(
		createElement(Field, { label: 'Language', value: '', onChange() {}, help: 'Two letters.', action }),
	);
	assert.match(field, /class="tds-help" data-action="">.*Two letters\..*Allow access<\/button>/u);
	assert.doesNotMatch(render({ action }), /Allow access/u);
});

test('retry is the action of an error, and gives way to one that is named', () => {
	const retry = () => {};
	assert.match(render({ error: 'Not saved.', retry }), />Try again<\/button>/u);
	assert.doesNotMatch(render({ help: 'Saved.', retry }), /Try again/u);
	const both = render({ error: 'Not saved.', retry, action: { label: 'Refresh', onClick() {} } });
	assert.match(both, />Refresh<\/button>/u);
	assert.doesNotMatch(both, /Try again/u);
});
