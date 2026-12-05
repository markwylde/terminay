import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotProfile } from '@terminay/protocol';
import {
	OTHER_BOTS_EXPLANATIONS,
	OTHER_BOTS_LABELS,
	otherBotsLevel,
	sessionOriginLabel,
} from './botsModel.ts';
import {
	botNames,
	guestAuthor,
	mentionNames,
	waitingLabel,
} from './threadModel.ts';

// Guest posts, mentions and the Other bots level (bot-mentions).

const bot = (id: string, name: string) =>
	({
		id,
		name,
		colour: '#7cc4f5',
		avatar: '',
		avatarStyle: 'critter',
	}) as BotProfile;

test('a guest post is named by its bot as it is now', () => {
	assert.equal(
		guestAuthor('aaaa00000000', [bot('aaaa00000000', 'Terminay')]).name,
		'Terminay',
	);
	assert.equal(
		guestAuthor('aaaa00000000', [bot('aaaa00000000', 'Term')]).name,
		'Term',
	);
});

test('a deleted guest is "Deleted bot", and "Bot" before the list loads', () => {
	assert.equal(guestAuthor('aaaa00000000', []).name, 'Deleted bot');
	assert.equal(guestAuthor('aaaa00000000', undefined).name, 'Bot');
	assert.deepEqual(
		botNames(['aaaa00000000', 'bbbb00000000'], [bot('bbbb00000000', 'Pip')]),
		['Deleted bot', 'Pip'],
	);
});

test('who is still to answer a message', () => {
	assert.equal(waitingLabel([]), undefined);
	assert.equal(waitingLabel(['Terminay']), 'Terminay is waiting to answer');
	assert.equal(
		waitingLabel(['Terminay', 'Pip', 'Ada']),
		'Terminay, Pip and Ada are waiting to answer',
	);
});

test("Other bots reads each level, defaulting to Can't see them", () => {
	assert.equal(otherBotsLevel({}), 'none');
	assert.equal(otherBotsLevel({ otherBots: 'read' }), 'read');
	assert.equal(otherBotsLevel({ otherBots: 'post' }), 'post');
	assert.deepEqual(Object.values(OTHER_BOTS_LABELS), [
		"Can't see them",
		'Can read them',
		'Can read them and post',
	]);
	assert.match(OTHER_BOTS_EXPLANATIONS.post, /post in any other bot's channel/);
});

test('a mention session says where it came from', () => {
	assert.ok(
		sessionOriginLabel({
			kind: 'mention',
			hostBotId: 'aaaa00000000',
			messageId: 'a'.repeat(24),
			threadId: 'a'.repeat(24),
		}),
	);
});

test('a mention of a deleted bot is plain text, not set apart', () => {
	const bots = [bot('bbbb00000000', 'Pip')];
	assert.deepEqual(mentionNames(['aaaa00000000', 'bbbb00000000'], bots), [
		'Pip',
	]);
	assert.deepEqual(mentionNames(['bbbb00000000'], undefined), []);
});
