import assert from 'node:assert/strict';
import test from 'node:test';
import {
	getTerminalThemeColorFallback,
	defaultTerminalSettings,
	normalizeTerminalSettings,
	resolveTerminalTheme,
	selectDeviceTerminalSettings,
	SERVER_OWNED_TERMINAL_SETTING_KEYS,
	terminalSettingsSections,
	themeForAppearance,
} from './terminalSettings.ts';

function luminance(hex: string): number {
	const channels = [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
	const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (high + 0.05) / (low + 0.05);
}

// @covers appearance: Appearance setting
test('the appearance is Dark by default and reads anything unknown as Dark', () => {
	assert.equal(defaultTerminalSettings.appearance, 'dark');
	assert.equal(normalizeTerminalSettings({}).appearance, 'dark');
	assert.equal(normalizeTerminalSettings({ appearance: 'sepia' }).appearance, 'dark');
	assert.equal(normalizeTerminalSettings({ appearance: 'light' }).appearance, 'light');
	assert.equal(normalizeTerminalSettings({ appearance: 'system' }).appearance, 'system');
});

// @covers appearance: Appearance setting
test('the appearance and the light palette belong to the device', () => {
	assert.equal(SERVER_OWNED_TERMINAL_SETTING_KEYS.has('appearance'), false);
	assert.equal(SERVER_OWNED_TERMINAL_SETTING_KEYS.has('lightTheme'), false);
	const device = selectDeviceTerminalSettings({ ...defaultTerminalSettings, appearance: 'light' });
	assert.equal(device.appearance, 'light');
	assert.ok('lightTheme' in device);
});

// @covers appearance: Appearance setting
test('Settings offers Dark, Light and System under Appearance', () => {
	const section = terminalSettingsSections.find((candidate) => candidate.id === 'appearance-mode');
	assert.ok(section);
	assert.equal(section.categoryId, 'appearance');
	const field = section.fields.find((candidate) => candidate.key === 'appearance');
	assert.deepEqual(field?.options?.map((option) => option.label), ['Dark', 'Light', 'System']);
});

// @covers appearance: Terminals have a light palette
test('a light terminal has a light ground and dark, readable text', () => {
	const light = resolveTerminalTheme(themeForAppearance(defaultTerminalSettings, 'light'), '#3b82f6');
	assert.ok(luminance(light.background) > 0.8, `background ${light.background}`);
	assert.ok(contrast(light.foreground, light.background) >= 4.5);
	for (const key of ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan'] as const)
		assert.ok(contrast(light[key], light.background) >= 3, `${key} ${light[key]} on ${light.background}`);
	const dark = resolveTerminalTheme(themeForAppearance(defaultTerminalSettings, 'dark'), '#3b82f6');
	assert.ok(luminance(dark.background) < 0.05, `background ${dark.background}`);
});

// @covers appearance: Terminals have a light palette
test('the light palette is edited on its own and survives a round trip', () => {
	const stored = normalizeTerminalSettings({ lightTheme: { foreground: '#112233', red: 12 } });
	assert.equal(stored.lightTheme.foreground, '#112233');
	assert.equal(stored.lightTheme.red, defaultTerminalSettings.lightTheme.red);
	assert.equal(stored.theme.foreground, defaultTerminalSettings.theme.foreground);
	assert.equal(themeForAppearance(stored, 'light').theme.foreground, '#112233');
	assert.equal(themeForAppearance(stored, 'dark').theme.foreground, defaultTerminalSettings.theme.foreground);
	const fields = terminalSettingsSections
		.filter((section) => section.categoryId === 'theme')
		.flatMap((section) => section.fields.map((field) => field.key));
	assert.ok(fields.includes('theme.foreground'));
	assert.ok(fields.includes('lightTheme.foreground'));
	assert.ok(fields.includes('lightTheme.brightWhite'));
});

// @covers appearance: Terminals have a light palette
test('a custom colour for the light palette starts from a light colour', () => {
	assert.equal(getTerminalThemeColorFallback('background', 'lightTheme'), '#fbfbfc');
	assert.equal(getTerminalThemeColorFallback('cursor', 'lightTheme'), '#0969da');
	assert.equal(getTerminalThemeColorFallback('background'), '#000000');
});
