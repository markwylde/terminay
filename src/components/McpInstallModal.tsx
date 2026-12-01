import { useCallback, useEffect, useState } from 'react';
import type { JSX } from 'react';
import {
	Banner,
	Button,
	CardPart,
	Dark,
	Form,
	Icon,
	Page,
	Placeholder,
	Row,
	Section,
} from '@terminay/design-system';
import { Check, Plug } from 'lucide-react';
import type {
	McpAgentId,
	McpAgentInstallState,
	McpInstallStatus,
} from '../types/terminay';
import { InPageWindow } from '../shared/inPageWindow/InPageWindow';
import './mcpInstallModal.css';
import type { McpInstallClient } from '../services/serverApplicationFeatureClients';

export interface McpInstallModalProps {
	client?: McpInstallClient;
	open: boolean;
	onClose: () => void;
}

export function McpInstallModal({
	client,
	open,
	onClose,
}: McpInstallModalProps): JSX.Element | null {
	const [status, setStatus] = useState<McpInstallStatus | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [busyAgent, setBusyAgent] = useState<McpAgentId | null>(null);
	const [rowErrors, setRowErrors] = useState<Partial<Record<McpAgentId, string>>>(
		{},
	);

	const refreshStatus = useCallback(async () => {
		setIsLoading(true);
		setLoadError(null);
		try {
			if (client === undefined) throw new Error('MCP installation is unavailable on the selected server.');
			const nextStatus = await client.getStatus();
			setStatus(nextStatus);
		} catch (error) {
			setLoadError(
				error instanceof Error ? error.message : 'Failed to load MCP status.',
			);
		} finally {
			setIsLoading(false);
		}
	}, [client]);

	useEffect(() => {
		if (!open) {
			return;
		}

		let isMounted = true;

		setIsLoading(true);
		setLoadError(null);
		if (client === undefined) {
			setLoadError('MCP installation is unavailable on the selected server.');
			setIsLoading(false);
			return;
		}
		void client
			.getStatus()
			.then((nextStatus) => {
				if (!isMounted) {
					return;
				}
				setStatus(nextStatus);
			})
			.catch((error: unknown) => {
				if (!isMounted) {
					return;
				}
				setLoadError(
					error instanceof Error ? error.message : 'Failed to load MCP status.',
				);
			})
			.finally(() => {
				if (!isMounted) {
					return;
				}
				setIsLoading(false);
			});

		return () => {
			isMounted = false;
		};
	}, [client, open]);

	const runAction = useCallback(
		async (agent: McpAgentId, action: McpInstallAction) => {
			if (busyAgent) {
				return;
			}

			setBusyAgent(agent);
			setRowErrors((previous) => {
				if (!previous[agent]) {
					return previous;
				}
				const { [agent]: _removed, ...rest } = previous;
				return rest;
			});

			try {
				const result =
					action === 'uninstall'
						? await client?.uninstall(agent)
						: action === 'replace'
							? await client?.replace(agent)
							: await client?.install(agent);
				if (result === undefined) throw new Error('MCP installation is unavailable on the selected server.');

				if (!result.ok) {
					setRowErrors((previous) => ({
						...previous,
						[agent]: result.error ?? result.message ?? 'Something went wrong.',
					}));
				}

				setStatus((previous) => {
					if (!previous) {
						return previous;
					}
					return {
						...previous,
						agents: previous.agents.map((entry) =>
							entry.id === agent
								? { ...entry, installed: result.installed }
								: entry,
						),
					};
				});
				// A replace turns a changed row into an installed one; reread the
				// row state rather than guessing it.
				if (result.ok && action === 'replace') await refreshStatus();
			} catch (error) {
				setRowErrors((previous) => ({
					...previous,
					[agent]:
						error instanceof Error ? error.message : 'Something went wrong.',
				}));
				await refreshStatus();
			} finally {
				setBusyAgent(null);
			}
		},
		[busyAgent, client, refreshStatus],
	);

	if (!open) {
		return null;
	}

	return (
		<InPageWindow
			icon={<Plug size={14} className="mcp-install-title-icon" />}
			kind={{ resizable: false, width: 560 }}
			name="mcp-install"
			title="Install Terminay MCP"
			onClose={onClose}
		>
			<Dark>
				<div className="mcp-install-modal">
					<Page label="Install Terminay MCP">
						{loadError ? (
							<Banner
								role="alert"
								title="The agents could not be read"
								detail={loadError}
							/>
						) : null}
						{isLoading && !status ? (
							<Section title="Agents">
								<Form card label="Agents">
									<Placeholder rows={6} two mark waitingFor="Loading agents" />
								</Form>
							</Section>
						) : null}
						{status ? (
							<McpInstallTargetList
								status={status}
								busyTarget={busyAgent}
								rowErrors={rowErrors}
								onAction={(agent) =>
									void runAction(agent.id, mcpInstallAction(agent))
								}
							/>
						) : null}
					</Page>
				</div>
			</Dark>
		</InPageWindow>
	);
}

