import type { WorkflowClient, WorkflowTemplateState } from '@terminay/client-core';
import type { LibrarySource } from '../settings/useLibraryAutosave.ts';
import {
	type DraftTemplate,
	describeSaveError,
	draftFrom,
	effectiveSteps,
	isStaleSave,
	templateFingerprint,
	templateInput,
	templateProblems,
} from './workflowLibraryModel.ts';

/**
 * Gives a template's new steps the ids the server gave them. Steps are found
 * by their row's key: the template may have been reordered since it was sent.
 */
export function acknowledgeTemplate(
	template: DraftTemplate,
	sent: DraftTemplate,
	saved: DraftTemplate,
): DraftTemplate {
	const sentSteps = effectiveSteps(sent);
	if (sentSteps.length !== saved.steps.length) return template;
	const ids = new Map(sentSteps.map((step, index) => [step.key, saved.steps[index]?.id]));
	let changed = false;
	const steps = template.steps.map((step) => {
		const id = ids.get(step.key);
		if (id === undefined || id === step.id) return step;
		changed = true;
		return { ...step, id };
	});
	return changed ? { ...template, steps } : template;
}

export function createWorkflowLibrarySource(
	client: WorkflowClient,
): LibrarySource<WorkflowTemplateState, DraftTemplate> {
	return {
		contentOf: (state) => {
			const { templates, categories } = draftFrom(state);
			return { items: templates, categories };
		},
		fingerprint: templateFingerprint,
		problems: templateProblems,
		send: (content, expectedRevision) =>
			client.replaceTemplates(content.items.map(templateInput), content.categories, { expectedRevision }),
		load: () => client.templates(),
		subscribe: (listener) =>
			client.onTemplatesChanged(
				() =>
					void client.templates().then(listener, () => {
						// The next change, or the next save, reads them again.
					}),
			),
		isStale: isStaleSave,
		describeError: describeSaveError,
		acknowledge: acknowledgeTemplate,
	};
}
