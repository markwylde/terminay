import assert from 'node:assert/strict';
import test from 'node:test';
import { BOT_OPERATIONS as op } from '@terminay/protocol';
import { BotsClient, botMemoryListing } from '../dist/index.js';

const profile = {
	id: 'abc123def456',
	name: 'Bird',
	agentId: 'fake.agent',
	approvalMode: 'autonomous',
};
function transport(value) {
	const calls = [];
	return {
		calls,
		queryWithBody: async (operation, payload) => {
			calls.push({ operation, payload });
			const body = new TextEncoder().encode(JSON.stringify(value));
			return {
				result: {
					encoding: 'json',
					offset: 0,
					version: 'stable',
					totalBytes: body.byteLength,
				},
				body,
			};
		},
		command: async () => null,
		commandWithBody: async () => ({ botId: profile.id }),
		subscribe: () => () => {},
	};
}
test('bots facade validates fetched records and sends profiles and memory edits through binary bodies', async () => {
	const wire = transport(profile);
	const calls = [];
	wire.commandWithBody = async (...args) => {
		calls.push(args);
		return { botId: profile.id };
	};
	const client = new BotsClient(wire);
	assert.deepEqual(
		await client.save({ name: 'Bird', agentId: 'fake.agent' }),
		profile,
	);
	assert.equal(calls[0][0], op.save);
	assert.equal(JSON.parse(new TextDecoder().decode(calls[0][2])).name, 'Bird');
	await client.writeMemory(profile.id, 'note.md', 'x'.repeat(100000));
	assert.equal(calls[1][0], op.writeMemory);
	assert.equal(calls[1][2].byteLength, 100000);
	assert.deepEqual(calls[1][1], { botId: profile.id, path: 'note.md' });
	// A create says so in the command data; its command options pass through.
	const signal = new AbortController().signal;
	await client.writeMemory(profile.id, 'new.md', '# New', { create: true, signal });
	assert.deepEqual(calls[2][1], { botId: profile.id, path: 'new.md', create: true });
	assert.deepEqual(calls[2][3], { signal });
});
test('bots facade rejects malformed page metadata and content-bearing invalidations', async () => {
	const wire = transport(profile);
	wire.queryWithBody = async () => ({
		result: { encoding: 'json', offset: 5, totalBytes: 5, version: 'v' },
		body: new Uint8Array([1]),
	});
	const client = new BotsClient(wire);
	await assert.rejects(client.get(profile.id), /invalid bot response page/);
	let callback;
	wire.subscribe = (_event, listener) => {
		callback = listener;
		return () => {};
	};
	client.watch(() => {});
	assert.throws(
		() => callback({ botId: profile.id, revision: 1, transcript: 'secret' }),
		/invalidation/,
	);
});

test('trigger facade rejects malformed definitions, outcomes and upcoming cursors', async () => {
	for (const [value, read] of [
		[
			{ revision: 1, triggers: [{ id: 'invalid' }] },
			(c) => c.triggers(profile.id),
		],
		[
			[
				{
					id: 'f',
					triggerId: 't',
					firedAt: 1,
					outcome: 'unknown',
					reason: null,
				},
			],
			(c) => c.triggerFirings(profile.id),
		],
		[
			{ firings: [], next: { at: 'tomorrow', triggerId: 't' } },
			(c) => c.upcomingTriggers(profile.id, 0, 100),
		],
		[
			[1, 2, 'tomorrow'],
			(c) =>
				c.previewTrigger(profile.id, { kind: 'every', intervalMs: 300000 }),
		],
	])
		await assert.rejects(read(new BotsClient(transport(value))), /invalid/);
});
test('message client sends bounded page options without undefined values and fetches binary attachments separately',async()=>{
 const {BotMessagesClient}=await import('../dist/index.js');const calls=[];const wire={query:async(op,payload)=>{calls.push({op,payload});return {items:[],nextCursor:null,eventsCursor:'events',total:0,truncated:false};},command:async()=>null,queryWithBody:async()=>({result:{mime:'image/png'},body:new Uint8Array([1,2,3])}),subscribe:()=>()=>{}};
 const client=new BotMessagesClient(wire);await client.list(profile.id,{cursor:undefined,limit:10});assert.deepEqual(calls[0].payload,{botId:profile.id,limit:10});const attachment=await client.attachment(profile.id,'a'.repeat(24));assert.equal(attachment.bytes.length,3);assert.equal(attachment.mime,'image/png'); await client.list(profile.id,{threadId:'e'.repeat(24),limit:5});assert.deepEqual(calls.at(-1).payload,{botId:profile.id,threadId:'e'.repeat(24),limit:5});
});

