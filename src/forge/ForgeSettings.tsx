/**
 * Settings › Extensions for an extension with forge sources (ADR-0106):
 * its accounts, which repositories it covers, and where pull requests and
 * issues appear. Every value lives on the server; this only asks and writes.
 */

import type { ForgeClientSettings, TerminayForgeClient } from '@terminay/client-core';
import {
	Actions,
	Banner,
	Button,
	Choice,
	Field,
	Form,
	Row,
	Section,
	SwitchRow,
} from '@terminay/design-system';
import { useCallback, useEffect, useState } from 'react';

export type ForgeAccountView = Readonly<{
	origin: string;
	login: string;
	credentialSource: string;
	state: 'ready' | 'rejected';
	owners: readonly string[];
	removable: boolean;
}>;

export type ForgeSettingsSource = Readonly<{
	sourceId: string;
	extensionId: string;
	displayName: string;
	allReach: 'readable' | 'owners';
	settings: ForgeClientSettings;
}>;

export type ForgeSettingsData = Readonly<{
	sources: readonly ForgeSettingsSource[];
	accounts: readonly ForgeAccountView[];
	accountErrors: readonly string[];
	owners: readonly string[];
	settings: ForgeClientSettings;
}>;

const CREDENTIAL_LABELS: Readonly<Record<string, string>> = {
	'cli-config': 'From the CLI login',
	cli: 'From the CLI',
	environment: 'From the environment',
	'sign-in': 'Signed in here',
};

/** Read what Settings shows for one extension; undefined when it has no forge source. */
export async function loadForgeSettings(
	client: TerminayForgeClient,
	extensionId: string,
	fresh = false,
): Promise<ForgeSettingsData | undefined> {
	const sourcesValue = (await client.sources()) as unknown as { sources?: ForgeSettingsSource[] };
	const sources = (sourcesValue.sources ?? []).filter((source) => source.extensionId === extensionId);
	const first = sources[0];
	if (first === undefined) return undefined;
	const [accountsValue, ownersValue] = await Promise.all([
		client.accounts(fresh) as unknown as Promise<{
			sources?: Array<{ extensionId: string; accounts: ForgeAccountView[]; error?: string }>;
		}>,
		(client.owners() as unknown as Promise<{ owners?: Record<string, string[]> }>).catch(
			(): { owners?: Record<string, string[]> } => ({ owners: {} }),
		),
	]);
	const mine = (accountsValue.sources ?? []).filter((source) => source.extensionId === extensionId);
	return {
		sources,
		accounts: mine.flatMap((source) => source.accounts),
		accountErrors: mine.flatMap((source) => (source.error === undefined ? [] : [source.error])),
		owners: ownersValue.owners?.[extensionId] ?? [],
		settings: first.settings,
	};
}

export function ForgeExtensionSettings({
	client,
	extensionId,
}: Readonly<{ client: TerminayForgeClient | undefined; extensionId: string }>) {
	const [data, setData] = useState<ForgeSettingsData>();
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState(false);
	const load = useCallback(
		async (fresh = false) => {
			if (client === undefined) return;
			try {
				setData(await loadForgeSettings(client, extensionId, fresh));
				setError(undefined);
			} catch {
				// A server without forge sources has nothing to show here.
				setData(undefined);
			}
		},
		[client, extensionId],
	);
	useEffect(() => {
		void load();
	}, [load]);
	if (client === undefined || data === undefined) return null;
	const write = async (work: () => Promise<unknown>) => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
			await load(true);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setBusy(false);
		}
	};
	return (
		<ForgeSettingsView
			data={data}
			busy={busy}
			{...(error === undefined ? {} : { error })}
			onSettingsChange={(settings) => void write(() => client.setSettings(extensionId, settings))}
			onAddAccount={(origin, token) => write(() => client.addAccount(extensionId, origin, token))}
			onRemoveAccount={(origin) => void write(() => client.removeAccount(extensionId, origin))}
			onRecheck={() => void write(async () => undefined)}
		/>
	);
}

