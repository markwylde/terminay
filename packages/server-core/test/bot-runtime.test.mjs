import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {BOT_RUNTIME_TOOLS,BRIEFING_BYTES,BotExecutionRuntime} from '../dist/botService/runtime.js';
import {BotMessageStore} from '../dist/botService/messages.js';
import {BotSessionStore} from '../dist/botService/sessions.js';
const bot='abc123def456',other='abc123def457';
function setup(t){const root=mkdtempSync(join(tmpdir(),'bot-runtime-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const messages=new BotMessageStore(join(root,'messages')),sessions=new BotSessionStore(join(root,'sessions'));t.after(()=>sessions.close());let runtime;
 const triggers=[];const service={messages,sessions,now:()=>Date.now(),triggers:{list:()=>({revision:1,triggers})},queue:{promote:()=>true,active:()=>[]},redactMessage:async(_bot,text)=>runtime.sanitizeSecrets(_bot,text).replaceAll('secret','[redacted]'),postBotMessage:async(id,text,key,_captured,threadId)=>{runtime.assert(id);const record=sessions.get(id);return messages.post(record.botId,'bot',text,id,key,[],[],threadId);},stop:async(_bot,id)=>{sessions.patch(id,{state:'stopped',open:false,endedAt:Date.now()});}};
 runtime=new BotExecutionRuntime(service,async()=>{throw Error('no engine access');},'server');
 const create=(botId=bot,text='Open BBC')=>{const message=messages.post(botId,'user',text,null,Math.random().toString());const record=sessions.create(botId,{kind:'chat',messageId:message.id},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});runtime.register(record.id);sessions.patch(record.id,{state:'running'});return sessions.get(record.id);};return {runtime,messages,sessions,service,create,triggers};}
// @covers bot-message-log: Independent communication and executions
test('fresh execution context is bounded and provider output is not communication',async t=>{const r=setup(t);for(let i=0;i<50;i++)r.messages.post(bot,'user','Context '+i+'x'.repeat(2000),null,'history-'+i);const current=r.create();assert.ok(Buffer.byteLength(r.runtime.briefing(current.id).split('\n').at(-1))<=BRIEFING_BYTES);r.sessions.append(current.id,{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Private output'}});assert.ok(!r.messages.list(bot).items.some(i=>i.excerpt.includes('Private output')));const page=await r.runtime.call(current.id,'chat_list',{});assert.equal(page.items.length,10);assert.ok(Buffer.byteLength(JSON.stringify(page))<=8192);await assert.rejects(r.runtime.call(current.id,'chat_list',{limit:100}));});
// @covers bot-message-log: Shared resources and admission
test('live executions pass the shell/desktop gate side by side; revoked, ended and stale ones do not',async t=>{const r=setup(t),a=r.create(),b=r.create(bot,'Unrelated task');r.runtime.assert(a.id);r.runtime.assert(b.id);assert.equal(BOT_RUNTIME_TOOLS.some(x=>/^work_/.test(x.name)),false);await assert.rejects(r.runtime.call(a.id,'work_acquire',{}),/Unknown bot runtime tool/);const ended=r.create(bot,'Done');r.sessions.patch(ended.id,{state:'completed',open:false,endedAt:Date.now()});assert.throws(()=>r.runtime.assert(ended.id),/no longer active/);const stale=r.create(bot,'Old epoch');r.sessions.patch(stale.id,{runtime:{...r.sessions.get(stale.id).runtime,epoch:'stale'}});assert.throws(()=>r.runtime.assert(stale.id),/no longer active/);r.runtime.assert(a.id);r.runtime.assert(b.id);});
// @covers bot-message-log: Corrections and replacement
test('replacement revokes late posts and shell access before cleanup',async t=>{const r=setup(t),a=r.create(),b=r.create(bot,'Sports instead');let finish,started;const began=new Promise(resolve=>started=resolve);r.service.stop=async(_bot,id)=>{started();await new Promise(resolve=>finish=resolve);r.sessions.patch(id,{state:'stopped',open:false});};const replace=r.runtime.call(b.id,'sessions_replace',{sessionId:a.id,revision:a.runtime.revision,key:'correction'});await began;await assert.rejects(r.runtime.call(a.id,'chat_post',{text:'Late BBC confirmation',key:'late'}),/active/);assert.throws(()=>r.runtime.assert(a.id),/no longer active/,'the replaced execution loses its shell gate while cleanup is pending');r.runtime.assert(b.id);finish();const receipt=await replace;assert.equal(receipt.status,'replaced');assert.equal('ownsWork' in receipt,false);assert.equal((await r.runtime.call(b.id,'sessions_replace',{sessionId:a.id,revision:a.runtime.revision,key:'correction'})).status,'replaced');assert.equal(r.messages.list(bot).items.filter(m=>m.author==='bot').length,0);});
// @covers bot-message-log: Corrections and replacement
test('inbox delivery is accepted then consumed, idempotent and scoped',async t=>{const r=setup(t),a=r.create(),b=r.create(),outside=r.create(other);const delivered=await r.runtime.call(b.id,'sessions_post',{sessionId:a.id,text:'Use Sports',key:'one'});assert.equal(delivered.status,'accepted');await assert.rejects(r.runtime.call(a.id,'chat_post',{text:'Done',key:'before-ack'}),/inbox/);const inbox=await r.runtime.call(a.id,'sessions_inbox',{});assert.equal(inbox.items.length,1);await r.runtime.call(a.id,'sessions_ack',{messageId:delivered.messageId});assert.equal((await r.runtime.call(b.id,'sessions_post',{sessionId:a.id,text:'Use Sports',key:'one'})).status,'consumed');await assert.rejects(r.runtime.call(b.id,'sessions_post',{sessionId:a.id,text:'Different',key:'one'}),/different content/);await assert.rejects(r.runtime.call(b.id,'sessions_get',{sessionId:outside.id}),/not found/);});
// @covers bot-message-log: Scoped runtime MCP
test('old corrections cannot replace newer executions and clear revokes capabilities',async t=>{const r=setup(t),a=r.create(),b=r.create();await assert.rejects(r.runtime.call(a.id,'sessions_replace',{sessionId:b.id,revision:b.runtime.revision,key:'bad'}),/older/);r.messages.clear(bot);await assert.rejects(r.runtime.call(b.id,'chat_list',{}),/active/);});

// Worst case for the byte budgets: multibyte characters and characters JSON escapes.
const worst=(bytes)=>'é"\\\n😀'.repeat(Math.ceil(bytes/10)).slice(0,bytes);
const ref=(i)=>({kind:'execution',sessionId:`${'a'.repeat(23)}${i%10}`,firingId:'f'.repeat(24),triggerId:'t'.repeat(24),triggerName:worst(128),at:Date.now(),reason:worst(1024)});
const fail=(r,botId=bot,reason='spawn /usr/local/bin/codex EAGAIN',output='')=>{const s=r.create(botId);r.sessions.patch(s.id,{state:'failed',open:false,endedAt:Date.now(),reason,runnerOutput:output});return r.sessions.get(s.id);};
const lossless=(text)=>!text.includes('�');
// @covers bot-message-log: Execution failure details
test('execution summaries carry a compact origin, a short reason and the cause',async t=>{const r=setup(t),me=r.create(),failed=fail(r);r.sessions.patch(failed.id,{cause:'processes'});const got=await r.runtime.call(me.id,'sessions_get',{sessionId:failed.id});assert.equal(got.reason,'spawn /usr/local/bin/codex EAGAIN');assert.equal(got.cause,'processes');assert.deepEqual(got.trigger,{kind:'chat'});const long=fail(r,bot,worst(4000));const listed=(await r.runtime.call(me.id,'sessions_list',{})).items.find(i=>i.id===long.id);assert.ok(Buffer.byteLength(listed.reason)<=256&&lossless(listed.reason));const detailed=await r.runtime.call(me.id,'sessions_get',{sessionId:long.id});assert.ok(Buffer.byteLength(detailed.reason)<=1024&&Buffer.byteLength(detailed.reason)>256&&lossless(detailed.reason));});
test('failure-origin rows fit a page and a single read trims listed failures to 8 KiB',async t=>{const r=setup(t),me=r.create();for(let i=0;i<25;i++){const s=r.sessions.create(bot,{kind:'failure',failures:Array.from({length:20},(_,j)=>ref(j)),overflow:3},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});r.runtime.register(s.id);r.sessions.patch(s.id,{state:'failed',open:false,endedAt:Date.now(),reason:worst(1024)});}let page=await r.runtime.call(me.id,'sessions_list',{limit:25});const rows=[];for(;;){assert.ok(Buffer.byteLength(JSON.stringify(page))<=8192);if(page.nextCursor)assert.ok(page.items.length>=5);rows.push(...page.items);if(!page.nextCursor)break;page=await r.runtime.call(me.id,'sessions_list',{limit:25,cursor:page.nextCursor});}assert.equal(rows.filter(i=>i.trigger.kind==='failure').length,25);const row=rows.find(i=>i.trigger.kind==='failure');assert.deepEqual(row.trigger,{kind:'failure',failureCount:23});const got=await r.runtime.call(me.id,'sessions_get',{sessionId:row.id});assert.ok(Buffer.byteLength(JSON.stringify(got))<=8192);assert.ok(got.failures.length>0&&got.failures.length<20);assert.equal(got.failures.length+got.failuresOmitted,23);});
// @covers bot-message-log: Runner output read
test('runner output reads tail first, continues to the start and is scoped to ended executions of this bot',async t=>{const r=setup(t),me=r.create();const output=`start\n${worst(20000)}\nError: spawn /usr/local/bin/codex EAGAIN`;const failed=fail(r,bot,'x',output);let page=await r.runtime.call(me.id,'sessions_output',{sessionId:failed.id});assert.match(page.text,/EAGAIN$/);assert.ok(Buffer.byteLength(page.text)<=6144);assert.ok(Buffer.byteLength(JSON.stringify(page))<=8192);const parts=[page.text];while(page.nextCursor){page=await r.runtime.call(me.id,'sessions_output',{sessionId:failed.id,cursor:page.nextCursor});assert.ok(lossless(page.text));parts.unshift(page.text);}assert.equal(parts.join(''),output);assert.ok(parts.length>3);await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:r.create().id}),/has not started/);const outside=fail(r,other,'x','secret output');await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:outside.id}),(e)=>/Execution not found/.test(e.message));await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:'b'.repeat(24)}),(e)=>/Execution not found/.test(e.message));const first=await r.runtime.call(me.id,'sessions_output',{sessionId:failed.id});const forged=first.nextCursor.replace(/.$/,(c)=>c==='0'?'1':'0');await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:failed.id,cursor:forged}),/Invalid cursor/);const sibling=fail(r,bot,'x',output);await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:sibling.id,cursor:first.nextCursor}),/another query/);const empty=fail(r,bot,'x','');assert.deepEqual(await r.runtime.call(me.id,'sessions_output',{sessionId:empty.id}),{sessionId:empty.id,state:'failed',text:'',nextCursor:null,truncated:false});});
// @covers bot-message-log: Briefings report recent failures
test('briefings list recent failures and unhealthy triggers within the budget',async t=>{const r=setup(t);const old=fail(r);r.sessions.patch(old.id,{endedAt:Date.now()-2*86_400_000});const recent=fail(r);r.triggers.push({id:'t'.repeat(24),name:'Gitea poll',health:{state:'failed',error:'condition exited 1: tea: command not found',cause:null}},{id:'u'.repeat(24),name:'Fine',health:{state:'healthy',error:null}});const me=r.create();const context=JSON.parse(r.runtime.briefing(me.id).split('\n').at(-1));assert.deepEqual(context.recentFailures.map(f=>f.id),[recent.id]);assert.equal(context.recentFailures[0].reason,'spawn /usr/local/bin/codex EAGAIN');assert.deepEqual(context.unhealthyTriggers,[{id:'t'.repeat(24),name:'Gitea poll',state:'failed',error:'condition exited 1: tea: command not found',cause:null}]);assert.match(r.runtime.briefing(me.id),/sessions_output/);});
// @covers bot-message-log: Briefings trim in a fixed order
test('briefing trims messages, then triggers, then failures, then executions, with ten worst-case entries each',async t=>{const r=setup(t);for(let i=0;i<10;i++)r.messages.post(bot,'user',worst(1500),null,'m'+i);for(let i=0;i<10;i++)fail(r,bot,worst(1024));for(let i=0;i<10;i++)r.triggers.push({id:String(i).repeat(24),name:worst(128),health:{state:i%2?'blocked':'failed',error:worst(1024),cause:i%2?'processes':null}});for(let i=0;i<5;i++)r.create(bot,worst(1500));const me=r.create(bot,'Current task');const briefing=r.runtime.briefing(me.id),line=briefing.split('\n').at(-1),context=JSON.parse(line);assert.ok(line.startsWith('{"executionId":'));assert.ok(Buffer.byteLength(line)<=BRIEFING_BYTES);const shown=context.recentMessages.items.length;assert.ok(shown>=1&&shown<4);for(const m of context.recentMessages.items)assert.ok(Buffer.byteLength(m.excerpt)<=256);assert.deepEqual(context.shown,{recent:shown,of:context.recentMessages.total});assert.ok(context.shown.of>=10);if(context.unhealthyTriggers.length<5)assert.equal(shown,1);assert.ok(context.recentFailures.length<=5&&context.unhealthyTriggers.length<=5);for(const f of context.recentFailures)assert.ok(Buffer.byteLength(f.reason)<=256&&lossless(f.reason));for(const g of context.unhealthyTriggers)assert.ok(Buffer.byteLength(g.error)<=256&&lossless(g.error));assert.equal(context.triggerMessage.text,'Current task');if(context.unhealthyTriggers.length<5)assert.equal(context.recentFailures.length+context.otherExecutions.length>0,true);if(context.recentFailures.length<5)assert.equal(context.unhealthyTriggers.length,0);if(context.otherExecutions.length<5)assert.equal(context.recentFailures.length,0);});

