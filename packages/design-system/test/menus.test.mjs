import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { filterMenuItems, MenuButton, menuSearches } from '../dist/menus.js';
import { DesignRoot } from '../dist/root.js';

// Verifies design-system: "A menu can grow out of any button, and a long one
// searches". It becomes a @covers line when the change is archived.

const nothing = () => {};
const item = (label, extra = {}) => ({
	id: label,
	label,
	onSelect: nothing,
	...extra,
});
const items = [
	item('System default', { group: 'System default' }),
	item('Bash', {
		detail: "Your account's shell",
		group: 'Discovered on this server',
	}),
	item('dash', {
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
	}),
	item('Zsh', {
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
	}),
	item('fish', {
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
	}),
	item('tcsh', {
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
	}),
	item('ksh', {
		detail: 'Found in /etc/shells',
		group: 'Discovered on this server',
	}),
	item('Work', { group: 'Custom profiles' }),
];

test('a menu of more than seven items searches, and one of seven does not', () => {
	assert.equal(menuSearches(items), true);
	assert.equal(menuSearches(items.slice(0, 7)), false);
});

test('a menu search matches anywhere in the label, detail or group, ignoring case', () => {
	assert.deepEqual(
		filterMenuItems(items, 'SH').map((found) => found.label),
		['Bash', 'dash', 'Zsh', 'fish', 'tcsh', 'ksh'],
	);
	assert.deepEqual(
		filterMenuItems(items, "account's").map((found) => found.label),
		['Bash'],
	);
	assert.deepEqual(
		filterMenuItems(items, 'custom').map((found) => found.label),
		['Work'],
	);
	assert.equal(filterMenuItems(items, '  ').length, items.length);
	assert.deepEqual(filterMenuItems(items, 'nothing like it'), []);
});

test('a menu button is closed until pressed, and says it opens a menu', () => {
	const markup = renderToStaticMarkup(
		createElement(
			DesignRoot,
			null,
			createElement(MenuButton, { label: 'Profiles', items }),
		),
	);
	assert.match(markup, /aria-haspopup="menu"/u);
	assert.match(markup, /aria-expanded="false"/u);
	assert.doesNotMatch(markup, /role="menu"/u);
});
