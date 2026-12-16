import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotBannerState, BotRuntimeEventPage } from '@terminay/protocol';
import { botBannerCap } from '@terminay/protocol';
import {
	BOT_BANNER_COLLAPSED_STORAGE_KEY,
	type BannerFit,
	BannerFitReporter,
	bannerFrameHeight,
	followBotBanner,
	parseCollapsedBanners,
	recallBannerCollapsed,
	rememberBannerCollapsed,
} from './botBannerModel.ts';
import { bannerOrigins } from './threadModel.ts';

// @covers bot-banner: The banner's height follows its content up to a cap
// @covers bot-banner: The banner's content height is measured from its body
test('the page is drawn at the cap until it reports, then at its content up to the cap', () => {
	const wide = botBannerCap(960);
	const phone = botBannerCap(390);
	assert.equal(wide, 400);
	assert.equal(phone, 300);
	assert.equal(botBannerCap(600), 400);
	assert.equal(botBannerCap(599.5), 300);
	assert.equal(bannerFrameHeight(undefined, wide), 400);
	assert.equal(bannerFrameHeight(180, wide), 180);
	assert.equal(bannerFrameHeight(179.2, wide), 180);
	assert.equal(bannerFrameHeight(500, phone), 300);
	assert.equal(bannerFrameHeight(420, wide), 400);
	assert.equal(bannerFrameHeight(0, wide), 400);
	assert.equal(bannerFrameHeight(Number.NaN, phone), 300);
});

function withStorage(run: () => void): void {
	const values = new Map<string, string>();
	const storage = {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
	};
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
	try {
		run();
	} finally {
		if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
		else Reflect.deleteProperty(globalThis, 'localStorage');
	}
}

// @covers bot-banner: Collapsed state is remembered on the device
test('a banner is expanded until the user collapses it, per server and bot', () => {
	withStorage(() => {
		assert.equal(recallBannerCollapsed('server-a', 'bot-1'), false);
		rememberBannerCollapsed('server-a', 'bot-1', true);
		assert.equal(recallBannerCollapsed('server-a', 'bot-1'), true);
		// Another bot, or the same bot on another server, is its own choice.
		assert.equal(recallBannerCollapsed('server-a', 'bot-2'), false);
		assert.equal(recallBannerCollapsed('server-b', 'bot-1'), false);
		// Nothing about the banner itself is in the key, so a replaced banner stays collapsed.
		assert.equal(recallBannerCollapsed('server-a', 'bot-1'), true);
		rememberBannerCollapsed('server-a', 'bot-1', false);
		assert.equal(recallBannerCollapsed('server-a', 'bot-1'), false);
		// Ids that could run together are kept apart.
		rememberBannerCollapsed('a:b', 'c', true);
		assert.equal(recallBannerCollapsed('a', 'b:c'), false);
	});
});

test('a malformed remembered value means every banner is expanded', () => {
	assert.deepEqual(parseCollapsedBanners('{"x":1}'), []);
	assert.deepEqual(parseCollapsedBanners('not json'), []);
	assert.deepEqual(parseCollapsedBanners(null), []);
	withStorage(() => {
		globalThis.localStorage.setItem(BOT_BANNER_COLLAPSED_STORAGE_KEY, '[1, null]');
		assert.equal(recallBannerCollapsed('s', 'b'), false);
	});
});

function reporterHarness() {
	let now = 10_000;
	const sent: BannerFit[] = [];
	const timers: { at: number; run: () => void }[] = [];
	const reporter = new BannerFitReporter({
		send: (fit) => sent.push(fit),
		now: () => now,
		setTimeout: (run, ms) => {
			const timer = { at: now + ms, run };
			timers.push(timer);
			return timer;
		},
		clearTimeout: (handle) => {
			const at = timers.indexOf(handle as (typeof timers)[number]);
			if (at >= 0) timers.splice(at, 1);
		},
	});
	const advance = (ms: number) => {
		now += ms;
		for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
			if (timer.at > now) continue;
			timers.splice(timers.indexOf(timer), 1);
			timer.run();
		}
	};
	return { reporter, sent, advance, timers };
}

