import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, parse } from 'node:path';
import type { ProtocolId } from '@terminay/protocol';
import {
	isProtectedTerminalEnvironmentName,
	type NewTerminalCwdPolicy,
	type ResolvedShellProfile,
	type ShellProfileCatalogue,
	type ShellStartupMode,
	type ShellStartupModeFamily,
	SYSTEM_SHELL_PROFILE_ID,
	shellStartupModeFamily,
} from '../shellProfiles/index.js';
import {
	generalFolderId,
	type WorkspacePanel,
	type WorkspaceProjectKind,
	type WorkspaceState,
} from '../workspace.js';
import { FolderRootError } from '../folderRoots.js';
import { TerminalServiceError } from './errors.js';
import {
	SHELL_INTEGRATION_ENVIRONMENT_NAMES,
	type ShellIntegration,
} from './shellIntegration.js';
import type { TerminalDimensions, TerminalIdentity } from './types.js';

const MAX_CWD_LENGTH = 4_096;

export interface ShellProfileLaunchAuthority {
	/** Return one immutable catalogue/settings view for this resolution. */
	readonly catalogue: () => Promise<ShellProfileCatalogue>;
	/** Revalidate and resolve the selected entry on the server immediately before spawn. */
	readonly resolveProfile: (
		profileId: ProtocolId,
		catalogue: ShellProfileCatalogue,
	) => Promise<ResolvedShellProfile>;
}

export interface TerminalLaunchPathAuthority {
	readonly canonicalDirectory: (path: string) => Promise<string | null>;
	readonly homeDirectory: () => Promise<string | null>;
	readonly isRoot: (path: string) => boolean;
}

export interface TerminalLaunchResolverOptions {
	readonly serverId: ProtocolId;
	readonly profiles: ShellProfileLaunchAuthority;
	readonly workspaceSnapshot: () => WorkspaceState;
	readonly observeTerminalCwd?: (
		sessionId: ProtocolId,
	) => Promise<string | null>;
	readonly pathAuthority?: TerminalLaunchPathAuthority;
	/** The canonical root of a folder of a project, when that root is a linked
	 * folder's worktree; null when the folder's root is the project root. The
	 * server resolves it from the folder id alone (ADR-0050). Absent means every
	 * folder starts terminals at the project root. */
	readonly folderWorktreeRoot?: (
		projectId: ProtocolId,
		folderId: ProtocolId,
	) => Promise<string | null>;
	readonly defaultEnvironment?: Readonly<Record<string, string | undefined>>;
	/** Environment that depends on the server's state when a terminal is
	 * launched, laid over the default environment and under the shell profile:
	 * a profile overrides or removes it by the ordinary rules. */
	readonly baselineEnvironment?: () =>
		| Readonly<Record<string, string>>
		| undefined;
	/** Host-owned, per-session environment added after shell-profile resolution.
	 * This is reserved for ephemeral capability material which must not be
	 * expressible or overridden by a user shell profile. `placement` is read
	 * from the canonical workspace snapshot, never from the launch intent, so a
	 * host may derive authority (such as MCP workspace scope, ADR-0030) from it. */
	readonly environmentFor?: (
		intent: TerminalLaunchIntent,
		placement: TerminalLaunchPlacement,
	) => Readonly<Record<string, string | undefined>> | undefined;
	/** Windows environment names are case-insensitive. */
	readonly environmentCaseInsensitive?: boolean;
	/** Host policy for the reserved System default profile. Explicit profile
	 * startup modes remain authoritative. */
	readonly systemDefaultStartupMode?: ShellStartupMode;
	/** Server-managed shell integration (ADR-0082), added after profile
	 * resolution. Absent, no terminal is integrated. */
	readonly shellIntegration?: Pick<ShellIntegration, 'inject'>;
	readonly now?: () => number;
}

