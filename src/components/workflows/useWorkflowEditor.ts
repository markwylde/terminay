import type { WorkflowClient, WorkflowIconName } from '@terminay/client-core';
import { WORKFLOW_CLIENT_LIMITS } from '@terminay/client-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	moveMacroInLibrary,
	nextCategoryName,
	validCategoryName,
} from '../../shared/macroLibraryGroups';
import type { LibraryContent, SaveWhen } from '../settings/libraryAutosave';
import { libraryKey } from '../settings/retainedLibraries';
import { LIBRARY_STATUS_TEXT, useLibraryAutosave } from '../settings/useLibraryAutosave';
import {
	type DraftStep,
	type DraftTemplate,
	effectiveSteps,
	emptyStep,
	emptyTemplate,
	withSteps,
} from './workflowLibraryModel';
import { createWorkflowLibrarySource } from './workflowLibrarySource';
import {
	addAlongside,
	addAtEnd,
	addThen,
	addTrack,
	moveBeforeInTrack,
	moveWithinTrack,
	type Outline,
	outlineKeys,
	removeStep as removeFromOutline,
} from './workflowOutlineModel';

type WorkflowContent = LibraryContent<DraftTemplate>;

/**
 * The selected server's workflow templates being edited. They save as they
 * change (rule 33), as macros do. It lives as long as Settings does, so what
 * could not be saved is still there when the category is opened again.
 */
