import { createHash } from 'node:crypto';
import {
	type RepositoryContext,
	validateWorktreeProperties,
	validateWorktreeSignInRequest,
	type WorktreeProperties,
	type WorktreeSignInRequest,
} from '@terminay/extension-api';
import { isStateReadError } from '../durableFile.js';
import type { WorktreeInsightSourceProvider } from '../extensions/manager.js';
import type { ExtensionWorktreeBroker } from '../extensions/types.js';
import type { GitWorktreeListResult } from '../gitService/types.js';
import {
	readRepositoryGitConfig,
	type RepositoryGitConfig,
} from './gitConfig.js';

/** The slice of the extension host manager this service drives. */
export interface WorktreeInsightHosts {
	worktreeInsightContributions(): readonly WorktreeInsightSourceProvider[];
	onContributionsChanged(listener: () => void | Promise<void>): () => void;
	startWorktreeInsightSource(
		sourceId: string,
		contexts: readonly unknown[],
	): Promise<void>;
	stopWorktreeInsightSource(sourceId: string): Promise<void>;
	setWorktreeInsightContexts(
		sourceId: string,
		contexts: readonly unknown[],
	): Promise<void>;
	notifyWorktreeCredential(sourceId: string, origin: string): Promise<void>;
}

/** Where sign-in tokens live: the server vault, never extension storage. */
export interface WorktreeCredentialVault {
	has(id: string): boolean;
	put(id: string, label: string, value: Uint8Array): Promise<void>;
	read(id: string): Promise<string | undefined>;
	remove(id: string): Promise<void>;
}

/** Extensions whose sign-in prompts the user switched off. */
export interface WorktreePromptPreferences {
	load(): Promise<readonly string[]>;
	save(extensionIds: readonly string[]): Promise<void>;
}

export interface WorktreeSignInPrompt {
	readonly extensionId: string;
	readonly origin: string;
	readonly provider: string;
	readonly tokenPageUrl?: string;
}

export type WorktreeSignInChoice = 'accept' | 'later' | 'never';

export interface WorktreeInsightServiceOptions {
	readonly vault?: WorktreeCredentialVault;
	readonly preferences?: WorktreePromptPreferences;
	/** A worktree's properties, or a project's prompt, changed. */
	readonly onProjectChanged?: (
		projectId: string,
		worktreeId: string | null,
	) => void;
	readonly readGitConfig?: (
		repositoryRoot: string,
	) => Promise<RepositoryGitConfig>;
	readonly onError?: (message: string) => void;
	/** Whether a project is still open; closed projects' contexts are cancelled. */
	readonly isProjectOpen?: (projectId: string) => boolean;
	/** Projects a client has active; their contexts are marked `active`. */
	readonly activeProjectIds?: () => ReadonlySet<string>;
}

interface ProjectContext {
	readonly repositoryId?: string;
	readonly projectId: string;
	readonly context: RepositoryContext;
	readonly fingerprint: string;
	/** Lower-case hostnames of the context's remotes. */
	readonly hosts: ReadonlySet<string>;
}

interface PendingPrompt extends WorktreeSignInPrompt {
	readonly sourceId: string;
}

/**
 * Issues repository contexts to worktree insight sources, keeps what they
 * publish, and owns the sign-in prompt and its credentials.
 *
 * Every value from an extension is validated here, and accepted only for a
 * context this service issued and a worktree in it. Properties are stored per
 * project, so they reach only clients of that project.
 */
export class WorktreeInsightService implements ExtensionWorktreeBroker {
	private hosts: WorktreeInsightHosts | undefined;
	private readonly contexts = new Map<string, ProjectContext>();
	private readonly contextProjects = new Map<string, string>();
	/** projectId → worktreeId → sourceId → properties. */
	private readonly properties = new Map<
		string,
		Map<string, Map<string, WorktreeProperties>>
	>();
	private readonly running = new Set<string>();
	private readonly pending = new Map<string, PendingPrompt>();
	/** Origins the user answered "No, maybe later" for; cleared on restart. */
	private readonly later = new Set<string>();
	private suppressed = new Set<string>();
	private preferencesLoaded: Promise<void> | undefined;
	private reconciling: Promise<void> = Promise.resolve();
	/** The context push scheduled for the next microtask, while it is. */
	private scheduledPush: Promise<void> | undefined;
	private readonly unsubscribe: Array<() => void> = [];
	private readonly contextListeners = new Set<(projectId: string) => void>();
	private disposed = false;

