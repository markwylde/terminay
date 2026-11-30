/**
 * The words a row in the header Notifications list uses: what happened, and
 * how long ago. Kept apart from the component so the wording has one home.
 */

import { formatAgo } from '@terminay/design-system';
import type { AgentState } from '../types/agentStatus';

type ListedState = Exclude<AgentState, 'idle' | 'working'>;

const AGENT_HEADLINES: Record<ListedState, string> = {
	blocked: 'Agent is blocked',
	done: 'Agent finished',
	waiting: 'Agent is waiting for you',
};

const TERMINAL_HEADLINES: Record<ListedState, string> = {
	blocked: 'Terminal needs attention',
	done: 'Command finished',
	waiting: 'Terminal needs attention',
};

export function notificationHeadline(
	state: ListedState,
	isAgentStatus: boolean,
): string {
	return (isAgentStatus ? AGENT_HEADLINES : TERMINAL_HEADLINES)[state];
}

export function formatNotificationAge(
	since: number | undefined,
	now: number,
): string | null {
	if (since === undefined || !Number.isFinite(since)) return null;
	// A time ahead of this clock is a skewed clock, not a coming event.
	return formatAgo(Math.min(since, now), { now });
}
