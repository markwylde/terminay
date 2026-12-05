export interface BeforeQuitEvent {
  preventDefault(): void
}

export interface QuitApplication {
  quit(): void
}

export interface GracefulQuitTimers {
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** How long a quit is held for graceful shutdown before Desktop quits anyway. */
export const GRACEFUL_QUIT_DEADLINE_MS = 10_000

const systemTimers: GracefulQuitTimers = {
  setTimeout: (callback, ms) => {
    const handle = setTimeout(callback, ms)
    // The deadline must never be what keeps the process alive.
    handle.unref?.()
    return handle
  },
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Turns Electron's synchronous `before-quit` event into one bounded graceful
 * shutdown. The initial quit is held until cleanup settles or the deadline
 * passes, whichever comes first; repeat quits meanwhile are coalesced. Then the
 * final quit runs exactly once and every later quit is allowed through, so a
 * step that never settles cannot keep Terminay from quitting.
 */
export function createGracefulQuitHandler(options: {
  readonly app: QuitApplication
  readonly shutdown: () => Promise<void>
  readonly onShutdownError?: (error: unknown) => void
  /** Runs once, before the final quit, when the deadline passes first. */
  readonly onDeadline?: () => void
  readonly deadlineMs?: number
  readonly timers?: GracefulQuitTimers
}): (event: BeforeQuitEvent) => void {
  const deadlineMs = options.deadlineMs ?? GRACEFUL_QUIT_DEADLINE_MS
  const timers = options.timers ?? systemTimers
  const reportError = (error: unknown): void => {
    try {
      options.onShutdownError?.(error)
    } catch {
      /* reporting must not stop the quit */
    }
  }
  let cleanupComplete = false
  let started = false

  return (event) => {
    if (cleanupComplete) return
    event.preventDefault()

    if (started) return
    started = true

    let deadline: unknown
    const finish = (): void => {
      if (cleanupComplete) return
      cleanupComplete = true
      timers.clearTimeout(deadline)
      options.app.quit()
    }

    deadline = timers.setTimeout(() => {
      if (cleanupComplete) return
      reportError(
        new Error(`Graceful shutdown did not finish within ${deadlineMs} ms; quitting anyway.`),
      )
      try {
        options.onDeadline?.()
      } catch (error) {
        reportError(error)
      }
      finish()
    }, deadlineMs)

    void Promise.resolve()
      .then(options.shutdown)
      .catch(reportError)
      .finally(finish)
  }
}
