import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,realpathSync,writeFileSync,symlinkSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {botImagePath,botImageMime,readBotImage,BOT_IMAGE_BYTES} from '../dist/botService/images.js';
const id='abc123def456';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD0kAAAAASUVORK5CYII=','base64');
// @covers bot-container-engine: Container image previews in chat
test('container image reads enforce ownership, bounds, signatures and no-follow traversal',async t=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'bot-images-')));t.after(()=>rmSync(root,{recursive:true,force:true}));
 writeFileSync(join(root,'screen.png'),png);writeFileSync(join(root,'text.png'),'secret');writeFileSync(join(root,'huge.png'),Buffer.alloc(BOT_IMAGE_BYTES+1));
 symlinkSync(join(root,'screen.png'),join(root,'link.png'));mkdirSync(join(root,'folder'));symlinkSync(root,join(root,'alias'));
 let owned=true,running=true,calls=0;
 const driver={inspect:async()=>({State:{Running:running},Config:{Labels:{'terminay.server':owned?'server':'other','terminay.bot':id,'terminay.managed':'1'}}}),exec:async(name,args,options)=>{
 calls++;assert.equal(name,`terminay-bot-${id}`);assert.equal(options.user,'bot');assert.equal(options.deadlineMs,10000);
 const source=args[2].replace("root='/tmp' if path.startswith('/tmp/') else '/home/bot'",`root=${JSON.stringify(root)}`);
 return execFileSync('python3',['-c',source,join(root,args[3].slice('/tmp/'.length))],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
 }};
 assert.equal(botImageMime((await readBotImage(driver,'server',id,'/tmp/screen.png')).bytes),'image/png');
 for(const path of ['/etc/passwd','/tmp/../secret','/tmp//screen.png','/tmp/a\0.png'])assert.throws(()=>botImagePath(path));
 for(const path of ['text.png','huge.png','link.png','alias/screen.png','folder'])await assert.rejects(readBotImage(driver,'server',id,`/tmp/${path}`));
 const before=calls;owned=false;await assert.rejects(readBotImage(driver,'server',id,'/tmp/screen.png'));owned=true;running=false;await assert.rejects(readBotImage(driver,'server',id,'/tmp/screen.png'));assert.equal(calls,before);
 assert.throws(()=>botImageMime(Buffer.from('<svg><script/></svg>')));
});

test('execution attachment paths use only a bounded extension from opaque names', async () => {
	const { executionAttachmentPath } = await import(
		'../dist/botService/images.js'
	);
	const execution = 'a'.repeat(24);
	for (const [name, ext] of [
		['logs.zip', 'zip'],
		['Report.PDF', 'pdf'],
		['notes.../../x y', 'bin'],
		['archive.tar.gz', 'gz'],
		['noext', 'bin'],
		['file.abcdefghijkl', 'bin'],
		['file.zip\n', 'bin'],
	])
		assert.equal(
			executionAttachmentPath(execution, 0, 'application/octet-stream', name),
			`/tmp/terminay-attachments/${execution}/1.${ext}`,
		);
	assert.equal(
		executionAttachmentPath(execution, 1, 'image/png', 'fake.zip'),
		`/tmp/terminay-attachments/${execution}/2.png`,
	);
});

test('execution file writes preserve large opaque bytes and refuse symlink traversal', async (t) => {
	const { writeExecutionAttachments } = await import(
		'../dist/botService/images.js'
	);
	const { readFileSync, readdirSync } = await import('node:fs');
	const root = realpathSync(mkdtempSync(join(tmpdir(), 'bot-file-write-')));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const execution = 'a'.repeat(24);
	let owned = true;
	const driver = {
		inspect: async () => ({
			State: { Running: true },
			Config: {
				Labels: {
					'terminay.server': owned ? 'server' : 'other',
					'terminay.bot': id,
					'terminay.managed': '1',
				},
			},
		}),
		exec: async (name, args, options) => {
			assert.equal(name, `terminay-bot-${id}`);
			assert.equal(options.user, 'bot');
			const source = args[2].replace(
				"os.open('/tmp',",
				`os.open(${JSON.stringify(root)},`,
			);
			return execFileSync('python3', ['-c', source, ...args.slice(3)], {
				input: options.input,
				timeout: 10000,
				stdio: ['pipe', 'pipe', 'pipe'],
			}).toString();
		},
	};
	const bytes = Buffer.alloc(3 * 1024 * 1024, 7);
	bytes.write('PK\x03\x04');
	const files = [
		{ name: '../../logs.zip', mime: 'application/octet-stream', bytes },
	];
	await writeExecutionAttachments(driver, 'server', id, execution, files);
	const directory = join(root, 'terminay-attachments', execution);
	assert.deepEqual(readFileSync(join(directory, '1.zip')), bytes);
	assert.deepEqual(readdirSync(directory), ['1.zip']);
	owned = false;
	await assert.rejects(
		writeExecutionAttachments(driver, 'server', id, execution, files),
	);
	owned = true;
	rmSync(directory, { recursive: true });
	const outside = join(root, 'outside');
	mkdirSync(outside);
	symlinkSync(outside, directory);
	await assert.rejects(
		writeExecutionAttachments(driver, 'server', id, execution, files),
	);
	assert.deepEqual(readdirSync(outside), []);
});
