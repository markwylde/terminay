import { LanguageClient, type LanguageTransport } from '@terminay/client-core'
import type {
  LanguageCapabilitiesDto,
  LanguageCompletionResultDto,
  LanguageDefinitionResultDto,
  LanguageDiagnosticsEventDto,
  LanguageHoverResultDto,
  LanguagePosition,
} from '@terminay/protocol'

/**
 * Client-side projection of the server's language intelligence. This module is
 * the only client code that names the `language.*` operations: the editor sees
 * bounded DTOs and never the Language Server Protocol.
 *
 * Every document carries a client-owned revision. Requests are debounced per
 * document and kind, a newer request aborts the in-flight older one of the same
 * kind, and a result computed against a stale revision is dropped rather than
 * applied. Failures resolve to `null` so the editor degrades to highlighting
 * with no error surfaced.
 */

export const LANGUAGE_COMPLETION_DEBOUNCE_MS = 80
export const LANGUAGE_HOVER_DEBOUNCE_MS = 150
export const LANGUAGE_DEFINITION_DEBOUNCE_MS = 0
export const LANGUAGE_COMPLETION_DEADLINE_MS = 1500
export const LANGUAGE_HOVER_DEADLINE_MS = 1500
export const LANGUAGE_DEFINITION_DEADLINE_MS = 3000

export type LanguageRequestKind = 'completion' | 'hover' | 'definition'

export type LanguageGatewayTimings = Readonly<{
  debounceMs: Readonly<Record<LanguageRequestKind, number>>
  deadlineMs: Readonly<Record<LanguageRequestKind, number>>
}>

export const DEFAULT_LANGUAGE_GATEWAY_TIMINGS: LanguageGatewayTimings = Object.freeze({
  debounceMs: Object.freeze({
    completion: LANGUAGE_COMPLETION_DEBOUNCE_MS,
    definition: LANGUAGE_DEFINITION_DEBOUNCE_MS,
    hover: LANGUAGE_HOVER_DEBOUNCE_MS,
  }),
  deadlineMs: Object.freeze({
    completion: LANGUAGE_COMPLETION_DEADLINE_MS,
    definition: LANGUAGE_DEFINITION_DEADLINE_MS,
    hover: LANGUAGE_HOVER_DEADLINE_MS,
  }),
})

export type LanguageDocumentTarget = Readonly<{ projectId: string; path: string }>

export interface LanguageGateway {
  /** Reports whether a contributed language server serves this file. */
  capabilities(projectId: string, path: string): Promise<LanguageCapabilitiesDto | null>
  /** Opens the document at a fresh revision. Resolves false when the server
   * declined it; the caller stays a highlighting-only editor. */
  open(projectId: string, path: string, languageId: string, text: string): Promise<boolean>
  change(projectId: string, path: string, text: string): Promise<void>
  close(projectId: string, path: string): Promise<void>
  /** The revision the next request will be made against. */
  revision(projectId: string, path: string): number
  completion(projectId: string, path: string, position: LanguagePosition): Promise<LanguageCompletionResultDto | null>
  hover(projectId: string, path: string, position: LanguagePosition): Promise<LanguageHoverResultDto | null>
  definition(projectId: string, path: string, position: LanguagePosition): Promise<LanguageDefinitionResultDto | null>
  /** Diagnostics for one file of one project. The gateway keeps a single
   * connection-wide subscription and filters events for each listener. */
  subscribeDiagnostics(
    target: LanguageDocumentTarget,
    listener: (event: LanguageDiagnosticsEventDto) => void,
  ): () => void
  dispose(): void
}

type PendingRequest = Readonly<{ cancel: () => void }>

type DocumentState = {
  revision: number
  isOpen: boolean
  /** Opens not yet matched by a close, counted from the moment an open is
   * asked for. An editor that re-attaches can open a document again before its
   * stale attachment closes it, and that second open may still be in flight
   * when the close comes; only the last close closes it on the server. */
  holders: number
  pending: Map<LanguageRequestKind, PendingRequest>
  /** The newest text not yet sent, while a change is in flight. */
  queuedChange?: { readonly text: string; readonly revision: number }
  /** The change loop in flight, so edits coalesce rather than queue. */
  changing?: Promise<void>
}

