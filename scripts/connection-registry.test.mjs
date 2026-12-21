import assert from 'node:assert/strict'
import test from 'node:test'
import { ConnectionRegistry } from '../src/shared/connections/connectionRegistry.ts'
import { RecoveryRetrySchedule } from '../src/web/sessionConnectAttempt.ts'
import { CLIENT_SERVER_COMPATIBILITY } from '@terminay/protocol'

function transport() {
	return {
		state: 'open',
		async open() {},
		async close() {
			this.state = 'closed'
		},
		async send() {},
		onStateChange: () => () => {},
		incoming: { [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true }) }) },
	}
}

/** A client that answers the handshake with whatever hello the test wants. */
function fakeClientFactory(hellos) {
	const made = []
	return {
		made,
		create(options) {
			const profileHello = hellos[made.length] ?? hellos[hellos.length - 1]
			const client = {
				options,
				closed: false,
				declared: undefined,
				declareServerCompatibility(requirements) {
					this.declared = requirements
				},
				async connect() {
					if (profileHello instanceof Error) throw profileHello
					return profileHello
				},
				async close() {
					this.closed = true
				},
				async query() {
					return { ok: true }
				},
				onStateChange: () => () => {},
			}
			made.push(client)
			return client
		},
	}
}

function hello(serverId, capabilities = [
	...CLIENT_SERVER_COMPATIBILITY.requiredCapabilities,
	...CLIENT_SERVER_COMPATIBILITY.optionalCapabilities,
]) {
	return {
		type: 'server_hello',
		serverId,
		clientId: `client-${serverId}`,
		serverVersion: '1.0.0',
		protocolVersion: 1,
		capabilities,
	}
}

function registryFor(hellos, options = {}) {
	const clients = fakeClientFactory(hellos)
	const opened = []
	const registry = new ConnectionRegistry({
		createClientId: (role) => `client-${role}`,
		createClient: (clientOptions) => clients.create(clientOptions),
		createContext: async (client, server) => ({
			applicationClient: client,
			serverId: server.serverId,
			clientId: server.clientId,
			serverCapabilities: server.capabilities,
			dispose: async () => {},
		}),
		open: async ({ profileId }) => {
			opened.push(profileId)
			return { transport: transport(), label: `Label for ${profileId}` }
		},
		...options,
	})
	return { clients, opened, registry }
}

/** Wait for the registry to settle: resolves on the change that satisfies
 * the predicate, since every phase change is published to subscribers. */
function settled(registry, predicate) {
	if (predicate(registry.snapshot)) return Promise.resolve(registry.snapshot)
	return new Promise((resolve) => {
		const unsubscribe = registry.subscribe((current) => {
			if (!predicate(current)) return
			unsubscribe()
			resolve(current)
		})
	})
}

// @covers connections-and-client-hosts: Connection vocabulary
test('every connection declares what this bundle needs and names only mechanics itself', async () => {
	const { registry, clients } = registryFor([hello('server-a')])
	registry.startPrimary('local')
	await settled(registry, (current) => current.primary?.phase === 'ready')
	const declared = clients.made[0].declared
	// The requirements travel in the hello through one declaration, so a
	// coarse capability literal cannot drift back in beside them.
	assert.deepEqual(
		declared.requiredCapabilities,
		CLIENT_SERVER_COMPATIBILITY.requiredCapabilities,
	)
	assert.deepEqual(
		declared.optionalCapabilities,
		CLIENT_SERVER_COMPATIBILITY.optionalCapabilities,
	)
	assert.deepEqual(clients.made[0].options.capabilities, [
		'server.health',
		'connection.heartbeat',
	])
	await registry.dispose()
})

// @covers connections-and-client-hosts: Connection vocabulary
test('a window runs one primary connection and attaches more', async () => {
	const { registry, opened } = registryFor([hello('server-a'), hello('server-b')])
	registry.startPrimary('local')
	registry.attach('build-box')
	const snapshot = await settled(
		registry,
		(current) =>
			current.connections.length === 2 &&
			current.connections.every((entry) => entry.phase === 'ready'),
	)
	assert.deepEqual(opened, ['local', 'build-box'])
	// The primary is always first in the order the strip groups by.
	assert.deepEqual(
		snapshot.connections.map((entry) => entry.role),
		['primary', 'attached'],
	)
	assert.equal(snapshot.primary.serverId, 'server-a')
	assert.equal(snapshot.byServerId.get('server-b').profileId, 'build-box')
	assert.equal(snapshot.connections[1].label, 'Label for build-box')
	// Each connection has its own agent store: a second server's agents are
	// never merged into the first's.
	assert.notEqual(
		snapshot.connections[0].agentStatusStore,
		snapshot.connections[1].agentStatusStore,
	)
	await registry.dispose()
})

