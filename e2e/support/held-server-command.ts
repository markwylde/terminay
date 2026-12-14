import type { ElectronApplication } from '@playwright/test';

/**
 * Holds one server command on its way from a workspace window to its server
 * until the test releases it.
 *
 * A window's requests reach Desktop's main process over a MessagePort, one
 * frame per request, each carrying its own request id. Holding the frame of
 * one command keeps that request in flight for as long as the test needs, so
 * whatever the user does "while the save is in flight" happens provably
 * before the save resolves, rather than racing it. Every other frame goes
 * through untouched.
 */
type HeldCommandGate = {
	readonly operations: string[];
	readonly held: Array<() => void>;
	seen: number;
};

type GateGlobal = typeof globalThis & {
	__terminayHeldCommandGate?: HeldCommandGate;
};

export async function installHeldServerCommands(
	app: ElectronApplication,
): Promise<void> {
	await app.evaluate(({ MessageChannelMain }) => {
		const target = globalThis as GateGlobal;
		if (target.__terminayHeldCommandGate !== undefined) return;
		const gate: HeldCommandGate = { operations: [], held: [], seen: 0 };
		target.__terminayHeldCommandGate = gate;
		const probe = new MessageChannelMain();
		const prototype = Object.getPrototypeOf(probe.port1) as {
			emit: (this: unknown, event: string | symbol, ...args: unknown[]) => boolean;
		};
		probe.port1.close();
		probe.port2.close();
		const decoder = new TextDecoder();
		const bytesOf = (data: unknown): Uint8Array | undefined => {
			if (data instanceof Uint8Array) return data;
			if (typeof data !== 'object' || data === null) return undefined;
			for (const value of Object.values(data))
				if (value instanceof Uint8Array) return value;
			return undefined;
		};
		const original = prototype.emit;
		prototype.emit = function emit(event, ...args) {
			const operation = gate.operations[0];
			if (operation !== undefined && event === 'message') {
				const bytes = bytesOf((args[0] as { data?: unknown } | undefined)?.data);
				if (
					bytes !== undefined &&
					decoder
						.decode(bytes.subarray(0, 4096))
						.includes(`"operation":"${operation}"`)
				) {
					gate.operations.shift();
					gate.seen += 1;
					gate.held.push(() => original.call(this, event, ...args));
					return true;
				}
			}
			return original.call(this, event, ...args);
		};
	});
}

/** Hold the next request for `operation`, such as `files.save`. */
export async function holdNextServerCommand(
	app: ElectronApplication,
	operation: string,
): Promise<void> {
	await app.evaluate((_electron, next) => {
		const gate = (globalThis as GateGlobal).__terminayHeldCommandGate;
		if (gate === undefined) throw new Error('The command gate is not installed.');
		gate.operations.push(next);
	}, operation);
}

/** How many requests have been held so far. */
export async function heldServerCommandCount(
	app: ElectronApplication,
): Promise<number> {
	return app.evaluate(
		() => (globalThis as GateGlobal).__terminayHeldCommandGate?.seen ?? 0,
	);
}

/** Send every held request on, in the order it was made. */
export async function releaseHeldServerCommands(
	app: ElectronApplication,
): Promise<void> {
	await app.evaluate(() => {
		const gate = (globalThis as GateGlobal).__terminayHeldCommandGate;
		if (gate === undefined) return;
		for (const send of gate.held.splice(0)) send();
	});
}

/** Stop holding requests not yet made, and send every held one on. */
export async function stopHoldingServerCommands(
	app: ElectronApplication,
): Promise<void> {
	await app.evaluate(() => {
		const gate = (globalThis as GateGlobal).__terminayHeldCommandGate;
		if (gate === undefined) return;
		gate.operations.splice(0);
		for (const send of gate.held.splice(0)) send();
	});
}
