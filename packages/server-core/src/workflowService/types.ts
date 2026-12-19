import type { ProtocolId } from '@terminay/protocol';

/**
 * Workflows (ADR-0097): templates are user-authored, ordered checklists; a
 * workflow is a copy of one bound to a single terminal session, whose steps an
 * agent reports on. Terminay never runs a step.
 */

export const WORKFLOW_TEMPLATE_SCHEMA_VERSION = 2;
export const WORKFLOW_RECORD_SCHEMA_VERSION = 2;

/** The bounds shared by templates and workflows. */
export const WORKFLOW_LIMITS = Object.freeze({
	maxSteps: 50,
	/** Characters (code points). */
	maxNameChars: 120,
	maxTitleChars: 120,
	/** A workflow's own title; not counted in `maxSerializedBytes`. */
	maxWorkflowTitleChars: 120,
	maxDescriptionChars: 1024,
	/** UTF-8 bytes. */
	maxPromptBytes: 8 * 1024,
	/**
	 * Bytes of the JSON encoding of name, opening prompt and steps (title,
	 * prompt, icon) as a `create_workflow` request carries them. Leaves 8 KiB
	 * of the 64 KiB ordinary MCP frame for the envelope.
	 */
	maxSerializedBytes: 56 * 1024,
	maxNoteChars: 200,
	/** Dependencies across every step of one template or workflow (ADR-0128). */
	maxDependencies: 200,
	/** Characters of a step id given in a request, used to name it in `after`. */
	maxRequestIdChars: 64,
	/** UTF-8 bytes of the text typed on launch or resume. */
	maxLaunchTextBytes: 16 * 1024,
	maxTemplates: 512,
	maxCategories: 64,
	maxCategoryChars: 64,
	maxPullRequestUrlChars: 2048,
	/** Unfinished workflows one owner may have open. */
	maxOpenPerOwner: 50,
	/** Ended terminal workflows kept, and finished ones kept for each bot. */
	maxKept: 200,
});

/** Icon names a step may carry. The client draws them; nothing else does. */
export const WORKFLOW_ICON_NAMES = Object.freeze([
	'lightbulb',
	'eye',
	'wrench',
	'code',
	'flask',
	'archive',
	'pull-request',
	'terminal',
	'checklist',
	'bug',
	'camera',
	'flag',
] as const);

export type WorkflowIconName = (typeof WORKFLOW_ICON_NAMES)[number];

export const WORKFLOW_STEP_STATUSES = Object.freeze([
	'not_started',
	'running',
	'done',
	'failed',
	'needs_input',
	'skipped',
] as const);

export type WorkflowStepStatus = (typeof WORKFLOW_STEP_STATUSES)[number];

export interface WorkflowTemplateStep {
	readonly id: string;
	readonly title: string;
	readonly prompt: string;
	/** Empty for none. */
	readonly icon: WorkflowIconName | '';
	/** Ids of earlier steps this step waits on, in step order (ADR-0128). */
	readonly after: readonly string[];
}

export interface WorkflowTemplate {
	readonly id: string;
	readonly name: string;
	readonly description: string;
	/** Name of a listed category, or empty for none. */
	readonly category: string;
	readonly openingPrompt: string;
	readonly steps: readonly WorkflowTemplateStep[];
}

export interface WorkflowTemplateState {
	readonly schemaVersion: number;
	readonly revision: number;
	readonly cursor: string;
	readonly categories: readonly string[];
	readonly templates: readonly WorkflowTemplate[];
}

export interface WorkflowStep {
	readonly id: string;
	readonly title: string;
	readonly prompt: string;
	readonly icon: WorkflowIconName | '';
	/** Ids of earlier steps this step waits on, in step order (ADR-0128). */
	readonly after: readonly string[];
	readonly status: WorkflowStepStatus;
	/** Empty for none. */
	readonly note: string;
	/** Epoch milliseconds, or null. */
	readonly startedAt: number | null;
	readonly endedAt: number | null;
}