test('the briefing claims no Terminay authority only for an execution without the terminay server', async t => {
	const r = setup(t);
	const me = r.create();
	const without = r.runtime.briefing(me.id);
	assert.match(without, /You have no Terminay workspace\/project\/terminal authority/);
	const withTerminay = r.runtime.briefing(me.id, true);
	assert.doesNotMatch(withTerminay, /no Terminay workspace/);
	assert.match(withTerminay, /`terminay` MCP server, with full control/);
	assert.match(withTerminay, /never tell them you cannot or to ask Pixel/);
});

test('the briefing counts only active peers, reports queued work and asks the agent to decide', async (t) => {
	const r = setup(t);
	const running = r.create(bot, 'Monitor an issue');
	const waiting = r.create(bot, 'Needs an answer');
	r.sessions.patch(waiting.id, { state: 'needs-you' });
	const revoked = r.create(bot, 'Replaced work');
	r.runtime.revoke(revoked.id);
	for (let i = 0; i < 6; i++) {
		const queued = r.create(bot, `Queued ${i}`);
		r.sessions.patch(queued.id, { state: 'queued' });
	}
	const me = r.create(bot, 'Pick up another issue');
	const text = r.runtime.briefing(me.id);
	const context = JSON.parse(text.split('\n').at(-1));
	assert.equal(context.totalOtherExecutions, 2);
	assert.equal(context.queuedExecutions, 6);
	assert.deepEqual(
		context.otherExecutions.map((e) => e.id).sort(),
		[running.id, waiting.id].sort(),
	);
	assert.equal('coordinationOnly' in context, false);
	assert.match(text, /currently 2 other active executions/);
	assert.match(
		text,
		/sessions_stop.*sessions_post.*sessions_replace.*leave it running/,
	);
	assert.match(text, /desktop and browser are shared/);
	assert.match(text, /re-check with sessions_list or events_next/);
	assert.doesNotMatch(text, /work_acquire|work lease|shared work/);
	const alone = r.create(other, 'First task');
	assert.match(
		r.runtime.briefing(alone.id),
		/currently 0 other active executions/,
	);
});