/** Canonical placement of a launching terminal, resolved by the server. */
export interface TerminalLaunchPlacement {
	/** The canonical project's reserved kind; absent for ordinary projects. */
	readonly projectKind?: WorkspaceProjectKind;
}

/** Intent accepted from an authenticated terminal-create action. Executables,
 * arguments, environment, and WSL command lines are intentionally absent. */
export interface TerminalLaunchIntent extends TerminalDimensions {
	readonly identity: TerminalIdentity;
	readonly explicitProfileId?: ProtocolId;
	readonly explicitCwd?: string;
	readonly activePanelId?: ProtocolId;
	/** The folder of the project the terminal is created in. Absent means the
	 * project's General folder. */
	readonly folderId?: ProtocolId;
}

export interface TerminalResolvedProfileMetadata {
	readonly id: ProtocolId;
	readonly revision: number;
	readonly name: string;
	readonly targetSummary: string;
	readonly icon?: string;
	readonly color?: string;
}

/** Immutable, server-resolved input to the PTY service. Environment values are
 * deliberately absent from session/workspace metadata and protocol results. */
export interface TerminalResolvedLaunch extends TerminalDimensions {
	readonly identity: TerminalIdentity;
	readonly workspaceRevision: number;
	readonly settingsRevision: number;
	readonly profile: TerminalResolvedProfileMetadata;
	readonly shellPath: string;
	readonly args: readonly string[];
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	/** Whether shell integration was added to this launch (ADR-0082). */
	readonly shellIntegration: boolean;
	readonly createdAt: number;
}

export class TerminalLaunchResolver {
	private readonly pathAuthority: TerminalLaunchPathAuthority;
	private readonly now: () => number;

	constructor(private readonly options: TerminalLaunchResolverOptions) {
		if (typeof options.serverId !== 'string' || options.serverId.length === 0) {
			throw new TypeError('terminal launch resolver server id is required');
		}
		this.pathAuthority =
			options.pathAuthority ?? nodeTerminalLaunchPathAuthority;
		this.now = options.now ?? (() => Date.now());
	}

