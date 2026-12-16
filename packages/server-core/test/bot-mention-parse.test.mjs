import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMentions } from '../dist/botService/mentionParse.js';

// Which bots a user's post mentions (bot-mentions).

const bots = [
	{ id: 'host00000000', name: 'Quackie' },
	{ id: 'term00000000', name: 'Terminay' },
	{ id: 'bird00000000', name: 'Bird' },
	{ id: 'bigb00000000', name: 'Big Bird' },
	{ id: 'nite00000000', name: 'Night Owl' },
];
const parse = (text) => parseMentions(text, bots, 'host00000000');

// @covers bot-mentions: Mentions in a user's post
test('a full name after @ is a mention, case-insensitively, in the order written', () => {
	assert.deepEqual(
		parse('@terminay can you tell us how you set up the nightly job'),
		{
			mentions: ['term00000000'],
			overflow: [],
		},
	);
	assert.deepEqual(parse('ask @Bird, then @TERMINAY.').mentions, [
		'bird00000000',
		'term00000000',
	]);
});

// @covers bot-mentions: Mentions in a user's post
test('an @ starts a mention only at the start or after whitespace or an opening bracket', () => {
	assert.deepEqual(parse('mail me@Bird please').mentions, []);
	assert.deepEqual(parse('(@Bird) [@Terminay] {@Night Owl}').mentions, [
		'bird00000000',
		'term00000000',
		'nite00000000',
	]);
});

// @covers bot-mentions: Mentions in a user's post
test('a name must end at the end, whitespace or punctuation', () => {
	assert.deepEqual(parse('@Birdie is not a bot').mentions, []);
	for (const end of [
		'.',
		',',
		';',
		':',
		'!',
		'?',
		')',
		']',
		'}',
		"'",
		'"',
		' ',
		'\n',
	])
		assert.deepEqual(parse(`hi @Bird${end}`).mentions, ['bird00000000'], end);
	assert.deepEqual(parse('@Bird-man').mentions, []);
});

// @covers bot-mentions: Mentions in a user's post
test('the longest matching name wins', () => {
	assert.deepEqual(parse('@Big Bird and @Bird').mentions, [
		'bigb00000000',
		'bird00000000',
	]);
	assert.deepEqual(parse('@Big Birdy').mentions, []);
});

// @covers bot-mentions: Mentions in a user's post
test('the host, unknown names and repeats are not mentions', () => {
	assert.deepEqual(parse('@Quackie and @Nobody and @Bird @bird').mentions, [
		'bird00000000',
	]);
});

// @covers bot-mentions: Mentions in a user's post
test('past five bots, the rest are reported as overflow, in order', () => {
	const many = Array.from({ length: 8 }, (_, i) => ({
		id: `bot${i}`.padEnd(12, '0'),
		name: `Bot${i}`,
	}));
	const result = parseMentions(
		many.map((b) => `@${b.name}`).join(' '),
		many,
		'host00000000',
	);
	assert.deepEqual(
		result.mentions,
		many.slice(0, 5).map((b) => b.id),
	);
	assert.deepEqual(
		result.overflow,
		many.slice(5).map((b) => b.id),
	);
});
