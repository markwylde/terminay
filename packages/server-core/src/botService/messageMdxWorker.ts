/** The thread that compiles message MDX for `MessageMdxCompiler`, one source at a time. */

import { parentPort } from 'node:worker_threads';
import { compileMessageMdx, MdxRefusal } from './messageMdxCompile.js';

/** What the thread answers for each source it is given. */
export type MdxAnswer = { readonly code: string } | { readonly refused: string };

parentPort?.on('message', (source: string) => {
	compileMessageMdx(source).then(
		(code) => parentPort?.postMessage({ code } satisfies MdxAnswer),
		(error: unknown) =>
			parentPort?.postMessage({
				refused:
					error instanceof MdxRefusal ? error.message : 'mdx does not compile',
			} satisfies MdxAnswer),
	);
});
