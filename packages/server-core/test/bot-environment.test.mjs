import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test from 'node:test';
import { botFailure } from '../dist/botService/failure.js';
import {
	BotEnvironmentService,
	BotHelperIdleDeadline,
	BotIdleDeadline,
	BotLogTail,
	createBotEnvironmentOperations,
	EngineCommandError,
	removeContainer,
	SocketDriver,
} from '../dist/botService/index.js';
import { botId, fakeClock, fakeDriver, name } from './fixtures/bot-driver.mjs';

const setup = (t, options = {}) => {
	const driver = fakeDriver(options);
	const clock = fakeClock();
	let fingerprint = 'fingerprint-1';
	let imageId;
	driver.imageId = () => imageId;
	const hooks = {
		engine: async () => driver,
		ensureImage: async () => fingerprint,
		currentFingerprint: () => fingerprint,
		currentImageId: () => imageId,
		closeHelper: async (id) => {
			driver.calls.push(['helper-close', id]);
		},
		stopSessions: async (id) => {
			driver.calls.push(['sessions-stop', id]);
		},
		bootstrap: async () => ({
			vncPassword: 'fake-password',
			vncViewPassword: 'view-password',
		}),
		socketGid: async () => 999,
		secrets: async () => ['secret'],
		now: () => Date.parse('2026-11-01T00:01:00Z'),
		timers: clock,
	};
	const service = new BotEnvironmentService('server', hooks);
	service.register({ id: botId });
	t.after(() => service.close());
	return {
		service,
		driver,
		hooks,
		clock,
		fingerprint: (value) => {
			fingerprint = value;
		},
		imageId: (value) => {
			imageId = value;
		},
	};
};

// @covers bot-environment: Root in the bot's own container
test('4.3 lazy creation, defaults, bootstrap stdin and config restoration before sessions', async (t) => {
	const { service, driver } = setup(t);
	assert.equal(driver.calls.length, 0);
	assert.equal(service.state(botId), 'not-created');
	service.register({
		id: botId,
		configFiles: [{ path: '.codex/config.toml', content: 'fixed' }],
	});
	await Promise.all([service.start(botId), service.start(botId)]);
	assert.equal(service.state(botId), 'running');
	const create = driver.calls.find(
		(args) => args[0] === 'container' && args[1] === 'create',
	);
	assert.ok(create.includes('4294967296'));
	assert.ok(create.includes('1024'));
	assert.ok(create.includes('2'));
	assert.equal(
		create.some((arg) =>
			['-p', '--publish', '-P', '--publish-all'].includes(arg),
		),
		false,
	);
	assert.ok(
		create.includes(`type=volume,source=${name}-home,target=/home/bot`),
	);
	assert.ok(create.includes('--network'));
	const profile = create.find((arg) => arg.startsWith('seccomp='));
	assert.ok(profile);
	const policy = JSON.parse(profile.slice('seccomp='.length));
	assert.equal(policy.defaultAction, 'SCMP_ACT_ERRNO');
	assert.ok(
		policy.syscalls.some(
			(s) =>
				s.names.includes('pidfd_open') &&
				s.names.includes('pidfd_send_signal') &&
				s.action === 'SCMP_ACT_ALLOW',
		),
	);
	assert.deepEqual(policy.syscalls[0].names, ['clone', 'setns', 'unshare']);
	assert.equal(create.includes('--privileged'), false);
	assert.equal(create.includes('--cap-add'), false);
	// A bot is root in its own container: nothing may block its sudo.
	assert.equal(create.includes('--cap-drop'), false);
	assert.equal(
		create.some((arg) => /no-new-privileges/.test(arg)),
		false,
	);
	assert.ok(create.includes('terminay.server=server'));
	assert.equal(
		driver.calls.filter(
			(args) => args[0] === 'container' && args[1] === 'create',
		).length,
		1,
	);
	const bootstrap = driver.calls.find(
		(args) => args[0] === 'exec' && args[2][1] === '--bootstrap',
	);
	assert.equal(bootstrap[3].user, 'root');
	assert.equal(JSON.parse(bootstrap[3].input).vncPassword, 'fake-password');
	assert.equal(JSON.parse(bootstrap[3].input).vncViewPassword, 'view-password');
	assert.equal(create.join(' ').includes('fake-password'), false);
	assert.equal(create.join(' ').includes('view-password'), false);
	await service.prepareSession(botId);
	const configs = driver.calls.filter(
		(args) => args[0] === 'exec' && args[2][1] === '--config',
	);
	assert.equal(configs.length, 2);
	assert.equal(JSON.parse(configs[1][3].input)[0].content, 'fixed');
});

// @covers bot-environment: Each bot has its own container, home, and network
test('4.3 stop/restart/recreate retain home, helpers close before removal, deletion can retain or remove home', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	await service.stop(botId);
	assert.equal(service.state(botId), 'stopped');
	const stopIndex = driver.calls.findIndex(
		(args) => args[0] === 'container' && args[1] === 'stop',
	);
	assert.ok(
		driver.calls.findIndex((args) => args[0] === 'sessions-stop') < stopIndex,
	);
	await service.restart(botId);
	assert.equal(service.state(botId), 'running');
	const volume = driver.resources.get(`volume:${name}-home`);
	driver.calls.length = 0;
	await service.recreate(botId);
	assert.equal(driver.resources.get(`volume:${name}-home`), volume);
	assert.ok(
		driver.calls.findIndex((args) => args[0] === 'helper-close') <
			driver.calls.findIndex((args) => args[1] === 'rm'),
	);
	assert.equal(
		driver.calls.some((args) => args[0] === 'volume' && args[1] === 'rm'),
		false,
	);
	await service.remove(botId, false);
	assert.ok(driver.resources.has(`volume:${name}-home`));
	service.register({ id: botId });
	await service.start(botId);
	await service.remove(botId, true);
	assert.equal(driver.resources.size, 0);
});

