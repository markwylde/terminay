import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const script = new URL(
	'../../../docker/terminay-bot/bin/terminay-init',
	import.meta.url,
).pathname;
function python(code) {
	const result = spawnSync(
		'python3',
		[
			'-c',
			`import importlib.machinery, importlib.util, os, tempfile, stat, json, io, sys\nloader=importlib.machinery.SourceFileLoader('init', ${JSON.stringify(script)})\nspec=importlib.util.spec_from_loader(loader.name, loader)\nm=importlib.util.module_from_spec(spec)\nsys.dont_write_bytecode=True\nloader.exec_module(m)\n${code}`,
		],
		{ encoding: 'utf8' },
	);
	assert.equal(result.status, 0, result.stderr);
}

test('engine proxy readiness gates desktop startup and a missing proxy fails the container', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.prepare_dirs=lambda: None
    m.read_bootstrap=lambda: {'botId':'abc123def456','serverId':'server-test','vncPassword':'fake-password','vncViewPassword':'view-password'}
    m.bot_ids=lambda: (1000,1000)
    m.write_vnc_password=lambda p, v: '/private/password'
    calls=[]
    class Proxy:
        pid=777
        def poll(self): return None
    m.spawn=lambda args: (calls.append(args) or Proxy())
    m.start_desktop=lambda *args: calls.append('desktop')
    m.os.killpg=lambda pid,sig: calls.append(('kill',pid))
    def absent(*args): raise TimeoutError('missing')
    m.wait_path=absent
    try:
        m.main_init()
        raise AssertionError('startup succeeded without proxy')
    except SystemExit as e:
        assert e.code==78
    assert calls[0]==['node','/usr/local/bin/terminay-engine-proxy.mjs','abc123def456','server-test','1000','1000']
    assert 'desktop' not in calls
    assert ('kill',777) in calls
`);
});

test('unexpected engine proxy exit is fatal after startup and never silently respawns', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.READY=d+'/ready'
    m.prepare_dirs=lambda: None
    m.read_bootstrap=lambda: {'botId':'abc123def456','serverId':'server-test','vncPassword':'fake-password','vncViewPassword':'view-password'}
    m.bot_ids=lambda: (1000,1000)
    m.write_vnc_password=lambda p, v: '/private/password'
    order=[]
    class Proxy:
        pid=777
        def poll(self): return None
    m.spawn=lambda args: (order.append('proxy') or m.children.append(Proxy()) or m.children[-1])
    m.wait_path=lambda *args: order.append('proxy-ready')
    m.start_desktop=lambda *args: order.append('desktop')
    m.os.waitpid=lambda *args: (777,0)
    m.os.killpg=lambda *args: None
    try:
        m.main_init()
        raise AssertionError('kept running without proxy')
    except SystemExit as e:
        assert e.code==78
    assert order==['proxy','proxy-ready','desktop']
`);
});

