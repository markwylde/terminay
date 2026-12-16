import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { connect } from "node:net"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { ServerSettingsRepository } from "@terminay/server-core"

const {
  CONTROL_PROTOCOL_VERSION,
  ControlCapabilityStore,
  ControlEndpointError,
  bindControlSetting,
  createControlOperationDispatcher,
  createControlEndpoint,
  encodeControlMessage,
} = await import("../dist/index.js")
const endpointModule = await import("../dist/index.js")

/**
 * Request deadlines that come due only as the test moves this clock: `advance`
 * fires every deadline that falls due within it, in order.
 */
function manualClock() {
  let now = 0
  let next = 0
  const timers = new Map()
  return {
    setTimeout(handler, ms) {
      next += 1
      timers.set(next, { at: now + ms, handler })
      return next
    },
    clearTimeout(id) {
      timers.delete(id)
    },
    advance(ms) {
      const until = now + ms
      for (;;) {
        const [due] = [...timers].filter(([, timer]) => timer.at <= until).sort(([a, x], [b, y]) => x.at - y.at || a - b)
        if (due === undefined) break
        timers.delete(due[0])
        now = due[1].at
        due[1].handler()
      }
      now = until
    },
  }
}

async function withEndpoint(options, run) {
  const directory = await mkdtemp(join(tmpdir(), "terminay-headless-control-"))
  const socketPath = join(directory, "control.sock")
  const capabilities = options.capabilities ?? new ControlCapabilityStore({ tokenFactory: (() => { let n = 0; return () => `token-${++n}` })() })
  const endpoint = createControlEndpoint({ socketPath, capabilities, dispatch: async () => ({ ok: true }), ...options })
  await endpoint.start()
  try {
    await run({ endpoint, socketPath, capabilities })
  } finally {
    await endpoint.stop()
  }
}

// @covers mcp-server: Explicit operation dispatch
test("server operation dispatch is explicit and normalizes handler outcomes", async () => {
  const dispatch = createControlOperationDispatcher({
    get_mcp_capabilities: (_request, context) => ({ tools: [{ name: "wait_for_command", available: context.projectId === "project-a" }] }),
    read_terminal: (request, context) => {
      assert.equal(request.op, "read_terminal")
      assert.equal(context.projectId, "project-a")
      assert.equal("token" in request, false)
      return { output: "bounded" }
    },
    search_terminal: (request) => ({ query: request.params.query, matches: [] }),
    rename_terminal: () => {
      throw new ControlEndpointError("terminal_not_found", "terminal is no longer live", ["candidate"])
    },
  })
  const context = {
    terminalSessionId: "caller",
    projectId: "project-a",
    scope: "write",
    connectionId: "connection-1",
    requestId: "read-1",
    signal: new AbortController().signal,
  }
  assert.deepEqual(await dispatch({ id: "capabilities-1", version: CONTROL_PROTOCOL_VERSION, op: "get_mcp_capabilities", params: {} }, context), {
    tools: [{ name: "wait_for_command", available: true }],
  })
  assert.deepEqual(await dispatch({ id: "read-1", version: CONTROL_PROTOCOL_VERSION, op: "read_terminal", params: {} }, context), { output: "bounded" })
  assert.deepEqual(await dispatch({ id: "search-1", version: CONTROL_PROTOCOL_VERSION, op: "search_terminal", params: { terminal: "sibling", query: "needle" } }, context), { query: "needle", matches: [] })
  assert.deepEqual(await dispatch({ id: "missing-1", version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} }, context), {
    ok: false,
    error: { code: "unsupported_op", message: "The control operation is not available: list_terminals." },
  })
  assert.deepEqual(await dispatch({ id: "rename-1", version: CONTROL_PROTOCOL_VERSION, op: "rename_terminal", params: {} }, context), {
    ok: false,
    error: { code: "terminal_not_found", message: "terminal is no longer live", candidates: ["candidate"] },
  })
  const unexpected = createControlOperationDispatcher({ read_terminal: () => { throw new Error("private detail") } })
  assert.deepEqual(await unexpected({ id: "read-2", version: CONTROL_PROTOCOL_VERSION, op: "read_terminal", params: {} }, context), {
    ok: false,
    error: { code: "internal", message: "The control operation failed." },
  })
  assert.throws(() => createControlOperationDispatcher({ not_a_control_operation: () => ({}) }), /unsupported control operation handler/)
  await withEndpoint({ dispatch }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const response = await request(socketPath, {
      id: "wire-rename",
      token: lease.token,
      version: CONTROL_PROTOCOL_VERSION,
      op: "rename_terminal",
      params: {},
    })
    assert.deepEqual(response, {
      id: "wire-rename",
      ok: false,
      error: { code: "terminal_not_found", message: "terminal is no longer live", candidates: ["candidate"] },
    })
  })
})

