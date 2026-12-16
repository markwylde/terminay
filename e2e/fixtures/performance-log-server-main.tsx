import type { TerminayClient } from '@terminay/client-core'
import { DesignRoot } from '@terminay/design-system'
import '@terminay/design-system/styles.css'
import ReactDOM from 'react-dom/client'
import { PerformanceLogWindow } from '../../src/components/PerformanceLogWindow'
// The native-title-bar rules the connected window applies around the log.
import '../../src/web/connectedRendererWorkspace.css'

/** A server connection that answers the snapshot query, so the window's
 * server source can be driven without a remote machine. `?mode=` picks how it
 * answers: ok, unsupported (an older server), fail, fail-refresh, sparse
 * (no disk counters or event loop, and terminals left out), malformed, or
 * late (negotiates only when the page calls window.negotiate()). */
const mode = new URLSearchParams(window.location.search).get('mode') ?? 'ok'
const state = window as unknown as { perfQueries: number; negotiate: () => void }
state.perfQueries = 0

function snapshot() {
  const running = (cpuPercent: number, rssBytes: number, read: number) => ({
    available: true,
    cpuPercent,
    rssBytes,
    processCount: 3,
    diskReadBytesPerSecond: read,
    diskWriteBytesPerSecond: 2_048,
  })
  if (mode === 'malformed') return { at: 'yesterday', process: null }
  if (mode === 'sparse')
    return {
      at: Date.now(),
      process: { cpuPercent: 2.1, rssBytes: 90_000_000, heapUsedBytes: 40_000_000 },
      terminals: {
        diskAvailable: false,
        omitted: 3,
        sessions: [
          { sessionId: 'shell-1', projectId: 'api', usage: { available: true, cpuPercent: 0.4, rssBytes: 6_100_000, processCount: 1 } },
        ],
      },
    }
  return {
    // This stand-in server's clock runs ten minutes behind the window's.
    at: Date.now() - 10 * 60_000,
    process: { cpuPercent: 6.4 + state.perfQueries, rssBytes: 187_000_000, heapUsedBytes: 92_000_000, eventLoop: { meanMs: 10.2, p99Ms: 14.8 } },
    terminals: {
      diskAvailable: true,
      omitted: 0,
      sessions: [
        { sessionId: 'build-watch', projectId: 'api', usage: running(84.2, 612_000_000, 1_400_000) },
        { sessionId: 'shell-1', projectId: 'api', usage: running(0.3, 6_100_000, 0) },
        { sessionId: 'tests', projectId: 'web', usage: { available: false, reason: 'not-running' } },
      ],
    },
  }
}

const negotiated = {
  capabilities: mode === 'unsupported' ? ['terminal.v1'] : ['terminal.v1', 'server-performance.v1'],
}
const listeners = new Set<() => void>()
const client = {
  snapshot: { negotiated: mode === 'late' ? undefined : negotiated },
  onStateChange: (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  async query(operation: string) {
    if (operation !== 'server-performance.snapshot') throw new Error(`unexpected ${operation}`)
    state.perfQueries += 1
    if (mode === 'fail' || (mode === 'fail-refresh' && state.perfQueries > 1)) throw new Error('measurement failed')
    return { result: snapshot() }
  },
} as unknown as TerminayClient
state.negotiate = () => {
  ;(client.snapshot as { negotiated?: typeof negotiated }) = { negotiated }
  for (const listener of listeners) listener()
}

const root = document.getElementById('root')
if (root === null) throw new Error('Missing performance log root')
ReactDOM.createRoot(root).render(
  <DesignRoot>
    <PerformanceLogWindow serverClient={client} />
  </DesignRoot>,
)
