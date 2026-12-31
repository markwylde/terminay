import { deserialize, serialize } from 'node:v8';

const MAX_OUTCOMES = 512;
const MAX_OUTCOME_BYTES = 1024 * 1024;

interface RetainedOutcome {
	readonly reply: Buffer;
	readonly bytes: number;
}

/** In-memory retry history for direct repository calls. */
export class CommandOutcomes<Outcome> {
	private readonly entries = new Map<string, RetainedOutcome>();
	private bytes = 0;

	get(id: string | undefined): Outcome | undefined {
		if (id === undefined) return undefined;
		const entry = this.entries.get(id);
		return entry === undefined
			? undefined
			: (deserialize(entry.reply) as Outcome);
	}

	remember(id: string | undefined, outcome: Outcome): void {
		if (id === undefined || this.entries.has(id)) return;
		const idBytes = Buffer.byteLength(id, 'utf8');
		if (idBytes >= MAX_OUTCOME_BYTES) return;

		const reply = serialize(outcome);
		const bytes = idBytes + reply.byteLength;
		if (bytes > MAX_OUTCOME_BYTES) return;

		for (const [oldestId, oldest] of this.entries) {
			if (
				this.entries.size < MAX_OUTCOMES &&
				this.bytes + bytes <= MAX_OUTCOME_BYTES
			)
				break;
			this.entries.delete(oldestId);
			this.bytes -= oldest.bytes;
		}

		this.entries.set(id, { reply, bytes });
		this.bytes += bytes;
	}
}
