/**
 * While an input method editor composes text, Enter and Escape belong to it:
 * they commit or cancel the candidate. These fields save, open or choose on
 * Enter, so each is driven in Chromium (scripts/ime-composition-keys-harness.tsx)
 * with a composing key, as each of the two signals an IME may give, and then
 * an ordinary one. The bot fields are covered in scripts/bots-ui.test.mjs,
 * against its fake server.
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const directory = await mkdtemp(join(tmpdir(), 'terminay-ime-keys-'));
const bundle = join(directory, 'ime-composition-keys-harness.js');
await build({
	entryPoints: ['scripts/ime-composition-keys-harness.tsx'],
	bundle: true,
	format: 'esm',
	jsx: 'automatic',
	loader: { '.css': 'text', '.woff2': 'dataurl' },
	outfile: bundle,
	define: { 'process.env.NODE_ENV': '"development"' },
	logLevel: 'silent',
});
const css = await readFile('packages/design-system/src/styles.css', 'utf8');
const browser = await chromium.launch({ headless: true });

test.after(async () => {
	await browser.close();
	await rm(directory, { recursive: true, force: true });
});

async function open(scenario) {
	const page = await browser.newPage({
		viewport: { width: 1280, height: 900 },
	});
	page.setDefaultTimeout(10_000);
	await page.setContent(`
		<style>html, body, #root { margin: 0; background: #1a1c20; font-family: sans-serif; }${css}</style>
		<div id="root"></div>
	`);
	await page.evaluate((s) => {
		window.__scenario = s;
	}, scenario);
	await page.addScriptTag({ path: bundle, type: 'module' });
	return page;
}

const KEY_CODES = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 };

/**
 * Sends one keydown to whatever has focus (focusing `field` first while it is
 * there, unless `refocus` is false), and says whether a handler prevented its default action.
 * `keyCode` is read-only on a constructed event, so it is defined on the
 * instance.
 */
async function key(field, name, { isComposing = false, keyCode, refocus = true } = {}) {
	if (refocus && (await field.count()) > 0) await field.focus();
	return field.page().evaluate(
		({ name, isComposing, keyCode }) => {
			const event = new KeyboardEvent('keydown', {
				key: name,
				code: name,
				isComposing,
				bubbles: true,
				cancelable: true,
			});
			Object.defineProperty(event, 'keyCode', { value: keyCode });
			(document.activeElement ?? document.body).dispatchEvent(event);
			return event.defaultPrevented;
		},
		{ name, isComposing, keyCode: keyCode ?? KEY_CODES[name] ?? 0 },
	);
}

/**
 * The key as an IME composing text sends it: once with only the standard
 * flag and the key's own code, once with only the legacy 229 code. Says
 * whether each had its default action prevented: neither may be, so the IME
 * can commit or cancel.
 */
async function composing(field, name) {
	const prevented = [];
	// Sent to whatever has focus without moving it back, so a key that took
	// focus away shows in the test's own focus check.
	for (const signal of [{ isComposing: true }, { keyCode: 229 }])
		prevented.push(await key(field, name, { ...signal, refocus: false }));
	// Long enough for a save or close that was going to happen to have done so.
	await field.page().waitForTimeout(200);
	return prevented;
}

