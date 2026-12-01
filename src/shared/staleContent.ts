/**
 * What a list says when a refresh failed and it is still showing what it
 * loaded before (rule 44). The content stays where it was; this is only the
 * sentence that is honest about its age.
 */

import { formatAgo, formatClock } from '@terminay/design-system';

const DAY = 24 * 60 * 60_000;

export type StaleNotice = Readonly<{ title: string; detail: string }>;

/**
 * `what` is the plural noun the list holds, in lower case: "pull requests".
 * `reason` is why the refresh failed, when the server or forge said.
 */
export function staleNotice(
	input: Readonly<{
		what: string;
		loadedAt: number;
		reason?: string | undefined;
		now?: number;
		timeZone?: string;
	}>,
): StaleNotice {
	const { what, loadedAt, reason, now = Date.now(), timeZone } = input;
	// A past time (rule 45). Within a day it is the clock time, which stays
	// true while the notice sits there; older than that, how long ago.
	const at = Math.min(loadedAt, now);
	const zone = timeZone === undefined ? {} : { timeZone };
	const when =
		now - at < DAY ? `at ${formatClock(at, zone)}` : formatAgo(at, { now, ...zone });
	const why = reason?.trim();
	return {
		title: `These ${what} may be out of date`,
		detail: `Last loaded ${when}.${why ? ` ${/[.!?]$/u.test(why) ? why : `${why}.`}` : ''}`,
	};
}
