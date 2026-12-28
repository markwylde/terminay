import type {
	ForgeAccount,
	ForgeComment,
	ForgeCredentialSource,
	ForgeImage,
	ForgeItemDetail,
	ForgeItemReference,
	ForgeItemState,
	ForgeItemSummary,
	ForgeLabel,
	ForgePage,
	ForgeQuery,
	ForgeRemote,
	ForgeSourceRuntime,
	WorktreeCredentials,
} from '@terminay/extension-api';
import { isSafeHttpsUrl } from './https.js';
import { type ImageResponse, isAttachmentPath, readImage } from './image.js';
import { type GiteaCommitStatus, toChecks } from './mapping.js';
import type { GiteaProbe } from './probe.js';
import { parseRemoteUrl } from './remote.js';
import type { TeaTokenStore } from './teaConfig.js';

/** A fetch that also exposes response headers, for `X-Total-Count`. */
export type ForgeFetch = (
	input: string,
	init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{
	readonly status: number;
	readonly ok: boolean;
	readonly headers?: { get(name: string): string | null };
	json(): Promise<unknown>;
} & Partial<Pick<ImageResponse, 'body' | 'arrayBuffer'>>>;

export interface GiteaForgeOptions {
	fetch: ForgeFetch;
	probe: GiteaProbe;
	tea: TeaTokenStore;
	credentials: WorktreeCredentials;
	/** How long one origin's account lookup may take. */
	accountTimeoutMs?: number;
}

const REQUEST_TIMEOUT_MS = 15_000;
/** Status reads stay well inside Terminay's 15 s forge call: each one, and all of a call's together. */
const STATUS_TIMEOUT_MS = 5_000;
const STATUS_DEADLINE_MS = 10_000;
/** Under the host's 15 s call limit, so a silent origin does not abort the whole account list. */
const ACCOUNT_TIMEOUT_MS = 10_000;
const CHECK_CONCURRENCY = 6;
const MAX_COMMENTS = 10;
/** A login the host accepts in an account list. */
const LOGIN = /^[^\s\p{Cc}]{1,128}$/u;
/** The most search matches read and sorted at once, before windowing by update time. */
const READ_AHEAD = 500;
const SEARCH_LIMIT = 50;
const SEARCH_CONCURRENCY = 6;
/** The bound on a window that cannot be narrowed: more than a reading updated in one second. */
const MAX_SEARCH_PAGES = 100;
/** How many times an empty reading moves on before the page is answered empty. */
const MAX_EMPTY_READINGS = 3;
const DAY_MS = 86_400_000;
/** Longer than any Gitea `owner/repo`, and short enough for the cursor. */
const MAX_REPOSITORY_NAME = 512;

class Unauthorized extends Error {}

interface Credential {
	token: string;
	source: ForgeCredentialSource;
}

/** One Gitea issue or pull request as `/repos/issues/search` returns it. */
interface GiteaIssue {
	number?: unknown;
	title?: unknown;
	html_url?: unknown;
	state?: unknown;
	body?: unknown;
	comments?: unknown;
	created_at?: unknown;
	updated_at?: unknown;
	user?: { login?: unknown } | null;
	labels?: Array<{ name?: unknown; color?: unknown }> | null;
	repository?: { owner?: unknown; name?: unknown; full_name?: unknown } | null;
	pull_request?: { merged?: unknown; draft?: unknown } | null;
}

interface GiteaPull {
	number?: unknown;
	draft?: unknown;
	merged?: unknown;
	state?: unknown;
	head?: { ref?: unknown; sha?: unknown; repo?: { owner?: { login?: unknown } | null; name?: unknown } | null } | null;
	base?: { ref?: unknown } | null;
}

/** An item's place among results: its repository and number. */
type ItemKey = readonly [repository: string, number: number];

/**
 * How far the pages of a query have got. Everything updated after `u` has been
 * returned, and at `u` everything up to `k`; without `k`, all of `u` too. `t`
 * is the total the first page reported.
 */
interface Cursor {
	u: number;
	k?: ItemKey;
	t?: number;
}

/**
 * The Gitea forge source (ADR-0106). Accounts are the tea logins and tokens
 * stored through sign-in, one per origin, choosing the credential the insight
 * source uses: tea first, then sign-in. Every call is HTTPS to the origin;
 * nothing runs `tea`.
 */
export function createGiteaForgeSource(options: GiteaForgeOptions): ForgeSourceRuntime & {
	/** Origins seen through claims or sign-in, which may hold a stored token. */
	readonly knownOrigins: Set<string>;
} {
	const knownOrigins = new Set<string>();
	const logins = new Map<string, string>();
	/** The owners last learned for each origin. */
	const learnedOwners = new Map<string, string[]>();

	const credential = async (origin: string): Promise<Credential | undefined> => {
		const tea = await options.tea.token(origin);
		if (tea !== undefined) return { token: tea, source: 'cli-config' };
		const stored = await options.credentials.token(origin);
		if (stored !== undefined && stored.length > 0)
			return { token: stored, source: 'sign-in' };
		return undefined;
	};

	const reject = async (origin: string, value: Credential) => {
		// Who the refused token belonged to says nothing about the next one.
		logins.delete(origin);
		learnedOwners.delete(origin);
		if (value.source === 'cli-config') options.tea.reject(origin);
		else await options.credentials.reject(origin);
	};

	const get = async (
		origin: string,
		path: string,
		token: string,
		signal: AbortSignal,
		timeoutMs = REQUEST_TIMEOUT_MS,
	): Promise<{ body: unknown; total: number | undefined }> => {
		const response = await options.fetch(`${origin}/api/v1${path}`, {
			headers: { accept: 'application/json', authorization: `token ${token}` },
			signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
		});
		if (response.status === 401) throw new Unauthorized('unauthorized');
		if (!response.ok) throw new Error(`Gitea answered ${response.status}`);
		const header = response.headers?.get('x-total-count')?.trim();
		const total = header ? Number(header) : Number.NaN;
		return {
			body: await response.json(),
			total: Number.isSafeInteger(total) && total >= 0 ? total : undefined,
		};
	};

	/** The reads behind a call's pull request facts; its status reads share one deadline. */
	const factReads = (origin: string, token: string, signal: AbortSignal) => {
		const statusSignal = AbortSignal.any([signal, AbortSignal.timeout(STATUS_DEADLINE_MS)]);
		return {
			pull: (path: string) => get(origin, path, token, signal).then((value) => value.body),
			status: (path: string) => get(origin, path, token, statusSignal, STATUS_TIMEOUT_MS).then((value) => value.body),
		};
	};

	/** Run with the account's credential; a 401 rejects that credential. */
	const withCredential = async <T>(
		origin: string,
		work: (token: string) => Promise<T>,
	): Promise<T> => {
		const value = await credential(origin);
		if (value === undefined) throw new Error(`no Gitea account for ${origin}`);
		try {
			return await work(value.token);
		} catch (error) {
			if (error instanceof Unauthorized) {
				await reject(origin, value);
				throw new Error(`${origin} refused the Gitea token`);
			}
			throw error;
		}
	};

	const login = async (origin: string, token: string, signal: AbortSignal) => {
		const known = logins.get(origin);
		if (known !== undefined) return known;
		const user = (await get(origin, '/user', token, signal)).body as { login?: unknown };
		if (typeof user?.login !== 'string' || user.login.length === 0)
			throw new Error('Gitea did not say who the token belongs to');
		logins.set(origin, user.login);
		return user.login;
	};

	return {
		knownOrigins,

		async accounts(signal) {
			// One deadline for the whole list, reading credentials included.
			const bounded = AbortSignal.any([signal, AbortSignal.timeout(options.accountTimeoutMs ?? ACCOUNT_TIMEOUT_MS)]);
			const origins = new Set([...(await options.tea.origins()), ...knownOrigins]);
			const account = async (origin: string): Promise<ForgeAccount | undefined> => {
				const value = await credential(origin);
				if (value === undefined) return undefined;
				/** The login tea recorded, when this is tea's token and the host would accept the name. */
				const recorded = async () => {
					if (value.source !== 'cli-config') return undefined;
					const user = await options.tea.user(origin);
					return user !== undefined && LOGIN.test(user) ? user : undefined;
				};
				const found = async (state: ForgeAccount['state'], owners: string[], name = logins.get(origin)): Promise<ForgeAccount> => ({
					origin,
					login: name ?? (await recorded()) ?? 'unknown',
					credentialSource: value.source,
					state,
					owners,
				});
				try {
					const name = await login(origin, value.token, bounded);
					const orgs = (await get(origin, '/user/orgs?limit=50', value.token, bounded)).body;
					const owners = [
						name,
						...(Array.isArray(orgs)
							? orgs
									.map((org) => (org as { username?: unknown; name?: unknown }).username ?? (org as { name?: unknown }).name)
									.filter((owner): owner is string => typeof owner === 'string' && owner.length > 0)
							: []),
					].slice(0, 50);
					learnedOwners.set(origin, owners);
					return found('ready', owners);
				} catch (error) {
					if (signal.aborted) throw error;
					if (error instanceof Unauthorized) {
						const refused = logins.get(origin);
						await reject(origin, value);
						return found('rejected', [], refused);
					}
					// The origin could not be asked. The account stays, so that its
					// queries fail and the list names it.
					const name = logins.get(origin);
					return found('ready', learnedOwners.get(origin) ?? (name === undefined ? [] : [name]));
				}
			};
			const accounts = await Promise.all([...origins].map(account));
			return accounts.filter((found) => found !== undefined);
		},

		async claim(remote: ForgeRemote, signal) {
			const parsed = parseRemoteUrl(remote.url);
			if (parsed === undefined) return null;
			const isGitea = await options.probe.isGitea(parsed.origin, signal);
			// Unreachable is not "not Gitea": fail, so Terminay asks again later.
			if (isGitea === undefined) throw new Error(`could not reach ${parsed.origin} to tell whether it is Gitea`);
			if (!isGitea) return null;
			knownOrigins.add(parsed.origin);
			return { origin: parsed.origin, owner: parsed.owner, name: parsed.repo };
		},

		query(query: ForgeQuery, signal: AbortSignal): Promise<ForgePage> {
			return withCredential(query.origin, async (token) => {
				const reads = factReads(query.origin, token, signal);
				const streams = searchStreams(query);
				const found = await readPage(streams, decodeCursor(query.cursor), query.pageSize, (params) =>
					get(query.origin, `/repos/issues/search?${params}`, token, signal),
				);
				let items = found.items
					.map((issue) => toSummary(issue, query))
					.filter((item): item is ForgeItemSummary => item !== undefined)
					.filter((item) => matchesQuery(item, query));
				if (query.kind === 'pullRequest') {
					await addPullRequestFacts(items, reads);
					// A pull request is listed only with its branches.
					items = items.filter((item) => item.pullRequest !== undefined);
				}
				return {
					items,
					...(found.next === undefined ? {} : { nextCursor: found.next }),
					...(found.total === undefined || hasClientFilter(query) ? {} : { totalCount: found.total }),
				};
			});
		},

		detail(reference: ForgeItemReference, signal: AbortSignal): Promise<ForgeItemDetail> {
			return withCredential(reference.origin, async (token) => {
				const reads = factReads(reference.origin, token, signal);
				const base = `/repos/${encodeURIComponent(reference.owner)}/${encodeURIComponent(reference.name)}`;
				const issue = (await get(reference.origin, `${base}/issues/${reference.number}`, token, signal)).body as GiteaIssue;
				const summary = toSummary(
					{ ...issue, repository: { owner: reference.owner, name: reference.name } },
					{ kind: reference.kind, origin: reference.origin },
				);
				if (summary === undefined) throw new Error('Gitea answered with an item Terminay cannot read');
				if (reference.kind === 'pullRequest') {
					await addPullRequestFacts([summary], reads);
					if (summary.pullRequest === undefined) throw new Error('Gitea did not answer with the pull request');
				}
				// The most recent comments, oldest first.
				const count = typeof issue.comments === 'number' ? issue.comments : 0;
				const page = Math.max(1, Math.ceil(count / MAX_COMMENTS));
				const raw = count === 0
					? []
					: ((await get(reference.origin, `${base}/issues/${reference.number}/comments?limit=${MAX_COMMENTS}&page=${page}`, token, signal)).body as unknown[]);
				const comments: ForgeComment[] = (Array.isArray(raw) ? raw : [])
					.map((comment) => comment as { user?: { login?: unknown }; created_at?: unknown; body?: unknown })
					.filter((comment) => typeof comment.body === 'string' && typeof comment.created_at === 'string')
					.map((comment) => ({
						author: typeof comment.user?.login === 'string' ? comment.user.login : 'unknown',
						createdAt: comment.created_at as string,
						body: (comment.body as string).slice(0, 8_192),
					}))
					.slice(-MAX_COMMENTS);
				return {
					summary,
					body: typeof issue.body === 'string' ? issue.body.slice(0, 65_536) : '',
					comments,
				};
			});
		},

		/**
		 * One attachment the item refers to (ADR-0176). Gitea accepts the API
		 * token on attachment downloads; nothing outside the item's repository
		 * attachments or the global attachment route is fetched. A refusal here
		 * does not reject the token, since Gitea answers 404 for an attachment
		 * the account cannot read.
		 */
		async image(reference: ForgeItemReference, url: string, signal: AbortSignal): Promise<ForgeImage> {
			const repository = `/${reference.owner}/${reference.name}/attachments/`;
			if (!isAttachmentPath(url, reference.origin, [repository, '/attachments/']))
				throw new Error('Gitea serves item images only from attachments');
			const value = await credential(reference.origin);
			if (value === undefined) throw new Error(`no Gitea account for ${reference.origin}`);
			const response = await options.fetch(url, {
				headers: { accept: 'image/*', authorization: `token ${value.token}` },
				signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
			});
			if (!response.ok) throw new Error(`Gitea answered ${response.status}`);
			return readImage(response);
		},
	};
}

/** The search requests a query needs: one, or four for Involved. */
export function searchStreams(query: Pick<ForgeQuery, 'kind' | 'scope' | 'state' | 'owners' | 'repositories' | 'text'>): URLSearchParams[] {
	const base = new URLSearchParams();
	base.set('type', query.kind === 'pullRequest' ? 'pulls' : 'issues');
	// Gitea has no merged filter; merged is closed, narrowed after.
	base.set('state', query.state === 'merged' ? 'closed' : query.state);
	const owner = singleOwner(query);
	if (owner !== undefined) base.set('owner', owner);
	if (query.text !== undefined && query.text.length > 0) base.set('q', query.text);
	const flag = (name: string) => {
		const params = new URLSearchParams(base);
		params.set(name, 'true');
		return params;
	};
	switch (query.scope) {
		case 'reviewRequested':
			return [flag('review_requested')];
		case 'authored':
			return [flag('created')];
		case 'assigned':
			return [flag('assigned')];
		case 'mentioned':
			return [flag('mentioned')];
		case 'involved':
			return [flag('created'), flag('assigned'), flag('mentioned'), flag('review_requested')];
		default:
			return [base];
	}
}

/** The one owner every narrowing names, when there is exactly one. */
function singleOwner(query: Pick<ForgeQuery, 'owners' | 'repositories'>): string | undefined {
	const owners = new Set<string>([
		...(query.owners ?? []).map((owner) => owner.toLowerCase()),
		...(query.repositories ?? []).map((repository) => repository.owner.toLowerCase()),
	]);
	return owners.size === 1 ? [...owners][0] : undefined;
}

function hasClientFilter(query: ForgeQuery): boolean {
	return (
		query.state === 'merged' ||
		query.repositories !== undefined ||
		(query.owners !== undefined && query.owners.length > 1)
	);
}

function decodeCursor(value: string | undefined): Cursor | undefined {
	if (value === undefined) return undefined;
	try {
		const parsed = JSON.parse(value) as Partial<Cursor> | null;
		if (!Number.isSafeInteger(parsed?.u)) return undefined;
		const { u, k, t } = parsed as Cursor;
		return {
			u,
			...(Array.isArray(k) && typeof k[0] === 'string' && Number.isSafeInteger(k[1]) ? { k } : {}),
			...(Number.isSafeInteger(t) && (t as number) >= 0 ? { t } : {}),
		};
	} catch {
		return undefined;
	}
}

/** When an item was last updated. Gitea writes its own UTC offset, so strings do not order. */
function updatedAt(issue: GiteaIssue): number {
	return Date.parse(String(issue.updated_at));
}

/** Whether an item has a place in the order that a cursor can record. */
function isPageable(issue: GiteaIssue): boolean {
	return Number.isSafeInteger(issue.number) && !Number.isNaN(updatedAt(issue)) && itemKey(issue)[0].length <= MAX_REPOSITORY_NAME;
}

function itemKey(issue: GiteaIssue): ItemKey {
	const repository = issue.repository;
	const name = typeof repository?.full_name === 'string'
		? repository.full_name
		: `${repoOwner(repository)}/${String(repository?.name)}`;
	return [name.toLowerCase(), Number(issue.number)];
}

const compareKeys = (left: ItemKey, right: ItemKey) =>
	left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : left[1] - right[1];

/** Most recently updated first. */
const ITEM_ORDER = (left: GiteaIssue, right: GiteaIssue) =>
	updatedAt(right) - updatedAt(left) || compareKeys(itemKey(left), itemKey(right));

function isPast(issue: GiteaIssue, cursor: Cursor): boolean {
	const at = updatedAt(issue);
	if (at !== cursor.u) return at < cursor.u;
	return cursor.k !== undefined && compareKeys(itemKey(issue), cursor.k) > 0;
}

type FetchSearch = (params: string) => Promise<{ body: unknown; total: number | undefined }>;

const searchTime = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/u, 'Z');

