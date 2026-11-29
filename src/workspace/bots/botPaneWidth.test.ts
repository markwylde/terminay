import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BOT_PANES,
	type BotPane,
	botPaneResizable,
	botPaneWidthBounds,
	drawnBotPaneWidth,
} from './botPaneWidth.ts';

test('the rail is bounded by its own limits in an unmeasured row', () => {
	assert.deepEqual(botPaneWidthBounds('botsRail', undefined), {
		min: 240,
		max: 560,
	});
	assert.equal(drawnBotPaneWidth('botsRail', 300, undefined), 300);
	assert.equal(drawnBotPaneWidth('botsRail', 900, undefined), 560);
	assert.equal(drawnBotPaneWidth('botsRail', 100, undefined), 240);
	assert.equal(drawnBotPaneWidth('botsRail', 400.4, undefined), 400);
});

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

test('every pane stops at its own bounds', () => {
	const bounds: Record<BotPane, [number, number]> = {
		botsRail: [240, 560],
		botThread: [300, 720],
		botList: [240, 560],
		botFilesPreview: [260, 720],
	};
	for (const pane of Object.keys(BOT_PANES) as BotPane[]) {
		const [min, max] = bounds[pane];
		assert.deepEqual(botPaneWidthBounds(pane, 2_000), { min, max });
		assert.equal(drawnBotPaneWidth(pane, 2_000, 2_000), max);
		assert.equal(drawnBotPaneWidth(pane, 30, 2_000), min);
	}
});

test('the chat beside a wide thread panel keeps its room, and the choice returns', () => {
	assert.equal(drawnBotPaneWidth('botThread', 720, 1_000), 580);
	assert.equal(drawnBotPaneWidth('botThread', 720, 1_400), 720);
	assert.equal(drawnBotPaneWidth('botThread', 400, 861), 400);
});

test('the Files preview leaves room for the gap beside it', () => {
	assert.equal(drawnBotPaneWidth('botFilesPreview', 720, 1_000), 568);
});

test('the rail and the lists offer a separator in a wide window with room', () => {
	for (const pane of ['botsRail', 'botList'] as const) {
		assert.equal(botPaneResizable(pane, undefined, false), true);
		assert.equal(botPaneResizable(pane, 1_200, false), true);
		assert.equal(botPaneResizable(pane, 661, false), true);
		assert.equal(botPaneResizable(pane, 660, false), false);
		assert.equal(botPaneResizable(pane, 659, false), false);
		assert.equal(botPaneResizable(pane, 1_200, true), false);
	}
});

test('the Files preview offers a separator in a wide window with room', () => {
	assert.equal(botPaneResizable('botFilesPreview', 693, false), true);
	assert.equal(botPaneResizable('botFilesPreview', 692, false), false);
	assert.equal(botPaneResizable('botFilesPreview', 691, false), false);
	assert.equal(botPaneResizable('botFilesPreview', 1_200, true), false);
});

test('the thread panel offers a separator only where it sits beside the chat', () => {
	assert.equal(botPaneResizable('botThread', undefined, false), true);
	assert.equal(botPaneResizable('botThread', 861, false), true);
	assert.equal(botPaneResizable('botThread', 860, false), false);
	assert.equal(botPaneResizable('botThread', 859, false), false);
	// The bot tab's own width decides, whatever the window's is.
	assert.equal(botPaneResizable('botThread', 861, true), true);
});
