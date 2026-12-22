import assert from 'node:assert/strict';
import test from 'node:test';
import { mcpSettingPathRefusal } from '@terminay/server-core';
import {
	describeSettingsUpdate,
	planSettingsUpdate,
	settingsState,
} from '../dist/index.js';

/**
 * A setting path never reaches a prototype. Planning runs while the approval
 * prompt is being written, before anyone has answered it.
 */

const state = () =>
	settingsState({
		revision: 1,
		settings: {
			activityIndicators: { greenDelaySeconds: 1 },
			agentIntegration: { harnesses: {} },
		},
	});

/** Plan `settings` as the approval prompt does, returning any error thrown. */
function plan(settings) {
	try {
		describeSettingsUpdate(planSettingsUpdate(settings, state()));
	} catch (error) {
		return error;
	}
}

// @covers mcp-app-control: Settings tools
test('planning a path through a prototype is refused and changes no prototype', () => {
	const original = Object.getOwnPropertyDescriptor(
		Object.prototype,
		'toString',
	);
	for (const path of [
		'activityIndicators.__proto__.toString',
		'activityIndicators.constructor.prototype.toString',
		'activityIndicators.__proto__',
		'activityIndicators.constructor',
		'activityIndicators.prototype',
	]) {
		let error;
		let polluted;
		try {
			error = plan({ [path]: 'x' });
			polluted = Object.prototype.toString !== original.value;
		} finally {
			Object.defineProperty(Object.prototype, 'toString', original);
		}
		assert.equal(polluted, false, `${path} modified Object.prototype`);
		assert.match(error?.message ?? 'accepted', /is not a setting/, path);
	}
});

// @covers mcp-app-control: Settings tools
test('a name every object inherits is not a setting', () => {
	for (const path of [
		'activityIndicators.toString',
		'activityIndicators.hasOwnProperty',
		'agentIntegration.harnesses.toString',
	])
		assert.match(
			plan({ [path]: true })?.message ?? 'accepted',
			/is not a setting/,
			path,
		);
});

// @covers mcp-app-control: Settings tools
test('a __proto__ key inside a requested value is refused', () => {
	const value = JSON.parse('{"__proto__": {}}');
	assert.match(
		plan({ activityIndicators: value })?.message ?? 'accepted',
		/activityIndicators cannot be set/,
	);
});

test('a prototype segment makes a path invalid wherever it is', () => {
	for (const path of [
		'__proto__',
		'constructor.name',
		'activityIndicators.__proto__.toString',
		'activityIndicators.prototype',
		'terminayMcp.__proto__.toString',
	])
		assert.equal(mcpSettingPathRefusal(path), 'invalid', path);
});
