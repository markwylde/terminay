import type {
	ConnectedServer,
	ConnectedServerSave,
	ConnectedServersClient,
	ConnectedServerStatus,
} from '@terminay/client-core';
import {
	Actions,
	Banner,
	Button,
	CardPart,
	Choice,
	EmptyState,
	Field,
	Form,
	MenuButton,
	Row,
	Section,
	Status,
	type StatusName,
	useConfirm,
} from '@terminay/design-system';
import { type ReactElement, useCallback, useEffect, useState } from 'react';
import './ConnectedMcpServersSettings.css';

/**
 * Settings > AI > Connected MCP servers (mcp-app-gateway).
 *
 * Terminay connects to these servers itself and offers their tools to agents
 * through the Terminay MCP server, which is what lets a tool's app window
 * appear in the terminal. A credential is write-only here: once saved, only
 * its name comes back.
 */

type Credential = {
	/** Stable row identity while editing. */
	id: number;
	name: string;
	value: string;
	/** Already stored on the server; the value is not known to this client. */
	stored: boolean;
	remove: boolean;
};

type Draft = {
	previousName?: string;
	name: string;
	enabled: boolean;
	transport: 'stdio' | 'http';
	command: string;
	args: string;
	url: string;
	env: Credential[];
	headers: Credential[];
};

let nextCredentialId = 0;
const stored = (names: readonly string[]): Credential[] =>
	names.map((name) => ({
		id: ++nextCredentialId,
		name,
		value: '',
		stored: true,
		remove: false,
	}));

function draftOf(server?: ConnectedServer): Draft {
	return {
		...(server === undefined ? {} : { previousName: server.name }),
		name: server?.name ?? '',
		enabled: server?.enabled ?? true,
		transport: server?.transport ?? 'stdio',
		command: server?.command ?? '',
		args: (server?.args ?? []).join('\n'),
		url: server?.url ?? '',
		env: stored(server?.envNames ?? []),
		headers: stored(server?.headerNames ?? []),
	};
}

/** What changes: a typed value sets it, a removed row clears it, and a stored
 * row left alone is not mentioned, so the server keeps it. */
export function credentialChanges(
	rows: readonly Pick<Credential, 'name' | 'value' | 'stored' | 'remove'>[],
): Record<string, string | null> {
	const changes: Record<string, string | null> = {};
	for (const row of rows) {
		const name = row.name.trim();
		if (name === '') continue;
		if (row.remove) {
			if (row.stored) changes[name] = null;
		} else if (row.value !== '' || !row.stored) changes[name] = row.value;
	}
	return changes;
}

export function toConnectedServerSave(draft: Draft): ConnectedServerSave {
	const base = {
		...(draft.previousName === undefined ? {} : { previousName: draft.previousName }),
		name: draft.name.trim(),
		enabled: draft.enabled,
	};
	return draft.transport === 'stdio'
		? {
				...base,
				transport: 'stdio',
				command: draft.command.trim(),
				args: draft.args
					.split('\n')
					.map((arg) => arg.trim())
					.filter((arg) => arg !== ''),
				env: credentialChanges(draft.env),
			}
		: {
				...base,
				transport: 'http',
				url: draft.url.trim(),
				headers: credentialChanges(draft.headers),
			};
}

export function connectedServerStatusText(
	status: ConnectedServerStatus | undefined,
	enabled: boolean,
): string {
	if (!enabled || status?.state === 'disabled') return 'Disabled';
	if (status === undefined || status.state === 'idle')
		return 'Starts when an agent first needs it';
	if (status.state === 'connected')
		return `Connected · ${status.tools} tool${status.tools === 1 ? '' : 's'}`;
	return `Not connected: ${status.reason ?? 'it did not answer'}`;
}

