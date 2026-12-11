import { defineExtension } from '@terminay/extension-api';
import type {
	LanguageServerLaunch,
	LanguageServerLaunchRequest,
	LanguageServerProviderRuntime,
} from '@terminay/extension-api';
import {
	assertProjectOutsideExtension,
	isProjectTypeScriptAllowed,
	languageServerCliPath,
	resolveTypeScript,
} from './resolve.js';

export const EXTENSION_ID = 'com.terminay.language.typescript';
export const LANGUAGE_SERVER_ID = 'typescript';

export {
	assertProjectOutsideExtension,
	bundledTypeScript,
	isProjectTypeScriptAllowed,
	languageServerCliPath,
	PROJECT_TYPESCRIPT_OPT_IN_FILE,
	resolveTypeScript,
} from './resolve.js';
export type {
	ResolvedTypeScript,
	ResolveTypeScriptOptions,
} from './resolve.js';

export interface TypeScriptLanguageServerOptions {
	/**
	 * The extension's own configuration directory, holding the per-project
	 * opt-in file. Without one, every project gets the bundled TypeScript.
	 */
	configurationDirectory?: string;
}

/**
 * Starts `typescript-language-server --stdio`. It is launched through this
 * extension's own Node executable rather than through the CLI's executable
 * bit, so the server runs on the runtime the host already vouches for and the
 * launch does not depend on how the package was extracted. A project is served
 * by the bundled TypeScript unless the opt-in file in `configurationDirectory`
 * lists it; the file is read at each launch.
 */
export function createTypeScriptLanguageServer(
	options: TypeScriptLanguageServerOptions = {},
): LanguageServerProviderRuntime {
	return {
		async launch(
			request: LanguageServerLaunchRequest,
			signal: AbortSignal,
		): Promise<LanguageServerLaunch> {
			if (signal.aborted) throw new Error('language server launch was aborted');
			assertProjectOutsideExtension(request.projectRoot);
			const typescript = resolveTypeScript(request.projectRoot, {
				allowProjectTypeScript: isProjectTypeScriptAllowed(
					options.configurationDirectory,
					request.projectRoot,
				),
			});
			return {
				command: process.execPath,
				args: [languageServerCliPath(), '--stdio'],
				initializationOptions: {
					tsserver: { path: typescript.tsserverPath },
					// Type acquisition would run `npm install` for the project.
					disableAutomaticTypingAcquisition: true,
				},
				description: typescript.description,
			};
		},
	};
}

/** The runtime with no opt-ins: every project gets the bundled TypeScript. */
export const typescriptLanguageServer: LanguageServerProviderRuntime =
	createTypeScriptLanguageServer();

export default defineExtension({
	activate(context) {
		context.registerLanguageServerProvider({
			id: LANGUAGE_SERVER_ID,
			runtime: createTypeScriptLanguageServer({
				configurationDirectory: context.paths.configuration,
			}),
		});
	},
});
