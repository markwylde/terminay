import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures';
import {
	BROWSER_WORKSPACE,
	test as browserTest,
} from './support/browser-workspace';
import type { WorkspaceOptions } from './support/workspace';
import { reviewImage } from './support/review-images';
import {
	fileExplorerItem,
	openFileExplorer,
	setProjectRoot,
	leaveDocumentView,
} from './support/ui';

const require = createRequire(import.meta.url);

// The compiler bootstraps the preview with the project's own `react` and
// `react-dom/client`. These stubs are just enough React to mount compiled MDX
// into the preview frame's DOM, so the test proves the document rendered
// rather than only that an (empty) frame exists.
const reactStub =
	'export default { createElement(type, props, ...children) { const next = { ...(props || {}) }; if (children.length) next.children = children.length === 1 ? children[0] : children; return { type, props: next }; } }';
const jsxRuntimeStub =
	'export const Fragment = Symbol.for("fragment"); export const jsx = (type, props) => ({ type, props: props || {} }); export const jsxs = jsx;';
const reactDomClientStub = `const Fragment = Symbol.for("fragment");
function mount(node, parent) {
	if (node === null || node === undefined || typeof node === "boolean") return;
	if (Array.isArray(node)) { for (const child of node) mount(child, parent); return; }
	if (typeof node !== "object") { parent.appendChild(document.createTextNode(String(node))); return; }
	const props = node.props || {};
	if (typeof node.type === "function") { mount(node.type(props), parent); return; }
	if (node.type === Fragment) { mount(props.children, parent); return; }
	const element = document.createElement(node.type);
	for (const name of ["alt", "data-font", "preload", "src"]) {
		if (typeof props[name] === "string") element.setAttribute(name, props[name]);
	}
	mount(props.children, element);
	parent.appendChild(element);
}
export function createRoot(root) { return { render(node) { root.replaceChildren(); mount(node, root); } }; }`;

// An eighth of a second of silent, 8-bit mono PCM. Only metadata is loaded.
function silentWav(): Buffer {
	const samples = 1000;
	const wav = Buffer.alloc(44 + samples, 128);
	wav.write('RIFF', 0);
	wav.writeUInt32LE(36 + samples, 4);
	wav.write('WAVEfmt ', 8);
	wav.writeUInt32LE(16, 16);
	wav.writeUInt16LE(1, 20);
	wav.writeUInt16LE(1, 22);
	wav.writeUInt32LE(8000, 24);
	wav.writeUInt32LE(8000, 28);
	wav.writeUInt16LE(1, 32);
	wav.writeUInt16LE(8, 34);
	wav.write('data', 36);
	wav.writeUInt32LE(samples, 40);
	return wav;
}

async function expectPreviewResources(frame: Locator): Promise<void> {
	await expect(frame).toBeVisible({ timeout: 30_000 });
	await expect(frame).toHaveAttribute('sandbox', 'allow-scripts');
	const preview = frame.contentFrame();
	const heading = preview.locator('#root h1');
	await expect(heading).toHaveText('MDX guide', { timeout: 30_000 });
	await expect(heading).toHaveCSS('color', 'rgb(14, 116, 144)');
	await expect(preview.locator('#root p strong')).toHaveText('isolated');
	const image = preview.getByRole('img', { name: 'Mountain badge' });
	const audio = preview.locator('audio');
	const fontResource = preview.locator('[data-font]');
	await expect.soft(image).toHaveJSProperty('naturalWidth', 144);
	await expect.soft(audio).toHaveJSProperty('duration', 0.125);
	await expect.soft(image).toHaveAttribute('src', /^blob:null\//u);
	await expect.soft(audio).toHaveAttribute('src', /^blob:null\//u);
	await expect.soft(fontResource).toHaveAttribute('data-font', /^data:font\//u);
	const fontResult = await fontResource.evaluate(async (element) => {
		const font = new FontFace(
			'Fixture',
			`url("${element.getAttribute('data-font')}")`,
		);
		try {
			await font.load();
			return { status: font.status };
		} catch (error) {
			return { status: font.status, error: String(error) };
		}
	});
	expect.soft(fontResult, 'imported font status').toEqual({ status: 'loaded' });
}

async function resourceWorkspace(): Promise<WorkspaceOptions> {
	return {
		name: 'mdx-browser-runtime',
		seed: {
			files: {
				'guide.mdx': [
					"import picture from './picture.svg'",
					"import audio from './silence.wav'",
					"import font from './sample.woff2'",
					"import './preview.css'",
					'',
					'# MDX guide',
					'',
					'Rendered by the **isolated** runtime.',
					'',
					'<img src={picture} alt="Mountain badge" />',
					'',
					'<audio src={audio} preload="metadata" />',
					'',
					'<span data-font={font} />',
				].join('\n'),
				'picture.svg':
					'<svg xmlns="http://www.w3.org/2000/svg" width="144" height="80"><rect width="144" height="80" rx="12" fill="#164e63"/><circle cx="105" cy="24" r="9" fill="#fcd34d"/><path d="M10 68 54 20 98 68Z" fill="#67e8f9"/><path d="M61 68 97 36 133 68Z" fill="#22d3ee"/></svg>',
				'silence.wav': silentWav(),
				'sample.woff2': await readFile(
					require.resolve(
						'@fontsource/open-sans/files/open-sans-latin-400-normal.woff2',
					),
				),
				'preview.css': '#root h1 { color: rgb(14, 116, 144); }',
				'node_modules/react/package.json': '{"main":"index.js"}',
				'node_modules/react/index.js': reactStub,
				'node_modules/react/jsx-runtime.js': jsxRuntimeStub,
				'node_modules/react-dom/client.js': reactDomClientStub,
			},
		},
	};
}

// @covers documentation-sidebar-and-editor: Live preview presentation
// @covers documentation-sidebar-and-editor: Preview isolation
// @covers mdx-browser-runtime: Uniform isolated execution policy
// @covers mdx-browser-runtime: Authorized project resource identities
test('File explorer opens MDX and the isolated preview renders its content', async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace(await resourceWorkspace());
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await fileExplorerItem(mainWindow, 'guide.mdx').dblclick();
	await expect
		.poll(() => mainWindow.evaluate(() => location.protocol))
		.toBe('file:');
	const frame = mainWindow.locator('iframe[title="MDX preview"]');
	await expectPreviewResources(
		mainWindow.locator('.documentation-editor').locator(frame),
	);
	await leaveDocumentView(mainWindow);
	const panel = mainWindow.locator('.file-panel');
	await expectPreviewResources(panel.locator(frame));
	await reviewImage(panel, testInfo, 'mdx-preview-rendered');
});

// @covers mdx-browser-runtime: Host-neutral preview implementations
browserTest(
	'Web preview renders the same imported resources in its opaque frame',
	{ tag: BROWSER_WORKSPACE },
	async ({ createWorkspace, mainWindow }) => {
		const workspace = await createWorkspace(await resourceWorkspace());
		await setProjectRoot(mainWindow, workspace.rootDir);
		await openFileExplorer(mainWindow);
		await fileExplorerItem(mainWindow, 'guide.mdx').dblclick();
		await expect
			.poll(() => mainWindow.evaluate(() => location.protocol))
			.toMatch(/^https?:$/u);
		await expectPreviewResources(
			mainWindow.locator('.documentation-editor iframe[title="MDX preview"]'),
		);
		await leaveDocumentView(mainWindow);
		await expectPreviewResources(
			mainWindow.locator('.file-panel iframe[title="MDX preview"]'),
		);
	},
);