test('attaching the same profile twice is a no-op, not a second connection', async () => {
	const { registry } = registryFor([hello('server-a'), hello('server-b')])
	registry.startPrimary('local')
	registry.attach('build-box')
	registry.attach('build-box')
	const snapshot = await settled(
		registry,
		(current) => current.connections.length === 2 &&
			current.connections.every((entry) => entry.phase === 'ready'),
	)
	assert.equal(snapshot.connections.length, 2)
	await registry.dispose()
})

test('two servers reporting the same project ids keep distinct connections', async () => {
	// Restored from one data-root copy: same ids, different servers.
	const { registry } = registryFor([hello('server-a'), hello('server-b')])
	registry.startPrimary('local')
	registry.attach('clone')
	const snapshot = await settled(
		registry,
		(current) => current.connections.length === 2 &&
			current.connections.every((entry) => entry.phase === 'ready'),
	)
	assert.equal(snapshot.byServerId.size, 2)
	assert.notEqual(
		snapshot.connections[0].context,
		snapshot.connections[1].context,
	)
	await registry.dispose()
})

// @covers connections-and-client-hosts: Connection failure behaviour
// @covers connections-and-client-hosts: Server compatibility is negotiated by the bundle's client
test('a server missing a required capability is attached and inert', async () => {
	const { registry } = registryFor([
		hello('server-a'),
		hello('server-old', ['terminal.v1']),
	])
	registry.startPrimary('local')
	registry.attach('old-box')
	const snapshot = await settled(
		registry,
		(current) =>
			current.connections.length === 2 &&
			current.connections[1].phase === 'incompatible',
	)
	const old = snapshot.connections[1]
	// It stays attached, so its tabs stay in the strip.
	assert.equal(old.phase, 'incompatible')
	assert.equal(old.compatibility.state, 'incompatible')
	assert.equal(old.compatibility.upgrade, 'server')
	// No feature clients, which is what makes it take no operations.
	assert.equal(old.context, undefined)
	assert.match(old.error, /Update the server/)
	await registry.dispose()
})

// @covers connections-and-client-hosts: Server compatibility is negotiated by the bundle's client
test('a workspace from another release is incompatible, not retried', async () => {
	let contexts = 0
	// The retry delay is the test's: any attempt the registry schedules is
	// recorded here instead of waiting on a real timer.
	const armed = []
	const schedule = new RecoveryRetrySchedule({
		setTimeout: (callback) => armed.push(callback),
		clearTimeout: () => {},
	})
	const { registry, clients } = registryFor([hello('server-old')], {
		createSchedule: () => schedule,
		createContext: async () => {
			contexts += 1
			throw Object.assign(
				new Error('This server keeps its workspace in an older format (5); this Terminay needs 6. Update the server.'),
				{ code: 'workspace_schema_incompatible' },
			)
		},
	})
	registry.startPrimary('remote')
	const snapshot = await settled(
		registry,
		(current) => current.primary?.phase === 'incompatible',
	)
	assert.match(snapshot.primary.error, /Update the server/)
	assert.equal(snapshot.primary.context, undefined)
	assert.equal(clients.made[0].closed, true)
	// The same answer comes back every time, so nothing asks again on its own:
	// no further attempt is armed, at any delay.
	assert.equal(schedule.armed, false)
	assert.equal(armed.length, 0)
	assert.equal(contexts, 1)
	assert.equal(registry.snapshot.primary.phase, 'incompatible')
	await registry.dispose()
})

// @covers connections-and-client-hosts: Bundle manifest compatibility
test('a server missing an optional capability is degraded, not refused', async () => {
	const { registry } = registryFor([
		hello('server-a', [
			...CLIENT_SERVER_COMPATIBILITY.requiredCapabilities,
			...CLIENT_SERVER_COMPATIBILITY.optionalCapabilities.slice(1),
		]),
	])
	registry.startPrimary('local')
	const snapshot = await settled(
		registry,
		(current) => current.primary?.phase === 'ready',
	)
	assert.equal(snapshot.primary.compatibility.state, 'degraded')
	assert.ok(snapshot.primary.context !== undefined)
	await registry.dispose()
})

test('detaching drops the connection and never touches the primary', async () => {
	const { registry, clients } = registryFor([hello('server-a'), hello('server-b')])
	registry.startPrimary('local')
	registry.attach('build-box')
	await settled(
		registry,
		(current) => current.connections.length === 2 &&
			current.connections.every((entry) => entry.phase === 'ready'),
	)
	await registry.detach('build-box')
	assert.equal(registry.snapshot.connections.length, 1)
	assert.equal(registry.snapshot.byServerId.has('server-b'), false)
	// Detaching closes this window's client and nothing else.
	assert.equal(clients.made[1].closed, true)
	assert.equal(clients.made[0].closed, false)
	await assert.rejects(() => registry.detach('local'), /primary/)
	await registry.dispose()
})

