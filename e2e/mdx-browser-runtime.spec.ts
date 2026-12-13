import { expect, test } from './fixtures';
import {
	fileExplorerItem,
	openFileExplorer,
	setProjectRoot,
	leaveDocumentView,
} from './support/ui';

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
	mount(props.children, element);
	parent.appendChild(element);
}
export function createRoot(root) { return { render(node) { root.replaceChildren(); mount(node, root); } }; }`;

// @covers documentation-sidebar-and-editor: Live preview presentation
// @covers documentation-sidebar-and-editor: Preview isolation
// @covers mdx-browser-runtime: Uniform isolated execution policy
test('File explorer opens MDX and the isolated preview renders its content', async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({
		name: 'mdx-browser-runtime',
		seed: {
			files: {
				'guide.mdx': '# MDX guide\n\nRendered by the **isolated** runtime.\n',
				'node_modules/react/package.json': '{"main":"index.js"}',
				'node_modules/react/index.js': reactStub,
				'node_modules/react/jsx-runtime.js': jsxRuntimeStub,
				'node_modules/react-dom/client.js': reactDomClientStub,
			},
		},
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openFileExplorer(mainWindow);
	await fileExplorerItem(mainWindow, 'guide.mdx').dblclick();
	await leaveDocumentView(mainWindow);
	await expect(mainWindow.locator('.file-panel')).toBeVisible();
	const previewTab = mainWindow
		.locator('.file-panel')
		.getByRole('tab', { name: 'Preview', exact: true });
	await expect(previewTab).toBeVisible();
	await previewTab.click();
	await expect(mainWindow.locator('iframe[title="MDX preview"]')).toBeVisible({
		timeout: 30_000,
	});
	const preview = mainWindow.frameLocator('iframe[title="MDX preview"]');
	await expect(preview.locator('#root h1')).toHaveText('MDX guide', {
		timeout: 30_000,
	});
	await expect(preview.locator('#root p strong')).toHaveText('isolated');
	const path = testInfo.outputPath('screenshots', 'mdx-preview-rendered.png');
	await mainWindow.locator('.file-panel').screenshot({ path });
	await testInfo.attach('mdx-preview-rendered', { path, contentType: 'image/png' });
});
