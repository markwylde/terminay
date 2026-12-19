import {
	EXTENSION_EVENTS,
	ExtensionsClient,
	TerminayClientFacade,
	type TerminayClient,
	TerminayGitClient,
} from '@terminay/client-core';
import { Banner, Button } from '@terminay/design-system';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import {
	type SettingsCategoryParts,
	SettingsListColumn,
	type SettingsListSection,
	SettingsListSections,
	useSettingsShellNavigation,
} from '../shared/SharedSettingsRouteBody';
import {
	EXTENSIONS_INSTALL_ID,
	ExtensionManager,
	type ExtensionSummaryDto,
	extensionListStatus,
	serverInSentence,
} from './ExtensionManager';
import { ForgeExtensionSettings } from '../forge/ForgeSettings';
import { createForgeClient } from '../forge/useForge';

export function ExtensionSettingsSection({
	applicationClient,
	serverName,
	harnessSwitches,
	onHarnessSwitchChange,
	collection,
}: Readonly<{
	applicationClient?: TerminayClient;
	serverName: string;
	harnessSwitches?: Readonly<Record<string, boolean>>;
	onHarnessSwitchChange?: (key: string, enabled: boolean) => void;
	/** Presents the extensions as a Settings collection: the list, or one opened extension in its place. */
	collection?: Readonly<{
		selectedId?: string;
		onSelect: (id: string) => void;
		/** Told the extensions on the server, for the sidebar count and Settings search. */
		onExtensionsChange?: (extensions: readonly ExtensionSummaryDto[]) => void;
		render: (parts: SettingsCategoryParts) => ReactNode;
	}>;
}>) {
	const [extensions, setExtensions] = useState<readonly ExtensionSummaryDto[]>([]);
	// Until the first list arrives, an extension named by the URL is not yet known.
	const [listed, setListed] = useState(false);
	const [revision, setRevision] = useState(0);
	const [authorityLabel, setAuthorityLabel] = useState(serverName);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	const [announcement, setAnnouncement] = useState('');
	const [suppressedSignInPrompts, setSuppressedSignInPrompts] = useState<ReadonlySet<string>>(() => new Set());
	const client = useMemo(
		() => applicationClient === undefined
			? undefined
			: new ExtensionsClient(new TerminayClientFacade(applicationClient)),
		[applicationClient],
	);
	const gitClient = useMemo(
		() => applicationClient === undefined
			? undefined
			: new TerminayGitClient(new TerminayClientFacade(applicationClient)),
		[applicationClient],
	);
	// Pull requests and issues settings, for an extension with forge sources.
	// Asked without a capability check: a server without them just answers no.
	const forgeClient = useMemo(
		() => createForgeClient(applicationClient, undefined),
		[applicationClient],
	);
	const refreshSignInPrompts = useCallback(async () => {
		try {
			const result = await gitClient?.insightPreferences();
			const list = typeof result === 'object' && result !== null && !Array.isArray(result) ? result.suppressedExtensions : undefined;
			setSuppressedSignInPrompts(new Set(Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []));
		} catch {
			/* a server without worktree insights has nothing to switch */
		}
	}, [gitClient]);
	useEffect(() => { void refreshSignInPrompts(); }, [refreshSignInPrompts]);
	const refresh = useCallback(async () => {
		if (client === undefined) {
			setError('Connect to a Terminay Server to manage its extensions.');
			return;
		}
		setBusy(true);
		setError('');
		try {
			const snapshot = await client.list();
			setExtensions(snapshot.extensions);
			setListed(true);
			setRevision(snapshot.revision);
			setAuthorityLabel(snapshot.authorityLabel);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(false);
		}
	}, [client]);
	useEffect(() => { void refresh(); }, [refresh]);
	// What a source is doing changes on its own, so the list follows the server.
	// Quietly: nothing was asked for, so nothing reads as busy or failed.
	useEffect(() => {
		if (applicationClient === undefined || client === undefined) return;
		let reading = false;
		let again = false;
		let closed = false;
		const follow = async (): Promise<void> => {
			again = true;
			if (reading) return;
			reading = true;
			while (again && !closed) {
				again = false;
				try {
					const snapshot = await client.list();
					if (!closed) {
						setExtensions(snapshot.extensions);
						setRevision(snapshot.revision);
					}
				} catch {
					/* the next change, or Retry, reads it again */
				}
			}
			reading = false;
		};
		const stop = new TerminayClientFacade(applicationClient).subscribe(
			EXTENSION_EVENTS.changed,
			() => void follow(),
			() => void follow(),
		);
		return () => {
			closed = true;
			stop();
		};
	}, [applicationClient, client]);
	const run = useCallback(async (action: () => Promise<unknown>, success: string) => {
		setBusy(true);
		setError('');
		setAnnouncement('Operation started.');
		try {
			await action();
			setAnnouncement(success);
			await refresh();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
			setAnnouncement('');
		} finally {
			setBusy(false);
		}
	}, [refresh]);

	const onExtensionsChange = collection?.onExtensionsChange;
	useEffect(() => {
		onExtensionsChange?.(extensions);
	}, [extensions, onExtensionsChange]);

	const errorBanner = error ? (
		<Banner
			role="alert"
			title={error}
			action={{ label: 'Try again', onPress: () => void refresh() }}
		/>
	) : null;
	const manager = (selectedId?: string) => (
		<ExtensionManager
			{...(selectedId === undefined ? {} : { selectedId })}
			extensions={extensions}
			serverName={authorityLabel}
			revision={revision}
			onPreview={(spec) => client!.previewInstall(spec)}
			onPreviewPackageFile={async (file) => client!.previewPackageFile(file.name, new Uint8Array(await file.arrayBuffer()))}
			onInstall={(digest) => run(() => client!.install(digest, revision), 'Extension installed.')}
			onUpdate={(id, digest) => run(() => client!.update(id, digest, revision), 'Extension updated.')}
			onAction={(action, id) => run(() => client!.action(action, id, revision), `Extension ${action} completed.`)}
			harnessSwitches={harnessSwitches}
			onHarnessSwitchChange={onHarnessSwitchChange}
			suppressedSignInPrompts={suppressedSignInPrompts}
			onSignInPromptsChange={gitClient === undefined ? undefined : (extensionId, enabled) => {
				void run(async () => {
					await gitClient.setInsightPrompts(extensionId, enabled);
					await refreshSignInPrompts();
				}, enabled ? 'Sign-in prompts switched on.' : 'Sign-in prompts switched off.');
			}}
		/>
	);
	const statusLines = (
		<>
			{busy ? <Banner role="status" title={`Working on ${serverInSentence(authorityLabel)}…`} /> : null}
			{announcement ? <Banner role="status" title={announcement} /> : null}
		</>
	);

	if (collection !== undefined) {
		const selectedId =
			collection.selectedId !== undefined &&
			extensions.some((extension) => extension.id === collection.selectedId)
				? collection.selectedId
				: EXTENSIONS_INSTALL_ID;
		const toItem = (extension: ExtensionSummaryDto) => ({
			id: extension.id,
			label: extension.displayName,
			...extensionListStatus(extension),
		});
		const sections: SettingsListSection[] = [
			{
				id: 'built-in',
				label: 'Built-in',
				items: extensions.filter((extension) => extension.official).map(toItem),
			},
			{
				id: 'custom',
				label: 'Custom',
				emptyNote: 'Extensions you install appear here.',
				items: extensions.filter((extension) => !extension.official).map(toItem),
			},
		];
		const selected = extensions.find((extension) => extension.id === selectedId);
		return collection.render({
			// An extension that was open and is gone (uninstalled) shows the list.
			...(listed
				? {
						itemOpen:
							collection.selectedId === EXTENSIONS_INSTALL_ID ||
							selectedId !== EXTENSIONS_INSTALL_ID,
					}
				: {}),
			listActions: <InstallExtensionButton onPress={() => collection.onSelect(EXTENSIONS_INSTALL_ID)} />,
			list: (
				<SettingsListColumn title="Extensions">
					{errorBanner}
					{statusLines}
					<SettingsListSections
						label="Extensions"
						sections={sections.filter((section) => section.items.length > 0 || section.emptyNote !== undefined)}
						selectedId={selectedId === EXTENSIONS_INSTALL_ID ? undefined : selectedId}
						onSelect={collection.onSelect}
					/>
				</SettingsListColumn>
			),
			detailTitle: selected?.displayName ?? 'Install extension',
			detail: (
				<div id="section-extensions" aria-busy={busy}>
					{errorBanner}
					{manager(selectedId)}
					{selected === undefined ? null : (
						<ForgeExtensionSettings client={forgeClient} extensionId={selected.id} />
					)}
					{statusLines}
				</div>
			),
		});
	}

	return (
		<section id="section-extensions" aria-busy={busy}>
			{errorBanner}
			{manager()}
			{statusLines}
		</section>
	);
}

/** In the page header: the install page opens in place of the list. */
function InstallExtensionButton({ onPress }: Readonly<{ onPress: () => void }>) {
	const { showDetail } = useSettingsShellNavigation();
	return (
		<Button
			onClick={() => {
				onPress();
				showDetail();
			}}
		>
			Install extension…
		</Button>
	);
}