	async resolve(intent: TerminalLaunchIntent): Promise<TerminalResolvedLaunch> {
		if (intent.identity.serverId !== this.options.serverId) {
			throw new TerminalServiceError(
				'forbidden',
				'terminal belongs to another server',
			);
		}
		const workspace = this.options.workspaceSnapshot();
		if (workspace.serverId !== this.options.serverId) {
			throw new TerminalServiceError(
				'forbidden',
				'workspace belongs to another server',
			);
		}
		const project = workspace.projects[intent.identity.projectId];
		if (project === undefined) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal project is unavailable',
			);
		}
		// A project awaiting its start choice has no terminal; its first one is
		// launched once the choice is made.
		if (project.start !== undefined) {
			throw new TerminalServiceError(
				'project_awaiting_start',
				'The project is waiting for a start choice.',
				{ projectId: project.id, reason: 'project_awaiting_start' },
			);
		}
		const catalogue = await this.options.profiles.catalogue();
		const selectedProfileId =
			intent.explicitProfileId ??
			project.defaultShellProfileId ??
			catalogue.defaultProfileId ??
			SYSTEM_SHELL_PROFILE_ID;
		let resolvedProfile: ResolvedShellProfile;
		try {
			resolvedProfile = await this.options.profiles.resolveProfile(
				selectedProfileId,
				catalogue,
			);
		} catch (error) {
			throw boundedProfileError(error, selectedProfileId);
		}
		const cwd = await this.resolveCwd(
			catalogue.cwdPolicy,
			workspace,
			intent.identity.projectId,
			intent.explicitCwd,
			intent.activePanelId,
			intent.folderId,
		);
		assertWslLaunchCanRepresentProfile(resolvedProfile);
		const { shellPath, prefixArgs, targetSummary } =
			executableLaunch(resolvedProfile);
		const startupMode =
			resolvedProfile.profile.id === SYSTEM_SHELL_PROFILE_ID &&
			resolvedProfile.definition.startupMode === 'default'
				? (this.options.systemDefaultStartupMode ?? 'default')
				: resolvedProfile.definition.startupMode;
		const startupArgs = startupModeArgs(
			startupModeFamilyForTarget(resolvedProfile.target),
			startupMode,
		);
		const launchBaseline = this.options.baselineEnvironment?.();
		const env = applyProfileEnvironment(
			launchBaseline === undefined
				? this.options.defaultEnvironment
				: { ...(this.options.defaultEnvironment ?? {}), ...launchBaseline },
			resolvedProfile.definition.environment,
			this.options.environmentCaseInsensitive === true,
		);
		const hostEnvironment = this.options.environmentFor?.(
			intent,
			Object.freeze(
				project.kind === undefined ? {} : { projectKind: project.kind },
			),
		);
		if (hostEnvironment !== undefined) {
			for (const [name, value] of Object.entries(hostEnvironment)) {
				if (value === undefined) {
					if (this.options.environmentCaseInsensitive === true) {
						for (const candidate of Object.keys(env)) {
							if (candidate.toUpperCase() === name.toUpperCase())
								delete env[candidate];
						}
					} else {
						delete env[name];
					}
					continue;
				}
				setCanonicalEnvironment(
					env,
					name,
					value,
					this.options.environmentCaseInsensitive === true,
				);
			}
		}
		// The PTY is rendered by Terminay's xterm.js surface, not by the terminal
		// (if any) that launched the server process. Never inherit TERM=dumb from
		// Finder, a service manager, CI, or an automation shell.
		setCanonicalEnvironment(
			env,
			'TERM',
			'xterm-256color',
			this.options.environmentCaseInsensitive === true,
		);
		setCanonicalEnvironment(
			env,
			'COLORTERM',
			'truecolor',
			this.options.environmentCaseInsensitive === true,
		);
		// Integration values come only from this resolution, never from the
		// server's own environment.
		for (const name of SHELL_INTEGRATION_ENVIRONMENT_NAMES)
			removeEnvironment(
				env,
				name,
				this.options.environmentCaseInsensitive === true,
			);
		let args: readonly string[] = [
			...prefixArgs,
			...startupArgs,
			...resolvedProfile.definition.args,
		];
		let shellIntegration = false;
		if (
			resolvedProfile.target.kind === 'executable' &&
			this.options.shellIntegration !== undefined
		) {
			const integration = await this.options.shellIntegration
				.inject({ shellPath, args, env: Object.freeze({ ...env }) })
				// Integration never stops a terminal from starting.
				.catch(() => undefined);
			if (integration !== undefined) {
				args = integration.args;
				for (const [name, value] of Object.entries(integration.env)) {
					if (value === undefined)
						removeEnvironment(
							env,
							name,
							this.options.environmentCaseInsensitive === true,
						);
					else
						setCanonicalEnvironment(
							env,
							name,
							value,
							this.options.environmentCaseInsensitive === true,
						);
				}
				shellIntegration = true;
			}
		}
		if (resolvedProfile.target.kind === 'wsl') {
			const inheritedWslenv = environmentValue(
				env,
				'WSLENV',
				this.options.environmentCaseInsensitive === true,
			);
			setCanonicalEnvironment(
				env,
				'WSLENV',
				mergeWslenv(inheritedWslenv, resolvedProfile.definition.environment, [
					'TERM',
					'COLORTERM',
				]),
				this.options.environmentCaseInsensitive === true,
			);
		}
		const createdAt = this.now();
		const profile: TerminalResolvedProfileMetadata = Object.freeze({
			id: resolvedProfile.profile.id,
			revision: resolvedProfile.settingsRevision,
			name: resolvedProfile.profile.name,
			targetSummary,
			...(resolvedProfile.profile.icon === undefined
				? {}
				: { icon: resolvedProfile.profile.icon }),
			...(resolvedProfile.profile.color === undefined
				? {}
				: { color: resolvedProfile.profile.color }),
		});
		return Object.freeze({
			identity: Object.freeze({ ...intent.identity }),
			workspaceRevision: workspace.revision,
			settingsRevision: resolvedProfile.settingsRevision,
			profile,
			shellPath,
			args: Object.freeze([...args]),
			cwd,
			env: Object.freeze({ ...env }),
			shellIntegration,
			cols: intent.cols,
			rows: intent.rows,
			createdAt,
		});
	}

	private async resolveCwd(
		policy: NewTerminalCwdPolicy,
		workspace: WorkspaceState,
		projectId: ProtocolId,
		explicitCwd: string | undefined,
		activePanelId: ProtocolId | undefined,
		requestedFolderId: ProtocolId | undefined,
	): Promise<string> {
		if (explicitCwd !== undefined) {
			const canonical = await this.explicitDirectory(explicitCwd);
			if (canonical === null) {
				throw new TerminalServiceError(
					'invalid_cwd',
					'The requested terminal folder does not exist or is not a directory.',
				);
			}
			return canonical;
		}
		const project = workspace.projects[projectId];
		if (project === undefined)
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal project is unavailable',
			);
		const folderId = requestedFolderId ?? generalFolderId(workspace, projectId);
		if (requestedFolderId !== undefined) {
			const folder = workspace.folders[requestedFolderId];
			if (folder === undefined || folder.projectId !== projectId)
				throw new TerminalServiceError(
					'forbidden',
					'The folder belongs to another project.',
				);
		}
		if (policy === 'home') return this.safeHomeDirectory();
		if (policy === 'current' && activePanelId !== undefined) {
			const panel = workspace.panels[activePanelId];
			if (panel !== undefined && panel.projectId !== projectId) {
				throw new TerminalServiceError(
					'forbidden',
					'The active panel belongs to another project.',
				);
			}
			// A directory is inherited only from a panel of the folder the terminal
			// is created in: another folder may be a different worktree.
			if (panel?.projectId === projectId && panel.folderId === folderId) {
				const observed = await this.observedPanelDirectory(panel);
				if (observed !== null && !this.pathAuthority.isRoot(observed))
					return observed;
			}
		}
		const worktree =
			folderId === undefined
				? null
				: await this.folderWorktreeDirectory(projectId, folderId);
		if (worktree !== null) return worktree;
		// A project with no root folder starts its terminals in the server
		// account's verified home.
		if (project.rootOrigin === 'none') return this.safeHomeDirectory();
		return this.projectDirectory(project.root, project.rootOrigin);
	}

	/** A linked folder's worktree, or null to start at the project root: for a
	 * folder with no worktree, and for one whose worktree has gone missing. */
	private async folderWorktreeDirectory(
		projectId: ProtocolId,
		folderId: ProtocolId,
	): Promise<string | null> {
		if (this.options.folderWorktreeRoot === undefined) return null;
		let root: string | null;
		try {
			root = await this.options.folderWorktreeRoot(projectId, folderId);
		} catch (error) {
			if (
				error instanceof FolderRootError &&
				(error.code === 'folder_worktree_unregistered' ||
					error.code === 'folder_root_unavailable')
			)
				return null;
			throw error;
		}
		if (root === null || !validCwdInput(root)) return null;
		return this.pathAuthority.canonicalDirectory(root);
	}

	private async explicitDirectory(value: string): Promise<string | null> {
		if (!validCwdInput(value)) return null;
		return this.pathAuthority.canonicalDirectory(value);
	}

	private async observedPanelDirectory(
		panel: WorkspacePanel,
	): Promise<string | null> {
		let candidate: string | null = null;
		if (panel.type === 'terminal') {
			candidate =
				(await this.options.observeTerminalCwd?.(panel.sessionId)) ??
				panel.cwd ??
				null;
		} else if (panel.type === 'folder') {
			candidate = panel.path;
		} else {
			candidate = dirname(panel.path);
		}
		return candidate === null || !validCwdInput(candidate)
			? null
			: this.pathAuthority.canonicalDirectory(candidate);
	}

	private async projectDirectory(
		root: string,
		rootOrigin: 'explicit' | 'server-default' | 'legacy-unverified' | undefined,
	): Promise<string> {
		if (!validCwdInput(root) || root === '.') {
			throw new TerminalServiceError(
				'missing_project_root',
				'The project does not have a usable folder.',
			);
		}
		const canonical = await this.pathAuthority.canonicalDirectory(root);
		if (canonical === null) {
			throw new TerminalServiceError(
				'missing_project_root',
				'The project folder is missing or inaccessible.',
			);
		}
		if (
			this.pathAuthority.isRoot(canonical) &&
			rootOrigin !== 'explicit' &&
			rootOrigin !== 'server-default'
		) {
			throw new TerminalServiceError(
				'unsafe_legacy_root',
				'This legacy project points at a filesystem root. Confirm or change the project folder before opening a terminal.',
			);
		}
		// A filesystem root is valid here because the project root is durable,
		// explicit project state rather than an implicit process-directory fallback.
		return canonical;
	}

	private async safeHomeDirectory(): Promise<string> {
		const home = await this.pathAuthority.homeDirectory();
		if (home === null || this.pathAuthority.isRoot(home)) {
			throw new TerminalServiceError(
				'unsafe_cwd',
				'A safe server home folder could not be resolved.',
			);
		}
		return home;
	}
}

