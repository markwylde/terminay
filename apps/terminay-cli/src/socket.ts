import { execFile } from 'node:child_process';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';

/**
 * The client side of the server's owner-only approval socket.
 *
 * The socket lives inside the data root, which is the trust boundary: it is
 * mode 0600 and owned by the account the server runs as, so being able to open
 * it is the authority. No token crosses it, and nothing it returns carries a
 * host key or a device key.
 *
 * The CLI speaks this protocol itself rather than importing the server,
 * because the published package must not pull a native addon along with it.
 */

const execFileAsync = promisify(execFile);

export const APPROVAL_SOCKET_FILENAME = 'approval.sock';
const MAX_FRAME_BYTES = 4 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

export type ApprovalRequest =
	| Readonly<{ op: 'list' }>
	| Readonly<{ op: 'approve'; approvalId: string }>
	| Readonly<{ op: 'deny'; approvalId: string }>
	| Readonly<{ op: 'pairing'; rotate?: boolean }>
	| Readonly<{ op: 'status' }>
	| Readonly<{ op: 'probe-terminal' }>
	| Readonly<{ op: 'account-access' }>
	| Readonly<{ op: 'account-access-allow'; code: string }>
	| Readonly<{ op: 'account-access-off' }>;

/** Whether a Puzed account may add devices, and which accounts have asked. */
export interface AccountAccess {
	readonly access: 'allowed' | 'off';
	readonly requests: readonly Readonly<{
		code: string;
		deviceName: string;
		requestedAt: number;
	}>[];
}

export interface PendingApproval {
	readonly approvalId: string;
	readonly deviceName: string;
	readonly matchCode: string;
	readonly expiresAt: number;
}

export interface PairingHandoff {
	readonly mode: string;
	readonly pairingUrl: string;
	readonly pairingExpiresAt: string;
	readonly serverId: string;
}

/** What a running server reports about itself: service metadata only. */
export interface ServerStatus {
	readonly ready: boolean;
	readonly version: string;
	readonly revision?: string;
	readonly exposeModes: readonly string[];
	readonly publicHost?: string;
	readonly advertiseAddress?: string;
	/** The unit gives the server a private /tmp (ADR-0116). */
	readonly unitRepair?: 'requested' | 'needed';
}

export type ApprovalResponse =
	| Readonly<{ ok: true; pending: readonly PendingApproval[] }>
	| Readonly<{
			ok: true;
			approvalId: string;
			outcome: 'approved' | 'denied';
			deviceName: string;
	  }>
	| Readonly<{
			ok: true;
			exposure: readonly string[] | 'off';
			handoffs: readonly PairingHandoff[];
	  }>
	| Readonly<{ ok: true; status: ServerStatus }>
	| Readonly<{ ok: true; terminal: TerminalProbe }>
	| Readonly<{ ok: true; accountAccess: AccountAccess }>
	| Readonly<{ ok: false; error: string }>;

/** Whether the shell a new terminal would start can run at all. */
export interface TerminalProbe {
	readonly ok: boolean;
	readonly shell?: string;
	readonly exitCode?: number;
	readonly output?: string;
	readonly reason?: 'no-shell' | 'exit' | 'timeout' | 'spawn';
}

export function approvalSocketPath(dataRoot: string): string {
	return join(dataRoot, APPROVAL_SOCKET_FILENAME);
}

export class SocketError extends Error {}

/**
 * The socket could not be asked at all, for a reason on this side of it: no
 * `sudo` to drop with, or a runtime the service account cannot execute. The
 * server may be perfectly healthy.
 */
export class SocketLaunchError extends SocketError {}

const NO_SERVER_MESSAGE =
	'no running server accepts commands at this data root. Start it with `terminay daemon start`.';

/**
 * Name the failures of the privilege drop that an operator can fix themselves:
 * no `sudo` to drop with, or a Node.js binary the service account cannot
 * execute (one installed under root's home). Anything else is left to the
 * caller's generic message, so an unrelated permission error is not
 * misattributed.
 */
export function explainPrivilegeLaunchError(
	error: unknown,
	nodePath: string = process.execPath,
): string | undefined {
	const message = launchFailureText(error);
	const code =
		typeof error === 'object' && error !== null && 'code' in error
			? String((error as { code?: unknown }).code)
			: '';
	if (code === 'ENOENT')
		return 'sudo is required to contact the system server approval socket but is not installed. Install sudo, or run the pairing command as the server service account.';
	if (
		message.includes(nodePath) &&
		/permission denied|command not found|EACCES|EPERM/iu.test(message)
	)
		return `the service account cannot run Node.js at ${nodePath}. Run the installed \`terminay\` command instead of npx, or install Node.js system-wide (not under a home directory), then retry.`;
	return undefined;
}

/**
 * A server run in the foreground — a container's main process — has no unit
 * to start, so the remedy an installed server is given would be wrong here.
 */
export function noForegroundServerMessage(dataRoot: string): string {
	return `no Terminay Server is running against the data root ${dataRoot}. Start the server that owns it, then run this again.`;
}

