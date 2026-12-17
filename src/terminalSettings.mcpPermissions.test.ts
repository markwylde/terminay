import assert from 'node:assert/strict';
import test from 'node:test';
import {
	defaultTerminalSettings,
	normalizeTerminalSettings,
	terminalSettingsSections,
} from './terminalSettings.ts';

test('MCP permissions default to frictionless terminals and asking before managing automations', () => {
	assert.deepEqual(defaultTerminalSettings.terminayMcp.permissions, {
		terminalsRead: 'allow',
		terminalsManage: 'allow',
		automationsRead: 'allow',
		automationsManage: 'ask',
		projectsWindows: 'allow',
		settingsRead: 'allow',
		settingsChange: 'ask',
		workflowTemplates: 'ask',
		appWindows: 'allow',
		notifications: 'allow',
		connectedServerTools: 'allow',
		serverDesktop: 'ask',
		windowMessages: 'allow',
	});
	// A stored setting from before permissions existed gains the defaults.
	const upgraded = normalizeTerminalSettings({ terminayMcp: { enabled: false } });
	assert.equal(upgraded.terminayMcp.enabled, false);
	assert.deepEqual(upgraded.terminayMcp.permissions, defaultTerminalSettings.terminayMcp.permissions);
	const chosen = normalizeTerminalSettings({
		terminayMcp: { enabled: true, permissions: { terminalsManage: 'ask', automationsRead: 'deny', automationsManage: 'always', appWindows: 'ask', notifications: 'deny', windowMessages: 'deny', connectedServerTools: 'sometimes' } },
	});
	assert.deepEqual(chosen.terminayMcp.permissions, {
		terminalsRead: 'allow',
		terminalsManage: 'ask',
		automationsRead: 'deny',
		automationsManage: 'ask',
		projectsWindows: 'allow',
		settingsRead: 'allow',
		settingsChange: 'ask',
		workflowTemplates: 'ask',
		appWindows: 'ask',
		notifications: 'deny',
		connectedServerTools: 'allow',
		serverDesktop: 'ask',
		windowMessages: 'deny',
	});
});

// @covers mcp-permissions: MCP permission policy settings
test('Settings > AI > Terminay MCP lists the twelve permission groups and Window messages with three choices each', () => {
	const section = terminalSettingsSections.find((candidate) => candidate.id === 'terminay-mcp');
	assert.ok(section);
	const rows = section.fields
		.filter((field) => field.key.startsWith('terminayMcp.permissions.'))
		.map((field) => [field.label, field.input, field.options?.map((option) => option.label)]);
	const choices = ['Ask permission', 'Always allow', 'Never allow'];
	assert.deepEqual(rows, [
		['Read terminals', 'select', choices],
		['Full terminal management', 'select', choices],
		['Read automations', 'select', choices],
		['Full automation management', 'select', choices],
		['Projects & windows', 'select', choices],
		['Read settings', 'select', choices],
		['Change settings', 'select', choices],
		['Workflow templates', 'select', choices],
		['App windows', 'select', choices],
		['Notifications', 'select', choices],
		['Connected server tools', 'select', choices],
		['Server desktop', 'select', choices],
		['Window messages', 'select', choices],
	]);
});

// @covers mcp-permissions: MCP permission policy settings
// @covers mcp-desktop-control: Server desktop permission group
test('the twelve groups default to Always allow except the three that change automations, settings, and workflow templates, and the server desktop', () => {
	const section = terminalSettingsSections.find((candidate) => candidate.id === 'terminay-mcp');
	assert.ok(section);
	const permissions = defaultTerminalSettings.terminayMcp.permissions as Record<string, string>;
	const defaults = section.fields
		.filter((field) => field.key.startsWith('terminayMcp.permissions.') && field.key !== 'terminayMcp.permissions.windowMessages')
		.map((field) => [field.label, permissions[field.key.slice('terminayMcp.permissions.'.length)]]);
	assert.equal(defaults.length, 12);
	assert.deepEqual(
		defaults.filter(([, policy]) => policy !== 'allow'),
		[
			['Full automation management', 'ask'],
			['Change settings', 'ask'],
			['Workflow templates', 'ask'],
			['Server desktop', 'ask'],
		],
	);
});