// @covers mcp-server: Project-scoped MCP terminal control
test("headless endpoint resolves an implicit project scope without renderer or PID forwarding", async () => {
  await withEndpoint({}, async ({ capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const seen = []
    // A second endpoint is not needed; this test uses the endpoint's dispatcher
    // through a fresh endpoint to keep the assertion focused on the wire path.
    const directory = await mkdtemp(join(tmpdir(), "terminay-headless-dispatch-"))
    const path = join(directory, "control.sock")
    const endpoint = createControlEndpoint({
      socketPath: path,
      capabilities,
      dispatch: (request, context) => {
        seen.push({ request, context })
        return { value: "server-owned" }
      },
    })
    await endpoint.start()
    try {
      const response = await request(path, {
        id: "one",
        token: lease.token,
        version: CONTROL_PROTOCOL_VERSION,
        op: "list_terminals",
        params: {},
      })
      assert.deepEqual(response, { id: "one", ok: true, result: { value: "server-owned" } })
      assert.equal(seen[0].context.terminalSessionId, "caller")
      assert.equal(seen[0].context.projectId, "project-a")
      assert.equal("token" in seen[0].request, false)
      assert.equal("pid" in seen[0].request, false)
    } finally {
      await endpoint.stop()
    }
  })
})

// @covers mcp-server: Local-only control endpoint
// @covers mcp-server: MCP verification coverage
test("invalid, copied, and forged credentials are rejected before dispatch", async () => {
  let dispatches = 0
  await withEndpoint({ dispatch: () => { dispatches += 1; return {} } }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const invalid = await request(socketPath, {
      id: "invalid",
      token: "copied-or-stale",
      version: CONTROL_PROTOCOL_VERSION,
      op: "list_terminals",
      params: { projectId: "project-b", pid: process.pid },
    })
    assert.equal(invalid.ok, false)
    assert.equal(invalid.error.code, "invalid_token")
    const malformed = await request(socketPath, {
      id: "forged",
      token: lease.token,
      version: CONTROL_PROTOCOL_VERSION,
      op: "list_terminals",
      params: {},
      pid: process.pid,
    })
    assert.equal(malformed.ok, false)
    assert.equal(malformed.error.code, "bad_request")
    assert.equal(dispatches, 0)
    capabilities.revoke(lease.token)
    const stale = await request(socketPath, {
      id: "stale",
      token: lease.token,
      version: CONTROL_PROTOCOL_VERSION,
      op: "list_terminals",
      params: {},
    })
    assert.equal(stale.ok, false)
    assert.equal(stale.error.code, "invalid_token")
  })
})

// @covers mcp-server: Capability token scope and lifecycle
test("moving a calling terminal keeps its token, now scoped to the new project, and exit revokes it", () => {
  const capabilities = new ControlCapabilityStore({ tokenFactory: () => "move-token-1" })
  const lease = capabilities.mint("caller", "project-a")
  const ended = []
  capabilities.onRevoked((_digest, terminalSessionId) => ended.push(terminalSessionId))

  assert.equal(capabilities.followTerminal("caller", "project-b"), true)
  assert.deepEqual(ended, ["caller"])
  assert.deepEqual(capabilities.resolve(lease.token), {
    terminalSessionId: "caller",
    projectId: "project-b",
    scope: "write",
  })
  assert.equal(capabilities.metadata().length, 1)
  assert.equal(capabilities.followTerminal("elsewhere", "project-b"), false)
  assert.equal(capabilities.onTerminalExit("caller"), 1)
  assert.equal(capabilities.resolve(lease.token), null)
})

// @covers mcp-server: MCP failure behaviour
test("a terminal moving project ends requests in flight under its old scope and serves later ones in the new", async () => {
  let dispatched
  const active = new Promise((resolve) => { dispatched = resolve })
  const seen = []
  await withEndpoint({ dispatch: async (_request, { projectId, signal }) => {
    seen.push(projectId)
    if (seen.length > 1) return { projectId }
    dispatched()
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }))
    return { reached: true }
  } }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    socket.write(encodeControlMessage({ id: "active", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} }))
    await active
    capabilities.followTerminal("caller", "project-b")
    const aborted = await responses.next()
    assert.equal(aborted.id, "active")
    assert.equal(aborted.ok, false)
    socket.destroy()
    const after = await request(socketPath, { id: "after", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} })
    assert.equal(after.ok, true, JSON.stringify(after))
    assert.deepEqual(seen, ["project-a", "project-b"])
  })
})