// A reply's execution: its trigger message is a reply in `rootId`'s thread.
const replyExecution=(r,rootId,text='and the logs?')=>{const message=r.messages.post(bot,'user',text,null,Math.random().toString(),[],[],rootId);const record=r.sessions.create(bot,{kind:'chat',messageId:message.id},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});r.runtime.register(record.id);r.sessions.patch(record.id,{state:'running'});return r.sessions.get(record.id);};
const contextOf=(r,id)=>JSON.parse(r.runtime.briefing(id).split('\n').at(-1));

// @covers bot-message-log: Thread runtime tools
test('chat_post and chat_list take a threadId scoped to the calling bot', async t => {
	const r = setup(t), me = r.create();
	const root = r.messages.post(bot, 'user', 'Deploy please', null, 'root');
	const posted = await r.runtime.call(me.id, 'chat_post', { text: 'Done', key: 'k', threadId: root.id });
	assert.equal(posted.threadId, root.id);
	assert.equal(r.messages.get(bot, posted.messageId).threadId, root.id);
	assert.ok(!(await r.runtime.call(me.id, 'chat_list', {})).items.some((m) => m.id === posted.messageId));
	const thread = await r.runtime.call(me.id, 'chat_list', { threadId: root.id });
	assert.deepEqual(thread.items.map((m) => m.id), [posted.messageId]);
	assert.equal((await r.runtime.call(me.id, 'chat_get', { messageId: root.id })).message.thread.replyCount, 1);
	const foreign = r.messages.post(other, 'user', 'Elsewhere', null, 'f');
	await assert.rejects(r.runtime.call(me.id, 'chat_post', { text: 'x', key: 'f', threadId: foreign.id }), /Thread not found/);
	await assert.rejects(r.runtime.call(me.id, 'chat_list', { threadId: foreign.id }), /Thread not found/);
	assert.equal(r.messages.count(other), 1);
});