/**
 * One search's matches updated no later than `before`. Gitea orders them by
 * creation and cannot be asked otherwise, so they are all read. When there are
 * more than `READ_AHEAD`, only those updated since a floor are, the floor
 * chosen so that at least `want` of them are read: `items` then holds every
 * match from `floor` to `before`.
 */
async function readNewest(
	stream: URLSearchParams,
	before: number | undefined,
	want: number,
	fetchSearch: FetchSearch,
): Promise<{ items: GiteaIssue[]; floor: number; total: number | undefined }> {
	const ask = async (since: number | undefined, page: number) => {
		const params = new URLSearchParams(stream);
		if (since !== undefined) params.set('since', searchTime(since));
		if (before !== undefined) params.set('before', searchTime(Math.ceil(before / 1_000) * 1_000));
		params.set('page', String(page));
		params.set('limit', String(SEARCH_LIMIT));
		const answer = await fetchSearch(params.toString());
		return { items: Array.isArray(answer.body) ? (answer.body as GiteaIssue[]) : [], total: answer.total };
	};
	const readAll = async (
		since: number | undefined,
		first: Awaited<ReturnType<typeof ask>>,
		again = true,
	): Promise<GiteaIssue[]> => {
		const items = [...first.items];
		if (first.total === undefined) {
			// A page as long as the first may be a full one, whatever the server's cap.
			for (let page = 2, last = first.items.length; last > 0 && last >= first.items.length && page <= MAX_SEARCH_PAGES; page += 1) {
				const answer = await ask(since, page);
				items.push(...answer.items);
				last = answer.items.length;
			}
			return items;
		}
		// A server may cap pages below the limit asked for.
		const size = first.items.length;
		if (size === 0) return items;
		const pages = Math.min(MAX_SEARCH_PAGES, Math.ceil(first.total / size));
		for (let page = 2; page <= pages; page += SEARCH_CONCURRENCY) {
			const batch = Array.from({ length: Math.min(SEARCH_CONCURRENCY, pages - page + 1) }, (_, index) => ask(since, page + index));
			for (const answer of await Promise.all(batch)) {
				items.push(...answer.items);
				// An item leaving mid-read shifts the later ones up a place, past a
				// page already read, so read once more and keep both readings.
				if (again && answer.total !== undefined && answer.total < first.total)
					return [...items, ...(await readAll(since, await ask(since, 1), false))];
			}
		}
		return items;
	};

	const whole = await ask(undefined, 1);
	const total = whole.total;
	if (total === undefined || total <= READ_AHEAD)
		return { items: await readAll(undefined, whole), floor: -Infinity, total };

	// Widen or narrow the window, in whole seconds, until it holds a reading.
	const end = Math.floor((before ?? Date.now()) / 1_000) * 1_000;
	let narrow = 0;
	let wide: number | undefined;
	let span = DAY_MS;
	for (;;) {
		const since = Math.max(0, end - span);
		const window = await ask(since, 1);
		const count = window.total ?? window.items.length;
		if (count > READ_AHEAD && span > 1_000) wide = span;
		else if (count < want && since > 0) narrow = span;
		else return { items: await readAll(since, window), floor: since > 0 ? since : -Infinity, total };
		// Too many within a second of too few: the wider window is read whole.
		if (wide !== undefined && wide - narrow <= 1_000) {
			const floor = Math.max(0, end - wide);
			const first = floor === since ? window : await ask(floor, 1);
			return { items: await readAll(floor, first), floor: floor > 0 ? floor : -Infinity, total };
		}
		span = wide === undefined ? narrow * 8 : Math.floor((narrow + wide) / 2_000) * 1_000 || 1_000;
	}
}

