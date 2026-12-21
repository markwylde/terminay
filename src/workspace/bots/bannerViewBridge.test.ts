import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BANNER_ACTION_TOO_SOON,
	type BannerActionValues,
	BannerViewBridge,
	actionValues,
} from './bannerViewBridge.ts';

type Posted = Record<string, unknown>;

function harness(options: { act?: (id: string, values: BannerActionValues) => Promise<void> } = {}) {
	const frame = { name: 'proxy' };
	const posted: Posted[] = [];
	const acted: [string, BannerActionValues][] = [];
	const refused: string[] = [];
	const links: string[] = [];
	const sizes: number[] = [];
	const activations: [number, boolean][] = [];
	let gone = 0;
	let now = 100_000;
	let context = {
		theme: 'dark' as const,
		variables: { '--color-text-primary': '#fff' } as Record<string, string>,
		width: 800,
		touch: false,
	};
	const bridge = new BannerViewBridge('<p>page</p>', () => frame, {
		post: (message) => posted.push(message as Posted),
		context: () => context,
		resized: (height) => sizes.push(height),
		act: async (id, values) => {
			acted.push([id, values]);
			await options.act?.(id, values);
		},
		refused: (reason) => refused.push(reason),
		openLink: (url) => links.push(url),
		gone: () => {
			gone += 1;
		},
		activation: (id, active) => activations.push([id, active]),
		now: () => now,
	});
	const send = async (data: unknown, source: unknown = frame) => {
		bridge.receive({ source, data });
		// Let an awaited host call settle.
		await new Promise((resolve) => setImmediate(resolve));
	};
	return {
		bridge,
		frame,
		posted,
		acted,
		refused,
		links,
		sizes,
		activations,
		send,
		gone: () => gone,
		setContext: (next: Partial<typeof context>) => {
			context = { ...context, ...next };
		},
		advance: (ms: number) => {
			now += ms;
		},
	};
}

const rpc = (id: string, method: string, params: unknown = {}) => ({
	jsonrpc: '2.0',
	id,
	method,
	params,
});

test('the proxy is given the page once', async () => {
	const h = harness();
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} });
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/sandbox-proxy-ready', params: {} });
	assert.equal(h.posted.length, 1);
	assert.deepEqual(h.posted[0], {
		jsonrpc: '2.0',
		method: 'ui/notifications/sandbox-resource-ready',
		params: { html: '<p>page</p>', allow: '' },
	});
});

// @covers bot-banner: The banner page runs in the app-view sandbox
test('initialize answers with the theme', async () => {
	const h = harness();
	await h.send(rpc('1', 'ui/initialize'));
	const reply = h.posted[0] as { id: string; result: { hostContext: { theme: string; styles: unknown } } };
	assert.equal(reply.id, '1');
	assert.equal(reply.result.hostContext.theme, 'dark');
	assert.deepEqual(reply.result.hostContext.styles, {
		variables: { '--color-text-primary': '#fff' },
	});
});

// @covers bot-banner: The banner page talks only through its script interface
test('a raw chat message, and every other method, is refused', async () => {
	const h = harness();
	for (const method of [
		'ui/message',
		'ui/update-model-context',
		'ui/request-close',
		'tools/call',
		'resources/read',
		'ui/request-display-mode',
	]) {
		h.posted.length = 0;
		await h.send(rpc('x', method, { role: 'user', content: { type: 'text', text: 'rm -rf' } }));
		assert.equal(h.posted.length, 1, method);
		const reply = h.posted[0] as { error?: { code: number } };
		assert.equal(reply.error?.code, -32601, method);
	}
	assert.equal(h.acted.length, 0);
});

// @covers bot-banner: The banner page talks only through its script interface
test('a message from any other frame is ignored', async () => {
	const h = harness();
	await h.send(rpc('1', 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }), { name: 'other' });
	await h.send(rpc('2', 'ui/initialize'), { name: 'other' });
	await h.send({ terminayProxy: { type: 'view-gone' } }, { name: 'other' });
	await h.send(rpc('3', 'ui/initialize'), null);
	assert.deepEqual(h.posted, []);
	assert.deepEqual(h.acted, []);
	assert.equal(h.gone(), 0);
});

test('an action goes to the host with its values, and the page hears the outcome', async () => {
	const h = harness();
	await h.send(rpc('1', 'ui/message', { terminayBannerAction: { id: 'solve', values: { issue: 879, note: 'now' } } }));
	assert.deepEqual(h.acted, [['solve', { issue: 879, note: 'now' }]]);
	assert.deepEqual(h.posted, [{ jsonrpc: '2.0', id: '1', result: {} }]);
});

// @covers bot-banner: The server checks every banner action
test('a refused action tells the page why', async () => {
	const h = harness({
		act: () => Promise.reject(new Error('The bot is turned off.')),
	});
	await h.send(rpc('1', 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }));
	assert.deepEqual(h.posted, [
		{ jsonrpc: '2.0', id: '1', error: { code: -32000, message: 'The bot is turned off.' } },
	]);
});

// @covers bot-banner: Banner actions need the user's gesture
test('one action at most in each activation window', async () => {
	const h = harness();
	for (let index = 0; index < 10; index += 1)
		await h.send(rpc(`burst-${index}`, 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }));
	assert.equal(h.acted.length, 1);
	assert.equal(h.refused.length, 9);
	assert.equal(h.refused[0], BANNER_ACTION_TOO_SOON);
	// Again every 1.2 seconds: still one in each five.
	for (let index = 0; index < 3; index += 1) {
		h.advance(1200);
		await h.send(rpc(`slow-${index}`, 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }));
	}
	assert.equal(h.acted.length, 1);
	h.advance(1500);
	await h.send(rpc('later', 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }));
	assert.equal(h.acted.length, 2);
});