// @covers bot-message-log: Executions from a thread reply
test('a reply execution is briefed with its thread; a top-level one is not', async t => {
	const r = setup(t);
	const root = r.messages.post(bot, 'bot', 'Build is green', 'a'.repeat(24), 'root');
	r.messages.post(bot, 'bot', 'Logs attached', 'a'.repeat(24), 'r1', [], [], root.id);
	const me = replyExecution(r, root.id);
	const briefing = r.runtime.briefing(me.id), context = contextOf(r, me.id);
	assert.equal(context.triggerMessage.message.threadId, root.id);
	assert.equal(context.thread.rootId, root.id);
	assert.deepEqual(context.thread.root, { author: 'bot', excerpt: 'Build is green' });
	assert.equal(context.thread.replyCount, 2);
	assert.equal(context.thread.latestReplies.length, 2);
	assert.match(briefing, new RegExp(`answer in that thread: pass threadId "${root.id}" to chat_post`));
	assert.equal(contextOf(r, r.create().id).thread, undefined);
});

test('a top-level briefing shows reply counts, not replies, and says how to read a thread', async t => {
	const r = setup(t);
	const root = r.messages.post(bot, 'user', 'Plan the release', null, 'root');
	for (let i = 0; i < 6; i++)
		r.messages.post(bot, 'user', `note ${i}`, null, `r${i}`, [], [], root.id);
	const me = r.create();
	const context = contextOf(r, me.id), briefing = r.runtime.briefing(me.id);
	const listed = context.recentMessages.items.find((m) => m.id === root.id);
	assert.equal(listed.thread.replyCount, 6);
	assert.equal(
		context.recentMessages.items.some((m) => m.threadId),
		false,
		'replies stay out of the top-level list',
	);
	assert.match(briefing, /one-level threads/);
	assert.match(briefing, /read it with chat_list threadId/);
});

test('thread context trims first and keeps the root id within the budget', async t => {
	const r = setup(t);
	for (let i = 0; i < 10; i++) r.messages.post(bot, 'user', worst(1500), null, 'm' + i);
	const root = r.messages.post(bot, 'user', worst(4000), null, 'root');
	// Active executions with long prompts put the briefing under pressure.
	for (let i = 0; i < 5; i++) r.create(bot, worst(1500));
	for (let i = 0; i < 200; i++) r.messages.post(bot, i % 2 ? 'bot' : 'user', worst(1500), i % 2 ? 'a'.repeat(24) : null, 'r' + i, [], [], root.id);
	const me = replyExecution(r, root.id);
	const line = r.runtime.briefing(me.id).split('\n').at(-1), context = JSON.parse(line);
	assert.ok(Buffer.byteLength(line) <= BRIEFING_BYTES);
	assert.equal(context.thread.rootId, root.id);
	assert.equal(context.thread.replyCount, 201);
	assert.ok(lossless(context.thread.root.excerpt));
	assert.equal(context.triggerMessage.text, 'and the logs?');
	assert.ok(context.thread.latestReplies.length < 4, "the budget is under pressure");
	// Recent messages are trimmed only once the thread context is spent.
	if (context.recentMessages.items.length < 4) {
		assert.equal(context.thread.latestReplies.length, 0);
		assert.ok(Buffer.byteLength(context.thread.root.excerpt) <= 256);
	}
});