test('a disposed registry can be started again, and attaches nothing meanwhile', async () => {
	// React StrictMode mounts, tears down, and mounts again, and leaving the
	// manager disposes the registry the shell then remounts. A second
	// `startPrimary` must not throw the whole shell away.
	const { registry } = registryFor([hello('server-a'), hello('server-a'), hello('server-b')])
	registry.startPrimary('local')
	await settled(registry, (current) => current.primary?.phase === 'ready')
	await registry.dispose()

	// Nothing may be attached to a registry that owns no connections: the entry
	// would have nothing left to tear it down.
	assert.equal(registry.attach('build-box'), undefined)
	assert.deepEqual(registry.snapshot.connections, [])

	registry.startPrimary('local')
	const revived = await settled(registry, (current) => current.primary?.phase === 'ready')
	assert.equal(revived.primary.profileId, 'local')
	registry.attach('build-box')
	await settled(
		registry,
		(current) => current.connections.length === 2,
	)
	await registry.dispose()
})

// @covers connections-and-client-hosts: A failed connection attempt is retried on a fresh endpoint
// #1413: a first connect whose endpoint never answers must not be tried again
// on that same endpoint: the server has already bound it to the lost hello.
test('an attempt the endpoint never answered is retried on a fresh endpoint', async () => {
	const armed = []
	const replaced = []
	const { registry } = registryFor([new Error('Session connect timed out after 20000ms.'), new Error('still nothing'), hello('server-a')], {
		createSchedule: () =>
			new RecoveryRetrySchedule({
				setTimeout: (callback) => armed.push(callback),
				clearTimeout: () => {},
			}),
		open: async ({ replaceEndpoint }) => {
			replaced.push(replaceEndpoint)
			return { transport: transport(), label: 'Local' }
		},
	})
	registry.startPrimary('local')
	await settled(registry, (current) => current.primary?.error !== undefined)
	// The window says what happened while it waits to try again.
	assert.match(registry.snapshot.primary.error, /timed out/)
	for (let retry = 0; retry < 2; retry += 1) {
		while (armed.length === 0) await new Promise((resolve) => setImmediate(resolve))
		armed.shift()()
	}
	await settled(registry, (current) => current.primary?.phase === 'ready')
	assert.deepEqual(replaced, [false, true, true])
	await registry.dispose()
})

// @covers local-desktop-diagnostics: Window connection milestones are recorded
test('the window names how far its own connection got, and no other', async () => {
	const milestones = []
	const { registry } = registryFor([hello('server-a'), new Error('attached server is down')], {
		createSchedule: () =>
			new RecoveryRetrySchedule({ setTimeout: () => 0, clearTimeout: () => {} }),
		onMilestone: (milestone) => {
			milestones.push(milestone)
			throw new Error('a reporter that fails')
		},
	})
	registry.startPrimary('local')
	await settled(registry, (current) => current.primary?.phase === 'ready')
	registry.attach('build-box')
	await settled(registry, (current) => current.connections[1]?.error !== undefined)
	assert.deepEqual(milestones, ['transport-opened', 'handshake-done', 'workspace-ready'])
	await registry.dispose()
})

test('a failed or incompatible attempt ends its milestones with attempt-failed', async () => {
	for (const [answer, reached] of [
		[new Error('no answer'), ['transport-opened', 'attempt-failed']],
		[hello('server-old', ['terminal.v1']), ['transport-opened', 'handshake-done', 'attempt-failed']],
	]) {
		const milestones = []
		const { registry } = registryFor([answer], {
			createSchedule: () =>
				new RecoveryRetrySchedule({ setTimeout: () => 0, clearTimeout: () => {} }),
			onMilestone: (milestone) => milestones.push(milestone),
		})
		registry.startPrimary('local')
		await settled(registry, (current) => current.primary?.error !== undefined)
		assert.deepEqual(milestones, reached)
		await registry.dispose()
	}
})

test('a workspace this window cannot read ends its milestones with attempt-failed', async () => {
	const milestones = []
	const { registry } = registryFor([hello('server-a')], {
		createContext: async () => {
			throw Object.assign(new Error('newer workspace'), { code: 'workspace_schema_incompatible' })
		},
		onMilestone: (milestone) => milestones.push(milestone),
	})
	registry.startPrimary('local')
	await settled(registry, (current) => current.primary?.error !== undefined)
	assert.deepEqual(milestones, ['transport-opened', 'handshake-done', 'attempt-failed'])
	await registry.dispose()
})
