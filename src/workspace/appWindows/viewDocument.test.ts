import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_BANNER_KIT_CSS } from '@terminay/protocol';
import {
	buildViewDocument,
	inertJsonLiteral,
	viewAllowAttribute,
	viewContentSecurityPolicy,
} from './viewDocument.ts';

const directive = (policy: string, name: string): string | undefined =>
	policy
		.split(';')
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${name} `));

// @covers terminal-app-windows: View network policy by source
test('an agent-authored view may load from and connect to any https origin', () => {
	const policy = viewContentSecurityPolicy({ kind: 'agent' });
	assert.equal(directive(policy, 'default-src'), "default-src 'none'");
	assert.equal(directive(policy, 'script-src'), "script-src 'unsafe-inline' https: blob:");
	assert.equal(directive(policy, 'connect-src'), 'connect-src https: wss:');
	assert.equal(directive(policy, 'object-src'), "object-src 'none'");
	assert.equal(directive(policy, 'form-action'), "form-action 'none'");
	// Whatever an agent passes as csp is ignored: its policy is fixed.
	assert.equal(
		viewContentSecurityPolicy({ kind: 'agent' }, { connectDomains: ['https://x.example'] }),
		policy,
	);
});

// @covers terminal-app-windows: View network policy by source
test('an MCP App with declared domains gets exactly those origins', () => {
	const policy = viewContentSecurityPolicy(
		{ kind: 'mcp-app' },
		{
			connectDomains: ['https://api.example', 'wss://live.example:8443'],
			resourceDomains: ['https://cdn.example'],
			frameDomains: ['https://embed.example'],
		},
	);
	assert.equal(directive(policy, 'connect-src'), 'connect-src https://api.example wss://live.example:8443');
	assert.equal(directive(policy, 'script-src'), "script-src 'unsafe-inline' https://cdn.example");
	assert.equal(directive(policy, 'img-src'), 'img-src data: blob: https://cdn.example');
	assert.equal(directive(policy, 'frame-src'), 'frame-src https://embed.example');
	assert.equal(directive(policy, 'base-uri'), "base-uri 'none'");
});

test('an MCP App that declares nothing may reach nothing', () => {
	const policy = viewContentSecurityPolicy({ kind: 'mcp-app' });
	assert.equal(directive(policy, 'connect-src'), "connect-src 'none'");
	assert.equal(directive(policy, 'frame-src'), "frame-src 'none'");
	assert.equal(directive(policy, 'script-src'), "script-src 'unsafe-inline'");
	assert.equal(directive(policy, 'img-src'), 'img-src data: blob:');
});

test('a declared value cannot inject a directive, a keyword, or another scheme', () => {
	const policy = viewContentSecurityPolicy(
		{ kind: 'mcp-app' },
		{
			connectDomains: [
				"https://ok.example; script-src *",
				"'unsafe-eval'",
				'*',
				'http://plain.example',
				'https://ok.example',
				'data:',
				'https://a.example https://b.example',
				'https://*.wild.example',
			],
		},
	);
	assert.equal(
		directive(policy, 'connect-src'),
		'connect-src https://ok.example https://*.wild.example',
	);
	assert.equal(policy.split('script-src').length, 2);
});

test('the policy is the first thing in the document, ahead of the author’s markup', () => {
	const built = buildViewDocument({
		html: '<html><head><script>window.early = 1</script></head><body>hi</body></html>',
		source: { kind: 'mcp-app' },
	});
	const meta = built.html.indexOf('http-equiv="Content-Security-Policy"');
	assert.ok(meta > 0 && meta < built.html.indexOf('window.early'));
	assert.ok(built.html.startsWith('<!doctype html><meta'));
	// An MCP App speaks the protocol itself: nothing else is injected.
	assert.equal(built.html.includes('window, \'terminay\''), false);
	assert.equal(built.html.includes('<style>'), false);
});

test('an existing doctype stays first so the view is not in quirks mode', () => {
	const built = buildViewDocument({
		html: '  <!DOCTYPE html>\n<html><body>hi</body></html>',
		source: { kind: 'mcp-app' },
	});
	assert.ok(built.html.startsWith('  <!DOCTYPE html><meta http-equiv'));
	assert.equal(built.html.match(/<!doctype/giu)?.length, 1);
});

// @covers terminal-app-windows: Agent-authored views need no protocol code
test('an agent-authored view gets the bootstrap before its own content', () => {
	const built = buildViewDocument({ html: '<h1>Hello world</h1>', source: { kind: 'agent' } });
	const bootstrap = built.html.indexOf("'terminay'");
	assert.ok(bootstrap > 0 && bootstrap < built.html.indexOf('<h1>Hello world</h1>'));
	assert.match(built.html, /ui\/initialize/u);
	assert.match(built.html, /ui\/notifications\/size-changed/u);
	assert.match(built.html, /sendMessage/u);
	assert.equal(built.allow, '');
});

test('the policy attribute cannot be closed by a declared value', () => {
	const built = buildViewDocument({
		html: '<p>x</p>',
		source: { kind: 'mcp-app' },
		csp: { connectDomains: ['https://ok.example"><script>alert(1)</script>'] },
	});
	assert.equal(built.html.includes('<script>alert(1)</script>'), false);
});

test('only an MCP App may be granted the permissions its resource asked for', () => {
	assert.equal(
		viewAllowAttribute({ kind: 'mcp-app' }, { clipboardWrite: {}, camera: {}, usb: {} }),
		'camera; clipboard-write',
	);
	assert.equal(viewAllowAttribute({ kind: 'mcp-app' }, undefined), '');
	assert.equal(viewAllowAttribute({ kind: 'agent' }, { camera: {} }), '');
});

test("window data reaches an agent-authored document as a value and never as markup or code", () => {
	const hostile = {
		markup: '</script><script>alert(1)</script><!--',
		separators: 'a\u2028b\u2029c',
		entity: '&lt;',
		__proto__: { polluted: true },
		nested: [1, { deep: 'x' }],
	};
	const literal = inertJsonLiteral(hostile);
	assert.ok(literal !== undefined);
	for (const forbidden of ['<', '>', '&', '\u2028', '\u2029'])
		assert.ok(!literal.includes(forbidden), `literal contains ${JSON.stringify(forbidden)}`);
	// Evaluated as script, it is exactly the value that was given.
	const value = new Function(`return ${literal}`)() as typeof hostile;
	assert.deepEqual(JSON.parse(JSON.stringify(value)), JSON.parse(JSON.stringify(hostile)));
	assert.equal(({} as { polluted?: boolean }).polluted, undefined);
	assert.equal(Object.getPrototypeOf(value), Object.prototype);

	const built = buildViewDocument({
		html: '<!doctype html><script>document.title = String(window.terminay.data.nested.length)</script>',
		source: { kind: 'agent' },
		data: hostile,
	});
	// The data is in scope of the bootstrap, ahead of the author's script.
	const dataAt = built.html.indexOf('const terminayData=JSON.parse(');
	assert.ok(dataAt > 0);
	assert.ok(dataAt < built.html.indexOf('document.title'));
	// Nothing in the data closed the bootstrap's script element early.
	assert.ok(!built.html.includes('<script>alert(1)'));
	assert.equal(built.html.split('</script>').length, buildViewDocument({ html: '<!doctype html><script>document.title = String(window.terminay.data.nested.length)</script>', source: { kind: 'agent' } }).html.split('</script>').length);
});

test('a document without data, and an MCP App view, get no data in scope', () => {
	assert.ok(!buildViewDocument({ html: '<p>x</p>', source: { kind: 'agent' } }).html.includes('terminayData='));
	assert.ok(!buildViewDocument({ html: '<p>x</p>', source: { kind: 'mcp-app' }, data: { a: 1 } }).html.includes('terminayData'));
	assert.equal(inertJsonLiteral(undefined), undefined);
	assert.equal(inertJsonLiteral(() => 1), undefined);
	assert.equal(inertJsonLiteral(null), 'JSON.parse("null")');
});

test('an agent-authored view is told whether a message may carry files, and an MCP App view is not', () => {
	const offered = buildViewDocument({ html: '<p>x</p>', source: { kind: 'agent' }, attachments: true }).html;
	assert.ok(offered.includes('const terminayAttachments=true;'));
	const both = buildViewDocument({ html: '<p>x</p>', source: { kind: 'agent' }, attachments: true, data: { a: 1 } }).html;
	assert.ok(both.includes('const terminayData=JSON.parse('));
	assert.ok(both.includes('const terminayAttachments=true;'));
	assert.ok(!buildViewDocument({ html: '<p>x</p>', source: { kind: 'agent' } }).html.includes('terminayAttachments=true'));
	assert.ok(!buildViewDocument({ html: '<p>x</p>', source: { kind: 'agent' }, attachments: false }).html.includes('terminayAttachments=true'));
	assert.ok(!buildViewDocument({ html: '<p>x</p>', source: { kind: 'mcp-app' }, attachments: true }).html.includes('terminayAttachments'));
});

test('a previewed project file may reach nothing and cannot widen that', () => {
	const expected =
		"default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline' data:; " +
		"img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; " +
		"frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; webrtc 'block'";
	assert.equal(viewContentSecurityPolicy({ kind: 'file' }), expected);
	// Declared origins belong to an MCP App's resource; a file has none to give.
	assert.equal(
		viewContentSecurityPolicy(
			{ kind: 'file' },
			{
				resourceDomains: ['https://cdn.example.com'],
				connectDomains: ['https://api.example.com'],
				frameDomains: ['https://frames.example.com'],
				baseUriDomains: ['https://base.example.com'],
			},
		),
		expected,
	);
	assert.equal(
		viewAllowAttribute({ kind: 'file' }, { camera: {}, microphone: {}, clipboardWrite: {} }),
		'',
	);
});

test('a previewed project file gets the policy first, its own link handling, and no mirror loader', () => {
	const built = buildViewDocument({
		html: '<!DOCTYPE html><html><head><title>t</title></head><body>hi</body></html>',
		source: { kind: 'file' },
		permissions: { camera: {} },
	});
	assert.equal(built.allow, '');
	assert.ok(
		built.html.startsWith(
			'<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'',
		),
	);
	assert.ok(built.html.includes("method: 'ui/open-link'"));
	assert.ok(built.html.includes("terminayPreview: 'ready'"));
	// A relative link would resolve against the workspace's own origin.
	assert.ok(built.html.includes('if (!/^https?:\\/\\//i.test(raw)) return;'));
	assert.equal(built.html.includes('terminayMirror'), false);
	assert.ok(built.html.endsWith('<body>hi</body></html>'));
});

// @covers bot-banner: The banner page has no network
test('a banner may reach nothing, as a previewed file may not', () => {
	const policy = viewContentSecurityPolicy({ kind: 'banner' });
	assert.equal(policy, viewContentSecurityPolicy({ kind: 'file' }));
	assert.equal(directive(policy, 'connect-src'), "connect-src 'none'");
	assert.equal(directive(policy, 'frame-src'), "frame-src 'none'");
	assert.equal(
		viewContentSecurityPolicy({ kind: 'banner' }, { connectDomains: ['https://api.example.com'] }),
		policy,
	);
	assert.equal(viewAllowAttribute({ kind: 'banner' }, { camera: {} }), '');
});

// @covers bot-banner: The banner page runs in the app-view sandbox
// @covers bot-banner: The banner page has no network
// @covers bot-banner: The banner page talks only through its script interface
// @covers bot-banner: Every banner page starts with Terminay's kit
// @covers bot-banner: The banner's content height is measured from its body
test('a banner gets the policy first, its bootstrap before its content, and no mirror loader', () => {
	const built = buildViewDocument({
		html: '<!doctype html><h1>Next train</h1><script>window.terminay.onData(() => {})</script>',
		source: { kind: 'banner' },
		data: { next: '07:42' },
	});
	assert.equal(built.allow, '');
	assert.ok(built.html.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"'));
	assert.ok(built.html.includes("connect-src 'none'"));
	assert.equal(built.html.includes('terminayMirror'), false);
	const bootstrap = built.html.indexOf("'terminay'");
	assert.ok(bootstrap > 0 && bootstrap < built.html.indexOf('<h1>Next train</h1>'));
	const dataAt = built.html.indexOf('const terminayData=JSON.parse(');
	assert.ok(dataAt > 0 && dataAt < bootstrap);
	// Its interface: data, onData, act and openLink, and no way to send words.
	assert.match(built.html, /get data\(\)/u);
	assert.match(built.html, /onData: \(listener\)/u);
	assert.match(built.html, /act: \(id, values\) => request\('ui\/message', \{ terminayBannerAction: /u);
	assert.match(built.html, /openLink: \(url\) => request\('ui\/open-link'/u);
	assert.match(built.html, /'terminay\/banner-data'/u);
	assert.equal(built.html.includes('sendMessage'), false);
	// The only ui/message the page can send is an action call.
	assert.equal(built.html.split("'ui/message'").length - 1, 1);
	// The handshake, the theme, and the content's height.
	assert.match(built.html, /ui\/initialize/u);
	assert.match(built.html, /setProperty\(name, variables\[name\]\)/u);
	assert.match(built.html, /ui\/notifications\/size-changed/u);
	assert.match(built.html, /body\.scrollHeight/u);
	assert.match(built.html, /html\{overflow:hidden!important\}/u);
	// Terminay's kit comes before the page, so the page's own CSS wins.
	const kit = built.html.indexOf(BOT_BANNER_KIT_CSS);
	assert.ok(kit > 0 && kit < built.html.indexOf('<h1>Next train</h1>'));
	// Only a link written out in full is a web link.
	assert.ok(built.html.includes('if (!/^https?:\\/\\//i.test(raw)) return;'));
});

// @covers bot-banner: The banner page reads the bot's data
// @covers bot-banner: The banner page talks only through its script interface
test('the banner bootstrap runs: frozen data, onData with a frozen copy, act and openLink as requests', async () => {
	const built = buildViewDocument({ html: '<p>x</p>', source: { kind: 'banner' }, data: { n: 1 } });
	const script = /<script>(\{const terminayData=[\s\S]*?)<\/script>/u.exec(built.html)?.[1];
	assert.ok(script);
	const posted: Record<string, unknown>[] = [];
	type Listener = (event: { source: unknown; data: unknown }) => void;
	const listeners: Listener[] = [];
	const parent = { postMessage: (message: Record<string, unknown>) => posted.push(message) };
	const window: Record<string, unknown> = {};
	const documentStub = { readyState: 'loading', documentElement: { style: { setProperty() {} } } };
	new Function('window', 'parent', 'document', 'addEventListener', 'ResizeObserver', script)(
		window,
		parent,
		documentStub,
		(type: string, listener: Listener) => {
			if (type === 'message') listeners.push(listener);
		},
		class {
			observe() {}
		},
	);
	const terminay = window.terminay as {
		data: { n: number };
		onData: (listener: (data: unknown, summary?: string) => void) => () => void;
		act: (id: string, values: unknown) => Promise<unknown>;
		openLink: (url: string) => Promise<unknown>;
	};
	assert.ok(Object.isFrozen(terminay));
	assert.ok(Object.isFrozen(terminay.data));
	assert.equal(terminay.data.n, 1);
	const heard: [unknown, unknown][] = [];
	terminay.onData((data, summary) => heard.push([data, summary]));
	const deliver = (source: unknown, data: unknown) => {
		for (const listener of listeners) listener({ source, data });
	};
	// Only the proxy above the page speaks for the host.
	deliver({}, { jsonrpc: '2.0', method: 'terminay/banner-data', params: { data: { n: 9 }, summary: 'x' } });
	assert.equal(heard.length, 0);
	deliver(parent, {
		jsonrpc: '2.0',
		method: 'terminay/banner-data',
		params: { data: { n: 2 }, summary: '<b>2</b>' },
	});
	assert.equal(heard.length, 1);
	assert.deepEqual(heard[0], [{ n: 2 }, '<b>2</b>']);
	assert.ok(Object.isFrozen(heard[0]?.[0]));
	assert.equal(terminay.data.n, 2);

	const acted = terminay.act('solve', { issue: 879 });
	const call = posted.at(-1);
	assert.equal(call?.method, 'ui/message');
	assert.deepEqual(call?.params, { terminayBannerAction: { id: 'solve', values: { issue: 879 } } });
	deliver(parent, { jsonrpc: '2.0', id: call?.id, error: { code: -32000, message: 'Action not declared' } });
	await assert.rejects(acted, /Action not declared/u);

	const opened = terminay.openLink('https://example.com/');
	const link = posted.at(-1);
	assert.equal(link?.method, 'ui/open-link');
	assert.deepEqual(link?.params, { url: 'https://example.com/' });
	deliver(parent, { jsonrpc: '2.0', id: link?.id, result: {} });
	assert.deepEqual(await opened, {});
});

// @covers bot-banner: The banner page is painted as part of its card
test('the banner kit paints the page in the card colour and pads it to the strip edge', async () => {
	const { readFileSync } = await import('node:fs');
	const css = readFileSync(new URL('../bots/bots.css', import.meta.url), 'utf8');
	const rule = (selector: string): string =>
		new RegExp(`^${selector.replaceAll('.', '\\.')} \\{([^}]*)\\}`, 'mu').exec(css)?.[1] ?? '';
	// The card and the page behind the frame are one colour.
	assert.match(rule('.bots-banner'), /background: var\(--tds-row\);/u);
	assert.match(rule('.bots-banner__frame'), /background: transparent;/u);
	assert.ok(BOT_BANNER_KIT_CSS.includes(':where(html){background:var(--tds-row)}'), 'the page is painted in the card colour');
	// The page's body is padded to the edge the strip uses.
	const stripInline = /padding: \S+ (var\(--tds-g\));/u.exec(rule('.bots-banner__strip'))?.[1];
	assert.equal(stripInline, 'var(--tds-g)');
	assert.match(BOT_BANNER_KIT_CSS, /:where\(body\)\{[^}]*padding:\S+ var\(--tds-g\)/u);
	assert.match(BOT_BANNER_KIT_CSS, /--tds-row:#1f2227/u);
});

// @covers bot-live-messages: Message MDX runs in the app-view sandbox
// @covers bot-live-messages: Message MDX has no network
test('a message’s MDX has the banner’s policy and kit, only links, and scrolls past its cap', () => {
	const source = { kind: 'message' } as const;
	assert.equal(viewContentSecurityPolicy(source), viewContentSecurityPolicy({ kind: 'banner' }));
	assert.equal(viewAllowAttribute(source, { camera: {} }), '');
	const { html } = buildViewDocument({ html: '<!doctype html><div id="terminay-mdx"></div>', source });
	assert.ok(html.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"'));
	assert.equal(html.includes('terminayMirror'), false);
	assert.ok(html.includes(BOT_BANNER_KIT_CSS));
	assert.match(html, /openLink: \(url\)/u);
	assert.equal(html.includes("'ui/message'"), false);
	assert.equal(html.includes('act: (id, values)'), false);
	assert.equal(html.includes('html{overflow:hidden!important}'), false);
	assert.ok(html.includes("toggle('terminay-tall', height > 1200)"));
});