test('4.3 stale stopped containers recreate; running containers keep image until recreate; failure recovers', async (t) => {
	const { service, driver, hooks, fingerprint } = setup(t);
	await service.start(botId);
	fingerprint('fingerprint-2');
	await service.start(botId);
	assert.equal((await service.overview(botId)).current, false);
	await service.stop(botId);
	await service.start(botId);
	assert.equal((await service.overview(botId)).current, true);
	await service.stop(botId);
	driver.failExec = true;
	await assert.rejects(service.start(botId), /bootstrap failed/);
	assert.equal(service.state(botId), 'failed');
	assert.equal(driver.resources.get(`container:${name}`).State.Running, false);
	driver.failExec = false;
	await service.start(botId);
	assert.equal(service.state(botId), 'running');
	await service.stop(botId);
	hooks.ensureImage = async () => {
		throw new Error('build failed');
	};
	await assert.rejects(service.start(botId), /build failed/);
	assert.equal(service.state(botId), 'failed');
});

// @covers bot-environment: Container lifecycle
test('4.3 adoption refuses another server and reconciliation follows external removal/events', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	driver.resources.get(`container:${name}`).Config.Labels['terminay.server'] =
		'other';
	await service.reconcile(botId);
	assert.equal(service.state(botId), 'not-created');
	await assert.rejects(service.start(botId), /another owner/);
	assert.equal(
		driver.calls.some((args) => args[1] === 'rm'),
		false,
	);
	driver.resources.delete(`container:${name}`);
	await service.reconcileAll();
	assert.equal(service.state(botId), 'not-created');
	await service.start(botId);
	const engine = new EventEmitter();
	engine.availability = { available: true };
	const unfollow = service.follow(engine);
	t.after(unfollow);
	driver.resources.delete(`container:${name}`);
	const changed = once(service, 'changed');
	engine.emit('container-event', {
		Type: 'container',
		Actor: { Attributes: { name } },
	});
	await changed;
	assert.equal(service.state(botId), 'not-created');
	engine.availability = { available: false };
	engine.emit('availability');
	assert.equal(service.state(botId), 'failed');
});

// @covers bot-container-engine: Socket sharing uses the daemon-side path
test('4.7 default proxy uses the private engine-side socket and gid for Docker/rootful/rootless Podman', async (t) => {
	for (const options of [
		{ kind: 'docker', socket: '/var/run/docker.sock' },
		{ kind: 'podman', socket: '/run/podman/podman.sock' },
		{
			kind: 'podman',
			rootless: true,
			socket: '/run/user/501/podman/podman.sock',
		},
	])
		await t.test(JSON.stringify(options), async (t) => {
			const { service, driver } = setup(t, options);
			await service.start(botId);
			const create = driver.calls.find(
				(args) => args[1] === 'create' && args[0] === 'container',
			);
			assert.ok(
				create.includes(
					`type=bind,source=${options.socket},target=/run/terminay-engine/engine.sock`,
				),
			);
			assert.equal(create[create.indexOf('--group-add') + 1], '999');
			const overview = await service.overview(botId);
			assert.equal(overview.engineSocket, 'proxy');
			assert.equal(create.includes('--userns'), Boolean(options.rootless));
			if (options.rootless)
				assert.ok(create.includes('keep-id:uid=501,gid=20'));
		});
});

// @covers bot-environment: Container lifecycle
test('4.8 idle deadlines arm once, cancel on each activity, honour never and never repeat', () => {
	const clock = fakeClock();
	let stopped = 0;
	const deadline = new BotIdleDeadline(() => stopped++, clock);
	const idle = {
		runningSessions: 0,
		queuedSessions: 0,
		shells: 0,
		desktops: 0,
	};
	deadline.update(true, idle);
	assert.equal([...clock.timers.values()][0].at, 1800000);
	for (const key of Object.keys(idle)) {
		deadline.update(true, { ...idle, [key]: 1 });
		assert.equal(clock.timers.size, 0);
		deadline.update(true, idle, 100);
		const timer = [...clock.timers.keys()][0];
		deadline.update(true, idle, 100);
		assert.equal([...clock.timers.keys()][0], timer);
		clock.tick(99);
		assert.equal(clock.timers.size, 1);
		clock.tick(1);
		assert.equal(clock.timers.size, 0);
	}
	assert.equal(stopped, 4);
	clock.tick(1000);
	assert.equal(stopped, 4);
	deadline.update(true, idle, null);
	assert.equal(clock.timers.size, 0);
	deadline.update(false, idle, 100);
	assert.equal(clock.timers.size, 0);
	deadline.close();
	const helper = new BotHelperIdleDeadline(() => stopped++, clock);
	const release1 = helper.acquire();
	const release2 = helper.acquire();
	release1();
	release1();
	assert.equal(clock.timers.size, 0);
	release2();
	assert.equal([...clock.timers.values()][0].at, clock.now + 300000);
	const release3 = helper.acquire();
	assert.equal(clock.timers.size, 0);
	release3();
	clock.tick(300000);
	assert.equal(stopped, 5);
	clock.tick(300000);
	assert.equal(stopped, 5);
	const never = new BotHelperIdleDeadline(() => stopped++, clock, null);
	never.acquire()();
	assert.equal(clock.timers.size, 0);
});