/**
 * One page across a query's searches, most recently updated first, without the
 * items of earlier pages. An item several searches match is taken once. The
 * page reaches no lower than the highest floor, below which some search has
 * matches it has not read.
 */
async function readPage(
	streams: readonly URLSearchParams[],
	cursor: Cursor | undefined,
	pageSize: number,
	fetchSearch: FetchSearch,
): Promise<{ items: GiteaIssue[]; next?: string; total?: number }> {
	const limit = Math.max(1, Math.min(50, pageSize));
	let after = cursor;
	let total = cursor?.t;
	for (let reading = 1; ; reading += 1) {
		const reads = await Promise.all(streams.map((stream) => readNewest(stream, after?.u, limit + 1, fetchSearch)));
		if (after === undefined && streams.length === 1) total = reads[0]?.total;
		const floor = Math.max(...reads.map((read) => read.floor));
		const matches = new Map<string, GiteaIssue>();
		for (const issue of reads.flatMap((read) => read.items).filter(isPageable)) matches.set(itemKey(issue).join('#'), issue);
		const from = after;
		const left = [...matches.values()]
			.filter((issue) => updatedAt(issue) >= floor && (from === undefined || isPast(issue, from)))
			.sort(ITEM_ORDER);
		const items = left.slice(0, limit);
		const last = items.at(-1);
		const next: Cursor | undefined = left.length > limit && last !== undefined
			? { u: updatedAt(last), k: itemKey(last) }
			: floor === -Infinity ? undefined : { u: floor };
		if (items.length === 0 && next !== undefined && reading < MAX_EMPTY_READINGS) {
			after = next;
			continue;
		}
		return {
			items,
			...(next === undefined ? {} : { next: JSON.stringify(total === undefined ? next : { ...next, t: total }) }),
			...(total === undefined ? {} : { total }),
		};
	}
}