export function ForgeSettingsView({
	data,
	busy,
	error,
	onSettingsChange,
	onAddAccount,
	onRemoveAccount,
	onRecheck,
}: Readonly<{
	data: ForgeSettingsData;
	busy: boolean;
	error?: string;
	onSettingsChange: (settings: ForgeClientSettings) => void;
	onAddAccount: (origin: string, token: string) => Promise<void> | void;
	onRemoveAccount: (origin: string) => void;
	onRecheck: () => void;
}>) {
	const { settings } = data;
	const [adding, setAdding] = useState<string | undefined>(undefined);
	const [token, setToken] = useState('');
	const ownersReach = data.sources.some((source) => source.allReach === 'owners');
	const change = (patch: Partial<ForgeClientSettings>) => onSettingsChange({ ...settings, ...patch });
	const switchRow = (key: 'pullRequestsOnHome' | 'issuesOnHome' | 'projectTabs', label: string, description: string) => (
		<div data-forge-switch={key}>
			<SwitchRow
				label={label}
				detail={description}
				checked={settings[key]}
				onChange={(next) => {
					if (!busy) change({ [key]: next });
				}}
			/>
		</div>
	);
	const [addErrors, setAddErrors] = useState<{ server?: string; token?: string }>({});
	return (
		<div className="forge-settings" data-forge-settings="true" aria-busy={busy}>
			{error === undefined ? null : <Banner role="alert" title={error} />}
			<Section title="Accounts">
				<Form
					card
					label="Accounts"
					onSubmit={() => {
						if (adding === undefined || busy) return undefined;
						// Pressing Add account says what is missing instead of doing nothing.
						const errors = {
							...(/^https:\/\/[^\s/]+/u.test(adding.trim())
								? {}
								: { server: 'Enter the server\u2019s address, starting with https://.' }),
							...(token.trim().length > 0 ? {} : { token: 'Enter an access token.' }),
						};
						setAddErrors(errors);
						if (errors.server !== undefined || errors.token !== undefined) return undefined;
						void Promise.resolve(onAddAccount(adding.trim(), token)).then(() => {
							setAdding(undefined);
							setToken('');
						});
						return undefined;
					}}
				>
					{data.accounts.length === 0 ? (
						<Row
							wrap
							title="No account found"
							detail="Sign in with the CLI, or add one with a token."
						/>
					) : null}
					{data.accounts.map((account) => (
						<Row
							key={account.origin}
							data-forge-account={account.origin}
							data-forge-account-state={account.state}
							wrap
							title={`${account.login} · ${new URL(account.origin).host}`}
							detail={
								account.state === 'rejected'
									? 'The server refused this account’s token. Sign in again.'
									: `${CREDENTIAL_LABELS[account.credentialSource] ?? account.credentialSource}${account.owners.length > 1 ? ` · ${account.owners.length - 1} organisation${account.owners.length === 2 ? '' : 's'}` : ''}`
							}
							{...(account.state === 'rejected' || account.removable
								? {
										action: (
											<>
												{account.state === 'rejected' ? (
													<Button
														busy={busy}
														onClick={() => {
															setAdding(account.origin);
															setToken('');
														}}
													>
														Sign in
													</Button>
												) : null}
												{account.removable ? (
													<Button
														busy={busy}
														aria-label={`Remove ${account.login} on ${new URL(account.origin).host}`}
														onClick={() => onRemoveAccount(account.origin)}
													>
														Remove
													</Button>
												) : null}
											</>
										),
									}
								: {})}
						/>
					))}
					{data.accountErrors.map((message) => (
						<Row key={message} role="alert" wrap title="An account could not be read" detail={message} />
					))}
					{adding === undefined ? (
						<Actions>
							<Button
								busy={busy}
								data-forge-add-account="true"
								onClick={() => {
									setAdding('');
									setToken('');
								}}
							>
								Add account…
							</Button>
							<Button busy={busy} onClick={onRecheck}>
								Check again
							</Button>
						</Actions>
					) : (
						<div data-forge-add-account-form="true">
							<Field
								label="Server"
								placeholder="https://git.example.com"
								value={adding}
								onChange={(value) => {
									setAdding(value);
									setAddErrors((now) => ({ ...(now.token === undefined ? {} : { token: now.token }) }));
								}}
								autoComplete="off"
								spellCheck={false}
								{...(addErrors.server === undefined ? {} : { error: addErrors.server })}
							/>
							<Field
								label="Access token"
								type="password"
								autoComplete="off"
								value={token}
								onChange={(value) => {
									setToken(value);
									setAddErrors((now) => ({ ...(now.server === undefined ? {} : { server: now.server }) }));
								}}
								{...(addErrors.token === undefined ? {} : { error: addErrors.token })}
							/>
							<Actions>
								<Button type="submit" busy={busy}>
									Add account
								</Button>
								<Button
									onClick={() => {
										setAdding(undefined);
										setAddErrors({});
									}}
								>
									Cancel
								</Button>
							</Actions>
						</div>
					)}
				</Form>
			</Section>
			<Section title="Repositories">
				<Form card label="Repositories">
					<Choice
						label="Repositories"
						value={settings.repositories}
						off={busy}
						options={[
							{
								value: 'all',
								label: ownersReach
									? 'Everything my accounts and their organisations own'
									: 'Everything I can access',
								detail: ownersReach
									? 'Others’ repositories you work on still appear under Involved.'
									: 'Every repository your accounts can read.',
							},
							{
								value: 'openProjects',
								label: 'Repositories of open projects',
								detail: 'Only repositories open as a project here.',
							},
							{
								value: 'owners',
								label: 'Chosen owners',
								detail: 'Only repositories owned by the users and organisations you choose.',
							},
						]}
						onChange={(value) => change({ repositories: value as ForgeClientSettings['repositories'] })}
						help="Which repositories this extension lists."
						data={{ 'data-forge-repositories': settings.repositories }}
					/>
					{settings.repositories === 'owners' ? (
						<div data-forge-owner-catalogue="true">
							{data.owners.length === 0 ? (
								<Row wrap title="No owners known yet" detail="Add an account first." />
							) : (
								data.owners.map((owner) => (
									<SwitchRow
										key={owner}
										label={owner}
										checked={settings.owners.includes(owner)}
										onChange={(next) => {
											if (busy) return;
											change({
												owners: next
													? [...settings.owners, owner]
													: settings.owners.filter((candidate) => candidate !== owner),
											});
										}}
									/>
								))
							)}
						</div>
					) : null}
				</Form>
			</Section>
			<Section title="Pull requests and issues">
				<Form card label="Pull requests and issues">
					{switchRow('pullRequestsOnHome', 'Pull requests on Home', 'List pull requests in Home’s sidebar.')}
					{switchRow('issuesOnHome', 'Issues on Home', 'List issues in Home’s sidebar.')}
					{switchRow('projectTabs', 'Project Git tab', 'Show issues and pull requests in a Git tab of a project whose remote this extension claims.')}
				</Form>
			</Section>
		</div>
	);
}
