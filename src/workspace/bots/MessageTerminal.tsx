import { SettingsClient, TerminayClientFacade } from '@terminay/client-core';
import { Button } from '@terminay/design-system';
import type { MessageTerminalReference } from '@terminay/protocol';
import { ChevronRight, Terminal } from 'lucide-react';
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from 'react';
import { selectRootAgentStatusForTerminal } from '../../agentStatusStore';
import { AgentStatusIndicator } from '../../components/AgentStatusIndicator';
import type { WorkspaceConnectionContext } from '../../shared/connections/connectionRegistry';
import {
	useTerminalTitle,
	useWorkspaceSelection,
} from '../../shared/useWorkspaceProjection';
import { createServerTerminalSettingsClient } from '../../hooks/useTerminalSettings';
import type { AgentState, AgentStatusSnapshot } from '../../types/agentStatus';
import type { TerminalSettings } from '../../types/settings';
import { useTerminalMcpApprovals } from '../mcpApprovals/useServerMcpApprovals';
import {
	buildProjectInventoryEntries,
	serverActivityPresentationState,
	type WorkspaceInventoryEntry,
} from '../workspaceInventory';
import { resolveMessageTerminal } from './messageTerminalTarget';
import './MessageTerminal.css';

type TerminalLinkSettings = Pick<
	TerminalSettings,
	'activityIndicators' | 'agentIntegration'
>;
type TerminalLinkSource = Readonly<{
	serverId: string;
	connection: WorkspaceConnectionContext | undefined;
	inventory:
		| Readonly<Record<string, readonly WorkspaceInventoryEntry[]>>
		| undefined;
	localSettings: TerminalLinkSettings | undefined;
	agents: AgentStatusSnapshot | undefined;
	open: (serverId: string, reference: MessageTerminalReference) => void;
}>;
const MessageTerminalContext = createContext<
	| (TerminalLinkSource & { settings: TerminalLinkSettings | undefined })
	| undefined
>(undefined);

export function MessageTerminalProvider({
	children,
	serverId,
	connection,
	inventory,
	localSettings,
	agents,
	open,
}: TerminalLinkSource & { children: ReactNode }) {
	const client =
		localSettings === undefined ? connection?.applicationClient : undefined;
	const [remote, setRemote] = useState<{
		client: NonNullable<typeof client>;
		settings: TerminalLinkSettings;
	}>();
	useEffect(() => {
		if (client === undefined) return;
		const settingsClient = createServerTerminalSettingsClient(
			new SettingsClient(new TerminayClientFacade(client)),
		);
		let subscribed = true;
		const accept = (settings: TerminalLinkSettings) => {
			if (subscribed) setRemote({ client, settings });
		};
		const unsubscribe = settingsClient.onChanged((value) => {
			accept(value as unknown as TerminalLinkSettings);
		});
		void settingsClient.get<TerminalSettings>().then(accept, () => undefined);
		return () => {
			subscribed = false;
			unsubscribe();
		};
	}, [client]);
	const settings =
		localSettings ?? (remote?.client === client ? remote?.settings : undefined);
	const value = useMemo(
		() => ({
			serverId,
			connection,
			inventory,
			localSettings,
			agents,
			open,
			settings,
		}),
		[serverId, connection, inventory, localSettings, agents, open, settings],
	);
	return (
		<MessageTerminalContext value={value}>{children}</MessageTerminalContext>
	);
}

function indicatorState(
	entry: WorkspaceInventoryEntry | undefined,
): AgentState | undefined {
	if (entry === undefined || entry.indicatorsSuppressed || entry.untracked)
		return undefined;
	if (entry.unknown) return 'idle';
	if (entry.isAgentStatus) {
		const state = entry.status;
		if (state === 'working') return state;
		if (
			entry.agentUnread &&
			(state === 'waiting' || state === 'blocked' || state === 'done')
		)
			return state;
		return undefined;
	}
	if (entry.status === 'recent') return 'working';
	if (entry.status === 'unviewed') return 'done';
	if (entry.status === 'attention') return 'blocked';
	return undefined;
}