// @covers bot-environment: Environment overview
test('Overview without usage reads state only, with no helper, stats, or log', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	const before = driver.calls.length;
	const overview = await service.overview(botId, { usage: false });
	const calls = driver.calls.slice(before);
	assert.equal(calls.filter((args) => args[0] === 'stats').length, 0);
	assert.equal(calls.filter((args) => args[0] === 'run').length, 0);
	assert.equal(calls.filter((args) => args[0] === 'logs').length, 0);
	assert.equal(overview.state, 'running');
	assert.equal(overview.usageRead, false);
	assert.equal(overview.cpuPercent, null);
	assert.equal(overview.memoryBytes, null);
	assert.equal(overview.homeBytes, null);
	assert.equal(overview.log, '');
});

// @covers bot-environment: Environment overview
test('4.12 Overview reads figures on demand and Refresh rereads without creating timers, logs are bounded and redacted across chunks', async (t) => {
	const { service, driver, clock } = setup(t);
	await service.start(botId);
	const timersBefore = [...clock.timers.keys()];
	t.mock.method(globalThis, 'setTimeout', () => {
		throw new Error('Overview must not create timers');
	});
	const first = await service.overview(botId);
	const second = await service.overview(botId);
	assert.deepEqual([...clock.timers.keys()], timersBefore);
	assert.equal(driver.calls.filter((args) => args[0] === 'stats').length, 2);
	assert.equal(driver.calls.filter((args) => args[0] === 'run').length, 2);
	assert.equal(first.cpuPercent, 2.5);
	assert.equal(first.memoryBytes, 16 * 1024 ** 2);
	assert.equal(first.homeBytes, 123 * 1024);
	assert.equal(second.uptimeMs, 60000);
	assert.equal(Buffer.byteLength(second.log), 256 * 1024);
	assert.equal(second.log.includes('secret'), false);
	assert.ok(second.log.endsWith('key=[redacted]\n'));
	assert.equal(first.usageRead, true);
	const log = new BotLogTail(['secret', 'secret-long'], 32);
	log.push('secret-long');
	log.push('secret');
	assert.equal(log.finish(), '[redacted][redacted]');
});

// @covers bot-environment: Containers
test('4.13 workload list and actions exclude bot, helpers, probes and other bots', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	const sibling = {
		Id: 'f'.repeat(64),
		Name: '/database',
		Config: { Image: 'postgres', Labels: { 'terminay.bot': botId } },
		State: { Status: 'exited' },
		NetworkSettings: { Ports: { '5432/tcp': [] } },
		Created: '2026-11-01',
	};
	driver.resources.set('container:database', sibling);
	driver.resources.set('container:workload-with-image-labels', {
		...sibling,
		Id: 'd'.repeat(64),
		Name: '/workload-with-image-labels',
		Config: {
			Labels: {
				'terminay.bot': botId,
				'terminay.workload': '1',
				'terminay.managed': '0',
				'terminay.helper': 'inherited-image-label',
			},
		},
	});
	driver.resources.set('container:other', {
		...sibling,
		Id: 'e'.repeat(64),
		Config: { Labels: { 'terminay.bot': 'other' } },
	});
	const internal = [
		{ 'terminay.managed': '1', 'terminay.helper': botId },
		{ 'terminay.managed': '1' },
		{ 'terminay.helper': '' },
	].map((labels, i) => ({
		...sibling,
		Id: String(i + 1).repeat(64),
		Name: `/helper-${i}`,
		Config: { Labels: { 'terminay.bot': botId, ...labels } },
	}));
	for (const container of internal)
		driver.resources.set(`container:${container.Name}`, container);
	const list = await service.containers(botId);
	assert.equal(list.length, 2);
	assert.ok(
		list.some((container) => container.name === 'workload-with-image-labels'),
	);
	assert.equal(list[0].name, 'database');
	assert.equal(list[0].image, 'postgres');
	assert.match(list[0].ports, /5432/);
	for (const container of internal)
		for (const action of ['start', 'stop', 'restart', 'logs', 'remove'])
			await assert.rejects(
				service.containerAction(botId, container.Id, action, true),
				/does not belong/,
			);
	for (const action of ['start', 'stop', 'restart', 'logs'])
		await service.containerAction(botId, sibling.Id, action);
	await assert.rejects(
		service.containerAction(botId, sibling.Id, 'remove'),
		/confirmation/,
	);
	await assert.rejects(
		service.containerAction(botId, 'e'.repeat(64), 'start'),
		/does not belong/,
	);
	await assert.rejects(
		service.containerAction(
			botId,
			driver.resources.get(`container:${name}`).Id,
			'stop',
		),
		/does not belong/,
	);
	await service.containerAction(botId, sibling.Id, 'remove', true);
	assert.ok(
		driver.calls.some(
			(args) =>
				args[0] === 'container' &&
				args[1] === 'rm' &&
				args.at(-1) === sibling.Id,
		),
	);
});

test('environment protocol refuses unauthorized reads/writes and capability-bound callers', async (t) => {
	const { service } = setup(t);
	const registry = createBotEnvironmentOperations(service);
	for (const context of [
		{ authScope: 'read' },
		{ authScope: 'write', claims: { projectId: 'p' } },
		{ authScope: 'admin', claims: { capabilityId: 'token' } },
		{ authScope: 'write', clientId: 'system:mcp' },
	]) {
		const request = {
			envelope: { payload: { botId } },
			context: {
				clientId: 'client',
				signal: new AbortController().signal,
				...context,
			},
		};
		await assert.rejects(
			registry.queries['bots.environment.overview'](request),
			/authority/,
		);
		await assert.rejects(
			registry.commands['bots.environment.start'](request),
			/authority/,
		);
	}
});

