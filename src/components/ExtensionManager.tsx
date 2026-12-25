import type {
	ExtensionAction,
	ExtensionInstallPreviewDto,
} from '@terminay/client-core';
import {
	Actions,
	askConfirm,
	Banner,
	Button,
	EmptyState,
	Field,
	Form,
	Row,
	Search,
	Section,
	Status,
	SwitchRow,
} from '@terminay/design-system';
import { useMemo, useRef, useState } from 'react';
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

/** A server's label inside a sentence: the generic "This server" loses its capital, any other is kept. */
export const serverInSentence = (label: string) => (label === 'This server' ? 'this server' : label);

/** What is said once a reviewed package is in place. */
export const installCompletion = (
	preview: Pick<ExtensionInstallPreviewDto, 'packageName' | 'version'>,
	update: boolean,
	serverName: string,
) => `${preview.packageName}@${preview.version} was ${update ? 'updated' : 'installed'} on ${serverInSentence(serverName)}.`;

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
	const packageFile = useRef<HTMLInputElement>(null);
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
			setCompletion(installCompletion(preview, previewUpdateId !== null, serverName));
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
					busy={busy}
					onCancel={() => {
						setPreview(null);
						setPreviewUpdateId(null);
					}}
					onConfirm={confirmPreview}
				/>
			)}
			{completion ? <Banner role="status" title={completion} /> : null}
		</>
	);
	const selected =
		selectedId === undefined || selectedId === EXTENSIONS_INSTALL_ID
			? undefined
			: extensions.find((extension) => extension.id === selectedId);
	if (selected !== undefined) {
		return (
			<div className="extension-settings" aria-busy={busy}>
				{/* An update is previewed from the extension's own page. */}
				{previewError ? (
					<Banner role="alert" title="The package could not be previewed" detail={previewError} />
				) : null}
				{review}
				{card(selected)}
			</div>
		);
	}
	const installOnly = selectedId !== undefined;
	const empty = npmPackage.trim() === '';

	return (
		<div className="extension-settings" aria-busy={busy}>
			<Section title="Security">
				<Form card label="Security">
					<Row
						role="note"
						wrap
						title="Third-party extensions are trusted code"
						detail={`They run on ${serverInSentence(serverName)} and can access files and networks available to that server account.`}
					/>
				</Form>
			</Section>

			<Section title="Install from npm">
				<Form
					card
					label="Install from npm"
					onSubmit={() => {
						if (!busy && !empty) void previewPackage();
						return undefined;
					}}
				>
					<Field
						label="Package"
						value={npmPackage}
						onChange={setNpmPackage}
						placeholder="package-name@version"
						autoComplete="off"
						spellCheck={false}
						help="Enter a public npm package name and optional version."
						{...(previewError ? { error: previewError } : {})}
					/>
					<Actions>
						<Button type="submit" busy={busy} off={empty}>
							Preview
						</Button>
					</Actions>
				</Form>
			</Section>

			<Section title="Install package file">
				<Form card label="Install package file">
					<Row
						wrap
						title="npm pack archive"
						detail={`Upload a .tgz package (maximum 12 MiB) to ${serverInSentence(serverName)}.`}
						action={
							<Button busy={busy} onClick={() => packageFile.current?.click()}>
								Choose package file…
							</Button>
						}
					/>
					<input
						ref={packageFile}
						type="file"
						accept=".tgz,application/gzip"
						hidden
						aria-label="Package file to install"
						disabled={busy}
						onChange={(event) => {
							const file = event.currentTarget.files?.[0];
							event.currentTarget.value = '';
							void previewFile(file);
						}}
					/>
				</Form>
			</Section>

			{review}

			{installOnly ? null : (
				<Section title="Installed extensions">
					<Search
						label="Search extensions"
						hint="Search"
						value={query}
						onChange={setQuery}
						count={filtered.length}
					/>
					{filtered.map(card)}
					{filtered.length === 0 ? <EmptyState text="No extensions match." /> : null}
				</Section>
			)}
		</div>
	);
}