function repoOwner(repository: GiteaIssue['repository']): string {
	const owner = repository?.owner;
	if (typeof owner === 'string') return owner;
	if (typeof owner === 'object' && owner !== null && typeof (owner as { login?: unknown }).login === 'string')
		return (owner as { login: string }).login;
	return '';
}

function toSummary(
	issue: GiteaIssue,
	query: { kind: ForgeQuery['kind']; origin: string },
): ForgeItemSummary | undefined {
	const repository = issue.repository;
	const fullName = typeof repository?.full_name === 'string' ? repository.full_name.split('/') : undefined;
	const owner = fullName?.[0] ?? repoOwner(repository);
	const name = fullName?.[1] ?? (typeof repository?.name === 'string' ? repository.name : '');
	if (
		!Number.isSafeInteger(issue.number) ||
		(issue.number as number) < 1 ||
		typeof issue.title !== 'string' ||
		!isSafeHttpsUrl(issue.html_url) ||
		owner.length === 0 ||
		name.length === 0 ||
		typeof issue.created_at !== 'string' ||
		typeof issue.updated_at !== 'string'
	)
		return undefined;
	const isPull = issue.pull_request != null;
	if ((query.kind === 'pullRequest') !== isPull) return undefined;
	let state: ForgeItemState = issue.state === 'closed' ? 'closed' : 'open';
	if (isPull && issue.pull_request?.merged === true) state = 'merged';
	else if (isPull && state === 'open' && issue.pull_request?.draft === true) state = 'draft';
	const labels: ForgeLabel[] = (issue.labels ?? [])
		.filter((label) => typeof label.name === 'string' && typeof label.color === 'string' && /^#?[0-9a-fA-F]{6}$/u.test(label.color))
		.map((label) => ({ name: (label.name as string).slice(0, 64), color: (label.color as string).replace(/^#/u, '').toLowerCase() }))
		.slice(0, 20);
	return {
		reference: { kind: query.kind, origin: query.origin, owner, name, number: issue.number as number },
		title: issue.title.slice(0, 512),
		url: issue.html_url,
		state,
		author: typeof issue.user?.login === 'string' ? issue.user.login : 'unknown',
		labels,
		comments: typeof issue.comments === 'number' && issue.comments >= 0 ? issue.comments : 0,
		createdAt: issue.created_at,
		updatedAt: issue.updated_at,
	};
}

/** Narrowings Gitea's search cannot express, applied to the page. */
function matchesQuery(item: ForgeItemSummary, query: ForgeQuery): boolean {
	if (query.state === 'merged' && item.state !== 'merged') return false;
	if (query.state === 'closed' && item.state === 'merged') return false;
	const owner = item.reference.owner.toLowerCase();
	if (query.owners !== undefined && !query.owners.some((value) => value.toLowerCase() === owner))
		return false;
	if (
		query.repositories !== undefined &&
		!query.repositories.some(
			(repository) =>
				repository.owner.toLowerCase() === owner &&
				repository.name.toLowerCase() === item.reference.name.toLowerCase(),
		)
	)
		return false;
	return true;
}

/** Head and base branches, and checks for open pull requests. */
async function addPullRequestFacts(
	items: ForgeItemSummary[],
	reads: { pull(path: string): Promise<unknown>; status(path: string): Promise<unknown> },
): Promise<void> {
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const item = items[next++] as ForgeItemSummary;
			const base = `/repos/${encodeURIComponent(item.reference.owner)}/${encodeURIComponent(item.reference.name)}`;
			try {
				const pull = (await reads.pull(`${base}/pulls/${item.reference.number}`)) as GiteaPull;
				const headRef = pull.head?.ref;
				const baseRef = pull.base?.ref;
				if (typeof headRef !== 'string' || typeof baseRef !== 'string') continue;
				const headRepo = pull.head?.repo;
				const sha = typeof pull.head?.sha === 'string' && /^[0-9a-f]{7,64}$/iu.test(pull.head.sha) ? pull.head.sha : undefined;
				let checks: ReturnType<typeof toChecks>;
				if (sha !== undefined && (item.state === 'open' || item.state === 'draft')) {
					try {
						const status = (await reads.status(`${base}/commits/${encodeURIComponent(sha)}/status?limit=100`)) as { statuses?: unknown };
						checks = Array.isArray(status?.statuses)
							? toChecks(status.statuses as GiteaCommitStatus[], item.reference.origin)
							: undefined;
					} catch {
						/* the checks summary is optional: keep the branches */
					}
				}
				item.pullRequest = {
					headBranch: headRef,
					baseBranch: baseRef,
					headOwner: typeof headRepo?.owner?.login === 'string' ? headRepo.owner.login : item.reference.owner,
					headName: typeof headRepo?.name === 'string' ? headRepo.name : item.reference.name,
					...(sha === undefined ? {} : { headCommit: sha }),
					...(checks === undefined ? {} : { checks }),
				};
			} catch {
				/* no facts: the query drops it and the detail fails */
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, items.length) }, worker));
}
