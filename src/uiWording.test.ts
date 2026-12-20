import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript-api';
import { appCommandMetadata } from './keyboardShortcuts.ts';
import { terminalSettingsCategories } from './terminalSettings.ts';
import { HOME_SECTION_LABELS } from './workspace/homeSection.ts';

const root = new URL('..', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const parse = (path: string, text = read(path)) =>
	ts.createSourceFile(
		path,
		text,
		ts.ScriptTarget.Latest,
		true,
		path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
	);

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
	visit(node);
	ts.forEachChild(node, (child) => walk(child, visit));
}

const propertyName = (node: ts.Node): string | undefined =>
	ts.isPropertyAssignment(node) && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name))
		? node.name.text
		: undefined;

/** Search words keep both spellings, so either finds the command. */
function isSearchWords(node: ts.Node): boolean {
	for (let at: ts.Node | undefined = node; at !== undefined; at = at.parent) {
		const name = propertyName(at);
		if (name === 'searchText' || name === 'keywords') return true;
	}
	return false;
}

/** Every piece of written text in a file: strings, template parts and JSX text. */
function copyIn(source: ts.SourceFile): Array<{ line: number; text: string }> {
	const found: Array<{ line: number; text: string }> = [];
	walk(source, (node) => {
		if (
			!ts.isStringLiteralLike(node) &&
			!ts.isJsxText(node) &&
			!ts.isTemplateHead(node) &&
			!ts.isTemplateMiddleOrTemplateTail(node)
		)
			return;
		if (isSearchWords(node)) return;
		const text = node.text.replace(/\s+/gu, ' ').trim();
		// Words only: an identifier, a selector, HTML or a query is not copy.
		if (!/\s|^[A-Z][a-z]+$/u.test(text) || /[{}[\]<>]/u.test(text)) return;
		const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
		found.push({ line, text });
	});
	return found;
}

/** The product's own TypeScript, without tests, types, generated or built files. */
function sourceFiles(directory: string): string[] {
	return readdirSync(new URL(`${directory}/`, root), { withFileTypes: true }).flatMap((entry) => {
		const path = `${directory}/${entry.name}`;
		if (entry.isDirectory())
			return /^(node_modules|dist.*|build|test|tests|\..*)$/u.test(entry.name) ? [] : sourceFiles(path);
		return /\.tsx?$/u.test(path) && !/\.test\.|\.d\.ts$|generated/u.test(path) ? [path] : [];
	});
}

