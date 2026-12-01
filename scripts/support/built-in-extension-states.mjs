/**
 * Reads the state of every built-in extension from Settings › Extensions.
 *
 * Each built-in is a row in the list section headed "Built-in", with its state
 * under its name. The section is found by its structure and its heading is
 * compared without case, so restyling or recasing the heading cannot hide it.
 *
 * The Windows installer probe runs only after a merge, so the Settings E2E
 * suite calls this too: a change to the list that the probe could not read
 * fails on the pull request instead.
 *
 * @param {import('@playwright/test').Page} page The window showing Settings › Extensions.
 * @returns {Promise<string[] | undefined>} One state per built-in, or undefined while the section is not shown.
 */
export function builtInExtensionStates(page) {
	return page.locator('.settings-list-section').evaluateAll((sections) => {
		const section = sections.find(
			(candidate) =>
				candidate.querySelector('.settings-list-section-title')?.textContent?.trim().toLowerCase() === 'built-in',
		);
		return section === undefined
			? undefined
			: [...section.querySelectorAll('.settings-list-item-status-text')].map((status) => status.textContent?.trim() ?? '');
	});
}

/** True while a built-in is still starting, reconnecting or being changed. */
export function isUnsettledExtensionState(state) {
	return /^(Starting|Reconnecting|Working)/u.test(state);
}
