import { isIP } from 'node:net';

/**
 * Argument parsing for the `terminay` binary.
 *
 * The parser is strict on purpose: an operator typing an install command as
 * root should be told a flag is unknown rather than have it silently ignored,
 * because the ignored flag might have been the one choosing the account the
 * daemon's terminals run as.
 */

export type DaemonCommand =
	| 'install'
	| 'uninstall'
	| 'start'
	| 'stop'
	| 'status'
	| 'doctor'
	| 'upgrade'
	| 'qr-code'
	| 'approvals'
	| 'account-access'
	| 'approve'
	| 'deny'
	| 'reset-identity';

export type InstallScope = 'system' | 'user';
export type PairingMode = 'hosted' | 'direct';

export interface DaemonOptions {
	readonly scope?: InstallScope;
	readonly runAs?: string;
	readonly port?: number;
	/** The one address or name at which devices reach this machine. */
	readonly publicHost?: string;
	readonly directOrigin?: string;
	/** An address and UDP port to offer as an additional ICE candidate. Empty
	 * string clears a previously configured one. */
	readonly advertiseAddress?: string;
	/** Hosted connection-manager origin (ADR-0136). */
	readonly appServer?: string;
	/** Hosted session origin template, with `<session>` in its leftmost label. */
	readonly sessionServer?: string;
	readonly expose?: string;
	readonly projectRoot?: string;
	readonly allowDowngrade: boolean;
	/** `upgrade --check`: describe what an upgrade would do, and do nothing. */
	readonly check?: boolean;
	/** `upgrade --recreate`: replace the container with one on a newer image. */
	readonly recreate?: boolean;
	readonly purge: boolean;
	readonly yes: boolean;
	readonly wait: boolean;
	readonly mode?: PairingMode;
}

export interface ParsedCommandLine {
	readonly command: DaemonCommand | 'help';
	/** `install` and `upgrade` take an optional version reference. */
	readonly ref?: string;
	/** `approve` and `deny` take a required approval id. */
	readonly approvalId?: string;
	/** What `account-access` was asked to do. */
	readonly accountAccess?: Readonly<
		{ action: 'status' | 'off' } | { action: 'allow'; code: string }
	>;
	readonly options: DaemonOptions;
}

const COMMANDS: readonly DaemonCommand[] = [
	'install',
	'uninstall',
	'start',
	'stop',
	'status',
	'doctor',
	'upgrade',
	'qr-code',
	'approvals',
	'account-access',
	'approve',
	'deny',
	'reset-identity',
];

/** `pairing-url` is the descriptive name; `qr-code` is what it renders. */
const ALIASES: Readonly<Record<string, DaemonCommand>> = Object.freeze({
	'pairing-url': 'qr-code',
});

const VALUE_FLAGS = Object.freeze([
	'--run-as',
	'--port',
	'--public-host',
	'--direct-origin',
	'--advertise-address',
	'--app-server',
	'--session-server',
	'--expose',
	'--project-root',
	'--mode',
]);

/** Flags whose empty value means "remove what was configured before". */
const CLEARABLE_FLAGS = Object.freeze(['--advertise-address']);

const BOOLEAN_FLAGS = Object.freeze([
	'--system',
	'--user',
	'--allow-downgrade',
	'--check',
	'--recreate',
	'--purge',
	'--yes',
	'--no-wait',
]);

/**
 * Which flags each command accepts. A flag that does nothing for a command is
 * rejected rather than accepted and dropped, so `upgrade --purge` cannot read
 * as though it were understood.
 */
const ACCEPTED: Readonly<Record<DaemonCommand, readonly string[]>> =
	Object.freeze({
		install: [
			'--system',
			'--user',
			'--run-as',
			'--port',
			'--public-host',
			'--direct-origin',
			'--advertise-address',
			'--app-server',
			'--session-server',
			'--expose',
			'--project-root',
		],
		upgrade: [
			'--system',
			'--user',
			'--allow-downgrade',
			'--check',
			'--recreate',
			// How a server is reached can change without changing its version,
			// and an upgrade is the moment an operator is already editing it.
			'--public-host',
			'--advertise-address',
		],
		uninstall: ['--system', '--user', '--purge', '--yes'],
		start: ['--system', '--user'],
		stop: ['--system', '--user'],
		status: ['--system', '--user'],
		doctor: ['--system', '--user'],
		'qr-code': ['--system', '--user', '--no-wait', '--mode'],
		approvals: ['--system', '--user'],
		'account-access': ['--system', '--user'],
		approve: ['--system', '--user'],
		deny: ['--system', '--user'],
		'reset-identity': ['--system', '--user', '--yes'],
	});