const events = (page) => page.evaluate(() => [...window.__events]);
const UNTOUCHED = [false, false];

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('the automation editor does not save on an Enter that commits a composition', async () => {
	const page = await open('automation-editor');
	try {
		const name = page.getByRole('textbox', { name: 'Name', exact: true });
		await name.fill('夜間バックアップ');
		const prevented = await composing(name, 'Enter');
		assert.deepEqual(
			{ events: await events(page), prevented },
			{ events: [], prevented: UNTOUCHED },
		);
		// The command field saves on Enter too.
		const command = page.locator('[data-terminay-automation-field="command"]');
		await command.fill('バックアップ');
		assert.deepEqual(await composing(command, 'Enter'), UNTOUCHED);
		assert.deepEqual(await events(page), []);
		// Once the composition is done, Enter saves as it does in any form.
		await key(name, 'Enter');
		await page.waitForFunction(() => window.__events.length > 0);
		assert.deepEqual(await events(page), ['save:夜間バックアップ']);
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('the start chooser search leaves composing Enter, Escape and arrows to the IME', async () => {
	const page = await open('project-start-chooser');
	try {
		const search = page.locator('[data-terminay-recent-search]');
		await search.fill('beta');
		const prevented = [
			...(await composing(search, 'Enter')),
			...(await composing(search, 'Escape')),
			...(await composing(search, 'ArrowDown')),
		];
		assert.deepEqual(
			{
				events: await events(page),
				prevented,
				text: await search.inputValue(),
				focused: await search.evaluate((el) => el === document.activeElement),
			},
			{
				events: [],
				prevented: [...UNTOUCHED, ...UNTOUCHED, ...UNTOUCHED],
				text: 'beta',
				focused: true,
			},
		);
		await key(search, 'Enter');
		await page.waitForFunction(() => window.__events.length > 0);
		assert.deepEqual(await events(page), ['open:/work/beta']);
		// Outside composition, ArrowDown moves on to the recent folders.
		await key(search, 'ArrowDown');
		assert.equal(
			await search.evaluate((el) => el === document.activeElement),
			false,
		);
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('the compact folder picker in its drawer neither chooses, moves nor closes on composing keys', async () => {
	const page = await open('compact-folder-picker');
	try {
		const filter = page.getByRole('combobox', { name: 'Filter folders' });
		const active = () => filter.getAttribute('aria-activedescendant');
		assert.equal(await active(), 'picker-option-0');
		const prevented = [
			...(await composing(filter, 'Enter')),
			// The arrows move within the candidate list, not the picker's list.
			...(await composing(filter, 'ArrowDown')),
			...(await composing(filter, 'ArrowUp')),
			// Escape cancels the conversion; the drawer stays.
			...(await composing(filter, 'Escape')),
		];
		assert.deepEqual(
			{ events: await events(page), active: await active(), prevented },
			{
				events: [],
				active: 'picker-option-0',
				prevented: [...UNTOUCHED, ...UNTOUCHED, ...UNTOUCHED, ...UNTOUCHED],
			},
		);
		await key(filter, 'ArrowDown');
		assert.equal(await active(), 'picker-option-1');
		await key(filter, 'Enter');
		await key(filter, 'Escape');
		assert.deepEqual(await events(page), ['choose:docs', 'dismiss']);
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a design system search keeps its text on a composing Escape, and passes it to no one', async () => {
	const page = await open('search');
	try {
		const search = page.getByRole('searchbox', { name: 'Search folders' });
		await search.fill('ドキュメント');
		assert.deepEqual(await composing(search, 'Escape'), UNTOUCHED);
		assert.deepEqual(
			{ events: await events(page), text: await search.inputValue() },
			{ events: [], text: 'ドキュメント' },
		);
		// Outside composition, Escape with text clears it and goes no further.
		await key(search, 'Escape');
		assert.deepEqual(
			{ events: await events(page), text: await search.inputValue() },
			{ events: ['clear'], text: '' },
		);
		// An empty search hands Escape to its caller and the layers behind.
		await key(search, 'Escape');
		assert.deepEqual(await events(page), [
			'clear',
			'caller:Escape',
			'behind:Escape',
		]);
	} finally {
		await page.close();
	}
});

// @covers settings-shortcuts-and-desktop-integration: Text fields leave Enter and Escape to IME composition
test('a searchable choice leaves composing Enter, Escape and ArrowDown to the IME', async () => {
	const page = await open('choice');
	try {
		await page.getByRole('combobox', { name: 'Colour' }).click();
		const search = page.getByRole('searchbox', { name: 'Search colour' });
		const list = page.getByRole('listbox', { name: 'Colour' });
		await search.fill('gr');
		const prevented = [
			...(await composing(search, 'Enter')),
			...(await composing(search, 'ArrowDown')),
			...(await composing(search, 'Escape')),
		];
		assert.deepEqual(
			{
				events: await events(page),
				prevented,
				open: await list.count(),
				// Read only while the search is still there, so a closed popup
				// fails here rather than waiting on it.
				text: (await search.count()) ? await search.inputValue() : null,
				focused:
					(await search.count()) > 0 &&
					(await search.evaluate((el) => el === document.activeElement)),
			},
			{
				events: [],
				prevented: [...UNTOUCHED, ...UNTOUCHED, ...UNTOUCHED],
				open: 1,
				text: 'gr',
				focused: true,
			},
		);
		// Outside composition, ArrowDown moves into the list, Escape clears
		// what was typed, and Enter picks the first match.
		await key(search, 'ArrowDown');
		assert.equal(
			await page.evaluate(() => document.activeElement?.getAttribute('role')),
			'option',
		);
		await key(search, 'Escape');
		assert.equal(await search.inputValue(), '');
		await search.fill('gr');
		await key(search, 'Enter');
		assert.deepEqual(await events(page), ['pick:green']);
	} finally {
		await page.close();
	}
});