export const nodeTerminalLaunchPathAuthority: TerminalLaunchPathAuthority =
	Object.freeze({
		canonicalDirectory: async (path: string) => {
			if (!validCwdInput(path)) return null;
			try {
				const canonical = await realpath(path);
				return (await stat(canonical)).isDirectory() ? canonical : null;
			} catch {
				return null;
			}
		},
		homeDirectory: async () => {
			const value = homedir();
			if (!validCwdInput(value)) return null;
			try {
				const canonical = await realpath(value);
				return (await stat(canonical)).isDirectory() ? canonical : null;
			} catch {
				return null;
			}
		},
		isRoot: (path: string) => {
			const parsed = parse(path);
			return parsed.root.length > 0 && path === parsed.root;
		},
	});

function executableLaunch(profile: ResolvedShellProfile): {
	shellPath: string;
	prefixArgs: readonly string[];
	targetSummary: string;
} {
	if (profile.target.kind === 'executable') {
		return {
			shellPath: profile.target.executable,
			prefixArgs: [],
			targetSummary: basename(profile.target.executable),
		};
	}
	const prefixArgs = ['--distribution', profile.target.distribution];
	if (profile.target.shellPath !== undefined)
		prefixArgs.push('--exec', profile.target.shellPath);
	return {
		shellPath: profile.target.executable,
		prefixArgs,
		targetSummary:
			profile.target.shellPath === undefined
				? `WSL · ${profile.target.distribution}`
				: `WSL · ${profile.target.distribution} · ${basename(profile.target.shellPath)}`,
	};
}

