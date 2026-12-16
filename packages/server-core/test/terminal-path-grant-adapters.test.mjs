import assert from 'node:assert/strict';
import { mkdir, mkdtemp, open, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	CanonicalProjectPathResolver,
	createOperationDispatcher,
	createTerminalPathGrantScopes,
	FILE_CATALOG_OPERATIONS,
	FILE_CONTENT_OPERATIONS,
	FileCatalog,
	FileContentStreamService,
	refuseRootlessProjectOperations,
	refuseTerminalPathGrants,
	ServerFileCatalogAdapter,
	ServerFileContentAdapter,
	TerminalPathGrantRegistry,
} from '../dist/index.js';
import { TERMINAL_PATH_GRANT_READ_OPERATIONS } from '@terminay/protocol';

const storage = {
	realpath: (path) => realpath(path),
	stat: async (path) => {
		const value = await stat(path);
		return { isDirectory: value.isDirectory(), isFile: value.isFile(), size: value.size, mtimeMs: value.mtimeMs, mode: value.mode };
	},
	readDirectory: async (path) =>
		(await readdir(path, { withFileTypes: true })).map((entry) => ({
			name: entry.name,
			type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'other',
		})),
	readRange: async (path, offset, length) => {
		const handle = await open(path, 'r');
		try {
			const buffer = Buffer.alloc(length);
			const { bytesRead } = await handle.read(buffer, 0, length, offset);
			return Uint8Array.from(buffer.subarray(0, bytesRead));
		} finally {
			await handle.close();
		}
	},
};

const owner = { clientId: 'client-a', connectionId: 'connection-a' };

async function withAdapters(run) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'terminay-grant-adapters-')));
	const project = join(root, 'project');
	const outside = join(root, 'drops');
	await mkdir(project, { recursive: true });
	await mkdir(outside, { recursive: true });
	await writeFile(join(project, 'notes.md'), '# project\n');
	await writeFile(join(outside, 'notes.md'), '# outside\nsecond\n');
	await writeFile(join(outside, 'neighbour.txt'), 'neighbour');
	const resolver = new CanonicalProjectPathResolver(project, storage);
	const grants = new TerminalPathGrantRegistry({ serverId: 'server-a' });
	const scopes = createTerminalPathGrantScopes({ grants, storage });
	const content = new ServerFileContentAdapter({
		serverId: 'server-a',
		projects: { 'project-a': { projectId: 'project-a', content: new FileContentStreamService(resolver, storage) } },
		grantScope: scopes.content,
	});
	const catalog = new ServerFileCatalogAdapter({
		serverId: 'server-a',
		projects: { 'project-a': { projectId: 'project-a', catalog: new FileCatalog(resolver, storage) } },
		grantScope: scopes.catalog,
	});
	const grant = grants.issue({ projectId: 'project-a', sessionId: 's', owner, canonicalPath: join(outside, 'notes.md') });
	const dispatcher = createOperationDispatcher({
		queries: { ...content.operations().queries, ...catalog.operations().queries },
		commands: { ...content.operations().commands, ...catalog.operations().commands },
	});
	let serial = 0;
	const query = (operation, payload, context = {}) =>
		dispatcher.query({
			body: new Uint8Array(),
			context: { authScope: 'write', ...owner, signal: new AbortController().signal, claims: { projectId: 'project-a' }, ...context },
			envelope: { type: 'query', queryId: `q${++serial}`, operation, payload },
		});
	const command = (operation, payload) =>
		dispatcher.command({
			body: new Uint8Array(),
			context: { authScope: 'write', ...owner, signal: new AbortController().signal, claims: { projectId: 'project-a' } },
			envelope: { type: 'command', commandId: `c${++serial}`, correlationId: 'x', operation, payload },
		});
	try {
		await run({ grant, grants, query, command, outside, project });
	} finally {
		scopes.dispose();
		await rm(root, { recursive: true, force: true });
	}
}

const result = (response) => response.envelope ?? response;

// @covers file-viewer: Reads a grant allows
test('a grant reads its own file through every allowed content operation', async () => {
	await withAdapters(async ({ grant, query }) => {
		const scoped = { projectId: 'project-a', grantId: grant.grantId, path: 'notes.md' };
		const text = result(await query(FILE_CONTENT_OPERATIONS.readText, { ...scoped, offset: 0, length: 64 }));
		assert.equal(text.ok, true, JSON.stringify(text));
		assert.equal(text.result.text, '# outside\nsecond\n');
		assert.equal(text.result.relativePath, 'notes.md');
		const range = await query(FILE_CONTENT_OPERATIONS.readRange, { ...scoped, offset: 2, length: 7 });
		assert.equal(result(range).ok, true);
		assert.equal(result(range).result.relativePath, 'notes.md');
		assert.equal(new TextDecoder().decode(range.body), 'outside');
		assert.equal(result(await query(FILE_CONTENT_OPERATIONS.capabilities, scoped)).ok, true);
		assert.equal(result(await query(FILE_CONTENT_OPERATIONS.readHex, { ...scoped, offset: 0, length: 1 })).ok, true);
		assert.equal(result(await query(FILE_CONTENT_OPERATIONS.readPreview, scoped)).ok, true);
		// The grant's line index is its own, not the project's file of the same name.
		const metadata = result(await query(FILE_CONTENT_OPERATIONS.textMetadata, scoped));
		assert.equal(metadata.result.lineCount, 3);
		assert.equal(result(await query(FILE_CONTENT_OPERATIONS.textMetadata, { projectId: 'project-a', path: 'notes.md' })).result.lineCount, 2);
		const lines = result(await query(FILE_CONTENT_OPERATIONS.textLines, { ...scoped, startLine: 0, lineCount: 1 }));
		assert.deepEqual(lines.result.lines.map((line) => line.text), ['# outside']);
		const preview = result(await query(FILE_CATALOG_OPERATIONS.previewMetadata, scoped));
		assert.equal(preview.ok, true, JSON.stringify(preview));
		assert.equal(preview.result.previewKind, 'markdown');
	});
});

