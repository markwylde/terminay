import assert from 'node:assert/strict';
import test from 'node:test';
import {
	aboutWindowBackground,
	applyNativeAppearance,
	titleBarOverlayColors,
	windowBackground,
} from './nativeAppearance.ts';

// @covers appearance: Native window chrome follows the appearance
test('native chrome takes the device appearance', () => {
	const theme = { themeSource: 'system' as const, shouldUseDarkColors: true } as {
		themeSource: 'system' | 'light' | 'dark';
		shouldUseDarkColors: boolean;
	};
	assert.equal(applyNativeAppearance(theme, 'light'), true);
	assert.equal(theme.themeSource, 'light');
	assert.equal(applyNativeAppearance(theme, 'light'), false);
	applyNativeAppearance(theme, 'system');
	assert.equal(theme.themeSource, 'system');
});

// @covers appearance: Native window chrome follows the appearance
test('the title-bar overlay and About ground match each appearance', () => {
	assert.notEqual(titleBarOverlayColors(true).color, titleBarOverlayColors(false).color);
	assert.equal(aboutWindowBackground(true), '#0d1117');
	assert.equal(aboutWindowBackground(false), '#f5f6f8');
});

// @covers appearance: Native window chrome follows the appearance
test('a window ground is the app ground of each appearance', () => {
	assert.equal(windowBackground(true), '#0d1014');
	assert.equal(windowBackground(false), '#eceef2');
});
