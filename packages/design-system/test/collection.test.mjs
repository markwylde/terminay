import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CardGrid, CollectionBar, CollectionCard, CollectionCount, FilterMenu, GroupHead, ViewSwitch } from '../dist/collection.js';

const Icon = () => h('svg');

// @covers design-system: Collection parts are shared
// @covers collection-pages: One view vocabulary
test('a view switch marks the shown view pressed, and is not drawn for one view', () => {
	const two = renderToStaticMarkup(
		h(ViewSwitch, {
			value: 'list',
			onChange: () => {},
			options: [
				{ value: 'grid', label: 'Grid', icon: Icon },
				{ value: 'list', label: 'List', icon: Icon },
			],
		}),
	);
	assert.match(two, /aria-label="View"/);
	assert.match(two, /aria-pressed="false"[^>]*>.*?Grid/);
	assert.match(two, /aria-pressed="true"[^>]*>.*?List/);
	const one = renderToStaticMarkup(
		h(ViewSwitch, { value: 'list', onChange: () => {}, options: [{ value: 'list', label: 'List', icon: Icon }] }),
	);
	assert.equal(one, '');
});

// @covers design-system: Collection parts are shared
// @covers collection-pages: Collection pages share one frame
test('a collection bar is drawn only while search is open or a filter is on', () => {
	assert.equal(renderToStaticMarkup(h(CollectionBar, {})), '');
	const searching = renderToStaticMarkup(h(CollectionBar, { search: h('search') }));
	assert.match(searching, /tds-coll-find/);
	assert.doesNotMatch(searching, /tds-coll-chips/);
	const one = renderToStaticMarkup(
		h(CollectionBar, { chips: [{ id: 'w', label: 'Working', onRemove: () => {} }], onClear: () => {} }),
	);
	assert.match(one, /aria-label="Remove filter: Working"/);
	assert.doesNotMatch(one, /Clear/);
	const two = renderToStaticMarkup(
		h(CollectionBar, {
			chips: [
				{ id: 'w', label: 'Working', onRemove: () => {} },
				{ id: 'd', label: 'Done', onRemove: () => {} },
			],
			onClear: () => {},
		}),
	);
	assert.match(two, /tds-chip-clear[^>]*>Clear</);
});

// @covers design-system: Collection parts are shared
// @covers collection-pages: Filter narrows, and shows what it narrowed
test('the Filter button says how many filters are on', () => {
	const groups = (value) => [
		{ id: 'status', label: 'Status', value, onToggle: () => {}, options: [{ value: 'working', label: 'Working', count: 2 }] },
	];
	assert.doesNotMatch(renderToStaticMarkup(h(FilterMenu, { groups: groups([]) })), /tds-filter-on/);
	assert.match(renderToStaticMarkup(h(FilterMenu, { groups: groups(['working']) })), /tds-filter-on">1</);
});

// @covers design-system: Collection parts are shared
// @covers collection-pages: The header names what needs the user
test("a collection's count names what needs the reader as a link", () => {
	assert.equal(renderToStaticMarkup(h(CollectionCount, { total: 3 })), '3');
	const html = renderToStaticMarkup(h(CollectionCount, { total: 3, alert: { label: '1 needs you', onPress: () => {} } }));
	assert.match(html, /<button type="button" class="tds-hd-alert">1 needs you<\/button>/);
});

// @covers design-system: Collection parts are shared
// @covers collection-pages: Folding groups share one heading
test('a group heading is a heading whose fold control reports its state', () => {
	const html = renderToStaticMarkup(h(GroupHead, { name: 'terminay', kind: 'Repo', count: 3, expanded: false, onFold: () => {} }));
	assert.match(html, /^<h3 class="tds-group-head"/);
	assert.match(html, /aria-expanded="false"/);
});

// @covers design-system: A collection card keeps its own controls apart
test("a card's own controls sit outside its press", () => {
	const html = renderToStaticMarkup(
		h(CardGrid, { label: 'Bots' }, h(CollectionCard, { title: 'Bird', onPress: () => {}, controls: h('button', null, 'Chat') })),
	);
	assert.match(html, /^<ul class="tds-card-grid" aria-label="Bots"><li/);
	const press = html.match(/<button[^>]*tds-coll-card-press[^>]*>.*?<\/button>/)[0];
	assert.doesNotMatch(press, /Chat/);
	assert.match(html, /tds-coll-card-controls"><button>Chat<\/button>/);
});
