import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { appendFileSync, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
// Docker-compatible API fixture. Container-side programs are simulated by the
// existing composed engine fixture; production never spawns an engine CLI.
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { extract } from 'tar';

/** The filter keys Docker's `GET /containers/json` accepts. */
const DOCKER_CONTAINER_FILTERS = new Set([
	'ancestor',
	'before',
	'expose',
	'exited',
	'health',
	'id',
	'isolation',
	'is-task',
	'label',
	'name',
	'network',
	'publish',
	'since',
	'status',
	'volume',
]);

export async function startBotSocketServer(root, options = {}) {
	await mkdir(root, { recursive: true });
	const directory = await mkdtemp(path.join(tmpdir(), 'bot-api-'));
	const socketPath = path.join(directory, 'engine.sock');
	const execs = new Map(),
		children = new Set(),
		sockets = new Set();
	const eventResponses = new Set();
	const emitEvent = (event) => {
		for (const response of eventResponses)
			response.write(`${JSON.stringify(event)}\n`);
	};
	const lifecycleEvent = (action, name, resource) => {
		if (!options.emitLifecycleEvents) return;
		const event = {
			Type: 'container',
			Action: action,
			Actor: {
				ID: name,
				Attributes: {
					...(resource?.Config?.Labels ?? resource?.Labels ?? {}),
					name,
				},
			},
		};
		appendFileSync(
			path.join(root, 'events.jsonl'),
			`${JSON.stringify(event)}\n`,
		);
		emitEvent(event);
	};
	const config = { kind: 'docker', ...options };
	const terminals = new Set();
	const calls = [],
		closed = new EventEmitter();
	const script = new URL('./bot-composed-engine.mjs', import.meta.url).pathname;
	const env = () => ({ ...process.env, TERMINAY_FAKE_BOT_ROOT: root });
	const file = (kind, name) =>
		path.join(root, `${kind}-${encodeURIComponent(name)}.json`);
	const read = async (kind, name) => {
		try {
			return JSON.parse(await readFile(file(kind, name), 'utf8'));
		} catch {
			return undefined;
		}
	};
	const put = (kind, name, value) =>
		writeFile(file(kind, name), JSON.stringify(value));
	const invoke = (args, input = '', extra = {}) =>
		new Promise((resolve, reject) => {
			const child = spawn(process.execPath, [script, ...args], {
				env: { ...env(), ...extra },
				stdio: ['pipe', 'pipe', 'pipe'],
			});
			children.add(child);
			closed.emit('changed');
			const chunks = [];
			let stderr = '';
			child.stdout.on('data', (c) => chunks.push(c));
			child.stderr.on('data', (c) => (stderr += c));
			child.on('error', reject);
			child.once('close', (code) => {
				children.delete(child);
				closed.emit('changed');
				resolve({ code, text: Buffer.concat(chunks).toString(), stderr });
			});
			// A command that exits without reading its input closes this pipe. Its
			// exit code is the result, reported by `close` above.
			child.stdin.on('error', () => {});
			child.stdin.end(input);
		});
	// Engine state lives in the socket fixture. Record operations in the same
	// form as the child fixture still used for container-side programs.
	const record = (args) =>
		appendFileSync(
			path.join(root, 'calls.jsonl'),
			`${JSON.stringify({ args, keyPresent: Boolean(process.env.FAKE_KEY) })}\n`,
		);
	const remove = (kind, name, force = false) => {
		record([kind, 'rm', ...(force ? ['-f'] : []), name]);
		return rm(file(kind, name), { force: true });
	};
	const listContainers = async (args) => {
		record(args);
		const labels = args
			.filter((_, i) => args[i - 1] === '--filter')
			.filter((filter) => /^label!?=/u.test(filter));
		const containers = [];
		for (const name of (await readdir(root)).sort()) {
			if (!name.startsWith('container-')) continue;
			const text = await readFile(path.join(root, name), 'utf8').catch(() => '');
			// Removed, or being written, since the directory was read.
			if (text === '') continue;
			const container = JSON.parse(text);
			const has = container.Config.Labels;
			if (args.includes('-q') && !container.State.Running) continue;
			const matches = labels.every((filter) => {
				if (filter.startsWith('label!=')) return !(filter.slice(7) in has);
				const label = filter.slice(6);
				const at = label.indexOf('=');
				return at < 0
					? label in has
					: has[label.slice(0, at)] === label.slice(at + 1);
			});
			if (matches)
				containers.push({ Id: container.Id ?? container.Name, Labels: has });
		}
		return containers;
	};
	const frame = (bytes, stderr = false) => {
		const header = Buffer.alloc(8);
		header[0] = stderr ? 2 : 1;
		header.writeUInt32BE(bytes.length, 4);
		return Buffer.concat([header, bytes]);
	};
	const route = (req) => {
		const url = new URL(req.url, 'http://local');
		return {
			url,
			parts: url.pathname
				.replace(/^\/v[\d.]+/, '')
				.split('/')
				.filter(Boolean)
				.map(decodeURIComponent),
		};
	};
	const body = async (req) => {
		const chunks = [];
		for await (const c of req) chunks.push(c);
		return Buffer.concat(chunks);
	};
	const server = createServer(async (req, res) => {
		try {
			const { url, parts: p } = route(req);
			const bytes = await body(req);
			const b = bytes.length && p[0] !== 'build' ? JSON.parse(bytes) : {};
			calls.push({
				method: req.method,
				path: url.pathname,
				query: Object.fromEntries(url.searchParams),
				body: b,
			});
			const send = (v, status = 200) => {
				res.writeHead(status, { 'Content-Type': 'application/json' });
				res.end(v === undefined ? '' : JSON.stringify(v));
			};
			if (config.down || (await read('engine-state', 'down')))
				return send({}, 503);
			if (p[0] === 'version')
				return send({
					ApiVersion: config.apiVersion ?? '1.44',
					MinAPIVersion: '1.24',
					Components: [
						{ Name: config.kind === 'podman' ? 'Podman Engine' : 'Engine' },
					],
				});
			if (p[0] === 'info') {
				// An `info-delay` file (milliseconds) slows the engine's answer,
				// so a client can be seen before its first status arrives. Taking
				// the file away lets the answer go.
				try {
					const delay = Number(
						await readFile(path.join(root, 'info-delay'), 'utf8'),
					);
					if (Number.isFinite(delay) && delay > 0)
						for (
							const end = Date.now() + Math.min(delay, 30000);
							Date.now() < end && existsSync(path.join(root, 'info-delay'));

						)
							await new Promise((resolve) => setTimeout(resolve, 50));
				} catch {}
				try {
					await readFile(path.join(root, 'engine-down'));
					return send({}, 503);
				} catch {}
				return send({
					ID: config.randomID ? randomUUID() : 'fake-bot-engine',
					SecurityOptions:
						config.rootless && config.kind === 'docker' ? ['rootless'] : [],
				});
			}
			if (p[0] === 'libpod' && p[1] === 'info')
				return send({
					host: {
						security: { rootless: config.rootless ?? false },
						hostname: 'localhost.localdomain',
						cgroupVersion: 'v2',
						cgroupControllers: config.controllers ?? ['cpu', 'memory', 'pids'],
						remoteSocket: { path: 'unix:///run/podman/podman.sock' },
					},
				});
			if (p[0] === 'events') {
				res.writeHead(200, { 'Content-Type': 'application/json' });
				res.flushHeaders();
				eventResponses.add(res);
				res.once('close', () => eventResponses.delete(res));
				return;
			}
			if (p[0] === 'build') {
				const build = await mkdtemp(path.join(directory, 'build-'));
				const archive = path.join(build, 'context.tar');
				await writeFile(archive, bytes);
				await extract({ file: archive, cwd: build });
				const args = ['build', '--tag', url.searchParams.get('t'), build];
				res.setHeader('Content-Type', 'application/json');
				res.write(
					`${JSON.stringify({
						stream:
							'Step 1/3 : FROM public-base\n ---> Using cache\nStep 2/3 : RUN install creative applications\n',
					})}\n`,
				);
				const hold = path.join(root, 'build-hold');
				const deadline = Date.now() + 30_000;
				while (!res.destroyed && existsSync(hold) && Date.now() < deadline)
					await new Promise((resolve) => setTimeout(resolve, 25));
				if (res.destroyed || existsSync(hold)) {
					res.destroy();
					await rm(build, { recursive: true, force: true });
					return;
				}
				let fail = false;
				try {
					const delay = Number(
						await readFile(path.join(root, 'build-delay'), 'utf8'),
					);
					if (Number.isFinite(delay) && delay > 0)
						await new Promise((resolve) =>
							setTimeout(resolve, Math.min(delay, 10000)),
						);
				} catch {}
				try {
					await readFile(path.join(root, 'build-fail'));
					fail = true;
				} catch {}
				const result = await invoke(args, '', {
					...(fail ? { TERMINAY_FAKE_BUILD_FAIL: '1' } : {}),
					...(['1', 'true'].includes(url.searchParams.get('nocache'))
						? { TERMINAY_FAKE_BUILD_NOCACHE: '1' }
						: {}),
					...(['1', 'true'].includes(url.searchParams.get('pull'))
						? { TERMINAY_FAKE_BUILD_PULL: '1' }
						: {}),
				});

				res.end(
					`${JSON.stringify(
						result.code
							? { errorDetail: { message: 'fixture build failed' } }
							: { stream: result.text },
					)}\n`,
				);
				await rm(build, { recursive: true, force: true });
				return;
			}
			if (p[0] === 'containers' && p[1] === 'create') {
				const name = url.searchParams.get('name') || `helper-${randomUUID()}`;
				const image = b.Image ? await read('image', b.Image) : undefined;
				const resource = {
					Id: name,
					Name: name,
					// Like Docker, a container records the ID of the image it was
					// made from, never the tag.
					...(image?.Id ? { Image: image.Id } : {}),
					Labels: b.Labels ?? {},
					Config: { ...b, Labels: b.Labels ?? {} },
					HostConfig: b.HostConfig,
					State: { Running: false, Status: 'created', ExitCode: 0 },
				};
				await put('container', name, resource);
				lifecycleEvent('create', name, resource);
				await writeFile(
					path.join(root, 'calls.jsonl'),
					`${JSON.stringify({
						args: [
							'container',
							'create',
							'--name',
							name,
							...Object.entries(b.Labels ?? {}).flatMap(([k, v]) => [
								'--label',
								`${k}=${v}`,
							]),
						],
					})}\n`,
					{ flag: 'a' },
				);
				return send({ Id: name }, 201);
			}
			if (p[0] === 'exec' && p[2] === 'json')
				return send({
					ExitCode: execs.get(p[1])?.exitCode ?? 0,
					Running: execs.get(p[1])?.running ?? false,
				});
			if (p[0] === 'exec' && p[2] === 'resize') return send(undefined);
			if (p[0] === 'containers' && p[2] === 'exec') {
				const id = randomUUID();
				execs.set(id, { ...b, container: p[1], exitCode: 0, running: false });
				return send({ Id: id }, 201);
			}
			if (p[0] === 'containers' && p[1] === 'json') {
				const filters = JSON.parse(url.searchParams.get('filters') ?? '{}');
				// Docker answers any other filter key with 400 (Podman accepts more,
				// such as `label!`), so the fake is as strict as the stricter engine.
				const unsupported = Object.keys(filters).filter(
					(key) => !DOCKER_CONTAINER_FILTERS.has(key),
				);
				if (unsupported.length)
					return send({ message: `invalid filter '${unsupported[0]}'` }, 400);
				const args = [
					'container',
					'ls',
					url.searchParams.get('all') === 'true' ? '-aq' : '-q',
					...Object.entries(filters).flatMap(([key, values]) =>
						values.flatMap((value) => ['--filter', `${key}=${value}`]),
					),
				];
				return send(await listContainers(args));
			}
			if (
				p[0] === 'containers' &&
				['start', 'stop', 'restart'].includes(p[2])
			) {
				const [, name, action] = p;
				record(['container', action, name]);
				const container = await read('container', name);
				if (container) {
					const running = action !== 'stop';
					container.State = {
						Running: running,
						Status: running ? 'running' : 'exited',
						ExitCode: 0,
					};
					await put('container', name, container);
				}
				lifecycleEvent(action, name, container);
				return send(undefined, 204);
			}
			if (p[0] === 'containers' && p[2] === 'wait') {
				const running = execs.get(`attach:${p[1]}`);
				if (running?.done) await running.done;
				return send({ StatusCode: running?.exitCode ?? 0 });
			}
			if (p[0] === 'containers' && p[2] === 'stats')
				return send({ cpu_stats: {}, memory_stats: { usage: 0 } });
			if (p[0] === 'containers' && p[2] === 'logs') {
				const result = await invoke(['logs', p[1]]);
				res.setHeader('Content-Type', 'application/vnd.docker.raw-stream');
				return res.end(frame(Buffer.from(result.text)));
			}
			if (p[0] === 'images' && p[2] === 'tag') {
				const tag = `${url.searchParams.get('repo')}:${url.searchParams.get('tag')}`;
				record(['image', 'tag', p[1], tag]);
				const image = await read('image', p[1]);
				if (image) await put('image', tag, image);
				return send(undefined, 201);
			}
			const kind = {
				containers: 'container',
				volumes: 'volume',
				networks: 'network',
				images: 'image',
			}[p[0]];
			if (kind && p[1] === 'create') {
				if (kind === 'volume' && config.volumeCreateError)
					return send({ message: 'volume create failed' }, 500);
				let resource = await read(kind, b.Name);
				if (!resource) {
					resource = { Id: b.Name, Name: b.Name, Labels: b.Labels ?? {} };
					await put(kind, b.Name, resource);
				}
				return send(resource, 201);
			}
			if (kind && req.method === 'GET') {
				if (kind === 'image' && config.imageError) return send({}, 500);
				const resource = await read(kind, p[1]);
				return send(
					resource ?? { message: 'image not known' },
					resource ? 200 : 404,
				);
			}
			if (kind === 'image' && req.method === 'DELETE') {
				const image = await read('image', p[1]);
				if (!image) return send({ message: 'image not known' }, 404);
				// Without force, the engine refuses to remove an image that a
				// container, running or stopped, was made from.
				const { readdir } = await import('node:fs/promises');
				const entries = await readdir(root);
				// Removing one of several tags of an image only untags it.
				let tags = 0;
				for (const entry of entries)
					if (
						entry.startsWith('image-') &&
						JSON.parse(await readFile(path.join(root, entry), 'utf8'))?.Id ===
							image.Id
					)
						tags++;
				if (
					tags < 2 &&
					!['1', 'true'].includes(url.searchParams.get('force'))
				) {
					for (const entry of entries) {
						if (!entry.startsWith('container-')) continue;
						const c = JSON.parse(
							await readFile(path.join(root, entry), 'utf8'),
						);
						if (image.Id && c.Image === image.Id)
							return send(
								{
									message: `conflict: unable to remove repository reference "${p[1]}" (must force) - container ${c.Id} is using its referenced image`,
								},
								409,
							);
					}
				}
				await remove('image', p[1]);
				return send([{ Untagged: p[1] }], 200);
			}
			if (kind && req.method === 'DELETE') {
				const resource =
					kind === 'container' ? await read(kind, p[1]) : undefined;
				await remove(kind, p[1], true);
				// `helper-rm-race`: like Docker for a `--rm` helper whose process
				// just ended, refuse the forced removal with 409 because the
				// engine's own removal is under way, and report it shortly after.
				const racing =
					kind === 'container' &&
					p[1].startsWith('terminay-files-') &&
					(await readFile(path.join(root, 'helper-rm-race')).then(
						() => true,
						() => false,
					));
				if (racing) {
					setTimeout(() => lifecycleEvent('destroy', p[1], resource), 50);
					return send(
						{ message: `removal of container ${p[1]} is already in progress` },
						409,
					);
				}
				if (kind === 'container') lifecycleEvent('destroy', p[1], resource);
				return send(undefined, 204);
			}
			send({ message: 'unsupported fixture route' }, 404);
		} catch (e) {
			res.writeHead(500);
			res.end(JSON.stringify({ message: String(e) }));
		}
	});
	server.on('connection', (s) => {
		sockets.add(s);
		s.once('close', () => sockets.delete(s));
	});
	server.on('upgrade', async (req, socket, head) => {
		// The client can hang up at any point here, as Stop does mid-turn, and an
		// unhandled write error would end the test's worker.
		socket.on('error', () => {});
		try {
			const { parts: p } = route(req);
			let bytes = head;
			const length = Number(req.headers['content-length'] ?? 0);
			while (bytes.length < length) {
				const [c] = await new Promise((resolve) =>
					socket.once('data', (...a) => resolve(a)),
				);
				bytes = Buffer.concat([bytes, c]);
			}
			const spec =
				p[0] === 'exec' ? execs.get(p[1]) : await read('container', p[1]);
			if (!spec) {
				socket.end('HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n');
				return;
			}
			socket.write(
				'HTTP/1.1 101 UPGRADED\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n',
			);
			if (
				p[0] === 'exec' &&
				spec.Cmd?.[0] === '/usr/local/bin/terminay-bot-mcp' &&
				spec.Cmd?.[1] === '--check-runtime' &&
				(await read('mcp-state', 'denied'))
			) {
				spec.running = false;
				// The adapter's lasting-problem status (sysexits EX_UNAVAILABLE).
				spec.exitCode = 69;
				socket.end(
					frame(
						Buffer.from('terminay-bot-mcp: runtime socket permission denied\n'),
						true,
					),
				);
				return;
			}
			const tty = spec.Tty ?? false;
			let args,
				extra = {};
			if (p[0] === 'exec') {
				extra = Object.fromEntries(
					(spec.Env ?? []).map((e) => {
						const n = e.indexOf('=');
						return [e.slice(0, n), e.slice(n + 1)];
					}),
				);
				if (await read('mcp-state', 'silent'))
					extra.FAKE_MCP_DISCONNECTED = '1';
				args = ['exec', spec.container, ...spec.Cmd];
			} else {
				const config = spec.Config;
				lifecycleEvent('init', p[1], spec);
				lifecycleEvent('attach', p[1], spec);
				args = [
					'run',
					'--entrypoint',
					...(config.Entrypoint ?? []),
					config.Image,
					...(config.Cmd ?? []),
				];
			}
			const child = spawn(process.execPath, [script, ...args], {
				env: { ...env(), ...extra },
				stdio: ['pipe', 'pipe', 'pipe'],
			});
			children.add(child);
			closed.emit('changed');
			if (p[0] === 'exec' && /^(shell|signin)-/.test(spec.Cmd?.[1] ?? '')) {
				terminals.add(child);
				closed.emit('changed');
				child.once('close', () => {
					terminals.delete(child);
					closed.emit('changed');
				});
			}
			const record = p[0] === 'exec' ? spec : { exitCode: 0 };
			record.running = true;
			record.done = new Promise((resolve) =>
				child.once('close', (code) => {
					record.running = false;
					record.exitCode = code ?? 1;
					resolve();
				}),
			);
			if (p[0] !== 'exec') execs.set(`attach:${p[1]}`, record);
			socket.pipe(child.stdin);
			child.stdin.on('error', () => {});
			child.stdout.on('data', (c) => socket.write(tty ? c : frame(c)));
			child.stderr.on('data', (c) => socket.write(tty ? c : frame(c, true)));
			child.once('close', () => {
				if (p[0] !== 'exec') lifecycleEvent('die', p[1], spec);
				children.delete(child);
				closed.emit('changed');
				socket.end();
			});
			socket.once('close', () => child.kill('SIGKILL'));
		} catch {
			socket.destroy();
		}
	});
	await new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(socketPath, resolve);
	});
	return {
		socketPath,
		emitEvent,
		config,
		calls,
		root,
		read,
		put,
		children,
		closed,
		terminals,
		/** Each exec created: its command and environment. */
		execs,
		async close() {
			for (const s of sockets) s.destroy();
			for (const c of children) c.kill('SIGKILL');
			await new Promise((r) => server.close(r));
			await rm(directory, { recursive: true, force: true });
		},
	};
}
