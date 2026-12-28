import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { BotBuildTracker } from '../dist/botService/buildProgress.js';
import { botContainerCurrent } from '../dist/botService/environment.js';
import {
	BotEngine,
	BotEngineService,
	EngineProcess,
} from '../dist/botService/index.js';
import { startBotSocketServer } from './fixtures/bot-socket-server.mjs';

const context = new URL('../../../docker/terminay-bot', import.meta.url)
	.pathname;

/** A service on a fake engine found through DOCKER_HOST, with a shared pin. */
async function harness(t, options = {}) {
	const root = await mkdtemp(path.join(tmpdir(), 'engine-controls-'));
	const api = await startBotSocketServer(root, options);
	const pins = { value: undefined };
	const store = {
		load: async () => pins.value,
		save: async (p) => {
			pins.value = p;
		},
	};
	const make = () => {
		const engine = new BotEngine(
			store,
			new EngineProcess({
				DOCKER_HOST: `unix://${api.socketPath}`,
				HOME: root,
				PATH: '/empty',
			}),
			'linux',
		);
		const service = new BotEngineService(
			engine,
			store,
			context,
			() => [],
			'server',
		);
		t.after(() => service.close());
		return service;
	};
	t.after(async () => {
		await api.close();
		await rm(root, { recursive: true, force: true });
	});
	return { root, api, pins, store, make, service: make() };
}

/** A request to delete the bot image (not a build's temporary tag). */
const isImageDelete = (c) =>
	c.method === 'DELETE' &&
	decodeURIComponent(c.path).endsWith('/images/terminay-bot:local');

/** Every build asked of the engine, including ones that failed. */
const buildRequests = (api) =>
	api.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/build'))
		.length;

async function builds(root) {
	try {
		return (await readFile(path.join(root, 'builds.jsonl'), 'utf8'))
			.trim()
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line));
	} catch {
		return [];
	}
}

// @covers bot-container-engine: Rebuilding the bot image
test('a clean rebuild builds without cache and with a fresh base, and makes a new image', async (t) => {
	const { root, service } = await harness(t);
	await service.check();
	await service.build();
	const first = service.currentImageId;
	assert.match(first, /^sha256:/);
	await service.build();
	assert.equal(
		service.currentImageId,
		first,
		'a cached build of the same plan',
	);
	await service.build({ clean: true });
	assert.notEqual(service.currentImageId, first);
	assert.deepEqual(await builds(root), [
		{ nocache: false, pull: false },
		{ nocache: false, pull: false },
		{ nocache: true, pull: true },
	]);
	assert.equal((await service.status()).image.state, 'current');
});

// @covers bot-container-engine: Rebuilding the bot image
test('a clean rebuild never joins a build already running', async (t) => {
	const { root, service } = await harness(t);
	await service.check();
	await writeFile(path.join(root, 'build-delay'), '300');
	const running = service.build();
	await assert.rejects(service.build({ clean: true }), (e) =>
		/already building/.test(e.message),
	);
	await running;
	assert.equal((await builds(root)).length, 1);
});

// @covers bot-container-engine: Deleting the bot image
test('deleting the image is refused while a bot container exists, and the engine never forces it', async (t) => {
	const { api, service } = await harness(t);
	await service.check();
	await service.build();
	await api.put('container', 'terminay-bot-a', {
		Id: 'terminay-bot-a',
		Name: 'terminay-bot-a',
		Image: service.currentImageId,
		Config: {
			Labels: {
				'terminay.server': 'server',
				'terminay.bot': 'a',
				'terminay.managed': '1',
			},
		},
		State: { Running: false, Status: 'exited', ExitCode: 0 },
	});
	await assert.rejects(service.removeImage(), (e) =>
		/A bot container still uses the image/.test(e.message),
	);
	assert.equal((await service.status()).image.state, 'current');
	assert.ok(
		!api.calls.some(isImageDelete),
		'the refusal is made before asking the engine',
	);
});

