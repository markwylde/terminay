/**
 * The account records store at the configured App Server (ADR-0230). It holds
 * ciphertext only. Every answer is untrusted: sizes, counts and shapes are
 * bounded before anything is used.
 */

export type StoredAccountRecord = Readonly<{
	id: string;
	revision: string;
	ciphertext: string;
}>;

export class AccountRecordsError extends Error {
	readonly code:
		| 'conflict'
		| 'full'
		| 'invalid'
		| 'unauthorized'
		| 'unavailable';
	constructor(code: AccountRecordsError['code'], message: string) {
		super(message);
		this.name = 'AccountRecordsError';
		this.code = code;
	}
}

export const MAX_ACCOUNT_RECORDS = 100;
const RECORD_ID = /^[A-Za-z0-9_-]{43}$/u;
const REVISION = /^[A-Za-z0-9_-]{1,64}$/u;
const CIPHERTEXT = /^[A-Za-z0-9_-]{1,4096}$/u;
const MAX_ANSWER_BYTES = 512 * 1024;
const TIMEOUT_MS = 15_000;

export class AccountRecordsClient {
	constructor(
		private readonly options: Readonly<{
			/** Exact origin of the configured App Server. */
			appServer: string;
			/** `renew` asks for a token other than the one just refused. */
			accessToken: (renew: boolean) => Promise<string>;
			fetch?: typeof fetch;
		}>,
	) {}

	async list(): Promise<readonly StoredAccountRecord[]> {
		const answer = await this.send('GET', '/api/account/records');
		const records = object(answer.body).records;
		if (!Array.isArray(records) || records.length > MAX_ACCOUNT_RECORDS)
			throw unusable();
		const parsed = records.map(parseRecord);
		if (new Set(parsed.map((record) => record.id)).size !== parsed.length)
			throw unusable();
		return parsed;
	}

	async get(id: string): Promise<StoredAccountRecord | null> {
		const answer = await this.send('GET', recordPath(id));
		if (answer.status === 404) return null;
		const record = parseRecord(answer.body);
		if (record.id !== id) throw unusable();
		return record;
	}

	/** Write over exactly `replaces`, or create when it is null. A `conflict`
	 * means the store holds something the caller has not seen. */
	async put(
		id: string,
		ciphertext: string,
		replaces: string | null,
	): Promise<string> {
		const answer = await this.send('PUT', recordPath(id), {
			body: JSON.stringify({ ciphertext }),
			headers: {
				'content-type': 'application/json',
				...(replaces === null
					? { 'if-none-match': '*' }
					: { 'if-match': `"${replaces}"` }),
			},
		});
		// Deleted since it was read: that is a change the caller has not seen.
		if (answer.status === 404) throw conflict();
		const written = object(answer.body);
		if (written.id !== id || !matches(written.revision, REVISION))
			throw unusable();
		return written.revision;
	}

	/** Deleting what is already gone is done. */
	async remove(id: string, revision: string): Promise<void> {
		await this.send('DELETE', recordPath(id), {
			headers: { 'if-match': `"${revision}"` },
		});
	}

	async removeAll(): Promise<void> {
		await this.send('DELETE', '/api/account');
	}

	private async send(
		method: string,
		path: string,
		init: Readonly<{ body?: string; headers?: Record<string, string> }> = {},
	): Promise<Readonly<{ status: number; body: unknown }>> {
		let answer = await this.attempt(method, path, init, false);
		if (answer.status === 401)
			answer = await this.attempt(method, path, init, true);
		const { status, body } = answer;
		if (status >= 200 && status < 300) return answer;
		if (status === 404) {
			// The store says so in its own words; a missing route does not.
			if (object(body).error === 'not_found' && path.includes('/records/'))
				return answer;
			throw unavailable();
		}
		if (status === 412) throw conflict();
		if (status === 401)
			throw new AccountRecordsError(
				'unauthorized',
				'Sign in again to continue.',
			);
		if (status === 409)
			throw new AccountRecordsError(
				'full',
				'This account already syncs as many servers as it can hold.',
			);
		throw status === 429 || status >= 500 ? unavailable() : unusable();
	}

	private async attempt(
		method: string,
		path: string,
		init: Readonly<{ body?: string; headers?: Record<string, string> }>,
		renew: boolean,
	): Promise<Readonly<{ status: number; body: unknown }>> {
		const token = await this.options.accessToken(renew);
		let response: Response;
		let text: string;
		try {
			response = await (this.options.fetch ?? fetch)(
				`${this.options.appServer}${path}`,
				{
					method,
					headers: { ...init.headers, authorization: `Bearer ${token}` },
					...(init.body === undefined ? {} : { body: init.body }),
					cache: 'no-store',
					credentials: 'omit',
					redirect: 'error',
					referrerPolicy: 'no-referrer',
					signal: AbortSignal.timeout(TIMEOUT_MS),
				},
			);
			text = await readBounded(response);
		} catch (error) {
			if (error instanceof AccountRecordsError) throw error;
			throw unavailable();
		}
		if (text === '') return { status: response.status, body: {} };
		try {
			return { status: response.status, body: JSON.parse(text) };
		} catch {
			// A proxy's error page is an outage, not an answer.
			if (response.ok) throw unusable();
			return { status: response.status, body: {} };
		}
	}
}

async function readBounded(response: Response): Promise<string> {
	if (response.body === null) return '';
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return Buffer.concat(chunks).toString('utf8');
		size += value.byteLength;
		if (size > MAX_ANSWER_BYTES) {
			await reader.cancel().catch(() => undefined);
			throw unusable();
		}
		chunks.push(value);
	}
}

function recordPath(id: string): string {
	if (!RECORD_ID.test(id)) throw new TypeError('Synced record id is invalid.');
	return `/api/account/records/${id}`;
}

function parseRecord(value: unknown): StoredAccountRecord {
	const input = object(value);
	if (
		!matches(input.id, RECORD_ID) ||
		!matches(input.revision, REVISION) ||
		!matches(input.ciphertext, CIPHERTEXT)
	)
		throw unusable();
	return Object.freeze({
		id: input.id,
		revision: input.revision,
		ciphertext: input.ciphertext,
	});
}

function matches(value: unknown, pattern: RegExp): value is string {
	return typeof value === 'string' && pattern.test(value);
}

function object(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw unusable();
	return value as Record<string, unknown>;
}

function conflict(): AccountRecordsError {
	return new AccountRecordsError(
		'conflict',
		'Another device changed this server’s sync at the same time. Try again.',
	);
}
function unavailable(): AccountRecordsError {
	return new AccountRecordsError(
		'unavailable',
		'Synced servers could not be reached. Check your connection and try again.',
	);
}
function unusable(): AccountRecordsError {
	return new AccountRecordsError(
		'invalid',
		'The sync service sent an answer Terminay cannot use.',
	);
}