test('short thread context costs no recent messages', async t => {
	const r = setup(t);
	for (let i = 0; i < 10; i++) r.messages.post(bot, 'user', worst(1500), null, 'm' + i);
	const root = r.messages.post(bot, 'user', worst(900), null, 'root');
	for (let i = 0; i < 4; i++) r.messages.post(bot, 'bot', worst(300), 'a'.repeat(24), 'r' + i, [], [], root.id);
	const plain = contextOf(r, r.create(bot, 'Current task').id);
	const threaded = contextOf(r, replyExecution(r, root.id, 'Current task').id);
	// Thread replies go first: the threaded briefing keeps no fewer recent messages than it can.
	assert.ok(threaded.thread.latestReplies.length < 4 || threaded.recentMessages.items.length === plain.recentMessages.items.length);
	if (threaded.recentMessages.items.length < plain.recentMessages.items.length) {
		assert.equal(threaded.thread.latestReplies.length, 0);
		assert.ok(Buffer.byteLength(threaded.thread.root.excerpt) <= 256);
	}
});
test('a running execution exposes its latest output and activity kinds, never their content',async t=>{const r=setup(t),me=r.create(),target=r.create();r.service.lastActivity=()=>1234;r.sessions.patch(target.id,{dispatchedAt:1000});r.sessions.runner(target.id,'latest runner line\n');for(const update of [{sessionUpdate:'tool_call',toolCallId:'1',title:'curl https://example.test?token=COMMANDMARK',status:'in_progress',rawInput:{command:'INPUTMARK'}},{sessionUpdate:'tool_call_update',toolCallId:'1',status:'completed',rawOutput:'OUTPUTMARK'},{sessionUpdate:'plan',entries:[{content:'PLANMARK',status:'in_progress'}]},{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'MESSAGEMARK'}}])r.sessions.append(target.id,update);const got=await r.runtime.call(me.id,'sessions_output',{sessionId:target.id});assert.match(got.text,/latest runner line/);assert.equal(got.nextCursor,null);assert.equal(got.lastActivityAt,1234);assert.deepEqual(got.activity,[{kind:'message',status:null},{kind:'plan',status:null},{kind:'tool',status:'completed'},{kind:'tool',status:'in_progress'}]);const raw=JSON.stringify(got);for(const mark of ['COMMANDMARK','INPUTMARK','OUTPUTMARK','PLANMARK','MESSAGEMARK'])assert.equal(raw.includes(mark),false,mark);assert.ok(Buffer.byteLength(raw)<=8192);await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:target.id,cursor:'x'}),/read again without a cursor/);});
test('a check-in cannot stop or replace a watched execution waiting on the user',async t=>{const r=setup(t),watched=r.create();const record=r.sessions.create(bot,{kind:'check-in',watchedSessionId:watched.id,runningMinutes:15},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});r.runtime.register(record.id);r.sessions.patch(record.id,{state:'running'});r.sessions.patch(watched.id,{state:'needs-you'});const revision=r.sessions.get(watched.id).runtime.revision;for(const tool of ['sessions_stop','sessions_replace'])await assert.rejects(r.runtime.call(record.id,tool,{sessionId:watched.id,revision,key:tool}),/waiting on the user/);assert.equal(r.sessions.get(watched.id).state,'needs-you');});
test('a watched execution that starts waiting during the request is not stopped or replaced',async t=>{for(const tool of ['sessions_stop','sessions_replace']){const r=setup(t),watched=r.create();const record=r.sessions.create(bot,{kind:'check-in',watchedSessionId:watched.id,runningMinutes:15},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});r.runtime.register(record.id);r.sessions.patch(record.id,{state:'running'});const redact=r.service.redactMessage;r.service.redactMessage=async(id,value)=>{r.sessions.patch(watched.id,{state:'needs-you'});return redact(id,value);};const revision=r.sessions.get(watched.id).runtime.revision;await assert.rejects(r.runtime.call(record.id,tool,{sessionId:watched.id,revision,key:tool}),/waiting on the user|Execution changed/);assert.equal(r.sessions.get(watched.id).state,'needs-you');}});
test('live output is a capped latest slice, and ended output pages from its tail',async t=>{const r=setup(t),me=r.create(),target=r.create();r.service.lastActivity=()=>null;r.sessions.patch(target.id,{dispatchedAt:1000});r.sessions.runner(target.id,`START${'x'.repeat(30000)}`);let got=await r.runtime.call(me.id,'sessions_output',{sessionId:target.id});assert.equal(got.nextCursor,null);assert.ok(Buffer.byteLength(JSON.stringify(got))<=8192);assert.equal(got.text.includes('START'),false);r.sessions.runner(target.id,'NEWEST');got=await r.runtime.call(me.id,'sessions_output',{sessionId:target.id});assert.match(got.text,/NEWEST$/);await assert.rejects(r.runtime.call(me.id,'sessions_output',{sessionId:target.id,cursor:'x'}),/without a cursor/);r.sessions.patch(target.id,{state:'completed',open:false,endedAt:Date.now()});let page=await r.runtime.call(me.id,'sessions_output',{sessionId:target.id});assert.match(page.text,/NEWEST$/);assert.ok(page.nextCursor);const parts=[page.text];while(page.nextCursor){page=await r.runtime.call(me.id,'sessions_output',{sessionId:target.id,cursor:page.nextCursor});parts.unshift(page.text);}assert.ok(parts.join('').startsWith('START'));});

// @covers bot-message-log: Bounded context and paginated tools
test('a 700-byte user message is kept whole and bot posts stay at 256 bytes', t => {
	const r = setup(t);
	const rule = `${'Please keep this in mind for later. '.repeat(18).slice(0, 640)} for every workflow you start, add a trigger.`;
	assert.ok(Buffer.byteLength(rule) >= 680 && Buffer.byteLength(rule) <= 720);
	const user = r.messages.post(bot, 'user', rule, null, 'rule');
	for (let i = 0; i < 3; i++)
		r.messages.post(bot, 'bot', 'x'.repeat(2000), 'a'.repeat(24), `b${i}`);
	const context = contextOf(r, r.create(bot, 'Start the release workflow').id);
	const item = context.recentMessages.items.find((m) => m.id === user.id);
	assert.equal(item.excerpt, rule);
	assert.match(item.excerpt, /add a trigger\.$/);
	for (const m of context.recentMessages.items.filter((m) => m.author === 'bot'))
		assert.equal(Buffer.byteLength(m.excerpt), 256);
});

