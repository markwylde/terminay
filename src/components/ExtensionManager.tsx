import type {
	ExtensionAction,
	ExtensionInstallPreviewDto,
} from '@terminay/client-core';
import { useMemo, useState } from 'react';
export type ExtensionSummaryDto = Readonly<{
	id: string;
	packageName: string;
	displayName: string;
	description: string;
	version?: string;
	state: 'available' | 'installed' | 'disabled' | 'incompatible' | 'failed' | 'quarantined' | 'pending';
	official: boolean;
	permissions: readonly string[];
	dependants: readonly string[];
	provenance?: string;
	failureMessage?: string;
	/** Language servers this extension contributes. Present only for language
	 * extensions; the server computes the languages and file extensions from the
	 * contribution's selectors. */
	languageServers?: readonly Readonly<{
		id: string;
		displayName: string;
		languageIds: readonly string[];
		fileExtensions: readonly string[];
		runtimeNotes?: string;
	}>[];
	/** Session sources this extension contributes, each with the harnesses it
	 * declared. Present only for agent extensions. */
	agentSessionSources?: readonly Readonly<{
		id: string;
		displayName: string;
		harnesses: readonly Readonly<{ id: string; displayName: string }>[];
		/** What the server is doing with it; absent while it runs no such source. */
		status?: 'starting' | 'reconnecting' | 'live';
		/** Enabled harnesses that are still catching up, and that could not start. */
		pending?: readonly string[];
		failed?: readonly string[];
	}>[];
	/** Worktree insight sources this extension contributes. */
	worktreeInsights?: readonly Readonly<{ id: string; displayName: string }>[];
}>;

/** The Install item of the Extensions list column. */
export const EXTENSIONS_INSTALL_ID = '__install__';

/** The least settled of an extension's session sources, when one is not live. */
function unsettledSource(
	extension: ExtensionSummaryDto,
): 'Starting' | 'Reconnecting' | undefined {
	const states = (extension.agentSessionSources ?? []).map(
		(source) => source.status,
	);
	if (states.includes('reconnecting')) return 'Reconnecting';
	return states.includes('starting') ? 'Starting' : undefined;
}

/** One line under an extension's name in the Extensions list column. */
export function extensionListStatus(extension: ExtensionSummaryDto): {
	status: string;
	tone: 'ok' | 'warn' | 'off' | 'bad';
} {
	switch (extension.state) {
		case 'installed':
			{
				const unsettled = unsettledSource(extension);
				return unsettled === undefined
					? { status: 'On', tone: 'ok' }
					: { status: unsettled, tone: 'warn' };
			}
		case 'disabled':
			return { status: 'Off', tone: 'off' };
		case 'available':
			return { status: 'Not installed', tone: 'off' };
		case 'pending':
			return { status: 'Working…', tone: 'warn' };
		case 'incompatible': {
			const platform = unsupportedPlatform(extension);
			return platform === undefined
				? { status: 'Incompatible', tone: 'bad' }
				: { status: `Not available on ${platform}`, tone: 'off' };
		}
		case 'quarantined':
			return { status: 'Quarantined', tone: 'bad' };
		case 'failed':
			return { status: 'Failed', tone: 'bad' };
	}
}

const PLATFORM_NAMES: Readonly<Record<string, string>> = {
	darwin: 'macOS',
	linux: 'Linux',
	win32: 'Windows',
};

/** The platform an extension declared it does not run on, by name. */
export function unsupportedPlatform(
	extension: ExtensionSummaryDto,
): string | undefined {
	const platform = /^extension_does_not_support_platform_([a-z0-9]+)$/u.exec(
		extension.failureMessage ?? '',
	)?.[1];
	return platform === undefined
		? undefined
		: (PLATFORM_NAMES[platform] ?? platform);
}

/** Settings key of one harness switch: `<sourceId>/<harnessId>`. */
export function harnessSwitchKey(sourceId: string, harnessId: string): string {
	return `${sourceId}/${harnessId}`;
}

/** A harness is on unless the user switched it off. */
export function isHarnessEnabled(
	switches: Readonly<Record<string, boolean>>,
	sourceId: string,
	harnessId: string,
): boolean {
	return switches[harnessSwitchKey(sourceId, harnessId)] !== false;
}

