import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { BotIoClient } from '../../client-core/dist/index.js';
import { BOT_IO_OPERATIONS as op } from '../../protocol/dist/index.js';
import { BotFilesService, BotIoProtocol } from '../dist/botService/index.js';
import { botId, fakeDriver } from './fixtures/bot-driver.mjs';
import { fakeFilesHelper } from './fixtures/bot-files-fake-helper.mjs';

async function fixture(t, image, stream) {
	const driver = fakeDriver();
	driver.resources.set('image:terminay-bot:local', {});
	driver.stream =
		stream ??
		(() =>
			spawn(
				process.execPath,
				[
					fileURLToPath(
						new URL('./fixtures/bot-files-helper.mjs', import.meta.url),
					),
				],
				{ stdio: ['pipe', 'pipe', 'pipe'] },
			));
	const files = new BotFilesService('server', {
		engine: async () => driver,
		protectedPaths: () => ['.codex/auth.json'],
	});
	const controller = new AbortController();
	const context = {
		connectionId: 'connection',
		clientId: 'client',
		authScope: 'write',
		signal: new AbortController().signal,
	};
	const io = new BotIoProtocol({
 image,
		authority: (c) => ({
			...c,
			signal: controller.signal,
			assertCurrent: () => {
				if (context.authScope !== 'write') throw Error('authority revoked');
			},
		}),
		files,
		shells: {},
		desktops: { closeConnection: () => {} },
	});
	const operations = io.operations();
	const request = (
		operation,
		payload,
		body = new Uint8Array(),
		ctx = context,
	) => ({ context: ctx, body, envelope: { operation, payload } });
	const transport = {
		query: (operation, payload) =>
			operations.queries[operation](request(operation, payload)),
		queryWithBody: async (operation, payload) =>
			operations.queries[operation](request(operation, payload)),
		command: async (operation, payload) => {
			const r = await operations.commands[operation](
				request(operation, payload),
			);
			return r.result;
		},
		commandWithBody: async (operation, payload, body) => {
			const r = await operations.commands[operation](
				request(operation, payload, body),
			);
			return r.result;
		},
	};
	t.after(async () => {
		controller.abort();
		await io.close();
		await files.close();
	});
	return {
		io,
		context,
		controller,
		operations,
		request,
		transport,
		client: new BotIoClient(transport),
	};
}
test('4.9 Files facade traverses canonical operations with binary credit chunks, uploads and cancellation', async (t) => {
	const f = await fixture(t),
		view = await f.client.files(botId);
	assert.equal((await view.list('.')).entries[0].name, 'hello');
	let bytes = 0;
	for await (const b of view.read('large')) bytes += b.length;
	assert.equal(bytes, 5 * 1024 * 1024);
	async function* chunks() {
		yield Buffer.from('new-content');
	}
	await view.write('new-file', 11, chunks());
	let text = '';
	for await (const b of view.read('new-file'))
		text += Buffer.from(b).toString();
	assert.equal(text, 'new-content');
	let changed;
	const next = new Promise((r) => (changed = r));
	const stop = await view.watch(['.'], changed);
	await next;
	stop();
	await view.close();
});
test('every I/O request revalidates authority, connection, bot and generation; revocation tears down files', async (t) => {
	const f = await fixture(t),
		view = await f.client.files(botId),
		p = { ...view.handle, path: '.' };
	for (const context of [
		{ ...f.context, authScope: 'read' },
		{ ...f.context, claims: { projectId: 'project' } },
		{ ...f.context, clientId: 'system:mcp' },
	])
		await assert.rejects(
			f.operations.queries[op.filesList](
				f.request(op.filesList, p, new Uint8Array(), context),
			),
			/authority/,
		);
	for (const patch of [{ connectionId: 'another' }, { clientId: 'another' }])
		await assert.rejects(
			f.operations.queries[op.filesList](
				f.request(op.filesList, p, new Uint8Array(), {
					...f.context,
					...patch,
				}),
			),
			/binding/,
		);
	await assert.rejects(
		f.transport.query(op.filesList, { ...p, generation: p.generation + 1 }),
		/binding/,
	);
	await assert.rejects(
		f.transport.query(op.filesList, { ...p, botId: 'def123abc456' }),
		/binding/,
	);
	f.controller.abort();
	await assert.rejects(view.list('.'));
});

