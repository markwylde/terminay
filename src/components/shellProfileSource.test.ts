import assert from 'node:assert/strict';
import test from 'node:test';
import { shellProfileSourceLabel } from './shellProfileSource.ts';

// @covers shell-profiles-and-terminal-launch: Profile sources are worded for people

test('discovered sources read as plain words', () => {
	assert.equal(shellProfileSourceLabel('account'), "Your account's shell");
	assert.equal(shellProfileSourceLabel('etc-shells'), 'Found in /etc/shells');
	assert.equal(
		shellProfileSourceLabel('environment'),
		'From your SHELL setting',
	);
	for (const source of ['fallback', 'powershell', 'comspec', 'git-bash'])
		assert.equal(
			shellProfileSourceLabel(source),
			'Found in a standard location',
		);
	assert.equal(shellProfileSourceLabel('wsl'), 'Windows Subsystem for Linux');
	assert.equal(
		shellProfileSourceLabel('migrated'),
		'From your earlier shell settings',
	);
});

test('a source its section names, or one not known, gives nothing rather than its id', () => {
	assert.equal(shellProfileSourceLabel('system'), undefined);
	assert.equal(shellProfileSourceLabel('custom'), undefined);
	assert.equal(shellProfileSourceLabel('something-new'), undefined);
	assert.equal(shellProfileSourceLabel('toString'), undefined);
	assert.equal(shellProfileSourceLabel('__proto__'), undefined);
});
