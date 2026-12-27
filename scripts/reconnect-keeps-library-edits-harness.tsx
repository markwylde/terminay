/**
 * The real macro editor over a fake server whose connection a test can close
 * and replace (scripts/reconnect-keeps-library-edits.test.mjs).
 */
import type { WorkflowClient, WorkflowTemplateState } from '@terminay/client-core';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useMacroEditor } from '../src/components/macros/useMacroEditor';
import { useWorkflowEditor } from '../src/components/workflows/useWorkflowEditor';
import type { MacroLibrary, MacroSettingsClient } from '../src/hooks/useMacroSettings';

let server: MacroLibrary = {
	revision: 1,
	supportsCategories: true,
	categories: [],
	macros: [
		{
			id: 'macro-1',
			title: 'Deploy',
			description: '',
			category: '',
			submitMode: 'type-only',
			template: '',
			steps: [{ id: 'step-1', type: 'type', content: 'old script' }],
			fields: [],
		},
	],
};
const sends: { client: number; script: string; refused: boolean }[] = [];
const script = (library: Pick<MacroLibrary, 'macros'>) => {
	const step = library.macros[0]?.steps[0];
	return step?.type === 'type' ? step.content : '';
};

let templates = {
	revision: 1,
	categories: [],
	templates: [
		{
			id: 'template-1',
			name: 'Release',
			category: '',
			description: '',
			openingPrompt: '',
			steps: [{ id: 'step-1', title: 'Tag it', prompt: '', icon: 'code', after: [] }],
		},
	],
} as unknown as WorkflowTemplateState;

function connectWorkflows() {
	let closed = false;
	const open = () => {
		if (closed) throw new Error('transport closed');
	};
	const client = {
		templates: async () => {
			open();
			return templates;
		},
		replaceTemplates: async (next: WorkflowTemplateState['templates'], categories: readonly string[]) => {
			open();
			// As the server answers: every step with its dependencies.
			templates = {
				...templates,
				templates: next.map((template) => ({
					...template,
					steps: template.steps.map((step) => ({ after: [], ...step })),
				})),
				categories: [...categories],
				revision: templates.revision + 1,
			} as WorkflowTemplateState;
			return templates;
		},
		onTemplatesChanged: () => () => {},
	} as unknown as WorkflowClient;
	const close = () => {
		closed = true;
	};
	return { client, close };
}

let workflows = connectWorkflows();
function Workflows() {
	const [client, setClient] = useState<WorkflowClient | undefined>(workflows.client);
	// Out of reach there is no client at all, then a new one.
	const editor = useWorkflowEditor(client, client !== undefined, true, 'server-a');
	Object.assign(window, {
		__workflows: {
			rename: (name: string) =>
				editor.selected && editor.updateTemplate(editor.selected.id, (template) => ({ ...template, name }), 'leave'),
			leave: () => editor.store?.commit(),
			close: () => workflows.close(),
			drop: () => setClient(undefined),
			reconnect: () => {
				workflows = connectWorkflows();
				setClient(workflows.client);
			},
			shown: () => ({
				name: editor.selected?.name,
				status: editor.statusText,
				stored: templates.templates[0]?.name,
			}),
		},
	});
	return null;
}

const other: MacroLibrary = structuredClone(server);
let otherSends = 0;
/** A second server, with macros of the same ids. */
const otherClient: MacroSettingsClient = {
	getMacroLibrary: async () => other,
	saveMacroLibrary: async () => {
		otherSends += 1;
		return other;
	},
	resetMacros: async () => other,
	onMacrosChanged: () => () => {},
};

let connections = 0;
function connect() {
	const id = ++connections;
	let closed = false;
	const open = () => {
		if (closed) throw new Error('transport closed');
	};
	const client: MacroSettingsClient = {
		getMacroLibrary: async () => {
			open();
			return server;
		},
		saveMacroLibrary: async (library, expectedRevision) => {
			sends.push({ client: id, script: script(library), refused: closed });
			open();
			if (expectedRevision !== server.revision) throw new Error('stale');
			server = { ...server, ...library, revision: server.revision + 1 };
			return server;
		},
		resetMacros: async () => {
			open();
			return server;
		},
		onMacrosChanged: () => () => {},
	};
	const close = () => {
		closed = true;
	};
	return { client, close };
}

function Editor({ client, serverId }: { client: MacroSettingsClient; serverId: string }) {
	const editor = useMacroEditor(client, true, true, serverId);
	const step = editor.selectedMacro?.steps[0];
	return (
		<div>
			<output data-status>{editor.statusText}</output>
			<div data-autosave-group>
				<textarea
					aria-label="Script"
					value={step?.type === 'type' ? step.content : ''}
					onChange={(event) =>
						editor.selectedMacro &&
						step &&
						editor.updateSteps(editor.selectedMacro.id, [
							{ id: step.id, type: 'type', content: event.target.value },
						])
					}
				/>
			</div>
			<textarea
				aria-label="Prompt"
				value={editor.selectedMacro?.description ?? ''}
				onChange={(event) =>
					editor.selectedMacro &&
					editor.updateMacro(
						editor.selectedMacro.id,
						(macro) => ({ ...macro, description: event.target.value }),
						'leave',
					)
				}
			/>
			<button type="button">Elsewhere</button>
		</div>
	);
}

let connection = connect();
let reconnect = () => {};
let remount = () => {};
let showOther = (_shown: boolean) => {};
function App() {
	const [client, setClient] = useState(connection.client);
	const [generation, setGeneration] = useState(1);
	const [isOther, setOther] = useState(false);
	showOther = setOther;
	reconnect = () => {
		connection = connect();
		setClient(connection.client);
	};
	// A window on a remote Desktop server mounts its workspace again.
	remount = () => {
		connection = connect();
		setClient(connection.client);
		setGeneration((current) => current + 1);
	};
	return (
		<Editor
			key={generation}
			client={isOther ? otherClient : client}
			serverId={isOther ? 'server-b' : 'server-a'}
		/>
	);
}

Object.assign(window, {
	__harness: {
		close: () => connection.close(),
		reconnect: () => reconnect(),
		remount: () => remount(),
		showOther: () => showOther(true),
		showFirst: () => showOther(false),
		otherSends: () => otherSends,
		sends: () => sends,
		stored: () => script(server),
		storedPrompt: () => server.macros[0]?.description,
	},
});
createRoot(document.getElementById('root') as HTMLElement).render(
	location.hash === '#workflows' ? <Workflows /> : <App />,
);
