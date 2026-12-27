import assert from 'node:assert/strict';
import {
	chmod,
	lstat,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	readlink,
	rm,
	stat,
	symlink,
	writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';

import { atomicWriteConfig } from '../dist/mcp/atomicConfigWrite.js';
import { installMcpAgent, uninstallMcpAgent } from '../dist/mcp/index.js';

const root = await mkdtemp(join(tmpdir(), 'terminay-mcp-symlink-'));

after(async () => {
	await rm(root, { recursive: true, force: true });
});

async function folders(name) {
	const home = join(root, name, 'home');
	const dotfiles = join(root, name, 'dotfiles');
	await mkdir(home, { recursive: true });
	await mkdir(dotfiles, { recursive: true });
	return { home, dotfiles };
}

// @covers mcp-server: Installation through a symbolic link keeps the link
test('writing a symlinked config updates its target and keeps the link', async () => {
	const { home, dotfiles } = await folders('link');
	const target = join(dotfiles, 'claude.json');
	const path = join(home, '.claude.json');
	await writeFile(target, 'old\n');
	await chmod(target, 0o640);
	await symlink(target, path);

	await atomicWriteConfig(path, 'new\n');

	assert.equal(await readlink(path), target);
	assert.equal(await readFile(target, 'utf8'), 'new\n');
	assert.equal((await stat(target)).mode & 0o777, 0o640);
	assert.deepEqual(await readdir(home), ['.claude.json']);
	assert.deepEqual(await readdir(dotfiles), ['claude.json']);
});

const isLink = async (link) => (await lstat(link)).isSymbolicLink();

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a chain of relative links is written at its end', async () => {
	const { home, dotfiles } = await folders('chain');
	const target = join(dotfiles, 'config.toml');
	const path = join(home, 'config.toml');
	await writeFile(target, 'old\n');
	await symlink('config.toml', join(dotfiles, 'middle'));
	await symlink('../dotfiles/middle', path);

	await atomicWriteConfig(path, 'new\n');

	assert.equal(await readFile(target, 'utf8'), 'new\n');
	assert.equal(await readlink(path), '../dotfiles/middle');
	assert.equal(await readlink(join(dotfiles, 'middle')), 'config.toml');
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a dangling link gets its target and folder created', async () => {
	const { home, dotfiles } = await folders('dangling');
	const path = join(home, 'config.json');
	await symlink('../dotfiles/new/config.json', path);

	await atomicWriteConfig(path, 'new\n');

	assert.equal(await isLink(path), true);
	assert.equal(
		await readFile(join(dotfiles, 'new', 'config.json'), 'utf8'),
		'new\n',
	);
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a missing config is created as a regular file', async () => {
	const { home } = await folders('missing');
	const path = join(home, '.codex', 'config.toml');

	await atomicWriteConfig(path, 'new\n');

	assert.equal((await lstat(path)).isFile(), true);
	assert.equal(await readFile(path, 'utf8'), 'new\n');
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a link loop or a link to a folder is left alone', async () => {
	const { home, dotfiles } = await folders('refused');
	const loop = join(home, 'loop');
	const folder = join(home, 'folder');
	await symlink('loop', loop);
	await symlink(dotfiles, folder);

	await assert.rejects(atomicWriteConfig(loop, 'new\n'), { code: 'ELOOP' });
	await assert.rejects(atomicWriteConfig(folder, 'new\n'), /regular file/);

	assert.equal(await readlink(loop), 'loop');
	assert.equal(await readlink(folder), dotfiles);
	assert.deepEqual(await readdir(dotfiles), []);
	assert.deepEqual((await readdir(home)).sort(), ['folder', 'loop']);
});

const server = { command: 'terminay-mcp', args: [], env: {} };

// @covers mcp-server: Installation through a symbolic link keeps the link
test('install and uninstall write through a linked provider config', async () => {
	const { home, dotfiles } = await folders('provider');
	const options = { homeDirectory: home };
	const target = join(dotfiles, 'claude.json');
	const path = join(home, '.claude.json');
	await writeFile(target, '{}\n');
	await symlink(target, path);

	assert.equal((await installMcpAgent('claudeCode', server, options)).ok, true);
	assert.match(await readFile(target, 'utf8'), /terminay-mcp/);
	assert.equal(await isLink(path), true);

	assert.equal(
		(await uninstallMcpAgent('claudeCode', server, options)).ok,
		true,
	);
	assert.doesNotMatch(await readFile(target, 'utf8'), /terminay-mcp/);
	assert.equal(await isLink(path), true);
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a dangling opencode.jsonc link is the config that gets written', async () => {
	const { home, dotfiles } = await folders('opencode');
	const directory = join(home, '.config', 'opencode');
	const target = join(dotfiles, 'opencode.jsonc');
	await mkdir(directory, { recursive: true });
	await symlink(target, join(directory, 'opencode.jsonc'));

	const result = await installMcpAgent('openCode', server, {
		homeDirectory: home,
	});

	assert.equal(result.ok, true, result.error);
	assert.match(await readFile(target, 'utf8'), /terminay-mcp/);
	assert.deepEqual(await readdir(directory), ['opencode.jsonc']);
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a dangling link that climbs out of a linked folder lands where it says', async () => {
	const { home, dotfiles } = await folders('climb');
	const path = join(home, 'config.json');
	await mkdir(join(dotfiles, 'nested'));
	await symlink(join(dotfiles, 'nested'), join(home, 'sub'));
	await symlink('sub/../new/config.json', path);

	await atomicWriteConfig(path, 'new\n');

	assert.equal(
		await readFile(join(dotfiles, 'new', 'config.json'), 'utf8'),
		'new\n',
	);
	assert.equal(await readlink(path), 'sub/../new/config.json');
	assert.deepEqual((await readdir(home)).sort(), ['config.json', 'sub']);
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a dangling chain of links is followed to its end', async () => {
	const { home, dotfiles } = await folders('dangling-chain');
	const path = join(home, 'config.json');
	await symlink('new/config.json', join(dotfiles, 'middle'));
	await symlink('../dotfiles/middle', path);

	await atomicWriteConfig(path, 'new\n');

	assert.equal(
		await readFile(join(dotfiles, 'new', 'config.json'), 'utf8'),
		'new\n',
	);
	assert.equal(await readlink(join(dotfiles, 'middle')), 'new/config.json');
});

// @covers mcp-server: Installation through a symbolic link keeps the link
test('a folder the link steps back out of is not created to reach another file', async () => {
	const { home, dotfiles } = await folders('step-back');
	const existing = join(dotfiles, 'claude.json');
	const path = join(home, '.claude.json');
	await writeFile(existing, '{"keep":true}\n');
	await symlink('../dotfiles/gone/../claude.json', path);

	const result = await installMcpAgent('claudeCode', server, {
		homeDirectory: home,
	});

	assert.equal(result.ok, false);
	assert.equal(await readFile(existing, 'utf8'), '{"keep":true}\n');
	assert.deepEqual(await readdir(dotfiles), ['claude.json']);
});
