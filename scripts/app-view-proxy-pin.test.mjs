import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

/**
 * The sandbox proxy is also served by terminay.com for hosted sessions, from a
 * copy of this file (`app/src/app-view.html` there). The two ship separately,
 * so nothing else would notice them drifting apart. terminay.com pins the same
 * digest in `specs/appView.test.mjs`. Change the proxy, copy it there, and
 * update both digests together.
 */
const PROXY_SHA256 = 'be7e75d1b672540021c9c5d5db9f40249af7a3a05a89c1470b706785554c97a4';

test('the sandbox proxy is the one terminay.com serves', async () => {
	const html = await readFile(new URL('../public/app-view.html', import.meta.url));
	assert.equal(
		createHash('sha256').update(html).digest('hex'),
		PROXY_SHA256,
		'public/app-view.html changed: copy it to terminay.com and update the digest in both repositories',
	);
});

/**
 * Runs the proxy's script against a stand-in window: the workspace above it,
 * and a view frame inside it that posts as a page would.
 */
async function proxyWith({ active }) {
	const html = await readFile(new URL('../public/app-view.html', import.meta.url), 'utf8');
	const script = /<script>([\s\S]*?)<\/script>/u.exec(html)?.[1];
	assert.ok(script, 'the proxy has its script');
	const toWorkspace = [];
	const toView = [];
	const listeners = [];
	const view = { postMessage: (message) => toView.push(message) };
	const workspace = { postMessage: (message) => toWorkspace.push(message) };
	const frame = {
		contentWindow: view,
		setAttribute() {},
		addEventListener() {},
		remove() {},
	};
	const document = {
		createElement: (name) => (name === 'iframe' ? frame : {}),
		body: { append() {} },
		head: { append() {} },
	};
	new Function('addEventListener', 'parent', 'window', 'navigator', 'document', script)(
		(type, listener) => type === 'message' && listeners.push(listener),
		workspace,
		{},
		{ userActivation: { isActive: active } },
		document,
	);
	const deliver = (source, data) => {
		for (const listener of listeners) listener({ source, data });
	};
	deliver(workspace, {
		jsonrpc: '2.0',
		method: 'ui/notifications/sandbox-resource-ready',
		params: { html: '<p>banner</p>' },
	});
	toWorkspace.length = 0;
	return { toWorkspace, toView, fromView: (data) => deliver(view, data) };
}

// @covers bot-banner: Banner actions need the user's gesture
test('a banner action is passed on only while the person is using the view', async () => {
	const idle = await proxyWith({ active: false });
	idle.fromView({
		jsonrpc: '2.0',
		id: 'a1',
		method: 'ui/message',
		params: { terminayBannerAction: { id: 'solve', values: {} } },
	});
	assert.deepEqual(idle.toWorkspace, []);
	assert.equal(idle.toView.length, 1);
	assert.equal(idle.toView[0].id, 'a1');
	assert.match(idle.toView[0].error.message, /not using/u);

	const used = await proxyWith({ active: true });
	const call = {
		jsonrpc: '2.0',
		id: 'a2',
		method: 'ui/message',
		params: { terminayBannerAction: { id: 'solve', values: {} } },
	};
	used.fromView(call);
	assert.deepEqual(used.toWorkspace, [call]);
	assert.deepEqual(used.toView, []);
});