test('4.3 recreate requires confirmation for active sessions; 4.8 helper teardown cannot rearm stale deadlines', async (t) => {
	const { service } = setup(t);
	await service.start(botId);
	service.setActivity(botId, {
		runningSessions: 1,
		queuedSessions: 0,
		shells: 0,
		desktops: 0,
	});
	await assert.rejects(service.recreate(botId), /confirmation/);
	assert.equal(service.state(botId), 'running');
	await service.recreate(botId, true);
	const clock = fakeClock();
	const helper = new BotHelperIdleDeadline(
		() => assert.fail('closed helper fired'),
		clock,
	);
	const release = helper.acquire();
	helper.close();
	release();
	assert.equal(clock.timers.size, 0);
	assert.throws(() => helper.acquire(), /closed/);
});

test('4.7 discovers socket gid inside the engine namespace using a bounded local helper', async (t) => {
	const { service, driver, hooks } = setup(t, {
		kind: 'podman',
		rootless: true,
		socket: '/run/user/501/podman/podman.sock',
	});
	hooks.socketGid = undefined;
	service.register({ id: botId });
	await service.start(botId);
	const helper = driver.calls.find(
		(args) => args[0] === 'run' && args.includes('stat'),
	);
	assert.ok(
		helper.includes(
			'type=bind,source=/run/user/501/podman/podman.sock,target=/run/engine.sock,readonly',
		),
	);
	assert.ok(helper.includes('keep-id:uid=501,gid=20'));
	assert.ok(helper.includes('--rm'));
	assert.ok(helper.includes('--pids-limit'));
	assert.ok(helper.includes('never'));
	assert.ok(helper.includes('none'));
	const create = driver.calls.find(
		(args) => args[0] === 'container' && args[1] === 'create',
	);
	assert.equal(create[create.indexOf('--group-add') + 1], '999');
});

// @covers bot-engine-recovery: Environment observation has bounded effects
test('unchanged reconciliation publishes nothing and does not postpone idle stop', async (t) => {
	const { service, driver, clock } = setup(t);
	await service.start(botId);
	let changed = 0;
	service.on('changed', () => changed++);
	const timers = [...clock.timers.entries()];
	clock.tick(1000);
	await service.reconcile(botId);
	await service.reconcile(botId);
	assert.equal(changed, 0);
	assert.deepEqual([...clock.timers.entries()], timers);
	assert.equal(driver.calls.filter((c) => c[0] === 'run').length, 0);
});

// @covers bot-engine-recovery: Environment observation has bounded effects
test('two-bot overview helpers and workloads cannot invalidate summaries or grow reconciliation work', async (t) => {
	const { service, driver } = setup(t);
	const other = 'fed654cba321';
	service.register({ id: other });
	await service.start(botId);
	await service.start(other);
	const engine = new EventEmitter();
	engine.availability = { available: true };
	t.after(service.follow(engine));
	let changed = 0;
	service.on('changed', () => changed++);
	const run = driver.run;
	driver.run = async (args, options) => {
		const result = await run(args, options);
		if (args[0] === 'run')
			for (const action of [
				'create',
				'init',
				'attach',
				'start',
				'die',
				'destroy',
			])
				engine.emit('container-event', {
					Type: 'container',
					Action: action,
					Actor: {
						Attributes: {
							name: 'random-helper',
							'terminay.server': 'server',
							'terminay.bot': botId,
							'terminay.role': 'helper',
						},
					},
				});
		return result;
	};
	await service.overview(botId);
	const before = driver.calls.length;
	for (const event of [
		{},
		{ Name: 'unknown' },
		{ Name: name, Attributes: { 'terminay.server': 'foreign' } },
		{ Actor: { Attributes: { name, 'terminay.workload': '1' } } },
		{ Name: name, Attributes: { 'terminay.role': 'helper' } },
	])
		engine.emit('container-event', event);
	await new Promise(setImmediate);
	assert.equal(changed, 0);
	assert.equal(driver.calls.length, before);
	assert.equal(driver.calls.filter((c) => c[0] === 'run').length, 1);
	driver.resources.delete(`container:${name}`);
	const observed = once(service, 'changed');
	for (let i = 0; i < 100; i++)
		engine.emit('container-event', {
			Type: 'container',
			Actor: {
				Attributes: {
					name,
					'terminay.server': 'server',
					'terminay.bot': botId,
				},
			},
		});
	await observed;
	await new Promise(setImmediate);
	assert.equal(changed, 1);
	assert.equal(
		driver.calls
			.slice(before)
			.filter((c) => c[0] === 'inspect' && c[1] === 'container').length,
		2,
	);
	assert.ok(driver.calls.slice(before).every((c) => c[2] === name));
});

// @covers bot-engine-recovery: Environment observation has bounded effects
test('cheap state query validates bot authority without engine or measurement work', async (t) => {
	const { service, driver } = setup(t);
	const registry = createBotEnvironmentOperations(service);
	const handler = registry.queries['bots.environment.state'];
	const request = {
		context: {
			authScope: 'write',
			connectionId: 'c',
			clientId: 'u',
			signal: new AbortController().signal,
		},
		envelope: { payload: { botId } },
	};
	assert.equal(await handler(request), 'not-created');
	assert.equal(driver.calls.length, 0);
	await assert.rejects(
		handler({ ...request, context: { ...request.context, authScope: 'read' } }),
		(e) => e.code === 'forbidden',
	);
	await assert.rejects(
		handler({ ...request, envelope: { payload: { botId: 'fed654cba321' } } }),
		/not found/,
	);
});

