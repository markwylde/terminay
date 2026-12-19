/**
 * Home's recording tabs.
 *
 * Recordings are server-owned terminal captures. The Recordings section is the
 * timeline of one server's — the one the window works in unless a person picks
 * another, chosen the way the Automations section chooses — and never merges
 * two servers' timelines. Each recording a person opens is a Home tab of its
 * own, so the timeline stays where it was and several replays can be open at
 * once. Closing a replay tab deletes nothing.
 *
 * Every panel talks to its server through that connection's canonical
 * `RecordingsClient`; only the frame around the timeline is Home's.
 */

import { RecordingsClient, TerminayClientFacade } from '@terminay/client-core';
import {
	Dark,
	EmptyState,
	Form,
	Page,
	PageHeader,
	Section,
} from '@terminay/design-system';
import { FEATURE_CAPABILITIES } from '@terminay/protocol';
import { useMemo, useState } from 'react';
import {
	RecordingReplay,
	RecordingsTimeline,
} from '../../components/RecordingsWindow';
import type { WorkspaceConnectionContext } from '../../shared/connections/connectionRegistry';
import type { AutomationsSectionServer } from '../automations/AutomationPanels';
import { selectAutomationServer } from '../automations/automationsModel';

export function supportsRecordings(
	capabilities: readonly string[] | undefined,
): boolean {
	return capabilities?.includes(FEATURE_CAPABILITIES.recording) === true;
}

/** What a recording panel asks of the tab it is drawn in. */
export type RecordingTabHost = Readonly<{
	/** Open a recording's replay, or bring its tab to the front. */
	openRecording: (
		target: Readonly<{ serverId: string; recordingId: string }>,
	) => void;
	close: () => void;
	/** Bring the timeline forward, where it can offer Undo for a deletion. */
	showTimeline?: () => void;
	/** Open Settings at a category. */
	openSettings: (categoryId: string) => void;
	setTitle: (title: string) => void;
}>;

type RecordingsSectionData = Readonly<{
	servers: readonly AutomationsSectionServer[];
	/** The server the window is working in; the timeline's default choice. */
	workingServerId?: string;
}>;

function useRecordingsClient(
	context: WorkspaceConnectionContext | undefined,
): RecordingsClient | undefined {
	const applicationClient = context?.applicationClient;
	return useMemo(
		() =>
			applicationClient === undefined
				? undefined
				: new RecordingsClient(new TerminayClientFacade(applicationClient)),
		[applicationClient],
	);
}

/** The timeline that offers Undo for one server's recordings. */
const recordingsUndoScope = (serverId: string) => `recordings:${serverId}`;

export function RecordingsListPanel({
	data,
	host,
	isVisible,
}: Readonly<{
	data: RecordingsSectionData;
	host: RecordingTabHost;
	isVisible: boolean;
}>) {
	const { servers, workingServerId } = data;
	const [requestedServer, setRequestedServer] = useState<string>();
	const selection = useMemo(
		() =>
			selectAutomationServer(
				servers,
				requestedServer,
				workingServerId,
				supportsRecordings,
			),
		[requestedServer, servers, workingServerId],
	);
	const serverId = selection.selected?.serverId;
	const server = servers.find((candidate) => candidate.serverId === serverId);
	const client = useRecordingsClient(server?.context);

	if (serverId === undefined || client === undefined)
		return (
			<Dark>
				<div className="home-section home-recordings" data-terminay-recordings>
					<Page label="Recordings" header={<PageHeader title="Recordings" />}>
						<Section>
							<Form card label="Recordings">
								<div data-terminay-recordings-unsupported="true">
									<EmptyState
										text={
											selection.unsupported.length === 0
												? 'Recordings appear here once a server is connected.'
												: `${selection.unsupported.map((choice) => choice.label).join(', ')} ${selection.unsupported.length === 1 ? 'does' : 'do'} not support recordings. Update Terminay Server there to use them.`
										}
									/>
								</div>
							</Form>
						</Section>
					</Page>
				</div>
			</Dark>
		);

	return (
		<Dark>
			<div className="home-section home-recordings" data-terminay-recordings>
				<RecordingsTimeline
					// A different server is a different timeline.
					key={serverId}
					client={client}
					undoScope={recordingsUndoScope(serverId)}
					{...(selection.showsSelector
						? {
								server: {
									value: serverId,
									options: selection.choices.map((choice) => ({
										value: choice.serverId,
										label: choice.label,
									})),
									onChange: setRequestedServer,
								},
							}
						: {})}
					isVisible={isVisible}
					onOpen={({ recordingId }) =>
						host.openRecording({ serverId, recordingId })
					}
					onOpenSettings={() => host.openSettings('recording')}
				/>
			</div>
		</Dark>
	);
}

export function RecordingReplayPanel({
	data,
	host,
	recordingId,
	serverId,
}: Readonly<{
	data: RecordingsSectionData;
	host: RecordingTabHost;
	recordingId: string;
	serverId: string;
}>) {
	const server = data.servers.find(
		(candidate) => candidate.serverId === serverId,
	);
	const client = useRecordingsClient(server?.context);
	if (client === undefined)
		return (
			<Dark>
				<Page label="Recording" header={<PageHeader title="Recording" />}>
					<Section title="Recording">
						<Form card label="Recording">
							<div role="status">
								<EmptyState
									text={
										server === undefined
											? 'This recording’s server is not attached to this window.'
											: `${server.label} is not connected.`
									}
								/>
							</div>
						</Form>
					</Section>
				</Page>
			</Dark>
		);
	return (
		<Dark>
			<RecordingReplay
				client={client}
				recordingId={recordingId}
				undoScope={recordingsUndoScope(serverId)}
				{...(host.showTimeline === undefined
					? {}
					: { showTimeline: host.showTimeline })}
				onDeleted={host.close}
				onTitle={host.setTitle}
			/>
		</Dark>
	);
}