/** The shared status word for a server's state; the sentence beside it says the rest. */
function connectedServerStatusName(
	status: ConnectedServerStatus | undefined,
	enabled: boolean,
): StatusName {
	if (!enabled || status?.state === 'disabled') return 'stopped';
	if (status === undefined || status.state === 'idle' || status.state === 'connected') return 'idle';
	return 'failed';
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

const TRANSPORTS = [
	{ value: 'stdio', label: 'Local command' },
	{ value: 'http', label: 'Remote URL' },
];

export function ConnectedMcpServersSettings(props: {
	readonly client: ConnectedServersClient;
}): ReactElement {
	const { client } = props;
	const confirm = useConfirm();
	const [servers, setServers] = useState<readonly ConnectedServer[]>([]);
	const [status, setStatus] = useState<readonly ConnectedServerStatus[]>([]);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const load = useCallback(async () => {
		try {
			const listed = await client.list();
			setServers(listed.servers);
			setStatus(listed.status);
		} catch {
			// Without authority there is nothing to manage here.
			setServers([]);
			setStatus([]);
		}
	}, [client]);

	useEffect(() => {
		void load();
		try {
			return client.onChanged(() => void load());
		} catch {
			return undefined;
		}
	}, [client, load]);

	const run = async (work: () => Promise<unknown>): Promise<boolean> => {
		setBusy(true);
		setError(null);
		try {
			await work();
			await load();
			return true;
		} catch (failure) {
			setError(failure instanceof Error ? failure.message : 'The change was not saved.');
			return false;
		} finally {
			setBusy(false);
		}
	};

	const submit = async (): Promise<undefined> => {
		if (draft === null || busy) return undefined;
		if (await run(() => client.save(toConnectedServerSave(draft)))) setDraft(null);
		return undefined;
	};

	const remove = async (server: ConnectedServer): Promise<void> => {
		const yes = await confirm({
			title: `Remove ${server.name}?`,
			body: 'Terminay forgets how to reach it and the values saved for it, and agents lose its tools. This cannot be undone.',
			verb: 'Remove',
		});
		if (yes) void run(() => client.remove(server.name));
	};

	const credentialRows = (kind: 'env' | 'headers', label: string): ReactElement => {
		const rows = draft?.[kind] ?? [];
		const update = (id: number, change: Partial<Credential>): void =>
			setDraft((current) =>
				current === null
					? current
					: {
							...current,
							[kind]: current[kind].map((row) => (row.id === id ? { ...row, ...change } : row)),
						},
			);
		return (
			<CardPart
				label={label}
				className="connected-servers-credentials"
				{...(rows.some((row) => row.stored)
					? {
							help: `Saved values are kept only while the ${kind === 'env' ? 'command and arguments' : 'address'} stay the same. Change ${kind === 'env' ? 'them' : 'it'} and you will need to enter the values again.`,
						}
					: {})}
			>
				{rows.map((row) => (
					<div key={row.id} className="connected-servers-credential">
						<input
							className="tds-input"
							data-mono=""
							aria-label={`${label} name`}
							value={row.name}
							disabled={row.stored}
							placeholder={kind === 'env' ? 'NAME' : 'Header-Name'}
							onChange={(event) => update(row.id, { name: event.target.value })}
						/>
						<input
							className="tds-input"
							aria-label={`${label} value for ${row.name || 'new entry'}`}
							type="password"
							autoComplete="off"
							value={row.value}
							disabled={row.remove}
							placeholder={row.stored ? 'Set. Type to replace.' : 'Value'}
							onChange={(event) => update(row.id, { value: event.target.value })}
						/>
						<Button
							kind="quiet"
							aria-pressed={row.remove}
							onClick={() =>
								row.stored
									? update(row.id, { remove: !row.remove })
									: setDraft((current) =>
											current === null
												? current
												: { ...current, [kind]: current[kind].filter((entry) => entry.id !== row.id) },
										)
							}
						>
							{row.remove ? 'Keep' : 'Remove'}
						</Button>
					</div>
				))}
				<Button
					onClick={() =>
						setDraft((current) =>
							current === null
								? current
								: {
										...current,
										[kind]: [
											...current[kind],
											{ id: ++nextCredentialId, name: '', value: '', stored: false, remove: false },
										],
									},
						)
					}
				>
					Add {kind === 'env' ? 'variable' : 'header'}
				</Button>
			</CardPart>
		);
	};

	const problem =
		error === null ? null : <Banner role="alert" title="The change was not saved" detail={error} />;

	return (
		<div className="connected-servers">
			<Section title="Connected MCP servers">
				{draft === null ? problem : null}
				<Form card label="Connected MCP servers">
					<Row
						title="Servers Terminay connects to"
						wrap
						detail="Terminay connects to these servers and offers their tools to agents through the Terminay MCP server. A tool that has an app shows it in a window in the terminal the agent is running in. Connect a server here instead of in the agent; in both, its tools appear twice."
						{...(draft === null
							? {
									action: (
										<Button
											onClick={() => {
												setError(null);
												setDraft(draftOf());
											}}
										>
											Add server
										</Button>
									),
								}
							: {})}
					/>
					{servers.length === 0 ? (
						<EmptyState text="No servers are connected." />
					) : (
						servers.map((server) => {
							const state = status.find((entry) => entry.name === server.name);
							return (
								<Row
									key={server.name}
									className="connected-servers-item"
									wrap
									title={server.name}
									detail={
										<>
											<span className="connected-servers-target">
												{server.transport === 'stdio'
													? [server.command, ...(server.args ?? [])].join(' ')
													: server.url}
											</span>
											<span
												className="connected-servers-status"
												data-state={server.enabled ? (state?.state ?? 'idle') : 'disabled'}
											>
												<Status
													status={connectedServerStatusName(state, server.enabled)}
													detail={lowerFirst(connectedServerStatusText(state, server.enabled))}
												/>
											</span>
										</>
									}
									action={
										<>
											<Button
												off={busy}
												aria-label={`Edit ${server.name}`}
												onClick={() => {
													setError(null);
													setDraft(draftOf(server));
												}}
											>
												Edit
											</Button>
											<MenuButton
												icon="more"
												label={`${server.name} server`}
												items={[
													{
														id: 'toggle',
														label: server.enabled ? 'Disable' : 'Enable',
														...(busy ? { off: 'Another change is being saved.' } : {}),
														onSelect: () =>
															void run(() =>
																client.save({
																	previousName: server.name,
																	name: server.name,
																	enabled: !server.enabled,
																	transport: server.transport,
																	...(server.command === undefined ? {} : { command: server.command }),
																	...(server.args === undefined ? {} : { args: server.args }),
																	...(server.url === undefined ? {} : { url: server.url }),
																}),
															),
													},
													{
														id: 'remove',
														label: 'Remove…',
														danger: true,
														...(busy ? { off: 'Another change is being saved.' } : {}),
														onSelect: () => void remove(server),
													},
												]}
											/>
										</>
									}
								/>
							);
						})
					)}
				</Form>
			</Section>
			{draft === null ? null : (
				<div className="connected-servers-form">
					<Section title={draft.previousName === undefined ? 'Connect a server' : `Edit ${draft.previousName}`}>
						{problem}
						<Form
							card
							label={draft.previousName === undefined ? 'Connect a server' : `Edit ${draft.previousName}`}
							onSubmit={submit}
						>
							<Field
								label="Name"
								value={draft.name}
								placeholder="diagrams"
								autoCapitalize="none"
								spellCheck={false}
								onChange={(name) => setDraft({ ...draft, name })}
								help={
									<>
										Lowercase letters, digits, and hyphens. Agents see its tools as{' '}
										<code>{draft.name.trim() || 'name'}__tool</code>.
									</>
								}
							/>
							<Choice
								label="Kind"
								value={draft.transport}
								options={TRANSPORTS}
								onChange={(transport) =>
									setDraft({ ...draft, transport: transport === 'http' ? 'http' : 'stdio' })
								}
							/>
							{draft.transport === 'stdio' ? (
								<>
									<Field
										label="Command"
										mono
										value={draft.command}
										placeholder="npx"
										spellCheck={false}
										onChange={(command) => setDraft({ ...draft, command })}
										help="Runs once per project, in the project’s folder."
									/>
									<Field
										label="Arguments"
										mono
										rows={3}
										value={draft.args}
										placeholder={'-y\n@example/mcp-server'}
										spellCheck={false}
										onChange={(args) => setDraft({ ...draft, args })}
										help="One per line."
									/>
									{credentialRows('env', 'Environment variables')}
								</>
							) : (
								<>
									<Field
										label="URL"
										mono
										value={draft.url}
										placeholder="https://mcp.example.com/mcp"
										spellCheck={false}
										onChange={(url) => setDraft({ ...draft, url })}
									/>
									{credentialRows('headers', 'Request headers')}
								</>
							)}
							<Actions>
								<Button kind="primary" type="submit" busy={busy}>
									{draft.previousName === undefined ? 'Connect server' : 'Save changes'}
								</Button>
								<Button off={busy} onClick={() => setDraft(null)}>
									Cancel
								</Button>
							</Actions>
						</Form>
					</Section>
				</div>
			)}
		</div>
	);
}
