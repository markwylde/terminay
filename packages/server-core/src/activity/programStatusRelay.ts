/**
 * Hands OSC 7501 program status records from server terminals to session
 * sources, and keeps just enough of them that a source starting late sees
 * what each terminal's program currently reports.
 *
 * Only the record text crosses, with the terminal's opaque id and shell pid.
 * Nothing here interprets a record beyond its `id` and `state` fields, and
 * nothing here changes terminal activity.
 */

/** One record from one terminal, or that terminal's end. */
export type TerminalProgramStatusDelivery =
	| {
			readonly terminal: string;
			readonly shellPid?: number;
			readonly payload: string;
	  }
	| { readonly terminal: string; readonly closed: true };

export type TerminalProgramStatusListener = (
	delivery: TerminalProgramStatusDelivery,
) => void;

/** Child records kept per terminal; the least recently updated go first. */
export const PROGRAM_STATUS_CHILD_IDS_PER_TERMINAL = 64;

interface TerminalReplay {
	shellPid: number | undefined;
	root: string | undefined;
	/** Insertion order is update order: the first entry is the stalest. */
	readonly children: Map<string, string>;
}

export class TerminalProgramStatusRelay {
	private readonly terminals = new Map<string, TerminalReplay>();
	private readonly listeners = new Set<TerminalProgramStatusListener>();

	/** Record one payload a terminal emitted and deliver it to every listener. */
	record(terminal: string, payload: string, shellPid?: number): void {
		// A query, reply, stateless or empty-id payload is not a record, and
		// neither replay nor any listener sees it.
		const fields = programStatusFields(payload);
		if (fields === undefined) return;
		const { id, state } = fields;
		let replay = this.terminals.get(terminal);
		if (replay === undefined) {
			replay = { shellPid: undefined, root: undefined, children: new Map() };
			this.terminals.set(terminal, replay);
		}
		if (validPid(shellPid)) replay.shellPid = shellPid;
		if (id === undefined) {
			replay.root = payload;
			if (state === 'clear') replay.children.clear();
		} else {
			replay.children.delete(id);
			replay.children.set(id, payload);
			if (replay.children.size > PROGRAM_STATUS_CHILD_IDS_PER_TERMINAL) {
				const stalest = replay.children.keys().next().value;
				if (stalest !== undefined) replay.children.delete(stalest);
			}
		}
		this.deliver(recordDelivery(terminal, replay.shellPid, payload));
	}

	/** A terminal ended. Listeners hear it once, if it ever reported. */
	close(terminal: string): void {
		if (!this.terminals.delete(terminal)) return;
		this.deliver(Object.freeze({ terminal, closed: true as const }));
	}

	/**
	 * Subscribe. Every terminal's replay state is delivered first, root before
	 * children, and then live records in the order they arrive.
	 */
	subscribe(listener: TerminalProgramStatusListener): () => void {
		if (typeof listener !== 'function')
			throw new TypeError('program status listener must be a function');
		for (const [terminal, replay] of this.terminals) {
			if (replay.root !== undefined)
				call(listener, recordDelivery(terminal, replay.shellPid, replay.root));
			for (const payload of replay.children.values())
				call(listener, recordDelivery(terminal, replay.shellPid, payload));
		}
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** Forget every terminal and listener. */
	clear(): void {
		this.terminals.clear();
		this.listeners.clear();
	}

	private deliver(delivery: TerminalProgramStatusDelivery): void {
		for (const listener of [...this.listeners]) call(listener, delivery);
	}
}

function call(
	listener: TerminalProgramStatusListener,
	delivery: TerminalProgramStatusDelivery,
): void {
	try {
		listener(delivery);
	} catch {
		/* one subscriber cannot stop another or the terminal */
	}
}

function recordDelivery(
	terminal: string,
	shellPid: number | undefined,
	payload: string,
): TerminalProgramStatusDelivery {
	return Object.freeze(
		shellPid === undefined
			? { terminal, payload }
			: { terminal, shellPid, payload },
	);
}

function validPid(pid: number | undefined): pid is number {
	return pid !== undefined && Number.isSafeInteger(pid) && pid > 0;
}

const PROGRAM_STATUS_STATES: ReadonlySet<string> = new Set([
	'idle',
	'working',
	'done',
	'blocked',
	'error',
	'clear',
]);

/**
 * The `id`, `app` and `state` of an OSC 7501 program status record, read as
 * all-your-agents reads it: `:`-separated pairs split at their first `=`,
 * nothing trimmed. `undefined` for a capability query or reply (`?…`), a
 * payload without a known `state`, or one with an empty `id`. A record
 * without an `id` is the root.
 */
export function programStatusFields(
	payload: string,
):
	| { readonly id?: string; readonly state: string; readonly app?: string }
	| undefined {
	if (payload.startsWith('?')) return undefined;
	const fields = new Map<string, string>();
	for (const pair of payload.split(':')) {
		const equals = pair.indexOf('=');
		if (equals <= 0) continue;
		fields.set(pair.slice(0, equals), pair.slice(equals + 1));
	}
	const state = fields.get('state');
	if (state === undefined || !PROGRAM_STATUS_STATES.has(state))
		return undefined;
	const id = fields.get('id');
	if (id === undefined) return { state, app: fields.get('app') };
	if (id === '') return undefined;
	return { id, state };
}