export interface Workflow {
	readonly id: string;
	readonly name: string;
	/** What this workflow is for, as its agent says. Empty for none. */
	readonly title: string;
	readonly openingPrompt: string;
	/** The template it was launched from, if any. */
	readonly templateId: string | null;
	readonly createdAt: number;
	/** The pull request its agent named; empty for none. */
	readonly pullRequestUrl: string;
	readonly steps: readonly WorkflowStep[];
}

/** Whose a workflow is (ADR-0221): fixed when it is created. */
export type WorkflowOwner =
	| { readonly kind: 'terminal'; readonly sessionId: string }
	| { readonly kind: 'bot'; readonly botId: string };

/** What a workflow's file holds. */
export interface WorkflowRecord {
	readonly schemaVersion: number;
	readonly owner: WorkflowOwner;
	/** The project a terminal's workflow was last in; empty for a bot's. */
	readonly projectId: string;
	/** When its terminal session ended, or null while open. */
	readonly endedAt: number | null;
	readonly workflow: Workflow;
}

/** What a session's file held when a terminal had one workflow. */
export type SessionWorkflowRecord =
	| {
			readonly schemaVersion: number;
			readonly sessionId: string;
			readonly workflow: Workflow;
	  }
	| {
			readonly schemaVersion: number;
			readonly sessionId: string;
			readonly workflow: null;
	  };

interface WorkflowViewOwner {
	/** The owning terminal session; empty for a bot's workflow. */
	readonly sessionId: string;
	readonly owner: WorkflowOwner;
	readonly projectId: string;
	readonly endedAt: number | null;
	/** The workflow's id, or an unreadable record's. */
	readonly id: string;
}

/** What clients and MCP see for one workflow. */
export type SessionWorkflowView =
	| (WorkflowViewOwner & {
			readonly state: 'attached';
			readonly workflow: Workflow;
			readonly resumeStepId: string | null;
			/** Steps not started or failed whose dependencies are all settled. */
			readonly readyStepIds: readonly string[];
			readonly unfinished: boolean;
	  })
	| (WorkflowViewOwner & { readonly state: 'unrestorable' });

export interface WorkflowTemplateBackend {
	load(): Promise<unknown | undefined>;
	commit(state: WorkflowTemplateState): Promise<void>;
}

export type WorkflowTemplateCommand =
	| { readonly type: 'upsert'; readonly template: unknown }
	| { readonly type: 'remove'; readonly templateId: string }
	| {
			readonly type: 'reorder';
			readonly templateIds: readonly unknown[];
			/** Absent keeps the stored categories. */
			readonly categories?: readonly unknown[];
	  }
	| {
			readonly type: 'replace';
			readonly templates: readonly unknown[];
			/** Absent keeps the stored categories. */
			readonly categories?: readonly unknown[];
	  };

export interface WorkflowTemplateCommandEnvelope {
	readonly commandId?: ProtocolId;
	readonly expectedRevision?: number;
	readonly command: WorkflowTemplateCommand;
}

export type WorkflowTemplateApplyResult =
	| {
			readonly ok: true;
			readonly revision: number;
			readonly cursor: string;
			readonly state: WorkflowTemplateState;
	  }
	| {
			readonly ok: false;
			readonly conflict: {
				readonly code: 'conflict';
				readonly currentRevision: number;
				readonly currentCursor: string;
				readonly message: string;
			};
	  };

/** A step as supplied to create a workflow or template. */
export interface WorkflowStepInput {
	readonly id?: unknown;
	readonly title?: unknown;
	readonly prompt?: unknown;
	readonly icon?: unknown;
	/** Ids given to earlier steps of the same request; absent means the step above. */
	readonly after?: unknown;
}

export interface WorkflowInput {
	readonly name?: unknown;
	readonly openingPrompt?: unknown;
	readonly steps?: unknown;
}