// @covers mcp-server: MCP enablement switch
test("server MCP setting disables and revokes capabilities immediately", async () => {
  let persisted
  const settings = new ServerSettingsRepository({
    async load() { return persisted },
    async commit(value) { persisted = value },
  })
  const capabilities = new ControlCapabilityStore({ tokenFactory: (() => { let n = 0; return () => `setting-token-${++n}` })() })
  const binding = await bindControlSetting(capabilities, settings)
  try {
    const lease = capabilities.mint("caller", "project-a")
    await settings.set("terminayMcp.enabled", false)
    assert.equal(capabilities.isEnabled(), false)
    assert.equal(capabilities.resolve(lease.token), null)
    assert.throws(() => capabilities.mint("caller", "project-a"), /disabled/)

    await settings.set("terminayMcp.enabled", true)
    assert.equal(capabilities.isEnabled(), true)
    const replacement = capabilities.mint("caller", "project-a")
    assert.notEqual(replacement.token, lease.token)
    assert.equal(capabilities.resolve(replacement.token)?.projectId, "project-a")
  } finally {
    binding.dispose()
  }
})

// @covers mcp-server: Bounded local control protocol
// @covers mcp-server: MCP verification coverage
test("malformed and oversized partial frames never reach dispatch", async () => {
  let dispatches = 0
  await withEndpoint({ maxFrameBytes: 128, dispatch: () => { dispatches += 1; return {} } }, async ({ socketPath }) => {
    const malformed = await rawWrite(socketPath, "not json\n")
    assert.equal(malformed, true)
    const oversized = await rawWrite(socketPath, `${"x".repeat(129)}`)
    assert.equal(oversized, true)
    assert.equal(dispatches, 0)
  })
})

// @covers mcp-server: Bounded local control protocol
test("per-connection concurrency and deadlines are bounded", async () => {
  let release
  const clock = manualClock()
  await withEndpoint({ maxInFlightPerConnection: 1, requestTimeoutMs: 30, timers: clock, dispatch: (_request, { signal }) => new Promise((resolve) => {
    release = () => resolve({ done: true })
    signal.addEventListener("abort", () => resolve({ done: false }), { once: true })
  }) }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    socket.write(encodeControlMessage({ id: "first", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} }))
    socket.write(encodeControlMessage({ id: "second", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} }))
    const limited = await responses.next()
    assert.equal(limited.id, "second")
    assert.equal(limited.error.code, "limit_exceeded")
    // The first is still in flight, so its deadline is set; now it comes due.
    clock.advance(30)
    const timedOut = await responses.next()
    assert.equal(timedOut.id, "first")
    assert.equal(timedOut.error.code, "timeout")
    release?.()
    socket.destroy()
  })
})

// @covers mcp-server: Wait tool semantics
test("revoking a capability aborts an active operation and rejects later requests", async () => {
  let dispatched
  const active = new Promise((resolve) => { dispatched = resolve })
  await withEndpoint({ dispatch: async (_request, { signal }) => {
    dispatched()
    await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }))
    return { reached: true }
  } }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    socket.write(encodeControlMessage({ id: "active", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} }))
    await active
    capabilities.revoke(lease.token)
    const response = await responses.next()
    assert.equal(response.id, "active")
    assert.equal(response.error.code, "invalid_token")
    socket.destroy()
  })
})

test("stopping the local server revokes capabilities held by its clients", async () => {
  const directory = await mkdtemp(join(tmpdir(), "terminay-headless-stop-"))
  const socketPath = join(directory, "control.sock")
  const capabilities = new ControlCapabilityStore({ tokenFactory: () => "shutdown-token" })
  const lease = capabilities.mint("caller", "project-a")
  const endpoint = createControlEndpoint({ socketPath, capabilities, dispatch: () => ({}) })
  await endpoint.start()
  await endpoint.stop()
  assert.equal(capabilities.resolve(lease.token), null)
})

async function request(socketPath, value) {
  const socket = await openSocket(socketPath)
  const responses = collectResponses(socket)
  try {
    socket.write(encodeControlMessage(value))
    return await responses.next()
  } finally {
    socket.destroy()
  }
}