/** What the extension is doing, when that is more than on or off. */
function extensionStatus(extension: ExtensionSummaryDto, unsettled: 'Starting' | 'Reconnecting' | undefined) {
	if (unsettled !== undefined) return <Status status="working" detail={unsettled.toLowerCase()} />;
	switch (extension.state) {
		case 'pending':
			return <Status status="working" />;
		case 'failed':
			return <Status status="failed" />;
		case 'quarantined':
			return <Status status="stopped" detail="quarantined" />;
		case 'incompatible':
			return unsupportedPlatform(extension) === undefined ? (
				<Status status="failed" detail="incompatible" />
			) : undefined;
		default:
			return undefined;
	}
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
	const status = extensionStatus(extension, unsettled);
	const platform = unsupportedPlatform(extension);
	const installed = extension.version !== undefined;
	const dependants = extension.dependants;
	const uninstall = async () => {
		const yes = await askConfirm({
			title: `Uninstall ${extension.displayName}?`,
			body: `${extension.packageName} is removed from this server, and what it adds stops working. You can install it again later.`,
			verb: 'Uninstall',
		});
		if (yes) onAction('remove');
	};
	return (
		<article className="extension-card" aria-label={extension.displayName}>
			<Section title="About">
				<Form card label={`About ${extension.displayName}`}>
					<Row
						wrap
						title={extension.displayName}
						detail={extension.description}
						{...(extension.official ? { value: 'Official' } : {})}
					/>
					<Row
						wrap
						title={extension.packageName}
						detail={`${installed ? `Version ${extension.version}` : 'Not installed'}${
							extension.provenance === undefined ? '' : ` · ${extension.provenance}`
						}`}
					/>
					{status === undefined ? null : (
						<Row title="Status" value={<span role="status">{status}</span>} />
					)}
					{extension.failureMessage === undefined ? null : platform !== undefined ? (
						<Row
							wrap
							title={`Not available on ${platform}`}
							detail="A server on another platform still provides it."
						/>
					) : (
						<Row role="alert" wrap title="What went wrong" detail={extension.failureMessage} />
					)}
					{extension.state === 'available' ? (
						<Actions>
							<Button kind="primary" busy={busy} onClick={onInstall}>
								Install
							</Button>
						</Actions>
					) : (
						<SwitchRow
							label="Enabled"
							detail="Turn it off to stop it without uninstalling it."
							checked={extension.state !== 'disabled'}
							onChange={(enabled) => {
								if (!busy) onAction(enabled ? 'enable' : 'disable');
							}}
						/>
					)}
				</Form>
			</Section>
			{extension.languageServers === undefined || extension.languageServers.length === 0 ? null : (
				<Section title="Languages">
					<Form card label="Languages">
						{extension.languageServers.map((server) => (
							<Row
								key={server.id}
								wrap
								title={server.languageIds.join(', ')}
								detail={[server.fileExtensions.join(' '), server.runtimeNotes]
									.filter((text) => text !== undefined && text !== '')
									.join(' · ')}
							/>
						))}
					</Form>
				</Section>
			)}
			{(extension.agentSessionSources ?? []).map((source) => {
				const heading =
					(extension.agentSessionSources?.length ?? 0) > 1 ? `${source.displayName} agents` : 'Agents';
				return (
					<Section title={heading} key={source.id}>
						<Form card label={heading}>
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
									<div key={key} data-harness-switch={key}>
										<SwitchRow
											label={harness.displayName}
											detail={note ?? `Report ${harness.displayName} sessions.`}
											checked={enabled}
											onChange={(next) => onHarnessSwitchChange?.(key, next)}
											{...(onHarnessSwitchChange === undefined && note === undefined
												? { off: 'It cannot be changed from here.' }
												: {})}
										/>
									</div>
								);
							})}
						</Form>
					</Section>
				);
			})}
			{extension.worktreeInsights === undefined || extension.worktreeInsights.length === 0 ? null : (
				<Section title="Sign-in">
					<Form card label="Sign-in">
						<div data-sign-in-prompts={extension.id}>
							<SwitchRow
								label="Ask me to sign in"
								detail="Offer to connect a detected server so worktrees can show its pull requests and checks."
								checked={signInPromptsEnabled}
								onChange={(next) => onSignInPromptsChange?.(extension.id, next)}
								{...(onSignInPromptsChange === undefined
									? { off: 'It cannot be changed from here.' }
									: {})}
							/>
						</div>
					</Form>
				</Section>
			)}
			{extension.permissions.length === 0 ? null : (
				<Section title="Permissions">
					<Form card label="Permissions">
						{extension.permissions.map((permission) => (
							<Row key={permission} title={permission} />
						))}
					</Form>
				</Section>
			)}
			{installed ? (
				<Section title="Manage">
					<Form card label={`Manage ${extension.displayName}`}>
						<Row
							wrap
							title="Update"
							detail="Preview the latest version before it is installed."
							action={
								<Button busy={busy} onClick={onUpdate}>
									Update
								</Button>
							}
						/>
						<Row
							wrap
							title="Restart"
							detail="Stop the extension and start it again."
							action={
								<Button busy={busy} onClick={() => onAction('restart')}>
									Restart
								</Button>
							}
						/>
						<Row
							wrap
							title="Roll back"
							detail="Return to the version before the last update."
							action={
								<Button busy={busy} onClick={() => onAction('rollback')}>
									Roll back
								</Button>
							}
						/>
						<Row
							wrap
							title="Uninstall"
							detail={
								dependants.length > 0
									? `Used by ${dependants.join(', ')}. Uninstall ${dependants.length === 1 ? 'it' : 'them'} first.`
									: 'Remove the extension from this server.'
							}
							action={
								<Button
									kind="danger"
									busy={busy}
									off={dependants.length > 0}
									onClick={() => void uninstall()}
								>
									Uninstall…
								</Button>
							}
						/>
					</Form>
				</Section>
			) : null}
		</article>
	);
}

