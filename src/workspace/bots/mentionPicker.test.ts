import assert from 'node:assert/strict';
import test from 'node:test';
import { findBotMentions } from '@terminay/protocol';
import {
	insertMention,
	MENTION_PICKER_ROWS,
	mentionBefore,
	mentionMatches,
	mentionPieces,
	mentionQuery,
	sentMentionSpans,
} from './mentionPicker.ts';

// The composer's `@` picker and inline mentions (bot-mentions).

const bots = [
	{ id: 'host', name: 'Quackie' },
	{ id: 'owl', name: 'Owl' },
	{ id: 'oz', name: 'Ozzy' },
	{ id: 'night', name: 'Night Owl' },
	{ id: 'term', name: 'Terminay' },
];

// @covers bot-mentions: Picking a bot to mention
test('an @ at a word start opens the picker with what follows it', () => {
	assert.deepEqual(mentionQuery('@', 1), { start: 0, query: '' });
	assert.deepEqual(mentionQuery('hi @Ow', 6), { start: 3, query: 'Ow' });
	assert.deepEqual(mentionQuery('(@o', 3), { start: 1, query: 'o' });
	assert.deepEqual(mentionQuery('ask @Night O', 12), {
		start: 4,
		query: 'Night O',
	});
});

// @covers bot-mentions: Picking a bot to mention
test('an @ inside a word, or a new line after it, is not a mention', () => {
	assert.equal(mentionQuery('me@owl', 6), undefined);
	assert.equal(mentionQuery('@owl\nmore', 9), undefined);
	assert.equal(mentionQuery('no at sign', 5), undefined);
});

// @covers bot-mentions: Picking a bot to mention
test('names that start with the query come first, then word starts, then the rest; never the host', () => {
	assert.deepEqual(
		mentionMatches(bots, 'o', 'host').map((b) => b.id),
		['owl', 'oz', 'night'],
	);
	assert.deepEqual(
		mentionMatches(bots, '', 'host').map((b) => b.id),
		// Equal matches keep the server's bot order.
		['owl', 'oz', 'night', 'term'],
	);
	assert.deepEqual(
		mentionMatches(bots, 'quack', 'host').map((b) => b.id),
		[],
	);
	assert.deepEqual(
		mentionMatches(bots, 'min', 'host').map((b) => b.id),
		['term'],
	);
	const many = Array.from({ length: 20 }, (_, i) => ({
		id: `b${i}`,
		name: `Bot ${i}`,
	}));
	assert.equal(mentionMatches(many, '', 'host').length, MENTION_PICKER_ROWS);
});

// @covers bot-mentions: Picking a bot to mention
test('picking writes @Name and a space, and puts the caret after it', () => {
	const text = 'hey @ow can you help';
	const at = mentionQuery(text, 7)!;
	assert.deepEqual(insertMention(text, at, 7, 'Owl'), {
		text: 'hey @Owl can you help',
		caret: 9,
	});
	assert.deepEqual(insertMention('@', { start: 0, query: '' }, 1, 'Owl'), {
		text: '@Owl ',
		caret: 5,
	});
});

// @covers bot-mentions: Picking a bot to mention
test('a draft is cut at its mentions to draw them set apart', () => {
	const text = '@Owl and @Night Owl, compare';
	const spans = findBotMentions(text, bots, 'host');
	assert.deepEqual(mentionPieces(text, spans), [
		{ text: '@Owl', mention: 'owl' },
		{ text: ' and ' },
		{ text: '@Night Owl', mention: 'night' },
		{ text: ', compare' },
	]);
	assert.deepEqual(mentionBefore(spans, 4), spans[0]);
	assert.equal(mentionBefore(spans, 3), undefined);
});

// @covers bot-mentions: Mentions are shown in the message
test('a sent message sets apart only the bots recorded, by their current names', () => {
	const text = '@Owl ask @Ozzy too';
	assert.deepEqual(
		sentMentionSpans(text, ['owl'], bots).map((s) => s.id),
		['owl'],
	);
	// Deleted since: plain text. Not loaded yet: plain text.
	assert.deepEqual(sentMentionSpans(text, ['owl'], [bots[2]!]), []);
	assert.deepEqual(sentMentionSpans(text, ['owl'], undefined), []);
});