test('the briefing gives the server time, message counts and how many messages it shows', t => {
	const r = setup(t);
	const noon = Date.parse('2026-11-28T12:00:00.000Z');
	let at = noon;
	r.messages.now = () => at;
	r.service.now = () => noon;
	for (let i = 0; i < 161; i++) {
		at = i < 122 ? noon - 3 * 86_400_000 + i : i < 150 ? noon - 2 * 3_600_000 + i : noon - 30 * 60_000 + i;
		r.messages.post(bot, i % 3 ? 'user' : 'bot', `message ${i}`, i % 3 ? null : 'a'.repeat(24), `m${i}`);
	}
	at = noon - 60_000;
	for (let i = 0; i < 300; i++)
		r.messages.recordActivity(bot, 'b'.repeat(24), { text: `Opened terminal ${i}`, tool: 'open_terminal', outcome: 'done' });
	const me = r.create(bot, 'What did I ask for?');
	const context = contextOf(r, me.id);
	assert.equal(context.now, '2026-11-28T12:00:00.000Z');
	assert.deepEqual(context.messageCounts, { total: 162, lastHour: 12, lastDay: 40 });
	assert.deepEqual(context.shown, { recent: 8, of: 162 });
	assert.equal(context.recentMessages.items.length, 8);
	assert.ok(context.recentMessages.items.every((m) => !m.activity));
});

test('older messages go before user excerpts are cut, and counts survive trimming', t => {
	const r = setup(t);
	// Active executions, failures and failing triggers put the briefing under pressure.
	for (let i = 0; i < 5; i++) fail(r, bot, worst(1024));
	for (let i = 0; i < 5; i++) r.create(bot, worst(1500));
	for (let i = 0; i < 5; i++) r.triggers.push({ id: String(i).repeat(24), name: worst(128), health: { state: 'failed', error: worst(1024), cause: null } });
	for (let i = 0; i < 9; i++) r.messages.post(bot, 'user', `${i}${'u'.repeat(1499)}`, null, `m${i}`);
	const me = r.create(bot, 'Current task');
	const line = r.runtime.briefing(me.id).split('\n').at(-1), context = JSON.parse(line);
	assert.ok(Buffer.byteLength(line) <= BRIEFING_BYTES);
	const items = context.recentMessages.items;
	// Every trigger is kept, so messages and excerpts were trimmed first.
	assert.equal(context.unhealthyTriggers.length, 5);
	assert.ok(items.length < 8, 'the budget is under pressure');
	const cut = items.filter((m) => m.author === 'user' && m.textBytes > 1024 && Buffer.byteLength(m.excerpt) <= 256);
	// Excerpts are cut only once four messages remain, oldest first.
	assert.ok(cut.length > 0, 'some user excerpts were cut');
	if (cut.length) {
		assert.ok(items.length <= 4);
		assert.deepEqual(items.slice(items.length - cut.length), cut);
	}
	for (const m of items.slice(0, items.length - cut.length))
		if (m.author === 'user' && m.textBytes > 1024) assert.ok(Buffer.byteLength(m.excerpt) > 1020);
	assert.deepEqual(context.shown, { recent: items.length, of: context.recentMessages.total });
	assert.ok(context.messageCounts.total >= 15);
	assert.match(context.now, /^\d{4}-\d\d-\d\dT/);
	assert.equal(context.otherExecutions.length, 5);
});

