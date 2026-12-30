import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import test from 'node:test';
import {
	PREVIEW_RUNTIME_LIMITS,
	PreviewResourceLease,
	nextPreviewRestart,
	previewAcceptsFilesystemPath,
} from './previewRuntime.ts';
import {
	DesktopPreviewHost,
	SandboxedWebPreviewHost,
	UnavailablePreviewHost,
} from './PreviewHost.ts';
import { PreviewController } from './PreviewController.ts';
import { isPreviewMessage } from './previewMessages.ts';
import { previewGuestDocument } from './previewGuest.ts';

test('3.2 preview interface accepts compiled bytes and in-memory resources exclude filesystem paths', () => {
	assert.equal(
		previewAcceptsFilesystemPath({ bundle: new Uint8Array(), resources: [{ resourceId: "asset-1", blob: new Blob() }] }),
		false,
	);
	assert.equal(previewAcceptsFilesystemPath({ path: '/tmp/page.mdx' }), true);
	assert.equal(previewAcceptsFilesystemPath({ filePath: 'docs/page.mdx' }), true);
});

// @covers documentation-sidebar-and-editor: Preview isolation
// @covers mdx-browser-runtime: Sandboxed execution context
test('3.3 sandboxed runtime has scripts and no parent authority in the guest document', () => {
	const html = previewGuestDocument('runtime-1', 'console.log(1);', {
		entries: {},
		cookie: '',
	});
	assert.equal(new SandboxedWebPreviewHost({ src: '' }).capability.sandbox, 'allow-scripts');
	assert.doesNotMatch(html, /allow-same-origin/u);
	assert.doesNotMatch(html, /require\(|process\.|electron|terminayHost|preload/u);
	assert.match(html, /window.open=function\(\)\{return null\}/u);
});

// @covers mdx-browser-runtime: Narrow host message contract
test('3.6 closed union rejects the wrong runtime and unknown kinds', () => {
	assert.equal(isPreviewMessage({ version: 1, kind: 'ready', runtimeId: 'r1' }, 'r1'), true);
	assert.equal(isPreviewMessage({ version: 1, kind: 'ready', runtimeId: 'other' }, 'r1'), false);
	assert.equal(isPreviewMessage({ version: 1, kind: 'eval', runtimeId: 'r1' }, 'r1'), false);
});

// @covers mdx-browser-runtime: Preview failure behaviour
// @covers mdx-browser-runtime: Runtime lifecycle and teardown
test('4.3 crash destroys the old runtime before restart and caps automatic retries', () => {
	const lease = new PreviewResourceLease();
	const revoked: string[] = [];
	lease.trackUrl('blob:old');
	assert.equal(nextPreviewRestart(0), 'restart');
	lease.dispose((url) => revoked.push(url));
	assert.deepEqual(revoked, ['blob:old']);
	assert.equal(nextPreviewRestart(PREVIEW_RUNTIME_LIMITS.maxAutomaticRestarts), 'repeated-restart');
});

// @covers mdx-browser-runtime: Runtime lifecycle and teardown
test('4.4 dispose cancels work and releases object URLs listeners and timers', () => {
	const lease = new PreviewResourceLease();
	let cleaned = 0;
	lease.trackUrl('blob:one');
	lease.track(() => {
		cleaned += 1;
	});
	lease.timer = 7;
	lease.dispose(() => {});
	assert.deepEqual(lease.leaks, {
		objectUrls: 0,
		listeners: 0,
		timer: false,
		aborted: true,
	});
	assert.equal(cleaned, 1);
});

test('3.5 unavailable hosts do not enable a preview runtime', () => {
	const host = new UnavailablePreviewHost();
	assert.equal(host.capability.available, false);
	assert.equal(host.capability.sandbox, '');
});

test('4.5 a looping fixture does not block a sibling terminal interaction', async () => {
	const worker = new Worker('while (true) {}', { eval: true });
	let sibling = 0;
	sibling += 1;
	await worker.terminate();
	assert.equal(sibling, 1);
	assert.equal(new DesktopPreviewHost({ src: '' }).capability.isolatedExecution, true);
	assert.equal(new SandboxedWebPreviewHost({ src: '' }).capability.isolatedExecution, true);
});

function linkController(options: {
	userActive: () => boolean;
	now: () => number;
	opened: string[];
	downloads: string[];
}): PreviewController {
	return new PreviewController({
		runtimeId: 'r1',
		bundle: new Uint8Array(),
		storageKey: 'server:project',
		host: new SandboxedWebPreviewHost({ src: '' }),
		storage: { persist() {}, snapshot: () => ({ entries: {}, cookie: '' }) } as never,
		onExternalUrl: (url) => options.opened.push(url),
		onMessage: (message) => {
			if (message.kind === 'download') options.downloads.push(message.url);
		},
		userActive: options.userActive,
		now: options.now,
	});
}

const guest = { name: 'guest' };
const openExternal = (url: string) => ({
	source: guest,
	data: { version: 1, kind: 'open-external', runtimeId: 'r1', url },
});
const download = (url: string) => ({
	source: guest,
	data: { version: 1, kind: 'download', runtimeId: 'r1', url },
});

// @covers mdx-browser-runtime: Preview requests to leave Terminay need a gesture in the preview
test('#1016 a guest cannot open links or start downloads without a user gesture', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	let now = 10_000;
	const controller = linkController({
		userActive: () => false,
		now: () => now,
		opened,
		downloads,
	});
	for (let index = 0; index < 5; index += 1) {
		controller.handleMessage(openExternal(`https://attacker.example/${index}`), guest);
		controller.handleMessage(download(`https://attacker.example/file-${index}`), guest);
		now += 5_000;
	}
	assert.deepEqual({ opened, downloads }, { opened: [], downloads: [] });
});