test('Investigate failures off is saved explicitly and still reads off after a reload', async () => {
	let stored = { ...profile, investigateFailures: true };
	const wire = transport(stored);
	wire.commandWithBody = async (_operation, _payload, body) => {
		stored = { ...stored, ...JSON.parse(new TextDecoder().decode(body)) };
		return { botId: profile.id };
	};
	wire.queryWithBody = async () => {
		const body = new TextEncoder().encode(JSON.stringify(stored));
		return {
			result: { encoding: 'json', offset: 0, version: 'stable', totalBytes: body.byteLength },
			body,
		};
	};
	const client = new BotsClient(wire);
	const saved = await client.save({ id: profile.id, name: 'Bird', agentId: 'fake.agent', investigateFailures: false });
	assert.equal(saved.investigateFailures, false);
	assert.equal((await new BotsClient(wire).get(profile.id)).investigateFailures, false);
	stored = { ...stored, investigateFailures: 'no' };
	await assert.rejects(client.get(profile.id), /invalid bot profile/);
});

test('Terminay MCP access is optional, saved, and must be a boolean', async () => {
	let stored = { ...profile };
	const wire = transport(stored);
	wire.commandWithBody = async (_operation, _payload, body) => {
		stored = { ...stored, ...JSON.parse(new TextDecoder().decode(body)) };
		return { botId: profile.id };
	};
	wire.queryWithBody = async () => {
		const body = new TextEncoder().encode(JSON.stringify(stored));
		return {
			result: { encoding: 'json', offset: 0, version: 'stable', totalBytes: body.byteLength },
			body,
		};
	};
	const client = new BotsClient(wire);
	assert.equal((await client.get(profile.id)).terminayMcpAccess, undefined);
	const saved = await client.save({ id: profile.id, name: 'Bird', agentId: 'fake.agent', terminayMcpAccess: true });
	assert.equal(saved.terminayMcpAccess, true);
	stored = { ...stored, terminayMcpAccess: 'yes' };
	await assert.rejects(client.get(profile.id), /invalid bot profile/);
	stored = { ...profile, otherBots: 'post' };
	assert.equal((await client.get(profile.id)).otherBots, 'post');
	stored = { ...profile, otherBots: 'yes' };
	await assert.rejects(client.get(profile.id), /invalid bot profile/);
});