const REF_COMMANDS: readonly DaemonCommand[] = ['install', 'upgrade'];
const APPROVAL_ID_COMMANDS: readonly DaemonCommand[] = ['approve', 'deny'];
const APPROVAL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

const ACCESS_CODE = /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/u;

export class UsageError extends Error {}

function fail(message: string): never {
	throw new UsageError(message);
}

function parseAccountAccess(
	positional: readonly string[],
): NonNullable<ParsedCommandLine['accountAccess']> {
	const [action, code, ...rest] = positional;
	if (action === undefined) return { action: 'status' };
	if (action === 'off' && code === undefined) return { action: 'off' };
	const upper = code?.toUpperCase();
	if (
		action === 'allow' &&
		rest.length === 0 &&
		upper !== undefined &&
		ACCESS_CODE.test(upper)
	)
		return { action: 'allow', code: upper };
	return fail(
		'usage: `daemon account-access [allow <code> | off]`, with the code the device shows',
	);
}

function parsePort(raw: string): number {
	if (!/^\d{1,5}$/u.test(raw))
		fail('--port must be a whole number between 1 and 65535');
	const port = Number(raw);
	if (port < 1 || port > 65535)
		fail('--port must be a whole number between 1 and 65535');
	return port;
}

/**
 * Is this the address a machine uses to talk to itself?
 *
 * `127.0.0.0/8` and `::1` in every spelling. A peer decides for itself whether
 * a candidate is worth probing, and a loopback address names the peer's own
 * machine rather than this one, so it is within its rights to skip it.
 */
export function isLoopbackHost(host: string): boolean {
	const value = host.toLowerCase();
	// `::ffff:127.0.0.1` is loopback wearing an IPv6 spelling.
	const ipv4 = value.startsWith('::ffff:') ? value.slice(7) : value;
	if (/^127(?:\.[0-9]{1,3}){3}$/u.test(ipv4)) return true;
	if (!value.includes(':')) return false;
	// Expand the one `::` so `::1`, `0:0:0:0:0:0:0:1`, and `0::1` all compare
	// the same way.
	let groups: string[];
	if (value.includes('::')) {
		const [head = '', tail = ''] = value.split('::', 2);
		const left = head === '' ? [] : head.split(':');
		const right = tail === '' ? [] : tail.split(':');
		const filler = 8 - left.length - right.length;
		if (filler < 1) return false;
		groups = [...left, ...Array.from({ length: filler }, () => '0'), ...right];
	} else {
		groups = value.split(':');
	}
	if (groups.length !== 8) return false;
	return groups.every(
		(group, index) => Number.parseInt(group, 16) === (index === 7 ? 1 : 0),
	);
}

/**
 * The eight 16-bit groups of an IPv6 literal, or null when the text is not one.
 *
 * A trailing dotted-quad — the IPv4-mapped and IPv4-embedded spellings — is
 * folded into the two groups it stands for, so every spelling of one address
 * compares alike. `isIP` has already accepted the text by the time this runs.
 */
