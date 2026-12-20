import assert from 'node:assert/strict';
import test from 'node:test';

import {
	defaultTerminalSettings,
	normalizeTerminalSettings,
	selectDeviceTerminalSettings,
	terminalSettingsSections,
} from './terminalSettings.ts';

const field = terminalSettingsSections
	.flatMap((section) => section.fields)
	.find((candidate) => candidate.key === 'compactHeaderPosition');

// @covers workspace-and-project-tabs: Compact chrome row position
test('the phone header sits at the top by default', () => {
	assert.equal(defaultTerminalSettings.compactHeaderPosition, 'top');
	// A stored setting from before the preference existed keeps the top.
	assert.equal(normalizeTerminalSettings({}).compactHeaderPosition, 'top');
});

// @covers workspace-and-project-tabs: Compact chrome row position
test('a chosen position is kept and anything else falls back to the top', () => {
	for (const value of ['top', 'bottom'] as const)
		assert.equal(
			normalizeTerminalSettings({ compactHeaderPosition: value })
				.compactHeaderPosition,
			value,
		);
	for (const value of [undefined, 'left', 'Bottom', true, 1, null])
		assert.equal(
			normalizeTerminalSettings({ compactHeaderPosition: value as never })
				.compactHeaderPosition,
			'top',
		);
});

// @covers workspace-and-project-tabs: Compact chrome row position
test('the header position is a device-local setting', () => {
	const device = selectDeviceTerminalSettings({
		...defaultTerminalSettings,
		compactHeaderPosition: 'bottom',
	});
	assert.equal(device.compactHeaderPosition, 'bottom');
});

test('the header position is a Top or Bottom choice under Appearance', () => {
	assert.ok(field, 'the setting has no control');
	assert.equal(field.input, 'select');
	assert.equal(field.label, 'Header position');
	assert.equal(field.categoryId, 'appearance');
	assert.deepEqual(
		field.options?.map((option) => option.value),
		['top', 'bottom'],
	);
});
