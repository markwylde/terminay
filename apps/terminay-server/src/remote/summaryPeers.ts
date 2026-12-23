/** A summary peer that has asked for nothing for this long is closed. */
export const SUMMARY_IDLE_MS = 30_000;
/** Across every way one server is exposed. */
export const MAX_SUMMARY_PEERS = 16;
/** How long the last message has to leave before its peer is closed. */
export const SUMMARY_LINGER_MS = 1_000;

export type SummaryPeerEnd =
	| 'summary-idle'
	| 'summary-answered'
	| 'summary-replaced'
	| 'device-closed'
	| 'host-stopped';

/** One device's summary peer. */
export interface SummaryPeerHold {
	readonly live: boolean;
	/** A request arrived: it is not idle until it has been answered. False when
	 * the last answer has been given, which nothing the peer sends can undo. */
	asked(): boolean;
	/** `last` when the server wants the connection back. */
	answered(last: boolean): void;
	end(reason: SummaryPeerEnd): void;
	/** Forget a peer that has already closed. */
	release(): void;
}

/**
 * The peers that only read summaries (ADR-0232), kept apart from the live
 * peers so that none of them counts as a connected device or a window. One
 * registry is shared by all the hosts of a server.
 */
export class SummaryPeerRegistry {
	private readonly holds = new Map<string, SummaryPeerHold>();

	get size(): number {
		return this.holds.size;
	}

	/** Undefined when the server already holds as many as it may. A device's
	 * newest summary peer replaces the one before it. */
	admit(
		deviceId: string,
		close: (reason: SummaryPeerEnd) => void,
	): SummaryPeerHold | undefined {
		this.holds.get(deviceId)?.end('summary-replaced');
		if (this.holds.size >= MAX_SUMMARY_PEERS) return undefined;
		const { holds } = this;
		let live = true;
		let ending = false;
		// One-shot deadlines that exist only while a summary peer does (ADR-0028).
		let timer: ReturnType<typeof setTimeout> | undefined;
		const endAfter = (milliseconds: number, reason: SummaryPeerEnd) => {
			clearTimeout(timer);
			if (!live) return;
			timer = setTimeout(() => hold.end(reason), milliseconds);
			timer.unref?.();
		};
		const hold: SummaryPeerHold = {
			get live() {
				return live;
			},
			asked: () => {
				if (!live || ending) return false;
				clearTimeout(timer);
				return true;
			},
			answered: (last) => {
				ending = last;
				if (last) endAfter(SUMMARY_LINGER_MS, 'summary-answered');
				else endAfter(SUMMARY_IDLE_MS, 'summary-idle');
			},
			end(reason) {
				if (!live) return;
				hold.release();
				close(reason);
			},
			release() {
				live = false;
				clearTimeout(timer);
				if (holds.get(deviceId) === hold) holds.delete(deviceId);
			},
		};
		holds.set(deviceId, hold);
		return hold;
	}

	closeDevice(deviceId: string): void {
		this.holds.get(deviceId)?.end('device-closed');
	}
}