// @covers bot-desktop: Desktop services retain Terminay access boundaries
test('4.4 bootstrap fails closed at deadline and creates a private FIFO/password; desktop is loopback-only', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.RUN=d
    m.FIFO=d+'/bootstrap.fifo'
    m.READY=d+'/ready'
    m.VNC_DIR=d+'/vnc'
    m.SESSIONS=d+'/sessions'
    m.BOOTSTRAP_TIMEOUT=0.02
    # prepare_dirs clears fixed names in /tmp; never this machine's own display.
    real_unlink=os.unlink
    m.os.unlink=lambda path, *args, **kwargs: real_unlink(d+path if str(path).startswith('/tmp/') and not str(path).startswith(d) else path, *args, **kwargs)
    try:
        m.main_init()
        raise AssertionError('no exit')
    except SystemExit as e:
        assert e.code==78
    assert not os.path.exists(m.READY)
    m.prepare_dirs()
    assert stat.S_IMODE(os.stat(m.FIFO).st_mode)==0o600
    assert stat.S_IMODE(os.stat(m.VNC_DIR).st_mode)==0o700
    class Result:
        stdout=b'encrypted'
    inputs=[]
    m.subprocess.run=lambda *args, **kwargs: (inputs.append(kwargs.get('input')), Result())[1]
    passwd=m.write_vnc_password('fake-password', 'view-password')
    assert stat.S_IMODE(os.stat(passwd).st_mode)==0o600
    # One file, two lines: the full password, then the view-only one.
    assert inputs==[b'fake-password\\nview-password\\n']
    # VNC compares eight bytes, so a view password equal within them is refused.
    for full, view in (('same-pass-one', 'same-pass-two'), ('fake-password', 'short'), ('fake-password', None), ('fake-password', 'view\\npassword')):
        try:
            m.write_vnc_password(full, view)
            raise AssertionError('accepted %r' % (view,))
        except ValueError:
            pass
    assert len(inputs)==1
    calls=[]
    m.spawn=lambda args, **kwargs: calls.append(args)
    m.wait_path=lambda *args: None
    m.prepare_desktop_dir=lambda *args: None
    m.start_desktop(passwd, os.getuid(), os.getgid(), 'abc123def456')
    assert calls[0][calls[0].index('-localhost')+1]=='yes'
    assert calls[0][calls[0].index('-SecurityTypes')+1]=='VncAuth'
    assert '-SendPrimary=0' in calls[0] and '-MaxCutText=1048576' in calls[0]
`);
});

// @covers bot-desktop: Bots provide a complete shared desktop
test('the desktop owns an unprivileged sandboxed Chromium on the VNC display', () => {
	python(`
calls=[]
m.spawn=lambda args, **kwargs: calls.append((args,kwargs))
m.wait_path=lambda *args: None
m.prepare_desktop_dir=lambda *args: None
m.start_desktop('/private/password', 1000, 1000, 'abc123def456')
args, options=calls[2]
assert args==['terminay-browser']
assert calls[3][0]==['terminay-app']
assert calls[3][1]['env']==options['env']
assert '--no-sandbox' not in args
assert '--disable-dev-shm-usage' in open(os.path.join(os.path.dirname(m.__file__), 'terminay-browser')).read()
assert options['uid']==1000 and options['gid']==1000
assert options['env']['DISPLAY']==':1' and options['env']['HOME']=='/home/bot'
assert not any('API_KEY' in key for key in options['env'])
`);
});

test('4.3 config writer atomically restores manifest files and refuses symlinked parents/targets', () => {
	python(`
with tempfile.TemporaryDirectory() as d:
    m.HOME=d
    m.bot_ids=lambda: (os.getuid(), os.getgid())
    m.os.setgroups=lambda _: None
    def write(path, content):
        m.sys.stdin=type('Input', (), {'buffer':io.BytesIO(json.dumps([{'path':path,'content':content}]).encode())})()
        m.main_config()
    write('.codex/config.toml','fixed')
    assert open(d+'/.codex/config.toml').read()=='fixed'
    write('.codex/config.toml','restored')
    assert open(d+'/.codex/config.toml').read()=='restored'
    os.symlink('/tmp',d+'/escape')
    try:
        write('escape/terminay-config-escape','no')
        raise AssertionError('followed parent link')
    except OSError:
        pass
    os.symlink('/etc/passwd',d+'/target')
    try:
        write('target','no')
        raise AssertionError('replaced target link')
    except ValueError:
        pass
`);
});

test('4.4 tunnel validates port, only connects to loopback, and preserves stdio bytes with half-close', () => {
	python(`
class Peer:
    sent=b''
    received=False
    closed=False
    def __enter__(self): return self
    def __exit__(self,*args): pass
    def settimeout(self, value): assert value is None
    def sendall(self, chunk): self.sent+=chunk
    def shutdown(self, mode): self.closed=True
    def recv(self, size):
        assert size==65536
        if self.received: return b''
        self.received=True
        return b'reply\\x00'
peer=Peer()
def connect(address, timeout):
    assert address==('127.0.0.1',5901) and timeout==10
    return peer
m.socket.create_connection=connect
chunks=iter([b'hello\\x00',b''])
m.os.read=lambda *args: next(chunks)
class Thread:
    def __init__(self,target,daemon): self.target=target
    def start(self): self.target()
m.threading.Thread=Thread
output=io.BytesIO()
m.sys.stdout=type('Output',(),{'buffer':output,'flush':lambda self:None})()
m.main_tunnel('5901')
assert peer.sent==b'hello\\x00' and peer.closed
assert output.getvalue()==b'reply\\x00'
for port in ['0','65536','-1','127.0.0.1:5901','5901;id']:
    try:
        m.main_tunnel(port)
        raise AssertionError('bad port accepted')
    except ValueError:
        pass
`);
});

const realEngine = process.env.TERMINAY_BOT_INTEGRATION_ENGINE;
test('4.4 real container exits without bootstrap, bot cannot read password, tunnel reaches loopback VNC', {
	skip: !realEngine,
	timeout: 70_000,
}, async (t) => {
	assert.ok(
		['docker', 'podman'].includes(realEngine),
		'opt-in engine must be docker or podman',
	);
	// Opt-in uses an already built local image; never pulls or calls a provider.
	const name = `terminay-init-test-${process.pid}`;
	const run = (args, options = {}) => {
		const result = spawnSync(realEngine, args, {
			encoding: 'utf8',
			timeout: 45_000,
			...options,
		});
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	};
	t.after(() => spawnSync(realEngine, ['rm', '-f', name], { timeout: 10000 }));
	// The image under test; never the tag a running server's bots use unless
	// that is what was asked for.
	run(['run', '-d', '--pull', 'never', '--name', name, process.env.TERMINAY_BOT_TEST_IMAGE ?? 'terminay-bot:local']);
	assert.equal(run(['wait', name]), '78');
	run(['start', name]);
	run(['exec', '-i', '-u', 'root', name, 'terminay-init', '--bootstrap'], {
		input: JSON.stringify({
			botId: 'abc123def456',
			vncPassword: 'fake-only-password',
			vncViewPassword: 'view-only-password',
		}),
	});
	const denied = spawnSync(
		realEngine,
		['exec', '-u', 'bot', name, 'cat', '/run/terminay/vnc/passwd'],
		{ encoding: 'utf8', timeout: 10000 },
	);
	assert.notEqual(denied.status, 0);
	assert.match(denied.stderr, /Permission denied/i);
	assert.equal(
		run([
			'exec',
			'-u',
			'root',
			name,
			'stat',
			'-c',
			'%u:%a',
			'/run/terminay/vnc/passwd',
		]),
		'0:600',
	);
	const inspect = JSON.parse(run(['inspect', name]))[0];
	assert.deepEqual(inspect.HostConfig.PortBindings ?? {}, {});
	const child = spawn(realEngine, [
		'exec',
		'-i',
		'-u',
		'root',
		name,
		'terminay-init',
		'--tunnel',
		'5901',
	]);
	t.after(() => child.kill('SIGKILL'));
	const [banner] = await once(child.stdout, 'data');
	assert.match(banner.toString(), /^RFB 003\.008/);
	child.kill('SIGKILL');
	await once(child, 'close');
});

test('4.4 shipped init has no polling sleeps or published desktop port', async () => {
	assert.doesNotMatch(await readFile(script, 'utf8'), /time\.sleep/);
	assert.doesNotMatch(
		await readFile(
			new URL('../../../docker/terminay-bot/Dockerfile', import.meta.url),
			'utf8',
		),
		/^EXPOSE/m,
	);
});

// @covers bot-container-engine: Browser lifecycle follows explicit user intent
// @covers bot-desktop: Browser profile and downloads are persistent and shared
test('browser opens once, remains closed, and launches only on validated URL requests', () => {
	python(`
import pathlib, subprocess, select, signal, socket
with tempfile.TemporaryDirectory() as d:
    control=socket.socket(socket.AF_UNIX)
    control.bind(d+'/events.sock')
    control.listen(4)
    control.settimeout(5)
    fake=pathlib.Path(d)/'chromium'
    fake.write_text('#!/usr/bin/env python3\\nimport socket,os,sys\\ns=socket.socket(socket.AF_UNIX)\\ns.connect(os.environ["BROWSER_TEST_EVENTS"])\\ns.sendall((sys.argv[-1]+"\\\\n").encode())\\ns.recv(1)\\n')
    fake.chmod(0o755)
    profile=pathlib.Path(d)/'.config/chromium'
    profile.mkdir(parents=True)
    (profile/'Preferences').write_text('keep me')
    for name in ('SingletonLock','SingletonSocket','SingletonCookie'):
        (profile/name).symlink_to('old-container-548')
    env=dict(os.environ,PATH=d+':'+os.environ['PATH'],HOME=d,BROWSER_TEST_EVENTS=d+'/events.sock')
    launcher=os.path.join(os.path.dirname(m.__file__),'terminay-browser')
    code="import importlib.machinery; m=importlib.machinery.SourceFileLoader('browser',"+repr(launcher)+").load_module(); m.SOCKET="+repr(d+'/browser.sock')+"; m.serve()"
    p=subprocess.Popen(['python3','-c',code],env=env,start_new_session=True)
    def request(value):
        with socket.socket(socket.AF_UNIX) as client:
            client.settimeout(5)
            client.connect(d+'/browser.sock')
            client.sendall((json.dumps({'url':value})+'\\n').encode())
            client.shutdown(socket.SHUT_WR)
            return client.recv(1024)
    try:
        browser,_=control.accept()
        assert browser.recv(1024)==b'about:blank\\n'
        assert not any(os.path.lexists(profile/name) for name in ('SingletonLock','SingletonSocket','SingletonCookie'))
        assert (profile/'Preferences').read_text()=='keep me'
        browser.sendall(b'x')
        browser.close()
        assert not select.select([control],[],[],0.3)[0], 'closed browser was reopened automatically'
        for bad in ['file:///etc/passwd','--no-sandbox','javascript:alert(1)','https://example.com/\\n','https://'+('a'*9000)]:
            assert request(bad)==b'refused\\n'
        assert not select.select([control],[],[],0)[0]
        assert request('https://example.com/')==b'accepted\\n'
        browser,_=control.accept()
        assert browser.recv(1024)==b'https://example.com/\\n'
        browser.sendall(b'x')
        browser.close()
        assert not select.select([control],[],[],0.3)[0]
    finally:
        os.killpg(p.pid,signal.SIGTERM)
        p.wait(timeout=5)
        control.close()
`);
});

// @covers bot-environment: A container starts again after an abrupt stop
test('a container killed abruptly starts its desktop services again', () => {
	python(`
import pathlib, subprocess, select, signal, socket
with tempfile.TemporaryDirectory() as d:
    # Everything init and the browser keep in /tmp lives in d instead.
    moved=lambda path: d+path[4:] if str(path).startswith('/tmp/') and not str(path).startswith(d) else path
    real_unlink=os.unlink
    m.os.unlink=lambda path, *args, **kwargs: real_unlink(moved(path), *args, **kwargs)
    m.RUN=d+'/run'
    m.FIFO=m.RUN+'/bootstrap.fifo'
    m.READY=m.RUN+'/ready'
    m.VNC_DIR=m.RUN+'/vnc'
    m.SESSIONS=m.RUN+'/sessions'
    control=socket.socket(socket.AF_UNIX)
    control.bind(d+'/events.sock')
    control.listen(4)
    fake=pathlib.Path(d)/'chromium'
    fake.write_text('#!/usr/bin/env python3\\nimport socket,os\\ns=socket.socket(socket.AF_UNIX)\\ns.connect(os.environ["BROWSER_TEST_EVENTS"])\\n')
    fake.chmod(0o755)
    env=dict(os.environ,PATH=d+':'+os.environ['PATH'],HOME=d,BROWSER_TEST_EVENTS=d+'/events.sock')
    launcher=os.path.join(os.path.dirname(m.__file__),'terminay-browser')
    endpoint=moved('/tmp/terminay-browser.sock')
    code="import importlib.machinery; m=importlib.machinery.SourceFileLoader('browser',"+repr(launcher)+").load_module(); m.SOCKET="+repr(endpoint)+"; m.serve()"
    def start_browser():
        # Warnings off: anything on stderr before it listens reads as a failure.
        p=subprocess.Popen(['python3','-W','ignore','-c',code],env=env,start_new_session=True,stderr=subprocess.PIPE)
        # The fake browser connects once the service is listening.
        ready,_,_=select.select([control,p.stderr],[],[],10)
        if control not in ready:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
            raise AssertionError('browser service did not start: '+p.communicate()[1].decode())
        control.accept()[0].close()
        return p
    def kill(p):
        os.killpg(p.pid,signal.SIGKILL)
        p.communicate(timeout=5)
    m.prepare_dirs()
    kill(start_browser())
    # What SIGKILL or power loss leaves on the container's disk.
    assert os.path.exists(endpoint)
    os.mkdir(d+'/.X11-unix')
    os.mkdir(m.RUN+'/desktop')
    left=[moved(path) for path in ('/tmp/.X11-unix/X1','/tmp/.X1-lock','/tmp/terminay-app.sock',m.RUN+'/desktop/bus')]
    for path in left:
        pathlib.Path(path).touch()
    m.prepare_dirs()
    kill(start_browser())
    assert not any(os.path.exists(path) for path in left), left
    control.close()
`);
});

// Runs without server build output, alongside init/browser helper tests.
// @covers bot-container-engine: Desktop applications belong to the bot desktop
test('desktop application launcher validates requests and owns app lifetimes', () => {
	const result = spawnSync(
		'python3',
		[
			new URL('../../../docker/terminay-bot/test_apps.py', import.meta.url)
				.pathname,
		],
		{ encoding: 'utf8' },
	);
	assert.equal(result.status, 0, result.stderr);
});

test('desktop apps survive supervised session closure and end with their disposable container', {
	skip: !process.env.TERMINAY_BOT_APP_TEST_IMAGE,
	timeout: 90000,
}, (t) => {
	const name = `terminay-app-lifetime-${process.pid}`;
	const run = (args, options = {}) => {
		const result = spawnSync('docker', args, {
			encoding: 'utf8',
			timeout: 45000,
			...options,
		});
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	};
	t.after(() => spawnSync('docker', ['rm', '-f', name], { timeout: 10000 }));
	const socket = process.env.TERMINAY_BOT_APP_ENGINE_SOCKET;
	run([
		'run',
		'-d',
		'--pull',
		'never',
		'--name',
		name,
		'--network',
		'none',
		'--shm-size',
		'512m',
		'--security-opt',
		'label=disable',
		...(socket ? ['-v', `${socket}:/run/terminay-engine/engine.sock`] : []),
		process.env.TERMINAY_BOT_APP_TEST_IMAGE,
	]);
	run(['exec', '-i', '-u', 'root', name, 'terminay-init', '--bootstrap'], {
		input: JSON.stringify({
			botId: 'appverify001',
			serverId: 'app-lifetime-test',
			vncPassword: 'test-only-password',
			vncViewPassword: 'view-only-password',
		}),
	});
	assert.equal(
		run(['exec', name, 'stat', '-c', '%U:%a', '/tmp/terminay-app.sock']),
		'bot:600',
	);
	const inspect = JSON.parse(run(['inspect', name]))[0];
	assert.deepEqual(inspect.HostConfig.PortBindings ?? {}, {});
	const result = run(['exec', '-i', '-u', 'root', name, 'python3', '-'], {
		input: spawnSync(
			'cat',
			[
				new URL(
					'../../../docker/terminay-bot/test_app_lifetime.py',
					import.meta.url,
				).pathname,
			],
			{ encoding: 'utf8' },
		).stdout,
	});
	assert.equal(result.split('\n').length, 5);
	for (const line of result.split('\n')) {
		const event = JSON.parse(line);
		assert.equal(event.sessionCommandEnded, true);
		assert.equal(event.desktopAppSurvived, true);
	}
	// Supervised commands never auto-launch a session bus that escapes their group.
	run(
		[
			'exec',
			'-i',
			'-u',
			'root',
			'-e',
			'TERMINAY_BOT_CONTAINER_TEST=1',
			name,
			'python3',
			'-B',
			'-',
		],
		{
			input: spawnSync(
				'cat',
				[
					new URL(
						'../../../docker/terminay-bot/test_desktop_bus.py',
						import.meta.url,
					).pathname,
				],
				{ encoding: 'utf8' },
			).stdout,
		},
	);
	assert.match(
		run(['exec', '-u', 'root', name, 'cat', '/run/terminay/desktop/bus']),
		/^unix:path=\/tmp\/dbus-/,
	);
	// Keep an app open at shutdown, rather than merely stopping an idle service.
	run(['exec', '-u', 'bot', name, 'terminay-app', 'launch', 'xclock']);
	run(['exec', name, 'pidof', 'xclock']);
	run(['stop', '--time', '10', name]);
	assert.equal(JSON.parse(run(['inspect', name]))[0].State.Running, false);
	assert.notEqual(
		spawnSync('docker', ['top', name], { encoding: 'utf8' }).status,
		0,
	);
});

test('a refused browser sandbox is named in the browser log, and the sandbox stays on', () => {
	python(`
launcher=os.path.join(os.path.dirname(m.__file__),'terminay-browser')
b=importlib.machinery.SourceFileLoader('browser',launcher).load_module()
note=b.sandbox_refused_note({'TERMINAY_BROWSER_SANDBOX':'userns-refused-no-profile'})
assert 'user namespaces' in note and 'terminay-bot AppArmor profile' in note, note
assert 'sudo terminay daemon upgrade' in note, note
assert b.sandbox_refused_note({}) is None
assert b.sandbox_refused_note({'TERMINAY_BROWSER_SANDBOX':'other'}) is None
assert '--no-sandbox' not in open(launcher).read()
assert 'browser_env["TERMINAY_BROWSER_SANDBOX"]' in open(m.__file__).read()
`);
});

const memoryLinkSetup = `
import atexit, errno, shutil
NATIVE='.claude/projects/-home-bot/memory'
_real_mkdtemp=tempfile.mkdtemp
def _mkdtemp():
    d=_real_mkdtemp()
    atexit.register(shutil.rmtree, d, True)
    return d
tempfile.mkdtemp=_mkdtemp
def home():
    d=tempfile.mkdtemp()
    m.HOME=d
    m.bot_ids=lambda: (os.getuid(), os.getgid())
    m.os.setgroups=lambda _: None
    return d
def native(d):
    return os.path.join(d, NATIVE)
def link(d):
    out=io.StringIO()
    stdout=sys.stdout
    sys.stdout=out
    try:
        m.main_memory_link(NATIVE)
    finally:
        sys.stdout=stdout
    return out.getvalue().strip()
`;

test('memory link: missing, already linked, empty directory and a directory of files', () => {
	python(`${memoryLinkSetup}
d=home()
assert link(d)=='linked'
assert os.readlink(native(d))==d+'/memories'
assert stat.S_IMODE(os.stat(d+'/.claude/projects').st_mode)==0o700
assert os.path.isdir(d+'/memories')
assert link(d)=='unchanged'
# An empty folder left by the agent is replaced.
d=home()
os.makedirs(native(d))
assert link(d)=='linked' and os.path.islink(native(d))
# Files are moved in without overwriting: MEMORY.md becomes MEMORY-1.md.
d=home()
os.makedirs(native(d)); os.makedirs(d+'/memories')
open(native(d)+'/MEMORY.md','w').write('agent index')
open(native(d)+'/notes.md','w').write('agent notes')
open(native(d)+'/plain','w').write('no extension')
open(d+'/memories/MEMORY.md','w').write('bot index')
open(d+'/memories/plain','w').write('kept')
assert link(d)=='linked'
assert open(d+'/memories/MEMORY.md').read()=='bot index'
assert open(d+'/memories/MEMORY-1.md').read()=='agent index'
assert open(d+'/memories/notes.md').read()=='agent notes'
assert open(d+'/memories/plain').read()=='kept'
assert open(d+'/memories/plain-1').read()=='no extension'
assert os.readlink(native(d))==d+'/memories'
# The next suffix is tried when the first is taken too.
d=home()
os.makedirs(native(d)); os.makedirs(d+'/memories')
for name in ('MEMORY.md','MEMORY-1.md'):
    open(d+'/memories/'+name,'w').write(name)
open(native(d)+'/MEMORY.md','w').write('agent')
assert link(d)=='linked'
assert open(d+'/memories/MEMORY-2.md').read()=='agent'
assert open(d+'/memories/MEMORY-1.md').read()=='MEMORY-1.md'
`);
});

// @covers bot-environment: Native memory location
test('memory link: other entries, a file, a foreign link and a linked parent are left alone', () => {
	python(`${memoryLinkSetup}
d=home()
os.makedirs(native(d)+'/nested')
open(native(d)+'/notes.md','w').write('x')
assert link(d)=='refused:other-entries'
assert os.path.isdir(native(d)+'/nested') and os.path.exists(native(d)+'/notes.md')
assert not os.path.exists(d+'/memories/notes.md')
d=home()
os.makedirs(native(d))
os.symlink('/etc/passwd', native(d)+'/passwd')
assert link(d)=='refused:other-entries'
assert os.path.islink(native(d)+'/passwd')
d=home()
os.makedirs(os.path.dirname(native(d)))
open(native(d),'w').write('file')
assert link(d)=='refused:not-a-directory' and open(native(d)).read()=='file'
d=home()
elsewhere=tempfile.mkdtemp()
os.makedirs(os.path.dirname(native(d)))
os.symlink(elsewhere, native(d))
assert link(d)=='refused:foreign-link' and os.readlink(native(d))==elsewhere
# A link in a parent component is never followed.
d=home()
os.makedirs(d+'/.claude')
os.symlink(elsewhere, d+'/.claude/projects')
assert link(d)=='refused:parent-not-a-directory'
assert os.listdir(elsewhere)==[]
# memories itself must be a real directory.
d=home()
os.symlink(elsewhere, d+'/memories')
assert link(d)=='refused:memories-not-a-directory'
assert os.listdir(elsewhere)==[]
for bad in ('', '/abs', 'a/../b', './a', 'memories/x', '.terminay/x', 'a//b'):
    try:
        m.link_memory(bad)
        raise AssertionError('accepted %r' % bad)
    except m.MemoryLinkRefused as e:
        assert str(e)=='invalid-path'
`);
});

test('memory link races: a link swapped in during the walk, and a destination created before the move', () => {
	python(`${memoryLinkSetup}
# The native folder is a directory when inspected, then swapped for a link.
d=home()
os.makedirs(native(d))
open(native(d)+'/notes.md','w').write('x')
elsewhere=tempfile.mkdtemp()
real_stat=m.os.stat
def swapping(path, *args, **kwargs):
    result=real_stat(path, *args, **kwargs)
    if path=='memory':
        shutil.rmtree(native(d))
        os.symlink(elsewhere, native(d))
    return result
m.os.stat=swapping
try:
    assert link(d)=='refused:changed'
finally:
    m.os.stat=real_stat
assert os.readlink(native(d))==elsewhere and os.listdir(elsewhere)==[]
# The agent writes memories/notes.md between the free-name check and the
# move: neither file is overwritten.
d=home()
os.makedirs(native(d)); os.makedirs(d+'/memories')
open(native(d)+'/notes.md','w').write('moved')
real_rename=m.rename_noreplace
def racing(src_fd, src, dst_fd, dst):
    if dst=='notes.md':
        fd=os.open('notes.md', os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o644, dir_fd=dst_fd)
        os.write(fd, b'agent'); os.close(fd)
    return real_rename(src_fd, src, dst_fd, dst)
m.rename_noreplace=racing
try:
    assert link(d)=='linked'
finally:
    m.rename_noreplace=real_rename
assert open(d+'/memories/notes.md').read()=='agent'
assert open(d+'/memories/notes-1.md').read()=='moved'
# Without renameat2, a hard link plus unlink still never replaces.
d=home()
os.makedirs(native(d)); os.makedirs(d+'/memories')
open(native(d)+'/notes.md','w').write('moved')
open(d+'/memories/notes.md','w').write('kept')
class NoRenameat2:
    def __init__(self, *a, **k): pass
m.ctypes.CDLL=NoRenameat2
assert link(d)=='linked'
assert open(d+'/memories/notes.md').read()=='kept'
assert open(d+'/memories/notes-1.md').read()=='moved'
`);
});