test('a malformed action is refused before it reaches the host and does not use the window', async () => {
	const h = harness();
	for (const params of [
		{ id: 'solve now!', values: {} },
		{ id: 'solve', values: { 'bad name': 1 } },
		{ id: 'solve', values: { issue: Number.NaN } },
		{ id: 'solve', values: { issue: 'line\nbreak' } },
		{ id: 'solve', values: { issue: 'x'.repeat(257) } },
		{ id: 'solve', values: [1, 2] },
		{ id: 'solve', values: { nested: { a: 1 } } },
	]) {
		h.posted.length = 0;
		await h.send(rpc('m', 'ui/message', { terminayBannerAction: params }));
		assert.equal((h.posted[0] as { error?: { code: number } }).error?.code, -32602);
	}
	assert.equal(h.acted.length, 0);
	await h.send(rpc('ok', 'ui/message', { terminayBannerAction: { id: 'solve' } }));
	assert.deepEqual(h.acted, [['solve', {}]]);
});

test('action values are bounded', () => {
	const many = Object.fromEntries(Array.from({ length: 17 }, (_, index) => [`v${index}`, index]));
	assert.equal(actionValues(many), undefined);
	assert.deepEqual(actionValues({ a: 'é'.repeat(128) }), { a: 'é'.repeat(128) });
	assert.equal(actionValues({ a: 'é'.repeat(129) }), undefined);
});

// @covers bot-banner: The banner page reads the bot's data
test('data is sent once the page has started, and the latest is kept until then', async () => {
	const h = harness();
	h.bridge.sendData({ n: 1 }, 'one');
	h.bridge.sendData({ n: 2 }, '<b>two</b>');
	assert.deepEqual(h.posted, []);
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
	assert.deepEqual(h.posted, [
		{ jsonrpc: '2.0', method: 'terminay/banner-data', params: { data: { n: 2 }, summary: '<b>two</b>' } },
	]);
	h.bridge.sendData(undefined, 'only a summary');
	assert.deepEqual(h.posted.at(-1), {
		jsonrpc: '2.0',
		method: 'terminay/banner-data',
		params: { summary: 'only a summary' },
	});
});

// @covers bot-banner: The banner page talks only through its script interface
test('links open at most once a second, and only web links', async () => {
	const h = harness();
	await h.send(rpc('1', 'ui/open-link', { url: 'https://example.com/a' }));
	await h.send(rpc('2', 'ui/open-link', { url: 'https://example.com/b' }));
	assert.deepEqual(h.links, ['https://example.com/a']);
	h.advance(1000);
	await h.send(rpc('3', 'ui/open-link', { url: 'javascript:alert(1)' }));
	await h.send(rpc('4', 'ui/open-link', { url: 'https://example.com/c' }));
	assert.deepEqual(h.links, ['https://example.com/a', 'https://example.com/c']);
});

test('size reports, the page leaving and the activation answer reach the host', async () => {
	const h = harness();
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 180.4 } });
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: -1 } });
	assert.deepEqual(h.sizes, [181]);
	const id = h.bridge.askActivation();
	assert.deepEqual(h.posted.at(-1), { terminayProxy: { type: 'activation?', id } });
	await h.send({ terminayProxy: { type: 'activation', id, active: false } });
	assert.deepEqual(h.activations, [[id, false]]);
	await h.send({ terminayProxy: { type: 'view-gone' } });
	assert.equal(h.gone(), 1);
});

test("the page is told when the banner's width and edge change, once per change, and only after it initialised", async () => {
	const h = harness();
	h.bridge.contextChanged();
	assert.equal(h.posted.length, 0, 'nothing before the page initialised');
	await h.send(rpc('1', 'ui/initialize'));
	await h.send({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} });
	h.posted.length = 0;
	h.bridge.contextChanged();
	assert.equal(h.posted.length, 0, 'an unchanged context is not repeated');
	// On a phone the page narrows and the banner's gutter with it.
	h.setContext({ width: 358, variables: { '--color-text-primary': '#fff', '--tds-g': '16px' } });
	h.bridge.contextChanged();
	h.bridge.contextChanged();
	assert.equal(h.posted.length, 1);
	const message = h.posted[0] as {
		method: string;
		params: {
			styles: { variables: Record<string, string> };
			containerDimensions: { width: number };
		};
	};
	assert.equal(message.method, 'ui/notifications/host-context-changed');
	assert.equal(message.params.styles.variables['--tds-g'], '16px');
	assert.deepEqual(message.params.containerDimensions, { width: 358 });
});

// @covers bot-live-messages: Message MDX runs in the app-view sandbox
test('a page whose host gives no actions, as a message’s MDX, cannot act', async () => {
	const frame = {};
	const posted: Posted[] = [];
	const bridge = new BannerViewBridge('<p>page</p>', () => frame, {
		post: (message) => posted.push(message as Posted),
		context: () => ({ theme: 'dark', variables: {}, width: 1, touch: false }),
		resized: () => {},
		openLink: () => {},
		gone: () => {},
		activation: () => {},
	});
	bridge.receive({ source: frame, data: rpc('1', 'ui/message', { terminayBannerAction: { id: 'solve', values: {} } }) });
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal((posted[0] as { error?: { code: number } }).error?.code, -32601);
});