test('a stopped container whose home was lost is recreated with an owned home before session startup', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	await service.stop(botId);
	driver.resources.delete(`volume:${name}-home`);
	await service.prepareSession(botId);
	assert.equal(
		driver.resources.get(`volume:${name}-home`).Labels['terminay.bot'],
		botId,
	);
	assert.equal(service.state(botId), 'running');
	assert.ok(driver.calls.some((c) => c[0] === 'container' && c[1] === 'rm'));
});

test('disposing an event follower and closing environments cancels pending repair and cannot rearm idle', async (t) => {
	const { service, driver, clock } = setup(t);
	const engine = new EventEmitter();
	engine.availability = { available: true };
	const detach = service.follow(engine);
	let release;
	driver.inspect = async () =>
		new Promise((resolve) => {
			release = resolve;
		});
	let changed = 0;
	service.on('changed', () => changed++);
	engine.emit('container-event', { Actor: { Attributes: { name } } });
	await new Promise(setImmediate);
	detach();
	service.close();
	release({
		Config: {
			Labels: {
				'terminay.server': 'server',
				'terminay.bot': botId,
				'terminay.managed': '1',
			},
		},
		State: { Running: true },
	});
	await new Promise(setImmediate);
	engine.emit('container-event', { Actor: { Attributes: { name } } });
	assert.equal(changed, 0);
	assert.equal(clock.timers.size, 0);
});

// @covers bot-environment: Container lifecycle
test('a bot name held by storage a removed container left behind is cleared by its own id, once, and creation retried', async (t) => {
	const { service, driver } = setup(t);
	const run = driver.run;
	const storage = 'b'.repeat(64);
	const creates = () =>
		driver.calls.filter(
			(args) => args[0] === 'container' && args[1] === 'create',
		).length;
	const removals = () =>
		driver.calls.filter((args) => args[0] === 'container' && args[1] === 'rm');
	let held = true;
	let clears = true;
	driver.leftover = async (key) => (held && key === name ? storage : undefined);
	driver.run = async (args, options) => {
		if (args[0] === 'container' && args[1] === 'create' && held) {
			driver.calls.push(args);
			throw new EngineCommandError('conflict', 'engine API request failed');
		}
		if (args[0] === 'container' && args[1] === 'rm' && clears) held = false;
		return run(args, options);
	};
	await service.start(botId);
	assert.equal(service.state(botId), 'running');
	assert.equal(creates(), 2);
	// The storage is removed by its id, never by the bot's name.
	assert.deepEqual(removals(), [['container', 'rm', '-f', storage]]);

	const restart = async () => {
		await service.remove(botId, false);
		service.register({ id: botId });
		held = true;
		return { creates: creates(), removals: removals().length };
	};
	const refused = (error) =>
		error instanceof EngineCommandError && error.code === 'conflict';

	// A name that stays refused fails after the one retry instead of looping.
	let before = await restart();
	clears = false;
	await assert.rejects(service.start(botId), refused);
	assert.equal(service.state(botId), 'failed');
	assert.equal(creates() - before.creates, 2);

	// With no leftover storage to name, nothing is removed and nothing retried.
	before = await restart();
	driver.leftover = async () => undefined;
	await assert.rejects(service.start(botId), refused);
	assert.equal(creates() - before.creates, 1);
	assert.equal(removals().length, before.removals);

	// An engine that cannot say fails the same way as one with no leftover.
	before = await restart();
	driver.leftover = async () => {
		throw new EngineCommandError(
			'deadline',
			'engine operation deadline exceeded',
		);
	};
	await assert.rejects(service.start(botId), refused);
	assert.equal(creates() - before.creates, 1);

	const failure = botFailure(
		new EngineCommandError('conflict', 'engine API request failed'),
	);
	assert.equal(failure.code, 'conflict');
	assert.match(failure.message, /its name was still in use\. Try again/);
});

test('only Podman storage listed under exactly the bot name, with no container behind it, counts as a leftover', async () => {
	const id = 'c'.repeat(64);
	const routes = [];
	const driver = (kind, listed) =>
		new SocketDriver(
			{ pin: { kind, address: 'local', identity: 'identity' } },
			{
				json: async (method, route) => {
					routes.push([method, route]);
					return listed;
				},
			},
		);
	const entry = (extra = {}) => ({
		Id: id,
		Names: [name],
		State: 'storage',
		...extra,
	});
	assert.equal(await driver('podman', [entry()]).leftover(name), id);
	const [method, route] = routes[0];
	assert.equal(method, 'GET');
	assert.match(route, /^\/v4\.0\.0\/libpod\/containers\/json\?/);
	assert.equal(
		new URLSearchParams(route.split('?')[1]).get('external'),
		'true',
	);
	// The engine's name filter matches substrings.
	assert.equal(
		await driver('podman', [entry({ Names: [`${name}-old`] })]).leftover(name),
		undefined,
	);
	assert.equal(
		await driver('podman', [entry({ State: 'exited' })]).leftover(name),
		undefined,
	);
	assert.equal(
		await driver('podman', [entry({ Id: 'short' })]).leftover(name),
		undefined,
	);
	assert.equal(await driver('podman', undefined).leftover(name), undefined);
	const asked = routes.length;
	assert.equal(await driver('docker', [entry()]).leftover(name), undefined);
	assert.equal(routes.length, asked);
});

const idle = { runningSessions: 1, queuedSessions: 0, shells: 0, desktops: 0 };
const creates = (driver) =>
	driver.calls.filter((a) => a[0] === 'container' && a[1] === 'create').length;
const settle = () => new Promise((resolve) => setImmediate(resolve));

