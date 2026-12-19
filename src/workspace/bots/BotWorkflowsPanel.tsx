import type { SessionWorkflow } from '@terminay/client-core';
import {
	Banner,
	Body,
	Button,
	EmptyState,
	Form,
	MenuButton,
	Placeholder,
	Section,
	useConfirm,
} from '@terminay/design-system';
import type { BotProfile } from '@terminay/protocol';
import { useContext, useEffect, useState } from 'react';
import { WorkflowsContext } from '../workflows/useServerWorkflows';
import { WorkflowEmbed } from '../workflows/WorkflowEmbed';
import { workflowEntryLabel } from '../workflows/workflowOwnership';

/** A bot's unfinished workflows, newest first, as the server's list has them. */
export function useBotUnfinishedWorkflows(
	serverId: string,
	botId: string,
): readonly SessionWorkflow[] {
	const all = useContext(WorkflowsContext).get(serverId)?.all ?? [];
	return all
		.filter(
			(view) =>
				view.owner.kind === 'bot' &&
				view.owner.botId === botId &&
				view.state === 'attached' &&
				view.unfinished,
		)
		.reverse();
}

/** The workflows a bot owns, unfinished first (bot-workflows). */
export function BotWorkflowsPanel({
	serverId,
	bot,
}: Readonly<{ serverId: string; bot: BotProfile }>) {
	const server = useContext(WorkflowsContext).get(serverId);
	const client = server?.client;
	const all = server?.all;
	const confirm = useConfirm();
	const [pages, setPages] = useState(1);
	const [shown, setShown] = useState<
		Readonly<{ workflows: readonly SessionWorkflow[]; more: boolean }>
	>();
	const [failure, setFailure] = useState<string>();

	// A new list means a workflow changed, so the pages are read again.
	useEffect(() => {
		if (client === undefined) return;
		let current = true;
		void (async () => {
			const workflows: SessionWorkflow[] = [];
			let next: number | undefined = 0;
			for (let page = 0; page < pages && next !== undefined; page += 1) {
				const read = await client.ownedByBot(bot.id, next);
				workflows.push(...read.workflows);
				next = read.next;
			}
			if (current) setShown({ workflows, more: next !== undefined });
		})().catch(() => {
			if (current) setFailure('The workflows could not be read.');
		});
		return () => {
			current = false;
		};
	}, [client, all, bot.id, pages]);

	const remove = async (view: SessionWorkflow) => {
		if (client === undefined) return;
		const sure = await confirm({
			title: `Delete “${workflowEntryLabel(view)}”?`,
			body:
				'Its steps and notes are deleted. Messages that show it will say it is not available.',
			verb: 'Delete',
			danger: true,
		});
		if (!sure) return;
		setFailure(undefined);
		client
			.removeById(view.id)
			.catch(() => setFailure('The workflow could not be deleted.'));
	};

	return (
		<Body>
			<div className="bots-profile" data-terminay-bot-panel="workflows">
				{failure === undefined ? null : (
					<Banner role="alert" title={failure} />
				)}
				<Section title="Workflows">
					{shown === undefined ? (
						<Form card label="Workflows">
							<Placeholder rows={3} two waitingFor="Loading workflows" />
						</Form>
					) : shown.workflows.length === 0 ? (
						<Form card label="Workflows">
							<EmptyState
								text={`No workflows yet. ${bot.name} makes one when work has several steps.`}
							/>
						</Form>
					) : (
						<>
							<Form card label="Workflows">
								<ul className="bots-workflows">
									{shown.workflows.map((view) => (
										<li key={view.id} data-terminay-bot-workflow={view.id}>
											<WorkflowEmbed
												view={view}
												status
												actions={
													<MenuButton
														icon="more"
														label={`More for ${workflowEntryLabel(view)}`}
														items={[
															{
																id: 'delete',
																label: 'Delete…',
																danger: true,
																onSelect: () => void remove(view),
																data: {
																	'data-terminay-bot-workflow-delete': view.id,
																},
															},
														]}
													/>
												}
											/>
										</li>
									))}
								</ul>
							</Form>
							{shown.more ? (
								<Button onClick={() => setPages(pages + 1)}>Show more</Button>
							) : null}
						</>
					)}
				</Section>
			</div>
		</Body>
	);
}
