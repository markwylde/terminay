import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const repository = new URL('../../../', import.meta.url);
const read = (path, base = root) => readFileSync(new URL(path, base), 'utf8');

const rules = readdirSync(new URL('rules/', root))
	.sort()
	.flatMap((file) =>
		[...read(`rules/${file}`).matchAll(/^## (\d+)\. (.*)\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map(
			([, number, title, body]) => ({ number: Number(number), title, body, file }),
		),
	);

// @covers design-system: Searching lives in the Command Bar
test('there are 65 rules, numbered in order, each with a do, a don\'t and a check', () => {
	assert.deepEqual(
		rules.map((rule) => rule.number),
		Array.from({ length: 65 }, (_, index) => index + 1),
	);
	for (const rule of rules) {
		assert.match(rule.body, /^- \*\*Do:\*\* \S/m, `rule ${rule.number} has no do`);
		assert.match(rule.body, /^- \*\*Don't:\*\* \S/m, `rule ${rule.number} has no don't`);
		assert.match(rule.body, /^- \*\*Checked by:\*\* (component|test|lint|review)$/m, `rule ${rule.number} has no check`);
	}
});

// @covers design-system: Rules are written once for people and agents
test('the rules and the visual guide agree on every number and title', () => {
	const guide = read('kitchen-sink/public/guide.html');
	const drawn = [...guide.matchAll(/<h2><span class="num">(\d+)<\/span>(.*?)<\/h2>/g)].map(
		([, number, title]) => `${number}. ${title.replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&')}`,
	);
	assert.deepEqual(
		rules.map((rule) => `${rule.number}. ${rule.title}`),
		drawn,
	);
});

// @covers design-system: Notifications have a written rule
test('rule 65 lists every category the notification row accepts, with its icon', () => {
	const rule = rules.find((each) => each.number === 65);
	const written = [...rule.body.matchAll(/^\| `([a-z]+)` \|[^|]*\| `(\w+)` \|/gm)].map(([, name, icon]) => [name, icon]);
	const source = read('src/notifications.tsx');
	const list = source.slice(source.indexOf('NOTIFICATION_CATEGORIES = {'), source.indexOf('} as const satisfies'));
	const accepted = [...list.matchAll(/^\t(\w+): \{ label: '\w+', icon: (\w+)/gm)].map(([, name, icon]) => [name, icon]);
	assert.equal(accepted.length, 10);
	assert.deepEqual(written, accepted);
	assert.match(rule.body, /set where the notification is raised/);
	const guide = read('kitchen-sink/public/guide.html');
	const drawn = guide.slice(guide.indexOf('id="r65"'), guide.indexOf('What changes with width'));
	for (const [name] of accepted) assert.match(drawn, new RegExp(`\\b${name}\\b`));
	// The one place an error does not wrap is named where rule 47 forbids it.
	assert.match(rules.find((each) => each.number === 47).body, /rule 65/);
	assert.match(guide.slice(guide.indexOf('Allow these exceptions and no others')), /A notification, whose More shows all of it, rule 65/);
});

// @covers design-system: The rules say a grid of mixed tiles has no holes
test('rule 23, the visual guide and the skill say mixed tiles leave no holes and name the part', () => {
	const guide = read('kitchen-sink/public/guide.html');
	const drawn = guide.slice(guide.indexOf('id="r23"'), guide.indexOf('id="r24"')).replace(/<\/?code>/g, '`');
	for (const text of [rules.find((each) => each.number === 23).body, drawn]) {
		assert.match(text, /Tiles of mixed sizes leave no holes \(`TileGrid`\)/);
		assert.match(text, /Cards of one size \(`CardGrid`\) keep their width on a short last row/);
	}
	assert.match(read('.agents/skills/terminay-ui/SKILL.md', repository), /\| Tiles of mixed sizes[^|]*\| `TileGrid`, `TileActions` \|/);
});

test('rule 27 and the visual guide both say what marks an item that opens another menu', () => {
	const says = /A chevron at the end of a row means it opens another menu\./;
	assert.match(rules.find((each) => each.number === 27).body, says);
	assert.match(read('kitchen-sink/public/guide.html'), says);
});

test('rule 35 and the visual guide both allow a sidebar toggle as a bare icon', () => {
	const rule = rules.find((each) => each.number === 35);
	assert.match(rule.body, /An exception is a sidebar's toggle/);
	assert.match(rule.body, /`SidebarToggle`/);
	const guide = read('kitchen-sink/public/guide.html');
	const table = guide.slice(guide.indexOf('Allow these exceptions and no others'));
	assert.match(table, /A sidebar&#39;s toggle as a bare panel icon<\/b><\/td><td[^>]*>Beside the column it shows, rule 35</);
	assert.match(read('src/buttons.tsx'), /^export function SidebarToggle/m);
});

// @covers design-system: Content fills its pane
test('rule 20, the visual guide and the skill ban width caps and describe no exception', () => {
	const rule = rules.find((each) => each.number === 20);
	assert.match(rule.body, /Nothing caps a width\. Content fills its pane\./);
	assert.match(rule.body, /`Launch`/);
	assert.match(read('src/page.tsx'), /^export function Launch/m);
	const guide = read('kitchen-sink/public/guide.html');
	assert.match(guide, /<p>Nothing caps a width\. Content fills its pane\.<\/p>/);
	const skill = read('../../.claude/skills/terminay-ui/SKILL.md');
	assert.match(skill, /Nothing caps a width\. Content fills its pane \(rule 20\)\./);
	for (const [name, text] of [['the rules', rules.map((each) => each.body).join('\n')], ['the guide', guide], ['the skill', skill]])
		assert.doesNotMatch(text, /Cap the width|stops? at (?:640|960)px|at most 640px|centres one 640px|width caps,/i, name);
});

test("rule 35 and the visual guide both allow a bot's cog menu and composer paperclip as bare icons", () => {
	const rule = rules.find((each) => each.number === 35);
	assert.match(rule.body, /the cog at the end of a bot's header/);
	assert.match(
		rule.body,
		/the paperclip that attaches files in a bot's composer/,
	);
	const guide = read('kitchen-sink/public/guide.html');
	const table = guide.slice(
		guide.indexOf('Allow these exceptions and no others'),
	);
	assert.match(
		table,
		/A cog as a bare icon for a bot&#39;s menu<\/b><\/td><td[^>]*>The end of a bot&#39;s header, rule 35</,
	);
	assert.match(
		table,
		/A paperclip as a bare icon for Attach<\/b><\/td><td[^>]*>A bot&#39;s composer, rule 35</,
	);
	assert.match(read('src/buttons.tsx'), /settings: \{ glyph: Settings/);
	assert.match(read('src/buttons.tsx'), /attach: \{ glyph: Paperclip/);
});

test("rule 35 and the visual guide both allow a message file chip's download arrow as a bare icon", () => {
	const rule = rules.find((each) => each.number === 35);
	assert.match(
		rule.body,
		/the download arrow at the end of a message's file chip, whose name opens the file's preview/,
	);
	const guide = read('kitchen-sink/public/guide.html');
	const table = guide.slice(
		guide.indexOf('Allow these exceptions and no others'),
	);
	assert.match(
		table,
		/A download arrow as a bare icon for Download<\/b><\/td><td[^>]*>The end of a message&#39;s file chip, rule 35</,
	);
});

test("rule 50 and the visual guide both allow an approval request to take a terminal's bottom rows", () => {
	const rule = rules.find((each) => each.number === 50);
	assert.match(rule.body, /One thing may take rows: an agent asking permission in its own terminal/);
	assert.match(rule.body, /a row at the bottom of the pane/);
	const guide = read('kitchen-sink/public/guide.html');
	const table = guide.slice(guide.indexOf('Allow these exceptions and no others'));
	assert.match(
		table,
		/A row that takes a terminal&#39;s bottom rows<\/b><\/td><td[^>]*>An agent asking permission in its own terminal, rule 50</,
	);
});

// @covers design-system: A kitchen sink shows every component
test('every exported component has a kitchen sink entry', () => {
	const entries = read('kitchen-sink/entries.tsx');
	const shown = new Set([...entries.matchAll(/components: \[(.*?)\]/g)].flatMap(([, list]) => [...list.matchAll(/'(\w+)'/g)].map(([, name]) => name)));
	const missing = [];
	for (const file of readdirSync(new URL('src/', root)).filter((name) => name.endsWith('.tsx'))) {
		for (const [, name] of read(`src/${file}`).matchAll(/^export function ([A-Z]\w*)/gm)) {
			const exported = new RegExp(`export \\* from './${file}'|export \\{[^}]*\\b${name}\\b[^}]*\\} from './${file}'`).test(read('src/index.ts'));
			if (exported && !shown.has(name)) missing.push(name);
		}
	}
	assert.deepEqual(missing, []);
});

test('the agent skill is the same in both skill directories and its links resolve', () => {
	const skill = read('.agents/skills/terminay-ui/SKILL.md', repository);
	assert.equal(read('.claude/skills/terminay-ui/SKILL.md', repository), skill);
	const paths = [...skill.matchAll(/`(packages\/design-system\/[\w./-]+)`/g)].map(([, path]) => path);
	assert.ok(paths.length >= 7);
	for (const path of paths) assert.ok(existsSync(new URL(path, repository)), `${path} does not exist`);
	const index = read('src/index.ts');
	const sources = readdirSync(new URL('src/', root)).map((file) => read(`src/${file}`)).join('\n');
	for (const [, name] of skill.matchAll(/`((?:use|format)?[A-Z]\w+|use\w+|format\w+)`/g)) {
		if (name === 'SKILL') continue;
		assert.match(sources, new RegExp(`export (?:function|const) ${name}\\b`), `${name} is not exported`);
	}
	assert.ok(index.length > 0);
});

/** Every product stylesheet under src/, as [path, text]. */
function productStylesheets() {
	const src = new URL('src/', repository);
	const walk = (dir) =>
		readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
			const at = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
			if (entry.isDirectory()) return walk(at);
			return entry.name.endsWith('.css') ? [[at.pathname.slice(repository.pathname.length), readFileSync(at, 'utf8')]] : [];
		});
	return walk(src);
}

// @covers design-system: The rules forbid carets and checks enforce it
test('no panel a button opens draws a caret pointing back at it (rule 27)', () => {
	const found = [];
	for (const [path, css] of productStylesheets()) {
		const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
		for (const [, selector, body] of text.matchAll(/([^{}]*::?(?:before|after)[^{}]*)\{([^{}]*)\}/g)) {
			if (!/menu|popover|dropdown|--open|caret/i.test(selector)) continue;
			const rotated = /rotate\(\s*-?45deg\s*\)|rotate:\s*-?45deg/.test(body);
			const triangle = (body.match(/border-(?:top|right|bottom|left)(?:-color)?:[^;]*transparent/g) ?? []).length >= 2;
			if (rotated || triangle) found.push(`${path}: ${selector.trim()}`);
		}
	}
	assert.deepEqual(found, [], 'a caret or arrow points at a button; join the panel to it with Popup instead');
});

/** WCAG relative luminance contrast of two #rrggbb colours. */
function contrast(a, b) {
	const light = (hex) => {
		const [r, g, blue] = [1, 3, 5].map((at) => {
			const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
			return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
	};
	const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

/** The token sets, by theme (ADR-0226): each is the block that selects it. */
function tokenSets(css) {
	const after = (marker) => {
		const start = css.indexOf(marker);
		assert.ok(start >= 0, `no ${marker} block`);
		return css.slice(start, css.indexOf('}', start));
	};
	return {
		dark: after('[data-joined-dark] {'),
		light: after('[data-tds-theme="light"] {'),
		system: after(':root:not([data-tds-theme]) {'),
	};
}

function tokensOf(block) {
	return Object.fromEntries([...block.matchAll(/--tds-([a-z-]+): ([^;]+);/g)].map((match) => [match[1], match[2]]));
}

// @covers design-system: Shared parts follow the system's light or dark setting
test('text is 4.5:1 and field lines are 3:1', () => {
	const css = read('src/styles.css');
	for (const [theme, block] of Object.entries(tokenSets(css))) {
		const token = (name) => block.match(new RegExp(`--tds-${name}: (#[0-9a-f]{6});`))?.[1] ?? assert.fail(`no ${name} token in ${theme}`);
		for (const surface of ['page', 'row', 'overlay', 'selected']) {
			for (const text of ['text', 'strong', 'second', 'link', 'error-text'])
				assert.ok(contrast(token(text), token(surface)) >= 4.5, `${theme}: ${text} on ${surface} is ${contrast(token(text), token(surface)).toFixed(2)}`);
		}
		assert.ok(contrast(token('on-primary'), token('primary')) >= 4.5, theme);
		assert.ok(contrast(token('on-primary'), token('danger')) >= 4.5, theme);
		assert.ok(contrast(token('field-line'), token('page')) >= 3, theme);
		assert.ok(contrast(token('field-line'), token('row')) >= 3, theme);
		assert.ok(contrast(token('accent'), token('page')) >= 3, theme);
		for (const status of ['info', 'success', 'warning', 'failed', 'done', 'working'])
			assert.ok(contrast(token(status), token('page')) >= 3, `${theme}: ${status} on page`);
	}
});

// @covers design-system: Collection header alerts have an independent target
test('collection alert text is 4.5:1 on its tinted background in both themes', () => {
	const css = read('src/styles.css');
	const alert = css.match(/\.tds-hd-alert \{([^}]+)\}/)?.[1] ?? '';
	const [, tint, percent, surface] = alert.match(/background: color-mix\(in srgb, var\(--tds-([a-z-]+)\) (\d+)%, var\(--tds-([a-z-]+)\)\)/) ?? [];
	const [, ink] = alert.match(/\n\tcolor: var\(--tds-([a-z-]+)\)/) ?? [];
	assert.ok(tint && percent && surface && ink, 'alert uses theme tokens for its text and tint');
	const alpha = Number(percent) / 100;
	for (const [theme, block] of Object.entries(tokenSets(css))) {
		const tokens = tokensOf(block);
		const background = [1, 3, 5].map((index) => {
			const channel = (name) => Number.parseInt(tokens[name].slice(index, index + 2), 16);
			return Math.round(channel(tint) * alpha + channel(surface) * (1 - alpha)).toString(16).padStart(2, '0');
		}).join('');
		assert.ok(contrast(tokens[ink], `#${background}`) >= 4.5, theme);
	}
});

// @covers design-system: Shared parts follow the system's light or dark setting
test('every theme declares the same tokens, and the system light set equals the light set', () => {
	const sets = tokenSets(read('src/styles.css'));
	const dark = tokensOf(sets.dark);
	const light = tokensOf(sets.light);
	assert.deepEqual(Object.keys(light).sort(), Object.keys(dark).sort());
	assert.deepEqual(tokensOf(sets.system), light);
});

test('rule 18 and the visual guide both say a choice in a dialog opens over it without moving it', () => {
	const rule = rules.find((each) => each.number === 18);
	assert.match(rule.body, /A choice in a dialog opens over the dialog, joined to its box, and never resizes or moves it\./);
	assert.doesNotMatch(rule.body, /never stacked/);
	const guide = read('kitchen-sink/public/guide.html');
	const section = guide.slice(guide.indexOf('id="r18"'), guide.indexOf('id="r19"'));
	assert.match(section, /A choice in a dialog opens over the dialog, joined to its box, and never resizes or moves it\./);
	assert.doesNotMatch(section, /never stacked/);
	assert.doesNotMatch(read('rules/3-controls-and-overlays.md'), /Nothing stacks\./);
});