// @covers bot-environment: Containers follow the current image
test('an out-of-date running container updates itself before a run only while idle', async (t) => {
	const { service, driver, fingerprint } = setup(t);
	await service.start(botId);
	fingerprint('fingerprint-2');
	// Anything else using the machine keeps the old container.
	for (const busy of [{ shells: 1 }, { desktops: 1 }, { runningSessions: 2 }]) {
		service.setActivity(botId, { ...idle, ...busy });
		await service.prepareSession(botId);
		assert.equal((await service.overview(botId)).current, false);
	}
	// The desktop preview beside Chat is not a desktop in use.
	service.setActivity(botId, { ...idle, previews: 1 });
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, true);
	fingerprint('fingerprint-2b');
	// A plain start never replaces a running container.
	service.setActivity(botId, idle);
	await service.start(botId);
	assert.equal((await service.overview(botId)).current, false);
	// Nothing else uses the machine: the run gets the current image first.
	const volume = driver.resources.get(`volume:${name}-home`);
	driver.calls.length = 0;
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, true);
	assert.equal(service.state(botId), 'running');
	assert.equal(driver.resources.get(`volume:${name}-home`), volume);
	// The update never stops the session it is preparing.
	assert.equal(
		driver.calls.some((args) => args[0] === 'sessions-stop'),
		false,
	);
	assert.equal(creates(driver), 1);
});

test('a remember execution waiting to start never holds back an idle update; one preparing or running does', async (t) => {
	const { service, fingerprint } = setup(t);
	await service.start(botId);
	const reply = { ...idle, runningSessions: 2, rememberSessions: 1 };
	// The reply is the only work execution and the pass has not prepared:
	// the reply gets the current image.
	fingerprint('fingerprint-2');
	service.setActivity(botId, reply);
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, true);
	// A remember execution never updates the container itself.
	fingerprint('fingerprint-3');
	service.setActivity(botId, { ...idle, rememberSessions: 1 });
	await service.prepareSession(botId, { remember: true });
	assert.equal((await service.overview(botId)).current, false);
	// From its preparation until it ends, nothing replaces the container
	// under it; the reply still prepares, on the old container.
	service.setActivity(botId, reply);
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, false);
	assert.equal(service.state(botId), 'running');
	// Once no remember execution is active, the next run updates again.
	service.setActivity(botId, idle);
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, true);
	// Two work executions still keep the old container, whatever the pass.
	fingerprint('fingerprint-4');
	service.setActivity(botId, {
		...idle,
		runningSessions: 3,
		rememberSessions: 1,
	});
	await service.prepareSession(botId);
	assert.equal((await service.overview(botId)).current, false);
});

test('an unknown fingerprint never updates; an AppArmor-only change does', async (t) => {
	const { service, driver, fingerprint } = setup(t);
	await service.start(botId);
	service.setActivity(botId, idle);
	fingerprint('');
	driver.calls.length = 0;
	await service.prepareSession(botId);
	assert.equal(creates(driver), 0);
	fingerprint('fingerprint-1');
	// Made under another AppArmor choice than a new container would get.
	driver.resources.get(`container:${name}`).Config.Labels['terminay.apparmor'] =
		'terminay-bot';
	await service.prepareSession(botId);
	assert.equal(creates(driver), 1);
	assert.equal((await service.overview(botId)).current, true);
});

test('a clean rebuild with the same fingerprint updates an idle bot; an unknown image ID never does', async (t) => {
	const { service, driver, imageId } = setup(t);
	imageId('sha256:first');
	await service.start(botId);
	service.setActivity(botId, idle);
	driver.calls.length = 0;
	await service.prepareSession(botId);
	assert.equal(creates(driver), 0, 'the same image changes nothing');
	// The image is rebuilt from scratch: same inputs, a new image.
	imageId('second');
	assert.equal((await service.overview(botId)).current, false);
	await service.prepareSession(botId);
	assert.equal(creates(driver), 1);
	assert.equal((await service.overview(botId)).current, true);
	assert.equal(driver.resources.get(`container:${name}`).Image, 'second');
	// The engine could not say which image is current: nothing is replaced.
	imageId(undefined);
	driver.calls.length = 0;
	await service.prepareSession(botId);
	assert.equal(creates(driver), 0);
	assert.equal((await service.overview(botId)).current, true);
});

// @covers bot-environment: Containers follow the current image
test('a failed build during an idle update keeps the running container and the run', async (t) => {
	const { service, driver, hooks, fingerprint } = setup(t);
	await service.start(botId);
	service.setActivity(botId, idle);
	fingerprint('fingerprint-2');
	hooks.ensureImage = async () => {
		throw new Error('build failed');
	};
	driver.calls.length = 0;
	await service.prepareSession(botId);
	assert.equal(service.state(botId), 'running');
	assert.equal(
		driver.calls.some((a) => a[1] === 'rm' || a[0] === 'helper-close'),
		false,
	);
	assert.equal(driver.resources.get(`container:${name}`).State.Running, true);
});

test('restart applies an update, and any recreation applies pending limits', async (t) => {
	const { service, driver, fingerprint } = setup(t);
	await service.start(botId);
	fingerprint('fingerprint-2');
	await service.restart(botId);
	assert.equal((await service.overview(botId)).current, true);
	const limits = { cpus: 1, memoryBytes: 2 * 1024 ** 3, pids: 512 };
	service.register({ id: botId, limits });
	assert.equal((await service.overview(botId)).limitsChangePending, true);
	fingerprint('fingerprint-3');
	service.setActivity(botId, idle);
	await service.prepareSession(botId);
	const overview = await service.overview(botId);
	assert.equal(overview.current, true);
	assert.equal(overview.limitsChangePending, false);
	const create = driver.calls.filter(
		(a) => a[0] === 'container' && a[1] === 'create',
	);
	assert.ok(create.at(-1).includes(String(2 * 1024 ** 3)));
});

