import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CardGrid, CollectionBar, CollectionCard, GroupHead, QuickFilters, ViewSwitch } from '../dist/collection.js';

const Icon = () => h('svg');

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

test('a collection bar draws no filter row when it has nothing to filter', () => {
	const bare = renderToStaticMarkup(h(CollectionBar, { search: h('search') }));
	assert.doesNotMatch(bare, /tds-coll-filters/);
	const full = renderToStaticMarkup(h(CollectionBar, { search: h('search'), menus: h('button', null, 'Sort') }));
	assert.match(full, /tds-coll-filters/);
});

test('quick filters say their count apart from their name', () => {
	const html = renderToStaticMarkup(
		h(QuickFilters, {
			label: 'Status',
			value: ['working'],
			onToggle: () => {},
			options: [
				{ value: 'working', label: 'Working', count: 2 },
				{ value: 'done', label: 'Done' },
			],
		}),
	);
	assert.match(html, /aria-pressed="true"[^>]*>Working<span class="tds-filter-count"> 2<\/span>/);
	assert.match(html, /aria-pressed="false"[^>]*>Done<\/button>/);
});

test('a group heading is a heading whose fold control reports its state', () => {
	const html = renderToStaticMarkup(h(GroupHead, { name: 'terminay', kind: 'Repo', count: 3, expanded: false, onFold: () => {} }));
	assert.match(html, /^<h3 class="tds-group-head"/);
	assert.match(html, /aria-expanded="false"/);
});

test("a card's own controls sit outside its press", () => {
	const html = renderToStaticMarkup(
		h(CardGrid, { label: 'Bots' }, h(CollectionCard, { title: 'Bird', onPress: () => {}, controls: h('button', null, 'Chat') })),
	);
	assert.match(html, /^<ul class="tds-card-grid" aria-label="Bots"><li/);
	const press = html.match(/<button[^>]*tds-coll-card-press[^>]*>.*?<\/button>/)[0];
	assert.doesNotMatch(press, /Chat/);
	assert.match(html, /tds-coll-card-controls"><button>Chat<\/button>/);
});