// @covers file-viewer: Terminal-path read grants
// @covers file-viewer: Operations that refuse a grant
test('a grant reaches no other file, connection, project or operation', async () => {
	await withAdapters(async ({ grant, query, command }) => {
		const refused = (response) => {
			const value = result(response);
			assert.equal(value.ok, false, JSON.stringify(value));
		};
		const base = { projectId: 'project-a', grantId: grant.grantId };
		refused(await query(FILE_CONTENT_OPERATIONS.readText, { ...base, path: 'neighbour.txt', offset: 0, length: 8 }));
		refused(await query(FILE_CONTENT_OPERATIONS.readText, { ...base, path: '../drops/neighbour.txt', offset: 0, length: 8 }));
		refused(await query(FILE_CONTENT_OPERATIONS.readText, { ...base, path: 'notes.md', offset: 0, length: 8 }, { connectionId: 'connection-b' }));
		refused(await query(FILE_CONTENT_OPERATIONS.readText, { ...base, path: 'notes.md', offset: 0, length: 8 }, { claims: { projectId: 'project-b' } }));
		refused(await query(FILE_CONTENT_OPERATIONS.readText, { ...base, folderId: 'folder-a', path: 'notes.md', offset: 0, length: 8 }));
		refused(await query(FILE_CATALOG_OPERATIONS.list, { ...base, path: '.' }));
		refused(await query(FILE_CATALOG_OPERATIONS.search, { ...base, path: '.', query: 'neighbour' }));
		refused(await query(FILE_CATALOG_OPERATIONS.size, { ...base, path: '.' }));
		refused(await query(FILE_CATALOG_OPERATIONS.tasks, { ...base, path: '.' }));
		refused(await command(FILE_CATALOG_OPERATIONS.delete, { ...base, path: 'notes.md' }));
		refused(await command(FILE_CATALOG_OPERATIONS.rename, { ...base, path: 'notes.md', destination: 'moved.md' }));
		refused(await command(FILE_CATALOG_OPERATIONS.createFile, { ...base, path: 'new.md', bytesBase64: '' }));
	});
});

// @covers file-viewer: Releasing terminal-path read grants
test('a grant stops reading once released', async () => {
	await withAdapters(async ({ grant, grants, query }) => {
		grants.release(owner, 'project-a', grant.grantId);
		const response = result(await query(FILE_CONTENT_OPERATIONS.readText, { projectId: 'project-a', grantId: grant.grantId, path: 'notes.md', offset: 0, length: 8 }));
		assert.equal(response.ok, false);
	});
});

// @covers file-viewer: Operations that refuse a grant
test('every file, Git and language operation outside the allow-list refuses a grant before it runs', async () => {
	const ran = [];
	const names = [
		...Object.values(FILE_CATALOG_OPERATIONS),
		...Object.values(FILE_CONTENT_OPERATIONS),
		'files.open', 'files.edit', 'files.save', 'files.watch', 'files.folder-size.start',
		'file.get-git-diff', 'file.mutation-revision', 'file.save-sparse',
		'docs.catalog', 'mdx.compile', 'git.status', 'language.hover',
	];
	const registries = refuseTerminalPathGrants({
		queries: new Map(names.map((name) => [name, () => { ran.push(name); return {}; }])),
		commands: new Map(names.map((name) => [name, () => { ran.push(name); return {}; }])),
		policies: new Map(),
	});
	for (const name of names) {
		const request = { envelope: { payload: { projectId: 'p', grantId: 'grant-x', path: 'a' } } };
		for (const handler of [registries.queries.get(name), registries.commands.get(name)]) {
			if (TERMINAL_PATH_GRANT_READ_OPERATIONS.includes(name)) {
				await handler(request);
			} else {
				assert.throws(() => handler(request), (error) => error.code === 'path_escape', name);
			}
		}
		// A request without a grant is untouched.
		await registries.queries.get(name)({ envelope: { payload: { projectId: 'p', path: 'a' } } });
	}
	assert.equal(ran.filter((name) => !TERMINAL_PATH_GRANT_READ_OPERATIONS.includes(name)).length, names.length - TERMINAL_PATH_GRANT_READ_OPERATIONS.filter((name) => names.includes(name)).length);
});

// @covers file-viewer: Reads a grant allows
test('a project with no root folder still reads through a grant', async () => {
	const registries = refuseRootlessProjectOperations(
		{
			queries: new Map([
				['files.content-text', () => 'read'],
				['files.list', () => 'listed'],
			]),
			commands: new Map(),
		},
		() => ({ projects: { p: { rootOrigin: 'none' } } }),
	);
	assert.equal(await registries.queries.get('files.content-text')({ envelope: { payload: { projectId: 'p', grantId: 'grant-x' } } }), 'read');
	assert.throws(() => registries.queries.get('files.content-text')({ envelope: { payload: { projectId: 'p' } } }), (error) => error.code === 'conflict');
	assert.throws(() => registries.queries.get('files.list')({ envelope: { payload: { projectId: 'p', grantId: 'grant-x' } } }), (error) => error.code === 'conflict');
});