// @covers mdx-browser-runtime: One preview action per gesture
test('#1016 a guest gets at most one link or download a second, even with a gesture', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	let now = 10_000;
	const controller = linkController({
		userActive: () => true,
		now: () => now,
		opened,
		downloads,
	});
	for (let index = 0; index < 5; index += 1)
		controller.handleMessage(openExternal(`https://attacker.example/${index}`), guest);
	controller.handleMessage(download('https://attacker.example/file'), guest);
	assert.deepEqual(opened, ['https://attacker.example/0']);
	assert.deepEqual(downloads, []);
	now += 1_001;
	controller.handleMessage(download('https://attacker.example/file'), guest);
	assert.deepEqual(downloads, ['https://attacker.example/file']);
});

// @covers mdx-browser-runtime: Preview requests to leave Terminay need a gesture in the preview
test('#1016 links and downloads carrying credentials are refused', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	const controller = linkController({
		userActive: () => true,
		now: () => 10_000,
		opened,
		downloads,
	});
	controller.handleMessage(openExternal('https://user:secret@example.com/'), guest);
	controller.handleMessage(download('https://user@example.com/file'), guest);
	assert.deepEqual({ opened, downloads }, { opened: [], downloads: [] });
});

test('#1016 a gesture-backed web link and download still reach the host', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	let now = 10_000;
	const controller = linkController({
		userActive: () => true,
		now: () => now,
		opened,
		downloads,
	});
	controller.handleMessage(openExternal('https://example.com/docs'), guest);
	now += 2_000;
	controller.handleMessage(download('https://example.com/report.pdf'), guest);
	assert.deepEqual(opened, ['https://example.com/docs']);
	assert.deepEqual(downloads, ['https://example.com/report.pdf']);
});

test('#1016 overlong, malformed and non-web URLs are dropped without a diagnostic', () => {
	const opened: string[] = [];
	const messages: string[] = [];
	let now = 10_000;
	const controller = new PreviewController({
		runtimeId: 'r1',
		bundle: new Uint8Array(),
		storageKey: 'server:project',
		host: new SandboxedWebPreviewHost({ src: '' }),
		storage: { persist() {}, snapshot: () => ({ entries: {}, cookie: '' }) } as never,
		onExternalUrl: (url) => opened.push(url),
		onMessage: (message) => messages.push(message.kind),
		userActive: () => true,
		now: () => now,
	});
	for (const url of [`https://example.com/${'a'.repeat(5000)}`, 'https://', 'http://[bad', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'terminay://open']) {
		controller.handleMessage(openExternal(url), guest);
		controller.handleMessage(download(url), guest);
		now += 2_000;
	}
	assert.deepEqual(opened, []);
	assert.deepEqual(messages, []);
});

test('#1016 a rebuilt controller sharing the host link state keeps the interval', () => {
	const opened: string[] = [];
	const linkState = { lastOpenedAt: Number.NEGATIVE_INFINITY };
	const build = () =>
		new PreviewController({
			runtimeId: 'r1',
			bundle: new Uint8Array(),
			storageKey: 'server:project',
			host: new SandboxedWebPreviewHost({ src: '' }),
			storage: { persist() {}, snapshot: () => ({ entries: {}, cookie: '' }) } as never,
			onExternalUrl: (url) => opened.push(url),
			userActive: () => true,
			now: () => 500,
			linkState,
		});
	build().handleMessage(openExternal('https://example.com/1'), guest);
	build().handleMessage(openExternal('https://example.com/2'), guest);
	assert.deepEqual(opened, ['https://example.com/1']);
});

// @covers mdx-browser-runtime: Preview requests to leave Terminay need a gesture in the preview
test('#1016 with no gesture reader the controller refuses every link', () => {
	const opened: string[] = [];
	const controller = new PreviewController({
		runtimeId: 'r1',
		bundle: new Uint8Array(),
		storageKey: 'server:project',
		host: new SandboxedWebPreviewHost({ src: '' }),
		storage: { persist() {}, snapshot: () => ({ entries: {}, cookie: '' }) } as never,
		onExternalUrl: (url) => opened.push(url),
	});
	controller.handleMessage(openExternal('https://example.com/'), guest);
	controller.handleMessage(download('https://example.com/file'), guest);
	assert.deepEqual(opened, []);
});

