/** A directory listing that stopped before the directory's last item. */
export type CutListing = {
	readonly shown: number;
	/** Absent when the server does not report one. */
	readonly total?: number;
};

export function cutListing(page: {
	readonly entries: readonly unknown[];
	readonly truncated: boolean;
	readonly total?: number;
}): CutListing | undefined {
	if (!page.truncated) return undefined;
	return {
		shown: page.entries.length,
		...(page.total === undefined ? {} : { total: page.total }),
	};
}

const count = (value: number) => value.toLocaleString('en-US');

export function cutListingNote({ shown, total }: CutListing): string {
	return total === undefined
		? `Showing the first ${count(shown)} items.`
		: `Showing the first ${count(shown)} of ${count(total)} items.`;
}

/** The directory's item count, for a header over a cut listing. */
export function cutListingCount({ shown, total }: CutListing): string {
	return total === undefined
		? `${count(shown)}+ items`
		: `${count(total)} items`;
}