function startupModeFamilyForTarget(
	target: ResolvedShellProfile['target'],
): ShellStartupModeFamily | null {
	return target.kind === 'wsl'
		? shellStartupModeFamily(target.shellPath ?? '')
		: (target.startupModeFamily ?? shellStartupModeFamily(target.executable));
}

function startupModeArgs(
	family: ShellStartupModeFamily | null,
	mode: ShellStartupMode,
): readonly string[] {
	if (mode === 'default') return [];
	if (family === 'posix') {
		return mode === 'login' ? ['-l'] : [];
	}
	if (family === 'powershell') {
		return mode === 'login' ? ['-Login'] : [];
	}
	throw new TerminalServiceError(
		'unsupported_startup_mode',
		`The selected profile does not support ${mode} startup mode.`,
	);
}

function applyProfileEnvironment(
	baseline: Readonly<Record<string, string | undefined>> | undefined,
	overlay: Readonly<Record<string, string | null>>,
	caseInsensitive: boolean,
): Record<string, string | undefined> {
	const result = { ...(baseline ?? {}) };
	for (const [key, value] of Object.entries(overlay)) {
		if (isProtectedTerminalEnvironmentName(key)) {
			throw new TerminalServiceError(
				'invalid_environment',
				'The shell profile contains a protected environment variable.',
			);
		}
		const existingKey = caseInsensitive
			? Object.keys(result).find(
					(candidate) => candidate.toUpperCase() === key.toUpperCase(),
				)
			: key;
		if (value === null) {
			if (existingKey !== undefined) delete result[existingKey];
		} else {
			if (existingKey !== undefined && existingKey !== key)
				delete result[existingKey];
			result[key] = value;
		}
	}
	return result;
}

