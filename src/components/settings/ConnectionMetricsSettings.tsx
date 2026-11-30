import type { TerminayClient } from '@terminay/client-core';
import {
	CONNECTION_METRICS_OPERATIONS,
	type ConnectionMetricBreakdown,
	type ConnectionMetricDuration,
	type ConnectionMetricsSummary,
	type ConnectionMetricTrigger,
} from '@terminay/protocol';
import {
	Button,
	CardPart,
	Form,
	formatDate,
	Row,
	Table,
	usePageWide,
} from '@terminay/design-system';
import { useCallback, useEffect, useState } from 'react';

const TRIGGER_LABELS: Readonly<Record<ConnectionMetricTrigger, string>> = {
	initial: 'First connect',
	'resume-probe': 'Back to the app',
	heartbeat: 'Heartbeat missed',
	'transport-closed': 'Transport closed',
	manual: 'Retry',
};

/** The columns shown per trigger; the rest are in `get_connection_metrics`. */
const COLUMNS: readonly Readonly<{ key: ConnectionMetricDuration; label: string }>[] = [
	{ key: 'detectMs', label: 'Detect' },
	{ key: 'transportMs', label: 'Transport' },
	{ key: 'syncMs', label: 'Sync' },
	{ key: 'totalMs', label: 'Total' },
];

/** Sub-second timings, which the shared duration format rounds away. */
function formatMs(value: number | undefined): string {
	if (value === undefined) return '–';
	return value >= 10_000 ? `${(value / 1000).toFixed(0)}s` : value >= 1000 ? `${(value / 1000).toFixed(1)}s` : `${value}ms`;
}

function cell(breakdown: ConnectionMetricBreakdown, key: ConnectionMetricDuration): string {
	const stats = breakdown.durations[key];
	if (stats === undefined) return '–';
	return `${formatMs(stats.p50)} / ${formatMs(stats.p95)}`;
}

/**
 * The server's connection timing summary, under Record connection timings.
 * p50 / p95 per trigger; the full breakdown is in `get_connection_metrics`.
 */
export function ConnectionMetricsSettings({
	client,
	enabled,
}: Readonly<{ client: TerminayClient; enabled: boolean }>) {
	const wide = usePageWide();
	const [summary, setSummary] = useState<ConnectionMetricsSummary>();
	const [error, setError] = useState<string>();

	const refresh = useCallback(async () => {
		try {
			const response = await client.query(CONNECTION_METRICS_OPERATIONS.summary, {});
			setSummary(response.result as unknown as ConnectionMetricsSummary);
			setError(undefined);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		}
	}, [client]);

	useEffect(() => {
		void refresh();
	}, [refresh, enabled]);

	const clear = async () => {
		try {
			await client.command(CONNECTION_METRICS_OPERATIONS.clear, {});
		} finally {
			await refresh();
		}
	};

	if (error !== undefined)
		return (
			<Form card label="Connection timings">
				<Row
					title="Connection timings"
					wrap
					detail={<span role="status">This server does not report connection timings.</span>}
				/>
			</Form>
		);
	if (summary === undefined) return null;
	const triggers = (Object.keys(TRIGGER_LABELS) as ConnectionMetricTrigger[]).filter(
		(trigger) => summary.byTrigger[trigger] !== undefined,
	);
	const alive = summary.byKind['resume-alive'] ?? 0;
	const rows = triggers.map((trigger) => {
		const breakdown = summary.byTrigger[trigger] as ConnectionMetricBreakdown;
		return {
			trigger: TRIGGER_LABELS[trigger],
			count: String(breakdown.count),
			...Object.fromEntries(COLUMNS.map((column) => [column.key, cell(breakdown, column.key)])),
		} as Record<string, string>;
	});
	return (
		<div className="connection-metrics" data-testid="connection-metrics-summary">
			<Form card label="Connection timings">
				<Row
					wrap
					title={
						summary.count === 0
							? 'No samples yet'
							: `${summary.count} samples${summary.since === undefined ? '' : ` since ${formatDate(new Date(summary.since).getTime())}`}`
					}
					detail={
						summary.count === 0
							? enabled
								? 'Samples appear after a device connects or returns to the app.'
								: 'Turn on Record connection timings to start measuring.'
							: `Median / 95th percentile. Survived a return to the app ${alive} times; ${summary.overall.retried} needed more than one attempt.`
					}
					{...(summary.count > 0
						? { action: <Button onClick={() => void clear()}>Clear</Button> }
						: {})}
				/>
				{rows.length === 0 ? null : wide ? (
					<CardPart className="connection-metrics__table">
						<Table
							caption="Connection timings by trigger"
							columns={[
								{ key: 'trigger', label: 'Trigger' },
								{ key: 'count', label: 'Count', number: true },
								...COLUMNS.map((column) => ({ key: column.key, label: column.label, number: true })),
							]}
							rows={rows}
						/>
					</CardPart>
				) : (
					rows.map((row) => (
						<Row
							key={row.trigger}
							title={row.trigger}
							wrap
							detail={[
								`${row.count} samples`,
								...COLUMNS.map((column) => `${column.label} ${row[column.key]}`),
							].join(' · ')}
						/>
					))
				)}
			</Form>
		</div>
	);
}
