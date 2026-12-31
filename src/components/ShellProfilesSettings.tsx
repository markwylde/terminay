import type {
	ShellProfileCatalogue,
	ShellProfileCatalogueEntry,
	ShellProfileCwdPolicy,
	ShellProfileDefinition,
	ShellProfilesClient,
} from '@terminay/client-core';
import {
	Actions,
	DialogActions,
	Banner,
	Button,
	CardPart,
	Choice,
	EmptyState,
	Field,
	Form,
	Icon,
	MenuButton,
	Page,
	Placeholder,
	Row,
	Search,
	Section,
	SwitchRow,
	useConfirm,
	useToast,
} from '@terminay/design-system';
import { SquareTerminal } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { InPageWindow } from '../shared/inPageWindow/InPageWindow';
import { undoableRemovals } from '../shared/undoableRemovals';
import { UndoToast, useHeldRemovals } from '../shared/useUndoableRemovals';
import { shellProfileSourceLabel } from './shellProfileSource';

type EditableProfile = {
	id: string;
	name: string;
	targetKind: 'system' | 'executable' | 'wsl';
	executable: string;
	distribution: string;
	shellPath: string;
	args: string[];
	startupMode: 'default' | 'login' | 'non-login';
	environment: Array<{ key: string; value: string; remove: boolean }>;
	icon: string;
	color: string;
};

export interface ShellProfilesSettingsProps {
	readonly client: ShellProfilesClient;
	readonly serverIdentity: string;
	readonly discoveredShellLaunch:
		| { launch: (profileId: string) => Promise<void> }
		| { unavailable: string };
}

function editableProfile(profile?: ShellProfileCatalogueEntry | ShellProfileDefinition, preserveIdentity = false): EditableProfile {
	const environment = profile && 'environment' in profile ? profile.environment : {};
	return {
		id: preserveIdentity && profile ? profile.id : `profile:${crypto.randomUUID()}`,
		name: preserveIdentity && profile ? profile.name : profile ? `${profile.name} copy` : 'New shell profile',
		targetKind: profile?.target.kind ?? 'executable',
		executable: profile?.target.kind === 'executable' ? profile.target.executable : '',
		distribution: profile?.target.kind === 'wsl' ? profile.target.distribution : '',
		shellPath: profile?.target.kind === 'wsl' ? (profile.target.shellPath ?? '') : '',
		args: [...(profile?.args ?? [])],
		startupMode: profile?.startupMode ?? 'default',
		environment: Object.entries(environment).map(([key, value]) => ({ key, value: value ?? '', remove: value === null })),
		icon: profile?.icon ?? '',
		color: profile?.color ?? '',
	};
}

export function toShellProfileDefinition(draft: EditableProfile): ShellProfileDefinition {
	const environment: Record<string, string | null> = {};
	for (const row of draft.environment) {
		const key = row.key.trim();
		if (key) environment[key] = row.remove ? null : row.value;
	}
	const target = draft.targetKind === 'system'
		? { kind: 'system' as const }
		: draft.targetKind === 'wsl'
			? { kind: 'wsl' as const, distribution: draft.distribution.trim(), ...(draft.shellPath.trim() ? { shellPath: draft.shellPath.trim() } : {}) }
			: { kind: 'executable' as const, executable: draft.executable.trim() };
	return {
		id: draft.id,
		name: draft.name.trim(),
		target,
		args: draft.args,
		startupMode: draft.startupMode,
		environment,
		...(draft.icon.trim() ? { icon: draft.icon.trim() } : {}),
		...(draft.color.trim() ? { color: draft.color.trim() } : {}),
	};
}

function targetSummary(profile: ShellProfileCatalogueEntry): string {
	switch (profile.target.kind) {
		case 'system': return 'Resolved from the server account';
		case 'executable': return profile.target.executable;
		case 'wsl': return `WSL · ${profile.target.distribution}${profile.target.shellPath ? ` · ${profile.target.shellPath}` : ''}`;
	}
}

function mutationMessage(error: unknown): string {
	return error instanceof Error ? error.message : 'The shell profile change could not be saved.';
}

const TARGET_KINDS = [
	{ value: 'executable', label: 'Executable' },
	{ value: 'wsl', label: 'Windows Subsystem for Linux' },
	{ value: 'system', label: 'System default' },
];