// @covers design-system: Interface text uses one spelling of colour
test('interface text spells it colour', () => {
	const files = ['src', 'electron', 'apps', 'packages', 'extensions'].flatMap(sourceFiles);
	assert.ok(files.length > 500, 'the scan must see the product source');
	const wrong = files.flatMap((path) => {
		const text = read(path);
		if (!/\bcolor/iu.test(text)) return [];
		return copyIn(parse(path, text))
			.filter(({ text: copy }) =>
				// Not a style property or part of a class name, but "16-color" is.
				/(?<!\w|[a-z]-)color(s|ed|ing|ful)?(?!\w|-[a-z]|:\S)/iu.test(
					copy
						// Emoji font names, and tool parameters named `color`.
						.replace(/\bColor Emoji\b/gu, '')
						.replace(/\bicon, color, (?=note|root)/gu, '')
						.replace(/\bcolor \(a colour;/gu, ''),
				),
			)
			.map(({ line, text: copy }) => `${path}:${line}: ${copy}`);
	});
	assert.deepEqual(wrong, []);
});

/** The page each command goes to, by the name that page gives itself. */
const settingsPage = (id: string) => {
	const section = terminalSettingsCategories.find((entry) => entry.id === id);
	assert.ok(section, `Settings has a ${id} category`);
	return section.label;
};
const COMMAND_PAGES: Readonly<Record<string, string>> = {
	'show-dashboard': HOME_SECTION_LABELS.tabs,
	'show-workflows': HOME_SECTION_LABELS.workflows,
	'open-recordings': HOME_SECTION_LABELS.recordings,
	'open-settings': 'Settings',
	'open-macros': 'Macros',
	'open-performance-log': 'Performance log',
	'open-remote-control': settingsPage('remote'),
	'open-extensions': 'Extensions',
	'open-import-export': 'Import & export',
};
const showTitle = (page: string) => `Show ${page.charAt(0).toLowerCase()}${page.slice(1)}`;

/** The Command bar's built-in items, as App.tsx writes them. */
function commandBarItems(): Array<{ id: string; title: string; command?: string }> {
	const items: Array<{ id: string; title: string; command?: string }> = [];
	walk(parse('src/App.tsx'), (node) => {
		if (!ts.isObjectLiteralExpression(node)) return;
		const value = (name: string) => {
			const found = node.properties.find((entry) => propertyName(entry) === name);
			return found !== undefined &&
				ts.isPropertyAssignment(found) &&
				ts.isStringLiteralLike(found.initializer)
				? found.initializer.text
				: undefined;
		};
		const id = value('id');
		const title = value('title');
		if (id === undefined || title === undefined) return;
		if (!node.properties.some((entry) => propertyName(entry) === 'searchText')) return;
		// The command whose shortcut the item shows is the command it runs.
		const label = node.properties.find((entry) => propertyName(entry) === 'shortcutLabel');
		const command =
			label !== undefined &&
			ts.isPropertyAssignment(label) &&
			ts.isCallExpression(label.initializer) &&
			label.initializer.arguments[1] !== undefined &&
			ts.isStringLiteral(label.initializer.arguments[1])
				? label.initializer.arguments[1].text
				: undefined;
		items.push({ id, title, ...(command === undefined ? {} : { command }) });
	});
	return items;
}

// @covers settings-shortcuts-and-desktop-integration: Commands that open a page are named after it
test('a command that opens a page is Show and the name of that page, in Shortcuts and the Command bar', () => {
	const shortcuts = appCommandMetadata.map(({ command, title }) => ({ id: command as string, title }));
	const bar = commandBarItems();
	for (const id of Object.keys(COMMAND_PAGES))
		if (id !== 'open-performance-log')
			assert.ok(bar.some((item) => item.id === id), `the Command bar offers ${id}`);
	const misnamed = [
		...shortcuts.map((item) => ({ ...item, where: 'Shortcuts' })),
		...bar.map((item) => ({ ...item, where: 'Command bar' })),
	].flatMap(({ id, title, where }) => {
		const page = COMMAND_PAGES[id];
		return page === undefined || title === showTitle(page)
			? []
			: [`${where}: ${id} is "${title}", not "${showTitle(page)}"`];
	});
	assert.deepEqual(misnamed, []);
});

// @covers settings-shortcuts-and-desktop-integration: A command has one name
test('a command has the same name in the Command bar as in Shortcuts', () => {
	const names = new Map<string, string>(appCommandMetadata.map(({ command, title }) => [command, title]));
	const listed = commandBarItems().filter(({ command }) => command !== undefined);
	assert.ok(listed.length > 15, 'the Command bar lists its commands');
	assert.deepEqual(
		listed
			.filter(({ command, title }) => names.get(command as string) !== title)
			.map(({ command, title }) => `${command} is "${title}" in the Command bar, "${names.get(command as string)}" in Shortcuts`),
		[],
	);
});

// @covers workspace-dashboard: Tabs section is the workspace dashboard
// @covers settings-shortcuts-and-desktop-integration: Show tabs command
test('nothing calls the Tabs page a dashboard', () => {
	const named = ['src/App.tsx', 'src/keyboardShortcuts.ts', 'src/web/ConnectedWebRendererWorkspace.tsx', 'src/workspace/WorkspaceDashboard.tsx', 'electron/main.ts'].flatMap((path) => {
		const found: string[] = [];
		walk(parse(path), (node) => {
			const name = ts.isJsxAttribute(node) ? node.name.getText() : propertyName(node);
			if (!name || !['title', 'label', 'description', 'aria-label', 'hint', 'placeholder'].includes(name)) return;
			const { initializer } = node as ts.PropertyAssignment | ts.JsxAttribute;
			if (initializer !== undefined && ts.isStringLiteralLike(initializer) && /dashboard/iu.test(initializer.text))
				found.push(`${path}: ${name} "${initializer.text}"`);
		});
		return found;
	});
	assert.deepEqual(named, []);
});

// @covers settings-shortcuts-and-desktop-integration: A command with no shortcut says Not set
test('a shortcut with no key is drawn as Not set', () => {
	const words: string[] = [];
	walk(parse('src/components/SettingsWindow.tsx'), (node) => {
		if (
			ts.isVariableDeclaration(node) &&
			ts.isIdentifier(node.name) &&
			node.name.text === 'displayValue' &&
			node.initializer !== undefined &&
			ts.isConditionalExpression(node.initializer) &&
			ts.isStringLiteral(node.initializer.whenFalse)
		)
			words.push(node.initializer.whenFalse.text);
	});
	assert.deepEqual(words, ['Not set']);
});
