import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BOT_PANES,
	type BotPane,
	botPaneNarrow,
	botPaneResizable,
	botPaneWidthBounds,
	drawnBotPaneWidth,
} from './botPaneWidth.ts';

// @covers terminay-bots: Bots rail width bounds
test('the rail has a minimum and no maximum in an unmeasured row', () => {
	assert.deepEqual(botPaneWidthBounds('botsRail', undefined), {
		min: 240,
		max: Number.POSITIVE_INFINITY,
	});
	assert.equal(drawnBotPaneWidth('botsRail', 300, undefined), 300);
	assert.equal(drawnBotPaneWidth('botsRail', 900, undefined), 900);
	assert.equal(drawnBotPaneWidth('botsRail', 100, undefined), 240);
	assert.equal(drawnBotPaneWidth('botsRail', 400.4, undefined), 400);
});

// @covers terminay-bots: Bots rail width bounds
test('the column beside the rail keeps 420 pixels while there is room', () => {
	assert.deepEqual(botPaneWidthBounds('botsRail', 900), { min: 240, max: 480 });
	assert.equal(drawnBotPaneWidth('botsRail', 560, 900), 480);
	assert.equal(drawnBotPaneWidth('botsRail', 560, 1_400), 560);
});

test('a row with no room for more than the minimum draws the minimum', () => {
	assert.deepEqual(botPaneWidthBounds('botsRail', 600), { min: 240, max: 240 });
	assert.equal(drawnBotPaneWidth('botsRail', 400, 600), 240);
	assert.equal(drawnBotPaneWidth('botList', 340, 600), 240);
	assert.equal(drawnBotPaneWidth('botFilesPreview', 360, 600), 260);
});

// @covers terminay-bots: Bot side pane width bounds
test('every pane stops at its minimum, or where the column beside it is at its own', () => {
	const bounds: Record<BotPane, [number, number]> = {
		botsRail: [240, 1_580],
		botThread: [300, 1_580],
		botList: [240, 1_580],
		botFilesPreview: [260, 1_568],
	};
	for (const pane of Object.keys(BOT_PANES) as BotPane[]) {
		const [min, max] = bounds[pane];
		assert.deepEqual(botPaneWidthBounds(pane, 2_000), { min, max });
		assert.equal(drawnBotPaneWidth(pane, 2_000, 2_000), max);
		assert.equal(drawnBotPaneWidth(pane, 30, 2_000), min);
	}
});

// @covers terminay-bots: Bot side pane width bounds
test('the chat beside a wide thread panel keeps its room, and the choice returns', () => {
	assert.equal(drawnBotPaneWidth('botThread', 720, 1_000), 580);
	assert.equal(drawnBotPaneWidth('botThread', 720, 1_400), 720);
	assert.equal(drawnBotPaneWidth('botThread', 1_200, 1_400), 980);
	assert.equal(drawnBotPaneWidth('botThread', 400, 861), 400);
	assert.equal(drawnBotPaneWidth('botThread', 400, 600), 300);
});

test('the Files preview leaves room for the gap beside it', () => {
	assert.equal(drawnBotPaneWidth('botFilesPreview', 720, 1_000), 568);
});

// @covers terminay-bots: Bots rail in a narrow window
test('the rail and the lists offer a separator on a wide page with room', () => {
	for (const pane of ['botsRail', 'botList'] as const) {
		assert.equal(botPaneResizable(pane, undefined, undefined), true);
		assert.equal(botPaneResizable(pane, 1_200, 1_200), true);
		assert.equal(botPaneResizable(pane, 661, 1_200), true);
		assert.equal(botPaneResizable(pane, 660, 1_200), false);
		assert.equal(botPaneResizable(pane, 659, 1_200), false);
		// The page's width decides, whatever the row's is.
		assert.equal(botPaneResizable(pane, 1_200, 599.5), false);
		assert.equal(botPaneNarrow(pane, 1_200, 599.5), true);
		assert.equal(botPaneNarrow(pane, 400, 600), false);
	}
});

test('the Files preview offers a separator on a wide page with room', () => {
	assert.equal(botPaneResizable('botFilesPreview', 693, 1_200), true);
	assert.equal(botPaneResizable('botFilesPreview', 692, 1_200), false);
	assert.equal(botPaneResizable('botFilesPreview', 691, 1_200), false);
	assert.equal(botPaneResizable('botFilesPreview', 1_200, 599), false);
});

// @covers terminay-bots: Bot side panes without room to resize
test('the thread panel offers a separator only where it sits beside the chat', () => {
	assert.equal(botPaneResizable('botThread', undefined, undefined), true);
	assert.equal(botPaneResizable('botThread', 721, 1_200), true);
	// At 720 the chat's 420 leaves the panel only its minimum.
	assert.equal(botPaneResizable('botThread', 720, 1_200), false);
	assert.equal(botPaneNarrow('botThread', 600, 1_200), false);
	assert.equal(botPaneNarrow('botThread', 599, 1_200), true);
	// The bot tab's own width decides, whatever the page's is.
	assert.equal(botPaneNarrow('botThread', 800, 500), false);
});