test('message uploads stage images and posts carry their tokens',async()=>{
 const {BotMessagesClient}=await import('../dist/index.js');const calls=[];const token='c'.repeat(24);
 const wire={query:async()=>null,command:async(op,payload)=>{calls.push({op,payload});return {message:{id:'m'}};},commandWithBody:async(op,payload,body)=>{calls.push({op,payload,body});return {token,attachment:{name:'shot.png',mime:'image/png',size:body.length}};},queryWithBody:async()=>null,subscribe:()=>()=>{}};
 const client=new BotMessagesClient(wire);const upload=await client.upload(profile.id,'shot.png',new Uint8Array([1,2]));
 assert.equal(upload.token,token);assert.equal(calls[0].op,'bots.messages.upload');assert.deepEqual(calls[0].payload,{botId:profile.id,name:'shot.png'});
 await client.post(profile.id,'','key-1',[token]);assert.deepEqual(calls[1].payload,{botId:profile.id,text:'',key:'key-1',uploads:[token]});
 await client.post(profile.id,'hi','key-2');assert.deepEqual(calls[2].payload,{botId:profile.id,text:'hi',key:'key-2'}); await client.post(profile.id,'re','key-3',[],'e'.repeat(24));assert.deepEqual(calls[3].payload,{botId:profile.id,text:'re',key:'key-3',threadId:'e'.repeat(24)});
 const bad=new BotMessagesClient({...wire,commandWithBody:async()=>({token:'x',attachment:{name:'a',mime:'text/plain',size:1}})});
 await assert.rejects(bad.upload(profile.id,'a',new Uint8Array([1])),/Invalid upload/);
});
test('opaque file uploads and attachment reads are accepted within their bound',async()=>{
 const {BotMessagesClient}=await import('../dist/index.js');const token='d'.repeat(24);let mime='application/octet-stream',size=3*1024*1024;
 const wire={query:async()=>null,command:async()=>null,commandWithBody:async(op,payload,body)=>({token,attachment:{name:payload.name,mime,size:body.length}}),queryWithBody:async()=>({result:{mime},body:new Uint8Array(size)}),subscribe:()=>()=>{}};
 const client=new BotMessagesClient(wire);
 assert.equal((await client.upload(profile.id,'logs.zip',new Uint8Array([0x50,0x4b]))).attachment.mime,'application/octet-stream');
 assert.equal((await client.attachment(profile.id,'a'.repeat(24))).bytes.length,size);
 size=5*1024*1024+1;await assert.rejects(client.attachment(profile.id,'a'.repeat(24)),/Invalid attachment/);
 mime='image/png';size=7*1024*1024;assert.equal((await client.attachment(profile.id,'a'.repeat(24))).bytes.length,size);size++;await assert.rejects(client.attachment(profile.id,'a'.repeat(24)),/Invalid attachment/);
 mime='text/html';size=10;await assert.rejects(client.attachment(profile.id,'a'.repeat(24)),/Invalid attachment/);
});
test('audio uploads and attachment reads are accepted within the file bound',async()=>{
 const {BotMessagesClient}=await import('../dist/index.js');const token='d'.repeat(24);let mime='audio/wav',size=4*1024*1024;
 const wire={query:async()=>null,command:async()=>null,commandWithBody:async(_op,payload,body)=>({token,attachment:{name:payload.name,mime,size:body.length}}),queryWithBody:async()=>({result:{mime},body:new Uint8Array(size)}),subscribe:()=>()=>{}};
 const client=new BotMessagesClient(wire);
 for(const type of ['audio/mpeg','audio/wav','audio/ogg','audio/flac','audio/mp4']){mime=type;
  assert.equal((await client.upload(profile.id,'song',new Uint8Array([1]))).attachment.mime,type);
  assert.equal((await client.attachment(profile.id,'a'.repeat(24))).mime,type);}
 size=5*1024*1024+1;await assert.rejects(client.attachment(profile.id,'a'.repeat(24)),/Invalid attachment/);
 mime='audio/x-unknown';size=10;await assert.rejects(client.attachment(profile.id,'a'.repeat(24)),/Invalid attachment/);
});

test('upload responses enforce positive integer sizes and per-kind limits', async () => {
	const { BotMessagesClient } = await import('../dist/index.js');
	let mime = 'application/octet-stream',
		size = 5 * 1024 * 1024;
	const client = new BotMessagesClient({
		commandWithBody: async () => ({
			token: 'd'.repeat(24),
			attachment: { name: 'file', mime, size },
		}),
	});
	const upload = () => client.upload(profile.id, 'file', new Uint8Array([1]));
	await upload();
	for (const invalid of [0, -1, 1.5, NaN, Infinity, 5 * 1024 * 1024 + 1]) {
		size = invalid;
		await assert.rejects(upload(), /Invalid upload response/);
	}
	mime = 'image/png';
	size = 7 * 1024 * 1024;
	await upload();
	size++;
	await assert.rejects(upload(), /Invalid upload response/);
	mime = 'text/html';
	size = 1;
	await assert.rejects(upload(), /Invalid upload response/);
});

test('Remember rules is optional, saved, and must be a boolean', async () => {
	let stored = { ...profile };
	const wire = transport(stored);
	wire.queryWithBody = async () => {
		const body = new TextEncoder().encode(JSON.stringify(stored));
		return {
			result: { encoding: 'json', offset: 0, version: 'stable', totalBytes: body.byteLength },
			body,
		};
	};
	const client = new BotsClient(wire);
	assert.equal((await client.get(profile.id)).rememberRules, undefined);
	stored = { ...profile, rememberRules: false };
	assert.equal((await client.get(profile.id)).rememberRules, false);
	stored = { ...profile, rememberRules: 'off' };
	await assert.rejects(client.get(profile.id), /invalid bot profile/);
});