// @covers bot-container-engine: Deleting the bot image
test('the engine refusing a delete for a container the list missed keeps the image', async (t) => {
	const { api, service } = await harness(t);
	await service.check();
	await service.build();
	// Another server's container uses the same image: this server's list does
	// not see it, and the engine refuses the unforced delete.
	await api.put('container', 'other-server-bot', {
		Id: 'other-server-bot',
		Image: service.currentImageId,
		Config: { Labels: { 'terminay.server': 'elsewhere' } },
		State: { Running: true, Status: 'running', ExitCode: 0 },
	});
	await assert.rejects(service.removeImage(), (e) =>
		/still use the image/.test(e.message),
	);
	const deletes = api.calls.filter(isImageDelete);
	assert.equal(deletes.length, 1);
	assert.equal(deletes[0].query.force, undefined);
	assert.equal((await service.status()).image.state, 'current');
});

// @covers bot-container-engine: Deleting the bot image
test('deleting the image leaves it not built, drops the ready notice, and the next build makes it again', async (t) => {
	const { root, service } = await harness(t);
	await service.check();
	await service.build();
	assert.equal((await service.status()).build?.state, 'completed');
	let changes = 0;
	service.on('changed', () => changes++);
	await service.removeImage();
	assert.ok(changes > 0);
	const status = await service.status();
	assert.equal(status.image.state, 'missing');
	assert.equal(status.build, null);
	assert.equal(service.currentImageId, undefined);
	await writeFile(path.join(root, 'build-delay'), '300');
	const building = service.build();
	await assert.rejects(service.removeImage(), (e) =>
		/building/.test(e.message),
	);
	await building;
	assert.equal((await service.status()).image.state, 'current');
});

// @covers bot-container-engine: A socket the user names
test('a named socket is refused in words, without contacting anything, and changes nothing', async (t) => {
	const { pins, service } = await harness(t);
	await service.check();
	const before = pins.value;
	for (const [address, words] of [
		['tcp://build-host:2375', /local Unix socket/],
		['ssh://build-host', /local Unix socket/],
		['run/docker.sock', /local Unix socket/],
		['', /Enter the path/],
		['/run/a\nb.sock', /not valid/],
		[`/${'a'.repeat(5000)}`, /not valid/],
		['/nothing/here.sock', /Nothing is at that socket path/],
	])
		await assert.rejects(service.useSocket(address, true), (e) => {
			assert.match(e.message, words, address);
			return true;
		});
	assert.deepEqual(pins.value, before);
	assert.equal((await service.status()).available, true);
});

// @covers bot-container-engine: A named socket is pinned like a discovered one
test('naming another engine asks first, then pins it and keeps it across a restart', async (t) => {
	const first = await harness(t);
	const other = await startBotSocketServer(
		await mkdtemp(path.join(tmpdir(), 'engine-controls-other-')),
		{ kind: 'podman' },
	);
	t.after(() => other.close());
	const { service, pins } = first;
	await service.check();
	const before = pins.value;
	assert.equal(before.kind, 'docker');

	const asked = await service.useSocket(other.socketPath, false);
	assert.deepEqual(asked, {
		confirm: { kind: 'podman', address: `unix://${other.socketPath}` },
	});
	assert.deepEqual(pins.value, before, 'asking changes nothing');

	assert.deepEqual(await service.useSocket(other.socketPath, true), {});
	assert.equal(pins.value.address, `unix://${other.socketPath}`);
	let status = await service.status();
	assert.equal(status.engine, 'podman');
	assert.equal(status.pinned.address, `unix://${other.socketPath}`);
	assert.deepEqual(
		await service.useSocket(`unix://${other.socketPath}`, false),
		{},
		'naming the engine in use again changes nothing',
	);

	// A restart still finds the named socket, which discovery alone would not.
	const restarted = first.make();
	status = await restarted.status();
	assert.equal(status.available, true);
	assert.equal(status.engine, 'podman');
	assert.ok(
		status.candidates.some((c) => c.address === `unix://${other.socketPath}`),
		'the pinned named socket is offered as a candidate',
	);
});

