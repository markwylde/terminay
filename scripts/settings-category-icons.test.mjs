import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(process.cwd(), '.settings-category-icons-test-'));
test.after(async () => {
	await rm(directory, { recursive: true, force: true });
});

// @covers settings-shortcuts-and-desktop-integration: Every Settings category has its own icon
test('every Settings category has an icon of its own, never the empty circle', async () => {
	const outfile = join(directory, 'category-icons.cjs');
	await build({
		stdin: {
			contents: `
				export { getCategoryIcon } from './src/components/settings/categoryIcons';
				export { SETTINGS_CATEGORY_GROUPS } from './src/components/settings/settingsCategoryGroups';
				export { NON_FIELD_CATEGORY_PLACES } from './src/components/settings/settingsPlaces';
				export { terminalSettingsCategories } from './src/terminalSettings';
			`,
			resolveDir: process.cwd(),
			loader: 'ts',
		},
		outfile,
		bundle: true,
		format: 'cjs',
		platform: 'node',
		external: ['react'],
		jsx: 'automatic',
		logLevel: 'silent',
	});
	const {
		getCategoryIcon,
		NON_FIELD_CATEGORY_PLACES,
		SETTINGS_CATEGORY_GROUPS,
		terminalSettingsCategories,
	} = require(outfile);
	const draw = (id) => renderToStaticMarkup(getCategoryIcon(id));
	const fallback = draw('no-such-category');
	// A category no group names is still listed, so the groups alone are not enough.
	const ids = [
		...new Set([
			...SETTINGS_CATEGORY_GROUPS.flatMap((group) => group.categoryIds),
			...terminalSettingsCategories.map((category) => category.id),
			...Object.keys(NON_FIELD_CATEGORY_PLACES),
		]),
	];
	assert.ok(ids.includes('extensions'));
	assert.deepEqual(
		ids.filter((id) => draw(id) === fallback),
		[],
		'categories drawn as the empty circle',
	);
	assert.equal(new Set(ids.map(draw)).size, ids.length, 'no two categories share an icon');
});