	constructor(private readonly options: WorktreeInsightServiceOptions = {}) {}

	/** Bind the host manager once the extension composition exists. */
	attach(hosts: WorktreeInsightHosts): void {
		this.hosts = hosts;
		this.unsubscribe.push(hosts.onContributionsChanged(() => this.reconcile()));
		void this.reconcile();
	}

	async dispose(): Promise<void> {
		this.disposed = true;
		for (const stop of this.unsubscribe.splice(0)) stop();
		await this.reconcile();
	}

	/**
	 * Called with each Git worktree listing. A project's context is issued on
	 * its first listing and re-issued when its worktrees, branches, upstreams,
	 * heads, or remotes change. Settles once any context it issued has been
	 * sent to the running sources.
	 */
	async observeListing(listing: GitWorktreeListResult): Promise<void> {
		const isOpen = this.options.isProjectOpen;
		if (isOpen !== undefined)
			for (const projectId of [...this.contexts.keys()])
				if (!isOpen(projectId)) this.closeProject(projectId);
		if (
			this.disposed ||
			listing.state !== 'ready' ||
			listing.repositoryRoot === null ||
			listing.repositoryId === null
		) {
			if (listing.state !== 'ready') this.closeProject(listing.projectId);
			return;
		}
		// Before the first await, so the listing that reports the switch, read
		// by the caller in this same turn, already leaves the old branch's
		// properties out.
		this.dropSwitchedBranches(listing);
		const config = await (
			this.options.readGitConfig ?? readRepositoryGitConfig
		)(listing.repositoryRoot);
		const contextId = opaqueId('ctx', listing.projectId, listing.repositoryId);
		const context: RepositoryContext = {
			id: contextId,
			active: this.isActive(listing.projectId),
			repositoryRoot: listing.repositoryRoot,
			remotes: config.remotes.map((remote) => ({ ...remote })),
			worktrees: listing.worktrees
				.filter((worktree) => !worktree.isBare)
				.map((worktree) => {
					const upstream =
						worktree.branch === null
							? undefined
							: config.upstreams.get(worktree.branch);
					return {
						id: worktree.id,
						path: worktree.path,
						branch: worktree.branch,
						upstream: upstream === undefined ? null : { ...upstream },
						head: worktree.head,
					};
				}),
		};
		const fingerprint = JSON.stringify(context);
		const previous = this.contexts.get(listing.projectId);
		if (previous?.fingerprint === fingerprint) return;
		this.contexts.set(listing.projectId, {
			projectId: listing.projectId,
			repositoryId: listing.repositoryId,
			context,
			fingerprint,
			hosts: remoteHosts(context.remotes),
		});
		this.contextProjects.set(contextId, listing.projectId);
		if (previous !== undefined && previous.context.id !== contextId)
			this.contextProjects.delete(previous.context.id);
		this.dropDepartedWorktrees(listing.projectId, context);
		if (
			previous === undefined ||
			JSON.stringify({ ...previous.context, active: false }) !==
				JSON.stringify({ ...context, active: false })
		)
			this.notifyContexts(listing.projectId);
		await this.schedulePush();
	}

	/**
	 * Re-mark contexts after the set of active projects changed. A project
	 * that becomes active is re-issued, which its sources treat as focus.
	 * Settles once any re-issued context has been sent.
	 */
	refreshActivity(): Promise<void> {
		let changed = false;
		for (const [projectId, project] of this.contexts) {
			const active = this.isActive(projectId);
			if (project.context.active === active) continue;
			const context = { ...project.context, active };
			this.contexts.set(projectId, {
				...project,
				context,
				fingerprint: JSON.stringify(context),
			});
			changed = true;
		}
		return changed ? this.schedulePush() : Promise.resolve();
	}

	private isActive(projectId: string): boolean {
		return this.options.activeProjectIds?.().has(projectId) ?? false;
	}