const STARTUP_MODES = [
	{ value: 'default', label: 'Shell default' },
	{ value: 'login', label: 'Login' },
	{ value: 'non-login', label: 'Non-login' },
];

const CWD_POLICIES = [
	{ value: 'current', label: 'Current terminal or panel' },
	{ value: 'project', label: 'Project folder' },
	{ value: 'home', label: 'Home folder' },
];

const MAX_CUSTOM_PROFILES = 64;

/** What a profile's row says under its target: where it came from, and what it carries. */
function profileFacts(profile: ShellProfileCatalogueEntry, isDefault: boolean): string {
	const count = (many: number, one: string) => `${many} ${one}${many === 1 ? '' : 's'}`;
	return [
		shellProfileSourceLabel(profile.source),
		profile.availability.available ? 'Available' : (profile.availability.reason ?? 'Unavailable'),
		isDefault ? 'Server default' : undefined,
		profile.projectReferences.length ? count(profile.projectReferences.length, 'project') : undefined,
		profile.argumentCount ? count(profile.argumentCount, 'argument') : undefined,
		profile.hasEnvironmentOverlay ? `${profile.environmentEntryCount} environment` : undefined,
	]
		.filter((fact) => fact !== undefined)
		.join(' · ');
}

export function ShellProfilesSettings({
	client,
	serverIdentity,
	discoveredShellLaunch,
}: ShellProfilesSettingsProps) {
	const confirm = useConfirm();
	const toast = useToast();
	const [catalogue, setCatalogue] = useState<ShellProfileCatalogue | null>(null);
	// A deleted profile leaves the list at once; the server is told when its
	// Undo toast has gone (rule 32), with the revision the catalogue has then.
	const undoScope = `shell-profiles:${serverIdentity}`;
	const removals = useHeldRemovals(undoScope);
	const catalogueRef = useRef(catalogue);
	catalogueRef.current = catalogue;
	const [loadError, setLoadError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [query, setQuery] = useState('');
	const [editing, setEditing] = useState<EditableProfile | null>(null);
	const [editingExisting, setEditingExisting] = useState(false);
	const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
	const [announcement, setAnnouncement] = useState('');
	const [launchingProfileId, setLaunchingProfileId] = useState<string | null>(null);
	const [launchError, setLaunchError] = useState<string | null>(null);
	const launchInFlight = useRef(false);
	const unavailableReasonId = useId();
	const launch = 'launch' in discoveredShellLaunch ? discoveredShellLaunch.launch : undefined;
	const launchUnavailable = 'unavailable' in discoveredShellLaunch
		? discoveredShellLaunch.unavailable
		: undefined;

	const launchOnce = async (profile: ShellProfileCatalogueEntry) => {
		if (!launch || launchInFlight.current || !profile.availability.available) return;
		launchInFlight.current = true;
		setLaunchingProfileId(profile.id);
		setLaunchError(null);
		try {
			await launch(profile.id);
			toast({ text: `${profile.name} terminal opened.` });
		} catch (error) {
			const message = error instanceof Error ? error.message.trim() : '';
			setLaunchError(message || 'Try opening the shell again.');
		} finally {
			launchInFlight.current = false;
			setLaunchingProfileId(null);
		}
	};

	useEffect(() => {
		let mounted = true;
		void client
			.catalogue()
			.then((value) => {
				if (mounted) {
					setCatalogue(value);
					setLoadError(null);
				}
			})
			.catch((error) => {
				if (mounted) setLoadError(mutationMessage(error));
			});
		return () => {
			mounted = false;
		};
	}, [client]);

	const groups = useMemo(() => {
		const normalized = query.trim().toLocaleLowerCase();
		const visible = (catalogue?.entries ?? []).filter(
			(profile) =>
				!removals.held.has(profile.id) &&
				(!normalized ||
				`${profile.name} ${profile.source} ${shellProfileSourceLabel(profile.source) ?? ''} ${targetSummary(profile)}`
					.toLocaleLowerCase()
					.includes(normalized)),
		);
		return [
			{ kind: 'system', title: 'System default', entries: visible.filter((entry) => entry.kind === 'system') },
			{
				kind: 'discovered',
				title: 'Discovered on this server',
				entries: visible.filter((entry) => entry.kind === 'discovered'),
			},
			{ kind: 'custom', title: 'Custom profiles', entries: visible.filter((entry) => entry.kind === 'custom') },
		] as const;
	}, [catalogue, query, removals.held]);

	const runMutation = async (
		operation: (revision: number) => Promise<ShellProfileCatalogue>,
		success: string,
	) => {
		if (!catalogue || busy) return null;
		setBusy(true);
		setLoadError(null);
		try {
			const next = await operation(catalogue.settingsRevision);
			setCatalogue(next);
			setAnnouncement(success);
			return next;
		} catch (error) {
			setLoadError(mutationMessage(error));
			setAnnouncement('Shell profile change failed.');
			return null;
		} finally {
			setBusy(false);
		}
	};

	const saveProfile = async () => {
		if (!editing || !catalogue || busy) return;
		const profile = toShellProfileDefinition(editing);
		setFieldErrors({});
		setBusy(true);
		try {
			const validation = await client.validate(profile);
			if (!validation.valid) {
				setFieldErrors({ ...validation.fieldErrors });
				setAnnouncement('Review the highlighted shell profile fields.');
				return;
			}
			const next = editingExisting
				? await client.update(profile, { expectedRevision: catalogue.settingsRevision })
				: await client.create((({ id: _draftId, ...definition }) => definition)(profile), {
						expectedRevision: catalogue.settingsRevision,
					});
			setCatalogue(next);
			setEditing(null);
			setAnnouncement(`${profile.name} saved.`);
		} catch (error) {
			setLoadError(mutationMessage(error));
			setAnnouncement('Shell profile was not saved.');
		} finally {
			setBusy(false);
		}
	};

	const moveProfile = async (profile: ShellProfileCatalogueEntry, delta: -1 | 1) => {
		if (!catalogue) return;
		const customIds = catalogue.entries.filter((entry) => entry.kind === 'custom').map((entry) => entry.id);
		const index = customIds.indexOf(profile.id);
		const swap = index + delta;
		if (index < 0 || swap < 0 || swap >= customIds.length) return;
		[customIds[index], customIds[swap]] = [customIds[swap]!, customIds[index]!];
		await runMutation(
			(revision) => client.reorder(customIds, { expectedRevision: revision }),
			`${profile.name} moved ${delta < 0 ? 'up' : 'down'}.`,
		);
	};
	const editCustomProfile = async (profile: ShellProfileCatalogueEntry) => {
		setBusy(true);
		setLoadError(null);
		try {
			const detail = await client.detail(profile.id);
			setEditingExisting(true);
			setEditing(editableProfile(detail, true));
		} catch (error) {
			setLoadError(mutationMessage(error));
		} finally {
			setBusy(false);
		}
	};
	const deleteProfile = async (profile: ShellProfileCatalogueEntry) => {
		if (!catalogue || catalogue.defaultProfileId === profile.id || profile.projectReferences.length > 0) return;
		setLoadError(null);
		undoableRemovals.hold({
			scope: undoScope,
			key: profile.id,
			text: `${profile.name} deleted.`,
			failedTitle: `${profile.name} was not deleted`,
			commit: async () => {
				const revision = catalogueRef.current?.settingsRevision;
				if (revision === undefined) return;
				setCatalogue(await client.delete(profile.id, { expectedRevision: revision }));
			},
		});
		setAnnouncement(`${profile.name} deleted. Undo is available.`);
	};
	const resetProfiles = async () => {
		if (
			!(await confirm({
				title: 'Reset shell profiles?',
				body: 'Every custom profile is deleted, and new terminals use System default and start in the current terminal or panel. Terminals that are already open do not change. This cannot be undone.',
				verb: 'Reset',
			}))
		)
			return;
		await runMutation((revision) => client.reset({ expectedRevision: revision }), 'Shell profiles reset.');
	};

	if (!catalogue) {
		return loadError ? (
			<Banner role="alert" title="Shell profiles could not be loaded" detail={loadError} />
		) : (
			<div className="shell-profiles-loading">
				<Placeholder rows={3} two waitingFor="Loading shell profiles" />
			</div>
		);
	}

	const customCount = catalogue.entries.filter((profile) => profile.kind === 'custom').length;
	const full = customCount >= MAX_CUSTOM_PROFILES;
	const matches = groups.reduce((count, group) => count + group.entries.length, 0);

	const profileRow = (profile: ShellProfileCatalogueEntry) => {
		const isDefault = catalogue.defaultProfileId === profile.id;
		const deleteBlocked = isDefault
			? 'Choose another server default first.'
			: profile.projectReferences.length > 0
				? 'Choose another default in the projects that use it first.'
				: undefined;
		return (
			<Row
				key={profile.id}
				className={`shell-profile-card${profile.availability.available ? '' : ' shell-profile-card--unavailable'}`}
				wrap
				mark={
					profile.icon ? (
						<span className="shell-profile-card__icon" aria-hidden="true">
							{profile.icon}
						</span>
					) : (
						<Icon of={SquareTerminal} />
					)
				}
				title={<span className="shell-profile-card__title">{profile.name}</span>}
				detail={
					<>
						<span className="shell-profile-card__summary">{targetSummary(profile)}</span>
						<span className="shell-profile-card__meta">{profileFacts(profile, isDefault)}</span>
					</>
				}
				action={
					profile.kind === 'custom' ? (
						<>
							<Button off={busy} onClick={() => void editCustomProfile(profile)}>
								Edit
							</Button>
							<MenuButton
								icon="more"
								label={`${profile.name} profile`}
								items={[
									{ id: 'up', label: 'Move up', onSelect: () => void moveProfile(profile, -1) },
									{ id: 'down', label: 'Move down', onSelect: () => void moveProfile(profile, 1) },
									{
										id: 'delete',
										label: 'Delete',
										danger: true,
										...(deleteBlocked === undefined ? {} : { off: deleteBlocked }),
										onSelect: () => void deleteProfile(profile),
									},
								]}
							/>
						</>
					) : (
						<>
							{profile.kind === 'discovered' ? (
								<Button
									off={!launch || !profile.availability.available || launchingProfileId !== null}
									busy={launchingProfileId === profile.id}
									aria-describedby={launchUnavailable ? unavailableReasonId : undefined}
									onClick={() => void launchOnce(profile)}
								>
									Use once
								</Button>
							) : null}
							<Button
								off={busy}
								aria-label={profile.kind === 'system' ? `Copy ${profile.name}` : undefined}
								onClick={() => {
									setEditingExisting(false);
									setEditing(editableProfile(profile));
								}}
							>
								{profile.kind === 'discovered' ? 'Copy to custom profile' : 'Copy'}
							</Button>
						</>
					)
				}
			/>
		);
	};

	return (
		<div className="shell-profiles" aria-busy={busy}>
			<UndoToast scope={undoScope} />
			{removals.failure ? (
				<Banner
					role="alert"
					title={removals.failure.title}
					detail={removals.failure.detail}
					action={{ label: 'Close', onPress: removals.clearFailure }}
				/>
			) : null}
			{loadError ? (
				<Banner role="alert" title="The shell profile change was not saved" detail={loadError} />
			) : null}
			<div className="sr-only" aria-live="polite">
				{announcement}
			</div>
			<div className="shell-profiles-overview">
				<Form card label="Shell profile defaults">
					<Choice
						label="Default shell profile"
						help="To set a discovered shell as the default, copy it to a custom profile first."
						value={catalogue.defaultProfileId}
						off={busy}
						options={catalogue.entries
							.filter((profile) => profile.kind !== 'discovered')
							.map((profile) => ({
								value: profile.id,
								label: profile.name,
								...(profile.availability.available ? {} : { off: 'Unavailable' }),
							}))}
						onChange={(next) =>
							void runMutation(
								(revision) => client.setDefault(next, { expectedRevision: revision }),
								'Server default profile changed.',
							)
						}
					/>
					<Choice
						label="New terminals start in"
						help="Current terminal or panel falls back safely to the project folder."
						value={catalogue.cwdPolicy}
						off={busy}
						options={CWD_POLICIES}
						onChange={(next) =>
							void runMutation(
								(revision) =>
									client.setCwdPolicy(next as ShellProfileCwdPolicy, { expectedRevision: revision }),
								'Working-directory policy changed.',
							)
						}
					/>
					<Actions>
						<Button
							kind="primary"
							off={busy || full}
							onClick={() => {
								setEditingExisting(false);
								setEditing(editableProfile());
							}}
						>
							New profile
						</Button>
						<Button
							off={busy}
							onClick={() =>
								void runMutation(
									(revision) => client.refresh({ expectedRevision: revision }),
									'Shell discovery refreshed.',
								)
							}
						>
							Refresh discovery
						</Button>
						<Button kind="danger" off={busy} onClick={() => void resetProfiles()}>
							Reset profiles…
						</Button>
					</Actions>
					{full ? (
						<CardPart help={`This server already has the most custom profiles it can hold, ${MAX_CUSTOM_PROFILES}. Delete one to add another.`} />
					) : null}
				</Form>
			</div>
			<Form card label="Search shell profiles">
				<Search
					label="Search shell profiles"
					hint="Search profiles"
					value={query}
					onChange={setQuery}
					count={matches}
				/>
				{matches === 0 ? (
					<EmptyState
						text="No shell profiles match."
						action={{ label: 'Clear search', kind: 'outlined', onPress: () => setQuery('') }}
					/>
				) : null}
			</Form>
			{groups.map((group) =>
				group.entries.length ? (
					<div key={group.kind} className="shell-profile-group" data-shell-profile-group={group.kind}>
						<Section title={group.title}>
							{group.kind === 'discovered' && launchError ? (
								<Banner role="alert" title="The shell could not be started" detail={launchError} />
							) : null}
							<Form card label={group.title}>
								{group.kind === 'discovered' && launchUnavailable ? (
									<CardPart help={<span id={unavailableReasonId}>{launchUnavailable}</span>} />
								) : null}
								<div className="shell-profile-list">{group.entries.map(profileRow)}</div>
							</Form>
						</Section>
					</div>
				) : null,
			)}
			{editing ? (
				<InPageWindow
					kind={{ resizable: false, width: 720 }}
					name="shell-profile-editor"
					title={editingExisting ? 'Edit shell profile' : 'Create shell profile'}
					busy={busy}
					onClose={() => setEditing(null)}
				>
					<div className="shell-profile-editor">
						<Page label={editingExisting ? 'Edit shell profile' : 'Create shell profile'}>
							<Section title="Profile">
								<Form card label="Profile" onSubmit={() => void saveProfile()}>
									<CardPart
										help={
											<>
												This program runs on <strong>{serverIdentity}</strong>. Arguments are passed
												directly, without shell parsing.
											</>
										}
									/>
									<Field
										label="Name"
										value={editing.name}
										maxLength={128}
										autoComplete="off"
										onChange={(name) => setEditing({ ...editing, name })}
										{...(fieldErrors.name ? { error: fieldErrors.name } : {})}
									/>
									<Choice
										label="Target type"
										value={editing.targetKind}
										options={TARGET_KINDS}
										onChange={(targetKind) =>
											setEditing({ ...editing, targetKind: targetKind as EditableProfile['targetKind'] })
										}
									/>
									<Choice
										label="Startup mode"
										value={editing.startupMode}
										options={STARTUP_MODES}
										onChange={(startupMode) =>
											setEditing({ ...editing, startupMode: startupMode as EditableProfile['startupMode'] })
										}
									/>
									{editing.targetKind === 'executable' ? (
										<Field
											label="Executable"
											mono
											value={editing.executable}
											placeholder="/bin/zsh"
											onChange={(executable) => setEditing({ ...editing, executable })}
											{...(fieldErrors['target.executable']
												? { error: fieldErrors['target.executable'] }
												: {})}
										/>
									) : editing.targetKind === 'wsl' ? (
										<>
											<Field
												label="WSL distribution"
												value={editing.distribution}
												onChange={(distribution) => setEditing({ ...editing, distribution })}
											/>
											<Field
												label="Shell path (optional)"
												mono
												value={editing.shellPath}
												placeholder="/bin/bash"
												onChange={(shellPath) => setEditing({ ...editing, shellPath })}
											/>
										</>
									) : (
										<CardPart help="Terminay resolves the account shell on this server each time a new terminal is created." />
									)}
								</Form>
							</Section>
							<Section title="Advanced launch options">
								<Form card label="Advanced launch options" onSubmit={() => void saveProfile()}>
									<ProfileStringRows
										label="Arguments"
										itemLabel="Argument"
										addLabel="Add argument"
										values={editing.args}
										onChange={(args) => setEditing({ ...editing, args })}
									/>
									<ProfileEnvironmentRows
										rows={editing.environment}
										onChange={(environment) => setEditing({ ...editing, environment })}
									/>
									<Field
										label="Icon (optional)"
										value={editing.icon}
										maxLength={128}
										onChange={(icon) => setEditing({ ...editing, icon })}
									/>
									<Field
										label="Colour (optional)"
										value={editing.color}
										placeholder="#7c3aed"
										maxLength={128}
										onChange={(color) => setEditing({ ...editing, color })}
									/>
								</Form>
							</Section>
							<footer className="shell-profile-editor__footer">
								<DialogActions inset>
									<Button off={busy} onClick={() => setEditing(null)}>
										Cancel
									</Button>
									<Button kind="primary" busy={busy} onClick={() => void saveProfile()}>
										Validate and save
									</Button>
								</DialogActions>
							</footer>
						</Page>
					</div>
				</InPageWindow>
			) : null}
		</div>
	);
}

function ProfileStringRows({
	label,
	itemLabel,
	addLabel,
	values,
	onChange,
}: {
	label: string;
	/** Names one row: its field's label. */
	itemLabel: string;
	addLabel: string;
	values: string[];
	onChange: (values: string[]) => void;
}) {
	return (
		<CardPart label={label} className="shell-profile-rows">
			{values.map((value, index) => (
				<div key={`${index}`} className="shell-profile-rows__row">
					<Field
						label={`${itemLabel} ${index + 1}`}
						mono
						autoComplete="off"
						value={value}
						onChange={(next) =>
							onChange(
								values.map((candidate, candidateIndex) =>
									candidateIndex === index ? next : candidate,
								),
							)
						}
					/>
					<Button
						kind="quiet"
						aria-label={`Remove ${itemLabel.toLowerCase()} ${index + 1}`}
						onClick={() => onChange(values.filter((_, candidateIndex) => candidateIndex !== index))}
					>
						Remove
					</Button>
				</div>
			))}
			<Button off={values.length >= 64} onClick={() => onChange([...values, ''])}>
				{addLabel}
			</Button>
		</CardPart>
	);
}

function ProfileEnvironmentRows({
	rows,
	onChange,
}: {
	rows: EditableProfile['environment'];
	onChange: (rows: EditableProfile['environment']) => void;
}) {
	const update = (index: number, change: Partial<EditableProfile['environment'][number]>) =>
		onChange(rows.map((candidate, candidateIndex) => (candidateIndex === index ? { ...candidate, ...change } : candidate)));
	return (
		<>
			<CardPart
				label="Environment overlay"
				className="shell-profile-rows"
				help={
					<>
						Values are stored in this server profile. Protected <code>TERMINAY_</code> variables cannot
						be changed.
					</>
				}
			>
				{rows.map((row, index) => (
					<div key={`${index}`} className="shell-profile-rows__row shell-profile-environment-row">
						<Field
							label={`Environment name ${index + 1}`}
							mono
							autoComplete="off"
							placeholder="NAME"
							value={row.key}
							onChange={(key) => update(index, { key })}
						/>
						{/* A variable taken out of the environment has no value to give. */}
						{row.remove ? null : (
							<Field
								label={`Environment value ${index + 1}`}
								mono
								autoComplete="off"
								value={row.value}
								onChange={(value) => update(index, { value })}
							/>
						)}
						<Button
							kind="quiet"
							aria-label={`Remove environment row ${index + 1}`}
							onClick={() => onChange(rows.filter((_, candidateIndex) => candidateIndex !== index))}
						>
							Remove
						</Button>
					</div>
				))}
				<Button
					off={rows.length >= 128}
					onClick={() => onChange([...rows, { key: '', value: '', remove: false }])}
				>
					Add environment variable
				</Button>
			</CardPart>
			{rows.map((row, index) => (
				<SwitchRow
					key={`${index}`}
					label={`Remove ${row.key.trim() || `variable ${index + 1}`} from the environment`}
					detail="The terminal starts without it, whatever the server sets."
					checked={row.remove}
					onChange={(remove) => update(index, { remove })}
				/>
			))}
		</>
	);
}