function ipv6Groups(host: string): number[] | null {
	let value = host;
	const lastColon = host.lastIndexOf(':');
	const tail = host.slice(lastColon + 1);
	if (tail.includes('.')) {
		const octets = tail.split('.').map(Number);
		if (octets.length !== 4 || octets.some((octet) => octet > 255))
			return null;
		const top = ((octets[0] as number) << 8) | (octets[1] as number);
		const bottom = ((octets[2] as number) << 8) | (octets[3] as number);
		value = `${host.slice(0, lastColon)}:${top.toString(16)}:${bottom.toString(16)}`;
	}
	let parts: string[];
	if (value.includes('::')) {
		if (value.indexOf('::') !== value.lastIndexOf('::')) return null;
		const [head = '', rest = ''] = value.split('::', 2);
		const left = head === '' ? [] : head.split(':');
		const right = rest === '' ? [] : rest.split(':');
		const filler = 8 - left.length - right.length;
		if (filler < 1) return null;
		parts = [...left, ...Array.from({ length: filler }, () => '0'), ...right];
	} else {
		parts = value.split(':');
	}
	if (parts.length !== 8) return null;
	const groups: number[] = [];
	for (const part of parts) {
		if (!/^[0-9A-Fa-f]{1,4}$/u.test(part)) return null;
		groups.push(Number.parseInt(part, 16));
	}
	return groups;
}

/**
 * Is this the address no peer can reach?
 *
 * `0.0.0.0` and the all-zero IPv6 address in every spelling, including the
 * IPv4-mapped `::ffff:0.0.0.0` and the embedded `::0.0.0.0`. An unspecified
 * address names no peer, so a candidate carrying it can never pair.
 */
export function isUnspecifiedHost(host: string): boolean {
	const value = host.toLowerCase();
	// Any dotted quad of zeros is the unspecified IPv4 address, including the
	// leading-zero spellings `isIP` rejects.
	if (/^[0-9]{1,3}(?:\.[0-9]{1,3}){3}$/u.test(value))
		return value.split('.').every((octet) => Number(octet) === 0);
	if (isIP(value) !== 6) return false;
	const groups = ipv6Groups(value);
	if (groups === null) return false;
	if (groups.every((group) => group === 0)) return true;
	// An IPv4-mapped literal is unspecified when it maps 0.0.0.0, in every
	// spelling: `::ffff:0.0.0.0`, `0:0:0:0:0:ffff:0.0.0.0`, `::ffff:0:0`.
	return (
		groups.slice(0, 5).every((group) => group === 0) &&
		groups[5] === 0xffff &&
		groups[6] === 0 &&
		groups[7] === 0
	);
}

/**
 * Validate `<host>:<port>` before anything is written.
 *
 * Literal addresses only: an ICE candidate is where a peer sends connectivity
 * checks, and a hostname resolves on the peer's machine rather than naming the
 * address an operator forwarded. Empty passes through as the clearing form.
 */
function parseAdvertiseAddress(raw: string): string {
	if (raw === '') return raw;
	const trimmed = raw.trim();
	const bracketed = /^\[([0-9A-Fa-f:.]+)\]:(\d{1,5})$/u.exec(trimmed);
	const plain = /^([0-9]{1,3}(?:\.[0-9]{1,3}){3}):(\d{1,5})$/u.exec(trimmed);
	const match = bracketed ?? plain;
	if (match === null) {
		fail(
			`--advertise-address must be a literal address and port, such as 192.168.1.20:51000 or [2001:db8::20]:51000 (got ${raw}). An ICE candidate is a destination for the other side's connectivity checks, so a hostname cannot stand in for it.`,
		);
	}
	const host = match[1] as string;
	const port = Number(match[2]);
	if (port < 1 || port > 65535) {
		fail('--advertise-address port must be between 1 and 65535');
	}
	// The bracketed form matched a character class, so it accepted any run of
	// hex digits, dots and colons. `isIP` is what decides it is an address.
	if (bracketed !== null && isIP(host) !== 6) {
		fail(`--advertise-address is not a valid IPv6 address: ${host}`);
	}
	// A dotted quad whose octets are out of range is a typo, not an address. The
	// plain branch keeps this check so every IPv4 literal accepted before is
	// still accepted, including one with leading zeros that `isIP` rejects.
	if (bracketed === null && host.split('.').some((octet) => Number(octet) > 255)) {
		fail(`--advertise-address is not a valid IPv4 address: ${host}`);
	}
	// Refused rather than warned about: the address is written here and the
	// failure it causes arrives minutes later, in a browser, as a pairing that
	// never completes. An unspecified address names no peer at all.
	if (isUnspecifiedHost(host)) {
		fail(
			`--advertise-address cannot be the unspecified address (got ${raw}). It names no peer, so no browser can send connectivity checks to it. Use this machine's routable address, such as 192.168.1.20:${port}.`,
		);
	}
	// A loopback candidate is refused for a different reason: Firefox prunes it
	// without sending a connectivity check, so such a server pairs from Chromium
	// and hangs everywhere else with nothing to read.
	if (isLoopbackHost(host)) {
		fail(
			`--advertise-address cannot be a loopback address (got ${raw}). A browser need not send connectivity checks to a loopback candidate and Firefox does not, so this server would pair from some browsers and hang in others. Use this machine's routable address, such as 192.168.1.20:${port} — it is the address the forwarded port already answers on.`,
		);
	}
	return trimmed;
}

