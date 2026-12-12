/**
 * The notice for schedules that came due while Terminay was closed.
 *
 * Missed occurrences are never run on their own. This says so, briefly and
 * without alarm, and offers to run each automation now or to dismiss the
 * notice. Both are server operations, so the notice clears on every client
 * together.
 */

import {
	DialogActions,
	Banner,
	Button,
	Dark,
	Form,
	formatAgo,
	Row,
} from '@terminay/design-system';
import { useState } from 'react';
import { automationsOnShow, refusalMessage } from './automationsModel';
import type { ServerAutomations } from './useServerAutomations';
import './automations.css';

export type MissedRunsNoticeProps = Readonly<{
	automations: ReadonlyMap<string, ServerAutomations>;
}>;

export function MissedRunsNotice({ automations }: MissedRunsNoticeProps) {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const servers = [...automations.values()].filter(
		(server) => automationsOnShow(server) && server.missed.length > 0,
	);
	if (servers.length === 0) return null;
	const namesServers = automations.size > 1;

	const act = async (work: () => Promise<unknown>) => {
		setBusy(true);
		setError(undefined);
		try {
			await work();
		} catch (cause) {
			setError(refusalMessage(cause));
		} finally {
			setBusy(false);
		}
	};

	return (
		<Dark>
			<div className="automations-missed-backdrop">
				<div
					className="automations-missed tds-alone"
					role="dialog"
					aria-modal="true"
					aria-labelledby="automations-missed-title"
					data-terminay-missed-runs="true"
				>
					<h2 id="automations-missed-title" className="automations-missed__title">
						While Terminay was closed
					</h2>
					<p className="automations-missed__text">
						These automations were scheduled to run while Terminay was closed.
						Nothing ran in the meantime. You can run them now if you like.
					</p>
					{error === undefined ? null : (
						<Banner
							role="alert"
							title="The automation did not run"
							detail={error}
						/>
					)}
					<Form card label="Missed automations">
						{servers.flatMap((server) =>
							server.missed.map((record) => {
								const name =
									server.automations.find(
										(automation) => automation.id === record.automationId,
									)?.name ?? 'An automation';
								return (
									<Row
										key={`${server.serverId}:${record.automationId}`}
										data-terminay-missed-run={record.automationId}
										title={`${name}${namesServers ? ` · ${server.label}` : ''}`}
										detail={
											record.missedCount === 1
												? `Missed ${formatAgo(record.latestDueAt)}`
												: `Missed ${record.missedCount} times, last ${formatAgo(record.latestDueAt)}`
										}
										action={
											<Button
												off={busy}
												aria-label={`Run ${name} now`}
												data-terminay-missed-run-now={record.automationId}
												onClick={() =>
													void act(async () => {
														await server.client.run(record.automationId);
														server.refresh();
													})
												}
											>
												Run now
											</Button>
										}
									/>
								);
							}),
						)}
					</Form>
					<DialogActions inset>
						<Button
							kind="primary"
							off={busy}
							data-terminay-missed-dismiss="true"
							onClick={() =>
								void act(async () => {
									await Promise.all(
										servers.map((server) => server.client.dismissMissed()),
									);
									for (const server of servers) server.refresh();
								})
							}
						>
							Dismiss
						</Button>
					</DialogActions>
				</div>
			</div>
		</Dark>
	);
}
