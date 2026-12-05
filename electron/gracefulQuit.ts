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

/**
 * How long a quit is held for graceful shutdown before Desktop quits anyway.
 * A healthy Quit and End Terminals can spend about 9 s in kill grace periods
 * alone (terminal service 2 s, session holder 2 s, server desktop 5 s), so the
 * deadline leaves headroom above that.
 */
export const GRACEFUL_QUIT_DEADLINE_MS = 15_000

/** Reported when graceful shutdown is abandoned at its deadline. */
export class GracefulQuitDeadlineError extends Error {
  constructor(readonly deadlineMs: number) {
    super(`Graceful shutdown did not finish within ${deadlineMs} ms; quitting anyway.`)
    this.name = 'GracefulQuitDeadlineError'
  }
}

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
      try {
        options.app.quit()
      } catch (error) {
        reportError(error)
      }
    }

    deadline = timers.setTimeout(() => {
      if (cleanupComplete) return
      reportError(new GracefulQuitDeadlineError(deadlineMs))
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