export function MessageTerminal({
	reference,
}: Readonly<{ reference: MessageTerminalReference }>) {
	const source = useContext(MessageTerminalContext);
	const snapshot = useWorkspaceSelection(
		source?.connection?.workspaceSnapshotStore,
		(current) => current,
	);
	const target =
		source && resolveMessageTerminal(snapshot, source.serverId, reference);
	const approvals = useTerminalMcpApprovals(
		source?.serverId,
		target === undefined ? undefined : reference.sessionId,
	);
	const panel = target?.panel;
	const project = target?.project;
	const entry =
		project &&
		source?.inventory?.[project.id]?.find(
			(item) =>
				item.kind === 'terminal' &&
				item.panelId === panel?.id &&
				item.sessionId === reference.sessionId,
		);
	const activityStore =
		target !== undefined && entry === undefined
			? source?.connection?.activityClient?.store
			: undefined;
	const subscribe = useCallback(
		(notify: () => void) =>
			activityStore?.subscribe(notify) ?? (() => undefined),
		[activityStore],
	);
	const activity = useSyncExternalStore(
		subscribe,
		() => activityStore?.snapshot.sessions[reference.sessionId],
	);
	const liveTitle = useTerminalTitle(
		source?.connection?.terminalTitleStore,
		panel?.id,
		entry?.title ?? panel?.title,
	);
	if (source === undefined || panel === undefined || project === undefined) {
		const loading =
			source?.connection?.workspaceSnapshotStore !== undefined &&
			snapshot === null;
		return (
			<div
				className="message-terminal"
				data-message-terminal={loading ? 'loading' : 'unavailable'}
				aria-busy={loading || undefined}
			>
				{loading ? 'Loading terminal…' : 'Terminal unavailable'}
			</div>
		);
	}

	const title = liveTitle ?? 'Terminal';
	const emoji = entry?.emoji ?? panel.emoji;
	let statusEntry = entry;
	// A terminal the window is not presenting has no Dockview inventory. Use
	// the same inventory builder with facts from this terminal's connection.
	if (statusEntry === undefined && source.settings !== undefined) {
		const agent =
			source.agents &&
			selectRootAgentStatusForTerminal(source.agents, reference.sessionId);
		statusEntry = buildProjectInventoryEntries({
			agentIntegrationEnabled: source.settings.agentIntegration.enabled,
			project: {
				id: project.id,
				title: project.name,
				color: project.color ?? '',
				emoji: project.icon ?? '',
			},
			panels: [
				{
					id: panel.id,
					params: {
						sessionId: reference.sessionId,
						activityIndicatorsEnabled:
							panel.activityIndicatorsEnabled !== false,
						showActiveTabActivityIndicator:
							source.settings.activityIndicators.showActiveTabs,
						showFinishedTabActivityIndicator:
							source.settings.activityIndicators.showFinishedTabs,
						...(agent !== undefined && agent.updatedAt >= reference.createdAt
							? { agentState: agent.state, agentUnread: agent.unread }
							: {}),
						...(activity?.projectId === project.id &&
						activity.updatedAt >= reference.createdAt
							? {
									terminalActivityState:
										serverActivityPresentationState(activity),
								}
							: {}),
					},
				},
			],
		})[0];
	}
	const state = approvals ? 'blocked' : indicatorState(statusEntry);
	const unknown = !approvals && statusEntry?.unknown === true;
	const status = unknown
		? 'Unknown'
		: state === 'working'
			? 'Working'
			: state === 'done'
				? 'Done'
				: 'Needs you';
	return (
		<Button
			className="message-terminal"
			data-message-terminal="available"
			aria-label={`Open terminal ${title} in ${project.name}`}
			aria-description={
				state === undefined
					? undefined
					: approvals
						? 'Waiting for your approval'
						: status
			}
			title={`${title} · ${project.name}`}
			onClick={() => source.open(source.serverId, reference)}
		>
			<span className="message-terminal__icon" aria-hidden="true">
				{emoji || <Terminal />}
			</span>
			<span className="message-terminal__label">
				<span className="message-terminal__title">{title}</span>
				<span className="message-terminal__project">{project.name}</span>
			</span>
			{state === undefined ? null : (
				<span className="message-terminal__status" aria-hidden="true">
					<AgentStatusIndicator
						state={state}
						unknown={unknown}
						needsAttention={
							approvals !== undefined || statusEntry?.status === 'attention'
						}
					/>
					{status}
				</span>
			)}
			<ChevronRight className="message-terminal__chevron" aria-hidden="true" />
		</Button>
	);
}
