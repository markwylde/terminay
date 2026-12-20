import * as fs from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path';
import { isHolderSessionId } from '../sessionHolder/paths.js';

/**
 * Keeping the server apart from the work it hosts (ADR-0194).
 *
 * Under systemd with `Delegate=` and `DelegateSubgroup=server`, the service's
 * cgroup v2 subtree belongs to the service user, and the server lays it out:
 *
 *   <service>/server                   the server                 weight 1000, memory.min
 *   <service>/holders                  session holders            weight 1000, memory.min
 *   <service>/adopted                  found in <service> at start   removed once empty
 *   <service>/workload                 everything else            weight 100, memory.high
 *   <service>/workload/sessions/<id>   one terminal's processes
 *   <service>/workload/strays          found in holders/ at start    removed once empty
 *   <service>/workload/extensions      extension hosts
 *   <service>/workload/desktop         the server-desktop holder
 *
 * The kernel honours `memory.min` against the rest of the host only when every
 * group above grants some too. The installer does that (ADR-0223). It is not
 * `memory.low`, which the kernel ignores once nothing else can be reclaimed:
 * on a host without swap, that is exactly when the server needs it.
 *
 * Independently of that, a server protected from the out-of-memory killer
 * hands no protection on: everything but its session holders runs at 0.
 *
 * Everything here is best-effort. Without a delegated group, or when a write
 * fails, terminals open exactly as they would without it.
 */

export const SERVICE_CGROUP_LEAVES = Object.freeze({
	server: 'server',
	holders: 'holders',
	adopted: 'adopted',
	workload: 'workload',
	sessions: 'sessions',
	extensions: 'extensions',
	desktop: 'desktop',
	strays: 'strays',
});

export type WorkloadGroupName = 'extensions' | 'desktop';

export const SESSIONS_MEMORY_HIGH_ENV = 'TERMINAY_SESSIONS_MEMORY_HIGH';
export const CORE_CPU_WEIGHT = 1000;
export const WORKLOAD_CPU_WEIGHT = 100;
export const DEFAULT_WORKLOAD_MEMORY_HIGH_PERCENT = 80;
/** IO weight of the server and holders; the workload keeps the kernel's 100. */
export const CORE_IO_WEIGHT = 1000;
/** Reserved memory: a share of what is available, up to a cap (ADR-0223). */
const SERVER_MEMORY_MIN = { percent: 10, max: 2 * 1024 ** 3 } as const;
const HOLDERS_MEMORY_MIN = { percent: 5, max: 512 * 1024 ** 2 } as const;
const CONTROLLERS = ['cpu', 'memory', 'pids'] as const;
/** blk-iocost's weight and BFQ's. A kernel can have both; each serves its own disks. */
const IO_WEIGHT_FILES = ['io.weight', 'io.bfq.weight'] as const;
/** The file every release starts a session holder from, as `node <entry>`. */
const SESSION_HOLDER_ENTRY = 'sessionHolderEntry.js';
const ADOPTION_PASSES = 5;
const SWEEP_MIN_AGE_MS = 60_000;
/** Names the kernel uses for control files: never a session's group. */
const CONTROL_FILE_NAME =
	/^(?:cgroup|cpu|cpuset|io|memory|pids|hugetlb|rdma|misc)\./u;

/** The filesystem calls this module makes, so tests can point it anywhere. */
export interface ServiceCgroupFs {
	readFile(path: string): string;
	writeFile(path: string, data: string): void;
	mkdir(path: string): void;
	rmdir(path: string): void;
	readdir(path: string): string[];
	exists(path: string): boolean;
	writable(path: string): boolean;
	executable(path: string): boolean;
	/** Milliseconds since the epoch the path last changed, if it exists. */
	changedAt(path: string): number | undefined;
}

