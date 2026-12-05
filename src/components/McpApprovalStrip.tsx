import type { McpApprovalDecision } from '@terminay/client-core';
import { Button } from '@terminay/design-system';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TerminalMcpApprovals } from '../workspace/mcpApprovals/useServerMcpApprovals';

/**
 * How far the strip's top is above the bottom of its terminal's area (the
 * strip and any row under it, such as the phone's keys), set on its pane so
 * bottom notices sit above it.
 */
const HEIGHT_VARIABLE = '--terminal-mcp-approval';

/**
 * An MCP request waiting on the user, shown inline at the bottom of the
 * terminal that made it, under its output. It is a row of the pane, never a
 * modal or a window, so it works the same on desktop, in a browser, and on a
 * phone. Every client showing the terminal shows it; the first decision
 * clears it everywhere.
 */
export function McpApprovalStrip({ pending }: { readonly pending: TerminalMcpApprovals }) {
	const approval = pending.approvals[0];
	const [expanded, setExpanded] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const approvalId = approval?.id;
	const stripRef = useRef<HTMLElement>(null);
	const shown = approval !== undefined;
	useLayoutEffect(() => {
		const strip = stripRef.current;
		const pane = strip?.parentElement;
		if (!shown || strip === null || pane === null || pane === undefined) return;
		const publish = (): void => {
			const area =
				pane.getBoundingClientRect().bottom -
				Number.parseFloat(getComputedStyle(pane).paddingBottom || '0');
			const height = Math.max(
				strip.offsetHeight,
				Math.round(area - strip.getBoundingClientRect().top),
			);
			pane.style.setProperty(HEIGHT_VARIABLE, `${height}px`);
		};
		publish();
		const observer =
			typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(publish);
		observer?.observe(strip);
		// A row appearing under the strip moves it without resizing it; the
		// terminal above it changes size whenever that happens.
		const terminal = pane.querySelector(':scope > .terminal-panel-root');
		if (terminal !== null) observer?.observe(terminal);
		return () => {
			observer?.disconnect();
			pane.style.removeProperty(HEIGHT_VARIABLE);
		};
	}, [shown]);
	useEffect(() => {
		setExpanded(false);
		setBusy(false);
		setError(undefined);
	}, [approvalId]);
	if (approval === undefined) return null;
	const decide = (decision: McpApprovalDecision) => {
		setBusy(true);
		setError(undefined);
		pending.decide(approval.id, decision).catch((cause: unknown) => {
			setBusy(false);
			setError(cause instanceof Error ? cause.message : 'The decision could not be sent.');
		});
	};
	const count = pending.approvals.length;
	return (
		<section
			ref={stripRef}
			className="terminal-mcp-approval tds-dark"
			role="alert"
			aria-label="MCP permission request"
			data-mcp-approval-id={approval.id}
		>
			<div className="terminal-mcp-approval-summary">
				<p>
					<strong>{approval.agent}</strong> in <strong>{approval.terminalTitle}</strong> wants to{' '}
					{approval.summary}.
				</p>
				<span className="terminal-mcp-approval-meta">
					{approval.groupLabel}
					{count > 1 ? ` · 1 of ${count}` : ''}
				</span>
			</div>
			{approval.details.length > 0 ? (
				<div className="terminal-mcp-approval-actions">
					<Button kind="quiet" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
						{expanded ? 'Hide details' : 'Show details'}
					</Button>
				</div>
			) : null}
			{expanded ? (
				<dl className="terminal-mcp-approval-details">
					{approval.details.map((detail, index) => (
						// Details are an ordered list whose labels may repeat.
						<div key={index}>
							<dt>{detail.label}</dt>
							<dd>{detail.code === true ? <pre>{detail.value}</pre> : detail.value}</dd>
						</div>
					))}
				</dl>
			) : null}
			{error === undefined ? null : (
				<p className="terminal-mcp-approval-error" role="alert">
					{error}
				</p>
			)}
			<div className="terminal-mcp-approval-actions">
				<Button kind="primary" busy={busy} onClick={() => decide('once')}>
					Allow one time
				</Button>
				<Button busy={busy} onClick={() => decide('session')}>
					Allow this session
				</Button>
				<Button kind="danger" busy={busy} onClick={() => decide('decline')}>
					Decline
				</Button>
			</div>
		</section>
	);
}