type DiagnosticsRegistration = Readonly<{
  projectId: string
  path: string
  listener: (event: LanguageDiagnosticsEventDto) => void
}>

function documentKey(projectId: string, path: string): string {
  return `${projectId}\u0000${path}`
}

export function createLanguageGateway(options: Readonly<{
  transport: LanguageTransport
  timings?: LanguageGatewayTimings
}>): LanguageGateway {
  const client = new LanguageClient(options.transport)
  const timings = options.timings ?? DEFAULT_LANGUAGE_GATEWAY_TIMINGS
  const documents = new Map<string, DocumentState>()
  const diagnosticsListeners = new Set<DiagnosticsRegistration>()
  let diagnosticsStop: (() => void) | undefined
  // The stream being opened, until it is live or has failed.
  let diagnosticsSubscribing: Promise<void> | undefined
  let disposed = false

  const documentState = (projectId: string, path: string): DocumentState => {
    const key = documentKey(projectId, path)
    const existing = documents.get(key)
    if (existing !== undefined) return existing
    const created: DocumentState = { holders: 0, isOpen: false, pending: new Map(), revision: 0 }
    documents.set(key, created)
    return created
  }

  const cancelPending = (state: DocumentState): void => {
    for (const pending of [...state.pending.values()]) pending.cancel()
    state.pending.clear()
    state.queuedChange = undefined
  }

  const request = <T extends { readonly revision: number }>(
    kind: LanguageRequestKind,
    projectId: string,
    path: string,
    run: (revision: number, deadlineMs: number, signal: AbortSignal) => Promise<T>,
  ): Promise<T | null> => {
    if (disposed) return Promise.resolve(null)
    const state = documentState(projectId, path)
    // A newer request of the same kind supersedes the older one: its timer is
    // cleared, its in-flight query is aborted, and its caller sees null.
    state.pending.get(kind)?.cancel()
    return new Promise<T | null>((resolve) => {
      let settled = false
      const controller = new AbortController()
      const finish = (value: T | null): void => {
        if (settled) return
        settled = true
        if (state.pending.get(kind) === entry) state.pending.delete(kind)
        resolve(value)
      }
      const timer = setTimeout(() => {
        const revision = state.revision
        run(revision, timings.deadlineMs[kind], controller.signal)
          .then((result) => finish(result.revision < state.revision ? null : result))
          .catch(() => finish(null))
      }, timings.debounceMs[kind])
      const entry: PendingRequest = {
        cancel: () => {
          clearTimeout(timer)
          if (!controller.signal.aborted) controller.abort(new Error('superseded language request'))
          finish(null)
        },
      }
      state.pending.set(kind, entry)
    })
  }

  const dispatchDiagnostics = (event: LanguageDiagnosticsEventDto): void => {
    for (const registration of [...diagnosticsListeners]) {
      if (registration.projectId !== event.projectId || registration.path !== event.path) continue
      registration.listener(event)
    }
  }

  const ensureDiagnosticsSubscription = (): void => {
    if (disposed || diagnosticsStop !== undefined || diagnosticsSubscribing !== undefined) return
    diagnosticsSubscribing = client
      .subscribeDiagnostics(dispatchDiagnostics)
      .then((stop) => {
        if (disposed || diagnosticsListeners.size === 0) {
          stop()
          return
        }
        diagnosticsStop = stop
      })
      // Diagnostics are an optional server feature; an absent event stream
      // leaves the editor highlighting-only with no error surfaced.
      .catch(() => undefined)
      .finally(() => {
        diagnosticsSubscribing = undefined
      })
  }

  return {
    async capabilities(projectId, path) {
      if (disposed) return null
      try {
        return await client.capabilities({ path, projectId })
      } catch {
        return null
      }
    },
    change(projectId, path, text) {
      const state = documentState(projectId, path)
      if (disposed || !state.isOpen) return Promise.resolve()
      state.revision += 1
      // Each change carries the whole document, so only the newest one matters.
      // While one is in flight, later edits replace each other and the latest
      // is sent when it settles: one request per document at a time, however
      // fast the user types or however large the file.
      state.queuedChange = { revision: state.revision, text }
      if (state.changing !== undefined) return state.changing
      const run = async (): Promise<void> => {
        try {
          while (state.queuedChange !== undefined && state.isOpen && !disposed) {
            const next = state.queuedChange
            state.queuedChange = undefined
            try {
              await client.changeDocument({ path, projectId, revision: next.revision, text: next.text })
            } catch {
              // A refused change means the session is gone. Stop pushing text
              // so the editor never retries an unavailable session in a loop.
              state.isOpen = false
            }
          }
        } finally {
          // Cleared in the same tick the loop ends, so a change made after
          // this point starts a new loop rather than joining a finished one.
          state.queuedChange = undefined
          state.changing = undefined
        }
      }
      state.changing = run()
      return state.changing
    },
    async close(projectId, path) {
      const key = documentKey(projectId, path)
      const state = documents.get(key)
      if (state === undefined) return
      if (state.holders > 1) {
        state.holders -= 1
        return
      }
      documents.delete(key)
      cancelPending(state)
      if (!state.isOpen) return
      state.isOpen = false
      try {
        await client.closeDocument({ path, projectId, revision: state.revision })
      } catch {
        // Closing is best effort; the session reaps the document when idle.
      }
    },
    completion(projectId, path, position) {
      return request<LanguageCompletionResultDto>('completion', projectId, path, (revision, deadlineMs, signal) =>
        client.completion({ path, position, projectId, revision }, { deadlineMs, signal }),
      )
    },
    definition(projectId, path, position) {
      return request<LanguageDefinitionResultDto>('definition', projectId, path, (revision, deadlineMs, signal) =>
        client.definition({ path, position, projectId, revision }, { deadlineMs, signal }),
      )
    },
    dispose() {
      disposed = true
      for (const state of documents.values()) cancelPending(state)
      documents.clear()
      diagnosticsListeners.clear()
      diagnosticsStop?.()
      diagnosticsStop = undefined
    },
    hover(projectId, path, position) {
      return request<LanguageHoverResultDto>('hover', projectId, path, (revision, deadlineMs, signal) =>
        client.hover({ path, position, projectId, revision }, { deadlineMs, signal }),
      )
    },
    async open(projectId, path, languageId, text) {
      if (disposed) return false
      const state = documentState(projectId, path)
      state.revision += 1
      state.holders += 1
      // The open carries the whole text; an older queued change must not follow it.
      state.queuedChange = undefined
      // A server publishes a file's first diagnostics as soon as it is opened
      // and not again until it changes: the stream must already be live, or
      // they are seen by no one.
      await diagnosticsSubscribing
      if (disposed) return false
      try {
        await client.openDocument({ languageId, path, projectId, revision: state.revision, text })
        state.isOpen = true
        return true
      } catch {
        // A refused open is never closed by its caller; give up its hold, and
        // leave the document open if another holder has it.
        state.holders -= 1
        if (state.holders === 0) state.isOpen = false
        return false
      }
    },
    revision(projectId, path) {
      return documentState(projectId, path).revision
    },
    subscribeDiagnostics(target, listener) {
      const registration: DiagnosticsRegistration = { listener, path: target.path, projectId: target.projectId }
      diagnosticsListeners.add(registration)
      ensureDiagnosticsSubscription()
      return () => {
        diagnosticsListeners.delete(registration)
        if (diagnosticsListeners.size > 0) return
        diagnosticsStop?.()
        diagnosticsStop = undefined
      }
    },
  }
}