test('a recreate whose old container cannot be removed fails before creating one', async (t) => {
	const { service, driver, clock } = setup(t);
	await service.start(botId);
	const run = driver.run;
	driver.run = async (args, options) => {
		if (args[0] === 'container' && args[1] === 'rm')
			throw new EngineCommandError('conflict', 'engine API request failed');
		return run(args, options);
	};
	driver.calls.length = 0;
	const pending = service.recreate(botId, true);
	const removalDeadline = () =>
		[...clock.timers.values()].some((t) => t.at === clock.now + 15_000);
	for (let i = 0; i < 1000 && !removalDeadline(); i++) await settle();
	assert.ok(removalDeadline());
	clock.tick(15_000);
	await assert.rejects(
		pending,
		(error) => error instanceof EngineCommandError && error.code === 'conflict',
	);
	assert.equal(creates(driver), 0);
});

test('a force-remove that races the engine’s own removal waits for its destroy event', async () => {
	const engine = (inspectResult, rmErrors) => {
		const calls = [];
		let listener;
		let closed = 0;
		const driver = {
			run: async (args) => {
				calls.push(args);
				const error = rmErrors.shift();
				if (error) throw new EngineCommandError(error, error);
				return '';
			},
			inspect: async () => {
				if (inspectResult instanceof Error) throw inspectResult;
				return inspectResult;
			},
			events: (onEvent) => {
				listener = onEvent;
				return () => {
					closed++;
				};
			},
		};
		return {
			driver,
			calls,
			emit: (event) => listener?.(event),
			get closed() {
				return closed;
			},
		};
	};
	const destroy = (container) => ({
		Type: 'container',
		Action: 'destroy',
		Actor: { Attributes: { name: container } },
	});

	// 409, then the engine's own removal finishes.
	let e = engine({ Id: 'x' }, ['conflict']);
	let timers = fakeClock();
	let pending = removeContainer(e.driver, 'helper', { timers });
	await settle();
	e.emit(destroy('other'));
	e.emit(destroy('helper'));
	await pending;
	assert.equal(e.calls.length, 1);
	assert.equal(e.closed, 1);
	assert.equal(timers.timers.size, 0);

	// 409, but it is already gone: no waiting at all.
	e = engine(undefined, ['conflict']);
	await removeContainer(e.driver, 'helper', { timers: fakeClock() });
	assert.equal(e.closed, 1);

	// 404 means already gone.
	e = engine({ Id: 'x' }, ['not-found']);
	await removeContainer(e.driver, 'helper');
	assert.equal(e.calls.length, 1);

	// Deadline: the final forced removal finding nothing counts as done…
	e = engine({ Id: 'x' }, ['conflict', 'not-found']);
	timers = fakeClock();
	pending = removeContainer(e.driver, 'helper', { timers });
	await settle();
	timers.tick(15_000);
	await pending;
	assert.equal(e.calls.length, 2);

	// …and a removal still refused is reported.
	e = engine({ Id: 'x' }, ['conflict', 'conflict']);
	timers = fakeClock();
	pending = removeContainer(e.driver, 'helper', { timers });
	await settle();
	timers.tick(15_000);
	await assert.rejects(pending, /did not finish removing/);
	assert.equal(e.closed, 1);

	// Inspection failures and other errors pass through.
	e = engine(new Error('inspect failed'), ['conflict']);
	await assert.rejects(
		removeContainer(e.driver, 'helper', { timers: fakeClock() }),
		/inspect failed/,
	);
	assert.equal(e.closed, 1);
	e = engine({ Id: 'x' }, ['not-running']);
	await assert.rejects(removeContainer(e.driver, 'helper'), /not-running/);
});

test('activity admitted while an idle update builds keeps the existing container', async (t) => {
	for (const busy of [{ shells: 1 }, { desktops: 1 }, { runningSessions: 2 }]) {
		const { service, driver, hooks, fingerprint } = setup(t);
		await service.start(botId);
		service.setActivity(botId, idle);
		fingerprint('fingerprint-2');
		hooks.ensureImage = async () => {
			service.setActivity(botId, { ...idle, ...busy });
			return 'fingerprint-2';
		};
		driver.calls.length = 0;
		await service.prepareSession(botId);
		assert.equal(creates(driver), 0);
		assert.equal(service.state(botId), 'running');
		assert.equal(
			driver.calls.some((a) => a[1] === 'rm'),
			false,
		);
	}
});
test('the removal deadline also bounds a stalled inspection', async () => {
	const timers = fakeClock();
	let calls = 0;
	let closed = false;
	const pending = removeContainer(
		{
			run: async () => {
				if (++calls === 1) throw new EngineCommandError('conflict', 'busy');
				return '';
			},
			inspect: () => new Promise(() => {}),
			events: () => () => {
				closed = true;
			},
		},
		'helper',
		{ timers },
	);
	await settle();
	timers.tick(15_000);
	await pending;
	assert.equal(calls, 2);
	assert.equal(closed, true);
	assert.equal(timers.timers.size, 0);
});