async function rawWrite(socketPath, value) {
  const socket = await openSocket(socketPath)
  const closed = new Promise((resolve) => socket.once("close", () => resolve(true)))
  socket.write(value)
  return await closed
}

async function openSocket(socketPath) {
  const socket = connect(socketPath)
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve)
    socket.once("error", reject)
  })
  return socket
}

function collectResponses(socket) {
  let buffer = ""
  const queued = []
  const waiters = []
  socket.setEncoding("utf8")
  socket.on("data", (chunk) => {
    buffer += chunk
    let newline = buffer.indexOf("\n")
    while (newline !== -1) {
      const value = JSON.parse(buffer.slice(0, newline))
      buffer = buffer.slice(newline + 1)
      const waiter = waiters.shift()
      if (waiter) waiter(value)
      else queued.push(value)
      newline = buffer.indexOf("\n")
    }
  })
  return { next: () => queued.length > 0 ? Promise.resolve(queued.shift()) : new Promise((resolve) => waiters.push(resolve)) }
}

/**
 * A dispatcher whose operations stay pending until released. `arrived(id)`
 * resolves once that request has reached it, with its signal and release.
 */
function pendingDispatch(answer = (request) => ({ ok: true, result: { waited: request.op } })) {
  const pending = new Map()
  const waiters = new Map()
  const entry = (id) => {
    if (!waiters.has(id)) {
      let resolve
      const promise = new Promise((r) => { resolve = r })
      waiters.set(id, { promise, resolve })
    }
    return waiters.get(id)
  }
  return {
    arrived: (id) => entry(id).promise,
    pending,
    dispatch: (request, context) => new Promise((resolve) => {
      const call = { signal: context.signal, context, release: () => resolve(answer(request)) }
      pending.set(request.id, call)
      context.signal.addEventListener("abort", () => resolve({ ok: false, error: { code: "cancelled", message: "aborted" } }), { once: true })
      entry(request.id).resolve(call)
    }),
  }
}

// @covers mcp-server: Bounded waits
test("a wait longer than the ordinary request deadline is not cut off by it (#1059)", async () => {
  const clock = manualClock()
  const backend = pendingDispatch()
  await withEndpoint({ requestTimeoutMs: 120_000, timers: clock, dispatch: backend.dispatch }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    const waits = [
      ["wait_for_idle", { seconds: 180 }],
      ["wait_for_command", { timeout: 600 }],
      ["wait_for_attention", { timeout: 600 }],
    ]
    for (const [op, params] of waits)
      socket.write(encodeControlMessage({ id: op, token: lease.token, version: CONTROL_PROTOCOL_VERSION, op, params }))
    const calls = await Promise.all(waits.map(([op]) => backend.arrived(op)))
    // Well past the ordinary 120 s deadline, short of the waits' own bound.
    clock.advance(180_000)
    for (const call of calls) call.release()
    const seen = new Map()
    for (let index = 0; index < waits.length; index += 1) {
      const response = await responses.next()
      seen.set(response.id, response)
    }
    for (const [op] of waits) {
      const response = seen.get(op)
      assert.equal(response.ok, true, `${op}: ${JSON.stringify(response)}`)
      assert.deepEqual(response.result, { waited: op })
    }
    socket.destroy()
  })
})

