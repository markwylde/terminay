import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CanonicalProjectPathResolver,
	createOperationDispatcher,
	FileServiceError,
	MDX_RUNTIME_OPERATIONS,
	MdxRuntime,
	ServerMdxRuntimeAdapter,
} from '../dist/index.js';

// Issue #1023: every production host (standalone CLI, Desktop's
// serverTerminalAuthority, hosted pairing) authenticates a client as
// `admin` with no `claims`. These tests compose the request context the
// same way, so a scope rule that only accepts claimed connections fails here.

const encoder = new TextEncoder();

const files = new Map([
	['/project/docs/page.mdx', '# Hello'],
	['/project/node_modules/react/package.json', '{"main":"index.js"}'],
	[
		'/project/node_modules/react/index.js',
		'export default { createElement(type, props) { return { type, props } } }',
	],
	[
		'/project/node_modules/react/jsx-runtime.js',
		'export const Fragment = Symbol.for("fragment"); export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;',
	],
	[
		'/project/node_modules/react-dom/client.js',
		'export function createRoot() { return { render() {} } }',
	],
]);
const directories = new Set([
	'/project',
	'/project/docs',
	'/project/node_modules',
	'/project/node_modules/react',
	'/project/node_modules/react-dom',
]);

function storage() {
	const missing = (path) =>
		Object.assign(new Error(`ENOENT ${path}`), { code: 'ENOENT' });
	return {
		realpath(path) {
			if (!files.has(path) && !directories.has(path)) throw missing(path);
			return path;
		},
		stat(path) {
			if (files.has(path))
				return { isFile: true, size: encoder.encode(files.get(path)).byteLength };
			if (directories.has(path)) return { isDirectory: true, size: 0 };
			throw missing(path);
		},
		lstat(path) {
			if (!files.has(path) && !directories.has(path)) throw missing(path);
			return { isSymbolicLink: false };
		},
		readDirectory() {
			return [];
		},
		readRange(path, offset, length) {
			const value = files.get(path);
			if (value === undefined) throw missing(path);
			return encoder.encode(value).slice(offset, offset + length);
		},
	};
}

function adapterFor(...projectIds) {
	return new ServerMdxRuntimeAdapter({
		serverId: 'server-a',
		projects: new Map(
			projectIds.map((projectId) => {
				const fs = storage();
				return [
					projectId,
					{
						projectId,
						runtime: new MdxRuntime({
							projectId,
							resolver: new CanonicalProjectPathResolver('/project', fs),
							storage: fs,
						}),
					},
				];
			}),
		),
	});
}

/** A request context shaped like production: no `claims` key at all unless one is given. */
function request(
	operation,
	payload,
	{ authScope = 'admin', claims, clientId = 'client-a' } = {},
) {
	return {
		envelope: {
			type: operation === MDX_RUNTIME_OPERATIONS.dispose ? 'command' : 'query',
			queryId: 'query-1',
			commandId: 'command-1',
			correlationId: 'correlation-1',
			operation,
			payload,
		},
		body: new Uint8Array(),
		context: {
			connectionId: 'connection-a',
			clientId,
			authScope,
			...(claims === undefined ? {} : { claims }),
			signal: new AbortController().signal,
		},
	};
}

const compilePayload = { projectId: 'project-a', path: 'docs/page.mdx' };

const pathEscape = (error) =>
	error instanceof FileServiceError && error.code === 'path_escape';

// @covers mdx-browser-runtime: Authenticated project scope for runtime operations
test('an unclaimed admin client compiles, reads and disposes an MDX runtime', async () => {
	const adapter = adapterFor('project-a');
	// Straight to the adapter first, so a refusal surfaces as the adapter's own
	// FileServiceError (path_escape) rather than the dispatcher's `forbidden`.
	const direct = await adapter
		.operations()
		.queries[MDX_RUNTIME_OPERATIONS.compile](
			request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
		);
	assert.ok(direct.body.byteLength > 10);
	const dispatcher = createOperationDispatcher(adapter.operations());
	const compiled = await dispatcher.query(
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
	);
	assert.equal(
		compiled.envelope.ok,
		true,
		`compile was refused: ${JSON.stringify(compiled.envelope.error)}`,
	);
	assert.ok(compiled.body.byteLength > 10);
	const runtimeId = compiled.envelope.result.runtimeId;
	const resource = await dispatcher.query(
		request(MDX_RUNTIME_OPERATIONS.resource, {
			projectId: 'project-a',
			runtimeId,
			resourceId: 'entry',
			offset: 0,
			length: compiled.body.byteLength,
		}),
	);
	assert.equal(resource.envelope.ok, true);
	assert.deepEqual([...resource.body], [...compiled.body]);
	const disposed = await dispatcher.command(
		request(MDX_RUNTIME_OPERATIONS.dispose, { projectId: 'project-a', runtimeId }),
	);
	assert.equal(disposed.ok, true, JSON.stringify(disposed.error));
});

