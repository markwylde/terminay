import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { app } from 'electron';

// Electron normally reads this metadata when the repository is its entry point.
const repository = fileURLToPath(new URL('../../', import.meta.url));
const { productName, version, desktopName } = JSON.parse(
	readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);
app.setAppPath(repository);
app.setName(productName);
app.setVersion(version);
app.setDesktopName(desktopName);

// Run the same compiled main process as an unshared app.
const { embeddedDesktopServices } = await import('../../dist-electron/main.js');

async function prepareReset() {
	const {
		terminal: authority,
		settings,
		deviceSettings,
		macros,
		workflowTemplates,
		automations,
		automationRuns,
	} = embeddedDesktopServices();
	const { bots, notifications, terminal, workspace, workspaceOperations } = authority.composition;
	const commands = workspaceOperations?.operations.commands;
	const first = workspace?.state.projects.default;
	if (first === undefined || commands === undefined)
		throw new Error('The initial workspace is unavailable.');
	const commandHandler = (operation) =>
		commands instanceof Map ? commands.get(operation) : commands[operation];
	let sequence = 0;
	const send = (operation, payload) => {
		const handle = commandHandler(operation);
		if (!handle) throw new Error(`Workspace operation ${operation} is unavailable.`);
		return handle({
			envelope: { commandId: `test:workspace-reset:${++sequence}`, payload },
			context: {},
		});
	};
	const workspaceCommand = (command) => send('workspace.command', { command });

	const baseline = {
		server: structuredClone(settings.settings),
		device: structuredClone(deviceSettings.read()),
		macros: structuredClone(await macros.load()),
		templates: structuredClone(await workflowTemplates.load()),
		automations: new Map(
			(await automations.load()).automations.map((definition) => [
				definition.id,
				structuredClone(definition),
			]),
		),
	};
	let macrosRevision = baseline.macros.revision;
	let templatesRevision = baseline.templates.revision;

	return async () => {
		for (const bot of bots?.bots.list() ?? []) {
			const { warning } = await bots.remove(bot.id, true, true);
			if (warning) return 'a bot left its container behind';
		}
		for (const project of Object.values(workspace.state.projects)) {
			if (project.kind === 'automations') return 'an automation space was opened';
			await workspaceCommand({ type: 'project.close', projectId: project.id });
		}
		for (const viewId of workspace.state.viewOrder.slice(1))
			await workspaceCommand({ type: 'view.close', viewId });
		for (const { path } of workspace.state.recentProjectFolders)
			await send('recent.forget', { path });

		// A recreated terminal must start with the original settings.
		if (!isDeepStrictEqual(settings.settings, baseline.server)) {
			await settings.reset();
			await settings.update(structuredClone(baseline.server));
			if (!isDeepStrictEqual(settings.settings, baseline.server))
				return 'its server settings could not be put back';
		}
		const device = deviceSettings.read();
		if (device.updateChannel !== baseline.device.updateChannel)
			return 'its update channel was changed';
		if (!isDeepStrictEqual(device, baseline.device)) {
			deviceSettings.update(structuredClone(baseline.device));
			if (!isDeepStrictEqual(deviceSettings.read(), baseline.device))
				return 'its device settings could not be put back';
		}
		if (macros.snapshot().revision !== macrosRevision) {
			await macros.replace(baseline.macros.macros, undefined, undefined, baseline.macros.categories);
			macrosRevision = macros.snapshot().revision;
		}
		if ((await workflowTemplates.load()).revision !== templatesRevision) {
			await workflowTemplates.apply({
				command: {
					type: 'replace',
					templates: baseline.templates.templates,
					categories: baseline.templates.categories,
				},
			});
			templatesRevision = (await workflowTemplates.load()).revision;
		}
		for (const { id } of automations.state.automations) {
			if (baseline.automations.has(id)) continue;
			await automations.remove(id);
			await automationRuns.forget(id);
		}
		const definitions = automations.state.automations;
		if (
			definitions.length !== baseline.automations.size ||
			definitions.some((definition) =>
				!isDeepStrictEqual(definition, baseline.automations.get(definition.id))
			)
		)
			return 'an initial automation definition changed';

		const viewId = workspace.state.viewOrder[0];
		if (viewId === undefined) return 'the workspace has no view';
		await workspaceCommand({
			type: 'project.create',
			projectId: first.id,
			viewId,
			root: first.root,
			rootOrigin: 'server-default',
			name: first.name,
		});
		await authority.create({
			projectId: first.id,
			cwd: first.root,
			projectRootOrigin: 'server-default',
			cols: 100,
			rows: 30,
		});
		const running = terminal.listSessions().filter(({ status }) => status === 'running').length;
		if (running !== 1) return `${running} terminals are running`;
		if (Object.keys(notifications?.snapshot().notifications ?? {}).length > 0)
			return 'notifications outlived their terminals';
	};
}

let reset;
Object.defineProperty(globalThis, '__terminayE2ESharedApp', {
	value: Object.freeze({
		async recordBaseline() {
			reset = await prepareReset();
		},
		async resetWorkspace() {
			if (reset === undefined) return 'the initial workspace was not recorded';
			return reset();
		},
	}),
});