// @covers bot-banner: The workspace reports how the banner fits
test('fit is sent on the first size report, then only on change, at most once a second', () => {
	const { reporter, sent, advance } = reporterHarness();
	const fit = (contentHeight: number, width = 800): BannerFit => ({
		contentRevision: 2,
		width,
		contentHeight,
	});
	reporter.measured(fit(180));
	assert.deepEqual(sent, [fit(180)]);
	// The same measure again is not news.
	advance(5000);
	reporter.measured(fit(180));
	assert.equal(sent.length, 1);
	// Changes inside a second: only the latest is sent, when the second ends.
	reporter.measured(fit(200));
	assert.equal(sent.length, 2);
	advance(100);
	reporter.measured(fit(210));
	reporter.measured(fit(220));
	assert.equal(sent.length, 2);
	advance(900);
	assert.deepEqual(sent.at(-1), fit(220));
	assert.equal(sent.length, 3);
	// Back to what was last sent within the second: nothing more.
	advance(200);
	reporter.measured(fit(221));
	reporter.measured(fit(220));
	advance(1000);
	assert.equal(sent.length, 3);
});

// @covers bot-banner: The workspace reports how the banner fits
test('a collapsed banner sends nothing more', () => {
	const { reporter, sent, advance, timers } = reporterHarness();
	reporter.measured({ contentRevision: 1, width: 390, contentHeight: 420 });
	reporter.measured({ contentRevision: 1, width: 390, contentHeight: 430 });
	reporter.stop();
	assert.equal(timers.length, 0);
	advance(2000);
	assert.equal(sent.length, 1);
	assert.deepEqual(sent[0], { contentRevision: 1, width: 390, contentHeight: 420 });
});

function fakeClient(events: BotRuntimeEventPage[]) {
	let reads = 0;
	let revision = 0;
	const watchers = new Set<() => void>();
	const queue = [...events];
	const client = {
		banner: async (): Promise<BotBannerState> => {
			reads += 1;
			revision += 1;
			return { banner: null, revision, eventsCursor: `c${reads}` };
		},
		events: async (): Promise<BotRuntimeEventPage> =>
			queue.shift() ?? { items: [], nextCursor: 'end', hasMore: false, gap: false },
		watch: (_botId: string, listener: () => void) => {
			watchers.add(listener);
			return () => watchers.delete(listener);
		},
	};
	return {
		client: client as unknown as Parameters<typeof followBotBanner>[0],
		reads: () => reads,
		push: () => {
			for (const watcher of watchers) watcher();
		},
		watching: () => watchers.size,
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const event = (type: string) => ({
	sequence: 1,
	type,
	subjectId: 'bot',
	revision: 1,
	at: 0,
});

for (const [name, page] of [
	['a banner change', { items: [event('banner.changed')], nextCursor: 'n', hasMore: false, gap: false }],
	['a cleared chat', { items: [event('messages.cleared')], nextCursor: 'n', hasMore: false, gap: false }],
	['a gap', { items: [], nextCursor: 'n', hasMore: false, gap: true }],
] as const)
	// @covers bot-banner: The banner sits under the bot tab header
	test(`the banner is read again after ${name}`, async () => {
		const fake = fakeClient([page]);
		const states: BotBannerState[] = [];
		const stop = followBotBanner(fake.client, 'bot', {
			state: (state) => states.push(state),
			error: (error) => assert.fail(String(error)),
		});
		await settle();
		assert.equal(fake.reads(), 2);
		assert.deepEqual(
			states.map((state) => state.revision),
			[1, 2],
		);
		stop();
		assert.equal(fake.watching(), 0);
	});

test('other events do not read the banner again', async () => {
	const fake = fakeClient([
		{
			items: [event('message.posted'), event('message.edited')],
			nextCursor: 'n',
			hasMore: false,
			gap: false,
		},
	]);
	const stop = followBotBanner(fake.client, 'bot', { state: () => {}, error: () => {} });
	await settle();
	fake.push();
	await settle();
	assert.equal(fake.reads(), 1);
	stop();
});

// @covers bot-message-log: A banner action's message records its origin
test('a user message a banner action posted is labelled; other messages are not', () => {
	const origin = { kind: 'banner', actionId: 'solve', label: 'Solve', values: { issue: 879 } } as const;
	assert.deepEqual(
		[
			...bannerOrigins([
				{ id: 'a', author: 'user', origin },
				{ id: 'b', author: 'user' },
				{ id: 'c', author: 'bot', origin },
			]),
		],
		['a'],
	);
});
