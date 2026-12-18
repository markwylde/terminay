import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const panel = await readFile(new URL('../src/components/TerminalPanel.tsx', import.meta.url), 'utf8')
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')

test('TerminalPanel resolves the shared connection client before compatibility APIs', () => {
  assert.match(panel, /export const TerminalPanelClientContext/)
  assert.match(panel, /const terminalClientContext = useContext\(TerminalPanelClientContext\)/)
  assert.match(panel, /new TerminayTerminalPanelClient\(terminalClientContext\.client\)/)
  assert.match(panel, /resolveTerminalPanelClient\(/)
  assert.match(panel, /params\.terminalPanelClient \?\?/)
  assert.match(panel, /context === null\s*\n\s*\? undefined/)
	assert.match(panel, /const panelClient = resolvedTerminalClient\.panelClient/)
	assert.match(panel, /const panelIdentity = resolvedTerminalClient\.identity/)
	assert.match(panel, /const panelClientId = resolvedTerminalClient\.clientId/)
	assert.match(panel, /type TerminalPanelConnectionContext = Pick</)
	assert.match(panel, /'client'\s*\n\s*\| 'serverId'\s*\n\s*\| 'projectId'\s*\n\s*\| 'clientId'/)
	assert.match(panel, /const terminalPanelConnectionContext\s*=\s*useMemo<TerminalPanelConnectionContext \| null>/)
	assert.match(panel, /fileDropRouteRef\.current = \{/)
	assert.match(panel, /retryServerAttachmentRef\.current\(\)/)
	assert.match(panel, /Retry connection/)
})

test('terminal retry reattaches this panel instead of replacing the workspace transport', () => {
  const retryStart = panel.indexOf('retryServerAttachmentRef.current = () => {')
  const retryEnd = panel.indexOf('rebindServerAttachmentRef.current = ({', retryStart)
  assert.notEqual(retryStart, -1)
  assert.notEqual(retryEnd, -1)
  const retry = panel.slice(retryStart, retryEnd)

  assert.match(retry, /serverAttachmentFailed = false/)
  assert.match(retry, /forceResume: true/)
  assert.doesNotMatch(retry, /retryConnection\(\)/)

  const attachStart = panel.indexOf('const attachServerTerminal = ({')
  const attachEnd = panel.indexOf('const beginTerminalResync', attachStart)
  assert.notEqual(attachStart, -1)
  assert.notEqual(attachEnd, -1)
  const attach = panel.slice(attachStart, attachEnd)
  assert.match(attach, /attachmentClient\.resume\(nextRequest\)/)
  assert.match(attach, /isTerminalSessionEndedError/)
  assert.match(attach, /queuedPresentationAction !== null/)
  assert.match(attach, /state\.revision < latestPresentation\.revision/)
})

test('congestion resync queues Take back control and does not detach first', () => {
  // Recovery spans prepareRecovery (tear the display down), requestRecoveryAttach
  // (re-attach, or decline to a newer attachment), and beginTerminalResync (hand
  // the skip to the controller that decides whether one is already pending).
  const resyncStart = panel.indexOf('prepareRecovery = () => {')
  const resyncEnd = panel.indexOf('retryServerAttachmentRef.current = () => {', resyncStart)
  assert.notEqual(resyncStart, -1)
  assert.notEqual(resyncEnd, -1)
  const resync = panel.slice(resyncStart, resyncEnd)

  assert.match(resync, /queuedPresentationAction =/)
  assert.match(resync, /'takeover'/)
  assert.doesNotMatch(resync, /\.detach\(/)
  // The gate is the controller, never a flag the panel owns. A boolean here is
  // what froze terminals: a retry timer could return with it still set, after
  // which every later skip was dropped for the life of the component.
  assert.match(resync, /recoveryController\.noteEvent\(event\)/)
  assert.doesNotMatch(resync, /resyncing/)
})

test('replacement context reports mounted attachment hydration only after rendering initial events', () => {
  const renderStart = panel.indexOf('const initialEventsRendered = terminalRenderQueue')
  const attachStart = panel.indexOf('serverInputQueue?.attach(attachment)', renderStart)
  const hydrationReport = panel.indexOf('terminalPanelConnectionContext?.reportConnectionHydrated?.()', renderStart)
  assert.notEqual(renderStart, -1)
  assert.ok(hydrationReport > renderStart)
  assert.ok(hydrationReport < attachStart)
})

test('mounted terminal keeps one client facade while replacement calls use the new delegate', async () => {
  const outputDirectory = await mkdtemp(join(process.cwd(), 'scripts', '.terminal-panel-replacement-'))
  try {
    await build({
      absWorkingDir: process.cwd(), bundle: true, entryPoints: ['src/components/TerminalPanel.tsx'],
      external: ['react', 'react-dom', '@terminay/client-core'], format: 'esm', loader: { '.css': 'empty' },
      outdir: outputDirectory, platform: 'node',
      plugins: [{ name: 'stubs', setup(api) {
        api.onResolve({ filter: /^@xterm\// }, (args) => ({ path: args.path, namespace: 'stub' }))
        api.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export class Terminal {}; export class FitAddon {}; export class SearchAddon {}; export class Unicode11Addon {}; export class WebglAddon {}; export class WebLinksAddon {};', loader: 'js' }))
      } }],
    })
    const module = await import(pathToFileURL(join(outputDirectory, 'TerminalPanel.js')).href)
    let delegate = { attach: async () => 'old' }
    const facade = module.createReplaceableTerminalPanelClient(() => delegate)
    assert.equal(await facade.attach({}), 'old')
    delegate = { attach: async () => 'replacement' }
    assert.equal(await facade.attach({}), 'replacement')
  } finally { await rm(outputDirectory, { force: true, recursive: true }) }
})

test('a replacement hydration generation rebinds even when logical client identity is stable', () => {
  assert.match(panel, /boundHydrationReporterRef/u)
  assert.match(panel, /terminalClientContext\?\.applicationClient,\s*terminalClientContext\?\.client,\s*terminalClientContext\?\.clientId,\s*terminalClientContext\?\.reportConnectionHydrated/u)
  assert.match(panel, /new TerminayTerminalClient\(terminalClientContext\.applicationClient\)/u)
  assert.match(panel, /rebindServerAttachmentRef\.current\(\{\s*client: replacementClient,\s*clientId: terminalClientContext\.clientId,\s*\}\)/u)
  assert.match(panel, /client: replacementClient/u)
  assert.match(panel, /clientId: replacementClientId/u)
  assert.match(panel, /attachmentClient\.resume\(nextRequest\)/u)
})

test('workspace metadata and drop-upload changes do not rebuild a mounted terminal attachment', () => {
  const containerAssign = panel.indexOf('const container = containerRef.current;\n\t\tconst root = xtermRootRef.current;')
  const lifecycleStart = panel.lastIndexOf('useEffect(() => {', containerAssign)
  const lifecycleEnd = panel.indexOf('if (terminalClientContext?.client === undefined)', containerAssign)
  assert.notEqual(lifecycleStart, -1)
  assert.notEqual(lifecycleEnd, -1)
  const lifecycle = panel.slice(lifecycleStart, lifecycleEnd)
  const depStart = lifecycle.lastIndexOf('}, [')
  const depEnd = lifecycle.indexOf(']);', depStart)
  assert.notEqual(depStart, -1)
  assert.notEqual(depEnd, -1)
  const dependencies = lifecycle.slice(depStart, depEnd + 3)

  // File-drop routing is read through a ref at drop time (ADR-0113), so a
  // change to it never rebuilds the attachment.
  assert.match(lifecycle, /const route = fileDropRouteRef\.current/)
  assert.match(lifecycle, /renderedPositionRef\.current = nextPosition/)
  assert.match(lifecycle, /fromPosition: refused \? 0 : \(renderedPositionRef\.current \?\? 0\)/)
  assert.match(lifecycle, /\.\.\.\(freshPresentation \? \{ freshPresentation: true \} : \{\}\)/)
  assert.match(lifecycle, /freshPresentation: true/)
  assert.doesNotMatch(dependencies, /\b(terminalClientContext|projectRoot|fileViewerClient|settings)\b/)
  assert.match(dependencies, /resolvedTerminalClient/)
  assert.match(dependencies, /props\.params\.sessionId/)
})

test('App provides one connection client context per project Dockview and keeps null as the fallback', () => {
  assert.match(app, /terminalClientContext\?: Omit<TerminalPanelClientContextValue, 'projectId'>/)
  assert.match(app, /const terminalPanelClientContext\s*=\s*useMemo<TerminalPanelClientContextValue \| null>/)
  assert.match(app, /<TerminalPanelClientContext\.Provider\s+value=\{terminalPanelClientContext\}\s*>/)
  assert.match(app, /terminalClientContext=\{terminalClientContext\}/)
  assert.match(app, /terminal: TerminalPanel/)
})

test('context resolution uses the supplied shared terminal client for a real attachment', async () => {
  const outputDirectory = await mkdtemp(join(process.cwd(), 'scripts', '.terminal-panel-context-'))
  try {
    const stubExports = {
      '@xterm/xterm': 'export class Terminal {}',
      '@xterm/addon-fit': 'export class FitAddon {}',
      '@xterm/addon-search': 'export class SearchAddon {}',
      '@xterm/addon-unicode11': 'export class Unicode11Addon {}',
      '@xterm/addon-webgl': 'export class WebglAddon {}',
      '@xterm/addon-web-links': 'export class WebLinksAddon {}',
    }

    await build({
      absWorkingDir: process.cwd(),
      bundle: true,
      entryPoints: ['src/components/TerminalPanel.tsx'],
      external: ['react', 'react-dom', '@terminay/client-core'],
      format: 'esm',
      loader: { '.css': 'empty' },
      outdir: outputDirectory,
      platform: 'node',
      plugins: [{
        name: 'terminal-panel-test-stubs',
        setup(api) {
          api.onResolve({ filter: /^@xterm\// }, (args) => ({ path: args.path, namespace: 'test-stub' }))
          api.onLoad({ filter: /.*/, namespace: 'test-stub' }, (args) => ({ contents: stubExports[args.path] ?? '', loader: 'js' }))
        },
      }],
    })

    const module = await import(pathToFileURL(join(outputDirectory, 'TerminalPanel.js')).href)
    let capturedRequest
    const attachmentListeners = new Set()
    const attachment = {
      attachmentId: 'attachment-context',
      identity: { serverId: 'server-context', projectId: 'project-context', sessionId: 'session-context' },
      initialEvents: [],
      position: 0,
      closed: false,
      onEvent: (listener) => {
        attachmentListeners.add(listener)
        return () => attachmentListeners.delete(listener)
      },
      ack: async () => {},
      write: async () => {},
      resize: async () => {},
      kill: async () => {},
      detach: async () => {},
    }
    const sharedClient = {
      attach: async (request) => {
        capturedRequest = request
        return attachment
      },
      resume: async () => attachment,
    }
    const resolved = module.resolveTerminalPanelClient({}, {
      client: sharedClient,
      serverId: 'server-context',
      projectId: 'project-context',
      clientId: 'client-context',
    })

    const attached = await resolved.panelClient.attach({
      serverId: 'server-context',
      projectId: 'project-context',
      sessionId: 'session-context',
      clientId: 'client-context',
    })

    assert.deepEqual(resolved.identity, { serverId: 'server-context', projectId: 'project-context' })
    assert.equal(resolved.clientId, 'client-context')
    assert.equal(attached.attachmentId, 'attachment-context')
    assert.deepEqual(capturedRequest, {
      serverId: 'server-context',
      projectId: 'project-context',
      sessionId: 'session-context',
      clientId: 'client-context',
    })

    const outputEvents = []
    const stopOutput = attached.onOutput((event) => outputEvents.push(event.bytes))
    for (const listener of attachmentListeners) {
      listener({
        type: 'output',
        serverId: 'server-context',
        projectId: 'project-context',
        sessionId: 'session-context',
        position: 0,
        nextPosition: 2,
        bytes: new Uint8Array([0, 255]),
        replay: false,
      })
      listener({
        type: 'exit',
        serverId: 'server-context',
        projectId: 'project-context',
        sessionId: 'session-context',
        exitCode: 0,
        signal: null,
      })
    }
    stopOutput()
    assert.deepEqual(outputEvents.map((bytes) => [...bytes]), [[0, 255]])

    const compatibility = module.resolveTerminalPanelClient({}, null)
    assert.equal(compatibility.panelClient, undefined)
    assert.equal(compatibility.identity, undefined)
    assert.equal(compatibility.clientId, undefined)
  } finally {
    await rm(outputDirectory, { recursive: true, force: true })
  }
})

function sliceBetween(source, startMarker, endMarker) {
	const start = source.indexOf(startMarker)
	const end = source.indexOf(endMarker, start + startMarker.length)
	assert.notEqual(start, -1, `missing ${startMarker}`)
	assert.notEqual(end, -1, `missing ${endMarker}`)
	return source.slice(start, end)
}

test('a parked terminal lets its attachment go and keeps its emulator and rendered position', () => {
	const park = sliceBetween(panel, 'parkServerAttachmentRef.current = () => {', 'unparkServerAttachmentRef.current = () => {')
	assert.match(park, /parked = true/)
	assert.match(park, /\.detach\(\)/)
	assert.match(park, /bindingFence\.retire\(activeBinding\)/)
	assert.match(park, /serverInputQueue\?\.handoff\(\)/)
	assert.doesNotMatch(park, /terminal\.(dispose|clear|reset)\(/)
	assert.doesNotMatch(park, /renderedPositionRef\.current =/)
})

test('a terminal shown again resumes from what it rendered, and a never-shown one hydrates fresh', () => {
	const unpark = sliceBetween(panel, 'unparkServerAttachmentRef.current = () => {', 'if (terminalSessionUnavailable) {\n\t\t\t\tretryServerAttachmentRef')
	assert.match(unpark, /renderedPositionRef\.current/)
	assert.match(unpark, /fromPosition: refused \? 0 : renderedPosition/)
	assert.match(unpark, /forceResume: true/)
	assert.match(unpark, /attachFirstPresentation\(\)/)
	assert.match(unpark, /if \(serverAttachmentFailed\) return/)
})

test('a terminal mounted off screen does not attach until it is shown', () => {
	const initial = sliceBetween(panel, 'if (terminalSessionUnavailable) {\n\t\t\t\tretryServerAttachmentRef', 'attachFirstPresentation();\n\t\t\t}')
	assert.match(initial, /else if \(!holdsAttachmentRef\.current\) \{\s*\/\/ Mounted off screen: attach when first shown\.\s*parked = true/)
})

test('a reconnect does not attach a parked terminal', () => {
	const rebind = sliceBetween(panel, 'rebindServerAttachmentRef.current = ({', "reportTerminalRebindDiagnostic(sessionId, 'started')")
	assert.match(rebind, /if \(parked\) \{[\s\S]*currentAttachClient = replacementClient;[\s\S]*return;/)
})

test('a parked terminal attaches for dispatched input and for its session ending', () => {
	const input = sliceBetween(panel, 'const handlePanelInput = (event: Event) => {', 'writePanelInput(detail.data)')
	assert.match(input, /if \(parked\) unparkServerAttachmentRef\.current\(\)/)
	assert.match(panel, /subscribeSelection\(status, \(next\) => \{\s*if \(next === 'exited'\) unparkServerAttachmentRef\.current\(\)/)
	assert.match(panel, /props\.api\.onDidVisibilityChange/)
})

test('only a connection known to be remote parks its terminals', () => {
	assert.match(app, /shouldParkOffscreenTerminals\(\s*activeConnection\?\.hostContext,?\s*\)/)
	assert.match(app, /parkOffscreenTerminals\s*\?\s*Object\.freeze\(\{ \.\.\.context, parkOffscreenTerminals \}\)/)
})

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('every checkpoint is restored into a blank emulator, and plain output is not', () => {
	const checkpoint = sliceBetween(panel, "if (event.type === 'checkpoint') {", "} else if (event.type === 'checkpoint_resize') {")
	assert.match(checkpoint, /renderedPositionRef\.current = null;\s*const restored = await restoreTerminalCheckpoint\(\s*terminal,\s*\{\s*bytes: event\.bytes,\s*cols: event\.checkpointDimensions\.cols,\s*rows: event\.checkpointDimensions\.rows,\s*\},/)
	// A restore its attachment no longer owns stops before writing, and only a
	// completed restore records the position it rendered.
	assert.match(checkpoint, /\(\) =>\s*!dataReplayDisposed &&\s*panelAttachment === attachment &&\s*bindingFence\.isCurrent\(binding\)/)
	assert.match(checkpoint, /if \(restored\) renderedPositionRef\.current = event\.position;/)
	// Not gated on the attach path: a refused resume's fresh presentation and
	// congestion recovery both receive checkpoints into a live emulator.
	assert.doesNotMatch(checkpoint, /if \(recovery\)/)
	assert.doesNotMatch(panel, /if \(recovery\) terminal\.clear\(\)/)
	const output = sliceBetween(panel, "} else if (event.type === 'output') {", "} else if (event.type === 'exit') {")
	assert.doesNotMatch(output, /restoreTerminalCheckpoint|terminal\.(clear|reset)\(/)
})