// @covers mcp-server: Bounded waits
test("a wait whose adapter never answers ends with timeout at its bound plus the ordinary deadline, not before", async () => {
  const clock = manualClock()
  const backend = pendingDispatch()
  await withEndpoint({ requestTimeoutMs: 120_000, timers: clock, dispatch: backend.dispatch }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    socket.write(encodeControlMessage({ id: "bounded", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_attention", params: { timeout: 5 } }))
    socket.write(encodeControlMessage({ id: "unbounded", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_idle", params: { seconds: 30 } }))
    const bounded = await backend.arrived("bounded")
    const unbounded = await backend.arrived("unbounded")
    clock.advance(5_000 + 120_000 - 1)
    assert.equal(bounded.signal.aborted, false, "not before its bound plus the ordinary deadline")
    clock.advance(1)
    assert.equal(bounded.signal.aborted, true)
    const first = await responses.next()
    assert.equal(first.id, "bounded")
    assert.equal(first.error.code, "timeout")
    // Without a timeout, the maximum wait of 900 s bounds it.
    clock.advance(900_000 - 5_000 - 1)
    assert.equal(unbounded.signal.aborted, false, "not before the maximum wait plus the ordinary deadline")
    clock.advance(1)
    assert.equal(unbounded.signal.aborted, true)
    const second = await responses.next()
    assert.equal(second.id, "unbounded")
    assert.equal(second.error.code, "timeout")
    socket.destroy()
  })
})

// @covers mcp-server: Bounded waits
test("a wait's request deadline follows its timeout, and a timeout the dispatcher rejects keeps the ordinary one", () => {
  const { controlRequestDeadlineMs, CONTROL_MAX_WAIT_SECONDS } = endpointModule
  const ordinary = 120_000
  assert.equal(controlRequestDeadlineMs("list_terminals", { timeout: 600 }, ordinary), ordinary)
  assert.equal(controlRequestDeadlineMs("wait_for_idle", { seconds: 1 }, ordinary), CONTROL_MAX_WAIT_SECONDS * 1000 + ordinary)
  assert.equal(controlRequestDeadlineMs("wait_for_command", { timeout: 600 }, ordinary), 600_000 + ordinary)
  assert.equal(controlRequestDeadlineMs("wait_for_attention", { timeout: 0.0015 }, ordinary), 2 + ordinary)
  assert.equal(controlRequestDeadlineMs("wait_for_idle", { timeout: CONTROL_MAX_WAIT_SECONDS }, ordinary), CONTROL_MAX_WAIT_SECONDS * 1000 + ordinary)
  for (const timeout of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, CONTROL_MAX_WAIT_SECONDS + 1, "60", null])
    assert.equal(controlRequestDeadlineMs("wait_for_idle", { timeout }, ordinary), ordinary, String(timeout))
})

// @covers mcp-server: Bounded waits
test("a wait approved after a held deadline keeps its own deadline, not the ordinary one", async () => {
  const clock = manualClock()
  let approve
  const approving = new Promise((resolve) => { approve = resolve })
  let asked
  const asking = new Promise((resolve) => { asked = resolve })
  const backend = pendingDispatch()
  await withEndpoint({ requestTimeoutMs: 120_000, timers: clock, dispatch: async (request, context) => {
    // As the permission gate does while a user decides.
    const resume = context.holdDeadline()
    asked()
    await approving
    resume()
    return await backend.dispatch(request, context)
  } }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const socket = await openSocket(socketPath)
    const responses = collectResponses(socket)
    socket.write(encodeControlMessage({ id: "held", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_idle", params: { seconds: 200, timeout: 300 } }))
    await asking
    clock.advance(600_000)
    approve()
    const call = await backend.arrived("held")
    // Past the ordinary deadline after resuming, within the wait's own.
    clock.advance(200_000)
    assert.equal(call.signal.aborted, false)
    call.release()
    const response = await responses.next()
    assert.equal(response.ok, true, JSON.stringify(response))
    socket.destroy()
  })
})

// @covers mcp-server: Bounded waits
test("pending waits draw on their own pool and never take an ordinary operation's slot", async () => {
  const backend = pendingDispatch()
  await withEndpoint({ maxInFlightTotal: 1, maxWaitsInFlightTotal: 1, dispatch: (request, context) => request.op === "list_terminals"
    ? { ok: true, result: { terminals: [] } }
    : backend.dispatch(request, context) }, async ({ socketPath, capabilities }) => {
    const lease = capabilities.mint("caller", "project-a")
    const waiter = await openSocket(socketPath)
    const waits = collectResponses(waiter)
    waiter.write(encodeControlMessage({ id: "wait-1", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_idle", params: { seconds: 600 } }))
    const first = await backend.arrived("wait-1")
    // The wait holds the only wait slot, and the ordinary slot stays free.
    const listed = await request(socketPath, { id: "list", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "list_terminals", params: {} })
    assert.equal(listed.ok, true, JSON.stringify(listed))
    const refused = await request(socketPath, { id: "wait-2", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_attention", params: { timeout: 600 } })
    assert.equal(refused.error.code, "limit_exceeded")
    first.release()
    assert.equal((await waits.next()).ok, true)
    // The finished wait gave its slot back.
    waiter.write(encodeControlMessage({ id: "wait-3", token: lease.token, version: CONTROL_PROTOCOL_VERSION, op: "wait_for_command", params: { timeout: 600 } }))
    ;(await backend.arrived("wait-3")).release()
    const third = await waits.next()
    assert.equal(third.id, "wait-3")
    assert.equal(third.ok, true, JSON.stringify(third))
    waiter.destroy()
  })
})