// @covers bot-container-engine: A named socket is pinned like a discovered one
test('a first named socket is pinned without asking, and naming one during a build is refused', async (t) => {
	const { root, pins, service, api } = await harness(t);
	assert.equal(pins.value, undefined);
	assert.deepEqual(await service.useSocket(api.socketPath, false), {});
	assert.equal(pins.value.address, `unix://${api.socketPath}`);
	await writeFile(path.join(root, 'build-delay'), '300');
	const building = service.build();
	await assert.rejects(service.useSocket(api.socketPath, true), (e) =>
		/Wait for the image build/.test(e.message),
	);
	await building;
});

test('rootless Docker at a named socket is refused and the pin is kept', async (t) => {
	const { service, pins } = await harness(t);
	await service.check();
	const before = pins.value;
	const rootless = await startBotSocketServer(
		await mkdtemp(path.join(tmpdir(), 'engine-controls-rootless-')),
		{ kind: 'docker', rootless: true },
	);
	t.after(() => rootless.close());
	await assert.rejects(service.useSocket(rootless.socketPath, true), (e) =>
		/Rootless Docker is not supported/.test(e.message),
	);
	assert.deepEqual(pins.value, before);
	assert.equal((await service.status()).available, true);
});

// @covers bot-container-engine: A named socket is pinned like a discovered one
test('a named engine that fails after it answered leaves the engine in use, and its sessions, alone', async (t) => {
	const { service, pins } = await harness(t);
	await service.check();
	const before = pins.value;
	const broken = await startBotSocketServer(
		await mkdtemp(path.join(tmpdir(), 'engine-controls-broken-')),
		{ kind: 'podman', volumeCreateError: true },
	);
	t.after(() => broken.close());
	const { engine } = service;
	const seen = [];
	const listen = (a) => seen.push(a.available);
	engine.on('availability', listen);
	t.after(() => engine.off('availability', listen));
	await assert.rejects(service.useSocket(broken.socketPath, true), (e) =>
		/Nothing answered at that socket/.test(e.message),
	);
	assert.deepEqual(seen, [], 'the engine in use never went unavailable');
	assert.deepEqual(pins.value, before);
	assert.equal((await service.status()).available, true);
});

// @covers bot-container-engine: A socket the user names
test('the server account not being allowed to use a socket is said in words', async (t) => {
	const { service, root } = await harness(t);
	await service.check();
	const locked = path.join(root, 'locked.sock');
	const { createServer } = await import('node:net');
	const { chmod } = await import('node:fs/promises');
	const server = createServer().listen(locked);
	await new Promise((resolve) => server.once('listening', resolve));
	t.after(() => server.close());
	await chmod(locked, 0);
	if (process.getuid?.() === 0) return t.skip('root ignores socket modes');
	await assert.rejects(service.useSocket(locked, true), (e) =>
		/not allowed to use that socket/.test(e.message),
	);
});

test('a container is current only on the current image, by ID with or without its prefix', () => {
	const container = (Image) => ({
		...(Image ? { Image } : {}),
		Config: { Labels: { 'terminay.fingerprint': 'fp' } },
	});
	assert.equal(
		botContainerCurrent(container('sha256:abc'), 'fp', undefined, 'sha256:abc'),
		true,
	);
	assert.equal(
		botContainerCurrent(container('abc'), 'fp', undefined, 'sha256:abc'),
		true,
	);
	assert.equal(
		botContainerCurrent(container('sha256:abc'), 'fp', undefined, 'def'),
		false,
	);
	assert.equal(
		botContainerCurrent(container('sha256:abc'), 'fp', undefined, undefined),
		true,
		'an unknown current image never makes a container out of date',
	);
	assert.equal(
		botContainerCurrent(container(undefined), 'fp', undefined, 'sha256:abc'),
		true,
		'a container whose image the engine did not report is not out of date',
	);
	assert.equal(
		botContainerCurrent(
			container('sha256:abc'),
			'other',
			undefined,
			'sha256:abc',
		),
		false,
	);
});