const HOST_NAME =
	/^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/u;

/**
 * Validate `--public-host` before anything is written.
 *
 * It is a host and nothing more: a literal address or a name, with no scheme,
 * port, or path, because the port and the scheme are what the CLI derives from
 * it. An IPv6 literal is accepted with or without brackets and kept without.
 */
function parsePublicHost(raw: string): string {
	const trimmed = raw.trim();
	const host =
		trimmed.startsWith('[') && trimmed.endsWith(']')
			? trimmed.slice(1, -1)
			: trimmed;
	const family = isIP(host);
	if (isUnspecifiedHost(host))
		fail(
			`--public-host must be an address devices can reach, and ${host} is the unspecified address.`,
		);
	if (family === 6 && !host.includes('%')) return host.toLowerCase();
	if (family === 4) return host;
	// Four dotted numbers that did not parse as an address are a mistyped
	// address, not a name worth looking up.
	if (
		family === 0 &&
		host === trimmed &&
		HOST_NAME.test(host) &&
		!/^[0-9.]+$/u.test(host)
	)
		return host.toLowerCase();
	fail(
		`--public-host must be one address or name with no scheme, port, or path, such as 192.168.1.20 or box.example.com (got ${raw}).`,
	);
}

function parseMode(raw: string): PairingMode {
	if (raw !== 'hosted' && raw !== 'direct')
		fail('--mode must be hosted or direct');
	return raw;
}