test('an unclaimed admin client reaches every hosted project', async () => {
	const dispatcher = createOperationDispatcher(
		adapterFor('project-a', 'project-b').operations(),
	);
	for (const projectId of ['project-a', 'project-b']) {
		const compiled = await dispatcher.query(
			request(MDX_RUNTIME_OPERATIONS.compile, { ...compilePayload, projectId }),
		);
		assert.equal(compiled.envelope.ok, true, projectId);
	}
});

test('a claimed client reaches its own project', async () => {
	const dispatcher = createOperationDispatcher(adapterFor('project-a').operations());
	for (const authScope of ['read', 'admin']) {
		const compiled = await dispatcher.query(
			request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
				authScope,
				claims: { projectId: 'project-a' },
			}),
		);
		assert.equal(compiled.envelope.ok, true, authScope);
	}
});

// @covers mdx-browser-runtime: Authenticated project scope for runtime operations
test('a claim naming another project is refused, even for admin scope', async () => {
	const adapter = adapterFor('project-a', 'project-b');
	const dispatcher = createOperationDispatcher(adapter.operations());
	for (const authScope of ['read', 'write', 'admin']) {
		const claimed = { authScope, claims: { projectId: 'project-b' } };
		await assert.rejects(
			() =>
				adapter
					.operations()
					.queries[MDX_RUNTIME_OPERATIONS.compile](
						request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, claimed),
					),
			pathEscape,
			authScope,
		);
		const refused = await dispatcher.query(
			request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, claimed),
		);
		assert.equal(refused.envelope.ok, false, authScope);
		assert.equal(refused.envelope.error.code, 'forbidden', authScope);
		assert.equal(refused.body?.byteLength ?? 0, 0);
	}
});

test('an unclaimed client below admin scope is refused', async () => {
	const adapter = adapterFor('project-a');
	for (const authScope of ['none', 'read', 'write']) {
		for (const claims of [undefined, {}]) {
			await assert.rejects(
				() =>
					adapter
						.operations()
						.queries[MDX_RUNTIME_OPERATIONS.compile](
							request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
								authScope,
								claims,
							}),
						),
				pathEscape,
				`${authScope} ${JSON.stringify(claims)}`,
			);
		}
	}
});

test('a differing claim cannot read or dispose a runtime in another project', async () => {
	const adapter = adapterFor('project-a', 'project-b');
	const operations = adapter.operations();
	const compiled = await operations.queries[MDX_RUNTIME_OPERATIONS.compile](
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
	);
	const runtimeId = compiled.result.runtimeId;
	for (const authScope of ['read', 'write', 'admin']) {
		const claimed = { authScope, claims: { projectId: 'project-b' } };
		await assert.rejects(
			() =>
				operations.queries[MDX_RUNTIME_OPERATIONS.resource](
					request(
						MDX_RUNTIME_OPERATIONS.resource,
						{ projectId: 'project-a', runtimeId, resourceId: 'entry', offset: 0, length: 1 },
						claimed,
					),
				),
			pathEscape,
			authScope,
		);
		assert.throws(
			() =>
				operations.commands[MDX_RUNTIME_OPERATIONS.dispose](
					request(MDX_RUNTIME_OPERATIONS.dispose, { projectId: 'project-a', runtimeId }, claimed),
				),
			pathEscape,
			authScope,
		);
	}
	// The refused dispose released nothing: the owner still reads its runtime.
	const still = await operations.queries[MDX_RUNTIME_OPERATIONS.resource](
		request(MDX_RUNTIME_OPERATIONS.resource, {
			projectId: 'project-a',
			runtimeId,
			resourceId: 'entry',
			offset: 0,
			length: 1,
		}),
	);
	assert.equal(still.body.byteLength, 1);
});

test('a claimed client without read scope is refused on its own project', async () => {
	const adapter = adapterFor('project-a');
	await assert.rejects(
		() =>
			adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
				request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
					authScope: 'none',
					claims: { projectId: 'project-a' },
				}),
			),
		pathEscape,
	);
});

test('a malformed project claim fails closed, even for admin scope', async () => {
	const adapter = adapterFor('project-a');
	for (const projectId of [null, 7, '', { id: 'project-a' }, ['project-a']]) {
		await assert.rejects(
			() =>
				adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
					request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
						authScope: 'admin',
						claims: { projectId },
					}),
				),
			pathEscape,
			JSON.stringify(projectId),
		);
	}
});

test('an unclaimed admin client naming a project the server does not host is refused', async () => {
	const adapter = adapterFor('project-a');
	await assert.rejects(
		() =>
			adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
				request(MDX_RUNTIME_OPERATIONS.compile, {
					...compilePayload,
					projectId: 'project-z',
				}),
			),
		pathEscape,
	);
});