test('forgetting a completed build drops its record; a failed build is kept', async (t) => {
	const directory = await mkdtemp(path.join(tmpdir(), 'build-forget-'));
	t.after(() => rm(directory, { recursive: true, force: true }));
	const record = path.join(directory, 'build.json');
	const tracker = new BotBuildTracker(record);
	tracker.start('engine', 'fp', false);
	tracker.finish(false);
	assert.equal(tracker.forgetCompleted(), false);
	assert.equal(tracker.snapshot?.state, 'failed');
	tracker.start('engine', 'fp', false);
	tracker.finish(true);
	assert.equal(tracker.forgetCompleted(), true);
	assert.equal(tracker.snapshot, null);
	assert.equal(new BotBuildTracker(record).snapshot, null, 'and stays dropped');
});

// @covers bot-environment: The bot image is built locally
test('after a failed rebuild a start uses the current image, and the failure stays shown', async (t) => {
	const { root, api, service } = await harness(t);
	await service.check();
	await writeFile(path.join(root, 'build-fail'), '');
	const driver = await service.driver();
	// No image to fall back on: a start builds, and fails with the build.
	await assert.rejects(service.ensureImage(driver), /bot image build failed/);
	await assert.rejects(service.ensureImage(driver), /bot image build failed/);
	await rm(path.join(root, 'build-fail'));
	await service.build();
	const image = service.currentImageId;
	await writeFile(path.join(root, 'build-fail'), '');
	await assert.rejects(service.build({ clean: true }));
	const attempts = buildRequests(api);

	assert.equal(await service.ensureImage(driver), service.fingerprint);
	assert.equal(service.currentImageId, image);
	assert.equal(buildRequests(api), attempts, 'no further build');
	const status = await service.status();
	assert.equal(status.image.state, 'failed');
	assert.match(status.image.error, /Image build failed/);
});

// @covers bot-environment: The bot image is built locally
test('a start waiting on a rebuild that fails uses the current image', async (t) => {
	const { root, api, service } = await harness(t);
	await service.check();
	await service.build();
	const driver = await service.driver();
	await writeFile(path.join(root, 'build-hold'), '');
	await writeFile(path.join(root, 'build-fail'), '');
	const rebuild = assert.rejects(service.build({ clean: true }));
	// Only once the engine is building does a start have to wait for it.
	const deadline = Date.now() + 10_000;
	while (buildRequests(api) < 2) {
		assert.ok(Date.now() < deadline, 'the rebuild reached the engine');
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	// Release the engine only once the start is waiting on the rebuild.
	const build = service.build.bind(service);
	let joined = false;
	service.build = (options) => {
		joined = true;
		const running = build(options);
		void rm(path.join(root, 'build-hold'));
		return running;
	};
	assert.equal(await service.ensureImage(driver), service.fingerprint);
	await rebuild;
	assert.ok(joined, 'the start waited on the rebuild');
	assert.equal((await service.status()).image.state, 'failed');
});

// @covers bot-environment: The bot image is built locally
test('a failed build stays shown when the image cannot be inspected afterwards', async (t) => {
	const { root, service } = await harness(t);
	await service.check();
	await writeFile(path.join(root, 'build-fail'), '');
	const driver = await service.driver();
	const inspect = driver.inspect.bind(driver);
	let looks = 0;
	driver.inspect = async (...args) => {
		if (++looks > 1) throw new Error('engine gone');
		return inspect(...args);
	};
	await assert.rejects(service.ensureImage(driver), /bot image build failed/);
	driver.inspect = inspect;
	const { image } = await service.status();
	assert.equal(image.state, 'failed');
	assert.match(image.error, /Image build failed/);
});

// @covers bot-environment: The bot image is built locally
test('after a failed build a kept image with another fingerprint is built again', async (t) => {
	const { root, api, service } = await harness(t);
	await service.check();
	await api.put('image', 'terminay-bot:local', {
		Id: 'sha256:old',
		Config: { Labels: { 'terminay.fingerprint': 'old' } },
	});
	await writeFile(path.join(root, 'build-fail'), '');
	await assert.rejects(service.build());
	const attempts = buildRequests(api);
	const driver = await service.driver();
	await assert.rejects(service.ensureImage(driver), /bot image build failed/);
	assert.equal(buildRequests(api), attempts + 1);
	await rm(path.join(root, 'build-fail'));
	assert.equal(await service.ensureImage(driver), service.fingerprint);
	const { image } = await service.status();
	assert.deepEqual([image.state, image.error], ['current', null]);
});