function setCanonicalEnvironment(
	environment: Record<string, string | undefined>,
	name: string,
	value: string,
	caseInsensitive: boolean,
): void {
	if (caseInsensitive) {
		for (const candidate of Object.keys(environment)) {
			if (candidate !== name && candidate.toUpperCase() === name)
				delete environment[candidate];
		}
	}
	environment[name] = value;
}

function removeEnvironment(
	environment: Record<string, string | undefined>,
	name: string,
	caseInsensitive: boolean,
): void {
	for (const candidate of Object.keys(environment)) {
		if (
			candidate === name ||
			(caseInsensitive && candidate.toUpperCase() === name.toUpperCase())
		)
			delete environment[candidate];
	}
}

function environmentValue(
	environment: Readonly<Record<string, string | undefined>>,
	name: string,
	caseInsensitive: boolean,
): string | undefined {
	if (!caseInsensitive) return environment[name];
	const key = Object.keys(environment).find(
		(candidate) => candidate.toUpperCase() === name,
	);
	return key === undefined ? undefined : environment[key];
}

function assertWslLaunchCanRepresentProfile(
	profile: ResolvedShellProfile,
): void {
	if (profile.target.kind !== 'wsl' || profile.target.shellPath !== undefined)
		return;
	if (
		profile.definition.startupMode !== 'default' ||
		profile.definition.args.length > 0
	) {
		throw new TerminalServiceError(
			'unsupported_startup_mode',
			'A WSL profile needs an explicit shell path before startup mode or shell arguments can be configured.',
		);
	}
}

function mergeWslenv(
	inherited: string | undefined,
	overlay: Readonly<Record<string, string | null>>,
	serverManaged: readonly string[] = [],
): string {
	const entries = (inherited ?? '')
		.split(':')
		.filter((entry) => entry.length > 0);
	const names = new Set(
		entries.map((entry) => entry.split('/')[0]?.toUpperCase()),
	);
	for (const [key, value] of Object.entries(overlay)) {
		if (value === null || names.has(key.toUpperCase())) continue;
		entries.push(key);
		names.add(key.toUpperCase());
	}
	for (const key of serverManaged) {
		if (names.has(key.toUpperCase())) continue;
		entries.push(key);
		names.add(key.toUpperCase());
	}
	return entries.join(':');
}

function boundedProfileError(
	error: unknown,
	profileId: string,
): TerminalServiceError {
	if (error instanceof TerminalServiceError) return error;
	const reason =
		error instanceof Error && /unavailable/iu.test(error.message)
			? 'profile_unavailable'
			: 'profile_not_found';
	return new TerminalServiceError(
		reason,
		reason === 'profile_unavailable'
			? `Shell profile ${profileId} is unavailable on this server.`
			: `Shell profile ${profileId} does not exist on this server.`,
	);
}

function validCwdInput(value: string): boolean {
	return (
		typeof value === 'string' &&
		value.length > 0 &&
		value.length <= MAX_CWD_LENGTH &&
		value.indexOf('\0') === -1
	);
}
