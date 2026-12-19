import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build, transform } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseAst } from 'vite';

/**
 * Every context menu is built the same way (issue #1339, rule 27). The shared
 * menu is drawn for real, with its portal drawn in place, and the two menus
 * the issue names are read from where they are defined.
 */

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.context-menu-order-'));
test.after(() => rm(testDirectory, { recursive: true, force: true }));

const outputPath = join(testDirectory, 'context-menu.cjs');
await build({
	entryPoints: ['src/components/ContextMenu.tsx'],
	outfile: outputPath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	jsx: 'automatic',
	external: ['react'],
	loader: { '.css': 'empty' },
	alias: { '@terminay/design-system': './packages/design-system/src/index.ts' },
	plugins: [
		{
			// Static rendering has no portals: draw the menu where it is asked for.
			name: 'portal-in-place',
			setup(bundle) {
				bundle.onResolve({ filter: /^react-dom$/ }, () => ({ path: 'react-dom', namespace: 'in-place' }));
				bundle.onLoad({ filter: /.*/, namespace: 'in-place' }, () => ({
					contents: 'export const createPortal = (node) => node; export const flushSync = (run) => run();',
				}));
			},
		},
	],
	logLevel: 'silent',
});
const { ContextMenu } = require(outputPath);
const h = React.createElement;

const container = { ownerDocument: { defaultView: { innerWidth: 1280, innerHeight: 800 } } };
const draw = (items, props = {}) =>
	renderToStaticMarkup(h(ContextMenu, { x: 10, y: 10, items, onClose() {}, portalContainer: container, ...props }));
/** The rows drawn, top to bottom: a label, or `---` for a line. */
const rows = (markup) =>
	[...markup.matchAll(/class="context-menu__(?:separator"|(?:label|heading)">([^<]*)<)/gu)].map((match) => match[1] ?? '---');
const item = (label, extra = {}) => ({ label, onClick() {}, ...extra });
const line = { label: '', separator: true };
const icon = h('svg');

/** The items written in a menu's list, in order, as `{ name: source text }`. */
async function definedItems(file, isList) {
	const written = await readFile(new URL(`../${file}`, import.meta.url), 'utf8');
	const { code } = await transform(written, { loader: 'tsx', jsx: 'automatic', target: 'esnext', charset: 'utf8' });
	const text = (node) => code.slice(node.start, node.end);
	/** Visits nodes in source order until `visit` returns true for one. */
	const walk = (node, visit) => {
		if (node === null || typeof node !== 'object') return;
		if (Array.isArray(node)) {
			for (const each of node) walk(each, visit);
			return;
		}
		if (typeof node.type === 'string' && visit(node) === true) return;
		for (const value of Object.values(node)) walk(value, visit);
	};
	const lists = [];
	walk(parseAst(code), (node) => isList(node, text) && lists.push(node) > 0);
	assert.equal(lists.length, 1, `${file} defines the menu once`);
	const items = [];
	walk(lists[0], (node) => {
		if (node.type !== 'ObjectExpression') return false;
		const fields = Object.fromEntries(
			node.properties
				.filter((property) => property.type === 'Property')
				.map((property) => [text(property.key), property.value.type === 'Literal' ? property.value.value : text(property.value)]),
		);
		if (!('label' in fields)) return false;
		items.push(fields);
		return true;
	});
	return items;
}
const labelled = (items, label) => {
	const found = items.find((each) => each.label === label);
	assert.ok(found, `the menu has ${label}`);
	return found;
};

// @covers design-system: Context menus are built one way
test('a destructive item given in the middle is drawn last, after a line', () => {
	assert.deepEqual(
		rows(draw([item('New terminal with profile…'), item('Close', { danger: true }), item('Open settings'), line, item('Move to project')])),
		['New terminal with profile…', 'Open settings', '---', 'Move to project', '---', 'Close'],
	);
});

// @covers design-system: Context menus are built one way
test('an item draws its shortcut after its label', () => {
	assert.match(draw([item('Copy', { shortcut: 'Ctrl+Shift+C' })]), /Copy<\/span><span class="context-menu__shortcut">Ctrl\+Shift\+C<\/span>/u);
});

// @covers design-system: Context menus are built one way
test('an item that opens another menu ends in a mark and is announced so', () => {
	const markup = draw([item('Move to project', { submenu: true })]);
	assert.match(markup, /<button[^>]*aria-haspopup="menu"/u);
	assert.match(markup, /Move to project<\/span><span class="context-menu__submenu"[^>]*><svg/u);
});

// @covers terminal-workspace: Terminal tab context menu
test('an item that cannot be chosen keeps its mark and its shortcut', () => {
	const move = draw([item('Move to project', { submenu: true, disabled: true })]);
	assert.match(move, /<button[^>]*aria-haspopup="menu"[^>]*disabled=""/u);
	assert.match(move, /class="context-menu__submenu"/u);
	const copy = draw([item('Copy', { icon, shortcut: 'Ctrl+Shift+C', disabled: true })]);
	assert.match(copy, /disabled=""[^>]*><span class="context-menu__icon"><svg/u);
	assert.match(copy, /class="context-menu__shortcut"/u);
});

// @covers design-system: Context menus are built one way
test('one icon gives every item the same icon slot, and none gives no slot', () => {
	const slots = (markup) => markup.match(/class="context-menu__icon"/gu)?.length ?? 0;
	assert.equal(slots(draw([item('Copy', { icon }), item('Paste')])), 2);
	assert.equal(slots(draw([item('Copy'), item('Paste')])), 0);
});

const tabMenu = () =>
	definedItems(
		'src/components/TerminalTab.tsx',
		(node, text) => node.type === 'VariableDeclarator' && text(node.id) === 'contextMenuItems',
	);

// @covers terminal-workspace: Terminal tab context menu
test('the terminal tab menu lists Close last after a line, as its only destructive item', async () => {
	const items = await tabMenu();
	assert.deepEqual(items.slice(-2).map((each) => each.separator ?? each.label), [true, 'Close']);
	assert.deepEqual(items.filter((each) => each.danger).map((each) => each.label), ['Close']);
});

// @covers terminal-workspace: Terminal tab context menu
test('Move to project and Move to folder say they open another menu', async () => {
	const items = await tabMenu();
	for (const label of ['Move to project', 'Move to folder']) {
		assert.equal(labelled(items, label).submenu, true, `${label} has a submenu mark`);
	}
});

/** The items of the menu `TerminalPanel` draws from this state. */
const panelMenu = (state) =>
	definedItems(
		'src/components/TerminalPanel.tsx',
		(node, text) =>
			node.type === 'CallExpression' &&
			node.arguments[0]?.name === 'ContextMenu' &&
			text(node.arguments[1]).includes(`x: ${state}.x`),
	);

// @covers terminal-workspace: Terminal context menu
test('every item of the terminal menu and of the link menu has an icon', async () => {
	for (const each of [...(await panelMenu('terminalContextMenu')), ...(await panelMenu('touchLinkMenu'))]) assert.ok(each.icon, `${each.label} has an icon`);
});

// @covers terminal-workspace: Terminal context menu
test('Copy and Paste in the terminal menu show a shortcut', async () => {
	const items = await panelMenu('terminalContextMenu');
	for (const label of ['Copy', 'Paste']) assert.ok(labelled(items, label).shortcut, `${label} has a shortcut`);
});
