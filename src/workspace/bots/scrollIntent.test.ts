import assert from 'node:assert/strict';
import test from 'node:test';
import { scrolledUp } from './scrollIntent.ts';

// @covers bot-live-messages: Message MDX fits its message
test('only a reader moving up counts, not content that grows, shrinks or rewraps', () => {
	const seen = { top: 0, height: 0, width: 0 };
	const at = (scrollTop: number, scrollHeight: number, clientWidth = 400) =>
		scrolledUp({ scrollTop, scrollHeight, clientWidth }, seen);
	assert.equal(at(1000, 1500), false);
	// Two frames took their height: a late event from the first jump to the end.
	assert.equal(at(1200, 2300), false);
	assert.equal(at(1100, 2300), true);
	assert.equal(at(1100, 2300), false);
	assert.equal(at(900, 2000), false);
	assert.equal(at(700, 2600, 300), false);
});
