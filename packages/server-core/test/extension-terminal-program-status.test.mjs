import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ExtensionHost, TerminalProgramStatusRelay } from '../dist/index.js';

const SOURCE_ID = 'example.status/agents';

// Each event a listener receives comes back as a diagnostic, in order. The
// record `state=idle:app=dispose` ends the second subscription, and
// `state=idle:app=crash` ends the child.
const STATUS_EXTENSION = `
export function activate(context) {
  context.agents.registerSessionSource(${JSON.stringify(SOURCE_ID)}, {
    start({ publisher, onTerminalProgramStatus }) {
      publisher.reset([]);
      const report = (name) => (event) => {
        if (event.payload === "state=idle:app=crash") process.exit(3);
        publisher.diagnostic({ code: "status-" + name, message: JSON.stringify(event) });
      };
      onTerminalProgramStatus(report("first"));
      const second = onTerminalProgramStatus((event) => {
        if (event.payload === "state=idle:app=dispose") second.dispose();
        else report("second")(event);
      });
    },
  });
}`;

async function statusHost(
	t,
	{
		extension = STATUS_EXTENSION,
		permissions = ['agent-observation'],
		withSource = true,
		refuse = false,
	} = {},
) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-extension-status-'));
	await writeFile(join(root, 'extension.js'), extension, {
		mode: 0o600,
	});
	for (const name of ['config', 'data', 'cache']) await mkdir(join(root, name));
	const descriptor = {
		extensionId: 'example.status',
		packageRoot: root,
		entrypoint: 'extension.js',
		configDirectory: join(root, 'config'),
		dataDirectory: join(root, 'data'),
		cacheDirectory: join(root, 'cache'),
		permissions,
		...(withSource
			? {
					agentSessionSources: [
						{
							id: SOURCE_ID,
							displayName: 'Status',
							harnesses: [{ id: 'fixture', displayName: 'Fixture' }],
						},
					],
				}
			: {}),
	};
	const relay = new TerminalProgramStatusRelay();
	const diagnostics = [];
	const subscriptions = { active: 0, requests: [] };
	const waiters = new Set();
	const changed = () => {
		for (const waiter of [...waiters]) waiter();
	};
	const agents = {
		async publish() {
			return { ok: true };
		},
		diagnostic(request) {
			diagnostics.push([
				request.diagnostic.code.slice('status-'.length),
				JSON.parse(request.diagnostic.message),
			]);
			changed();
		},
		sourceStopped() {
			changed();
		},
		subscribeTerminalProgramStatus(request, listener) {
			subscriptions.requests.push(request);
			changed();
			if (refuse) return undefined;
			subscriptions.active += 1;
			const unsubscribe = relay.subscribe(listener);
			changed();
			return () => {
				subscriptions.active -= 1;
				unsubscribe();
				changed();
			};
		},
	};
	const until = (check) =>
		check()
			? Promise.resolve()
			: new Promise((resolve) => {
					const waiter = () => {
						if (check()) {
							waiters.delete(waiter);
							resolve();
						}
					};
					waiters.add(waiter);
				});
	const host = new ExtensionHost(descriptor.extensionId, {
		broker: { async request() {} },
		agents,
	});
	t.after(() => host.stop());
	await host.start(descriptor);
	return { host, relay, diagnostics, subscriptions, until };
}

// @covers extension-platform: Terminal program status for session sources
test('each subscription receives replay, then live records and the close notice, in order', async (t) => {
	const { host, relay, diagnostics, subscriptions, until } =
		await statusHost(t);
	relay.record('t-1', 'state=working:app=opencode', 501);
	relay.record('t-1', 'state=working:id=ses_1:app=opencode');
	await host.startSessionSource(SOURCE_ID, ['fixture']);
	await until(() => subscriptions.active === 2);
	assert.deepEqual(subscriptions.requests, [
		{ extensionId: 'example.status', sourceId: SOURCE_ID },
		{ extensionId: 'example.status', sourceId: SOURCE_ID },
	]);
	relay.record('t-1', 'state=clear:id=ses_1', 501);
	relay.close('t-1');
	await until(() => diagnostics.length === 8);
	const replayed = [
		{ terminal: 't-1', shellPid: 501, payload: 'state=working:app=opencode' },
		{
			terminal: 't-1',
			shellPid: 501,
			payload: 'state=working:id=ses_1:app=opencode',
		},
		{ terminal: 't-1', shellPid: 501, payload: 'state=clear:id=ses_1' },
		{ terminal: 't-1', closed: true },
	];
	for (const name of ['first', 'second'])
		assert.deepEqual(
			diagnostics.filter(([who]) => who === name).map(([, event]) => event),
			replayed,
			name,
		);
});