	/** Cancel a project's context and drop everything published for it. */
	closeProject(projectId: string): void {
		const previous = this.contexts.get(projectId);
		if (previous === undefined) return;
		this.contexts.delete(projectId);
		this.contextProjects.delete(previous.context.id);
		if (this.properties.delete(projectId))
			this.options.onProjectChanged?.(projectId, null);
		this.notifyContexts(projectId);
		void this.schedulePush();
	}

	/** Every open project's repository context, as last issued. */
	repositoryContexts(): ReadonlyArray<{
		readonly projectId: string;
		readonly repositoryId?: string;
		readonly context: RepositoryContext;
	}> {
		return [...this.contexts.values()].map((project) => ({
			projectId: project.projectId,
			...(project.repositoryId === undefined
				? {}
				: { repositoryId: project.repositoryId }),
			context: project.context,
		}));
	}

	/** Called with a project id when its repository context is issued, re-issued, or cancelled. */
	onContextsChanged(listener: (projectId: string) => void): () => void {
		this.contextListeners.add(listener);
		return () => this.contextListeners.delete(listener);
	}

	private notifyContexts(projectId: string): void {
		for (const listener of [...this.contextListeners])
			try {
				listener(projectId);
			} catch {
				/* observers cannot affect contexts */
			}
	}

	/** Whether a token is stored for one extension and origin. */
	hasToken(extensionId: string, origin: string): boolean {
		return this.options.vault?.has(credentialId(extensionId, origin)) === true;
	}

	/**
	 * Store a token for one extension and origin, as the sign-in prompt does,
	 * and tell the extension's running sources.
	 */
	async storeToken(
		extensionId: string,
		origin: string,
		provider: string,
		token: string,
	): Promise<void> {
		const value = token.trim();
		if (value.length === 0 || value.length > 4_096 || /\s/.test(value))
			throw new Error('the token is invalid');
		const vault = this.options.vault;
		if (vault === undefined) throw new Error('the server vault is unavailable');
		await vault.put(
			credentialId(extensionId, origin),
			`${provider} token for ${new URL(origin).host}`,
			new TextEncoder().encode(value),
		);
		this.later.delete(origin);
		const prompt = this.pending.get(origin);
		if (prompt?.extensionId === extensionId) {
			this.pending.delete(origin);
			this.notifyPromptChanged(origin, prompt);
		}
	}

	/** Remove a token stored for one extension and origin. */
	async removeToken(extensionId: string, origin: string): Promise<void> {
		const vault = this.options.vault;
		const id = credentialId(extensionId, origin);
		if (vault?.has(id) === true) await vault.remove(id);
	}

	/** Keep only the listed projects' contexts. */
	retainProjects(projectIds: Iterable<string>): void {
		const keep = new Set(projectIds);
		for (const projectId of [...this.contexts.keys()])
			if (!keep.has(projectId)) this.closeProject(projectId);
	}

	/** Properties for each worktree of one project, merged across sources. */
	propertiesFor(projectId: string): ReadonlyMap<string, WorktreeProperties> {
		const result = new Map<string, WorktreeProperties>();
		for (const [worktreeId, bySource] of this.properties.get(projectId) ?? []) {
			const merged: WorktreeProperties = {};
			for (const sourceId of [...bySource.keys()].sort()) {
				const value = bySource.get(sourceId) as WorktreeProperties;
				if (merged.pullRequest === undefined && value.pullRequest !== undefined)
					merged.pullRequest = value.pullRequest;
				if (merged.checks === undefined && value.checks !== undefined)
					merged.checks = value.checks;
			}
			if (merged.pullRequest !== undefined || merged.checks !== undefined)
				result.set(worktreeId, merged);
		}
		return result;
	}

	/** The sign-in prompt, if any, the project's clients should show. */
	signInFor(projectId: string): WorktreeSignInPrompt | undefined {
		const project = this.contexts.get(projectId);
		if (project === undefined) return undefined;
		for (const prompt of this.pending.values())
			if (project.hosts.has(new URL(prompt.origin).hostname.toLowerCase()))
				return publicPrompt(prompt);
		return undefined;
	}