export function useWorkflowEditor(
	client: WorkflowClient | undefined,
	reachable: boolean,
	active: boolean,
	serverId: string,
) {
	const source = useMemo(
		() => (client === undefined ? undefined : createWorkflowLibrarySource(client)),
		[client],
	);
	const { store, snapshot, loadError } = useLibraryAutosave(
		libraryKey('workflows', serverId),
		source,
		reachable,
		active,
	);
	const draft = useMemo(
		() => ({ templates: snapshot.draft.items, categories: snapshot.draft.categories }),
		[snapshot.draft],
	);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [filter, setFilter] = useState('');
	const focusNameFor = useRef<string | null>(null);

	const isReady = reachable && snapshot.state !== undefined;
	const isLoaded = snapshot.state !== undefined;
	// Another server's library starts at its first template.
	useEffect(() => {
		setSelectedId(isLoaded ? (store?.snapshot().draft.items[0]?.id ?? null) : null);
	}, [store, isLoaded]);
	const selected = useMemo(
		() => draft.templates.find((template) => template.id === selectedId) ?? null,
		[draft.templates, selectedId],
	);

	const change = useCallback(
		(update: (current: WorkflowContent) => WorkflowContent, when: SaveWhen = 'now') =>
			store?.edit(update, when),
		[store],
	);

	const updateTemplate = (id: string, update: (template: DraftTemplate) => DraftTemplate, when: SaveWhen) =>
		change(
			(current) => ({
				...current,
				items: current.items.map((template) => (template.id === id ? update(template) : template)),
			}),
			when,
		);
	const updateSteps = (id: string, update: (steps: readonly DraftStep[]) => readonly DraftStep[], when: SaveWhen) =>
		updateTemplate(id, (template) => ({ ...template, steps: update(template.steps) }), when);
	/**
	 * A change to the outline's shape: the steps follow the outline's order,
	 * and from now on saving derives every step's dependencies (ADR-0128).
	 */
	const reshape = (
		id: string,
		update: (outline: Outline, template: DraftTemplate) => { outline: Outline; added?: DraftStep },
	) =>
		updateTemplate(id, (template) => {
			const { outline, added } = update(template.outline, template);
			if (outline === template.outline && added === undefined) return template;
			const byKey = new Map(
				[...template.steps, ...(added === undefined ? [] : [added])].map((step) => [step.key, step]),
			);
			const steps = outlineKeys(outline).flatMap((key) => {
				const step = byKey.get(key);
				return step === undefined ? [] : [step];
			});
			return { ...template, outline, steps, shapeChanged: true };
		}, 'now');
	const withNewStep = (
		id: string,
		place: (outline: Outline, key: string) => Outline,
	) =>
		reshape(id, (outline, template) => {
			if (template.steps.length >= WORKFLOW_CLIENT_LIMITS.maxSteps) return { outline };
			const added = emptyStep(template.steps.length + 1);
			return { outline: place(outline, added.key), added };
		});

	const addTemplate = (category: string) => {
		if (!isReady) return;
		const template = emptyTemplate(
			draft.templates.length + 1,
			draft.categories.includes(category) ? category : '',
		);
		change((current) => ({ ...current, items: [...current.items, template] }));
		setFilter('');
		focusNameFor.current = template.id;
		setSelectedId(template.id);
	};

	const duplicateSelected = () => {
		if (selected === null) return;
		const copy: DraftTemplate = {
			...emptyTemplate(draft.templates.length + 1, selected.category),
			name: `${selected.name} copy`,
			description: selected.description,
			openingPrompt: selected.openingPrompt,
			outline: [],
			shapeChanged: false,
			steps: [],
		};
		// A copy's steps are new steps with keys of their own, waiting on the same steps.
		const source = effectiveSteps(selected);
		const keys = new Map(source.map((step) => [step.key, emptyStep(0).key]));
		const copied = withSteps(
			copy,
			source.map((step) => ({
				key: keys.get(step.key) as string,
				title: step.title,
				prompt: step.prompt,
				icon: step.icon,
				after: step.after.flatMap((key) => {
					const mapped = keys.get(key);
					return mapped === undefined ? [] : [mapped];
				}),
			})),
		);
		change((current) => {
			const items = [...current.items];
			items.splice(items.findIndex((template) => template.id === selected.id) + 1, 0, copied);
			return { ...current, items };
		});
		setSelectedId(copied.id);
	};

	const deleteSelected = () => {
		if (selected === null) return;
		const index = draft.templates.findIndex((template) => template.id === selected.id);
		const remaining = draft.templates.filter((template) => template.id !== selected.id);
		change((current) => ({ ...current, items: current.items.filter((template) => template.id !== selected.id) }));
		setSelectedId((remaining[index] ?? remaining[index - 1])?.id ?? null);
	};

	/** "+ Add step at the end". */
	const addStep = (id: string) => withNewStep(id, addAtEnd);
	/** "+ then": a step directly after `key` in its track. */
	const addStepThen = (id: string, key: string) =>
		withNewStep(id, (outline, added) => addThen(outline, key, added));
	/** "+ alongside": a step that runs alongside `key`. */
	const addStepAlongside = (id: string, key: string) =>
		withNewStep(id, (outline, added) => addAlongside(outline, key, added));
	/** "+ another track alongside" on the bracket named by its first step. */
	const addStepTrack = (id: string, group: string) =>
		withNewStep(id, (outline, added) => addTrack(outline, group, added));
	const removeStep = (id: string, key: string) =>
		reshape(id, (outline) => ({ outline: removeFromOutline(outline, key) }));
	const updateStep = (id: string, key: string, update: Partial<Pick<DraftStep, 'title' | 'prompt'>> & { icon?: WorkflowIconName | '' }) =>
		updateSteps(id, (steps) => steps.map((step) => (step.key === key ? { ...step, ...update } : step)),
			// A half-typed prompt is not stored; a title saves as it is typed.
			update.prompt !== undefined ? 'leave' : update.title !== undefined ? 'idle' : 'now');
	/** Alt+Arrow on a handle: one place within its track. */
	const moveStep = (id: string, key: string, direction: -1 | 1) =>
		reshape(id, (outline) => ({ outline: moveWithinTrack(outline, key, direction) }));
	/** A drop: before another step of the same track, or at its end. */
	const moveStepBefore = (id: string, key: string, before: string | null) =>
		reshape(id, (outline) => ({ outline: moveBeforeInTrack(outline, key, before) }));

	const createCategory = (): string => {
		const name = nextCategoryName(draft.categories);
		change((current) => ({ ...current, categories: [...current.categories, name] }));
		return name;
	};
	const renameCategory = (category: string, proposed: string): boolean => {
		const name = validCategoryName(proposed, draft.categories, category);
		if (name === null) return false;
		if (name === category) return true;
		change((current) => ({
			categories: current.categories.map((existing) => (existing === category ? name : existing)),
			items: current.items.map((template) => (template.category === category ? { ...template, category: name } : template)),
		}));
		return true;
	};
	const removeCategory = (category: string) =>
		change((current) => ({
			categories: current.categories.filter((existing) => existing !== category),
			items: current.items.map((template) => (template.category === category ? { ...template, category: '' } : template)),
		}));
	const assignNewCategory = (proposed: string) => {
		if (selected === null) return;
		const trimmed = proposed.trim().replace(/\s+/g, ' ');
		if (trimmed.length === 0) return;
		const existing = draft.categories.find((name) => name.toLowerCase() === trimmed.toLowerCase());
		const name = existing ?? validCategoryName(trimmed, draft.categories);
		if (name === null) return;
		change((current) => ({
			categories: existing === undefined ? [...current.categories, name] : current.categories,
			items: current.items.map((template) => (template.id === selected.id ? { ...template, category: name } : template)),
		}));
	};
	const moveTemplate = (id: string, target: Parameters<typeof moveMacroInLibrary>[2]) =>
		change((current) => ({ ...current, items: moveMacroInLibrary(current.items, id, target, current.categories) }));
	const reorderTemplates = (orderedIds: readonly string[]) => {
		const byId = new Map(draft.templates.map((template) => [template.id, template]));
		const reordered = orderedIds.map((id) => byId.get(id)).filter((template): template is DraftTemplate => template !== undefined);
		if (reordered.length === draft.templates.length) change((current) => ({ ...current, items: reordered }));
	};
	const reorderCategories = (categories: readonly string[]) =>
		change((current) => ({ ...current, categories: [...categories] }));

	return {
		draft,
		loadError,
		isReady,
		isDirty: snapshot.isDirty,
		/** What the page header says about saving. */
		statusText: LIBRARY_STATUS_TEXT[snapshot.status],
		problems: snapshot.problems,
		refusal: snapshot.refusal,
		unsavedIds: snapshot.unsavedIds,
		filter,
		setFilter,
		selected,
		selectedId,
		select: setSelectedId,
		focusNameFor,
		updateTemplate,
		addTemplate,
		duplicateSelected,
		deleteSelected,
		addStep,
		addStepThen,
		addStepAlongside,
		addStepTrack,
		removeStep,
		updateStep,
		moveStep,
		moveStepBefore,
		createCategory,
		renameCategory,
		removeCategory,
		assignNewCategory,
		moveTemplate,
		reorderTemplates,
		reorderCategories,
		/** The store itself, for leaving: it answers for now, not for the last render. */
		store,
	};
}

export type WorkflowEditor = ReturnType<typeof useWorkflowEditor>;