test('a slow home measurement does not delay stats or log reads', async (t) => {
	const { service, driver } = setup(t);
	await service.start(botId);
	const run = driver.run;
	let release;
	const blockedHome = new Promise((resolve) => {
		release = resolve;
	});
	let statsRead = false,
		logRead = false,
		homeRead = false;
	driver.run = async (args, options) => {
		if (args[0] === 'stats') statsRead = true;
		if (args[0] === 'logs') logRead = true;
		if (args[0] === 'run' && args.includes('du')) {
			homeRead = true;
			await blockedHome;
		}
		return run(args, options);
	};
	const pending = service.overview(botId);
	try {
		await new Promise((resolve) => setImmediate(resolve));
		assert.ok(homeRead && statsRead && logRead);
	} finally {
		release();
		await pending;
	}
});

// @covers bot-environment: Native memory location
test('preparing a session links the declared native memory folder, after config, and reports the status', async (t) => {
	const { service, driver } = setup(t);
	const NATIVE = '.claude/projects/-home-bot/memory';
	service.register({
		id: botId,
		configFiles: [{ path: '.claude/settings.json', content: '{}' }],
		nativeMemory: NATIVE,
	});
	const exec = driver.exec;
	let output = 'linked\n';
	driver.exec = async (container, command, options) => {
		const result = await exec(container, command, options);
		return command[1] === '--memory-link' ? output : result;
	};
	const prepared = await service.prepareSession(botId);
	assert.deepEqual(prepared, { environment: {}, memoryLink: 'linked' });
	const links = driver.calls.filter(
		(args) => args[0] === 'exec' && args[2][1] === '--memory-link',
	);
	assert.equal(links.length, 1);
	assert.equal(links[0][1], name);
	assert.deepEqual(links[0][2], ['terminay-init', '--memory-link', NATIVE]);
	assert.equal(links[0][3].user, 'root');
	const config = driver.calls.findLastIndex(
		(args) => args[0] === 'exec' && args[2][1] === '--config',
	);
	assert.ok(config >= 0 && config < driver.calls.indexOf(links[0]));
	output = 'unchanged';
	assert.equal((await service.prepareSession(botId)).memoryLink, 'unchanged');
	// A refusal, odd output or a failed exec is logged and never fails the start.
	const logged = [];
	t.mock.method(console, 'error', (line) => logged.push(String(line)));
	output = 'refused:foreign-link\n';
	assert.equal(
		(await service.prepareSession(botId)).memoryLink,
		'refused:foreign-link',
	);
	assert.match(logged.at(-1), /memory link not placed: bot=\w+ foreign-link/);
	output = 'something else';
	assert.equal(
		(await service.prepareSession(botId)).memoryLink,
		'refused:unexpected-output',
	);
	driver.exec = async (container, command, options) => {
		if (command[1] === '--memory-link') throw new Error('exec failed');
		return exec(container, command, options);
	};
	assert.equal(
		(await service.prepareSession(botId)).memoryLink,
		'refused:exec-failed',
	);
	assert.equal(service.state(botId), 'running');
	assert.throws(
		() => service.register({ id: botId, nativeMemory: 'memories/x' }),
		/native memory/,
	);
	assert.throws(
		() => service.register({ id: botId, nativeMemory: '../escape' }),
		/native memory/,
	);
});

test('an older image whose terminay-init predates --memory-link is not linked and still starts', async (t) => {
	const { service, driver } = setup(t);
	service.register({
		id: botId,
		configFiles: [{ path: '.claude/settings.json', content: '{}' }],
		nativeMemory: '.claude/projects/-home-bot/memory',
	});
	// The old init logs "invalid arguments" to stderr and exits 2, which the
	// engine driver reports as a failed container process.
	const exec = driver.exec;
	driver.exec = async (container, command, options) => {
		if (command[1] === '--memory-link')
			throw new EngineCommandError('not-running', 'container process failed', {
				exitCode: 2,
			});
		return exec(container, command, options);
	};
	const logged = [];
	t.mock.method(console, 'error', (line) => logged.push(String(line)));
	assert.deepEqual(await service.prepareSession(botId), {
		environment: {},
		memoryLink: 'refused:exec-failed',
	});
	assert.equal(service.state(botId), 'running');
	assert.match(logged.at(-1), /memory link not placed: bot=\w+ exec-failed/);
	assert.ok(
		driver.calls.some(
			(args) => args[0] === 'exec' && args[2][1] === '--config',
		),
		'config is still restored',
	);
});

// @covers bot-environment: Native memory location
test('an agent with no native memory folder (Codex) gets no link step', async (t) => {
	const { service, driver } = setup(t);
	service.register({
		id: botId,
		configFiles: [{ path: '.codex/config.toml', content: 'fixed' }],
	});
	assert.deepEqual(await service.prepareSession(botId), {
		environment: {},
		memoryLink: null,
	});
	assert.equal(
		driver.calls.some(
			(args) => args[0] === 'exec' && args[2][1] === '--memory-link',
		),
		false,
	);
});

test('two preparations of one bot run the link step one after the other', async (t) => {
	const { service, driver } = setup(t);
	service.register({
		id: botId,
		nativeMemory: '.claude/projects/-home-bot/memory',
	});
	await service.start(botId);
	const exec = driver.exec;
	const events = [];
	let running = 0;
	driver.exec = async (container, command, options) => {
		if (command[1] !== '--memory-link')
			return exec(container, command, options);
		running++;
		events.push(`start:${running}`);
		assert.equal(running, 1, 'link steps overlapped');
		await new Promise((resolve) => setTimeout(resolve, 20));
		running--;
		events.push('end');
		return events.length === 2 ? 'linked' : 'unchanged';
	};
	const [first, second] = await Promise.all([
		service.prepareSession(botId),
		service.prepareSession(botId),
	]);
	assert.deepEqual(events, ['start:1', 'end', 'start:1', 'end']);
	assert.equal(first.memoryLink, 'linked');
	assert.equal(second.memoryLink, 'unchanged');
});