test('one admin client cannot read or dispose another admin client runtime', async () => {
	const adapter = adapterFor('project-a');
	const operations = adapter.operations();
	const compiled = await operations.queries[MDX_RUNTIME_OPERATIONS.compile](
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
	);
	const runtimeId = compiled.result.runtimeId;
	const other = { clientId: 'client-b' };
	await assert.rejects(
		() =>
			operations.queries[MDX_RUNTIME_OPERATIONS.resource](
				request(
					MDX_RUNTIME_OPERATIONS.resource,
					{ projectId: 'project-a', runtimeId, resourceId: 'entry', offset: 0, length: 1 },
					other,
				),
			),
		pathEscape,
	);
	assert.throws(
		() =>
			operations.commands[MDX_RUNTIME_OPERATIONS.dispose](
				request(MDX_RUNTIME_OPERATIONS.dispose, { projectId: 'project-a', runtimeId }, other),
			),
		pathEscape,
	);
});

test('an admin connection confined by another scoping claim never reaches a project', async () => {
	const adapter = adapterFor('project-a');
	const confined = [
		{ sessionId: 'session-1' },
		{ capability: 'terminal' },
		{ capabilityId: 'cap-1' },
		{ mcpPrincipal: 'terminal:1' },
		{ chatId: 'chat-1' },
		{ botExecutionId: 'bot-1' },
		{ mcp: true },
		'project-a',
		['project-a'],
		7,
	];
	for (const claims of confined) {
		await assert.rejects(
			() =>
				adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
					request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
						authScope: 'admin',
						claims,
					}),
				),
			pathEscape,
			JSON.stringify(claims),
		);
	}
	// A session claim alongside a matching project claim stays in that project.
	const compiled = await adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, {
			authScope: 'read',
			claims: { projectId: 'project-a', sessionId: 'session-1' },
		}),
	);
	assert.ok(compiled.body.byteLength > 10);
});

test('an admin connection with empty or null claims is unclaimed', async () => {
	const adapter = adapterFor('project-a');
	for (const claims of [{}, null]) {
		const compiled = await adapter.operations().queries[MDX_RUNTIME_OPERATIONS.compile](
			request(MDX_RUNTIME_OPERATIONS.compile, compilePayload, { claims }),
		);
		assert.ok(compiled.body.byteLength > 10, JSON.stringify(claims));
	}
});

// @covers mdx-browser-runtime: Authenticated project scope for runtime operations
test('a payload project alone cannot read or dispose a runtime, and the runtime survives', async () => {
	const adapter = adapterFor('project-a');
	const operations = adapter.operations();
	const compiled = await operations.queries[MDX_RUNTIME_OPERATIONS.compile](
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
	);
	const runtimeId = compiled.result.runtimeId;
	for (const authScope of ['none', 'read', 'write']) {
		const unclaimed = { authScope };
		await assert.rejects(
			() =>
				operations.queries[MDX_RUNTIME_OPERATIONS.resource](
					request(
						MDX_RUNTIME_OPERATIONS.resource,
						{ projectId: 'project-a', runtimeId, resourceId: 'entry', offset: 0, length: 1 },
						unclaimed,
					),
				),
			pathEscape,
			authScope,
		);
		assert.throws(
			() =>
				operations.commands[MDX_RUNTIME_OPERATIONS.dispose](
					request(MDX_RUNTIME_OPERATIONS.dispose, { projectId: 'project-a', runtimeId }, unclaimed),
				),
			pathEscape,
			authScope,
		);
	}
	const still = await operations.queries[MDX_RUNTIME_OPERATIONS.resource](
		request(MDX_RUNTIME_OPERATIONS.resource, {
			projectId: 'project-a',
			runtimeId,
			resourceId: 'entry',
			offset: 0,
			length: 1,
		}),
	);
	assert.equal(still.body.byteLength, 1);
});

test('an admin client cannot use its runtime under another project, and the runtime survives', async () => {
	const adapter = adapterFor('project-a', 'project-b');
	const operations = adapter.operations();
	const compiled = await operations.queries[MDX_RUNTIME_OPERATIONS.compile](
		request(MDX_RUNTIME_OPERATIONS.compile, compilePayload),
	);
	const runtimeId = compiled.result.runtimeId;
	await assert.rejects(
		() =>
			operations.queries[MDX_RUNTIME_OPERATIONS.resource](
				request(MDX_RUNTIME_OPERATIONS.resource, {
					projectId: 'project-b',
					runtimeId,
					resourceId: 'entry',
					offset: 0,
					length: 1,
				}),
			),
		pathEscape,
	);
	assert.throws(
		() =>
			operations.commands[MDX_RUNTIME_OPERATIONS.dispose](
				request(MDX_RUNTIME_OPERATIONS.dispose, { projectId: 'project-b', runtimeId }),
			),
		pathEscape,
	);
	const still = await operations.queries[MDX_RUNTIME_OPERATIONS.resource](
		request(MDX_RUNTIME_OPERATIONS.resource, {
			projectId: 'project-a',
			runtimeId,
			resourceId: 'entry',
			offset: 0,
			length: 1,
		}),
	);
	assert.equal(still.body.byteLength, 1);
});