export function sendApprovalRequest(
	socketPath: string,
	request: ApprovalRequest,
	noServerMessage: string = NO_SERVER_MESSAGE,
): Promise<ApprovalResponse> {
	return new Promise((resolve, reject) => {
		let buffered = '';
		let settled = false;
		const socket = createConnection(socketPath);
		const timer = setTimeout(() => {
			if (settled) return;
			settled = true;
			socket.destroy();
			reject(new SocketError('the running server did not answer'));
		}, REQUEST_TIMEOUT_MS);
		timer.unref?.();
		socket.setEncoding('utf8');
		socket.on('connect', () => socket.write(`${JSON.stringify(request)}\n`));
		socket.on('data', (chunk: string) => {
			buffered += chunk;
			if (buffered.length > MAX_FRAME_BYTES) socket.destroy();
		});
		socket.on('error', () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			reject(new SocketError(noServerMessage));
		});
		socket.on('close', () => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			try {
				resolve(JSON.parse(buffered.trim()) as ApprovalResponse);
			} catch {
				reject(
					new SocketError('the running server returned an unreadable response'),
				);
			}
		});
	});
}

/**
 * The request, as a program small enough to hand to `node -e`.
 *
 * It is passed as source rather than as a script path because the account it
 * runs as may not be able to read this package at all: `sudo npx terminay`
 * unpacks the CLI under root's home, which a dedicated service account cannot
 * enter. It prints exactly the server's response and nothing else.
 */
export const SOCKET_CLIENT_SOURCE = [
	"const net = require('node:net');",
	'const [socketPath, request] = process.argv.slice(1);',
	"const fail = (message) => { process.stderr.write(message + '\\n'); process.exit(1); };",
	"let buffered = '';",
	'const socket = net.createConnection(socketPath);',
	`const timer = setTimeout(() => { socket.destroy(); fail('the running server did not answer'); }, ${REQUEST_TIMEOUT_MS});`,
	"socket.setEncoding('utf8');",
	"socket.on('connect', () => socket.write(request + '\\n'));",
	`socket.on('data', (chunk) => { buffered += chunk; if (buffered.length > ${MAX_FRAME_BYTES}) socket.destroy(); });`,
	`socket.on('error', () => fail(${JSON.stringify(NO_SERVER_MESSAGE)}));`,
	"socket.on('close', () => { clearTimeout(timer); process.stdout.write(buffered.trim() + '\\n'); });",
].join('\n');

type ExecFile = (
	file: string,
	args: readonly string[],
	options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

/**
 * The socket is owner-only, so root cannot simply open a socket owned by the
 * run-as account without dropping to it first. Re-executing this one call
 * under `sudo -u` keeps the server's ownership check meaningful instead of
 * relaxing the socket's permissions to work around it.
 */
export async function sendAsUser(
	socketPath: string,
	request: ApprovalRequest,
	runAs: string,
	currentUid: number | undefined = process.getuid?.(),
	exec: ExecFile = execFileAsync,
	node: string = process.execPath,
): Promise<ApprovalResponse> {
	const needsDrop = currentUid === 0 && runAs !== 'root';
	if (!needsDrop) return sendApprovalRequest(socketPath, request);
	let stdout: string;
	try {
		({ stdout } = await exec(
			'sudo',
			[
				'-n',
				'-u',
				runAs,
				node,
				'-e',
				SOCKET_CLIENT_SOURCE,
				socketPath,
				JSON.stringify(request),
			],
			{ timeout: REQUEST_TIMEOUT_MS + 5_000, maxBuffer: MAX_FRAME_BYTES },
		));
	} catch (error) {
		// Only what the child printed decides this. The error's message starts
		// with the command line, and the client source in it names the no-server
		// message too, so matching the message would call every failed launch a
		// stopped server.
		const detail = launchFailureText(error);
		if (detail.includes(NO_SERVER_MESSAGE))
			throw new SocketError(NO_SERVER_MESSAGE);
		const hint = explainPrivilegeLaunchError(error, node);
		throw new SocketLaunchError(
			hint === undefined
				? `could not reach the server's socket as ${runAs}: ${lastLine(detail)}`
				: `${hint} (${lastLine(detail)})`,
		);
	}
	try {
		return JSON.parse(stdout.trim()) as ApprovalResponse;
	} catch {
		throw new SocketError('the running server returned an unreadable response');
	}
}

/**
 * What a failed launch said about itself: the child's stderr when `execFile`
 * captured any, otherwise the error's message.
 */
function launchFailureText(error: unknown): string {
	if (typeof error === 'object' && error !== null) {
		const stderr = (error as { stderr?: unknown }).stderr;
		if (typeof stderr === 'string' && stderr.trim().length > 0) return stderr;
		if ('message' in error) return String(error.message);
	}
	return String(error ?? '');
}

/** `execFile` puts the command line first and the child's stderr after it;
 * the last line is the part that says what went wrong. */
function lastLine(text: string): string {
	return text.trim().split('\n').at(-1)?.trim() ?? '';
}

export function requireOk(
	response: ApprovalResponse,
): Extract<ApprovalResponse, { ok: true }> {
	if (response.ok !== true) throw new SocketError(response.error);
	return response;
}