	/** The user's answer to a sign-in prompt shown for a project. */
	async respond(
		projectId: string,
		origin: string,
		choice: WorktreeSignInChoice,
		token?: string,
	): Promise<void> {
		const prompt = this.pending.get(origin);
		if (prompt === undefined || this.signInFor(projectId)?.origin !== origin)
			throw new Error('there is no sign-in prompt for this origin');
		if (choice === 'accept') {
			const value = token?.trim() ?? '';
			if (value.length === 0 || value.length > 4_096 || /\s/.test(value))
				throw new Error('the token is invalid');
			const vault = this.options.vault;
			if (vault === undefined)
				throw new Error('the server vault is unavailable');
			await vault.put(
				credentialId(prompt.extensionId, origin),
				`${prompt.provider} token for ${new URL(origin).host}`,
				new TextEncoder().encode(value),
			);
			this.pending.delete(origin);
			this.notifyPromptChanged(origin, prompt);
			await this.hosts
				?.notifyWorktreeCredential(prompt.sourceId, origin)
				.catch(() => undefined);
			return;
		}
		if (choice === 'later') {
			this.later.add(origin);
			this.pending.delete(origin);
			this.notifyPromptChanged(origin, prompt);
			return;
		}
		await this.setPromptsSuppressed(prompt.extensionId, true);
	}

	/** Extensions whose sign-in prompts are switched off. */
	async suppressedExtensions(): Promise<readonly string[]> {
		await this.loadPreferences();
		return [...this.suppressed].sort();
	}

	async setPromptsSuppressed(
		extensionId: string,
		suppressed: boolean,
	): Promise<void> {
		await this.loadPreferences();
		if (suppressed === this.suppressed.has(extensionId)) return;
		if (suppressed) this.suppressed.add(extensionId);
		else this.suppressed.delete(extensionId);
		await this.options.preferences?.save([...this.suppressed].sort());
		if (!suppressed) return;
		for (const [origin, prompt] of [...this.pending])
			if (prompt.extensionId === extensionId) {
				this.pending.delete(origin);
				this.notifyPromptChanged(origin, prompt);
			}
	}

	// ExtensionWorktreeBroker

	publish: ExtensionWorktreeBroker['publish'] = (request) => {
		if (typeof request.contextId !== 'string') return;
		const projectId = this.contextProjects.get(request.contextId);
		const project =
			projectId === undefined ? undefined : this.contexts.get(projectId);
		if (projectId === undefined || project === undefined) return;
		if (
			typeof request.worktreeId !== 'string' ||
			!project.context.worktrees.some(
				(worktree) => worktree.id === request.worktreeId,
			)
		)
			return;
		const worktreeId = request.worktreeId;
		let value: WorktreeProperties | undefined;
		if (request.properties !== null && request.properties !== undefined) {
			const validated = validateWorktreeProperties(request.properties);
			if (!validated.ok) {
				this.options.onError?.(
					`worktree insight ${request.sourceId}: ${validated.reason}`,
				);
				return;
			}
			value = validated.value;
		}
		const byWorktree =
			this.properties.get(projectId) ??
			new Map<string, Map<string, WorktreeProperties>>();
		const bySource =
			byWorktree.get(worktreeId) ?? new Map<string, WorktreeProperties>();
		const before = JSON.stringify(bySource.get(request.sourceId) ?? null);
		if (value === undefined) bySource.delete(request.sourceId);
		else bySource.set(request.sourceId, value);
		if (before === JSON.stringify(value ?? null)) return;
		if (bySource.size === 0) byWorktree.delete(worktreeId);
		else byWorktree.set(worktreeId, bySource);
		if (byWorktree.size === 0) this.properties.delete(projectId);
		else this.properties.set(projectId, byWorktree);
		this.options.onProjectChanged?.(projectId, worktreeId);
	};

	/** Settles once the request has been admitted as a prompt, or refused. */
	requestSignIn = (
		request: Parameters<ExtensionWorktreeBroker['requestSignIn']>[0],
	): Promise<void> => {
		const validated = validateWorktreeSignInRequest(request.request);
		if (!validated.ok) {
			this.options.onError?.(
				`worktree insight ${request.sourceId}: ${validated.reason}`,
			);
			return Promise.resolve();
		}
		return this.admitPrompt(
			request.extensionId,
			request.sourceId,
			validated.value,
		);
	};

