import assert from 'node:assert/strict';
import test from 'node:test';
import { botTabView } from './botTabHost.ts';

const bot = { serverId: 'local', botId: 'abcdef123456' } as const;

test("a bot's chat tab shows Chat and messages; its settings tab shows places and sessions", () => {
	assert.equal(botTabView(bot), 'chat');
	assert.equal(botTabView({ ...bot, mode: 'chat' }), 'chat');
	assert.equal(botTabView({ ...bot, messageId: 'm1' }), 'chat');
	assert.equal(botTabView({ ...bot, mode: 'configure' }), 'settings');
	assert.equal(botTabView({ ...bot, configTab: 'agent' }), 'settings');
	assert.equal(
		botTabView({ ...bot, configTab: 'environment', environmentTab: 'files' }),
		'settings',
	);
	assert.equal(botTabView({ ...bot, sessionId: 's1' }), 'settings');
});

test('a session wins over Chat, so a Needs you entry opens the settings tab', () => {
	assert.equal(
		botTabView({ ...bot, mode: 'chat', sessionId: 's1' }),
		'settings',
	);
});