export interface ServiceCgroupHost {
	readonly platform: NodeJS.Platform;
	/** Where cgroup2 is mounted. */
	readonly mount: string;
	/** `/proc`, for `self/cgroup`, `meminfo` and `<pid>/oom_score_adj`. */
	readonly proc: string;
	/** The shell that runs the session wrapper. */
	readonly sh: string;
	readonly pid: number;
	readonly fs: ServiceCgroupFs;
}

export const nodeServiceCgroupFs: ServiceCgroupFs = {
	readFile: (path) => fs.readFileSync(path, 'utf8'),
	writeFile: (path, data) => fs.writeFileSync(path, data),
	mkdir: (path) => {
		try {
			fs.mkdirSync(path);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
		}
	},
	rmdir: (path) => fs.rmdirSync(path),
	readdir: (path) => fs.readdirSync(path),
	exists: (path) => fs.existsSync(path),
	writable: (path) => {
		try {
			fs.accessSync(path, fs.constants.W_OK);
			return true;
		} catch {
			return false;
		}
	},
	executable: (path) => {
		try {
			fs.accessSync(path, fs.constants.X_OK);
			return fs.statSync(path).isFile();
		} catch {
			return false;
		}
	},
	changedAt: (path) => {
		try {
			return (fs.statSync(path) as unknown as { readonly mtimeMs: number })
				.mtimeMs;
		} catch {
			return undefined;
		}
	},
};

export function defaultServiceCgroupHost(): ServiceCgroupHost {
	return {
		platform: process.platform,
		mount: '/sys/fs/cgroup',
		proc: '/proc',
		sh: '/bin/sh',
		pid: process.pid,
		fs: nodeServiceCgroupFs,
	};
}

// ---------------------------------------------------------------------------
// Out-of-memory score