export function parseCommandLine(argv: readonly string[]): ParsedCommandLine {
	const noOptions: DaemonOptions = Object.freeze({
		allowDowngrade: false,
		purge: false,
		yes: false,
		wait: true,
	});
	if (argv.length === 0 || argv[0] === '--help' || argv[0] === 'help') {
		return Object.freeze({ command: 'help', options: noOptions });
	}
	if (argv[0] !== 'daemon')
		fail(`unknown command: ${argv[0]}. The only command group is \`daemon\`.`);

	const rest = argv.slice(1);
	if (rest.length === 0)
		return Object.freeze({ command: 'help', options: noOptions });
	if (rest.includes('--help'))
		return Object.freeze({ command: 'help', options: noOptions });

	const requested = rest[0] as string;
	const command =
		ALIASES[requested] ??
		(COMMANDS.includes(requested as DaemonCommand)
			? (requested as DaemonCommand)
			: undefined);
	if (command === undefined) {
		fail(
			`unknown daemon command: ${requested}. Expected one of: ${[...COMMANDS, ...Object.keys(ALIASES)].join(', ')}.`,
		);
	}

	const accepted = ACCEPTED[command];
	const positional: string[] = [];
	const values = new Map<string, string>();
	const booleans = new Set<string>();

	for (let index = 1; index < rest.length; index += 1) {
		const token = rest[index] as string;
		if (!token.startsWith('-')) {
			positional.push(token);
			continue;
		}
		const equals = token.indexOf('=');
		const name = equals < 0 ? token : token.slice(0, equals);
		if (VALUE_FLAGS.includes(name)) {
			if (!accepted.includes(name))
				fail(`${name} is not accepted by \`daemon ${command}\``);
			let value: string;
			if (equals >= 0) {
				value = token.slice(equals + 1);
			} else {
				const next = rest[index + 1];
				if (next === undefined || next.startsWith('-'))
					fail(`${name} requires a value`);
				value = next;
				index += 1;
			}
			// An empty value is a usage error everywhere except the advertised
			// address, where it is how an operator removes one they set earlier.
			if (value.length === 0 && !CLEARABLE_FLAGS.includes(name)) {
				fail(`${name} requires a value`);
			}
			if (values.has(name)) fail(`${name} was given more than once`);
			values.set(name, value);
			continue;
		}
		if (BOOLEAN_FLAGS.includes(name)) {
			if (equals >= 0) fail(`${name} does not take a value`);
			if (!accepted.includes(name))
				fail(`${name} is not accepted by \`daemon ${command}\``);
			booleans.add(name);
			continue;
		}
		fail(`unknown flag: ${name}`);
	}

	if (booleans.has('--system') && booleans.has('--user'))
		fail('--system and --user cannot both be given');
	// A check changes nothing, so anything that says what to change — a
	// reference, a downgrade, an address — has no meaning beside it.
	if (
		booleans.has('--check') &&
		(positional.length > 0 ||
			booleans.has('--allow-downgrade') ||
			booleans.has('--recreate') ||
			values.size > 0)
	)
		fail('--check takes no version reference and no other upgrade flag');
	// A recreate moves to the newer image of the reference the container was
	// created from. Nothing on the command line chooses that image.
	if (
		booleans.has('--recreate') &&
		(positional.length > 0 ||
			booleans.has('--check') ||
			booleans.has('--allow-downgrade') ||
			booleans.has('--system') ||
			booleans.has('--user') ||
			values.size > 0)
	)
		fail(
			'--recreate takes no version reference and no other flag: the container moves to the newer image of the reference it was created from',
		);

	let ref: string | undefined;
	let approvalId: string | undefined;
	let accountAccess: ParsedCommandLine['accountAccess'];
	if (REF_COMMANDS.includes(command)) {
		if (positional.length > 1)
			fail(`\`daemon ${command}\` takes at most one version reference`);
		ref = positional[0];
	} else if (APPROVAL_ID_COMMANDS.includes(command)) {
		if (positional.length !== 1)
			fail(`\`daemon ${command}\` requires exactly one approval id`);
		approvalId = positional[0] as string;
		if (!APPROVAL_ID.test(approvalId))
			fail('approval id is not a valid identifier');
	} else if (command === 'account-access') {
		accountAccess = parseAccountAccess(positional);
	} else if (positional.length > 0) {
		fail(`\`daemon ${command}\` takes no arguments`);
	}

	const port = values.get('--port');
	const mode = values.get('--mode');
	const scope = booleans.has('--system')
		? 'system'
		: booleans.has('--user')
			? 'user'
			: undefined;

	const options: DaemonOptions = Object.freeze({
		...(scope === undefined ? {} : { scope }),
		...(values.has('--run-as')
			? { runAs: values.get('--run-as') as string }
			: {}),
		...(port === undefined ? {} : { port: parsePort(port) }),
		...(values.has('--public-host')
			? { publicHost: parsePublicHost(values.get('--public-host') as string) }
			: {}),
		...(values.has('--advertise-address')
			? {
					advertiseAddress: parseAdvertiseAddress(
						values.get('--advertise-address') as string,
					),
				}
			: {}),
		...(values.has('--direct-origin')
			? { directOrigin: values.get('--direct-origin') as string }
			: {}),
		...(values.has('--app-server')
			? { appServer: values.get('--app-server') as string }
			: {}),
		...(values.has('--session-server')
			? { sessionServer: values.get('--session-server') as string }
			: {}),
		...(values.has('--expose')
			? { expose: values.get('--expose') as string }
			: {}),
		...(values.has('--project-root')
			? { projectRoot: values.get('--project-root') as string }
			: {}),
		allowDowngrade: booleans.has('--allow-downgrade'),
		...(booleans.has('--check') ? { check: true } : {}),
		...(booleans.has('--recreate') ? { recreate: true } : {}),
		purge: booleans.has('--purge'),
		yes: booleans.has('--yes'),
		wait: !booleans.has('--no-wait'),
		...(mode === undefined ? {} : { mode: parseMode(mode) }),
	});

	return Object.freeze({
		command,
		...(ref === undefined ? {} : { ref }),
		...(approvalId === undefined ? {} : { approvalId }),
		...(accountAccess === undefined ? {} : { accountAccess }),
		options,
	});
}