export function ExtensionManager({
	extensions,
	serverName,
	onPreview,
	onPreviewPackageFile,
	onInstall,
	onUpdate,
	onAction,
	harnessSwitches = {},
	onHarnessSwitchChange,
	suppressedSignInPrompts,
	onSignInPromptsChange,
	selectedId,
}: Readonly<{
	/** In the Settings detail pane: the Install item, or one extension. Absent shows everything. */
	selectedId?: string;
	embedded?: boolean;
	extensions: readonly ExtensionSummaryDto[];
	serverName: string;
	revision: number;
	onPreview: (spec: string) => Promise<ExtensionInstallPreviewDto>;
	onPreviewPackageFile: (file: File) => Promise<ExtensionInstallPreviewDto>;
	onInstall: (digest: string) => Promise<void>;
	onUpdate: (id: string, digest: string) => Promise<void>;
	onAction: (action: ExtensionAction, id: string) => Promise<void>;
	/** Persisted harness switches (`agentIntegration.harnesses`). */
	harnessSwitches?: Readonly<Record<string, boolean>>;
	onHarnessSwitchChange?: (key: string, enabled: boolean) => void;
	/** Extensions whose worktree sign-in prompts the user switched off. */
	suppressedSignInPrompts?: ReadonlySet<string>;
	onSignInPromptsChange?: (extensionId: string, enabled: boolean) => void;
}>) {
	const [query, setQuery] = useState('');
	const [npmPackage, setNpmPackage] = useState('');
	const [preview, setPreview] = useState<ExtensionInstallPreviewDto | null>(null);
	const [previewUpdateId, setPreviewUpdateId] = useState<string | null>(null);
	const [previewError, setPreviewError] = useState('');
	const [completion, setCompletion] = useState('');
	const [busy, setBusy] = useState(false);
	const filtered = useMemo(() => {
		const normalized = query.trim().toLowerCase();
		return extensions.filter((item) =>
			`${item.displayName} ${item.packageName} ${item.description}`
				.toLowerCase()
				.includes(normalized),
		);
	}, [extensions, query]);

	const previewPackage = async (spec = npmPackage, updateId: string | null = null) => {
		setBusy(true);
		setPreviewError('');
		setCompletion('');
		try {
			setPreview(await onPreview(spec));
			setPreviewUpdateId(updateId);
		} catch (error) {
			setPreviewError(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(false);
		}
	};
	const act = async (action: ExtensionAction, id: string) => {
		setBusy(true);
		try {
			await onAction(action, id);
		} finally {
			setBusy(false);
		}
	};
	const previewFile = async (file: File | undefined) => {
		if (file === undefined) return;
		setBusy(true); setPreviewError('');
		try { setCompletion(''); setPreview(await onPreviewPackageFile(file)); setPreviewUpdateId(null); }
		catch (error) { setPreviewError(error instanceof Error ? error.message : String(error)); }
		finally { setBusy(false); }
	};
	const confirmPreview = async () => {
		if (preview === null) return;
		setBusy(true);
		setPreviewError('');
		try {
			await (previewUpdateId === null
				? onInstall(preview.previewDigest)
				: onUpdate(previewUpdateId, preview.previewDigest));
			setPreview(null);
			setPreviewUpdateId(null);
			setCompletion(`${preview.packageName}@${preview.version} was ${previewUpdateId === null ? 'installed' : 'updated'} on ${serverName}.`);
		} catch (error) {
			setPreviewError(error instanceof Error ? error.message : String(error));
		} finally {
			setBusy(false);
		}
	};

	const card = (extension: ExtensionSummaryDto) => (
		<ExtensionCard
			key={extension.id}
			extension={extension}
			busy={busy}
			onInstall={() => void previewPackage(extension.packageName)}
			onUpdate={() => void previewPackage(`${extension.packageName}@latest`, extension.id)}
			onAction={(action) => void act(action, extension.id)}
			harnessSwitches={harnessSwitches}
			onHarnessSwitchChange={onHarnessSwitchChange}
			signInPromptsEnabled={!suppressedSignInPrompts?.has(extension.id)}
			onSignInPromptsChange={onSignInPromptsChange}
		/>
	);
	const review = (
		<>
			{preview === null ? null : (
				<ExtensionPreview
					preview={preview}
					serverName={serverName}
					update={previewUpdateId !== null}
					onCancel={() => {
						setPreview(null);
						setPreviewUpdateId(null);
					}}
					onConfirm={confirmPreview}
				/>
			)}
			{completion ? <div className="settings-status-message" role="status">{completion}</div> : null}
		</>
	);
	const selected =
		selectedId === undefined || selectedId === EXTENSIONS_INSTALL_ID
			? undefined
			: extensions.find((extension) => extension.id === selectedId);
	if (selected !== undefined) {
		return (
			<div className="extension-settings" aria-busy={busy}>
				{review}
				<section className="settings-section">{card(selected)}</section>
			</div>
		);
	}
	const installOnly = selectedId !== undefined;

	return (
		<div className="extension-settings" aria-busy={busy}>
			<section className="settings-section">
				<h3 className="settings-section-title">Security</h3>
				<div className="settings-group">
					<div className="settings-row settings-row--stacked extension-trust-row" role="note">
						<span className="settings-row-label">Third-party extensions are trusted code</span>
						<span className="settings-row-description">
							They run on {serverName} and can access files and networks available to that server account.
						</span>
					</div>
				</div>
			</section>

			<section className="settings-section">
				<h3 className="settings-section-title">Install from npm</h3>
				<div className="settings-group">
					<form
						className="settings-row extension-install-row"
						onSubmit={(event) => {
							event.preventDefault();
							void previewPackage();
						}}
					>
						<div className="settings-row-info">
							<label className="settings-row-label" htmlFor="extension-package">Package</label>
							<span className="settings-row-description">Enter a public npm package name and optional version.</span>
						</div>
						<div className="settings-row-control extension-install-control">
							<input
								id="extension-package"
								className="settings-input-text"
								value={npmPackage}
								onChange={(event) => setNpmPackage(event.target.value)}
								placeholder="package-name@version"
							/>
							<button type="submit" className="settings-secondary-button" disabled={busy || npmPackage.trim() === ''}>Preview</button>
						</div>
					</form>
				</div>
				{previewError ? <p className="settings-inline-error" role="alert">{previewError}</p> : null}
			</section>

			<section className="settings-section">
				<h3 className="settings-section-title">Install package file</h3>
				<div className="settings-group">
					<label className="settings-row extension-package-file-row">
						<span className="settings-row-info"><span className="settings-row-label">npm pack archive</span><span className="settings-row-description">Upload a .tgz package (maximum 12 MiB) to {serverName}.</span></span>
						<span className="settings-row-control"><span className="settings-secondary-button" aria-hidden="true">Choose package file…</span><input className="extension-package-file-input" type="file" accept=".tgz,application/gzip" disabled={busy} onChange={(event) => { const file=event.currentTarget.files?.[0]; event.currentTarget.value=''; void previewFile(file); }} /></span>
					</label>
				</div>
			</section>

			{review}

			{installOnly ? null : <section className="settings-section">
				<div className="settings-section-title-row">
					<h3 className="settings-section-title">Installed extensions</h3>
					<input
						type="search"
						className="settings-search-input extension-search-input"
						aria-label="Search extensions"
						placeholder="Search"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
				</div>
				<div className="extension-card-list">
					{filtered.map(card)}
					{filtered.length === 0 ? <p className="settings-empty-state">No matching extensions.</p> : null}
				</div>
			</section>}
		</div>
	);
}

function ExtensionCard({ extension, busy, onInstall, onUpdate, onAction, harnessSwitches, onHarnessSwitchChange, signInPromptsEnabled, onSignInPromptsChange }: Readonly<{
	extension: ExtensionSummaryDto;
	busy: boolean;
	onInstall: () => void;
	onUpdate: () => void;
	onAction: (action: ExtensionAction) => void;
	harnessSwitches: Readonly<Record<string, boolean>>;
	onHarnessSwitchChange?: (key: string, enabled: boolean) => void;
	signInPromptsEnabled: boolean;
	onSignInPromptsChange?: (extensionId: string, enabled: boolean) => void;
}>) {
	const unsettled =
		extension.state === 'installed' ? unsettledSource(extension) : undefined;
	return (
		<article className="settings-group extension-card">
			<div className="settings-row extension-card-heading">
				<div className="settings-row-info">
					<span className="settings-row-label extension-card-title">
						{extension.displayName}
						{extension.official ? <span className="settings-chip">Official</span> : null}
					</span>
					<span className="settings-row-description">{extension.description}</span>
				</div>
				{unsettled === undefined ? (
					<span className={`extension-state extension-state--${extension.state}`}>{extension.state}</span>
				) : (
					<span className="extension-state extension-state--pending" role="status">{unsettled}</span>
				)}
			</div>
			<div className="settings-row">
				<div className="settings-row-info">
					<span className="settings-row-label">{extension.packageName}</span>
					<span className="settings-row-description">
						{extension.version === undefined ? 'Not installed' : `Version ${extension.version}`}
						{extension.provenance === undefined ? '' : ` · ${extension.provenance}`}
					</span>
				</div>
				<div className="settings-row-control settings-inline-actions">
					{extension.state === 'available' ? (
						<button type="button" className="settings-primary-button" disabled={busy} onClick={onInstall}>Install</button>
					) : (
						<button type="button" className="settings-secondary-button" disabled={busy} onClick={() => onAction(extension.state === 'disabled' ? 'enable' : 'disable')}>{extension.state === 'disabled' ? 'Enable' : 'Disable'}</button>
					)}
					{extension.version === undefined ? null : (
						<>
							<button type="button" className="settings-secondary-button" disabled={busy} onClick={onUpdate}>Update</button>
							<button type="button" className="settings-secondary-button" disabled={busy} onClick={() => onAction('restart')}>Restart</button>
							<button type="button" className="settings-secondary-button" disabled={busy} onClick={() => onAction('rollback')}>Rollback</button>
							<button type="button" className="settings-danger-button" disabled={busy || extension.dependants.length > 0} onClick={() => onAction('remove')}>Uninstall</button>
						</>
					)}
				</div>
			</div>
			{extension.languageServers === undefined || extension.languageServers.length === 0 ? null : (
				<div className="settings-group-footer extension-card-footer extension-card-languages">
					<span className="settings-row-description">Languages</span>
					{extension.languageServers.map((server) => (
						<div className="extension-language-server" key={server.id}>
							<div className="settings-chip-row">
								{server.languageIds.map((languageId) => (
									<span className="settings-chip" key={`${server.id}-language-${languageId}`}>{languageId}</span>
								))}
								{server.fileExtensions.map((fileExtension) => (
									<span className="settings-chip settings-chip--muted" key={`${server.id}-extension-${fileExtension}`}>{fileExtension}</span>
								))}
							</div>
							{server.runtimeNotes === undefined ? null : (
								<span className="settings-row-description">{server.runtimeNotes}</span>
							)}
						</div>
					))}
				</div>
			)}
			{(extension.agentSessionSources ?? []).map((source) => (
				<div className="settings-group-footer extension-card-footer extension-card-harnesses" key={source.id}>
					<span className="settings-row-description">
						{(extension.agentSessionSources?.length ?? 0) > 1 ? `${source.displayName} agents` : 'Agents'}
					</span>
					{source.harnesses.map((harness) => {
						const key = harnessSwitchKey(source.id, harness.id);
						const enabled = isHarnessEnabled(harnessSwitches, source.id, harness.id);
						const note =
							!enabled || unsettled !== undefined || extension.state !== 'installed'
								? undefined
								: source.failed?.includes(harness.id)
									? 'Could not start. Trying again…'
									: source.pending?.includes(harness.id)
										? 'Starting…'
										: undefined;
						return (
							<div className="settings-row extension-harness-row" key={key} data-harness-switch={key}>
								<div className="settings-row-info">
									<span className="settings-row-label">{harness.displayName}</span>
									{note === undefined ? null : <span className="settings-row-description" role="status">{note}</span>}
								</div>
								<div className="settings-row-control">
									<label className="settings-switch" aria-label={`Report ${harness.displayName} sessions`}>
										<input
											type="checkbox"
											checked={enabled}
											disabled={onHarnessSwitchChange === undefined}
											onChange={(event) => onHarnessSwitchChange?.(key, event.target.checked)}
										/>
										<span className="settings-slider"></span>
									</label>
								</div>
							</div>
						);
					})}
				</div>
			))}
			{extension.worktreeInsights === undefined || extension.worktreeInsights.length === 0 ? null : (
				<div className="settings-group-footer extension-card-footer" data-sign-in-prompts={extension.id}>
					<div className="settings-row extension-harness-row">
						<div className="settings-row-info">
							<span className="settings-row-label">Ask me to sign in</span>
							<span className="settings-row-description">Offer to connect a detected server so worktrees can show its pull requests and checks.</span>
						</div>
						<div className="settings-row-control">
							<label className="settings-switch" aria-label={`Ask me to sign in for ${extension.displayName}`}>
								<input
									type="checkbox"
									checked={signInPromptsEnabled}
									disabled={onSignInPromptsChange === undefined}
									onChange={(event) => onSignInPromptsChange?.(extension.id, event.target.checked)}
								/>
								<span className="settings-slider"></span>
							</label>
						</div>
					</div>
				</div>
			)}
			{extension.permissions.length === 0 ? null : (
				<div className="settings-group-footer extension-card-footer">
					<span className="settings-row-description">Permissions</span>
					<div className="settings-chip-row">{extension.permissions.map((permission) => <span className="settings-chip" key={permission}>{permission}</span>)}</div>
				</div>
			)}
			{extension.failureMessage === undefined ? null : unsupportedPlatform(extension) !== undefined ? (
				<div className="settings-group-footer extension-card-footer">
					<span className="settings-row-description">This extension is not available on {unsupportedPlatform(extension)}. A server on another platform still provides it.</span>
				</div>
			) : (
				<div className="settings-group-footer extension-card-footer" role="alert">
					<span className="settings-row-description">{extension.failureMessage}</span>
				</div>
			)}
		</article>
	);
}

function ExtensionPreview({ preview, serverName, update, onCancel, onConfirm }: Readonly<{
	preview: ExtensionInstallPreviewDto;
	serverName: string;
	update: boolean;
	onCancel: () => void;
	onConfirm: () => Promise<void>;
}>) {
	return (
		<section className="settings-section" aria-label="Extension installation preview">
			<h3 className="settings-section-title">Review {preview.packageName}@{preview.version}</h3>
			<div className="settings-group">
				<div className="settings-row settings-row--stacked">
					<span className="settings-row-label">Trusted code confirmation</span>
					<span className="settings-row-description">Review this exact package before running it on {serverName}.</span>
				</div>
				<PreviewRow label="Publisher" value={preview.publisher ?? 'Not provided'} />
				<PreviewRow label="Source" value={preview.source === 'uploaded' ? `Uploaded package${preview.filename ? ` · ${preview.filename}` : ''} · Unverified` : 'npmjs.com'} />
				<PreviewRow label="Integrity" value={preview.integrity} />
				<PreviewRow label="Provenance" value={preview.provenance ?? 'Unavailable'} />
				<PreviewRow label="Audit" value={`${preview.audit.critical} critical · ${preview.audit.high} high · ${preview.audit.moderate} moderate · ${preview.audit.low} low`} />
				<div className="settings-group-footer">
					<span />
					<div className="settings-inline-actions">
						<button type="button" className="settings-secondary-button" onClick={onCancel}>Cancel</button>
						<button type="button" className="settings-primary-button" onClick={() => void onConfirm()}>{update ? 'Update' : 'Install'} on {serverName}</button>
					</div>
				</div>
			</div>
		</section>
	);
}

function PreviewRow({ label, value }: Readonly<{ label: string; value: string }>) {
	return (
		<div className="settings-row">
			<div className="settings-row-info"><span className="settings-row-label">{label}</span></div>
			<div className="settings-row-control extension-preview-value">{value}</div>
		</div>
	);
}