	token: ExtensionWorktreeBroker['token'] = async (request) => {
		if (typeof request.origin !== 'string') return undefined;
		const vault = this.options.vault;
		const id = credentialId(request.extensionId, request.origin);
		if (vault === undefined || !vault.has(id)) return undefined;
		return vault.read(id).catch(() => undefined);
	};

	rejectToken: ExtensionWorktreeBroker['rejectToken'] = async (request) => {
		if (typeof request.origin !== 'string') return;
		const vault = this.options.vault;
		const id = credentialId(request.extensionId, request.origin);
		if (vault?.has(id) === true) await vault.remove(id);
	};

	sourceStopped: NonNullable<ExtensionWorktreeBroker['sourceStopped']> = (
		request,
	) => {
		this.running.delete(request.sourceId);
		for (const [projectId, byWorktree] of this.properties)
			for (const [worktreeId, bySource] of byWorktree)
				if (bySource.delete(request.sourceId)) {
					if (bySource.size === 0) byWorktree.delete(worktreeId);
					this.options.onProjectChanged?.(projectId, worktreeId);
				}
		for (const [projectId, byWorktree] of [...this.properties])
			if (byWorktree.size === 0) this.properties.delete(projectId);
		for (const [origin, prompt] of [...this.pending])
			if (prompt.sourceId === request.sourceId) {
				this.pending.delete(origin);
				this.notifyPromptChanged(origin, prompt);
			}
	};

	/** Start what should run, stop what should not, then re-send contexts. */
	reconcile(): Promise<void> {
		this.reconciling = this.reconciling
			.catch(() => undefined)
			.then(() => this.reconcileNow());
		return this.reconciling;
	}