test('container image queries use the canonical client and revalidate authority after reads',async t=>{
 let started,finish;
 const pending=new Promise(resolve=>{finish=resolve;});
 const began=new Promise(resolve=>{started=resolve;});
 const f=await fixture(t,async(id,path,signal)=>{assert.equal(id,botId);assert.equal(path,'/tmp/screen.png');assert.equal(signal,f.context.signal);started();await pending;return {mime:'image/png',bytes:new Uint8Array([137,80,78,71])};});
 const read=f.client.image(botId,'/tmp/screen.png');await began;f.context.authScope='read';finish();await assert.rejects(read,/authority/);
 f.context.authScope='write';const result=await f.client.image(botId,'/tmp/screen.png');assert.equal(result.mime,'image/png');assert.equal(result.bytes.length,4);
 f.context.authScope='read';await assert.rejects(f.client.image(botId,'/tmp/screen.png'));
});

async function fakeHelperFixture(t) {
	const helpers = [];
	const f = await fixture(t, undefined, () => {
		const helper = fakeFilesHelper();
		helpers.push(helper);
		return helper.child;
	});
	const view = await f.client.files(botId);
	return { ...f, view, helper: helpers[0] };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

// @covers bot-environment: A Files watch survives bursts of changes
test('a Files watch stream keeps delivering changes through a burst', async (t) => {
	const { view, helper } = await fakeHelperFixture(t);
	let changes = 0;
	const stop = await view.watch(['.'], () => changes++);
	await settle();
	const [watch] = helper.watches();
	helper.send(
		...Array.from({ length: 50 }, () => ({
			id: watch,
			event: { kind: 'changed' },
		})),
	);
	await settle();
	assert.ok(changes >= 1 && changes <= 2, `burst gave ${changes} changes`);
	helper.send({ id: watch, event: { kind: 'changed' } });
	await settle();
	assert.ok(changes >= 2, 'a later change is delivered');
	assert.equal(helper.watches().length, 1, 'the watch never ended');
	stop();
	await view.close();
});

// @covers bot-environment: An ended Files watch is watched again
test('a Files view watches a folder again, then reads it again, when the helper ends its watch', async (t) => {
	const { view, helper } = await fakeHelperFixture(t);
	let changes = 0;
	const stop = await view.watch(['.'], () => changes++);
	await settle();
	// The helper ends the watch while the client's read is pending.
	helper.send({ id: helper.watches()[0], error: 'watch-ended' });
	await settle();
	assert.equal(helper.watches().length, 2, 'the folder is watched again');
	assert.equal(changes, 1, 'the folder is read again after watching again');
	const [, second] = helper.watches();
	helper.send({ id: second, event: { kind: 'changed' } });
	await settle();
	assert.equal(changes, 2, 'a later change appears');
	stop();
	await settle();
	helper.send({ id: second, error: 'watch-ended' });
	await settle();
	assert.equal(
		helper.watches().length,
		2,
		'a stopped watch is not watched again',
	);
	await view.close();
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('a Files view stops watching again when the folder is gone', async (t) => {
	const { view, helper } = await fakeHelperFixture(t);
	let changes = 0;
	const stop = await view.watch(['.'], () => changes++);
	t.after(stop);
	await settle();
	helper.refuseWatch = true;
	helper.send({ id: helper.watches()[0], error: 'watch-ended' });
	await settle();
	assert.equal(helper.watches().length, 2, 'one attempt to watch again');
	assert.equal(changes, 0, 'nothing is read again');
	await view.close();
});

// @covers bot-environment: A Files watch stops being watched again when it cannot stay up
test('a Files watch whose stream fails is not watched again', async (t) => {
	const { view, helper, controller } = await fakeHelperFixture(t);
	let changes = 0;
	await view.watch(['.'], () => changes++);
	await settle();
	// Revoked authority tears the view down: the stream errors, not ends.
	controller.abort();
	await settle();
	assert.equal(helper.watches().length, 1);
	assert.equal(changes, 0);
});
