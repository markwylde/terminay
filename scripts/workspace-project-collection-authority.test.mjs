import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const [source, store, app, splitLayoutCss] = await Promise.all([
  readFile('src/workspace/useProjectCollection.ts', 'utf8'),
  readFile('src/shared/WorkspaceSnapshotStore.ts', 'utf8'),
  readFile('src/App.tsx', 'utf8'),
  readFile('src/shared/WorkspaceSplitLayout.css', 'utf8'),
])

test('project collection accepts a canonical root and never discovers host filesystem authority', () => {
  assert.match(source, /defaultProjectRoot\?: string/u)
  assert.match(source, /defaultProjectRoot/u)
  assert.doesNotMatch(source, /terminayFileExplorerHost|getHomePath/u)
})

test('connected project tabs reconcile canonical server identity and root', () => {
  assert.match(source, /workspaceSnapshotStore\.subscribe/u)
  // Reserved server spaces never become tabs: projects pass through presentedProjects.
  assert.match(source, /const viewId = workspaceViewId \?\? snapshot\.viewOrder\[0\];\s*const orderedServerProjects = presentedProjects\(/u)
  assert.match(source, /id: serverProject\.id/u)
  assert.match(source, /title: serverProject\.name/u)
  assert.match(source, /rootFolder: serverProject\.root/u)
  assert.match(source, /const color = serverProject\.color \?\? base\.color/u)
  assert.match(source, /emoji: serverProject\.icon \?\? base\.emoji/u)
  assert.match(app, /workspaceSnapshotStore: terminalClientContext\?\.workspaceSnapshotStore/u)
})

test('connected add-project mutates the canonical workspace authority', () => {
	assert.match(source, /workspaceSnapshotStore\s*\n\s*\.createProject\(/u)
	assert.match(store, /this\.workspace\.createProject\(request, options\)/u)
	assert.match(store, /this\.workspace\.closeProject\(projectId, options\)/u)
	assert.match(source, /workspaceSnapshotStore\s*\n\s*\.createProject\([\s\S]*return;[\s\S]*setProjects\(\(current\)/u)
	assert.match(source, /workspaceSnapshotStore\s*\n\s*\.closeProject\(projectId\)/u)
	// A new project takes no root from the client; its server decides (2129e1364).
	assert.match(source, /\.createProject\(\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*newProjectCreateRequest\(\{\s*projectId,\s*viewId,/u)
	assert.doesNotMatch(source, /newProjectCreateRequest\(\{[^}]*\broot\b/u)
})

test('connected project tab activation stays local to the presentation', () => {
  assert.match(source, /const activateProject = useCallback\(\s*\(projectId: string\) => \{/u)
  assert.doesNotMatch(source, /workspaceSnapshotStore\.activateProject\(\{ projectId \}\)/u)
  assert.doesNotMatch(source, /activateProject\(\{\s*projectId: nextId\s*\}\)/u)
  assert.doesNotMatch(source, /\(view\?\.activeProjectId \?\?/u)
  assert.match(source, /terminay\.workspace-selection\.v1:/u)
  assert.match(source, /sessionStorage\.setItem/u)
  assert.match(source, /sessionStorage\.getItem/u)
  assert.match(app, /onActivate=\{activateComposedTab\}/u)
  assert.match(app, /activateProject\(projectId\)/u)
  assert.doesNotMatch(app, /onActivate=\{setActiveProjectId\}/u)
})

test('connected project collection never creates a fake local project while hydrating', () => {
  assert.match(source, /hasServerWorkspace && initialServerSnapshot === null\) return \[\]/u)
  assert.match(source, /if \(hasServerWorkspace\) return \[\]/u)
  assert.match(source, /canAddProject:/u)
  assert.match(app, /canCreateProject=\{\s*canAddProject &&/u)
  assert.match(app, /Loading workspace\.\.\./u)
})

test('workspace snapshot cleanup suppresses expected disconnect unsubscribe failures', () => {
  assert.match(store, /this\.unsubscribeEvents\?\.\(\)\.catch/u)
  assert.match(store, /this\.unsubscribeEvents\?\.\(\)\.catch\(\(error\) => \{\s*if \(!isClientConnectionLoss\(error\)\)/u)
})

test('hidden workspace navigation gives content the visible grid column', () => {
  assert.match(
    splitLayoutCss,
    /\.workspace-split-layout\[data-navigation-visible="false"\]\s*[\r\n\t ]*\.workspace-split-layout__content\s*\{[\s\S]*grid-column:\s*1;/u,
  )
})

test('web shell does not reserve native macOS window-control padding', () => {
  // Native window controls are what the host presentation reports, never assumed.
  assert.match(app, /hasNativeWindowControls\s*=\s*hostPresentation\?\.nativeWindowControls \?\? false/u)
  assert.match(app, /isMac && hasNativeWindowControls && !isWindowFullScreen \? ' app-shell--macos'/u)
})

test('canonical project root reaches browser explorer and Git consumers', () => {
  assert.match(app, /const explorerProjectRoot =\s*linkedFolderRoot \?\?\s*featureProjectRoot\(featureAvailability, project\.rootFolder\)/u)
  assert.match(app, /rootPath=\{explorerProjectRoot\}/u)
  assert.match(app, /projectRoot=\{project\.rootFolder\}/u)
  assert.match(app, /gitClient: rootScopedAuthority\?\.gitClient/u)
  assert.match(app, /<ChangesPane/u)
})