test('the briefing closes by asking to check the chat first, and never to fetch older context only when needed', t => {
	const r = setup(t);
	const briefing = r.runtime.briefing(r.create().id);
	assert.ok(briefing.includes('Before acting or asking the user anything, check whether the chat already covers it: earlier messages may hold rules that still apply. Asking something the chat already answers is a failure.'));
	assert.ok(briefing.includes('Do not infer completion from an old execution or replay old actions from message history.'));
	assert.ok(!briefing.includes('Fetch older context only when needed'));
});
// ADR-0152: remember executions stay in the background.
function rememberRecord(r, state, endedAt = null) {
	const message = r.messages.post(bot, 'user', 'a rule', null, Math.random().toString());
	const record = r.sessions.create(bot, { kind: 'remember', messageId: message.id }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
	r.sessions.patch(record.id, { state, ...(endedAt === null ? {} : { open: false, endedAt, reason: 'timed out' }) });
	return r.sessions.get(record.id);
}
test('a running remember execution is not a briefing peer and is not in sessions_list', async (t) => {
	const r = setup(t);
	const pass = rememberRecord(r, 'running');
	const queued = rememberRecord(r, 'queued');
	const reply = r.create();
	const context = JSON.parse(r.runtime.briefing(reply.id).split('\n').at(-1));
	assert.equal(context.totalOtherExecutions, 0);
	assert.deepEqual(context.otherExecutions, []);
	assert.equal(context.queuedExecutions, 0);
	const listed = await r.runtime.call(reply.id, 'sessions_list', {});
	const ids = listed.items.map((i) => i.id);
	assert.ok(ids.includes(reply.id));
	assert.ok(!ids.includes(pass.id) && !ids.includes(queued.id));
	const active = await r.runtime.call(reply.id, 'sessions_list', { activeOnly: true });
	assert.ok(!active.items.some((i) => i.id === pass.id));
	// It holds no runtime capability of its own.
	assert.throws(() => r.runtime.assert(pass.id), /no longer active/);
});
test('a failed or timed-out remember execution is not a recent failure', (t) => {
	const r = setup(t);
	const tenMinutesAgo = Date.now() - 600_000;
	rememberRecord(r, 'timed-out', tenMinutesAgo);
	rememberRecord(r, 'failed', tenMinutesAgo);
	const failed = r.create(bot, 'Earlier work');
	r.sessions.patch(failed.id, { state: 'failed', open: false, endedAt: tenMinutesAgo, reason: 'boom' });
	const reply = r.create();
	const context = JSON.parse(r.runtime.briefing(reply.id).split('\n').at(-1));
	assert.deepEqual(context.recentFailures.map((f) => f.id), [failed.id]);
});
// @covers bot-message-log: Briefings report recent failures
test('newer failed remember passes do not crowd real failures out of the briefing', (t) => {
	const r = setup(t);
	const now = Date.now();
	const failures = Array.from({ length: 6 }, (_, i) => {
		const failed = r.create(bot, `Earlier work ${i}`);
		r.sessions.patch(failed.id, { state: 'failed', open: false, endedAt: now - 3_600_000 + i * 1000, reason: 'boom' });
		return failed.id;
	});
	for (let i = 0; i < 6; i++) rememberRecord(r, i % 2 ? 'failed' : 'timed-out', now - 600_000 + i);
	const reply = r.create();
	const context = JSON.parse(r.runtime.briefing(reply.id).split('\n').at(-1));
	assert.deepEqual(context.recentFailures.map((f) => f.id), failures.slice(1).reverse());
});
// @covers bot-message-log: The briefing says the user only sees chat
test('the briefing says plainly that the user only sees chat', t => {
	const r = setup(t);
	const text = r.runtime.briefing(r.create().id);
	assert.match(text, /The user won't read your session history or output; they only see chat\. If the user seems to expect a reply, post it with chat_post\./);
	assert.doesNotMatch(text, /diagnostic and is NOT posted/);
});

// #817: a bot answers a user message in that message's thread.
const triggerExecution=(r)=>{const record=r.sessions.create(bot,{kind:'trigger',triggerId:'t'.repeat(24),triggerName:'Daily check',fireTime:Date.now()},{agentId:'fake',modelId:null,signIn:{kind:'none'},approvalMode:'autonomous',instructions:'',context:''});r.runtime.register(record.id);r.sessions.patch(record.id,{state:'running'});return r.sessions.get(record.id);};
const replyLine=(briefing)=>briefing.split('\n').find((l)=>l.startsWith('Where to post:'));

// @covers bot-message-log: Top-level is for news not tied to a message
test('a briefing for a top-level user message says to reply in its thread with its id', t => {
	const r = setup(t), me = r.create(bot, 'can you go and implement X');
	const id = r.sessions.get(me.id).origin.messageId;
	const line = replyLine(r.runtime.briefing(me.id));
	assert.ok(line, 'the briefing has a reply-placement line');
	assert.match(line, new RegExp(`reply in its thread: pass threadId "${id}" to chat_post`));
	assert.match(line, /progress updates and the final result/);
	assert.match(line, /If unsure, prefer the thread of the message that caused the work\./);
	assert.doesNotMatch(r.runtime.briefing(me.id), /post top-level unless replying in a thread is clearly better/);
});

// @covers bot-message-log: Top-level is for news not tied to a message
test('a briefing for a thread reply says to answer in that thread with the root id', t => {
	const r = setup(t);
	const root = r.messages.post(bot, 'user', 'Deploy please', null, 'root');
	const line = replyLine(r.runtime.briefing(replyExecution(r, root.id).id));
	assert.ok(line, 'the briefing has a reply-placement line');
	assert.match(line, new RegExp(`answer in that thread: pass threadId "${root.id}" to chat_post`));
	assert.match(line, /If unsure, prefer the thread of the message that caused the work\./);
});

// @covers bot-message-log: Top-level is for news not tied to a message
test('a briefing without a trigger message allows top-level for unprompted news', t => {
	const r = setup(t);
	const line = replyLine(r.runtime.briefing(triggerExecution(r).id));
	assert.ok(line, 'the briefing has a reply-placement line');
	assert.match(line, /No user message started this execution/);
	assert.match(line, /post top-level for unprompted news not tied to any message/i);
	assert.match(line, /replyThreadId/);
	assert.match(line, /If unsure, prefer the thread of the message that caused the work\./);
});

// @covers bot-message-log: A trigger's runs post in its thread
// @covers bot-message-log: Executions name their reply thread
test('a run of a trigger that names a thread is told to work there, until its root is deleted', async t => {
	const r = setup(t);
	const m = r.messages.post(bot, 'user', 'Watch issue 1374', null, 'watch');
	const start = () => {
		const record = r.sessions.create(bot, { kind: 'trigger', triggerId: 't'.repeat(24), triggerName: 'Check', fireTime: Date.now(), threadId: m.id }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
		r.runtime.register(record.id);
		r.sessions.patch(record.id, { state: 'running' });
		return record.id;
	};
	const run = start();
	const line = replyLine(r.runtime.briefing(run));
	assert.match(line, new RegExp(`your trigger works in thread ${m.id}: pass threadId "${m.id}" to chat_post, for progress updates and results`));
	assert.match(line, new RegExp(`chat_list threadId "${m.id}" and actions false`));
	assert.match(line, /If unsure, prefer the thread of the message that caused the work\./);
	assert.doesNotMatch(line, /Post top-level for unprompted news/);
	const got = async (id) => (await r.runtime.call(r.create().id, 'sessions_get', { sessionId: id })).replyThreadId;
	assert.equal(await got(run), m.id);
	const checking = r.sessions.create(bot, { kind: 'check-in', watchedSessionId: run, runningMinutes: 15 }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
	r.runtime.register(checking.id);
	r.sessions.patch(checking.id, { state: 'running' });
	assert.match(replyLine(r.runtime.briefing(checking.id)), new RegExp(`works in thread ${m.id}: post anything about it there`));
	const failure = r.sessions.create(bot, { kind: 'failure', failures: [{ kind: 'execution', sessionId: run, firingId: null, triggerId: null, triggerName: null, at: Date.now(), reason: 'boom' }], overflow: 0 }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
	r.runtime.register(failure.id);
	r.sessions.patch(failure.id, { state: 'running' });
	assert.match(replyLine(r.runtime.briefing(failure.id)), new RegExp(`works in thread ${m.id}: post anything about it there`));
	r.messages.edit(bot, m.id, 1, null);
	assert.equal(await got(run), null);
	assert.match(replyLine(r.runtime.briefing(start())), /Post top-level for unprompted news/);
});

// @covers bot-message-log: Executions name their reply thread
test('execution summaries carry the thread their request is answered in', async t => {
	const r = setup(t);
	const top = r.create(bot, 'implement X');
	const root = r.messages.post(bot, 'user', 'Deploy please', null, 'root');
	const reply = replyExecution(r, root.id);
	const scheduled = triggerExecution(r);
	const me = r.create();
	const get = (id) => r.runtime.call(me.id, 'sessions_get', { sessionId: id });
	assert.equal((await get(top.id)).replyThreadId, r.sessions.get(top.id).origin.messageId);
	assert.equal((await get(reply.id)).replyThreadId, root.id);
	assert.equal((await get(scheduled.id)).replyThreadId, null);
	const listed = await r.runtime.call(me.id, 'sessions_list', {});
	assert.equal(listed.items.find((s) => s.id === reply.id).replyThreadId, root.id);
	const others = contextOf(r, me.id).otherExecutions;
	assert.equal(others.find((o) => o.id === reply.id).replyThreadId, root.id);
});

// @covers bot-message-log: Top-level is for news not tied to a message
test('chat_post says a reply to a user message goes in its thread', () => {
	const description = BOT_RUNTIME_TOOLS.find((tool) => tool.name === 'chat_post').description;
	assert.match(description, /reply to a user message goes in that message's thread/);
	assert.match(description, /top-level only for news not tied to any message/);
});

// @covers bot-message-log: Follow-ups post in the request's thread
test('a check-in on a chat request is told the thread to post in', t => {
	const r = setup(t), watched = r.create(bot, 'implement X');
	const request = r.sessions.get(watched.id).origin.messageId;
	const record = r.sessions.create(bot, { kind: 'check-in', watchedSessionId: watched.id, runningMinutes: 15 }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
	r.runtime.register(record.id); r.sessions.patch(record.id, { state: 'running' });
	assert.match(replyLine(r.runtime.briefing(record.id)), new RegExp(`works in thread ${request}: post anything about it there with threadId "${request}"`));
});

// @covers bot-message-log: Follow-up triggers name the request's thread
// @covers bot-message-log: Executions name their reply thread
test('a briefing says a follow-up trigger names the request thread, and failures carry replyThreadId', t => {
	const r = setup(t), failed = r.create(bot, 'implement X');
	r.sessions.patch(failed.id, { state: 'failed', endedAt: Date.now(), reason: 'boom' });
	const me = triggerExecution(r);
	assert.match(r.runtime.briefing(me.id), /When a trigger follows up work that has a message, whether a user message asked for it or it is your own live message, set its threadId to that message's thread ID/);
	const listed = contextOf(r, me.id).recentFailures.find((f) => f.id === failed.id);
	assert.equal(listed.replyThreadId, r.sessions.get(failed.id).origin.messageId);
});

// @covers bot-message-log: Executions name their reply thread
test('replyThreadId is null once the request message is gone', async t => {
	const r = setup(t), gone = r.create(bot, 'implement X'), me = r.create();
	const gid = r.sessions.get(gone.id).origin.messageId;
	r.messages.edit(bot, gid, r.messages.get(bot, gid).revision, null);
	assert.equal((await r.runtime.call(me.id, 'sessions_get', { sessionId: gone.id })).replyThreadId, null);
});

// @covers bot-message-log: Follow-ups post in the request's thread
test('a failure run whose failures share one request thread is told to post there', t => {
	const r = setup(t), failed = r.create(bot, 'implement X');
	const request = r.sessions.get(failed.id).origin.messageId;
	const at = Date.now();
	const record = r.sessions.create(bot, { kind: 'failure', failures: [{ kind: 'execution', sessionId: failed.id, firingId: null, triggerId: null, triggerName: null, at, reason: 'boom' }], overflow: 0 }, { agentId: 'fake', modelId: null, signIn: { kind: 'none' }, approvalMode: 'autonomous', instructions: '', context: '' });
	r.runtime.register(record.id); r.sessions.patch(record.id, { state: 'running' });
	assert.match(replyLine(r.runtime.briefing(record.id)), new RegExp(`The failed work you are investigating works in thread ${request}: post anything about it there with threadId "${request}"`));
});
