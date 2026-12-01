/**
 * What a list says when a refresh failed and it is still showing what it
 * loaded before (rule 44). The content stays where it was; this is only the
 * sentence that is honest about its age.
 */

import { formatWhen } from '@terminay/design-system';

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
	const when = formatWhen(Math.min(loadedAt, now), {
		now,
		...(timeZone === undefined ? {} : { timeZone }),
	});
	const why = reason?.trim();
	return {
		title: `These ${what} may be out of date`,
		detail: `Last loaded ${when}.${why ? ` ${/[.!?]$/u.test(why) ? why : `${why}.`}` : ''}`,
	};
}
