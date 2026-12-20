import assert from 'node:assert/strict';
import test from 'node:test';
import { terminalSettingsSections } from '../../terminalSettings.ts';
import { settingsSectionMatches } from './settingsSearch.ts';

const found = (query: string) =>
	terminalSettingsSections
		.filter((section) => settingsSectionMatches(section, query))
		.map((section) => section.title);

// @covers design-system: Interface text uses one spelling of colour
test('either spelling finds the same settings', () => {
	for (const [color, colour] of [
		['color', 'colour'],
		['Text Color', 'text colour'],
		['ANSI colors', 'ansi colours'],
	] as const) {
		assert.ok(found(colour).length > 0, colour);
		assert.deepEqual(found(color), found(colour));
	}
	assert.ok(found('ansi colors').includes('ANSI colours'));
});

test('a search matches part of a word, and an empty one matches everything', () => {
	assert.deepEqual(found('colo'), found('colou'));
	assert.equal(found('  ').length, terminalSettingsSections.length);
	assert.deepEqual(found('no such setting'), []);
});