test('the memory listing keeps the index apart and rejects malformed shapes', async () => {
	const memory = { path: 'notes.md', title: 'Notes', modifiedAt: 1, pinned: false };
	const index = { modifiedAt: 2, lines: 201, bytes: 9000, overLimit: true };
	assert.deepEqual(botMemoryListing({ index, memories: [memory] }), {
		index,
		memories: [memory],
	});
	assert.deepEqual(botMemoryListing({ index: null, memories: [] }), {
		index: null,
		memories: [],
	});
	for (const bad of [
		[memory],
		{ memories: [memory] },
		{ index, memories: null },
		{ index: { ...index, lines: -1 }, memories: [] },
		{ index: { ...index, bytes: 1.5 }, memories: [] },
		{ index: { ...index, overLimit: 'yes' }, memories: [] },
		{ index: { ...index, linesCapped: 'yes' }, memories: [] },
		{ index: { ...index, modifiedAt: null }, memories: [] },
		{ index, memories: [{ ...memory, pinned: 'no' }] },
	])
		assert.throws(() => botMemoryListing(bad), /invalid bot/);
	// An index past the 1 MiB that is counted says it has more lines.
	const capped = { ...index, lines: 74_000, bytes: 1_050_034, linesCapped: true };
	assert.deepEqual(botMemoryListing({ index: capped, memories: [] }).index, capped);
	const client = new BotsClient(transport({ index, memories: [memory] }));
	assert.equal((await client.memories(profile.id)).index.overLimit, true);
});

test('an agent reports whether it can remember rules, with a reason when it cannot', async () => {
	const agent = {
		extensionId: 'x',
		extensionName: 'X',
		id: 'x/agent',
		displayName: 'Agent',
		autonomousOnly: true,
		canLoad: true,
		signInMethods: ['token'],
		deviceSignIn: null,
		status: { state: 'ready' },
		models: { available: true, value: [] },
	};
	for (const remember of [
		undefined,
		{ available: true },
		{ available: false, reason: 'This agent cannot turn every tool off.' },
	])
		assert.deepEqual(
			(await new BotsClient(transport([{ ...agent, remember }])).agents())[0]
				.remember,
			remember,
		);
	for (const remember of [
		{ available: false },
		{ available: false, reason: '' },
		{ available: 'no' },
		{ available: true, reason: 'x' },
		'available',
	])
		await assert.rejects(
			new BotsClient(transport([{ ...agent, remember }])).agents(),
			/invalid bot agent/,
		);
});
test('reorder sends every bot id and order invalidations carry only a revision', async () => {
	const wire = transport(profile);
	const calls = [];
	wire.command = async (...args) => {
		calls.push(args);
		return { revision: 7 };
	};
	let event;
	let callback;
	wire.subscribe = (name, listener) => {
		event = name;
		callback = listener;
		return () => {};
	};
	const client = new BotsClient(wire);
	assert.deepEqual(await client.reorder(['b', 'a']), { revision: 7 });
	assert.equal(calls[0][0], op.reorder);
	assert.deepEqual(calls[0][1], { botIds: ['b', 'a'] });
	const seen = [];
	client.watchOrder((value) => seen.push(value));
	assert.equal(event, 'bots.reordered');
	callback({ revision: 8 });
	assert.deepEqual(seen, [{ revision: 8 }]);
	assert.throws(() => callback({ revision: 9, botIds: ['a'] }), /invalid bot order/);
	assert.throws(() => callback({ revision: 'x' }), /invalid bot order/);
	wire.command = async () => ({});
	await assert.rejects(client.reorder(['a']), /invalid bot reorder result/);
});

test('message search sends one bounded query and rejects results that do not fit their snippet', async () => {
	const { BotMessagesClient } = await import('../dist/index.js');
	const result = {
		botId: profile.id,
		messageId: 'a'.repeat(24),
		author: 'bot',
		createdAt: 1,
		threadId: 'b'.repeat(24),
		snippet: 'roll back staging',
		matchStart: 10,
		matchLength: 7,
	};
	const calls = [];
	let page = { items: [result], nextCursor: 'next', truncated: true };
	const wire = {
		query: async (operation, payload) => {
			calls.push({ operation, payload });
			return page;
		},
		command: async () => null,
		subscribe: () => () => {},
	};
	const client = new BotMessagesClient(wire);
	const found = await client.search('staging', { cursor: undefined, limit: 8 });
	assert.deepEqual(calls[0], {
		operation: 'bots.messages.search',
		payload: { search: 'staging', limit: 8 },
	});
	assert.deepEqual(found, page);
	for (const bad of [
		{ ...result, matchStart: 15 },
		{ ...result, snippet: 'x'.repeat(161), matchStart: 0 },
		{ ...result, messageId: 'nope' },
		{ ...result, author: 'system' },
	]) {
		page = { items: [bad], nextCursor: null, truncated: false };
		await assert.rejects(client.search('staging'), /Invalid message search/);
	}
	page = { items: [], nextCursor: 5, truncated: false };
	await assert.rejects(client.search('staging'), /Invalid message search page/);
});