export const HELP_TEXT = `terminay — install and control a headless Terminay Server

Usage:
  npx terminay daemon <command> [arguments] [flags]

Commands:
  install [ref]        Install and start the server. \`ref\` is a tag such as
                       v4.1.1, \`main\` for the rolling Nightly, \`canary\`
                       for the rolling Canary, or a branch or commit to build
                       from source. Defaults to the latest tag.
  upgrade [ref]        Upgrade, following the installed channel by default.
                       With --check, print one line of JSON saying what is
                       installed and whether its channel has something
                       newer, and change nothing.
  uninstall            Stop and remove the service and installed versions.
  start | stop         Start or stop the service.
  status               Report unit state, version, channel, and exposure.
  doctor               Check the install end to end and print a fix for each
                       problem. Changes nothing.
  qr-code              Show a scannable pairing code and approve the device
                       that scans it. Alias: pairing-url.
  approvals            List pending device approvals.
  approve <id>         Approve a pending device.
  deny <id>            Deny a pending device.
  account-access       Show whether a Puzed account may add devices (default: no).
  account-access allow <code>
                       Allow the account showing this code to add devices.
  account-access off   Allow manual pairing only and end outstanding invitations.
  reset-identity       Rotate the host key and revoke every paired device.
  desktop install      As root on Debian: install what the server desktop
                       needs. Takes no options; installs a fixed package
                       list and nothing else.

With no server installed and TERMINAY_DATA_ROOT set, status, qr-code,
approvals, approve, and deny reach the server running against that data root
directly — a server run in the foreground, such as a container's. Where a
container runtime manages the server, install, start, stop, and uninstall
refuse and name the container action to take instead. upgrade works inside
the official image: it stages the new release on the data volume and restarts
the server on it without stopping the container, so terminals keep running.
upgrade --recreate replaces the container with one on a newer image instead,
which ends every terminal in it and needs the Docker socket mounted into the
container and usable by the account the server runs as.

Flags:
  --system, --user     Install scope. Prompted when a terminal is attached.
  --run-as <user>      Account the server and its terminals run as.
  --port <port>        Port the server listens on.
  --public-host <host> The one address or name at which devices reach this
                       machine, such as 192.168.1.20. Sets the direct origin
                       to https://<host>:<port> and, for a routable literal
                       address, the advertised address to <host>:51000 — UDP
                       ports 51000-51003 must then reach this machine. A name
                       or a loopback address sets the direct origin only;
                       browsers and phones need a routable literal address.
                       Kept across upgrades.
  --direct-origin <o>  Origin devices reach directly, such as
                       https://box.example.com:8443. Wins over the origin
                       --public-host derives.
  --advertise-address <addr:port>
                       An address and UDP port to offer as an extra connection
                       candidate, for a server reachable only at a forwarded
                       address — a container, or behind a port forward. Use the
                       machine's routable address, such as 192.168.1.20:51000;
                       a loopback address is refused because a browser need not
                       send connectivity checks to one. That port and the three
                       above it must be forwarded to this machine. Wins over
                       the address --public-host derives. Pass an empty value
                       to remove one set earlier.
  --app-server <url>   Hosted connection manager pairing links open.
                       Defaults to https://app.terminay.com.
  --session-server <t> Hosted session origin template, with <session> in
                       its leftmost label. Defaults to
                       https://<session>.terminay.com.
  --expose <modes>     off, hosted, direct, or hosted,direct.
  --project-root <p>   Directory the server opens projects from.
  --allow-downgrade    Permit upgrade to an older version.
  --check              With upgrade: report, as JSON, what would happen.
  --recreate           With upgrade, inside the official image: pull the newer
                       image and replace the container with one of the same
                       name, volumes, networks, and ports. Ends every terminal
                       in the container. The previous container is started
                       again if the new one does not report healthy.
  --purge              Also remove the data root on uninstall.
  --yes                Skip confirmation prompts.
  --no-wait            Print pairing URLs and exit without waiting.
  --mode <m>           Render the hosted or direct pairing URL.
  --help               Show this help.
`;