test('a disposed subscription and a stopped source receive nothing more', async (t) => {
	const { host, relay, diagnostics, subscriptions, until } =
		await statusHost(t);
	await host.startSessionSource(SOURCE_ID, ['fixture']);
	await until(() => subscriptions.active === 2);
	relay.record('t', 'state=idle:app=dispose');
	await until(() => subscriptions.active === 1);
	relay.record('t', 'state=idle');
	await until(() => diagnostics.length === 2);
	assert.deepEqual(
		diagnostics.map(([who, event]) => [who, event.payload]),
		[
			['first', 'state=idle:app=dispose'],
			['first', 'state=idle'],
		],
	);

	await host.stopSessionSource(SOURCE_ID);
	assert.equal(subscriptions.active, 0);
	relay.record('t', 'state=working');
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(diagnostics.length, 2);
});

test("a crashed child's subscriptions end with it", async (t) => {
	const { host, relay, subscriptions, until } = await statusHost(t);
	await host.startSessionSource(SOURCE_ID, ['fixture']);
	await until(() => subscriptions.active === 2);
	relay.record('t', 'state=idle:app=crash');
	await until(() => subscriptions.active === 0);
	assert.notEqual(host.status().state, 'running');
});

test('a child that never registered a source cannot subscribe', async (t) => {
	// Without agent-observation an extension cannot register a session source,
	// so a subscribe frame it forges names no running source.
	const { host, subscriptions } = await statusHost(t, {
		permissions: [],
		withSource: false,
		extension: `
export function activate() {
  process.send({ protocolVersion: 1, kind: "agent.source.terminal.subscribe", id: "forged", payload: { sourceId: ${JSON.stringify(SOURCE_ID)}, run: 1, subscription: "forged" } });
}`,
	});
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.deepEqual(subscriptions.requests, []);
	assert.equal(host.status().state, 'running');
});

/** A source that captures its own subscribe frame and sends it again. */
const REPEATING_EXTENSION = `
export function activate(context) {
  context.agents.registerSessionSource(${JSON.stringify(SOURCE_ID)}, {
    start({ publisher, onTerminalProgramStatus }) {
      publisher.reset([]);
      const send = process.send.bind(process);
      let captured;
      process.send = (frame, ...rest) => {
        if (frame?.kind === "agent.source.terminal.subscribe") captured = frame;
        return send(frame, ...rest);
      };
      onTerminalProgramStatus(() => {});
      process.send = send;
      setTimeout(() => send(captured), 20);
    },
  });
}`;

test('a repeated subscription id is a protocol violation', async (t) => {
	const { host } = await statusHost(t, { extension: REPEATING_EXTENSION });
	await host.startSessionSource(SOURCE_ID, ['fixture']);
	const deadline = Date.now() + 5_000;
	while (host.status().state === 'running' && Date.now() < deadline)
		await new Promise((resolve) => setTimeout(resolve, 20));
	assert.notEqual(host.status().state, 'running');
});

test('a source may hold at most 32 subscriptions', async (t) => {
	const { host, subscriptions, until } = await statusHost(t, {
		extension: `
export function activate(context) {
  context.agents.registerSessionSource(${JSON.stringify(SOURCE_ID)}, {
    start({ publisher, onTerminalProgramStatus }) {
      publisher.reset([]);
      for (let index = 0; index < 33; index += 1) onTerminalProgramStatus(() => {});
    },
  });
}`,
	});
	await host.startSessionSource(SOURCE_ID, ['fixture']).catch(() => undefined);
	await until(() => subscriptions.requests.length === 32);
	const deadline = Date.now() + 5_000;
	while (host.status().state === 'running' && Date.now() < deadline)
		await new Promise((resolve) => setTimeout(resolve, 20));
	assert.notEqual(host.status().state, 'running');
	assert.equal(subscriptions.requests.length, 32);
	assert.equal(subscriptions.active, 0, 'every subscription ended with it');
});

test('a refused subscription holds no slot', async (t) => {
	const { host, subscriptions, until } = await statusHost(t, {
		refuse: true,
		extension: `
export function activate(context) {
  context.agents.registerSessionSource(${JSON.stringify(SOURCE_ID)}, {
    start({ publisher, onTerminalProgramStatus }) {
      publisher.reset([]);
      for (let index = 0; index < 40; index += 1) onTerminalProgramStatus(() => {});
    },
  });
}`,
	});
	await host.startSessionSource(SOURCE_ID, ['fixture']);
	await until(() => subscriptions.requests.length === 40);
	assert.equal(host.status().state, 'running');
});