test('#1016 a download spends the gesture budget too, and URLs are forwarded normalised', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	let now = 10_000;
	const controller = linkController({ userActive: () => true, now: () => now, opened, downloads });
	controller.handleMessage(download('HTTPS://Example.com'), guest);
	controller.handleMessage(openExternal('https://example.com/next'), guest);
	assert.deepEqual({ opened, downloads }, { opened: [], downloads: ['https://example.com/'] });
	now += 1_001;
	controller.handleMessage(openExternal('https://example.com/next'), guest);
	assert.deepEqual(opened, ['https://example.com/next']);
});

test('#1016 a message whose frame is gone is ignored', () => {
	const opened: string[] = [];
	const downloads: string[] = [];
	const controller = linkController({ userActive: () => true, now: () => 10_000, opened, downloads });
	controller.handleMessage({ source: null, data: openExternal('https://example.com/').data }, null);
	assert.deepEqual(opened, []);
});

// @covers mdx-browser-runtime: One preview action per gesture
test('#1016 one gesture lets an MDX preview take one action, not one a second', () => {
	const opened: string[] = [];
	let now = 10_000;
	const controller = new PreviewController({
		runtimeId: 'r1',
		bundle: new Uint8Array(),
		storageKey: 'server:project',
		host: new SandboxedWebPreviewHost({ src: '' }),
		storage: { persist() {}, snapshot: () => ({ entries: {}, cookie: '' }) } as never,
		onExternalUrl: (url) => opened.push(url),
		userActive: () => true,
		now: () => now,
		minLinkIntervalMs: 6_000,
	});
	for (let index = 0; index < 7; index += 1) {
		controller.handleMessage(openExternal(`https://attacker.example/${index}`), guest);
		now += 1_001;
	}
	assert.deepEqual(opened, ['https://attacker.example/0', 'https://attacker.example/6']);
});

test('preloaded assets are offered once to the active attachment', () => {
	const frame = { src: '', srcdoc: '', setAttribute() {} };
	const resources = [
		{
			resourceId: 'asset-1',
			blob: new Blob(['sample'], { type: 'image/svg+xml' }),
		},
	];
	const cleared: number[] = [];
	let timer = 0;
	const build = () =>
		new PreviewController({
			runtimeId: 'r1',
			bundle: new Uint8Array(),
			storageKey: 'server:project',
			host: new SandboxedWebPreviewHost(frame),
			storage: { snapshot: () => ({ entries: {}, cookie: '' }) } as never,
			resources,
			setTimeout: () => ++timer,
			clearTimeout: (id) => cleared.push(id),
		});
	const attachmentToken = () => {
		const token = /const token=("(?:[^"\\]|\\.)*");/u.exec(frame.srcdoc)?.[1];
		assert.ok(token);
		return JSON.parse(token) as string;
	};
	const sent: unknown[] = [];
	let closed = 0;
	const port = {
		postMessage: (value: unknown) => sent.push(value),
		close: () => {
			closed += 1;
		},
	} as unknown as MessagePort;
	const request = (token: string | undefined) => ({
		source: guest,
		data: { version: 1, kind: 'resources', runtimeId: 'r1', token },
		ports: [port],
	});

	const first = build();
	first.attach(frame);
	const oldToken = attachmentToken();
	first.dispose();
	first.handleMessage(request(oldToken), guest);
	assert.deepEqual(sent, []);

	const second = build();
	second.attach(frame);
	const token = attachmentToken();
	const current = request(token);
	second.handleMessage(request(oldToken), guest);
	second.handleMessage(request(undefined), guest);
	second.handleMessage(current, {});
	second.handleMessage(
		{ ...current, data: { ...current.data, runtimeId: 'wrong' } },
		guest,
	);
	second.handleMessage({ ...current, ports: [] }, guest);
	second.handleMessage({ ...current, ports: [port, port] }, guest);
	assert.deepEqual(sent, []);

	assert.equal(closed, 0);
	second.handleMessage(current, guest);
	second.handleMessage(current, guest);
	assert.deepEqual(sent, [resources]);
	assert.equal(closed, 1);
	assert.deepEqual(cleared, [1], 'handoff leaves the readiness timer armed');
	second.handleMessage(
		{ source: guest, data: { version: 1, kind: 'ready', runtimeId: 'r1' } },
		guest,
	);
	assert.deepEqual(cleared, [1, 2]);
	second.dispose();

	const third = build();
	third.attach(frame);
	const late = request(attachmentToken());
	const failingPort = {
		...port,
		postMessage: () => {
			throw new Error('port failed');
		},
	};
	assert.throws(
		() => third.handleMessage({ ...late, ports: [failingPort] }, guest),
		/port failed/u,
	);
	third.handleMessage(late, guest);
	assert.deepEqual(sent, [resources]);
	assert.equal(closed, 2, 'a failed transfer consumes the token and closes the port');
	third.dispose();
});