/** This process's `oom_score_adj`, or undefined off Linux or when unreadable. */
export function ownOomScore(
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): number | undefined {
	if (host.platform !== 'linux') return undefined;
	try {
		const value = Number(
			host.fs.readFile(join(host.proc, 'self/oom_score_adj')).trim(),
		);
		return Number.isInteger(value) ? value : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Put a process back to an ordinary out-of-memory score. Children inherit the
 * server's protection; raising it needs no privilege. Never throws.
 */
export function resetOomScore(
	pid: number | undefined,
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): boolean {
	if (host.platform !== 'linux') return false;
	if (pid === undefined || !Number.isSafeInteger(pid) || pid <= 0) return false;
	try {
		host.fs.writeFile(join(host.proc, String(pid), 'oom_score_adj'), '0');
		return true;
	} catch {
		return false;
	}
}

/**
 * Put this process at an ordinary score before it starts anything, so all it
 * starts inherits 0. Lowering a raised score is allowed down to the floor it
 * inherited. Never throws.
 */
export function resetOwnOomScore(
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): boolean {
	if (host.platform !== 'linux') return false;
	if ((ownOomScore(host) ?? 0) === 0) return false;
	try {
		host.fs.writeFile(join(host.proc, 'self/oom_score_adj'), '0');
		return true;
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------------------
// Detection

export type ServiceCgroupDetection =
	| {
			readonly active: true;
			/** Absolute path of the service's own (delegated) group. */
			readonly root: string;
			/** Absolute path of this process's own group. */
			readonly self: string;
	  }
	| { readonly active: false; readonly reason: string };

/** This process's cgroup v2 path, relative to the mount, or undefined. */
export function ownCgroupPath(
	host: ServiceCgroupHost,
	pid: number | 'self' = 'self',
): string | undefined {
	let text: string;
	try {
		text = host.fs.readFile(join(host.proc, String(pid), 'cgroup'));
	} catch {
		return undefined;
	}
	// cgroup v2 is the single `0::<path>` line.
	const line = text.split('\n').find((entry) => entry.startsWith('0::'));
	if (line === undefined) return undefined;
	const path = line.slice(3).trim();
	return path.startsWith('/') ? path : undefined;
}

function inactive(reason: string): ServiceCgroupDetection {
	return { active: false, reason };
}

/**
 * Whether this process can use the layout: Linux, cgroup2, its own group a
 * leaf named one of `leaves` below a group whose membership and controllers
 * it may write, and a shell for the session wrapper.
 */
export function detectServiceCgroup(
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
	leaves: readonly string[] = [SERVICE_CGROUP_LEAVES.server],
): ServiceCgroupDetection {
	if (host.platform !== 'linux') return inactive('not Linux');
	if (!host.fs.exists(join(host.mount, 'cgroup.controllers')))
		return inactive('cgroup v2 is not mounted');
	const own = ownCgroupPath(host);
	if (own === undefined) return inactive('no cgroup v2 membership');
	if (!leaves.includes(basename(own)))
		return inactive(
			`its control group ${own} is not a delegated ${leaves.join(' or ')} subgroup`,
		);
	const parent = dirname(own);
	if (parent === '/' || parent === '.')
		return inactive(`its control group ${own} has no service group above it`);
	const root = join(host.mount, parent);
	for (const file of ['cgroup.procs', 'cgroup.subtree_control'])
		if (!host.fs.writable(join(root, file)))
			return inactive(`the service group ${parent} is not delegated to it`);
	if (!host.fs.executable(host.sh)) return inactive(`${host.sh} is missing`);
	return { active: true, root, self: join(host.mount, own) };
}

// ---------------------------------------------------------------------------
// The workload throttle

const UNITS: Readonly<Record<string, number>> = {
	'': 1,
	K: 1024,
	M: 1024 ** 2,
	G: 1024 ** 3,
	T: 1024 ** 4,
};

function invalidMemoryHigh(value: string): Error {
	return new Error(
		`${SESSIONS_MEMORY_HIGH_ENV}=${JSON.stringify(value)} is not valid: use a percentage of memory such as 70%, a size such as 8G (K, M, G or T), or max`,
	);
}

/**
 * The `memory.high` for `workload/`: `N%` of the memory available to the
 * service, a size, or `max`; unset means 80%. Throws on anything else. The
 * kernel rounds the value to a page.
 */
export function parseSessionsMemoryHigh(
	value: string | undefined,
	available: number,
): number | 'max' {
	const text = value?.trim() ?? '';
	const share = (percent: number) =>
		Math.max(1, Math.floor((available * percent) / 100));
	if (text === '') return share(DEFAULT_WORKLOAD_MEMORY_HIGH_PERCENT);
	if (text === 'max') return 'max';
	const percent = /^(\d{1,3}(?:\.\d+)?)%$/u.exec(text);
	if (percent !== null) {
		const amount = Number(percent[1]);
		if (!(amount > 0 && amount <= 100)) throw invalidMemoryHigh(text);
		return share(amount);
	}
	const size = /^(\d+)([KMGT]?)$/iu.exec(text);
	if (size !== null) {
		const bytes =
			Number(size[1]) * (UNITS[(size[2] ?? '').toUpperCase()] ?? Number.NaN);
		if (!Number.isSafeInteger(bytes) || bytes <= 0) throw invalidMemoryHigh(text);
		return bytes;
	}
	throw invalidMemoryHigh(text);
}

/** Total host memory from `/proc/meminfo`, in bytes. */
export function hostMemoryBytes(host: ServiceCgroupHost): number | undefined {
	try {
		const match = /^MemTotal:\s+(\d+)\s+kB$/mu.exec(
			host.fs.readFile(join(host.proc, 'meminfo')),
		);
		return match === null ? undefined : Number(match[1]) * 1024;
	} catch {
		return undefined;
	}
}

/** The tightest numeric `memory.max` from `group` up to the mount, if any. */
export function effectiveMemoryMax(
	host: ServiceCgroupHost,
	group: string,
): number | undefined {
	let limit: number | undefined;
	for (
		let current = group;
		current.startsWith(host.mount) && current !== host.mount;
		current = dirname(current)
	) {
		let text: string;
		try {
			text = host.fs.readFile(join(current, 'memory.max')).trim();
		} catch {
			continue;
		}
		if (/^\d+$/u.test(text)) {
			const value = Number(text);
			limit = limit === undefined ? value : Math.min(limit, value);
		}
	}
	return limit;
}

// ---------------------------------------------------------------------------
// The layout

export interface ServiceCgroupLayout {
	readonly root: string;
	readonly server: string;
	readonly holders: string;
	readonly adopted: string;
	readonly workload: string;
	readonly sessions: string;
	readonly extensions: string;
	readonly desktop: string;
	readonly strays: string;
}

export function layoutOf(root: string): ServiceCgroupLayout {
	const workload = join(root, SERVICE_CGROUP_LEAVES.workload);
	return {
		root,
		server: join(root, SERVICE_CGROUP_LEAVES.server),
		holders: join(root, SERVICE_CGROUP_LEAVES.holders),
		adopted: join(root, SERVICE_CGROUP_LEAVES.adopted),
		workload,
		sessions: join(workload, SERVICE_CGROUP_LEAVES.sessions),
		extensions: join(workload, SERVICE_CGROUP_LEAVES.extensions),
		desktop: join(workload, SERVICE_CGROUP_LEAVES.desktop),
		strays: join(workload, SERVICE_CGROUP_LEAVES.strays),
	};
}

export interface ServiceCgroupFailure {
	readonly path: string;
	readonly code: string;
	readonly message: string;
}

export interface PreparedServiceCgroups {
	readonly layout: ServiceCgroupLayout;
	/** PIDs moved from the service group itself into `adopted/`. */
	readonly adopted: readonly number[];
	/** PIDs still in the service group itself, which keep controllers off. */
	readonly unmovable: readonly number[];
	/** PIDs moved from `holders/` into `workload/strays/`. */
	readonly strays: readonly number[];
	/** Controllers enabled for the workload. */
	readonly controllers: readonly string[];
	readonly sessionsMemoryHigh: number | 'max';
	/** Whether the server's memory is protected against the rest of the host. */
	readonly memoryProtected: boolean;
	/** Writes that did not take. Each is logged; none stops the server. */
	readonly failures: readonly ServiceCgroupFailure[];
}

function failureOf(path: string, error: unknown): ServiceCgroupFailure {
	const code = (error as NodeJS.ErrnoException)?.code ?? 'ERROR';
	const message = error instanceof Error ? error.message : String(error);
	return { path, code, message };
}

function pidsIn(host: ServiceCgroupHost, group: string): number[] {
	try {
		return host.fs
			.readFile(join(group, 'cgroup.procs'))
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => /^\d+$/u.test(line))
			.map(Number);
	} catch {
		return [];
	}
}

function populated(host: ServiceCgroupHost, group: string): boolean {
	try {
		return /^populated 1$/mu.test(
			host.fs.readFile(join(group, 'cgroup.events')),
		);
	} catch {
		// Unknown: leave it.
		return true;
	}
}

function removeIfEmpty(host: ServiceCgroupHost, group: string): boolean {
	if (!host.fs.exists(group) || populated(host, group)) return false;
	try {
		host.fs.rmdir(group);
		return true;
	} catch {
		// A process arrived, or it is already gone.
		return false;
	}
}

function offered(host: ServiceCgroupHost, group: string): Set<string> {
	try {
		return new Set(
			host.fs.readFile(join(group, 'cgroup.controllers')).trim().split(/\s+/u),
		);
	} catch {
		return new Set();
	}
}

/** Whether every group from `group` up to, not including, the mount reserves memory. */
export function memoryProtectionGranted(
	host: ServiceCgroupHost,
	group: string,
): boolean {
	const grants = (current: string) => {
		try {
			const value = host.fs.readFile(join(current, 'memory.min')).trim();
			return value !== '' && value !== '0';
		} catch {
			return false;
		}
	};
	if (!group.startsWith(`${host.mount}/`)) return false;
	for (let current = group; current !== host.mount; current = dirname(current))
		if (!grants(current)) return false;
	return true;
}

/**
 * Whether a process in `holders/` does not belong there: positively something
 * other than `node <...>/sessionHolderEntry.js`. One that cannot be read is
 * not called a stray, because a holder moved by mistake would be drained.
 */
function isStray(host: ServiceCgroupHost, pid: number): boolean {
	let argv: string[];
	try {
		argv = host.fs
			.readFile(join(host.proc, String(pid), 'cmdline'))
			.replace(/\0$/u, '')
			.split('\0');
	} catch {
		return false;
	}
	const [runtime = '', entry = ''] = argv;
	if (runtime === '') return false;
	return !(
		argv.length === 2 &&
		basename(runtime).startsWith('node') &&
		basename(entry) === SESSION_HOLDER_ENTRY
	);
}

/** Take back a protection from the out-of-memory killer that `pid` inherited. */
function dropInheritedProtection(host: ServiceCgroupHost, pid: number): void {
	try {
		const score = host.fs.readFile(join(host.proc, String(pid), 'oom_score_adj'));
		// A raised score is the process's own choice, as browsers make for tabs.
		if (Number(score) < 0) resetOomScore(pid, host);
	} catch {
		// It has ended.
	}
}

/**
 * Build the layout under a delegated service group. Idempotent: on a restart
 * the groups already exist, possibly with live holders and terminals in them,
 * and only the values are applied again.
 *
 * In the service group itself only its membership and `cgroup.subtree_control`
 * are written: every other file there belongs to the service manager.
 */
export function prepareServiceCgroups(
	detection: Extract<ServiceCgroupDetection, { active: true }>,
	options: {
		readonly memoryHighValue: string | undefined;
		readonly host?: ServiceCgroupHost;
		readonly now?: number;
	},
): PreparedServiceCgroups {
	const host = options.host ?? defaultServiceCgroupHost();
	const layout = layoutOf(detection.root);
	const known = [
		hostMemoryBytes(host),
		effectiveMemoryMax(host, detection.root),
	].filter((value): value is number => value !== undefined);
	// Parsed first: an invalid value is the operator's mistake, reported
	// before anything is changed.
	let sessionsMemoryHigh = parseSessionsMemoryHigh(
		options.memoryHighValue,
		known.length === 0 ? 1 : Math.min(...known),
	);
	const failures: ServiceCgroupFailure[] = [];
	// A share of an amount nobody can read is no throttle at all.
	if (
		known.length === 0 &&
		!/^\s*(?:\d+[KMGT]?|max)\s*$/iu.test(options.memoryHighValue ?? '')
	) {
		sessionsMemoryHigh = 'max';
		failures.push({
			path: join(host.proc, 'meminfo'),
			code: 'UNKNOWN',
			message: 'the memory available to the service is unknown',
		});
	}
	const attempt = (path: string, action: () => void) => {
		try {
			action();
			return true;
		} catch (error) {
			failures.push(failureOf(path, error));
			return false;
		}
	};
	const write = (group: string, file: string, value: string) =>
		attempt(join(group, file), () =>
			host.fs.writeFile(join(group, file), value),
		);

	// A group that hands controllers to children may hold no process of its
	// own, so anything still in the service group moves down first. A shell
	// may fork while it is moved, so a few passes are made. Moving a process
	// does not signal it.
	const moveAll = (
		find: () => number[],
		target: string,
		beforeMove: (pid: number) => void = () => undefined,
	) => {
		const moved: number[] = [];
		let left = find();
		for (let pass = 0; pass < ADOPTION_PASSES && left.length > 0; pass += 1) {
			if (pass === 0) attempt(target, () => host.fs.mkdir(target));
			for (const pid of left) {
				beforeMove(pid);
				try {
					host.fs.writeFile(join(target, 'cgroup.procs'), String(pid));
					moved.push(pid);
				} catch (error) {
					if (pass === ADOPTION_PASSES - 1)
						failures.push(failureOf(join(target, 'cgroup.procs'), error));
				}
			}
			left = find();
		}
		return { moved, left };
	};
	const { moved: adopted, left: unmovable } = moveAll(
		() => pidsIn(host, layout.root),
		layout.adopted,
	);

	for (const group of [layout.holders, layout.workload])
		attempt(group, () => host.fs.mkdir(group));
	// Each controller on its own: one write naming a controller the group is
	// not offered fails whole.
	const enable = (
		group: string,
		wanted: readonly string[] = CONTROLLERS,
	): string[] => {
		const available = offered(host, group);
		const enabled: string[] = [];
		for (const controller of wanted) {
			if (!available.has(controller)) {
				failures.push({
					path: join(group, 'cgroup.subtree_control'),
					code: 'UNAVAILABLE',
					message: `the ${controller} controller is not delegated`,
				});
				continue;
			}
			if (write(group, 'cgroup.subtree_control', `+${controller}`))
				enabled.push(controller);
		}
		return enabled;
	};
	const controllers = enable(layout.root);
	// Optional, and only for the direct children: without it nothing is amiss.
	const io =
		offered(host, layout.root).has('io') &&
		enable(layout.root, ['io']).length > 0;
	for (const group of [layout.sessions, layout.extensions, layout.desktop])
		attempt(group, () => host.fs.mkdir(group));
	const workloadControllers =
		controllers.length > 0 ? enable(layout.workload, controllers) : [];
	if (workloadControllers.length > 0)
		enable(layout.sessions, workloadControllers);

	if (controllers.includes('cpu')) {
		write(layout.server, 'cpu.weight', String(CORE_CPU_WEIGHT));
		write(layout.holders, 'cpu.weight', String(CORE_CPU_WEIGHT));
		write(layout.workload, 'cpu.weight', String(WORKLOAD_CPU_WEIGHT));
	}
	let memoryMinSet = false;
	if (controllers.includes('memory')) {
		write(layout.workload, 'memory.high', String(sessionsMemoryHigh));
		if (known.length > 0) {
			const min = ({ percent, max }: { percent: number; max: number }) =>
				String(Math.min(max, Math.floor((Math.min(...known) * percent) / 100)));
			memoryMinSet = write(layout.server, 'memory.min', min(SERVER_MEMORY_MIN));
			write(layout.holders, 'memory.min', min(HOLDERS_MEMORY_MIN));
		}
	}
	if (io)
		for (const group of [layout.server, layout.holders])
			for (const file of IO_WEIGHT_FILES)
				if (host.fs.exists(join(group, file)))
					write(group, file, String(CORE_IO_WEIGHT));

	// Only session holders belong in holders/. Anything else there would run at
	// their priority, outside the workload's throttle, for as long as it lives.
	const { moved: strays } = moveAll(
		() => pidsIn(host, layout.holders).filter((pid) => isStray(host, pid)),
		layout.strays,
		// First, so a child it forks once moved inherits none: that child would
		// never be looked at again.
		(pid) => dropInheritedProtection(host, pid),
	);

	removeIfEmpty(host, layout.adopted);
	removeIfEmpty(host, layout.strays);
	sessionPlacement({ sessionsGroup: layout.sessions, resetScore: false }, host).sweep(
		new Set(),
		options.now,
	);
	return {
		layout,
		adopted,
		unmovable,
		strays,
		controllers,
		sessionsMemoryHigh,
		memoryProtected:
			memoryMinSet && memoryProtectionGranted(host, layout.root),
		failures,
	};
}

/**
 * Move this process into `workload/<name>` when the server has prepared it,
 * so what it starts is throttled with the rest of the workload. Never throws.
 */
export function joinWorkloadGroup(
	name: WorkloadGroupName,
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): boolean {
	const detection = detectServiceCgroup(host, [SERVICE_CGROUP_LEAVES.server]);
	if (!detection.active) return false;
	const group = layoutOf(detection.root)[name];
	try {
		host.fs.writeFile(join(group, 'cgroup.procs'), String(host.pid));
		return true;
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------------------
// Terminals

/**
 * The wrapper a terminal's shell is started through. It joins the session's
 * group (when given one) and drops the inherited protection before it becomes
 * the shell, so every process the shell starts is born inside the group at an
 * ordinary score. `exec` keeps the PID node-pty returned. A failure of either
 * write leaves the shell to start as it would have: its messages go to
 * /dev/null, not the terminal, and `|| :` keeps an inherited `errexit` from
 * ending the wrapper.
 */
export const SESSION_WRAPPER_SCRIPT =
	'{ [ -z "$1" ] || echo $$ > "$1/cgroup.procs"; echo 0 > /proc/self/oom_score_adj; } 2>/dev/null || :; shift; exec "$@"';
export const SESSION_WRAPPER_NAME = 'terminay-session';

/** Where a spawner's terminals run. */
export interface SessionPlacement {
	/**
	 * The command that starts `file args` in place, or `file args` itself.
	 * `path` is the PATH the shell is spawned with, for a bare shell name.
	 */
	spawnCommand(
		sessionId: string,
		file: string,
		args: readonly string[],
		path?: string,
	): { readonly file: string; readonly args: readonly string[] };
	/** Remove the session's group once nothing is left in it. */
	release(sessionId: string): void;
	/**
	 * Remove empty groups of sessions not in `live`. A group made in the last
	 * minute is left: another holder may be about to start a shell in it.
	 */
	sweep(live: ReadonlySet<string>, now?: number): void;
}

/**
 * Whether `exec` will find `file`: an absolute executable file, or a bare
 * name on `path`, which `exec` searches as node-pty's `execvp` would.
 */
function resolvable(
	host: ServiceCgroupHost,
	file: string,
	path: string | undefined,
): boolean {
	if (file.length === 0 || file.startsWith('-')) return false;
	if (isAbsolute(file)) return host.fs.executable(file);
	if (file.includes('/')) return false;
	return (path ?? '')
		.split(delimiter)
		.some((directory) => isAbsolute(directory) && host.fs.executable(join(directory, file)));
}

export function sessionPlacement(
	options: {
		/** `workload/sessions`, when the control group is delegated. */
		readonly sessionsGroup?: string;
		/** Whether shells must drop an inherited negative score. */
		readonly resetScore: boolean;
	},
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): SessionPlacement {
	const { sessionsGroup, resetScore } = options;
	const groupOf = (sessionId: string) =>
		sessionsGroup !== undefined &&
		// Every id a holder accepts, `<server id>:session:<n>` included: the
		// grammar has no `/` and no leading dot, and the kernel takes `:`.
		isHolderSessionId(sessionId) &&
		!CONTROL_FILE_NAME.test(sessionId)
			? join(sessionsGroup, sessionId)
			: undefined;
	return {
		spawnCommand(sessionId, file, args, path = process.env.PATH) {
			if (host.platform !== 'linux') return { file, args };
			// Without the wrapper's shell, or for a shell that is not there,
			// spawn directly, so it fails as it always has rather than as a
			// wrapper exiting 127.
			if (!host.fs.executable(host.sh)) return { file, args };
			if (!resolvable(host, file, path)) return { file, args };
			let group = groupOf(sessionId);
			if (group !== undefined)
				try {
					host.fs.mkdir(group);
				} catch {
					group = undefined;
				}
			if (group === undefined && !resetScore) return { file, args };
			return {
				file: host.sh,
				args: [
					'-c',
					SESSION_WRAPPER_SCRIPT,
					SESSION_WRAPPER_NAME,
					group ?? '',
					file,
					...args,
				],
			};
		},
		release(sessionId) {
			const group = groupOf(sessionId);
			if (group !== undefined) removeIfEmpty(host, group);
		},
		sweep(live, now = Date.now()) {
			if (sessionsGroup === undefined) return;
			let names: string[];
			try {
				names = host.fs.readdir(sessionsGroup);
			} catch {
				return;
			}
			for (const name of names) {
				if (live.has(name) || !isHolderSessionId(name)) continue;
				const group = join(sessionsGroup, name);
				// Only child groups: control files are not directories.
				if (!host.fs.exists(join(group, 'cgroup.procs'))) continue;
				const changed = host.fs.changedAt(group);
				if (changed === undefined || now - changed < SWEEP_MIN_AGE_MS) continue;
				removeIfEmpty(host, group);
			}
		},
	};
}

/**
 * Where the server itself puts terminals it spawns in-process, and the
 * placement a session holder uses: in `holders/`, beside the server, when the
 * server has prepared the layout; otherwise no group, but shells still drop a
 * protection the spawner holds. Returns undefined when there is nothing to do.
 */
export function placeHolder(
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): SessionPlacement | undefined {
	if (host.platform !== 'linux') return undefined;
	const resetScore = (ownOomScore(host) ?? 0) < 0;
	const detection = detectServiceCgroup(host, [
		SERVICE_CGROUP_LEAVES.server,
		SERVICE_CGROUP_LEAVES.holders,
	]);
	let sessionsGroup: string | undefined;
	if (detection.active) {
		const layout = layoutOf(detection.root);
		if (
			host.fs.writable(join(layout.holders, 'cgroup.procs')) &&
			host.fs.exists(join(layout.sessions, 'cgroup.procs'))
		) {
			if (detection.self === layout.holders) sessionsGroup = layout.sessions;
			else
				try {
					host.fs.writeFile(
						join(layout.holders, 'cgroup.procs'),
						String(host.pid),
					);
					sessionsGroup = layout.sessions;
				} catch {
					/* stays where it is, without groups */
				}
		}
	}
	if (sessionsGroup === undefined && !resetScore) return undefined;
	return sessionPlacement(
		{ ...(sessionsGroup === undefined ? {} : { sessionsGroup }), resetScore },
		host,
	);
}

/**
 * node-pty names a terminal's foreground from its TTY and, when that is
 * empty, falls back to the file it spawned. Through the wrapper that file is
 * `/bin/sh`; report the configured shell instead, so an idle shell is never
 * taken for a running command. A `#!/bin/sh` script really in the foreground
 * also reads `/bin/sh`, so the shell is reported only while the TTY's
 * foreground process group is the shell's own (`tpgid` in its `stat`).
 */
export function reportShellAsForeground<T extends object>(
	child: T,
	spawnedFile: string,
	shellPath: string,
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): T {
	if (spawnedFile === shellPath) return child;
	const shellInForeground = (pid: unknown): boolean => {
		if (typeof pid !== 'number') return true;
		try {
			const stat = host.fs.readFile(join(host.proc, String(pid), 'stat'));
			const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
			// state ppid pgrp session tty_nr tpgid
			return Number(fields[5]) === pid;
		} catch {
			return true;
		}
	};
	return new Proxy(child, {
		get(target, property) {
			const value = Reflect.get(target, property, target) as unknown;
			if (property === 'process')
				return value === spawnedFile &&
					shellInForeground(Reflect.get(target, 'pid', target))
					? shellPath
					: value;
			return typeof value === 'function'
				? (value as (...args: unknown[]) => unknown).bind(target)
				: value;
		},
	});
}

/**
 * Whether a holder is where the layout wants it. Only a server whose own
 * group is a delegated `server` leaf has a layout; under any other, every
 * holder is in place.
 */
export function holderPlacement(
	pid: number,
	host: ServiceCgroupHost = defaultServiceCgroupHost(),
): 'ok' | 'outside' | 'unknown' {
	const detection = detectServiceCgroup(host);
	if (!detection.active) return 'ok';
	const theirs = ownCgroupPath(host, pid);
	if (theirs === undefined) return 'unknown';
	return join(host.mount, theirs) === layoutOf(detection.root).holders
		? 'ok'
		: 'outside';
}