export function ExtensionPreview({ preview, serverName, update, busy, onCancel, onConfirm }: Readonly<{
	preview: ExtensionInstallPreviewDto;
	serverName: string;
	update: boolean;
	busy: boolean;
	onCancel: () => void;
	onConfirm: () => Promise<void>;
}>) {
	const title = `Review ${preview.packageName}@${preview.version}`;
	return (
		<Section title={title}>
			<Form card label="Extension installation preview">
				<Row
					wrap
					title="Trusted code confirmation"
					detail={`Review this exact package before running it on ${serverInSentence(serverName)}.`}
				/>
				{preview.trustedCodeWarning === undefined ? null : (
					<Row
						wrap
						title="Warning"
						detail={`This is third-party trusted code. It runs on ${serverInSentence(serverName)} and can access files and networks available to that server account.`}
					/>
				)}
				<Row
					wrap
					title="Permissions"
					detail={preview.permissions.join(', ') || 'None requested'}
				/>
				<Row
					wrap
					title="Dependencies"
					detail={
						preview.dependencies === null
							? `Not reported by ${serverInSentence(serverName)}`
							: preview.dependencies.join(', ') || 'None declared'
					}
				/>
				<Row wrap title="Publisher" detail={preview.publisher ?? 'Not provided'} />
				<Row
					wrap
					title="Source"
					detail={
						preview.source === 'uploaded'
							? `Uploaded package${preview.filename ? ` · ${preview.filename}` : ''} · Unverified`
							: 'npmjs.com'
					}
				/>
				<Row wrap title="Integrity" detail={preview.integrity} />
				<Row wrap title="Provenance" detail={preview.provenance ?? 'Unavailable'} />
				<Row
					wrap
					title="Audit"
					detail={
						preview.audit === null
							? 'Not checked'
							: `${preview.audit.critical} critical · ${preview.audit.high} high · ${preview.audit.moderate} moderate · ${preview.audit.low} low`
					}
				/>
				<Actions>
					<Button kind="primary" busy={busy} onClick={() => void onConfirm()}>
						{update ? 'Update' : 'Install'} on {serverInSentence(serverName)}
					</Button>
					<Button onClick={onCancel}>Cancel</Button>
				</Actions>
			</Form>
		</Section>
	);
}
