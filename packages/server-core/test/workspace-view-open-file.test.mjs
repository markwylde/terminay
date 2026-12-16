import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	OPEN_FILE_NEEDS_WRITE,
	OPEN_FILE_NOT_FOUND,
	OpenFileRefusal,
	resolveOpenFile,
	TerminalPathGrantRegistry,
	WORKSPACE_VIEW_OPERATIONS,
	WorkspaceViewRelay,
} from '../dist/index.js';

/**
 * How `open_file` decides what a path names and how its window opens it
 * (ADR-0212): any readable regular file, a project file inside the root and a
 * single-file grant (ADR-0160) for any other, and one `not_found` for every
 * file that cannot load.
 */

const OWNER = { clientId: 'client-a', connectionId: 'conn-a' };

async function fixture() {
	const base = await realpath(await mkdtemp(join(tmpdir(), 'terminay-open-file-')));
	const root = join(base, 'project');
	const outside = join(base, 'elsewhere');
	await mkdir(join(root, 'docs'), { recursive: true });
	await mkdir(outside, { recursive: true });
	await writeFile(join(root, 'docs', 'notes.md'), '# notes\n');
	await writeFile(join(outside, 'image.png'), 'png');
	const grants = new TerminalPathGrantRegistry({ serverId: 'server-a' });
	const open = (path, extra = {}) =>
		resolveOpenFile({
			projectId: 'project-a',
			path,
			projectRoot: root,
			owner: OWNER,
			ownerCanWrite: true,
			sessionId: 'caller',
			grants,
			home: outside,
			...extra,
		});
	return { base, root, outside, grants, open, cleanup: () => rm(base, { recursive: true, force: true }) };
}

async function refusal(promise) {
	try {
		await promise;
	} catch (error) {
		assert.ok(error instanceof OpenFileRefusal, String(error));
		return { code: error.code, message: error.message };
	}
	assert.fail('expected the open to be refused');
}

// @covers mcp-workspace-view: Opening a file
test('a file inside the root opens as a project file, by absolute or relative path', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	const absolute = join(fx.root, 'docs', 'notes.md');
	assert.deepEqual(await fx.open(absolute), { path: absolute });
	// A relative path is sent as the file under the root, never as a path the
	// window might join to another folder's root.
	assert.deepEqual(await fx.open('docs/notes.md'), { path: absolute });
	assert.equal(fx.grants.size, 0);
});

// @covers mcp-workspace-view: Opening a file
test('a file inside a root recorded through a symlink is sent under the root as recorded', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	const alias = join(fx.base, 'alias');
	await symlink(fx.root, alias);
	// The agent names the canonical path; the window knows the root as `alias`.
	assert.deepEqual(await fx.open(join(fx.root, 'docs', 'notes.md'), { projectRoot: alias }), {
		path: join(alias, 'docs', 'notes.md'),
	});
	assert.equal(fx.grants.size, 0);
});

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('a file outside the root, or in a project with no root, opens through a grant for its canonical path', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	const image = join(fx.outside, 'image.png');
	const opened = await fx.open(image);
	assert.equal(opened.path, image);
	assert.equal(typeof opened.grantId, 'string');
	const authorized = await fx.grants.authorize({ projectId: 'project-a', grantId: opened.grantId, owner: OWNER, path: 'image.png' });
	assert.equal(authorized.grant.canonicalPath, image);

	// The same file again is the grant already held, not a new one.
	const again = await fx.open(image);
	assert.equal(again.grantId, opened.grantId);
	assert.equal(fx.grants.size, 1);

	const rootless = await fx.open(image, { projectRoot: null });
	assert.equal(rootless.grantId, opened.grantId);
	// `~` is the server account's home.
	assert.equal((await fx.open('~/image.png')).path, image);
});

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('a symlink inside the root to a file outside opens through a grant, never as a project file', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	await symlink(join(fx.outside, 'image.png'), join(fx.root, 'link.png'));
	const opened = await fx.open('link.png');
	assert.equal(opened.path, join(fx.outside, 'image.png'));
	assert.equal(typeof opened.grantId, 'string');
});

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('a read-only window is refused a grant, but still opens a project file', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	assert.deepEqual(await refusal(fx.open(join(fx.outside, 'image.png'), { ownerCanWrite: false })), {
		code: 'out_of_scope',
		message: OPEN_FILE_NEEDS_WRITE,
	});
	assert.equal(fx.grants.size, 0);
	assert.deepEqual(await fx.open('docs/notes.md', { ownerCanWrite: false }), { path: join(fx.root, 'docs', 'notes.md') });
});

// @covers mcp-workspace-view: A file that cannot load is not opened
test('every file that cannot load is the same not_found, and issues nothing', async (t) => {
	const fx = await fixture();
	t.after(fx.cleanup);
	const unreadable = join(fx.outside, 'secret.png');
	await writeFile(unreadable, 'x');
	await chmod(unreadable, 0o000);
	t.after(() => chmod(unreadable, 0o600).catch(() => {}));
	const cases = [
		['missing in the root', 'missing.md', {}],
		['missing outside', join(fx.outside, 'missing.png'), {}],
		['a folder', fx.outside, {}],
		['relative with no root', 'docs/notes.md', { projectRoot: null }],
		['another account home', '~nobody/file', {}],
		['empty', '   ', {}],
		['no grant registry', join(fx.outside, 'image.png'), { grants: undefined }],
	];
	// Root reads anything; the unreadable case holds only for other users.
	if (process.getuid?.() !== 0) cases.push(['unreadable', unreadable, {}]);
	for (const [name, path, extra] of cases)
		assert.deepEqual(await refusal(fx.open(path, extra)), { code: 'not_found', message: OPEN_FILE_NOT_FOUND }, name);
	assert.equal(fx.grants.size, 0);
});

test('the view relay knows which attached windows hold write scope', () => {
	const relay = new WorkspaceViewRelay();
	const attach = relay.operations().commands[WORKSPACE_VIEW_OPERATIONS.attach];
	for (const [connectionId, authScope] of [['w', 'write'], ['a', 'admin'], ['r', 'read']])
		attach({ envelope: { payload: {} }, body: new Uint8Array(), context: { connectionId, clientId: `c-${connectionId}`, authScope } });
	assert.equal(relay.canWrite('w'), true);
	assert.equal(relay.canWrite('a'), true);
	assert.equal(relay.canWrite('r'), false);
	assert.equal(relay.canWrite('unknown'), false);
});