export type McpInstallAction = 'install' | 'uninstall' | 'replace';

/** What a row's button does: a changed entry is replaced only on request. */
export function mcpInstallAction(agent: McpAgentInstallState): McpInstallAction {
	if (agent.state === 'changed') return 'replace';
	return agent.state === 'installed' ? 'uninstall' : 'install';
}

export interface McpInstallTargetListProps {
	status: McpInstallStatus;
	busyTarget: McpAgentId | null;
	rowErrors: Partial<Record<McpAgentId, string>>;
	onAction: (agent: McpAgentInstallState) => void;
}

/**
 * One row per contributed install target, keyed by target id. With no targets
 * the Built-in Agents extension that contributes them is disabled or missing,
 * so there is nothing to install.
 */
export function McpInstallTargetList({
	status,
	busyTarget,
	rowErrors,
	onAction,
}: McpInstallTargetListProps): JSX.Element {
	return (
		<Section title="Agents">
			<Form card label="Agents">
				{status.agents.length === 0 ? (
					<CardPart>
						<p className="mcp-install-note" role="note">
							MCP install targets come from the Built-in Agents extension,
							which is disabled or missing on this server. Enable it in
							Settings → Extensions to install Terminay MCP.
						</p>
					</CardPart>
				) : (
					<>
						{status.agents.map((agent) => (
							<McpAgentRow
								key={agent.id}
								agent={agent}
								busy={busyTarget === agent.id}
								disabled={busyTarget !== null && busyTarget !== agent.id}
								error={rowErrors[agent.id]}
								onAction={() => onAction(agent)}
							/>
						))}
						<CardPart
							help="Lets coding agents running in a Terminay terminal control the tabs in this window."
						/>
					</>
				)}
			</Form>
		</Section>
	);
}

interface McpAgentRowProps {
	agent: McpAgentInstallState;
	busy: boolean;
	disabled: boolean;
	error: string | undefined;
	onAction: () => void;
}

function McpAgentRow({
	agent,
	busy,
	disabled,
	error,
	onAction,
}: McpAgentRowProps): JSX.Element {
	const canAct =
		agent.state === 'installed' ||
		agent.state === 'not-installed' ||
		agent.state === 'changed';
	const action = mcpInstallAction(agent);
	const actionLabel =
		action === 'uninstall' ? 'Uninstall' : action === 'replace' ? 'Replace' : 'Install';
	const stateLabel =
		agent.state === 'installed'
			? 'Installed'
			: agent.state === 'not-installed'
				? 'Not installed'
				: agent.state === 'changed'
					? 'Changed — review config'
					: agent.state === 'error'
						? 'Error'
						: 'Unavailable';

	return (
		<Row
			data-mcp-install-target={agent.id}
			mark={
				agent.state === 'installed' ? (
					<Icon of={Check} className="mcp-install-installed" />
				) : (
					<span className="mcp-install-not-installed" aria-hidden="true" />
				)
			}
			title={agent.label}
			detail={
				<>
					<span>{stateLabel}</span>
					<span className="mcp-install-row-path" title={agent.configPath}>
						{agent.configPath}
					</span>
					{error ? <span className="tds-error">{error}</span> : null}
					{agent.message ? (
						<span className="tds-error">{agent.message}</span>
					) : null}
				</>
			}
			action={
				<Button
					kind={action === 'uninstall' ? 'danger' : 'outlined'}
					onClick={onAction}
					title={
						action === 'replace'
							? `Replace the terminay entry in ${agent.configPath} with this server's`
							: undefined
					}
					busy={busy}
					off={disabled || !canAct}
				>
					{busy ? 'Working…' : actionLabel}
				</Button>
			}
		/>
	);
}