	private async reconcileNow(): Promise<void> {
		const hosts = this.hosts;
		const wanted =
			this.disposed || hosts === undefined
				? []
				: hosts.worktreeInsightContributions();
		const wantedIds = new Set(
			wanted.map((provider) => provider.contribution.id),
		);
		for (const sourceId of [...this.running]) {
			if (wantedIds.has(sourceId)) continue;
			this.running.delete(sourceId);
			await hosts?.stopWorktreeInsightSource(sourceId).catch(() => undefined);
		}
		const contexts = this.liveContexts();
		for (const sourceId of wantedIds) {
			if (this.running.has(sourceId) || hosts === undefined) continue;
			try {
				await hosts.startWorktreeInsightSource(sourceId, contexts);
				this.running.add(sourceId);
			} catch (error) {
				this.options.onError?.(
					`worktree insight ${sourceId} failed to start: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
	}

	/** Send every running source the live contexts, once for every change made
	 * in this turn. Settles once that push has been sent. */
	private schedulePush(): Promise<void> {
		if (this.scheduledPush !== undefined) return this.scheduledPush;
		const pushed = new Promise<void>((resolve) => {
			queueMicrotask(() => {
				this.scheduledPush = undefined;
				this.reconciling = this.reconciling
					.catch(() => undefined)
					.then(async () => {
						const contexts = this.liveContexts();
						for (const sourceId of this.running)
							await this.hosts
								?.setWorktreeInsightContexts(sourceId, contexts)
								.catch(() => undefined);
					});
				void this.reconciling.then(resolve, resolve);
			});
		});
		this.scheduledPush = pushed;
		return pushed;
	}

	private liveContexts(): RepositoryContext[] {
		return [...this.contexts.values()].map((project) => project.context);
	}

	private dropDepartedWorktrees(
		projectId: string,
		context: RepositoryContext,
	): void {
		const byWorktree = this.properties.get(projectId);
		if (byWorktree === undefined) return;
		const live = new Set(context.worktrees.map((worktree) => worktree.id));
		for (const worktreeId of [...byWorktree.keys()])
			if (!live.has(worktreeId)) {
				byWorktree.delete(worktreeId);
				this.options.onProjectChanged?.(projectId, worktreeId);
			}
		if (byWorktree.size === 0) this.properties.delete(projectId);
	}

	/**
	 * A source's properties for a worktree describe the branch in the context it
	 * was issued: a pull request is found by its branch. Once a listing shows the
	 * worktree on another branch, they describe nothing checked out there, so
	 * they go now. Otherwise they would stay on screen until the source answered
	 * the re-issued context and a client listed again, and that second listing
	 * waits out the refresh ramp, which reaches 20 s.
	 */
	private dropSwitchedBranches(listing: GitWorktreeListResult): void {
		const byWorktree = this.properties.get(listing.projectId);
		const issued = this.contexts.get(listing.projectId)?.context;
		if (byWorktree === undefined || issued === undefined) return;
		for (const worktree of listing.worktrees) {
			if (!byWorktree.has(worktree.id)) continue;
			const before = issued.worktrees.find(
				(candidate) => candidate.id === worktree.id,
			);
			if (before === undefined || before.branch === worktree.branch) continue;
			byWorktree.delete(worktree.id);
			this.options.onProjectChanged?.(listing.projectId, worktree.id);
		}
		if (byWorktree.size === 0) this.properties.delete(listing.projectId);
	}

	private async admitPrompt(
		extensionId: string,
		sourceId: string,
		request: WorktreeSignInRequest,
	): Promise<void> {
		await this.loadPreferences();
		if (
			this.disposed ||
			this.suppressed.has(extensionId) ||
			this.later.has(request.origin) ||
			this.pending.has(request.origin) ||
			this.options.vault?.has(credentialId(extensionId, request.origin)) ===
				true
		)
			return;
		const prompt: PendingPrompt = {
			extensionId,
			sourceId,
			origin: request.origin,
			provider: request.provider,
			...(request.tokenPageUrl === undefined
				? {}
				: { tokenPageUrl: request.tokenPageUrl }),
		};
		this.pending.set(request.origin, prompt);
		this.notifyPromptChanged(request.origin, prompt);
	}

	private notifyPromptChanged(origin: string, _prompt: PendingPrompt): void {
		const host = new URL(origin).hostname.toLowerCase();
		for (const project of this.contexts.values())
			if (project.hosts.has(host))
				this.options.onProjectChanged?.(project.projectId, null);
	}

	private loadPreferences(): Promise<void> {
		this.preferencesLoaded ??= (async () => {
			const stored = await this.options.preferences
				?.load()
				.catch((error): readonly string[] => {
					// A failed read is not an empty list (ADR-0173): saving from it
					// would drop the prompts already suppressed.
					if (isStateReadError(error)) throw error;
					return [];
				});
			for (const extensionId of stored ?? []) this.suppressed.add(extensionId);
		})();
		const loading = this.preferencesLoaded;
		// The next call reads the file again.
		loading.catch(() => {
			if (this.preferencesLoaded === loading) this.preferencesLoaded = undefined;
		});
		return loading;
	}
}

/** The vault id for one extension's token for one origin. */
export function credentialId(extensionId: string, origin: string): string {
	return opaqueId('worktree-token', extensionId, origin);
}

function opaqueId(prefix: string, ...parts: string[]): string {
	const digest = createHash('sha256').update(parts.join('\0')).digest('hex');
	return `${prefix}.${digest.slice(0, 32)}`;
}

function publicPrompt(prompt: PendingPrompt): WorktreeSignInPrompt {
	return Object.freeze({
		extensionId: prompt.extensionId,
		origin: prompt.origin,
		provider: prompt.provider,
		...(prompt.tokenPageUrl === undefined
			? {}
			: { tokenPageUrl: prompt.tokenPageUrl }),
	});
}

/** Hostnames of HTTPS, ssh://, and scp-style remote URLs. */
export function remoteHosts(
	remotes: readonly { readonly url: string }[],
): ReadonlySet<string> {
	const hosts = new Set<string>();
	for (const { url } of remotes) {
		const host = remoteHost(url);
		if (host !== undefined) hosts.add(host);
	}
	return hosts;
}

function remoteHost(url: string): string | undefined {
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
		try {
			return new URL(url).hostname.toLowerCase() || undefined;
		} catch {
			return undefined;
		}
	}
	const scp = /^(?:[^@/]+@)?([^:/]+):/.exec(url);
	return scp === null ? undefined : (scp[1] as string).toLowerCase();
}
